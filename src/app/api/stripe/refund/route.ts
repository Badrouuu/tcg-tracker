import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { db } from '@/lib/firebase';
import { doc, getDoc, updateDoc, runTransaction, addDoc, collection } from 'firebase/firestore';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string, {
  apiVersion: '2026-09-30.endive' as any,
});

export async function POST(req: Request) {
  try {
    const { applicationId, reason, cancelledBy } = await req.json();

    if (!applicationId) {
      return new NextResponse("Application ID requis", { status: 400 });
    }

    const appRef = doc(db, 'carpool_applications', applicationId);
    const appSnap = await getDoc(appRef);

    if (!appSnap.exists()) {
      return new NextResponse("Candidature introuvable", { status: 404 });
    }

    const application = appSnap.data();

    // 1. Si la réservation a été payée via Stripe, effectuer le remboursement
    if (application.status === 'paid' && application.stripePaymentIntentId) {
      try {
        await stripe.refunds.create({
          payment_intent: application.stripePaymentIntentId,
          reason: 'requested_by_customer',
        });
      } catch (stripeErr: any) {
        console.error("Erreur remboursement Stripe:", stripeErr);
        return NextResponse.json({ error: "Échec du remboursement bancaire: " + stripeErr.message }, { status: 500 });
      }
    }

    // 2. Transaction Firestore : Réincrémenter les places et changer le statut
    const carpoolRef = doc(db, 'carpools', application.carpoolId);

    await runTransaction(db, async (transaction) => {
      const carpoolDoc = await transaction.get(carpoolRef);
      if (carpoolDoc.exists() && application.status === 'paid') {
        const currentSeats = carpoolDoc.data().seats || 0;
        transaction.update(carpoolRef, { seats: currentSeats + 1 });
      }
      transaction.update(appRef, {
        status: 'cancelled',
        cancelledBy: cancelledBy || 'user',
        cancelReason: reason || 'Annulation du trajet',
        cancelledAt: new Date().toISOString()
      });
    });

    // 3. Notification
    const targetUserId = cancelledBy === 'driver' ? application.passengerId : application.driverId;
    await addDoc(collection(db, "notifications"), {
      userId: targetUserId,
      type: "TRIP_CANCELLED",
      title: "Trajet Annulé ❌",
      message: cancelledBy === 'driver' 
        ? "Le conducteur a annulé le trajet. Ton paiement a été intégralement remboursé."
        : "Un passager a annulé sa place. La place a été remise en disponibilité.",
      read: false,
      link: "/my-trips",
      createdAt: Date.now()
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Erreur annulation:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
