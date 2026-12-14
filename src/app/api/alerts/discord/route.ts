import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs, doc, updateDoc, arrayUnion } from 'firebase/firestore';

type ReminderStage = 'NEW_EVENT' | 'J-3' | 'J-1' | 'H-1' | 'OPEN';

interface DiscordEmbed {
  title: string;
  description?: string;
  url?: string;
  color: number;
  fields: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  timestamp?: string;
}

const STAGE_CONFIG: Record<
  ReminderStage,
  { badge: string; color: number; urgent: boolean; headline: string }
> = {
  NEW_EVENT: {
    badge: '🆕 NOUVEAU TOURNOI ANNONCÉ',
    color: 0x3b82f6, // Bleu
    urgent: false,
    headline: 'Un nouvel événement compétitif vient d’être détecté.',
  },
  'J-3': {
    badge: '📅 RAPPEL J-3 — OUVERTURE DANS 3 JOURS',
    color: 0xf59e0b, // Ambre
    urgent: false,
    headline: 'Préparez votre compte Bandai TCG+ / billetterie !',
  },
  'J-1': {
    badge: '⏰ RAPPEL J-1 — OUVERTURE DEMAIN',
    color: 0xf97316, // Orange
    urgent: true,
    headline: 'Les inscriptions ouvrent dans moins de 24h !',
  },
  'H-1': {
    badge: '🔥 ALERTE H-1 — OUVERTURE IMMINENTE',
    color: 0xef4444, // Rouge vif
    urgent: true,
    headline: 'Ouvrez la page de billetterie dès maintenant, les places partent en quelques minutes !',
  },
  OPEN: {
    badge: '🚨 INSCRIPTIONS OUVERTES MAINTENANT !',
    color: 0x22c55e, // Vert vif
    urgent: true,
    headline: 'Go go go ! Les inscriptions sont officiellement ouvertes.',
  },
};

