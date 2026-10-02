"use client";

import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, query, where, getDocs, doc, getDoc, addDoc, orderBy } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

// Icône de Carte TCG stylisée
const TCGCardIcon = ({ filled, onClick, interactive }: { filled: boolean, onClick?: () => void, interactive?: boolean }) => (
  <svg 
    onClick={onClick}
    width="24" height="32" viewBox="0 0 24 32" 
    className={`${interactive ? 'cursor-pointer hover:scale-110' : ''} transition-all ${filled ? 'fill-blue-500 stroke-blue-700' : 'fill-muted stroke-muted-foreground'}`} 
    strokeWidth="2"
  >
    <rect x="2" y="2" width="20" height="28" rx="3" />
    <circle cx="12" cy="12" r="4" fillOpacity="0.4" className={filled ? "fill-white" : "fill-transparent"} />
    <rect x="6" y="22" width="12" height="3" rx="1" fillOpacity="0.4" className={filled ? "fill-white" : "fill-transparent"} />
  </svg>
);

interface UserProfile {
  uid: string;
  pseudo: string;
  avatarUrl: string;
  city: string;
  hasCar: boolean;
}

interface Review {
  id: string;
  authorId: string;
  authorPseudo: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export default function PublicProfilePage({ params }: { params: { uid: string } }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [carpools, setCarpools] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);

