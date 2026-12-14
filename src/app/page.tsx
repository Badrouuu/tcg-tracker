"use client";

import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, query, getDocs } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/lib/translations";
import { getUserTimezone, getEventTimezone, formatInTimezone } from "@/lib/timezone";

interface TicketInfo {
  type: string;
  price: string;
  status: "Available" | "Sold Out" | "Unknown";
}

interface RegistrationWave {
  id: string;
  label: string;
  opensAt: string;
  ticketUrl?: string;
  notes?: string;
}

interface TCGEvent {
  id: string;
  game: string;
  region?: string;
  name: string;
  date: string;
  location: string;
  organizer: string;
  registrationLink: string;
  sourcePage?: string;
  registrationNote?: string;
  registrationWaves?: RegistrationWave[];
  timestamp?: number;
  scrapedAt: string;
  registrationOpeningDate?: string;
  tickets?: TicketInfo[];
}

const Countdown = ({
  targetDate,
  location = "",
  tzMode = "user",
  language = "fr",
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
      const now = Date.now();
      const distance = target - now;
      if (distance < 0) {
        setTimeLeft(
          language === "en"
            ? "Registration live!"
            : language === "es"
            ? "¡Inscripciones abiertas!"
            : "Inscriptions ouvertes !"
        );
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
  const primaryTz = tzMode === "venue" ? venueTz : tzMode === "utc" ? "UTC" : userTz;
  const primaryFormatted = formatInTimezone(targetDate, primaryTz, language);
  const showSecondary = primaryTz !== venueTz && venueTz !== "UTC";
  const venueFormatted = showSecondary ? formatInTimezone(targetDate, venueTz, language) : null;

  return (
    <div className="flex flex-col gap-2 mt-1">
      <span className="font-mono font-black text-red-600 dark:text-red-400 text-sm tracking-wide animate-pulse">
        {timeLeft || "Calcul..."}
      </span>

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
              📍 {language === "en" ? "Local venue time:" : language === "es" ? "Hora del lugar:" : "Sur place :"} {venueFormatted.fullDate} à {venueFormatted.timeStr}
            </span>
            <span className="text-[9px] font-mono shrink-0 ml-1">({venueFormatted.tzAbbr})</span>
          </div>
        )}
      </div>
    </div>
  );
};

function isValidFutureOpening(event: TCGEvent, now: number): boolean {
  if (!event.registrationOpeningDate) return false;
  const openMs = new Date(event.registrationOpeningDate).getTime();
  if (isNaN(openMs) || openMs <= now) return false;
  // Une ouverture de billetterie en ligne a toujours lieu au moins 24h avant le jour du tournoi
  // (évite de confondre l'heure d'ouverture des portes / check-in sur place avec la vente de billets)
  if (event.timestamp && openMs >= event.timestamp - 24 * 60 * 60 * 1000) return false;
  return true;
}

