import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import * as chrono from 'chrono-node';
import { db } from '@/lib/firebase';
import { collection, getDocs, doc, updateDoc, addDoc, query, where, collectionGroup } from 'firebase/firestore';

// Parseur spécifique pour OPE Tickets (Organized Play Events)
function parseOPETickets(text: string) {
  const tickets: { type: string; price: string; status: 'Available' | 'Sold Out' | 'Unknown' }[] = [];
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const ticketIndices: number[] = [];
  
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase() === 'ticket' && lines[i+2]?.toLowerCase() === 'price') {
      ticketIndices.push(i);
    }
  }

  for (const idx of ticketIndices) {
    const typeName = lines[idx + 1];
    const price = lines[idx + 3] || '';
    let status: 'Available' | 'Sold Out' | 'Unknown' = 'Unknown';
    
    // Vérifier les lignes suivantes pour la quantité / statut
    for (let k = idx + 4; k < idx + 8 && k < lines.length; k++) {
      const l = lines[k].toLowerCase();
      if (l.includes('sold out')) {
        status = 'Sold Out';
        break;
      } else if (l.includes('available') || (parseInt(l) > 0 && !isNaN(parseInt(l)))) {
        status = 'Available';
        break;
      }
    }

    if (typeName && price) {
      tickets.push({
        type: typeName,
        price: price,
        status: status
      });
    }
  }

  return tickets;
}

// Parseur pour Weezevent (Victory Road, etc.)
function parseWeezevent(html: string, text: string) {
  const tickets: { type: string; price: string; status: 'Available' | 'Sold Out' | 'Unknown' }[] = [];
  if (text.includes('Waiting List') || text.includes('sold out') || text.includes('liste d\'attente')) {
    const match = text.match(/(\d+)\s+competitor tickets/i);
    const count = match ? `${match[1]} places` : 'Places Limitées';
    tickets.push({
      type: `Competitor Ticket (${count})`,
      price: 'Tarif Tournoi',
      status: 'Sold Out'
    });
  }
  return tickets;
}

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const eventsSnap = await getDocs(collection(db, 'events'));
    const updates: string[] = [];

    for (const eventDoc of eventsSnap.docs) {
      const event = eventDoc.data();
      const url = event.registrationLink;
      if (!url || !url.startsWith('http')) continue;

      try {
        const res = await fetch(url, { 
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          next: { revalidate: 0 }
        });
        if (!res.ok) continue;
        const html = await res.text();
        const $ = cheerio.load(html);
        const text = $('body').text();

        // 1. EXTRACTION DES DATES (NLP Chrono)
        if (!event.registrationOpeningDate) {
          const cleanText = text.replace(/\s+/g, ' ');
          const sentences = cleanText.match(/[^\.!\?]+[\.!\?]+/g) || [cleanText];
          for (const sentence of sentences) {
            const lower = sentence.toLowerCase();
            if (lower.includes('registration') || lower.includes('tickets on sale') || lower.includes('ouverture')) {
              const resultsEn = chrono.en.parse(sentence);
              const resultsFr = chrono.fr.parse(sentence);
              const results = resultsEn.length > 0 ? resultsEn : resultsFr;
              
              if (results.length > 0) {
                const parsedDate = results[0].start.date();
                if (parsedDate.getTime() > Date.now() && (!event.timestamp || parsedDate.getTime() < event.timestamp)) {
                  await updateDoc(doc(db, 'events', eventDoc.id), { registrationOpeningDate: parsedDate.toISOString() });
                  updates.push(`[${event.name}] Date trouvée : ${parsedDate.toISOString()}`);
                  break;
                }
              }
            }
          }
        }

        // 2. EXTRACTION DES TICKETS PAR TYPE DE BILLETTERIE
        let extractedTickets: { type: string; price: string; status: 'Available' | 'Sold Out' | 'Unknown' }[] = [];

        if (url.includes('tickets.organizedplay.events')) {
          extractedTickets = parseOPETickets(text);
        } else if (url.includes('weezevent.com')) {
          extractedTickets = parseWeezevent(html, text);
        } else {
          // Heuristique générique pour les autres billetteries
          // Ne marquer "Sold Out" que si la billetterie est DÉJÀ ouverte
          const isOpeningInFuture = event.registrationOpeningDate && new Date(event.registrationOpeningDate).getTime() > Date.now();
          const lower = text.toLowerCase();
          
          if (!isOpeningInFuture && (lower.includes('sold out') || lower.includes('complet') || lower.includes('épuisé'))) {
            extractedTickets.push({
              type: 'Inscription Tournoi',
              price: 'Tarif officiel',
              status: 'Sold Out'
            });
          }
        }

        if (extractedTickets.length > 0) {
          await updateDoc(doc(db, 'events', eventDoc.id), { tickets: extractedTickets });
          updates.push(`[${event.name}] ${extractedTickets.length} ticket(s) mis à jour depuis sa billetterie.`);

          // LOGIQUE DE NOTIFICATION
          // On vérifie si un ticket vient de passer "Available"
          const wasAvailable = event.tickets && event.tickets.some((t: any) => t.status === 'Available');
          const isNowAvailable = extractedTickets.some(t => t.status === 'Available');

          if (!wasAvailable && isNowAvailable) {
            // Trouver tous les abonnés à cet événement
            const followersSnap = await getDocs(query(collectionGroup(db, 'followed_events'), where('eventId', '==', eventDoc.id)));
            
            for (const followerDoc of followersSnap.docs) {
              const userId = followerDoc.ref.parent.parent?.id;
              if (userId) {
                await addDoc(collection(db, 'notifications'), {
                  userId,
                  type: 'TICKET_OPEN',
                  title: 'Billetterie Ouverte ! 🎟️',
                  message: `Des billets sont maintenant disponibles pour ${event.name}.`,
                  read: false,
                  link: event.registrationLink || '/',
                  createdAt: Date.now()
                });
              }
            }
            updates.push(`[${event.name}] Notification envoyée à ${followersSnap.docs.length} abonné(s) !`);
          }
        } else if (event.tickets) {
          // Nettoyer si plus aucun ticket
          await updateDoc(doc(db, 'events', eventDoc.id), { tickets: null });
        }

      } catch (err: any) {
        console.error(`Erreur lors du scraping du lien : ${url}`, err.message);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Scraping Billet/Date terminé pour chaque billetterie',
      totalEventsProcessed: eventsSnap.docs.length,
      updates
    });

  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
