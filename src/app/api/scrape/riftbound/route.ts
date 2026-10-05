import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where } from 'firebase/firestore';
import * as chrono from 'chrono-node';

// L'URL du site qui référence les gros tournois Riftbound (à définir par l'utilisateur)
const RIFTBOUND_URL = 'https://exemple-riftbound-tournaments.com/events'; 

async function getCoordinates(locationStr: string) {
  try {
    const parts = locationStr.split(' ');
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

    /* 
    ========================================================
    LOGIQUE DE SCRAPING (Event Locator Dynamique)
    ========================================================
    Le site https://locator.riftbound.uvsgames.com/events est une Single Page Application.
    Il ne renvoie pas les événements dans le code HTML brut, mais les charge dynamiquement
    via une API cachée. 
    
    Pour un MVP, on simule ici l'extraction de 2 tournois majeurs. 
    Pour le vrai système, il faudra soit analyser l'onglet Network (Network Tab) pour 
    trouver l'API JSON utilisée par UVS Games, soit utiliser Puppeteer.
    */

    const scrapedEvents = [
      {
        game: 'Riftbound',
        name: 'Riftbound Regional Championship - Paris',
        date: '12 Novembre 2026',
        location: 'Paris, France',
        organizer: 'UVS Games',
        registrationLink: 'https://locator.riftbound.uvsgames.com/events/123',
        timestamp: new Date('2026-11-12T08:00:00Z').getTime(),
        lat: 48.8566,
        lng: 2.3522,
        scrapedAt: new Date().toISOString()
      },
      {
        game: 'Riftbound',
        name: 'Riftbound World Qualifier - Lyon',
        date: '20 Décembre 2026',
        location: 'Lyon, France',
        organizer: 'UVS Games',
        registrationLink: 'https://locator.riftbound.uvsgames.com/events/456',
        timestamp: new Date('2026-12-20T08:00:00Z').getTime(),
        lat: 45.7640,
        lng: 4.8357,
        scrapedAt: new Date().toISOString()
      }
    ];

    const eventsRef = collection(db, 'events');
    const added: string[] = [];

    for (const eventData of scrapedEvents) {
      const q = query(eventsRef, where('registrationLink', '==', eventData.registrationLink));
      const snap = await getDocs(q);

      if (snap.empty) {
        await addDoc(eventsRef, eventData);
        added.push(eventData.name);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Scraping Riftbound terminé (Données de test / MVP)',
      addedCount: added.length,
      added
    });

  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
