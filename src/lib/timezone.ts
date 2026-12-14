export function getEventTimezone(location: string): string {
  const loc = (location || "").toLowerCase();

  // Australie & Océanie
  if (
    loc.includes("melbourne") ||
    loc.includes("docklands") ||
    loc.includes("marvel stadium") ||
    /\bvic\b/.test(loc) ||
    loc.includes("sydney") ||
    loc.includes("canberra") ||
    loc.includes("brisbane")
  ) {
    return "Australia/Melbourne";
  }
  if (loc.includes("perth") || loc.includes("australia") || loc.includes("australie")) {
    return "Australia/Perth";
  }
  if (loc.includes("auckland") || loc.includes("new zealand") || loc.includes("nouvelle-zélande")) {
    return "Pacific/Auckland";
  }

  // Asie
  if (loc.includes("tokyo") || loc.includes("yokohama") || loc.includes("chiba") || loc.includes("osaka") || loc.includes("japan") || loc.includes("japon")) {
    return "Asia/Tokyo";
  }
  if (loc.includes("singapore") || loc.includes("singapour")) {
    return "Asia/Singapore";
  }
  if (loc.includes("seoul") || loc.includes("korea") || loc.includes("corée")) {
    return "Asia/Seoul";
  }

  // Royaume-Uni & Irlande
  if (loc.includes("london") || loc.includes("manchester") || loc.includes("birmingham") || loc.includes("liverpool") || loc.includes("uk") || loc.includes("united kingdom") || loc.includes("dublin")) {
    return "Europe/London";
  }

  // Europe Centrale / Ouest
  if (
    loc.includes("paris") || loc.includes("nice") || loc.includes("lyon") || loc.includes("lille") || loc.includes("bordeaux") || loc.includes("toulouse") || loc.includes("france") ||
    loc.includes("madrid") || loc.includes("barcelona") || loc.includes("espagne") || loc.includes("spain") ||
    loc.includes("bochum") || loc.includes("dortmund") || loc.includes("berlin") || loc.includes("frankfurt") || loc.includes("germany") || loc.includes("allemagne") ||
    loc.includes("utrecht") || loc.includes("amsterdam") || loc.includes("pays-bas") || loc.includes("netherlands") ||
    loc.includes("brussels") || loc.includes("belgique") || loc.includes("belgium") ||
    loc.includes("milan") || loc.includes("rome") || loc.includes("turin") || loc.includes("italie") || loc.includes("italy") ||
    loc.includes("vienna") || loc.includes("autriche") || loc.includes("austria")
  ) {
    return "Europe/Paris";
  }

  // Amérique du Nord - Côte Est (UTC-5 / UTC-4)
  if (
    loc.includes("philadelphia") || loc.includes("new york") || loc.includes("charlotte") || loc.includes("orlando") ||
    loc.includes("miami") || loc.includes("atlanta") || loc.includes("boston") || loc.includes("baltimore") ||
    loc.includes("toronto") || loc.includes("montreal") || loc.includes("columbus") || loc.includes("pittsburgh") ||
    loc.includes("hartford") || loc.includes("knoxville") || loc.includes("indianapolis")
  ) {
    return "America/New_York";
  }

  // Amérique du Nord - Centre (UTC-6 / UTC-5)
  if (
    loc.includes("dallas") || loc.includes("houston") || loc.includes("austin") || loc.includes("san antonio") || loc.includes("texas") ||
    loc.includes("chicago") || loc.includes("minneapolis") || loc.includes("st. louis") || loc.includes("kansas") || loc.includes("new orleans")
  ) {
    return "America/Chicago";
  }

  // Amérique du Nord - Montagnes (UTC-7 / UTC-6)
  if (loc.includes("denver") || loc.includes("salt lake") || loc.includes("phoenix") || loc.includes("colorado")) {
    return "America/Denver";
  }

  // Amérique du Nord - Côte Ouest (UTC-8 / UTC-7)
  if (
    loc.includes("los angeles") || loc.includes("san diego") || loc.includes("san francisco") || loc.includes("san jose") ||
    loc.includes("seattle") || loc.includes("portland") || loc.includes("las vegas") || loc.includes("vancouver") || loc.includes("sacramento")
  ) {
    return "America/Los_Angeles";
  }

  // Amérique du Sud
  if (loc.includes("são paulo") || loc.includes("rio") || loc.includes("brazil") || loc.includes("brésil")) {
    return "America/Sao_Paulo";
  }
  if (loc.includes("buenos aires") || loc.includes("argentina") || loc.includes("argentine") || loc.includes("santiago") || loc.includes("chili")) {
    return "America/Santiago";
  }

  return "UTC";
}

export function getUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
  } catch {
    return "Europe/Paris";
  }
}

export function formatInTimezone(dateInput: string | number | Date, timeZone: string, language: string = "fr"): { fullDate: string; timeStr: string; tzAbbr: string } {
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return { fullDate: "", timeStr: "", tzAbbr: "" };

    const locale = language === "en" ? "en-US" : language === "es" ? "es-ES" : "fr-FR";

    const formatter = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timeZone,
      timeZoneName: "short"
    });

    const parts = formatter.formatToParts(d);
    const tzPart = parts.find(p => p.type === "timeZoneName")?.value || timeZone;
    
    const dateFormatter = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: timeZone
    });

    const timeFormatter = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timeZone
    });

    return {
      fullDate: dateFormatter.format(d),
      timeStr: timeFormatter.format(d),
      tzAbbr: tzPart
    };
  } catch {
    return { fullDate: String(dateInput), timeStr: "", tzAbbr: timeZone };
  }
}
