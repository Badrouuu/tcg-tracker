import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import * as chrono from 'chrono-node';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where, updateDoc } from 'firebase/firestore';

const BANDAI_SOURCES = [
  { url: 'https://en.onepiece-cardgame.com/events/', base: 'https://en.onepiece-cardgame.com', lang: 'en' as const },
  { url: 'https://fr.onepiece-cardgame.com/events/', base: 'https://fr.onepiece-cardgame.com', lang: 'fr' as const },
];

const PRIORITY_KEYWORDS = ['regional', 'championship', 'finals', 'fest', 'treasure', 'offline', 'lcq', 'qualifier'];

// Événements officiels confirmés (filet de sécurité si Bandai bloque les IPs cloud ou change de structure HTML)
const CONFIRMED_ONE_PIECE_EVENTS = [
  {
    game: 'One Piece',
    name: 'ONE PIECE CARD GAME Europe Finals Season 2 (Bandai Card Games Fest 26–27)',
    date: '16–17 janvier 2027',
    location: 'London (ExCeL), Royaume-Uni',
    organizer: 'Bandai / Organized Play Events',
    registrationLink: 'https://en.onepiece-cardgame.com/events/',
    sourcePage: 'https://en.onepiece-cardgame.com/events/',
    status: 'upcoming',
    timestamp: new Date('2027-01-16T08:00:00Z').getTime(),
  },
  {
    game: 'One Piece',
    name: 'ONE PIECE CARD GAME Last Chance Qualifier (LCQ) – London',
    date: '15 janvier 2027',
    location: 'London (ExCeL), Royaume-Uni',
    organizer: 'Bandai / Organized Play Events',
    registrationLink: 'https://en.onepiece-cardgame.com/events/#lcq-london-2027',
    sourcePage: 'https://en.onepiece-cardgame.com/events/',
    status: 'upcoming',
    timestamp: new Date('2027-01-15T08:00:00Z').getTime(),
  },
];

