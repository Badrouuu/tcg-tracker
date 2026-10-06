import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { db } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string, {
  apiVersion: '2024-06-20',
});

export async function POST(req: Request) {
  try {
    const { applicationId, carpoolId, passengerId } = await req.json();

    // 1. Récupérer les infos du trajet et de la demande
    const carpoolSnap = await getDoc(doc(db, 'carpools', carpoolId));
    const appSnap = await getDoc(doc(db, 'carpool_applications', applicationId));
    
    if (!carpoolSnap.exists() || !appSnap.exists()) {
      return new NextResponse("Not found", { status: 404 });
    }

    const carpool = carpoolSnap.data();
    const application = appSnap.data();

    // 2. Récupérer l'ID Stripe du conducteur
    const driverSnap = await getDoc(doc(db, 'users', carpool.driverId));
    if (!driverSnap.exists()) return new NextResponse("Driver not found", { status: 404 });
    
    const stripeAccountId = driverSnap.data().stripeAccountId;
    if (!stripeAccountId) {
      return NextResponse.json({ error: "Le conducteur n'a pas encore configuré son compte Stripe." }, { status: 400 });
    }

    // 3. Calcul des prix (Le conducteur reçoit son prix, la plateforme prend 15% au passager)
    const basePrice = application.agreedPrice ? Number(application.agreedPrice) : Number(carpool.price);
    const platformFee = Math.round(basePrice * 0.15 * 100); // 15% en centimes
    const driverAmount = Math.round(basePrice * 100); // Prix du conducteur en centimes
    const totalPrice = driverAmount + platformFee; // Ce que paie le passager

    const host = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

    // 4. Créer la session Checkout Stripe
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [
        {
          price_data: {
            currency: 'eur',
            product_data: {
              name: `Covoiturage avec ${carpool.driverPseudo}`,
              description: `Départ: ${carpool.fromCity} - Date: ${carpool.departureDate}`,
            },
            unit_amount: totalPrice,
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        application_fee_amount: platformFee,
        transfer_data: {
          destination: stripeAccountId,
        },
      },
      metadata: {
        applicationId,
        carpoolId,
        passengerId
      },
      success_url: `${host}/my-trips?payment=success`,
      cancel_url: `${host}/my-trips?payment=canceled`,
    });

    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    console.error("Stripe Checkout Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
