import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import * as chrono from 'chrono-node';
import { db } from '@/lib/firebase';
import { collection, getDocs, doc, updateDoc } from 'firebase/firestore';

interface TicketInfo {
  type: string;
  price: string;
  status: 'Available' | 'Sold Out' | 'Unknown';
}

function parseOPETickets(text: string): TicketInfo[] {
  const tickets: TicketInfo[] = [];
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const ticketIndices: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase() === 'ticket' && lines[i + 2]?.toLowerCase() === 'price') {
      ticketIndices.push(i);
    }
  }

  for (const idx of ticketIndices) {
    const typeName = lines[idx + 1];
    const price = lines[idx + 3] || '';
    let status: 'Available' | 'Sold Out' | 'Unknown' = 'Unknown';

    for (let k = idx + 4; k < idx + 8 && k < lines.length; k++) {
      const l = lines[k].toLowerCase();
      if (l.includes('sold out')) {
        status = 'Sold Out';
        break;
      } else if (l.includes('available') || (parseInt(l, 10) > 0 && !isNaN(parseInt(l, 10)))) {
        status = 'Available';
        break;
      }
    }

    if (typeName && price) {
      tickets.push({ type: typeName, price, status });
    }
  }

  return tickets;
}

function parseWeezevent(text: string): TicketInfo[] {
  const tickets: TicketInfo[] = [];
  const lower = text.toLowerCase();
  if (lower.includes('waiting list') || lower.includes('sold out') || lower.includes("liste d'attente")) {
    const match = text.match(/(\d+)\s+competitor tickets/i);
    const count = match ? `${match[1]} places` : 'Places Limitées';
    tickets.push({
      type: `Competitor Ticket (${count})`,
      price: 'Tarif Tournoi',
      status: 'Sold Out',
    });
  }
  return tickets;
}

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const eventsSnap = await getDocs(collection(db, 'events'));
    const updates: string[] = [];
    const now = Date.now();

    // Ne scanner que les événements futurs ayant un lien HTTP valide
    const activeDocs = eventsSnap.docs.filter((d) => {
      const data = d.data();
      const url = data.registrationLink;
      const isFuture = !data.timestamp || data.timestamp > now - 24 * 60 * 60 * 1000;
      return isFuture && typeof url === 'string' && url.startsWith('http');
    });

    // Traitement par lots de 5 en parallèle pour rester largement sous le timeout Vercel
    const BATCH_SIZE = 5;
    for (let i = 0; i < activeDocs.length; i += BATCH_SIZE) {
      const batch = activeDocs.slice(i, i + BATCH_SIZE);

      await Promise.allSettled(
        batch.map(async (eventDoc) => {
          const event = eventDoc.data();
          const url: string = event.registrationLink;

          try {
            const res = await fetch(url, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              signal: AbortSignal.timeout(6000),
              next: { revalidate: 0 },
            });
            if (!res.ok) return;

            const html = await res.text();
            const $ = cheerio.load(html);
            const text = $('body').text();

            let openingDateIso: string | undefined = event.registrationOpeningDate;

            // 1. Extraction stricte de la date d'ouverture de billetterie (uniquement si explicitement "tickets on sale"
            // et au moins 48h avant le jour du tournoi pour ne JAMAIS confondre avec le check-in sur place)
            if (!openingDateIso) {
              const cleanText = text.replace(/\s+/g, ' ');
              const sentences = cleanText.match(/[^.!?]+[.!?]+/g) || [cleanText];
              for (const sentence of sentences) {
                const lower = sentence.toLowerCase();
                if (
                  lower.includes('tickets on sale') ||
                  lower.includes('ticket sales open') ||
                  lower.includes('ticket sales start') ||
                  lower.includes('ouverture de la billetterie')
                ) {
                  const resultsEn = chrono.en.parse(sentence);
                  const resultsFr = chrono.fr.parse(sentence);
                  const results = resultsEn.length > 0 ? resultsEn : resultsFr;

                  if (results.length > 0) {
                    const parsedDate = results[0].start.date();
                    const twoDaysBeforeEvent = event.timestamp
                      ? event.timestamp - 48 * 60 * 60 * 1000
                      : Infinity;
                    if (parsedDate.getTime() > now && parsedDate.getTime() < twoDaysBeforeEvent) {
                      openingDateIso = parsedDate.toISOString();
                      await updateDoc(doc(db, 'events', eventDoc.id), {
                        registrationOpeningDate: openingDateIso,
                      });
                      updates.push(`[${event.name}] Date d'ouverture trouvée : ${openingDateIso}`);
                      break;
                    }
                  }
                }
              }
            }

            // 2. Extraction du statut des billets
            let extractedTickets: TicketInfo[] = [];
            const isOpeningInFuture = openingDateIso && new Date(openingDateIso).getTime() > now;

            if (url.includes('tickets.organizedplay.events')) {
              extractedTickets = parseOPETickets(text);
            } else if (url.includes('weezevent.com')) {
              extractedTickets = parseWeezevent(text);
            } else if (!isOpeningInFuture) {
              const lower = text.toLowerCase();
              if (lower.includes('sold out') || lower.includes('complet') || lower.includes('épuisé')) {
                extractedTickets.push({
                  type: 'Inscription Tournoi',
                  price: 'Tarif officiel',
                  status: 'Sold Out',
                });
              }
            }

            if (extractedTickets.length > 0) {
              await updateDoc(doc(db, 'events', eventDoc.id), {
                tickets: extractedTickets,
                lastCheckedAt: new Date().toISOString(),
              });
              updates.push(`[${event.name}] ${extractedTickets.length} ticket(s) mis à jour.`);
            }
          } catch (e) {
            console.error(`Erreur scraping billetterie pour ${event.name}:`, e);
          }
        })
      );
    }

    return NextResponse.json({
      success: true,
      scanned: activeDocs.length,
      updatedCount: updates.length,
      updates,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
