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
      const stagesToSend: ReminderStage[] = [];

      // 1. Annonce initiale d'un nouvel événement
      if (!sentReminders.includes('NEW_EVENT')) {
        stagesToSend.push('NEW_EVENT');
      }

      // 2. Rappels basés sur la date d'ouverture de billetterie (uniquement si >= 24h avant le tournoi)
      if (event.registrationOpeningDate) {
        const openMs = new Date(event.registrationOpeningDate).getTime();
        const isNotCheckinDay = !event.timestamp || openMs < event.timestamp - 24 * 60 * 60 * 1000;
        if (!isNaN(openMs) && isNotCheckinDay) {
          const diffMs = openMs - now;
          const diffHours = diffMs / (1000 * 60 * 60);

          if (diffHours <= 72 && diffHours > 24 && !sentReminders.includes('J-3')) {
            stagesToSend.push('J-3');
          } else if (diffHours <= 24 && diffHours > 1.5 && !sentReminders.includes('J-1')) {
            stagesToSend.push('J-1');
          } else if (diffHours <= 1.5 && diffHours > 0 && !sentReminders.includes('H-1')) {
            stagesToSend.push('H-1');
          } else if (diffHours <= 0 && diffHours >= -2 && !sentReminders.includes('OPEN')) {
            stagesToSend.push('OPEN');
          }
        }
      }

      // 3. Ou si un billet vient de passer en statut "Available"
      const hasAvailableTicket =
        Array.isArray(event.tickets) && event.tickets.some((t: any) => t.status === 'Available');
      if (hasAvailableTicket && !sentReminders.includes('OPEN')) {
        if (!stagesToSend.includes('OPEN')) stagesToSend.push('OPEN');
      }

      if (stagesToSend.length === 0) continue;

      // On envoie le rappel le plus urgent parmi ceux déclenchés pour éviter le double message
      const priorityOrder: ReminderStage[] = ['OPEN', 'H-1', 'J-1', 'J-3', 'NEW_EVENT'];
      const chosenStage = priorityOrder.find((s) => stagesToSend.includes(s))!;
      const cfg = STAGE_CONFIG[chosenStage];

      const fields: { name: string; value: string; inline?: boolean }[] = [
        { name: '🎮 Jeu', value: event.game || 'TCG', inline: true },
        { name: '📅 Date du tournoi', value: event.date || 'À confirmer', inline: true },
        { name: '📍 Lieu', value: event.location || 'Non précisé', inline: true },
      ];

      if (event.registrationOpeningDate) {
        const openUnix = Math.floor(new Date(event.registrationOpeningDate).getTime() / 1000);
        fields.push({
          name: '🎟️ Ouverture des inscriptions (votre heure locale)',
          value: `<t:${openUnix}:F> — **<t:${openUnix}:R>**`,
          inline: false,
        });
      }

      if (event.registrationLink) {
        fields.push({
          name: '🔗 Lien direct d’inscription',
          value: `[Accéder à la billetterie](${event.registrationLink})`,
          inline: false,
        });
      }

      const embed: DiscordEmbed = {
        title: `${cfg.badge}\n${event.name}`,
        description: cfg.headline,
        url: event.registrationLink || siteUrl || undefined,
        color: cfg.color,
        fields,
        footer: { text: 'TCG Tracker • Rappels automatiques Regionals' },
        timestamp: new Date().toISOString(),
      };

      const mention = cfg.urgent && pingRoleId ? `<@&${pingRoleId}>` : undefined;
      await sendDiscordWebhook(webhookUrl, mention, [embed]);

      // Marquer tous les stades déclenchés comme envoyés pour éviter tout doublon
      await updateDoc(doc(db, 'events', eventDoc.id), {
        sentReminders: arrayUnion(...stagesToSend),
      });

      sentLogs.push(`[${chosenStage}] ${event.name}`);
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