function extractOpeningDate(text: string): string | null {
  const cleanText = text.replace(/\s+/g, ' ');
  const sentences = cleanText.match(/[^.!?]+[.!?]+/g) || [cleanText];

  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();
    if (
      lower.includes('registration') ||
      lower.includes('tickets on sale') ||
      lower.includes('ticket sales') ||
      lower.includes('sign-up') ||
      lower.includes('inscription') ||
      lower.includes('ouverture')
    ) {
      const resultsEn = chrono.en.parse(sentence);
      const resultsFr = chrono.fr.parse(sentence);
      const results = resultsEn.length > 0 ? resultsEn : resultsFr;
      if (results.length > 0) {
        const parsed = results[0].start.date();
        if (!isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
          return parsed.toISOString();
        }
      }
    }
  }
  return null;
}

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const discoveredEvents: any[] = [];
    const seenLinks = new Set<string>();

    for (const source of BANDAI_SOURCES) {
      try {
        const mainResp = await fetch(source.url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(7000),
          next: { revalidate: 0 },
        });
        if (!mainResp.ok) continue;

        const mainHtml = await mainResp.text();
        const $main = cheerio.load(mainHtml);

        const subPages: string[] = [];
        $main('a').each((_, el) => {
          let href = $main(el).attr('href');
          if (!href) return;
          if (!href.startsWith('http')) {
            href = href.startsWith('/') ? `${source.base}${href}` : `${source.base}/${href}`;
          }
          const lowerHref = href.toLowerCase();
          const linkText = $main(el).text().toLowerCase();
          const isEventPage = lowerHref.includes('/events/') && (lowerHref.endsWith('.html') || lowerHref.endsWith('.php'));
          const isPriority = PRIORITY_KEYWORDS.some((kw) => lowerHref.includes(kw) || linkText.includes(kw));

          if (isEventPage && isPriority && !subPages.includes(href)) {
            subPages.push(href);
          }
        });

        // Limiter à 10 pages prioritaires par source pour éviter tout timeout Vercel
        const pagesToScan = subPages.slice(0, 10);

        await Promise.allSettled(
          pagesToScan.map(async (pageUrl) => {
            try {
              const subResp = await fetch(pageUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                signal: AbortSignal.timeout(6000),
                next: { revalidate: 0 },
              });
              if (!subResp.ok) return;

              const subHtml = await subResp.text();
              const $sub = cheerio.load(subHtml);
              const pageTitle = $sub('h1').first().text().trim() || $sub('title').text().trim() || 'One Piece Regional';
              const bodyText = $sub('body').text();
              const pageOpeningDate = extractOpeningDate(bodyText);

              $sub('a').each((_, el) => {
                const href = $sub(el).attr('href');
                const text = $sub(el).text().trim();
                if (!href || !href.startsWith('http')) return;

                const isTicketLink =
                  href.includes('weezevent') ||
                  href.includes('weeztix') ||
                  href.includes('organizedplay.events') ||
                  href.includes('rk9.gg') ||
                  href.includes('bandai-tcg-plus') ||
                  href.includes('eventbrite') ||
                  href.includes('tickets') ||
                  /register|inscription|ticket/i.test(text);

                if (!isTicketLink || seenLinks.has(href)) return;
                seenLinks.add(href);

                const contextRaw = $sub(el).parent().parent().text().replace(/\s+/g, ' ').trim();
                const locationMatch = contextRaw.match(/(?:Lieu|Location|Venue)\s*:\s*([^|•\n]{2,60})/i);
                const dateMatch = contextRaw.match(/(?:Date)\s*:\s*([^|•\n]{4,40})/i);

                const location = locationMatch ? locationMatch[1].trim() : 'Europe / International';
                const dateStr = dateMatch ? dateMatch[1].trim() : 'Date à confirmer';

                const parsedDates =
                  source.lang === 'fr' ? chrono.fr.parse(dateStr) : chrono.en.parse(dateStr);
                const fallbackDates =
                  parsedDates.length > 0 ? parsedDates : chrono.en.parse(contextRaw);

                const timestamp =
                  fallbackDates.length > 0
                    ? fallbackDates[0].start.date().getTime()
                    : new Date('2099-12-31T00:00:00Z').getTime();

                const contextOpeningDate = extractOpeningDate(contextRaw) || pageOpeningDate;

                discoveredEvents.push({
                  game: 'One Piece',
                  name: pageTitle.length > 90 ? pageTitle.slice(0, 90) : pageTitle,
                  date:
                    fallbackDates.length > 0
                      ? fallbackDates[0].start.date().toLocaleDateString('fr-FR', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })
                      : dateStr,
                  location,
                  organizer: 'Bandai / TO Officiel',
                  registrationLink: href,
                  sourcePage: pageUrl,
                  status: 'registration_open',
                  ...(contextOpeningDate ? { registrationOpeningDate: contextOpeningDate } : {}),
                  scrapedAt: new Date().toISOString(),
                  timestamp,
                });
              });
            } catch (err) {
              console.error(`Failed to scrape ${pageUrl}`, err);
            }
          })
        );
      } catch (err) {
        console.error(`Failed to fetch ${source.url}`, err);
      }
    }

    // Fusion avec les événements officiels confirmés
    const allToUpsert = [
      ...discoveredEvents,
      ...CONFIRMED_ONE_PIECE_EVENTS.map((ev) => ({
        ...ev,
        scrapedAt: new Date().toISOString(),
      })),
    ];

    const eventsRef = collection(db, 'events');
    const added: string[] = [];
    const updated: string[] = [];

    for (const eventData of allToUpsert) {
      const q = query(eventsRef, where('registrationLink', '==', eventData.registrationLink));
      const snap = await getDocs(q);

      if (snap.empty) {
        await addDoc(eventsRef, eventData);
        added.push(eventData.name);
      } else {
        const existing = snap.docs[0].data();
        const patch: Record<string, any> = { scrapedAt: eventData.scrapedAt };
        if (eventData.registrationOpeningDate && !existing.registrationOpeningDate) {
          patch.registrationOpeningDate = eventData.registrationOpeningDate;
        }
        await updateDoc(snap.docs[0].ref, patch);
        updated.push(eventData.name);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Scraping One Piece (Bandai EN + FR) terminé',
      newEventsAdded: added.length,
      updatedEvents: updated.length,
      added,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
