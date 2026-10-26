import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { db } from '@/lib/firebase';
import { doc, updateDoc, getDoc, addDoc, collection } from 'firebase/firestore';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string, {
  apiVersion: '2026-09-30.endive' as any,
});

// Le webhook secret est fourni par Stripe quand tu configures le webhook dans le Dashboard
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

export async function POST(req: Request) {
  const payload = await req.text();
  const sig = req.headers.get('stripe-signature') as string;

  let event;

  try {
    if (!endpointSecret) {
      // Fallback dangereux (non recommandé en prod) si pas de secret configuré
      event = JSON.parse(payload);
    } else {
      event = stripe.webhooks.constructEvent(payload, sig, endpointSecret);
    }
  } catch (err: any) {
    console.error(`Webhook Error: ${err.message}`);
    return new NextResponse(`Webhook Error: ${err.message}`, { status: 400 });
  }

  // Gérer le succès du paiement
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    
    const applicationId = session.metadata?.applicationId;
    const carpoolId = session.metadata?.carpoolId;
    const passengerId = session.metadata?.passengerId;

    if (applicationId) {
      // 1. Mettre à jour le statut
      const appRef = doc(db, 'carpool_applications', applicationId);
      await updateDoc(appRef, { status: 'paid' });

      // 2. Envoyer une notification système au conducteur
      const carpoolSnap = await getDoc(doc(db, 'carpools', carpoolId as string));
      if (carpoolSnap.exists()) {
        const driverId = carpoolSnap.data().driverId;
        const passengerSnap = await getDoc(doc(db, 'users', passengerId as string));
        const passengerName = passengerSnap.exists() ? passengerSnap.data().pseudo : 'Un joueur';

        await addDoc(collection(db, "notifications"), {
          userId: driverId,
          type: "PAYMENT_RECEIVED",
          title: "Paiement reçu ! 💸",
          message: `${passengerName} vient de payer sa place pour le trajet. L'argent est sur ton compte Stripe.`,
          read: false,
          link: "/my-trips",
          createdAt: Date.now()
        });
      }
    }
  }

  return NextResponse.json({ received: true });
}
