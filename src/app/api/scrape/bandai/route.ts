import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import * as chrono from 'chrono-node';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where, updateDoc } from 'firebase/firestore';

const BANDAI_EN_URL = 'https://en.onepiece-cardgame.com/events/';
const BANDAI_EN_BASE = 'https://en.onepiece-cardgame.com';

const TARGET_PAGE_KEYWORDS = ['regional', 'finals', 'lcq', 'bcgfest', 'treasure-cup'];
const EXCLUDE_PAGE_KEYWORDS = ['side', 'store', 'pirates-party', 'list_end', 'official-shop', 'season_1', 'season1'];

const REGIONS = ['Europe', 'North America', 'Latin America', 'Oceania'] as const;
type Region = (typeof REGIONS)[number] | 'International';

function detectRegion(text: string): Region | null {
  const t = text.toLowerCase();
  if (t.includes('europe')) return 'Europe';
  if (t.includes('north america')) return 'North America';
  if (t.includes('latin america')) return 'Latin America';
  if (t.includes('oceania')) return 'Oceania';
  return null;
}

/**
 * Extrait les dates d'ouverture par région depuis la section "Application Period"
 * Exemple Bandai :
 *   ■Europe: Starts October 25th, 2026 9:00am GMT/ 10:00am CET →Invited Players Only
 */
