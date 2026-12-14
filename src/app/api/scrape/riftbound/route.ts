import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, addDoc, getDocs, query, where, updateDoc } from 'firebase/firestore';

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const scrapedEvents = [
      {
        game: 'Riftbound',
        region: 'North America',
        name: 'Riftbound Regional Philadelphia',
        date: '12 Février 2027',
        location: 'Philadelphia, États-Unis',
        organizer: 'Riot Games',
        registrationLink: 'https://playriftbound.com/events',
        sourcePage: 'https://playriftbound.com/events',
        timestamp: new Date('2027-02-12T08:00:00Z').getTime(),
        scrapedAt: new Date().toISOString(),
      },
      {
        game: 'Riftbound',
        region: 'Europe',
        name: 'Riftbound Regional Madrid',
        date: '26 Février 2027',
        location: 'Madrid, Espagne',
        organizer: 'Riot Games',
        registrationLink: 'https://playriftbound.com/events',
        sourcePage: 'https://playriftbound.com/events',
        timestamp: new Date('2027-02-26T08:00:00Z').getTime(),
        scrapedAt: new Date().toISOString(),
      },
      {
        game: 'Riftbound',
        region: 'North America',
        name: 'Riftbound Continental Dallas',
        date: '26 Mars 2027',
        location: 'Dallas, États-Unis',
        organizer: 'Riot Games',
        registrationLink: 'https://playriftbound.com/events',
        sourcePage: 'https://playriftbound.com/events',
        timestamp: new Date('2027-03-26T08:00:00Z').getTime(),
        scrapedAt: new Date().toISOString(),
      },
    ];

    const eventsRef = collection(db, 'events');
    const added: string[] = [];

    for (const eventData of scrapedEvents) {
      const q = query(eventsRef, where('name', '==', eventData.name));
      const snap = await getDocs(q);

      if (snap.empty) {
        await addDoc(eventsRef, eventData);
        added.push(eventData.name);
      } else {
        await updateDoc(snap.docs[0].ref, {
          region: eventData.region,
          registrationLink: eventData.registrationLink,
          sourcePage: eventData.sourcePage,
          scrapedAt: eventData.scrapedAt,
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Mise à jour Riftbound terminée (Saison 2027)',
      addedCount: added.length,
      added,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
