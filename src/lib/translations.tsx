"use client";

import React, { createContext, useContext, useState, useEffect } from "react";

export type Language = "fr" | "en" | "es";

interface Translations {
  [key: string]: {
    fr: string;
    en: string;
    es: string;
  };
}

export const translations: Translations = {
  // Navigation & Header
  nav_events: { fr: "Événements", en: "Tournaments", es: "Torneos" },
  nav_my_events: { fr: "Mes Favoris", en: "My Favorites", es: "Mis Favoritos" },
  nav_my_trips: { fr: "Mes Trajets", en: "My Trips", es: "Mis Viajes" },
  nav_friends: { fr: "Amis", en: "Friends", es: "Amigos" },
  nav_profile: { fr: "Mon Profil", en: "My Profile", es: "Mi Perfil" },
  nav_login: { fr: "Connexion", en: "Sign In", es: "Iniciar Sesión" },
  nav_logout: { fr: "Déconnexion", en: "Sign Out", es: "Cerrar Sesión" },

  // Home Hero & Search
  hero_title: { fr: "Calendrier Compétitif TCG", en: "Competitive TCG Calendar", es: "Calendario Competitivo TCG" },
  hero_subtitle: { 
    fr: "Trouve tes tournois majeurs, surveille l'ouverture des billetteries et partage tes trajets entre joueurs.", 
    en: "Track major tournaments, watch ticket drops and share carpools with other players.", 
    es: "Encuentra torneos importantes, vigila la venta de entradas y comparte viajes con otros jugadores." 
  },
  search_placeholder: { 
    fr: "Rechercher une ville, un tournoi, un organisateur...", 
    en: "Search by city, tournament, organizer...", 
    es: "Buscar por ciudad, torneo, organizador..." 
  },
  filter_all: { fr: "Tous", en: "All", es: "Todos" },
  sort_by: { fr: "Trier par :", en: "Sort by:", es: "Ordenar por:" },
  sort_hot_tickets: { fr: "🚨 Billetteries Imminentes", en: "🚨 Opening Soon First", es: "🚨 Apertura Inminente" },
  sort_date: { fr: "📅 Date (Prochains)", en: "📅 Date (Upcoming)", es: "📅 Fecha (Próximos)" },
  sort_distance: { fr: "📍 Proximité (Distance)", en: "📍 Distance (Nearest)", es: "📍 Distancia (Cercanos)" },
  sort_followed: { fr: "⭐ Suivis uniquement", en: "⭐ Favorites only", es: "⭐ Solo seguidos" },
  sort_not_followed: { fr: "❌ Non suivis", en: "❌ Not followed", es: "❌ No seguidos" },
  hot_section_title: { fr: "🚨 Billetteries Ouvrant Très Bientôt", en: "🚨 Ticket Sales Opening Soon", es: "🚨 Entradas a la venta próximamente" },
  hot_section_desc: { 
    fr: "Ces tournois ouvrent leurs inscriptions dans les prochains jours. Prépare-toi à cliquer !", 
    en: "These tournaments open registrations in the coming days. Get ready to click!", 
    es: "Estos torneos abren inscripciones en los próximos días. ¡Prepárate!" 
  },
  sync_notice: { 
    fr: "Les tournois et l'état des billetteries sont synchronisés automatiquement chaque nuit.", 
    en: "Tournaments and ticket availability are automatically synchronized every night.", 
    es: "Los torneos y la disponibilidad de entradas se sincronizan automáticamente cada noche." 
  },
  no_events_found: { fr: "Aucun événement trouvé.", en: "No events found.", es: "No se encontraron eventos." },

  tz_selector_label: { fr: "Fuseau :", en: "Timezone:", es: "Zona horaria:" },
  tz_user_mode: { fr: "🌍 Mon heure", en: "🌍 My local time", es: "🌍 Mi hora local" },
  tz_venue_mode: { fr: "📍 Heure du tournoi", en: "📍 Tournament local time", es: "📍 Hora del torneo" },
  tz_utc_mode: { fr: "🌐 Heure UTC", en: "🌐 UTC Time", es: "🌐 Hora UTC" },
  tz_opens_at: { fr: "Ouverture :", en: "Opens:", es: "Abre:" },
  tz_venue_equiv: { fr: "Heure sur place :", en: "Venue time:", es: "Hora del lugar:" },
  tz_user_equiv: { fr: "Votre heure :", en: "Your time:", es: "Su hora:" },
  
  // Event Cards
  event_over: { fr: "Terminé", en: "Ended", es: "Terminado" },
  event_followed: { fr: "⭐ Suivi", en: "⭐ Followed", es: "⭐ Seguido" },
  event_follow: { fr: "⭐ Suivre l'événement", en: "⭐ Follow event", es: "⭐ Seguir evento" },
  event_following: { fr: "✅ Suivi", en: "✅ Following", es: "✅ Siguiendo" },
  tickets_open_in: { fr: "🚨 Ouverture Billetterie dans", en: "🚨 Ticket Sale starts in", es: "🚨 Venta de entradas en" },
  ticket_status_available: { fr: "Places Disponibles", en: "Tickets Available", es: "Entradas Disponibles" },
  ticket_status_soldout: { fr: "Complet / Sold Out", en: "Sold Out", es: "Agotado" },
  btn_external_ticket: { fr: "Billetterie Externe", en: "Ticket Website", es: "Sitio de Entradas" },
  btn_hotels: { fr: "🏨 Voir Hôtels (Dates auto)", en: "🏨 View Hotels (Auto dates)", es: "🏨 Ver Hoteles (Fechas auto)" },
  btn_offer_carpool: { fr: "🚗 Proposer un trajet", en: "🚗 Offer a ride", es: "🚗 Publicar viaje" },
  btn_request_seat: { fr: "🙋‍♂️ Demander une place", en: "🙋‍♂️ Request a seat", es: "🙋‍♂️ Solicitar plaza" },

  // Carpool details
  carpools_available: { fr: "Covoiturages disponibles", en: "Available carpools", es: "Viajes compartidos disponibles" },
  seats_left: { fr: "place(s) dispo", en: "seat(s) left", es: "plaza(s) disponible(s)" },
  departure_label: { fr: "Départ", en: "Departure", es: "Salida" },
  price_per_seat: { fr: "par place", en: "per seat", es: "por plaza" },

  // Footer & Legal
  footer_text: { 
    fr: "Bâti pour les joueurs compétitifs. Les données proviennent des annonces officielles.", 
    en: "Built for competitive card players. Data retrieved from official announcements.", 
    es: "Creado para jugadores competitivos. Datos obtenidos de anuncios oficiales." 
  },
  footer_terms: { fr: "CGU & Mentions Légales", en: "Terms & Legal Notice", es: "Términos y Aviso Legal" },

  // Messages & Toasts
  toast_logged_out: { fr: "Déconnexion réussie.", en: "Successfully signed out.", es: "Sesión cerrada correctamente." },
  toast_login_required: { fr: "Tu dois être connecté pour cette action.", en: "Sign-in required for this action.", es: "Debes iniciar sesión para esta acción." }
};

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  language: "fr",
  setLanguage: () => {},
  t: (key: string) => key,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>("fr");

  useEffect(() => {
    // 1. Lire depuis localStorage ou détecter la langue du navigateur
    const saved = localStorage.getItem("tcg_language") as Language | null;
    if (saved && (saved === "fr" || saved === "en" || saved === "es")) {
      setLanguageState(saved);
    } else {
      const browserLang = navigator.language?.slice(0, 2);
      if (browserLang === "en" || browserLang === "es") {
        setLanguageState(browserLang);
      }
    }
  }, []);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem("tcg_language", lang);
  };

  const t = (key: string): string => {
    if (!translations[key]) return key;
    return translations[key][language] || translations[key]["fr"] || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useTranslation() {
  return useContext(LanguageContext);
}