  // Formulaire d'avis
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const [canReview, setCanReview] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setCurrentUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (currentUser && currentUser.uid !== params.uid) {
      const checkReviewEligibility = async () => {
        const q1 = query(collection(db, "carpool_applications"), where("driverId", "==", currentUser.uid), where("passengerId", "==", params.uid), where("status", "==", "accepted"));
        const q2 = query(collection(db, "carpool_applications"), where("driverId", "==", params.uid), where("passengerId", "==", currentUser.uid), where("status", "==", "accepted"));
        const [s1, s2] = await Promise.all([getDocs(q1), getDocs(q2)]);
        if (!s1.empty || !s2.empty) setCanReview(true);
      };
      checkReviewEligibility();
    }
  }, [currentUser, params.uid]);

  const loadData = async () => {
    setLoading(true);
    try {
      // 1. Profil
      const pDoc = await getDoc(doc(db, "users", params.uid));
      if (pDoc.exists()) setProfile(pDoc.data() as UserProfile);

      // 2. Trajets proposés
      const qCarpools = query(collection(db, "carpools"), where("driverId", "==", params.uid));
      const snapCarpools = await getDocs(qCarpools);
      setCarpools(snapCarpools.docs.map(d => ({ id: d.id, ...d.data() })));

      // 3. Événements suivis
      const snapFollows = await getDocs(collection(db, `users/${params.uid}/followed_events`));
      const eventIds = snapFollows.docs.map(d => d.id);
      if (eventIds.length > 0) {
        const allEvents = await getDocs(collection(db, "events"));
        const evs: any[] = [];
        allEvents.forEach(d => {
          if (eventIds.includes(d.id)) evs.push({ id: d.id, ...d.data() });
        });
        setEvents(evs);
      }

      // 4. Avis
      const qReviews = query(collection(db, "reviews"), where("targetUserId", "==", params.uid));
      const snapReviews = await getDocs(qReviews);
      setReviews(snapReviews.docs.map(d => ({ id: d.id, ...d.data() } as Review)));

    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [params.uid]);

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || submittingReview) return;
    setSubmittingReview(true);
    try {
      const uDoc = await getDoc(doc(db, "users", currentUser.uid));
      const authorPseudo = uDoc.exists() ? uDoc.data().pseudo : "Joueur";
      
      await addDoc(collection(db, "reviews"), {
        targetUserId: params.uid,
        authorId: currentUser.uid,
        authorPseudo,
        rating: newRating,
        comment: newComment,
        createdAt: new Date().toISOString()
      });
      
      setNewComment("");
      setNewRating(5);
      await loadData();
    } catch (e) {
      alert("Erreur lors de l'envoi de l'avis.");
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) return <div className="flex justify-center p-12"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div></div>;
  if (!profile) return <div className="text-center p-12">Joueur introuvable.</div>;

  const averageRating = reviews.length > 0 
    ? (reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length).toFixed(1) 
    : "Nouveau";

  return (
    <div className="w-full max-w-4xl flex flex-col gap-8 mt-8">
      
      {/* En-tête du profil */}
      <Card>
        <CardContent className="pt-6 flex flex-col md:flex-row items-center md:items-start gap-6">
          <Avatar className="h-32 w-32 shadow-md border-4 border-muted">
            <AvatarImage src={profile.avatarUrl} className="object-cover" />
            <AvatarFallback className="text-3xl font-bold bg-primary text-primary-foreground">
              {profile.pseudo.substring(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          
          <div className="flex flex-col items-center md:items-start text-center md:text-left flex-1">
            <h1 className="text-3xl font-extrabold">{profile.pseudo}</h1>
            <p className="text-muted-foreground mt-1">📍 {profile.city || "Ville non renseignée"}</p>
            {profile.hasCar && (
              <span className="mt-3 text-sm font-semibold bg-green-100 text-green-800 px-3 py-1 rounded-full">
                🚗 Véhiculé(e) (Propose du covoiturage)
              </span>
            )}
          </div>
          
          <div className="bg-muted p-4 rounded-xl flex flex-col items-center min-w-[120px]">
            <span className="text-sm font-bold text-muted-foreground uppercase">Réputation</span>
            <div className="flex items-center gap-1 mt-2">
              <span className="text-2xl font-black">{averageRating}</span>
            </div>
            <span className="text-xs text-muted-foreground mt-1">({reviews.length} avis)</span>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        
        {/* Historique Trajets & Events */}
        <div className="space-y-8">
          <section>
            <h2 className="text-xl font-bold mb-4">Trajets Proposés ({carpools.length})</h2>
            {carpools.length === 0 ? <p className="text-muted-foreground text-sm">Aucun trajet proposé.</p> : (
              <div className="space-y-3">
                {carpools.map(cp => (
                  <div key={cp.id} className="p-3 border rounded-lg bg-card shadow-sm text-sm">
                    <p className="font-semibold text-blue-600">Départ de {cp.fromCity} ({cp.departureTime})</p>
                    <p className="text-muted-foreground">Aller: {cp.departureDate}</p>
                    <p className="font-medium mt-1">Places : {cp.seats}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="text-xl font-bold mb-4">Tournois Suivis ({events.length})</h2>
            {events.length === 0 ? <p className="text-muted-foreground text-sm">Aucun événement suivi.</p> : (
              <div className="space-y-3">
                {events.map(ev => (
                  <div key={ev.id} className="p-3 border rounded-lg bg-card shadow-sm text-sm">
                    <p className="font-bold">{ev.name}</p>
                    <p className="text-muted-foreground text-xs mt-1">{ev.date} - {ev.location}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Section Avis */}
        <div className="space-y-6">
          <h2 className="text-xl font-bold">Avis de la communauté</h2>
          
          {/* Formulaire pour laisser un avis (si connecté et pas son propre profil) */}
          {currentUser && currentUser.uid !== params.uid && (
            canReview ? (
              <Card className="bg-primary/5 border-primary/20">
                <CardContent className="pt-6">
                  <form onSubmit={submitReview} className="space-y-4">
                    <div className="flex flex-col gap-2">
                      <span className="text-sm font-semibold">Donner une note (Cartes) :</span>
                      <div className="flex gap-2">
                        {[1, 2, 3, 4, 5].map(star => (
                          <TCGCardIcon 
                            key={star} 
                            filled={star <= newRating} 
                            interactive 
                            onClick={() => setNewRating(star)} 
                          />
                        ))}
                      </div>
                    </div>
                    <Input 
                      placeholder="Laisse un commentaire sur ce joueur/conducteur..." 
                      value={newComment}
                      onChange={e => setNewComment(e.target.value)}
                      required
                    />
                    <Button type="submit" disabled={submittingReview} className="w-full font-bold">
                      {submittingReview ? "Envoi..." : "Publier l'avis"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            ) : (
              <Card className="bg-muted/50 border-muted">
                <CardContent className="py-6 text-center">
                  <span className="text-2xl mb-2 block">🔒</span>
                  <p className="text-sm text-muted-foreground font-medium">Tu dois avoir effectué un trajet avec ce joueur (candidature acceptée) pour pouvoir lui laisser un avis.</p>
                </CardContent>
              </Card>
            )
          )}

          {/* Liste des avis */}
          <div className="space-y-4">
            {reviews.length === 0 ? (
              <p className="text-muted-foreground text-sm italic">Aucun avis pour le moment. Sois le premier à noter ce joueur !</p>
            ) : (
              reviews.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map(r => (
                <div key={r.id} className="p-4 border rounded-xl bg-card shadow-sm">
                  <div className="flex justify-between items-start mb-2">
                    <span className="font-bold text-sm">{r.authorPseudo}</span>
                    <div className="flex gap-1">
                      {[...Array(5)].map((_, i) => (
                        <div key={i} className="scale-75 origin-top-right">
                          <TCGCardIcon filled={i < r.rating} />
                        </div>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">{r.comment}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
