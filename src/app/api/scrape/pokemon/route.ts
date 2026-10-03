import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where } from 'firebase/firestore';
import * as chrono from 'chrono-node';

const LIMITLESS_URL = 'https://limitlesstcg.com/tournaments/upcoming';

// Fonction pour récupérer les coordonnées GPS de la ville
async function getCoordinates(locationStr: string) {
  try {
    const parts = locationStr.split(' ');
    // On extrait le dernier ou les deux derniers mots (la ville/le pays souvent)
    const queryStr = parts.slice(-2).join(' ').trim();
    if (!queryStr) return { lat: null, lng: null };

    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(queryStr)}`, {
      headers: { 'User-Agent': 'TCG-Tracker-App' }
    });
    const data = await res.json();
    if (data && data.length > 0) {
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
  } catch (e) {}
  return { lat: null, lng: null };
}

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';
    
    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const res = await fetch(LIMITLESS_URL, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
    if (!res.ok) throw new Error('Failed to fetch LimitlessTCG');
    const html = await res.text();
    const $ = cheerio.load(html);

    const scrapedEvents: any[] = [];
    
    // Limitless place ses tournois dans un tableau `.data-table`
    $('table.data-table tbody tr').each((i, el) => {
      const tds = $(el).find('td');
      if (tds.length < 5) return; // Ignore les lignes mal formatées

      const rawDate = $(tds[0]).text().trim();
      const rawName = $(tds[2]).text().trim();
      let registrationLink = $(tds[4]).find('a').attr('href') || $(tds[2]).find('a').attr('href') || '';
      if (registrationLink && registrationLink.startsWith('/')) {
        registrationLink = `https://limitlesstcg.com${registrationLink}`;
      }
      
      // Nettoyage de la date avec chrono-node
      const results = chrono.en.parse(rawDate);
      if (results.length === 0) return;
      const parsedDate = results[0].start.date();

      // Nettoyage du nom pour extraire la ville (ex: "Regional Nice" -> Ville: "Nice")
      const nameParts = rawName.split(' ');
      const possibleCity = nameParts.slice(1).join(' ').trim(); 
      
      if (rawName.toLowerCase().includes('regional') || rawName.toLowerCase().includes('international') || rawName.toLowerCase().includes('special')) {
        scrapedEvents.push({
          game: 'Pokémon',
          name: `Pokémon ${rawName}`,
          date: parsedDate.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
          location: possibleCity || 'Unknown',
          organizer: 'Play! Pokémon',
          registrationLink: registrationLink,
          timestamp: parsedDate.getTime(),
          scrapedAt: new Date().toISOString()
        });
      }
    });

    const eventsRef = collection(db, 'events');
    const added: string[] = [];

    // Boucle asynchrone pour traiter la géolocalisation et l'anti-doublon
    for (const eventData of scrapedEvents) {
      if (!eventData.registrationLink) continue; // On ignore les événements sans lien de billetterie

      const q = query(eventsRef, where('registrationLink', '==', eventData.registrationLink));
      const snap = await getDocs(q);

      if (snap.empty) {
        const coords = await getCoordinates(eventData.location);
        eventData.lat = coords.lat;
        eventData.lng = coords.lng;

        await addDoc(eventsRef, eventData);
        added.push(eventData.name);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Scraping Pokémon terminé',
      addedCount: added.length,
      added
    });

  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
