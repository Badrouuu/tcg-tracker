import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { db } from '@/lib/firebase';
import { doc, getDoc, updateDoc } from 'firebase/firestore';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string, {
  apiVersion: '2026-09-30.endive' as any,
});

export async function POST(req: Request) {
  try {
    const { userId } = await req.json();
    if (!userId) return new NextResponse("User ID required", { status: 400 });

    const userRef = doc(db, 'users', userId);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return new NextResponse("User not found", { status: 404 });

    const userData = userSnap.data();
    let accountId = userData.stripeAccountId;

    // Si le joueur n'a pas encore de compte Stripe, on en crée un
    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        country: 'FR',
        email: userData.email,
        business_type: 'individual',
        business_profile: {
          url: 'https://tcg-tracker.com', // On donne l'URL de NOTRE appli
          product_description: 'Partage de frais de covoiturage pour tournois de cartes.',
        },
        capabilities: {
          transfers: { requested: true },
        },
      });
      accountId = account.id;
      await updateDoc(userRef, { stripeAccountId: accountId });
    }

    // Générer le lien d'onboarding (pour qu'il rentre son RIB)
    const host = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
    const accountLink = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${host}/profile?stripe=refresh`,
      return_url: `${host}/profile?stripe=success`,
      type: 'account_onboarding',
    });

    return NextResponse.json({ url: accountLink.url });
  } catch (error: any) {
    console.error("Stripe Onboarding Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
