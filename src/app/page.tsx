"use client";

import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, query, getDocs, doc, setDoc, deleteDoc, onSnapshot, where, getDoc, addDoc } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import DynamicMap from "@/components/DynamicMap";
import { toast } from "sonner";
import { useTranslation } from "@/lib/translations";
import { getUserTimezone, getEventTimezone, formatInTimezone } from "@/lib/timezone";

interface TicketInfo {
  type: string;
  price: string;
  status: "Available" | "Sold Out" | "Unknown";
}

interface TCGEvent {
  id: string;
  game: string;
  name: string;
  date: string;
  location: string;
  organizer: string;
  registrationLink: string;
  timestamp?: number;
  scrapedAt: string;
  lat?: number;
  lng?: number;
  registrationOpeningDate?: string;
  tickets?: TicketInfo[];
}

interface Carpool {
  id: string;
  eventId: string;
  driverId: string;
  driverPseudo: string;
  driverAvatar: string;
  fromCity: string;
  departureDate: string;
  departureTime: string;
  seats: number;
  price?: number;
  returnDate?: string;
  createdAt: string;
}

const Countdown = ({ 
  targetDate, 
  location = "", 
  tzMode = "user", 
  language = "fr" 
}: { 
  targetDate: string; 
  location?: string; 
  tzMode?: "user" | "venue" | "utc"; 
  language?: string;
}) => {
  const [timeLeft, setTimeLeft] = useState("");

  useEffect(() => {
    const target = new Date(targetDate).getTime();
    
    const updateCountdown = () => {
      const now = new Date().getTime();
      const distance = target - now;
      if (distance < 0) {
        setTimeLeft(language === "en" ? "Ticket drop live!" : language === "es" ? "¡Inscripciones abiertas!" : "Inscriptions ouvertes !");
        return true;
      }
      const days = Math.floor(distance / (1000 * 60 * 60 * 24));
      const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const mins = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
      const secs = Math.floor((distance % (1000 * 60)) / 1000);
      
      let res = "";
      if (days > 0) res += `${days}j `;
      res += `${hours}h ${mins}m ${secs}s`;
      setTimeLeft(res);
      return false;
    };

    updateCountdown();
    const interval = setInterval(() => {
      if (updateCountdown()) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [targetDate, language]);

  const userTz = getUserTimezone();
  const venueTz = getEventTimezone(location);

  // Fuseau primaire selon l'option sélectionnée
  const primaryTz = tzMode === "venue" ? venueTz : tzMode === "utc" ? "UTC" : userTz;
  const primaryFormatted = formatInTimezone(targetDate, primaryTz, language);

  // Fuseau secondaire pour comparaison (si différent)
  const showSecondary = primaryTz !== venueTz && venueTz !== "UTC";
  const venueFormatted = showSecondary ? formatInTimezone(targetDate, venueTz, language) : null;

  return (
    <div className="flex flex-col gap-2 mt-1">
      <div className="flex items-center justify-between">
        <span className="font-mono font-black text-red-600 dark:text-red-400 text-sm tracking-wide animate-pulse">
          {timeLeft || "Calcul..."}
        </span>
      </div>

      <div className="text-[11px] bg-red-100/60 dark:bg-red-950/60 p-2 rounded-md border border-red-200 dark:border-red-900/60 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-1 font-semibold text-foreground/90">
          <span className="capitalize truncate">
            📅 {primaryFormatted.fullDate} à {primaryFormatted.timeStr}
          </span>
          <span className="px-1.5 py-0.5 text-[9px] bg-background/90 text-foreground font-mono rounded border shrink-0">
            {primaryFormatted.tzAbbr}
          </span>
        </div>

        {venueFormatted && (
          <div className="text-[10px] text-muted-foreground flex items-center justify-between border-t border-red-200/40 dark:border-red-900/40 pt-1">
            <span className="truncate">
              📍 {language === "en" ? "Local venue time:" : language === "es" ? "Hora en el lugar:" : "Sur place :"} {venueFormatted.fullDate} à {venueFormatted.timeStr}
            </span>
            <span className="text-[9px] font-mono shrink-0 ml-1">
              ({venueFormatted.tzAbbr})
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default function Home() {
  const [events, setEvents] = useState<TCGEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedGame, setSelectedGame] = useState<string>("Tous");
  const [sortBy, setSortBy] = useState<string>("hot_tickets");
  const [tzMode, setTzMode] = useState<"user" | "venue" | "utc">("user");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [userLocation, setUserLocation] = useState<{lat: number, lng: number} | null>(null);
  
  const [user, setUser] = useState<User | null>(null);
  const [followedEvents, setFollowedEvents] = useState<Set<string>>(new Set());
  const [friendsEvents, setFriendsEvents] = useState<Record<string, string[]>>({});
  
  // Covoiturage
  const [carpools, setCarpools] = useState<Record<string, Carpool[]>>({});
  const [myApplications, setMyApplications] = useState<Set<string>>(new Set());
  const [carpoolFormOpen, setCarpoolFormOpen] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [cpFromCity, setCpFromCity] = useState("");
  const [cpDepDate, setCpDepDate] = useState("");
  const [cpDepTime, setCpDepTime] = useState("");
  const [cpSeats, setCpSeats] = useState(3);
  const [cpPrice, setCpPrice] = useState<number | "">("");
  const [cpRetDate, setCpRetDate] = useState("");
  const [cpSubmitting, setCpSubmitting] = useState(false);
  const [cpExactLocation, setCpExactLocation] = useState<{lat: number, lng: number, address: string} | null>(null);

  // Demande Passager
  const [passengerAppModalOpen, setPassengerAppModalOpen] = useState(false);
  const [selectedCarpoolForApp, setSelectedCarpoolForApp] = useState<Carpool | null>(null);
  const [passengerPickup, setPassengerPickup] = useState<{lat: number, lng: number, address: string} | null>(null);
  const [passengerPickupText, setPassengerPickupText] = useState("");

  const { t, language } = useTranslation();
  const GAMES = ["Tous", "One Piece", "Pokémon", "Riftbound"];

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const qMyFollows = query(collection(db, `users/${currentUser.uid}/followed_events`));
        const unsubFollows = onSnapshot(qMyFollows, (snap) => {
          const follows = new Set<string>();
          snap.forEach(d => follows.add(d.id));
          setFollowedEvents(follows);
        });

        const qApps = query(collection(db, "carpool_applications"), where("passengerId", "==", currentUser.uid));
        const unsubApps = onSnapshot(qApps, (snap) => {
          const apps = new Set<string>();
          snap.forEach(d => apps.add(d.data().carpoolId));
          setMyApplications(apps);
        });

        const qFriends = query(collection(db, `users/${currentUser.uid}/friends`));
        const snapFriends = await getDocs(qFriends);
        const newFriendsEvents: Record<string, string[]> = {};
        for (const friendDoc of snapFriends.docs) {
          const friendId = friendDoc.id;
          const friendProfile = await getDocs(query(collection(db, "users"), where("uid", "==", friendId)));
          const friendName = friendProfile.docs[0]?.data()?.pseudo || "Ami Inconnu";
          const fEventsSnap = await getDocs(collection(db, `users/${friendId}/followed_events`));
          fEventsSnap.forEach(evDoc => {
            if (!newFriendsEvents[evDoc.id]) newFriendsEvents[evDoc.id] = [];
            newFriendsEvents[evDoc.id].push(friendName);
          });
        }
        setFriendsEvents(newFriendsEvents);
        return () => { unsubFollows(); unsubApps(); };
      } else {
        setFollowedEvents(new Set());
        setFriendsEvents({});
        setMyApplications(new Set());
      }
    });
    return () => unsubscribeAuth();
  }, []);

  const fetchEvents = async () => {
    setLoading(true);
    try {
      const q = query(collection(db, "events"));
      const querySnapshot = await getDocs(q);
      const eventsData: TCGEvent[] = [];
      querySnapshot.forEach((doc) => {
        eventsData.push({ id: doc.id, ...doc.data() } as TCGEvent);
      });
      setEvents(eventsData);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  useEffect(() => {
    const q = query(collection(db, "carpools"));
    const unsub = onSnapshot(q, (snap) => {
      const map: Record<string, Carpool[]> = {};
      snap.forEach(d => {
        const data = d.data() as Carpool;
        data.id = d.id;
        if (!map[data.eventId]) map[data.eventId] = [];
        map[data.eventId].push(data);
      });
      setCarpools(map);
    });
    return () => unsub();
  }, []);

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  };

  useEffect(() => {
    if (sortBy === "distance" && !userLocation && "geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition((position) => {
        setUserLocation({ lat: position.coords.latitude, lng: position.coords.longitude });
      }, () => {
        alert("Localisation refusée. Tri par date appliqué.");
        setSortBy("date");
      });
    }
  }, [sortBy]);

  const toggleFollow = async (eventId: string) => {
    if (!user) return toast.error("Tu dois être connecté pour suivre un événement.");
    const ref = doc(db, `users/${user.uid}/followed_events`, eventId);
    if (followedEvents.has(eventId)) {
      await deleteDoc(ref);
      toast.info("Événement retiré de tes favoris.");
    } else {
      await setDoc(ref, { eventId, addedAt: new Date().toISOString() });
      toast.success("Événement suivi ! Tu recevras les alertes billetterie.");
    }
  };

  const openCarpoolModal = async (eventId: string) => {
    if (!user) return toast.error("Connecte-toi pour proposer un trajet.");
    if (!followedEvents.has(eventId)) return toast.warning("Tu dois d'abord suivre cet événement (clique sur ⭐ Suivre) avant de proposer un trajet !");
    
    const uDoc = await getDoc(doc(db, "users", user.uid));
    if (!uDoc.exists() || !uDoc.data().hasCar) {
      return toast.warning("Va dans 'Mon Profil' et coche 'Je suis véhiculé(e)' pour pouvoir proposer un trajet.");
    }
    setCpFromCity(uDoc.data().city || "");
    setCpDepDate("");
    setCpDepTime("08:00");
    setCpSeats(3);
    setCpPrice("");
    setCpRetDate("");
    setSelectedEventId(eventId);
    setCarpoolFormOpen(true);
  };

  const submitCarpool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedEventId || cpPrice === "") return;
    setCpSubmitting(true);
    try {
      const uDoc = await getDoc(doc(db, "users", user.uid));
      const uData = uDoc.data();
      await addDoc(collection(db, "carpools"), {
        eventId: selectedEventId,
        driverId: user.uid,
        driverPseudo: uData?.pseudo || "Anonyme",
        driverAvatar: uData?.avatarUrl || "",
        fromCity: cpExactLocation ? cpExactLocation.address : cpFromCity,
        exactDeparture: cpExactLocation,
        departureDate: cpDepDate,
        departureTime: cpDepTime,
        seats: cpSeats,
        price: Number(cpPrice),
        returnDate: cpRetDate,
        createdAt: new Date().toISOString()
      });
      toast.success("Trajet publié avec succès !");
      setCarpoolFormOpen(false);
    } catch (err) {
      toast.error("Erreur lors de la proposition du trajet.");
    } finally {
      setCpSubmitting(false);
    }
  };

  const applyToCarpool = async (cp: Carpool) => {
    if (!user) return toast.error("Connecte-toi pour demander une place.");
    if (!followedEvents.has(cp.eventId)) return toast.warning("Tu dois d'abord suivre cet événement (clique sur ⭐ Suivre) avant de demander une place !");
    setSelectedCarpoolForApp(cp);
    setPassengerPickup(null);
    setPassengerPickupText("");
    setPassengerAppModalOpen(true);
  };

  const submitPassengerApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedCarpoolForApp) return;
    try {
      const uDoc = await getDoc(doc(db, "users", user.uid));
      await addDoc(collection(db, "carpool_applications"), {
        carpoolId: selectedCarpoolForApp.id,
        driverId: selectedCarpoolForApp.driverId,
        passengerId: user.uid,
        passengerPseudo: uDoc.data()?.pseudo || "Joueur",
        status: "pending",
        appliedAt: new Date().toISOString(),
        pickupRequest: passengerPickup || passengerPickupText
      });
      toast.success("Demande envoyée au conducteur ! Tu peux la suivre dans 'Mes Trajets'.");
      setPassengerAppModalOpen(false);
    } catch(e) {
      toast.error("Erreur lors de l'envoi de la demande.");
    }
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

  let filteredEvents = selectedGame === "Tous" ? [...events] : events.filter(e => e.game === selectedGame);
  
  if (searchQuery.trim() !== "") {
    const q = searchQuery.toLowerCase();
    filteredEvents = filteredEvents.filter(e => 
      e.name.toLowerCase().includes(q) || 
      e.location.toLowerCase().includes(q) ||
      (e.organizer && e.organizer.toLowerCase().includes(q))
    );
  }

  const now = Date.now();
  
  if (sortBy === "followed") {
    filteredEvents = filteredEvents.filter(e => followedEvents.has(e.id));
  } else if (sortBy === "not_followed") {
    filteredEvents = filteredEvents.filter(e => !followedEvents.has(e.id));
  }

  // Événements avec billetterie ouvrant prochainement
  const upcomingTicketDrops = filteredEvents.filter(e => 
    e.registrationOpeningDate && new Date(e.registrationOpeningDate).getTime() > now
  ).sort((a, b) => new Date(a.registrationOpeningDate!).getTime() - new Date(b.registrationOpeningDate!).getTime());

  filteredEvents.sort((a, b) => {
    const timeA = a.timestamp || new Date(a.scrapedAt).getTime();
    const timeB = b.timestamp || new Date(b.scrapedAt).getTime();
    const isPastA = timeA < now;
    const isPastB = timeB < now;
    if (isPastA && !isPastB) return 1;
    if (!isPastA && isPastB) return -1;

    // Si l'utilisateur choisit le tri par billetteries imminentes
    if (sortBy === "hot_tickets") {
      const openA = a.registrationOpeningDate ? new Date(a.registrationOpeningDate).getTime() : Infinity;
      const openB = b.registrationOpeningDate ? new Date(b.registrationOpeningDate).getTime() : Infinity;
      const isSoonA = openA > now;
      const isSoonB = openB > now;
      if (isSoonA && !isSoonB) return -1;
      if (!isSoonA && isSoonB) return 1;
      if (isSoonA && isSoonB) return openA - openB;
    }
      
    if (sortBy === "distance" && userLocation) {
      if (!a.lat || !a.lng) return 1;
      if (!b.lat || !b.lng) return -1;
      return calculateDistance(userLocation.lat, userLocation.lng, a.lat, a.lng) - calculateDistance(userLocation.lat, userLocation.lng, b.lat, b.lng);
    } else {
      return timeA - timeB;
    }
  });

  return (
    <div className="w-full max-w-5xl flex flex-col gap-8">
      
      {/* Hero */}
      <section className="flex flex-col items-center text-center space-y-4 py-12">
        <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl">{t("hero_title")}</h1>
        <p className="text-xl text-muted-foreground max-w-[700px]">{t("hero_subtitle")}</p>
      </section>

      {/* Barre de filtre et de recherche */}
      <section className="flex flex-col gap-4 bg-muted/30 p-4 rounded-xl border">
        {/* Ligne 1 : Recherche libre */}
        <div className="w-full">
          <Input 
            type="text" 
            placeholder={t("search_placeholder")} 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-background border-primary/20 focus-visible:ring-primary"
          />
        </div>
        
        {/* Ligne 2 : Filtres */}
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-center sm:justify-start">
            {GAMES.map(game => (
              <Button key={game} variant={selectedGame === game ? "default" : "outline"} onClick={() => setSelectedGame(game)} className="rounded-full">
                {game === "Tous" ? t("filter_all") : game}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-center sm:justify-end">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground font-medium hidden md:inline-block">{t("tz_selector_label")}</span>
              <Select value={tzMode} onValueChange={(val: any) => setTzMode(val || "user")}>
                <SelectTrigger className="w-[155px] h-9 text-xs font-semibold bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">{t("tz_user_mode")}</SelectItem>
                  <SelectItem value="venue">{t("tz_venue_mode")}</SelectItem>
                  <SelectItem value="utc">{t("tz_utc_mode")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground font-medium hidden md:inline-block">{t("sort_by")}</span>
              <Select value={sortBy} onValueChange={(val: any) => setSortBy(val || "hot_tickets")}>
                <SelectTrigger className="w-[185px] h-9 text-xs font-semibold bg-background"><SelectValue placeholder={t("sort_by")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hot_tickets">{t("sort_hot_tickets")}</SelectItem>
                  <SelectItem value="date">{t("sort_date")}</SelectItem>
                  <SelectItem value="distance">{t("sort_distance")}</SelectItem>
                  <SelectItem value="followed">{t("sort_followed")}</SelectItem>
                  <SelectItem value="not_followed">{t("sort_not_followed")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </section>

      {/* Message d'information de mise à jour */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground bg-primary/5 p-3 rounded-lg border border-primary/10">
        <span className="text-primary animate-pulse">🔄</span>
        <p>{t("sync_notice")}</p>
      </div>

      {/* Section Mise en Évidence : Billetteries Ouvrant Bientôt */}
      {upcomingTicketDrops.length > 0 && searchQuery.trim() === "" && sortBy !== "followed" && sortBy !== "not_followed" && (
        <section className="p-6 bg-gradient-to-r from-red-950/40 via-background to-amber-950/30 rounded-2xl border-2 border-red-500/40 shadow-lg">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-6">
            <div>
              <h2 className="text-2xl font-black text-red-500 flex items-center gap-2">
                {t("hot_section_title")}
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {t("hot_section_desc")}
              </p>
            </div>
            <span className="px-3 py-1 bg-red-500/20 text-red-400 border border-red-500/30 rounded-full text-xs font-bold animate-pulse">
              {upcomingTicketDrops.length} tournoi(s)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {upcomingTicketDrops.map((event) => (
              <div key={`hot-${event.id}`} className="border-2 border-red-500/40 rounded-xl p-5 flex flex-col justify-between bg-card/90 shadow-md">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                      {event.game || "TCG"}
                    </span>
                    <span className="text-[10px] uppercase font-bold text-red-400 bg-red-950/60 px-2 py-0.5 rounded border border-red-800">
                      Drop imminent
                    </span>
                  </div>
                  <h3 className="text-lg font-bold mb-2 leading-tight">{event.name}</h3>

                  <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 rounded-md">
                    <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase mb-1">🚨 {t("tickets_open_in")}</p>
                    <Countdown 
                      targetDate={event.registrationOpeningDate!} 
                      location={event.location}
                      tzMode={tzMode}
                      language={language}
                    />
                  </div>

                  <p className="text-sm text-muted-foreground flex items-center gap-2 mb-1">📅 {event.date}</p>
                  <p className="text-sm text-muted-foreground flex items-center gap-2 mb-4">📍 {event.location}</p>
                </div>

                <div className="flex flex-col gap-2 mt-2">
                  <Button variant={followedEvents.has(event.id) ? "default" : "secondary"} className="w-full font-bold" onClick={() => toggleFollow(event.id)}>
                    {followedEvents.has(event.id) ? t("event_following") : t("event_follow")}
                  </Button>
                  {event.registrationLink && (
                    <a href={event.registrationLink} target="_blank" rel="noreferrer" className="w-full">
                      <Button variant="outline" className="w-full border-green-600/30 text-green-600 hover:bg-green-600/10 font-bold">
                        {t("btn_external_ticket")} ↗
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Liste */}
      <section className="flex flex-col gap-6">
        {loading ? (
          <div className="flex justify-center p-12"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div></div>
        ) : filteredEvents.length === 0 ? (
          <div className="text-center p-12 border rounded-xl bg-muted/50"><p className="text-lg">Aucun événement trouvé.</p></div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEvents.map((event) => {
              const isPast = event.timestamp ? event.timestamp < now : false;
              
              return (
              <div key={event.id} className={`border rounded-xl p-5 flex flex-col justify-between bg-card text-card-foreground shadow-sm transition-all hover:shadow-md ${isPast ? 'opacity-60 grayscale-[50%]' : ''}`}>
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex gap-2 items-center">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${isPast ? 'bg-gray-200 text-gray-600' : 'bg-blue-100 text-blue-800'}`}>
                        {event.game || "TCG"}
                      </span>
                      {isPast && <span className="text-xs font-bold text-red-500 uppercase">Terminé</span>}
                    </div>
                    {userLocation && event.lat != null && event.lng != null && sortBy === "distance" && (
                      <span className="text-xs font-bold text-muted-foreground">{Math.round(calculateDistance(userLocation.lat, userLocation.lng, event.lat, event.lng))} km</span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold mb-2 leading-tight">{event.name}</h3>

                  {event.registrationOpeningDate && new Date(event.registrationOpeningDate).getTime() > now && (
                    <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-md">
                      <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase mb-1">🚨 {t("tickets_open_in")}</p>
                      <Countdown 
                        targetDate={event.registrationOpeningDate} 
                        location={event.location}
                        tzMode={tzMode}
                        language={language}
                      />
                    </div>
                  )}

                  <p className="text-sm text-muted-foreground flex items-center gap-2 mb-1">📅 {event.date}</p>
                  <p className="text-sm text-muted-foreground flex items-center gap-2 mb-4">📍 {event.location}</p>
                  
                  {/* Zone Tickets Spécifiques par Tournoi */}
                  {event.tickets && event.tickets.length > 0 && (
                    <div className="mb-4 p-3 bg-card border rounded-lg shadow-sm">
                      <h4 className="text-sm font-bold flex items-center gap-2 mb-3 text-primary">🎟️ Billetterie Officielle</h4>
                      <div className="space-y-2">
                        {event.tickets.map((t, idx) => {
                          const isOpeningSoon = event.registrationOpeningDate && new Date(event.registrationOpeningDate).getTime() > now;
                          const displayStatus = isOpeningSoon ? "À venir" : t.status;
                          const isSoldOut = !isOpeningSoon && t.status === 'Sold Out';
                          const isAvailable = !isOpeningSoon && t.status === 'Available';

                          return (
                            <div key={idx} className="flex justify-between items-center bg-muted/30 p-2 rounded-md border text-sm">
                              <span className="font-medium truncate mr-2" title={t.type}>{t.type}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-bold text-foreground/80">{t.price}</span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider ${
                                  isSoldOut 
                                    ? 'bg-red-100 text-red-700 border border-red-200' 
                                    : isAvailable 
                                    ? 'bg-green-100 text-green-700 border border-green-200' 
                                    : 'bg-amber-100 text-amber-700 border border-amber-200'
                                }`}>
                                  {displayStatus}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {friendsEvents[event.id] && friendsEvents[event.id].length > 0 && (
                    <div className="mt-2 p-2 bg-primary/10 rounded-md border border-primary/20 mb-4">
                      <p className="text-xs font-semibold text-primary">🤝 Amis présents :</p>
                      <p className="text-xs text-muted-foreground mt-1">{friendsEvents[event.id].join(", ")}</p>
                    </div>
                  )}

                  {/* Zone Blablacar */}
                  <div className="pt-3 border-t mb-4">
                    <h4 className="text-sm font-bold flex items-center gap-2 mb-2 text-blue-600 dark:text-blue-400">🚗 Covoiturages</h4>
                    {carpools[event.id] && carpools[event.id].length > 0 ? (
                      <div className="space-y-2 mb-3">
                        {carpools[event.id].map(cp => {
                          const isDriver = user?.uid === cp.driverId;
                          const hasApplied = myApplications.has(cp.id);
                          return (
                            <div key={cp.id} className="bg-muted p-2.5 rounded-lg text-xs flex flex-col gap-1.5 shadow-sm border relative">
                              <div className="flex items-center justify-between font-semibold text-sm">
                                <a href={`/user/${cp.driverId}`} className="flex items-center gap-2 hover:underline">
                                  <Avatar className="h-5 w-5">
                                    <AvatarImage src={cp.driverAvatar}/>
                                    <AvatarFallback className="bg-blue-500 text-white text-[10px]">{cp.driverPseudo[0]?.toUpperCase()}</AvatarFallback>
                                  </Avatar>
                                  <span>{cp.driverPseudo}</span>
                                </a>
                                <div className="flex gap-1.5">
                                  {cp.price !== undefined && (
                                    <span className="text-green-700 bg-green-100 px-1.5 py-0.5 rounded-sm font-bold">{cp.price}€</span>
                                  )}
                                  <span className="text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded-sm">{cp.seats} pl.</span>
                                </div>
                              </div>
                              <span className="text-muted-foreground ml-7 font-medium">Départ : {cp.fromCity} ({cp.departureTime})</span>
                              <span className="text-muted-foreground ml-7 mb-1">Aller : {cp.departureDate} {cp.returnDate ? ` | Retour : ${cp.returnDate}` : ''}</span>
                              
                              {!isDriver && !isPast && (
                                hasApplied ? (
                                  <Button size="sm" variant="secondary" disabled className="w-full h-7 text-xs font-bold mt-1">✓ {t("btn_request_seat")}</Button>
                                ) : (
                                  <Button size="sm" onClick={() => applyToCarpool(cp)} className="w-full h-7 text-xs font-bold mt-1">{t("btn_request_seat")}</Button>
                                )
                              )}
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground mb-3 italic">{t("no_events_found")}</p>
                    )}
                    
                    {!isPast && (
                      <Button variant="outline" size="sm" className="w-full text-xs font-bold border-blue-200 text-blue-600 hover:bg-blue-50" onClick={() => openCarpoolModal(event.id)}>
                        {t("btn_offer_carpool")}
                      </Button>
                    )}
                  </div>

                </div>
                
                <div className="mt-2 flex flex-col gap-2">
                  <Button variant={followedEvents.has(event.id) ? "default" : "secondary"} className={`w-full font-bold ${followedEvents.has(event.id) ? 'bg-primary text-primary-foreground' : ''}`} onClick={() => toggleFollow(event.id)}>
                    {followedEvents.has(event.id) ? t("event_following") : t("event_follow")}
                  </Button>
                  {event.registrationLink && (
                    <a href={event.registrationLink} target="_blank" rel="noreferrer" className="w-full">
                      <Button variant="outline" className="w-full border-green-600/30 text-green-600 hover:bg-green-600/10">{t("btn_external_ticket")}</Button>
                    </a>
                  )}
                  <a href={getBookingUrl(event)} target="_blank" rel="noreferrer" className="w-full">
                    <Button variant="outline" className="w-full">{t("btn_hotels")}</Button>
                  </a>
                </div>
              </div>
            )})}
          </div>
        )}
      </section>

      {/* Modal Covoiturage */}
      <Dialog open={carpoolFormOpen} onOpenChange={setCarpoolFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Proposer un Covoiturage 🚗</DialogTitle>
            <DialogDescription>
              Propose des places dans ta voiture pour ce tournoi. Tes amis et les autres joueurs pourront te contacter.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCarpool} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto px-1">
            <div className="space-y-2">
              <Label htmlFor="fromCity">Point de départ exact (Clique sur la carte ou tape la ville)</Label>
              <Input id="fromCity" placeholder="Ex: Gare de Lyon, Paris" required value={cpFromCity} onChange={e => {
                setCpFromCity(e.target.value);
                setCpExactLocation(null);
              }} />
              <div className="mt-2 border rounded-md p-1 bg-muted/20">
                <DynamicMap 
                  center={cpExactLocation || (selectedEventId ? { lat: events.find(e => e.id === selectedEventId)?.lat || 48.8566, lng: events.find(e => e.id === selectedEventId)?.lng || 2.3522 } : {lat: 48.8566, lng: 2.3522})} 
                  selectedPoint={cpExactLocation}
                  destinationPoint={(() => {
                    const ev = events.find(e => e.id === selectedEventId);
                    return ev?.lat && ev?.lng ? { lat: ev.lat, lng: ev.lng } : null;
                  })()}
                  onPointSelected={(pt, addr) => {
                    setCpExactLocation({ ...pt, address: addr });
                    setCpFromCity(addr);
                  }}
                />
                <p className="text-xs text-muted-foreground mt-1 text-center">Clique sur la carte pour définir ton point de départ précis. L'itinéraire vers le tournoi se tracera automatiquement !</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="depDate">Date de l'Aller</Label>
                <Input id="depDate" type="date" required value={cpDepDate} onChange={e => setCpDepDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="depTime">Heure de départ</Label>
                <Input id="depTime" type="time" required value={cpDepTime} onChange={e => setCpDepTime(e.target.value)} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="seats">Places disponibles</Label>
                <Input id="seats" type="number" min="1" max="8" required value={cpSeats} onChange={e => setCpSeats(parseInt(e.target.value))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="price">Prix par place (€)</Label>
                <Input id="price" type="number" min="0" placeholder="Ex: 15" required value={cpPrice} onChange={e => setCpPrice(e.target.value !== "" ? Number(e.target.value) : "")} />
              </div>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="retDate">Date du Retour (Optionnel)</Label>
              <Input id="retDate" type="date" value={cpRetDate} onChange={e => setCpRetDate(e.target.value)} />
            </div>

            <DialogFooter className="mt-6">
              <Button type="button" variant="ghost" onClick={() => setCarpoolFormOpen(false)}>Annuler</Button>
              <Button type="submit" disabled={cpSubmitting}>{cpSubmitting ? 'Envoi...' : 'Publier le trajet'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {/* Modal Demande Passager */}
      <Dialog open={passengerAppModalOpen} onOpenChange={setPassengerAppModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Demander une place 🙋‍♂️</DialogTitle>
            <DialogDescription>
              Dis au conducteur d'où tu aimerais partir. S'il doit faire un détour, il pourra te proposer un tarif négocié.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitPassengerApp} className="space-y-4 py-4 max-h-[70vh] overflow-y-auto px-1">
            <div className="space-y-2">
              <Label>Ton point de rendez-vous souhaité (ex: Gare, Péage...)</Label>
              <Input 
                placeholder="Ex: Gare de Massy-Palaiseau" 
                value={passengerPickupText} 
                onChange={e => {
                  setPassengerPickupText(e.target.value);
                  setPassengerPickup(null);
                }} 
              />
              <div className="mt-2 border rounded-md p-1 bg-muted/20">
                <DynamicMap 
                  center={passengerPickup || cpExactLocation || {lat: 48.8566, lng: 2.3522}} 
                  selectedPoint={passengerPickup}
                  onPointSelected={(pt, addr) => {
                    setPassengerPickup({ ...pt, address: addr });
                    setPassengerPickupText(addr);
                  }}
                />
                <p className="text-xs text-muted-foreground mt-1 text-center">Ou clique sur la carte pour être très précis.</p>
              </div>
            </div>
            
            <DialogFooter className="mt-6">
              <Button type="button" variant="ghost" onClick={() => setPassengerAppModalOpen(false)}>Annuler</Button>
              <Button type="submit">Envoyer la demande</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