function extractApplicationPeriodByRegion(bodyText: string): Partial<Record<Region, { openingDate?: string; rawNote: string }>> {
  const result: Partial<Record<Region, { openingDate?: string; rawNote: string }>> = {};

  // Cherche les blocs commençant par ■Region:
  const regex = /■\s*(North America|Europe|Latin America|Oceania)\s*:\s*([^■]+)/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(bodyText)) !== null) {
    const region = detectRegion(match[1]);
    if (!region) continue;

    const rawLine = match[2].replace(/\s+/g, ' ').trim();
    // Prendre la première date/heure avant un "/" si plusieurs fuseaux sont listés (ex: "9:00am GMT/ 10:00am CET")
    const primarySegment = rawLine.split('/')[0].trim();
    const parsed = chrono.en.parse(primarySegment);

    if (parsed.length > 0) {
      const dateObj = parsed[0].start.date();
      if (!isNaN(dateObj.getTime())) {
        result[region] = {
          openingDate: dateObj.toISOString(),
          rawNote: rawLine.slice(0, 140),
        };
        continue;
      }
    }

    result[region] = { rawNote: rawLine.slice(0, 140) };
  }

  return result;
}

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const mainResp = await fetch(BANDAI_EN_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 0 },
    });

    if (!mainResp.ok) {
      throw new Error(`Bandai events page HTTP ${mainResp.status}`);
    }

    const mainHtml = await mainResp.text();
    const $main = cheerio.load(mainHtml);

    // 1. Collecter les pages d'événements compétitifs (Finals, LCQ, Regionals, BCG Fest, Treasure Cup)
    const subPages: string[] = [];
    $main('a').each((_, el) => {
      let href = $main(el).attr('href');
      if (!href) return;
      if (!href.startsWith('http')) {
        href = href.startsWith('/') ? `${BANDAI_EN_BASE}${href}` : `${BANDAI_EN_BASE}/${href}`;
      }
      const lower = href.toLowerCase();
      const isEventHtml = lower.includes('/events/') && (lower.endsWith('.html') || lower.endsWith('.php'));
      const isTarget = TARGET_PAGE_KEYWORDS.some((kw) => lower.includes(kw));
      const isExcluded = EXCLUDE_PAGE_KEYWORDS.some((kw) => lower.includes(kw));

      if (isEventHtml && isTarget && !isExcluded && !subPages.includes(href)) {
        subPages.push(href);
      }
    });

    const pagesToScan = subPages.slice(0, 12);
    const discoveredEvents: any[] = [];
    const seenKeys = new Set<string>();

    // 2. Scanner chaque page en parallèle
    await Promise.allSettled(
      pagesToScan.map(async (pageUrl) => {
        try {
          const subResp = await fetch(pageUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
            signal: AbortSignal.timeout(7000),
            next: { revalidate: 0 },
          });
          if (!subResp.ok) return;

          const subHtml = await subResp.text();
          const $ = cheerio.load(subHtml);
          const pageTitle =
            $('h1').first().text().replace(/\s+/g, ' ').trim() ||
            $('h2').first().text().replace(/\s+/g, ' ').trim() ||
            'One Piece Championship Event';

          const fullBodyText = $('body').text().replace(/\r/g, '');
          const appPeriods = extractApplicationPeriodByRegion(fullBodyText);

          // Parcourir les éléments de contenu pour repérer les régions et blocs Date/Venue/Link
          let currentRegion: Region = 'International';

          // Bandai structure ses blocs dans des sections/divs/tables/dl/li contenant "Date:"
          $('h2, h3, h4, h5, dt, p, div, tr, li').each((_, el) => {
            const $el = $(el);
            const ownText = $el.clone().children().remove().end().text().replace(/\s+/g, ' ').trim();
            const fullText = $el.text().replace(/\s+/g, ' ').trim();

            // Détecter un titre de région (court, pour éviter de matcher un paragraphe entier)
            if (fullText.length < 40) {
              const reg = detectRegion(fullText);
              if (reg) {
                currentRegion = reg;
                return;
              }
            }

            // On cible les blocs feuilles ou compacts qui contiennent "Date:" (et pas tout le body)
            if (!/Date\s*:/i.test(fullText) || fullText.length > 900) return;
            // Éviter les conteneurs parents qui englobent plusieurs "Date:"
            const dateMatches = fullText.match(/Date\s*:/gi);
            if (dateMatches && dateMatches.length > 1) return;

            const dateMatch = fullText.match(/Date\s*:\s*([^\n]+?)(?=(?:Venue|Location|Link|Registration|Event|TO|$))/i);
            const venueMatch = fullText.match(/(?:Venue|Location)\s*:\s*([^\n]+?)(?=(?:Link|Registration|Invited|Players|\*|\[|$))/i);

            const dateStr = dateMatch ? dateMatch[1].trim() : '';
            if (!dateStr) return;

            const parsedDates = chrono.en.parse(dateStr);
            if (parsedDates.length === 0) return;
            const parsedDate = parsedDates[0].start.date();
            if (isNaN(parsedDate.getTime())) return;

            // Trouver le lien d'inscription dans ce bloc (ou parent direct)
            let registrationLink = '';
            $el.find('a').each((__, aEl) => {
              const href = $(aEl).attr('href');
              const aText = $(aEl).text().trim();
              if (!href || !href.startsWith('http')) return;
              if (
                /register|registration|ticket|sign.?up/i.test(aText) ||
                /weeztix|weezevent|organizedplay|humanitix|sangsang|rk9|eventbrite|bandaicardgames-fest/i.test(href)
              ) {
                if (!registrationLink) registrationLink = href;
              }
            });

            if (!registrationLink) {
              // Fallback : lien direct vers la page Bandai avec ancre unique
              registrationLink = `${pageUrl}#${currentRegion.toLowerCase().replace(/\s+/g, '-')}-${parsedDate.toISOString().slice(0, 10)}`;
            }

            const venueStr = venueMatch ? venueMatch[1].trim() : currentRegion;
            const organizerCandidate = ownText && ownText.length < 50 && !/Date|Venue|Link/i.test(ownText)
              ? ownText
              : 'Bandai / TO Officiel';

            const dedupKey = `${pageTitle}|${currentRegion}|${parsedDate.toISOString().slice(0, 10)}|${venueStr.slice(0, 25)}`;
            if (seenKeys.has(dedupKey)) return;
            seenKeys.add(dedupKey);

            const regionOpening = appPeriods[currentRegion];

            discoveredEvents.push({
              game: 'One Piece',
              region: currentRegion,
              name: `${pageTitle} (${currentRegion})`,
              date: parsedDate.toLocaleDateString('fr-FR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }),
              location: venueStr,
              organizer: organizerCandidate,
              registrationLink,
              sourcePage: pageUrl,
              status: 'upcoming',
              ...(regionOpening?.openingDate ? { registrationOpeningDate: regionOpening.openingDate } : {}),
              ...(regionOpening?.rawNote ? { registrationNote: regionOpening.rawNote } : {}),
              timestamp: parsedDate.getTime(),
              scrapedAt: new Date().toISOString(),
            });
          });
        } catch (err) {
          console.error(`Failed to scrape Bandai subpage ${pageUrl}:`, err);
        }
      })
    );

    const eventsRef = collection(db, 'events');
    const added: string[] = [];
    const updated: string[] = [];

    for (const eventData of discoveredEvents) {
      const q = query(eventsRef, where('registrationLink', '==', eventData.registrationLink));
      const snap = await getDocs(q);

      if (snap.empty) {
        await addDoc(eventsRef, eventData);
        added.push(`${eventData.name} — ${eventData.date}`);
      } else {
        const existing = snap.docs[0].data();
        const patch: Record<string, any> = {
          region: eventData.region,
          date: eventData.date,
          location: eventData.location,
          timestamp: eventData.timestamp,
          scrapedAt: eventData.scrapedAt,
        };
        if (eventData.registrationOpeningDate && !existing.registrationOpeningDate) {
          patch.registrationOpeningDate = eventData.registrationOpeningDate;
        }
        if (eventData.registrationNote) {
          patch.registrationNote = eventData.registrationNote;
        }
        await updateDoc(snap.docs[0].ref, patch);
        updated.push(`${eventData.name} — ${eventData.date}`);
      }
    }

    return NextResponse.json({
      success: true,
      pagesScanned: pagesToScan.length,
      discoveredTotal: discoveredEvents.length,
      newEventsAdded: added.length,
      updatedEvents: updated.length,
      added,
      updated,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