export default function Home() {
  const [events, setEvents] = useState<TCGEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [selectedGame, setSelectedGame] = useState<string>("Tous");
  const [selectedRegion, setSelectedRegion] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("hot_tickets");
  const [tzMode, setTzMode] = useState<"user" | "venue" | "utc">("user");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showPast, setShowPast] = useState<boolean>(false);

  const { t, language } = useTranslation();
  const GAMES = ["Tous", "One Piece", "Pokémon", "Riftbound"];

  useEffect(() => {
    const fetchEvents = async () => {
      setLoading(true);
      setDbError(null);
      try {
        const snap = await getDocs(query(collection(db, "events")));
        const list: TCGEvent[] = [];
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as TCGEvent);
        });
        setEvents(list);
      } catch (err: any) {
        console.error("Erreur Firestore:", err);
        setDbError(err?.message || "Impossible de charger les événements.");
      } finally {
        setLoading(false);
      }
    };
    fetchEvents();
  }, []);

  const now = Date.now();

  let filteredEvents = selectedGame === "Tous" ? [...events] : events.filter((e) => e.game === selectedGame);

  if (selectedRegion !== "all") {
    filteredEvents = filteredEvents.filter(
      (e) => (e.region || "").toLowerCase() === selectedRegion.toLowerCase()
    );
  }

  if (searchQuery.trim() !== "") {
    const q = searchQuery.toLowerCase();
    filteredEvents = filteredEvents.filter(
      (e) =>
        (e.name || "").toLowerCase().includes(q) ||
        (e.location || "").toLowerCase().includes(q) ||
        (e.organizer || "").toLowerCase().includes(q)
    );
  }

  if (!showPast) {
    filteredEvents = filteredEvents.filter((e) => !e.timestamp || e.timestamp >= now - 24 * 60 * 60 * 1000);
  }

  // Construire la liste chronologique de toutes les prochaines vagues d'ouverture (tous tournois filtrés confondus)
  const upcomingWaves: { event: TCGEvent; wave: RegistrationWave }[] = [];
  for (const ev of filteredEvents) {
    if (Array.isArray(ev.registrationWaves) && ev.registrationWaves.length > 0) {
      for (const wave of ev.registrationWaves) {
        if (new Date(wave.opensAt).getTime() > now) {
          upcomingWaves.push({ event: ev, wave });
        }
      }
    } else if (isValidFutureOpening(ev, now)) {
      upcomingWaves.push({
        event: ev,
        wave: {
          id: `legacy-${ev.id}`,
          label: t("tickets_open_in"),
          opensAt: ev.registrationOpeningDate!,
          ticketUrl: ev.registrationLink,
        },
      });
    }
  }
  upcomingWaves.sort((a, b) => new Date(a.wave.opensAt).getTime() - new Date(b.wave.opensAt).getTime());

  filteredEvents.sort((a, b) => {
    const timeA = a.timestamp || new Date(a.scrapedAt || 0).getTime();
    const timeB = b.timestamp || new Date(b.scrapedAt || 0).getTime();
    const isPastA = timeA < now;
    const isPastB = timeB < now;
    if (isPastA && !isPastB) return 1;
    if (!isPastA && isPastB) return -1;

    if (sortBy === "hot_tickets") {
      const openA = a.registrationOpeningDate ? new Date(a.registrationOpeningDate).getTime() : Infinity;
      const openB = b.registrationOpeningDate ? new Date(b.registrationOpeningDate).getTime() : Infinity;
      const isSoonA = openA > now;
      const isSoonB = openB > now;
      if (isSoonA && !isSoonB) return -1;
      if (!isSoonA && isSoonB) return 1;
      if (isSoonA && isSoonB) return openA - openB;
    }

    return timeA - timeB;
  });

  return (
    <div className="w-full max-w-5xl flex flex-col gap-8">
      {/* Hero */}
      <section className="flex flex-col items-center text-center space-y-3 py-8">
        <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl">{t("hero_title")}</h1>
        <p className="text-lg text-muted-foreground max-w-[700px]">{t("hero_subtitle")}</p>
      </section>

      {/* Filtres & Recherche */}
      <section className="flex flex-col gap-4 bg-muted/30 p-4 rounded-xl border">
        <Input
          type="text"
          placeholder={t("search_placeholder")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-background border-primary/20 focus-visible:ring-primary"
        />

        <div className="flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex flex-wrap gap-2 w-full md:w-auto justify-center md:justify-start">
            {GAMES.map((game) => (
              <Button
                key={game}
                variant={selectedGame === game ? "default" : "outline"}
                onClick={() => setSelectedGame(game)}
                className="rounded-full"
                size="sm"
              >
                {game === "Tous" ? t("filter_all") : game}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-center md:justify-end">
            <Select value={selectedRegion} onValueChange={(val: any) => setSelectedRegion(val || "all")}>
              <SelectTrigger className="w-[145px] h-9 text-xs font-semibold bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">🌐 Toutes régions</SelectItem>
                <SelectItem value="Europe">🇪🇺 Europe</SelectItem>
                <SelectItem value="North America">🇺🇸 North America</SelectItem>
                <SelectItem value="Oceania">🇦🇺 Oceania</SelectItem>
                <SelectItem value="Latin America">🌎 Latin America</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground font-medium hidden sm:inline-block">
                {t("tz_selector_label")}
              </span>
              <Select value={tzMode} onValueChange={(val: any) => setTzMode(val || "user")}>
                <SelectTrigger className="w-[155px] h-9 text-xs font-semibold bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">{t("tz_user_mode")}</SelectItem>
                  <SelectItem value="venue">{t("tz_venue_mode")}</SelectItem>
                  <SelectItem value="utc">{t("tz_utc_mode")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground font-medium hidden sm:inline-block">
                {t("sort_by")}
              </span>
              <Select value={sortBy} onValueChange={(val: any) => setSortBy(val || "hot_tickets")}>
                <SelectTrigger className="w-[185px] h-9 text-xs font-semibold bg-background">
                  <SelectValue placeholder={t("sort_by")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hot_tickets">{t("sort_hot_tickets")}</SelectItem>
                  <SelectItem value="date">{t("sort_date")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Checkbox
            id="showPast"
            checked={showPast}
            onCheckedChange={(checked) => setShowPast(checked === true)}
          />
          <Label htmlFor="showPast" className="text-xs text-muted-foreground cursor-pointer">
            {t("show_past_events")}
          </Label>
        </div>
      </section>

      {/* Info Sync */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground bg-primary/5 p-3 rounded-lg border border-primary/10">
        <span className="text-primary animate-pulse">🔄</span>
        <p>{t("sync_notice")}</p>
      </div>

      {/* Erreur Firestore explicite */}
      {dbError && (
        <div className="p-4 rounded-xl border border-red-500/40 bg-red-950/30 text-red-300 text-sm">
          ⚠️ Erreur de chargement Firestore : {dbError}
        </div>
      )}

      {/* Section Billetteries Imminentes (par vague d'ouverture) */}
      {upcomingWaves.length > 0 && searchQuery.trim() === "" && (
        <section className="p-6 bg-gradient-to-r from-red-950/40 via-background to-amber-950/30 rounded-2xl border-2 border-red-500/40 shadow-lg">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-6">
            <div>
              <h2 className="text-2xl font-black text-red-500">{t("hot_section_title")}</h2>
              <p className="text-sm text-muted-foreground mt-1">{t("hot_section_desc")}</p>
            </div>
            <span className="px-3 py-1 bg-red-500/20 text-red-400 border border-red-500/30 rounded-full text-xs font-bold animate-pulse">
              {upcomingWaves.length} vague(s) à venir
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {upcomingWaves.slice(0, 9).map(({ event, wave }) => (
              <div
                key={`hot-${event.id}-${wave.id}`}
                className="border-2 border-red-500/40 rounded-xl p-5 flex flex-col justify-between bg-card/90 shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                        {event.game || "TCG"}
                      </span>
                      {event.region && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border">
                          {event.region}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] uppercase font-bold text-red-400 bg-red-950/60 px-2 py-0.5 rounded border border-red-800">
                      Vague à venir
                    </span>
                  </div>
                  <h3 className="text-base font-bold mb-1 leading-tight">{event.name}</h3>
                  <p className="text-sm font-extrabold text-amber-400 mb-3">🎟️ {wave.label}</p>

                  <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 rounded-md">
                    <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase mb-1">
                      🚨 {t("tickets_open_in")}
                    </p>
                    <Countdown
                      targetDate={wave.opensAt}
                      location={event.location}
                      tzMode={tzMode}
                      language={language}
                    />
                  </div>

                  {wave.notes && (
                    <p className="text-xs text-muted-foreground italic mb-2">ℹ️ {wave.notes}</p>
                  )}
                  <p className="text-xs text-muted-foreground flex items-center gap-2 mb-1">📅 {event.date}</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-2 mb-4">📍 {event.location}</p>
                </div>

                <div className="flex flex-col gap-2 mt-2">
                  {(wave.ticketUrl || event.registrationLink) && (
                    <a
                      href={wave.ticketUrl || event.registrationLink}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full"
                    >
                      <Button
                        variant="outline"
                        className="w-full border-green-600/30 text-green-500 hover:bg-green-600/10 font-bold"
                      >
                        {t("btn_external_ticket")} ↗
                      </Button>
                    </a>
                  )}
                  {event.sourcePage && (
                    <a href={event.sourcePage} target="_blank" rel="noreferrer" className="w-full">
                      <Button variant="outline" className="w-full text-xs">
                        {t("btn_reference_page")} ↗
                      </Button>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Liste des tournois */}
      <section className="flex flex-col gap-6">
        {loading ? (
          <div className="flex justify-center p-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="text-center p-12 border rounded-xl bg-muted/30 space-y-2">
            <p className="text-lg font-semibold">{t("no_events_found")}</p>
            <p className="text-sm text-muted-foreground">
              Lance le workflow GitHub Actions (Run workflow) pour synchroniser immédiatement les tournois.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEvents.map((event) => {
              const isPast = event.timestamp ? event.timestamp < now : false;
              const isOpeningSoon = isValidFutureOpening(event, now);

              return (
                <div
                  key={event.id}
                  className={`border rounded-xl p-5 flex flex-col justify-between bg-card text-card-foreground shadow-sm transition-all hover:shadow-md ${
                    isPast ? "opacity-60 grayscale-[50%]" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            isPast
                              ? "bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                              : "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200"
                          }`}
                        >
                          {event.game || "TCG"}
                        </span>
                        {event.region && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border">
                            {event.region}
                          </span>
                        )}
                      </div>
                      {isPast && (
                        <span className="text-xs font-bold text-red-500 uppercase">{t("event_over")}</span>
                      )}
                    </div>

                    <h3 className="text-lg font-bold mb-2 leading-tight">{event.name}</h3>

                    {isOpeningSoon && (
                      <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-md">
                        <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase mb-1">
                          🚨 {t("tickets_open_in")}
                        </p>
                        <Countdown
                          targetDate={event.registrationOpeningDate!}
                          location={event.location}
                          tzMode={tzMode}
                          language={language}
                        />
                      </div>
                    )}

                    <p className="text-sm text-muted-foreground flex items-center gap-2 mb-1">📅 {event.date}</p>
                    <p className="text-sm text-muted-foreground flex items-center gap-2 mb-4">📍 {event.location}</p>

                    {/* Calendrier complet des vagues d'ouverture (extrait par Gemini) */}
                    {Array.isArray(event.registrationWaves) && event.registrationWaves.length > 0 && (
                      <div className="mb-4 p-3 bg-muted/20 border rounded-lg">
                        <h4 className="text-xs font-bold mb-2 text-amber-400">📅 Vagues d&apos;ouverture</h4>
                        <div className="space-y-2">
                          {event.registrationWaves.map((wave) => {
                            const isWaveFuture = new Date(wave.opensAt).getTime() > now;
                            const targetTz =
                              tzMode === "venue"
                                ? getEventTimezone(event.location)
                                : tzMode === "utc"
                                ? "UTC"
                                : getUserTimezone();
                            const fmt = formatInTimezone(wave.opensAt, targetTz, language);
                            return (
                              <div
                                key={wave.id}
                                className={`p-2 rounded-md border text-xs flex flex-col gap-0.5 ${
                                  isWaveFuture
                                    ? "bg-amber-950/30 border-amber-500/40"
                                    : "bg-background/40 opacity-60"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold truncate" title={wave.label}>
                                    {wave.label}
                                  </span>
                                  <span
                                    className={`text-[9px] uppercase font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                      isWaveFuture
                                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                        : "bg-muted text-muted-foreground"
                                    }`}
                                  >
                                    {isWaveFuture ? "À venir" : "Ouverte / Passée"}
                                  </span>
                                </div>
                                <span className="text-[10px] text-muted-foreground capitalize">
                                  🕒 {fmt.fullDate} à {fmt.timeStr} ({fmt.tzAbbr})
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {event.tickets && event.tickets.length > 0 && (
                      <div className="mb-4 p-3 bg-muted/20 border rounded-lg">
                        <h4 className="text-xs font-bold mb-2 text-primary">{t("official_tickets")}</h4>
                        <div className="space-y-2">
                          {event.tickets.map((ticket, idx) => {
                            const isClosedShop =
                              ticket.status === "Unknown" &&
                              ticket.type.toLowerCase().includes("hors vente");
                            const displayStatus = isOpeningSoon
                              ? t("status_upcoming")
                              : isClosedShop
                              ? "Hors vente"
                              : ticket.status;
                            const isSoldOut = !isOpeningSoon && ticket.status === "Sold Out";
                            const isAvailable = !isOpeningSoon && ticket.status === "Available";

                            return (
                              <div
                                key={idx}
                                className="flex justify-between items-center bg-background/60 p-2 rounded-md border text-xs"
                              >
                                <span className="font-medium truncate mr-2" title={ticket.type}>
                                  {isClosedShop ? "Billetterie" : ticket.type}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {ticket.price !== "—" && (
                                    <span className="font-bold text-foreground/80">{ticket.price}</span>
                                  )}
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider ${
                                      isSoldOut
                                        ? "bg-red-100 text-red-700 border border-red-200"
                                        : isAvailable
                                        ? "bg-green-100 text-green-700 border border-green-200"
                                        : "bg-amber-100 text-amber-700 border border-amber-200"
                                    }`}
                                  >
                                    {displayStatus}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-2 flex flex-col gap-2">
                    {event.registrationLink && (
                      <a href={event.registrationLink} target="_blank" rel="noreferrer" className="w-full">
                        <Button
                          variant="outline"
                          className="w-full border-green-600/30 text-green-500 hover:bg-green-600/10 font-semibold"
                        >
                          {t("btn_external_ticket")} ↗
                        </Button>
                      </a>
                    )}
                    {event.sourcePage && (
                      <a href={event.sourcePage} target="_blank" rel="noreferrer" className="w-full">
                        <Button variant="outline" className="w-full">
                          {t("btn_reference_page")} ↗
                        </Button>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section Alertes Discord */}
      <section
        id="discord-alerts"
        className="mt-4 p-6 rounded-2xl border border-indigo-500/30 bg-indigo-950/20 flex flex-col gap-4"
      >
        <div>
          <h2 className="text-xl font-bold text-indigo-400">{t("discord_title")}</h2>
          <p className="text-sm text-muted-foreground mt-1">{t("discord_desc")}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-background/60 border">
            <p className="font-bold text-blue-400 mb-1">🆕 Annonce</p>
            <p className="text-muted-foreground">Dès qu&apos;un nouveau Regional One Piece est publié.</p>
          </div>
          <div className="p-3 rounded-lg bg-background/60 border">
            <p className="font-bold text-amber-400 mb-1">📅 Rappel J-3 & J-1</p>
            <p className="text-muted-foreground">Rappel automatique avant l&apos;ouverture avec heure locale Discord.</p>
          </div>
          <div className="p-3 rounded-lg bg-background/60 border">
            <p className="font-bold text-red-400 mb-1">🔥 Alerte H-1</p>
            <p className="text-muted-foreground">Ping du rôle de la team 1 heure avant le drop pour être prêt.</p>
          </div>
          <div className="p-3 rounded-lg bg-background/60 border">
            <p className="font-bold text-green-400 mb-1">🚨 Ouverture Live</p>
            <p className="text-muted-foreground">Lien direct vers la billetterie dès l&apos;ouverture des places.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
