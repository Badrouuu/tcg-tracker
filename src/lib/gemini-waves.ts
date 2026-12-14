import { GoogleGenAI } from '@google/genai';

export interface RegistrationWave {
  id: string;
  label: string;
  opensAt: string; // ISO 8601 UTC (ex: "2027-01-10T09:00:00Z")
  ticketUrl?: string;
  notes?: string;
}

function slugify(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/**
 * Utilise Gemini (Interactions API + Structured Output JSON) pour extraire toutes les vagues
 * d'ouverture de billetterie (Main Event, LCQ, General Entry, Retail, Side Events/Demos)
 * depuis le texte brut d'une page Bandai / Fest / Organisateur.
 */
export async function extractRegistrationWavesWithGemini(
  rawText: string,
  context: {
    eventName: string;
    region: string;
    eventDate: string;
    fallbackUrl: string;
  }
): Promise<RegistrationWave[]> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey || !rawText || rawText.trim().length < 50) {
    return [];
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    // Limiter la taille du texte pour rester rapide et économique
    const truncatedText = rawText.slice(0, 18000);

    const prompt = `You are a precise data extraction engine for competitive Trading Card Game (TCG) tournaments.
Extract ALL distinct ONLINE ticket registration / pre-registration opening waves for the following event:
- Event: ${context.eventName}
- Target Region: ${context.region}
- Tournament Date: ${context.eventDate}

Rules:
1. Only extract waves that apply to the Target Region (${context.region}) or are global to this specific event page. Ignore other regions.
2. Convert every opening date & time (with its timezone such as GMT, UTC, CET, CEST, EDT, EST, PT, ET, AEDT, AEST) accurately into strict ISO 8601 UTC format (YYYY-MM-DDTHH:mm:ssZ).
   Example: "10th January, 9:00am GMT" for a January 2027 event -> "2027-01-10T09:00:00Z".
   Example: "Sold on 14th January 7:00pm GMT = 15th (Friday) Demos" -> label: "Friday Demos (15 Jan)", opensAt: "2027-01-14T19:00:00Z".
3. Infer the correct year from the tournament date (${context.eventDate}) when the year is omitted on a wave (e.g. "25th October" before a January 2027 tournament is 2026-10-25).
4. Do NOT include on-site physical check-in / door opening hours. Only include ONLINE ticket sales / pre-registration opening dates.
5. If a specific ticket URL (e.g. weeztix, weezevent, humanitix, organizedplay) is listed in the text for that wave, include it in ticketUrl; otherwise omit ticketUrl.
6. If there are no registration opening dates in the text, return an empty array [].

SOURCE TEXT:
"""
${truncatedText}
"""`;

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          description: 'List of online ticket registration opening waves',
          items: {
            type: 'object',
            properties: {
              label: {
                type: 'string',
                description: 'Short clear name of the wave (e.g. "Europe Finals / LCQ / General Entry", "On Site Retail Tickets", "Friday Demos")',
              },
              opensAt: {
                type: 'string',
                description: 'Exact opening date and time in ISO 8601 UTC format (YYYY-MM-DDTHH:mm:ssZ)',
              },
              ticketUrl: {
                type: 'string',
                description: 'Direct ticketing URL if explicitly mentioned in the text',
              },
              notes: {
                type: 'string',
                description: 'Short note if relevant (e.g. "Invited Players Only", "First come, first serve")',
              },
            },
            required: ['label', 'opensAt'],
          },
        },
      },
    });

    const outputText = interaction.output_text;
    if (!outputText) return [];

    const parsed = JSON.parse(outputText);
    if (!Array.isArray(parsed)) return [];

    const waves: RegistrationWave[] = [];
    const seenIds = new Set<string>();

    for (const item of parsed) {
      if (!item?.label || !item?.opensAt) continue;
      const d = new Date(item.opensAt);
      if (isNaN(d.getTime())) continue;

      const iso = d.toISOString();
      const id = `${slugify(item.label)}-${iso.slice(0, 10)}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      waves.push({
        id,
        label: String(item.label).trim().slice(0, 100),
        opensAt: iso,
        ticketUrl:
          typeof item.ticketUrl === 'string' && item.ticketUrl.startsWith('http')
            ? item.ticketUrl
            : context.fallbackUrl,
        ...(item.notes ? { notes: String(item.notes).trim().slice(0, 140) } : {}),
      });
    }

    return waves.sort((a, b) => new Date(a.opensAt).getTime() - new Date(b.opensAt).getTime());
  } catch (err) {
    console.error('Gemini wave extraction error:', err);
    return [];
  }
}