async function sendDiscordWebhook(webhookUrl: string, content: string | undefined, embeds: DiscordEmbed[]) {
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'TCG Tracker Alerts',
      ...(content ? { content } : {}),
      embeds,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Discord Webhook HTTP ${res.status}: ${errText}`);
  }
}

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Non autorisé', { status: 401 });
    }

    const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
    if (!webhookUrl) {
      return NextResponse.json(
        {
          success: false,
          error: 'DISCORD_WEBHOOK_URL non configuré dans les variables d’environnement.',
        },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(req.url);
    const isTest = searchParams.get('test') === 'true';
    const pingRoleId = process.env.DISCORD_PING_ROLE_ID;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || '';

    // Mode test : envoie un embed de vérification sur le salon Discord
    if (isTest) {
      const demoUnix = Math.floor((Date.now() + 3600 * 1000) / 1000);
      await sendDiscordWebhook(
        webhookUrl,
        pingRoleId ? `<@&${pingRoleId}> Test de connexion TCG Tracker ✅` : 'Test de connexion TCG Tracker ✅',
        [
          {
            title: '🏴‍☠️ Bot d’Alertes One Piece Regionals Opérationnel !',
            description:
              'Votre serveur Discord recevra désormais automatiquement les annonces et rappels d’ouverture d’inscription (**J-3**, **J-1**, **H-1**, et **Ouverture**).',
            url: siteUrl || undefined,
            color: 0x22c55e,
            fields: [
              { name: 'Exemple de compte à rebours natif', value: `<t:${demoUnix}:F> (<t:${demoUnix}:R>)`, inline: false },
              { name: 'Jeux surveillés', value: process.env.DISCORD_ALERT_GAMES || 'One Piece', inline: true },
              { name: 'Fréquence de vérif', value: 'Toutes les 30 min', inline: true },
            ],
            footer: { text: 'TCG Tracker • Alertes automatiques' },
            timestamp: new Date().toISOString(),
          },
        ]
      );

      return NextResponse.json({ success: true, message: 'Message de test envoyé sur Discord !' });
    }

    // Filtrage des jeux et régions à notifier (par défaut : One Piece + Europe pour la team TCG)
    const allowedGamesParam = searchParams.get('games') || process.env.DISCORD_ALERT_GAMES || 'One Piece';
    const allowedGames =
      allowedGamesParam.toLowerCase() === 'all'
        ? null
        : allowedGamesParam
            .split(',')
            .map((g) => g.trim().toLowerCase())
            .filter(Boolean);

    const allowedRegionsParam = searchParams.get('regions') || process.env.DISCORD_ALERT_REGIONS || 'Europe';
    const allowedRegions =
      allowedRegionsParam.toLowerCase() === 'all'
        ? null
        : allowedRegionsParam
            .split(',')
            .map((r) => r.trim().toLowerCase())
            .filter(Boolean);

    const eventsSnap = await getDocs(collection(db, 'events'));
    const now = Date.now();
    const sentLogs: string[] = [];

    for (const eventDoc of eventsSnap.docs) {
      const event = eventDoc.data();

      // Ignorer les événements passés
      if (event.timestamp && event.timestamp < now) continue;

      // Filtrer par jeu
      const eventGame = (event.game || '').toLowerCase();
      if (allowedGames && !allowedGames.includes(eventGame)) continue;

      // Filtrer par région (si l'événement possède une région définie)
      const eventRegion = (event.region || '').toLowerCase();
      if (allowedRegions && eventRegion && !allowedRegions.includes(eventRegion)) continue;

      const sentReminders: string[] = Array.isArray(event.sentReminders) ? event.sentReminders : [];

      // A. Annonce initiale d'un nouvel événement
      if (!sentReminders.includes('NEW_EVENT')) {
        const cfg = STAGE_CONFIG.NEW_EVENT;
        const fields: { name: string; value: string; inline?: boolean }[] = [
          { name: '🎮 Jeu', value: event.game || 'TCG', inline: true },
          { name: '📅 Date du tournoi', value: event.date || 'À confirmer', inline: true },
          { name: '📍 Lieu', value: event.location || 'Non précisé', inline: true },
        ];

        const waves: any[] = Array.isArray(event.registrationWaves) ? event.registrationWaves : [];
        const futureWaves = waves.filter((w) => new Date(w.opensAt).getTime() > now);
        if (futureWaves.length > 0) {
          fields.push({
            name: '🎟️ Prochaines vagues d’ouverture',
            value: futureWaves
              .slice(0, 5)
              .map((w) => {
                const u = Math.floor(new Date(w.opensAt).getTime() / 1000);
                return `• **${w.label}** : <t:${u}:F> (<t:${u}:R>)`;
              })
              .join('\n'),
            inline: false,
          });
        }

        if (event.registrationLink) {
          fields.push({
            name: '🔗 Billetterie',
            value: `[Accéder à la billetterie](${event.registrationLink})`,
            inline: false,
          });
        }

        await sendDiscordWebhook(webhookUrl, undefined, [
          {
            title: `${cfg.badge}\n${event.name}`,
            description: cfg.headline,
            url: event.sourcePage || event.registrationLink || siteUrl || undefined,
            color: cfg.color,
            fields,
            footer: { text: 'TCG Tracker • Rappels automatiques Regionals' },
            timestamp: new Date().toISOString(),
          },
        ]);

        await updateDoc(doc(db, 'events', eventDoc.id), {
          sentReminders: arrayUnion('NEW_EVENT'),
        });
        sentLogs.push(`[NEW_EVENT] ${event.name}`);
      }

      // B. Rappels multi-vagues (J-3, J-1, H-1, OPEN) pour chaque vague d'ouverture extraite par Gemini
      const wavesToCheck: { id: string; label: string; opensAt: string; ticketUrl?: string; notes?: string }[] =
        Array.isArray(event.registrationWaves) && event.registrationWaves.length > 0
          ? event.registrationWaves
          : event.registrationOpeningDate
          ? [{ id: 'default', label: 'Ouverture Billetterie', opensAt: event.registrationOpeningDate, ticketUrl: event.registrationLink }]
          : [];

      for (const wave of wavesToCheck) {
        const openMs = new Date(wave.opensAt).getTime();
        if (isNaN(openMs)) continue;

        const diffHours = (openMs - now) / (1000 * 60 * 60);
        let stage: ReminderStage | null = null;

        if (diffHours <= 72 && diffHours > 24 && !sentReminders.includes(`wave:${wave.id}:J-3`)) {
          stage = 'J-3';
        } else if (diffHours <= 24 && diffHours > 1.5 && !sentReminders.includes(`wave:${wave.id}:J-1`)) {
          stage = 'J-1';
        } else if (diffHours <= 1.5 && diffHours > 0 && !sentReminders.includes(`wave:${wave.id}:H-1`)) {
          stage = 'H-1';
        } else if (diffHours <= 0 && diffHours >= -2 && !sentReminders.includes(`wave:${wave.id}:OPEN`)) {
          stage = 'OPEN';
        }

        if (!stage) continue;

        const cfg = STAGE_CONFIG[stage];
        const openUnix = Math.floor(openMs / 1000);
        const ticketUrl = wave.ticketUrl || event.registrationLink;

        const fields: { name: string; value: string; inline?: boolean }[] = [
          { name: '🎟️ Vague concernée', value: `**${wave.label}**`, inline: false },
          { name: '⏰ Ouverture (votre heure locale)', value: `<t:${openUnix}:F> — **<t:${openUnix}:R>**`, inline: false },
          { name: '📅 Tournoi', value: `${event.date || 'À confirmer'} • ${event.location || ''}`, inline: true },
        ];

        if (wave.notes) {
          fields.push({ name: 'ℹ️ Info', value: wave.notes, inline: true });
        }
        if (ticketUrl) {
          fields.push({ name: '🔗 Lien direct', value: `[Ouvrir la billetterie](${ticketUrl})`, inline: false });
        }

        const mention = cfg.urgent && pingRoleId ? `<@&${pingRoleId}>` : undefined;
        await sendDiscordWebhook(webhookUrl, mention, [
          {
            title: `${cfg.badge}\n${event.name}`,
            description: cfg.headline,
            url: ticketUrl || siteUrl || undefined,
            color: cfg.color,
            fields,
            footer: { text: 'TCG Tracker • Rappels automatiques par vague' },
            timestamp: new Date().toISOString(),
          },
        ]);

        const reminderKey = `wave:${wave.id}:${stage}`;
        await updateDoc(doc(db, 'events', eventDoc.id), {
          sentReminders: arrayUnion(reminderKey),
        });
        sentReminders.push(reminderKey);
        sentLogs.push(`[${stage}] ${event.name} — ${wave.label}`);
      }

      // C. Alerte immédiate si Playwright détecte un billet qui repasse "Available"
      const hasAvailableTicket =
        Array.isArray(event.tickets) && event.tickets.some((t: any) => t.status === 'Available');
      if (hasAvailableTicket && !sentReminders.includes('TICKET_AVAILABLE')) {
        const cfg = STAGE_CONFIG.OPEN;
        const mention = pingRoleId ? `<@&${pingRoleId}>` : undefined;
        await sendDiscordWebhook(webhookUrl, mention, [
          {
            title: `${cfg.badge}\n${event.name}`,
            description: 'Des billets viennent d’être détectés comme **DISPONIBLES** sur la billetterie !',
            url: event.registrationLink || siteUrl || undefined,
            color: cfg.color,
            fields: [
              { name: '📅 Tournoi', value: event.date || 'À confirmer', inline: true },
              { name: '📍 Lieu', value: event.location || 'Non précisé', inline: true },
              ...(event.registrationLink
                ? [{ name: '🔗 Lien direct', value: `[Prendre sa place](${event.registrationLink})`, inline: false }]
                : []),
            ],
            footer: { text: 'TCG Tracker • Détection Playwright' },
            timestamp: new Date().toISOString(),
          },
        ]);
        await updateDoc(doc(db, 'events', eventDoc.id), {
          sentReminders: arrayUnion('TICKET_AVAILABLE'),
        });
        sentLogs.push(`[TICKET_AVAILABLE] ${event.name}`);
      }
    }

    return NextResponse.json({
      success: true,
      alertsSent: sentLogs.length,
      details: sentLogs,
    });
  } catch (error: any) {
    console.error('Discord Alert Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
