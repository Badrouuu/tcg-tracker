import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where } from 'firebase/firestore';

const BANDAI_EVENTS_URL = 'https://fr.onepiece-cardgame.com/events/';
const BASE_URL = 'https://fr.onepiece-cardgame.com';

// Fonction pour récupérer les coordonnées GPS de la ville
async function getCoordinates(locationStr: string) {
  try {
    // On prend souvent les 2 derniers éléments (Ville, Pays) pour avoir un résultat précis sans nom de rue complexe
    const parts = locationStr.split(',');
    const query = parts.slice(-2).join(',').trim();
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`, {
      headers: { 'User-Agent': 'TCG-Tracker-App' } // Nominatim exige un User-Agent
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
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const mainResponse = await fetch(BANDAI_EVENTS_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });

    if (!mainResponse.ok) throw new Error('Failed to fetch main page');
    const mainHtml = await mainResponse.text();
    const $main = cheerio.load(mainHtml);
    
    const eventLinks: string[] = [];
    $main('a').each((i, el) => {
      let href = $main(el).attr('href');
      if (href && href.includes('/events/') && href.endsWith('.html')) {
        if (!href.startsWith('http')) href = BASE_URL + href;
        if (!eventLinks.includes(href)) eventLinks.push(href);
      }
    });

    const allEvents: any[] = [];
    const eventsRef = collection(db, 'events');

    for (const link of eventLinks) {
      try {
        const subResp = await fetch(link, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!subResp.ok) continue;
        
        const subHtml = await subResp.text();
        const $sub = cheerio.load(subHtml);
        
        // Extraction du titre de la sous-page pour nommer l'événement
        const pageTitle = $sub('h1').text().trim() || $sub('h2').first().text().trim() || "Tournoi One Piece";
        
        // On récupère les <a>
        const links = $sub('a').toArray();
        for (const el of links) {
          const href = $sub(el).attr('href');
          const text = $sub(el).text().trim();
          
          if (href && (href.includes('weezevent') || href.includes('weeztix') || href.includes('tickets') || href.includes('shop') || text.includes('Inscription'))) {
            
            const contextRaw = $sub(el).parent().parent().text().replace(/\s+/g, ' ').trim();
            
            // Regex améliorée pour extraire proprement
            const organizerMatch = contextRaw.match(/^(.*?)\s*Date\s*:/i);
            let organizer = organizerMatch && organizerMatch[1].trim() ? organizerMatch[1].trim() : "Organisateur Local / Bandai";
            if (organizer.length > 40) organizer = "Organisateur Local / Bandai";
            
            const locationMatch = contextRaw.match(/Lieu\s*:\s*(.*?)(?:Lien|$)/i);
            const dateMatch = contextRaw.match(/Date\s*:\s*(.*?)(?:Lieu|$)/i);

            const location = locationMatch ? locationMatch[1].trim() : "Lieu Inconnu";
            const dateStr = dateMatch ? dateMatch[1].replace(':', '').trim() : "Date Inconnue";

            // Calcul d'un timestamp pour le tri
            let timestamp = new Date("2099-12-31").getTime();
            try {
              const months: any = { "janvier": "01", "février": "02", "mars": "03", "avril": "04", "mai": "05", "juin": "06", "juillet": "07", "août": "08", "septembre": "09", "octobre": "10", "novembre": "11", "décembre": "12" };
              const yearMatch = dateStr.match(/\d{4}/);
              const year = yearMatch ? yearMatch[0] : new Date().getFullYear().toString();
              let month = "01";
              for (const [m, val] of Object.entries(months)) {
                if (dateStr.toLowerCase().includes(m)) { month = val as string; break; }
              }
              const dayMatch = dateStr.match(/\d{1,2}/);
              const day = dayMatch ? dayMatch[0].padStart(2, '0') : "01";
              timestamp = new Date(`${year}-${month}-${day}T00:00:00Z`).getTime();
            } catch (e) {}

            // Récupération des coordonnées GPS
            const coords = await getCoordinates(location);

            const eventData = {
              game: "One Piece",
              name: `${pageTitle} - ${organizer}`,
              date: dateStr,
              location: location,
              lat: coords.lat,
              lng: coords.lng,
              organizer: organizer,
              registrationLink: href,
              status: "registration_open",
              sourcePage: link,
              scrapedAt: new Date().toISOString(),
              timestamp: timestamp
            };
            
            // Vérifier les doublons
            const q = query(eventsRef, where("registrationLink", "==", href));
            const querySnapshot = await getDocs(q);
            
            if (querySnapshot.empty) {
              await addDoc(eventsRef, eventData);
              allEvents.push(eventData);
            }
          }
        }
      } catch (e) {
        console.error(`Failed to scrape sub-page ${link}`, e);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Scraping terminé et sauvegardé dans Firestore',
      newEventsAdded: allEvents.length,
      data: allEvents
    });
    
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
