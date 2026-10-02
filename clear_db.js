require('dotenv').config({ path: '.env.local' });
const { initializeApp } = require('firebase/app');
const { getFirestore, collection, getDocs, deleteDoc } = require('firebase/firestore');

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function clear() {
  try {
    console.log("Effacement de la DB pour rafraichissement...");
    const snap = await getDocs(collection(db, 'events'));
    let count = 0;
    for (const doc of snap.docs) {
      await deleteDoc(doc.ref);
      count++;
    }
    console.log(count + " documents supprimés avec succès.");
  } catch (e) {
    console.error("Erreur:", e.message);
  }
}
clear();
