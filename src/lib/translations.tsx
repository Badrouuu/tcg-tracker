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
  nav_events: { fr: "Tournois", en: "Tournaments", es: "Torneos" },
  nav_discord: { fr: "Alertes Discord", en: "Discord Alerts", es: "Alertas Discord" },

  // Hero & Search
  hero_title: {
    fr: "Ne rate plus aucune inscription Regional.",
    en: "Never miss a Regional registration again.",
    es: "No te pierdas ninguna inscripción Regional.",
  },
  hero_subtitle: {
    fr: "Suis les dates d'ouverture des billetteries One Piece, Pokémon et Riftbound avec comptes à rebours, fuseaux horaires et rappels Discord automatiques.",
    en: "Track One Piece, Pokémon and Riftbound ticket drops with live countdowns, timezone conversion and automatic Discord reminders.",
    es: "Sigue las fechas de venta de entradas de One Piece, Pokémon y Riftbound con cuenta regresiva, zonas horarias y recordatorios en Discord.",
  },
  search_placeholder: {
    fr: "Rechercher une ville, un tournoi, un organisateur...",
    en: "Search by city, tournament, organizer...",
    es: "Buscar por ciudad, torneo, organizador...",
  },
  filter_all: { fr: "Tous", en: "All", es: "Todos" },
  sort_by: { fr: "Trier par :", en: "Sort by:", es: "Ordenar por:" },
  sort_hot_tickets: { fr: "🚨 Billetteries Imminentes", en: "🚨 Opening Soon First", es: "🚨 Apertura Inminente" },
  sort_date: { fr: "📅 Date (Prochains)", en: "📅 Date (Upcoming)", es: "📅 Fecha (Próximos)" },

  // Timezone
  tz_selector_label: { fr: "Fuseau :", en: "Timezone:", es: "Zona horaria:" },
  tz_user_mode: { fr: "🌍 Mon heure", en: "🌍 My local time", es: "🌍 Mi hora local" },
  tz_venue_mode: { fr: "📍 Heure du tournoi", en: "📍 Tournament local time", es: "📍 Hora del torneo" },
  tz_utc_mode: { fr: "🌐 Heure UTC", en: "🌐 UTC Time", es: "🌐 Hora UTC" },

  // Hot section & Sync
  hot_section_title: {
    fr: "🚨 Billetteries Ouvrant Très Bientôt",
    en: "🚨 Ticket Sales Opening Soon",
    es: "🚨 Entradas a la venta próximamente",
  },
  hot_section_desc: {
    fr: "Ces tournois ouvrent leurs inscriptions prochainement. Prépare ton compte Bandai TCG+ / billetterie !",
    en: "These tournaments open registrations soon. Get your Bandai TCG+ / ticketing tab ready!",
    es: "Estos torneos abren inscripciones pronto. ¡Prepara tu cuenta de Bandai TCG+!",
  },
  sync_notice: {
    fr: "Synchronisation automatique des tournois, billetteries et rappels Discord (J-3, J-1, H-1, Ouverture).",
    en: "Automatic tournament sync, ticket tracking and Discord reminders (3d, 24h, 1h, Live).",
    es: "Sincronización automática de torneos, entradas y recordatorios de Discord (3d, 24h, 1h, Apertura).",
  },
  no_events_found: { fr: "Aucun événement trouvé.", en: "No events found.", es: "No se encontraron eventos." },
  show_past_events: { fr: "Afficher les tournois passés", en: "Show past tournaments", es: "Mostrar torneos pasados" },

  // Event Cards
  event_over: { fr: "Terminé", en: "Ended", es: "Terminado" },
  tickets_open_in: { fr: "Ouverture Billetterie dans", en: "Ticket Sale starts in", es: "Venta de entradas en" },
  official_tickets: { fr: "🎟️ Billetterie Officielle", en: "🎟️ Official Ticketing", es: "🎟️ Entradas Oficiales" },
  status_upcoming: { fr: "À venir", en: "Upcoming", es: "Próximamente" },
  btn_external_ticket: { fr: "Accéder à la billetterie", en: "Open Ticket Page", es: "Ir a las entradas" },
  btn_reference_page: { fr: "📄 Page Officielle (Référence)", en: "📄 Official Reference Page", es: "📄 Página Oficial" },

  // Discord Section
  discord_title: {
    fr: "🤖 Rappels Automatiques Discord (One Piece Regionals)",
    en: "🤖 Automatic Discord Reminders (One Piece Regionals)",
    es: "🤖 Recordatorios Automáticos en Discord (One Piece Regionals)",
  },
  discord_desc: {
    fr: "Connecte le salon Discord de ta team pour recevoir automatiquement les alertes avant l'ouverture des inscriptions, avec heure locale convertie automatiquement pour chaque joueur.",
    en: "Connect your team's Discord channel to automatically receive alerts before registrations open, with native local timezone conversion for every player.",
    es: "Conecta el canal de Discord de tu equipo para recibir alertas automáticas antes de la apertura de inscripciones, con hora local automática para cada jugador.",
  },

  // Footer
  footer_text: {
    fr: "Bâti pour les joueurs compétitifs. Les données proviennent des annonces officielles.",
    en: "Built for competitive card players. Data retrieved from official announcements.",
    es: "Creado para jugadores competitivos. Datos obtenidos de anuncios oficiales.",
  },
  footer_terms: { fr: "Mentions Légales", en: "Legal Notice", es: "Aviso Legal" },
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
