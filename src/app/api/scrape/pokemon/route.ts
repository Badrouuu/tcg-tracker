import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where } from 'firebase/firestore';
import * as chrono from 'chrono-node';

const LIMITLESS_URL = 'https://limitlesstcg.com/tournaments/upcoming';

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const res = await fetch(LIMITLESS_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 0 },
    });
    if (!res.ok) throw new Error('Failed to fetch LimitlessTCG');
    const html = await res.text();
    const $ = cheerio.load(html);

    const scrapedEvents: any[] = [];

    $('table.data-table tbody tr').each((_, el) => {
      const tds = $(el).find('td');
      if (tds.length < 5) return;

      const rawDate = $(tds[0]).text().trim();
      const rawName = $(tds[2]).text().trim();
      let registrationLink = $(tds[4]).find('a').attr('href') || $(tds[2]).find('a').attr('href') || '';
      if (registrationLink && registrationLink.startsWith('/')) {
        registrationLink = `https://limitlesstcg.com${registrationLink}`;
      }

      const results = chrono.en.parse(rawDate);
      if (results.length === 0) return;
      const parsedDate = results[0].start.date();

      const nameParts = rawName.split(' ');
      const possibleCity = nameParts.slice(1).join(' ').trim();

      if (
        rawName.toLowerCase().includes('regional') ||
        rawName.toLowerCase().includes('international') ||
        rawName.toLowerCase().includes('special')
      ) {
        scrapedEvents.push({
          game: 'Pokémon',
          name: `Pokémon ${rawName}`,
          date: parsedDate.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
          location: possibleCity || 'International',
          organizer: 'Play! Pokémon',
          registrationLink,
          timestamp: parsedDate.getTime(),
          scrapedAt: new Date().toISOString(),
        });
      }
    });

    const eventsRef = collection(db, 'events');
    const added: string[] = [];

    for (const eventData of scrapedEvents) {
      if (!eventData.registrationLink) continue;

      const q = query(eventsRef, where('registrationLink', '==', eventData.registrationLink));
      const snap = await getDocs(q);

      if (snap.empty) {
        await addDoc(eventsRef, eventData);
        added.push(eventData.name);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Scraping LimitlessTCG (Pokémon) terminé',
      addedCount: added.length,
      added,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
