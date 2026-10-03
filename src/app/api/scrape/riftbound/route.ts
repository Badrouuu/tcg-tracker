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
    LOGIQUE DE SCRAPING À IMPLÉMENTER
    ========================================================
    Il nous faut l'URL exacte et la structure HTML du site 
    communautaire Riftbound pour extraire les dates, 
    noms, villes et liens.
    */

    return NextResponse.json({
      success: true,
      message: 'Scraper Riftbound prêt (En attente de l\'URL cible)',
      addedCount: 0,
      added: []
    });

  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
