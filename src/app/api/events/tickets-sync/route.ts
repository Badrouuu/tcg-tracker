import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs, doc, updateDoc, deleteField } from 'firebase/firestore';

function isAuthorized(req: Request): boolean {
  const isDev = process.env.NODE_ENV === 'development';
  const authHeader = req.headers.get('authorization');
  return isDev || authHeader === `Bearer ${process.env.CRON_SECRET}`;
}

/**
 * GET /api/events/tickets-sync
 * Retourne la liste des événements futurs ayant un lien de billetterie à inspecter par Playwright.
 */
export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  try {
    const snap = await getDocs(collection(db, 'events'));
    const now = Date.now();

    const events = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as any))
      .filter((ev) => {
        const isFuture = !ev.timestamp || ev.timestamp > now - 24 * 60 * 60 * 1000;
        const link = ev.registrationLink || '';
        const isExternalTicket =
          typeof link === 'string' &&
          link.startsWith('http') &&
          !link.includes('onepiece-cardgame.com') &&
          !link.includes('playriftbound.com');
        return isFuture && isExternalTicket;
      })
      .map((ev) => ({
        id: ev.id,
        name: ev.name,
        game: ev.game,
        region: ev.region || '',
        registrationLink: ev.registrationLink,
        timestamp: ev.timestamp || null,
        registrationOpeningDate: ev.registrationOpeningDate || null,
      }));

    return NextResponse.json({ success: true, count: events.length, events });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/events/tickets-sync
 * Reçoit les résultats du worker Playwright (tickets réels, prix, statut Sold Out / Available / Waitlist)
 * et met à jour Firestore. Nettoie aussi toute fausse date d'ouverture tombant le jour du tournoi.
 */
export async function POST(req: Request) {
  if (!isAuthorized(req)) {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  try {
    const { updates } = await req.json();
    if (!Array.isArray(updates)) {
      return NextResponse.json({ success: false, error: 'updates array required' }, { status: 400 });
    }

    let updatedCount = 0;

    for (const item of updates) {
      if (!item.id || !Array.isArray(item.tickets)) continue;

      const patch: Record<string, any> = {
        tickets: item.tickets,
        lastCheckedAt: new Date().toISOString(),
        checkedBy: 'playwright',
      };

      // Si Playwright confirme que des billets sont déjà en vente ou Sold Out (donc billetterie déjà ouverte),
      // ou si une ancienne date d'ouverture était erronée (jour du tournoi), on la nettoie.
      if (item.clearInvalidOpeningDate) {
        patch.registrationOpeningDate = deleteField();
      }

      await updateDoc(doc(db, 'events', item.id), patch);
      updatedCount++;
    }

    return NextResponse.json({ success: true, updatedCount });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
