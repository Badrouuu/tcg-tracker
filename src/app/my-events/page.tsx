"use client";

import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, query, getDocs, doc, deleteDoc, onSnapshot } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import Link from "next/link";

interface TCGEvent {
  id: string;
  game: string;
  name: string;
  date: string;
  location: string;
  organizer: string;
  registrationLink: string;
  timestamp?: number;
  scrapedAt?: string;
}

export default function MyEventsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [events, setEvents] = useState<TCGEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const qFollows = query(collection(db, `users/${currentUser.uid}/followed_events`));
        const unsubFollows = onSnapshot(qFollows, async (snap) => {
          const eventIds = snap.docs.map(d => d.id);
          if (eventIds.length > 0) {
            // MVP Simplifié: On télécharge tous les événements et on filtre localement
            // pour contourner la limite Firebase des 10 arguments dans un clause "in"
            const allEventsSnap = await getDocs(collection(db, "events"));
            const followedEventsData: TCGEvent[] = [];
            allEventsSnap.forEach(doc => {
              if (eventIds.includes(doc.id)) {
                followedEventsData.push({ id: doc.id, ...doc.data() } as TCGEvent);
              }
            });
            // Tri pour mettre les passés à la fin
            const now = Date.now();
            followedEventsData.sort((a, b) => {
              const timeA = a.timestamp || new Date(a.scrapedAt || 0).getTime();
              const timeB = b.timestamp || new Date(b.scrapedAt || 0).getTime();
              const isPastA = timeA < now;
              const isPastB = timeB < now;
              if (isPastA && !isPastB) return 1;
              if (!isPastA && isPastB) return -1;
              return timeA - timeB;
            });
            
            setEvents(followedEventsData);
          } else {
            setEvents([]);
          }
          setLoading(false);
        });
        return () => unsubFollows();
      } else {
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const unfollow = async (eventId: string) => {
    if (!user) return;
    await deleteDoc(doc(db, `users/${user.uid}/followed_events`, eventId));
  };
  
  const getBookingUrl = (event: TCGEvent) => {
    const base = `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(event.location)}`;
    if (!event.timestamp || event.timestamp > new Date("2030-01-01").getTime()) return base;
    const checkin = new Date(event.timestamp);
    checkin.setDate(checkin.getDate() - 1);
    const checkout = new Date(event.timestamp);
    checkout.setDate(checkout.getDate() + 2);
    const ciY = checkin.getFullYear();
    const ciM = (checkin.getMonth() + 1).toString().padStart(2, '0');
    const ciD = checkin.getDate().toString().padStart(2, '0');
    const coY = checkout.getFullYear();
    const coM = (checkout.getMonth() + 1).toString().padStart(2, '0');
    const coD = checkout.getDate().toString().padStart(2, '0');
    return `${base}&checkin=${ciY}-${ciM}-${ciD}&checkout=${coY}-${coM}-${coD}&checkin_year=${ciY}&checkin_month=${ciM}&checkin_monthday=${ciD}&checkout_year=${coY}&checkout_month=${coM}&checkout_monthday=${coD}`;
  };

  if (loading) return <div className="p-12 text-center"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div></div>;
  if (!user) return <div className="p-12 text-center text-lg mt-12 font-medium">Connecte-toi pour voir tes tournois.</div>;

  const now = Date.now();

  return (
    <div className="w-full max-w-5xl flex flex-col gap-8 mt-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Mes Tournois Suivis</h1>
      
      {events.length === 0 ? (
        <div className="text-center p-12 border rounded-xl bg-muted/50 mt-8">
          <p className="text-lg mb-4">Tu ne suis aucun tournoi pour le moment.</p>
          <Button onClick={() => window.location.href = "/"}>Découvrir les événements</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {events.map((event) => {
            const isPast = event.timestamp ? event.timestamp < now : false;
            
            return (
            <div key={event.id} className={`border rounded-xl p-6 flex flex-col justify-between bg-card text-card-foreground shadow-sm transition-all hover:shadow-md ${isPast ? 'opacity-60 grayscale-[50%]' : ''}`}>
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex gap-2 items-center">
                    <span className={`text-sm font-medium px-2.5 py-0.5 rounded-full inline-block ${isPast ? 'bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400' : 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300'}`}>
                      {event.game || "TCG"}
                    </span>
                    {isPast && (
                      <span className="text-xs font-bold text-red-500 uppercase">Terminé</span>
                    )}
                  </div>
                  <span className="text-xs font-bold text-green-500">⭐ Suivi</span>
                </div>
                <h3 className="text-xl font-bold mb-2 leading-tight">{event.name}</h3>
                <p className="text-sm text-muted-foreground mb-1 flex items-center gap-2">📅 {event.date}</p>
                <p className="text-sm text-muted-foreground mb-4 flex items-center gap-2">📍 {event.location}</p>
              </div>
              
              <div className="mt-4 flex flex-col gap-2">
                <Button variant="secondary" className="w-full text-red-500 hover:text-red-600 hover:bg-red-500/10" onClick={() => unfollow(event.id)}>
                  Ne plus suivre
                </Button>
                {event.registrationLink && (
                  <a href={event.registrationLink} target="_blank" rel="noreferrer" className="w-full">
                    <Button variant="outline" className="w-full border-green-600/30 text-green-600 hover:bg-green-600/10">Billetterie Externe</Button>
                  </a>
                )}
                <a href={getBookingUrl(event)} target="_blank" rel="noreferrer" className="w-full">
                  <Button variant="outline" className="w-full">🏨 Voir Hôtels (Dates auto)</Button>
                </a>
              </div>
            </div>
          )})}
        </div>
      )}
    </div>
  );
}
