import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import * as chrono from 'chrono-node';
import crypto from 'crypto';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where, updateDoc } from 'firebase/firestore';
import { extractRegistrationWavesWithGemini, RegistrationWave } from '@/lib/gemini-waves';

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

function extractApplicationPeriodByRegion(
  bodyText: string
): Partial<Record<Region, { openingDate?: string; rawNote: string }>> {
  const result: Partial<Record<Region, { openingDate?: string; rawNote: string }>> = {};
  const regex = /■\s*(North America|Europe|Latin America|Oceania)\s*:\s*([^■]+)/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(bodyText)) !== null) {
    const region = detectRegion(match[1]);
    if (!region) continue;

    const rawLine = match[2].replace(/\s+/g, ' ').trim();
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

/**
 * Crawler 2 sauts : si un bloc Bandai contient un lien vers un site Fest / Organisateur
 * (ex: bandaicardgames-fest.com/26-27/en/london/), on suit le lien et on cherche la page
 * "Pre-Registration / Registration Dates" pour récupérer toutes les vagues d'ouverture.
 */
async function crawlRelatedPreRegText(relatedUrl: string): Promise<{ text: string; preRegUrl: string } | null> {
  try {
    const res1 = await fetch(relatedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 0 },
    });
    if (!res1.ok) return null;
    const html1 = await res1.text();
    const $1 = cheerio.load(html1);
    const origin = new URL(relatedUrl).origin;

    // Chercher en priorité un vrai lien de page "pre-registration" / "/news/" (en ignorant les ancres #registration)
    let preRegUrl = '';
    const candidateLinks: { url: string; priority: number }[] = [];

    $1('a').each((_, el) => {
      const href = $1(el).attr('href');
      const txt = $1(el).text().toLowerCase();
      if (!href || href.startsWith('#')) return;
      const lowerHref = href.toLowerCase();
      // Ignorer les liens qui ne font qu'ajouter une ancre sur la même page
      const fullUrl = href.startsWith('http')
        ? href
        : href.startsWith('/')
        ? `${origin}${href}`
        : new URL(href, relatedUrl).toString();
      if (fullUrl.split('#')[0] === relatedUrl.split('#')[0]) return;

      if (lowerHref.includes('pre-registration') || txt.includes('pre-registration')) {
        candidateLinks.push({ url: fullUrl, priority: 1 });
      } else if (lowerHref.includes('/news/') && (lowerHref.includes('regist') || txt.includes('registration') || txt.includes('ticket'))) {
        candidateLinks.push({ url: fullUrl, priority: 2 });
      } else if (lowerHref.includes('registration') && (lowerHref.endsWith('.html') || lowerHref.endsWith('.php'))) {
        candidateLinks.push({ url: fullUrl, priority: 3 });
      }
    });

    candidateLinks.sort((a, b) => a.priority - b.priority);
    if (candidateLinks.length > 0) {
      preRegUrl = candidateLinks[0].url;
    }

    if (preRegUrl && preRegUrl !== relatedUrl) {
      const res2 = await fetch(preRegUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(6000),
        next: { revalidate: 0 },
      });
      if (res2.ok) {
        const html2 = await res2.text();
        const $2 = cheerio.load(html2);
        // Conserver aussi les URLs de liens à côté de leur texte pour que Gemini capture les liens Weeztix/etc.
        $2('a').each((_, a) => {
          const h = $2(a).attr('href');
          if (h && h.startsWith('http')) {
            $2(a).append(` (${h})`);
          }
        });
        return { text: $2('body').text().replace(/\s+/g, ' ').trim(), preRegUrl };
      }
    }

    return { text: $1('body').text().replace(/\s+/g, ' ').trim(), preRegUrl: relatedUrl };
  } catch {
    return null;
  }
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
    const relatedSiteCache = new Map<string, { text: string; preRegUrl: string } | null>();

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

          // Collecter tous les liens vers bandaicardgames-fest.com présents sur la page (souvent hors du bloc Date:)
          const pageFestLinks: string[] = [];
          $('a[href*="bandaicardgames-fest.com"]').each((_, aEl) => {
            const h = $(aEl).attr('href');
            if (h && h.startsWith('http') && !pageFestLinks.includes(h)) {
              pageFestLinks.push(h);
            }
          });

          let currentRegion: Region = 'International';

          $('h2, h3, h4, h5, dt, p, div, tr, li').each((_, el) => {
            const $el = $(el);
            const ownText = $el.clone().children().remove().end().text().replace(/\s+/g, ' ').trim();
            const fullText = $el.text().replace(/\s+/g, ' ').trim();

            if (fullText.length < 40) {
              const reg = detectRegion(fullText);
              if (reg) {
                currentRegion = reg;
                return;
              }
            }

            if (!/Date\s*:/i.test(fullText) || fullText.length > 900) return;
            const dateMatches = fullText.match(/Date\s*:/gi);
            if (dateMatches && dateMatches.length > 1) return;

            const dateMatch = fullText.match(/Date\s*:\s*([^\n]+?)(?=(?:Venue|Location|Link|Registration|Event|TO|ADMISSION|$))/i);
            const venueMatch = fullText.match(/(?:Venue|Location)\s*:\s*([^\n]+?)(?=(?:ADMISSION|Link|Registration|Invited|Players|\*|\[|$))/i);

            const dateStr = dateMatch ? dateMatch[1].trim() : '';
            if (!dateStr) return;

            const parsedDates = chrono.en.parse(dateStr);
            if (parsedDates.length === 0) return;
            const parsedDate = parsedDates[0].start.date();
            if (isNaN(parsedDate.getTime())) return;

            let registrationLink = '';
            let relatedFestUrl = '';

            $el.find('a').each((__, aEl) => {
              const href = $(aEl).attr('href');
              const aText = $(aEl).text().trim();
              if (!href || !href.startsWith('http')) return;
              if (href.includes('bandaicardgames-fest.com')) {
                relatedFestUrl = href;
              }
              if (
                /register|registration|ticket|sign.?up/i.test(aText) ||
                /weeztix|weezevent|organizedplay|humanitix|sangsang|rk9|eventbrite/i.test(href)
              ) {
                if (!registrationLink) registrationLink = href;
              }
            });

            const venueStr = (venueMatch ? venueMatch[1].trim() : currentRegion)
              .replace(/Address\s*:/gi, ' — ')
              .replace(/\s+/g, ' ')
              .slice(0, 110);

            // Déduire la région si la page ne l'a pas précisée (ex: BCG Fest London)
            let effectiveRegion: Region = currentRegion;
            const locAndTitle = `${pageTitle} ${venueStr}`.toLowerCase();
            if (effectiveRegion === 'International') {
              if (/london|excel|paris|france|madrid|spain|germany|utrecht|uk|europe/.test(locAndTitle)) {
                effectiveRegion = 'Europe';
              } else if (/orlando|orange county|dallas|philadelphia|usa|north america/.test(locAndTitle)) {
                effectiveRegion = 'North America';
              } else if (/melbourne|sydney|australia|oceania|flemington|docklands/.test(locAndTitle)) {
                effectiveRegion = 'Oceania';
              } else if (/mexico|puebla|brazil|latin america/.test(locAndTitle)) {
                effectiveRegion = 'Latin America';
              }
            }

            // Si aucun lien Fest trouvé dans le bloc, chercher un lien Fest sur la page correspondant à la ville
            if (!relatedFestUrl && pageFestLinks.length > 0) {
              if (/london|excel/.test(locAndTitle)) {
                relatedFestUrl = pageFestLinks.find((u) => u.toLowerCase().includes('/london')) || '';
              } else if (/orlando|orange county/.test(locAndTitle)) {
                relatedFestUrl = pageFestLinks.find((u) => u.toLowerCase().includes('/orlando')) || '';
              }
            }

            if (!registrationLink) {
              registrationLink =
                relatedFestUrl ||
                `${pageUrl}#${effectiveRegion.toLowerCase().replace(/\s+/g, '-')}-${parsedDate.toISOString().slice(0, 10)}`;
            }

            const organizerCandidate =
              ownText && ownText.length < 50 && !/Date|Venue|Link/i.test(ownText)
                ? ownText
                : 'Bandai / TO Officiel';

            const dedupKey = `${pageTitle}|${effectiveRegion}|${parsedDate.toISOString().slice(0, 10)}|${venueStr.slice(0, 25)}`;
            if (seenKeys.has(dedupKey)) return;
            seenKeys.add(dedupKey);

            const regionOpening = appPeriods[effectiveRegion];

            discoveredEvents.push({
              game: 'One Piece',
              region: effectiveRegion,
              name: `${pageTitle} (${effectiveRegion})`,
              date: parsedDate.toLocaleDateString('fr-FR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }),
              location: venueStr,
              organizer: organizerCandidate,
              registrationLink,
              sourcePage: pageUrl,
              relatedFestUrl: relatedFestUrl || null,
              rawPageText: fullBodyText,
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
    let geminiCalls = 0;
    const now = Date.now();

    for (const eventData of discoveredEvents) {
      const { rawPageText, relatedFestUrl, ...cleanEvent } = eventData;

      // 2-hop crawl si un site Fest (ex: bandaicardgames-fest.com/26-27/en/london/) est lié
      let combinedSourceText = rawPageText || '';
      if (relatedFestUrl && cleanEvent.timestamp > now) {
        if (!relatedSiteCache.has(relatedFestUrl)) {
          relatedSiteCache.set(relatedFestUrl, await crawlRelatedPreRegText(relatedFestUrl));
        }
        const crawled = relatedSiteCache.get(relatedFestUrl);
        if (crawled?.text) {
          combinedSourceText = `${crawled.text}\n\n${combinedSourceText}`;
          cleanEvent.sourcePage = crawled.preRegUrl || cleanEvent.sourcePage;
        }
      }

      const contentHash = crypto.createHash('sha256').update(combinedSourceText.slice(0, 18000)).digest('hex').slice(0, 16);

      const q = query(eventsRef, where('registrationLink', '==', cleanEvent.registrationLink));
      const snap = await getDocs(q);
      const existing = snap.empty ? null : snap.docs[0].data();

      // Appeler Gemini uniquement pour les événements futurs dont le contenu a changé (ou pas encore de vagues)
      let waves: RegistrationWave[] | undefined = existing?.registrationWaves;
      const needsGemini =
        cleanEvent.timestamp > now &&
        Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) &&
        geminiCalls < 15 &&
        (!existing || existing.contentHash !== contentHash || !Array.isArray(existing.registrationWaves) || existing.registrationWaves.length === 0);

      if (needsGemini) {
        geminiCalls++;
        const extracted = await extractRegistrationWavesWithGemini(combinedSourceText, {
          eventName: cleanEvent.name,
          region: cleanEvent.region,
          eventDate: cleanEvent.date,
          fallbackUrl: cleanEvent.registrationLink,
        });
        if (extracted.length > 0) {
          waves = extracted;
        }
      }

      // Déterminer la prochaine vague future pour le champ registrationOpeningDate (tri & bandeau)
      const nextFutureWave = Array.isArray(waves)
        ? waves.find((w) => new Date(w.opensAt).getTime() > now)
        : undefined;

      const finalPayload: Record<string, any> = {
        ...cleanEvent,
        contentHash,
        ...(waves && waves.length > 0 ? { registrationWaves: waves } : {}),
        ...(nextFutureWave ? { registrationOpeningDate: nextFutureWave.opensAt } : {}),
      };

      if (snap.empty) {
        await addDoc(eventsRef, finalPayload);
        added.push(`${cleanEvent.name} (${waves?.length || 0} vagues)`);
      } else {
        await updateDoc(snap.docs[0].ref, finalPayload);
        updated.push(`${cleanEvent.name} (${waves?.length || 0} vagues)`);
      }
    }

    return NextResponse.json({
      success: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      pagesScanned: pagesToScan.length,
      discoveredTotal: discoveredEvents.length,
      festSitesCrawled: Array.from(relatedSiteCache.entries()).map(([k, v]) => ({
        festUrl: k,
        preRegUrl: v?.preRegUrl || null,
      })),
      geminiCalls,
      newEventsAdded: added.length,
      updatedEvents: updated.length,
      added,
      updated,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
