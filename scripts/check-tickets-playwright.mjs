/**
 * Worker Playwright (exécuté par GitHub Actions)
 * Ouvre chaque billetterie dans un vrai navigateur Chromium headless,
 * clique sur les boutons "Get Tickets / Choisir ticket" si nécessaire,
 * extrait les vrais prix et le statut (Available / Sold Out) et renvoie à /api/events/tickets-sync.
 */

import { chromium } from 'playwright';

const SITE_URL = (process.env.SITE_URL || '').replace(/\/$/, '');
const CRON_SECRET = process.env.CRON_SECRET || '';

if (!SITE_URL || !CRON_SECRET) {
  console.error('❌ SITE_URL et CRON_SECRET sont requis.');
  process.exit(1);
}

const PRICE_REGEX = /(?:[$€£]|AUD|USD|EUR|GBP)\s?\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})?\s?(?:€|\$|£|EUR|USD|AUD|GBP)/i;

function extractPrice(text) {
  const m = text.match(PRICE_REGEX);
  return m ? m[0].trim() : 'Tarif officiel';
}

/**
 * Analyse le texte rendu d'une page ou modale de billetterie (après clic JS)
 */
function parseRenderedTickets(url, text) {
  const tickets = [];
  const lower = text.toLowerCase();

  // 1. Humanitix (ex: Melbourne Treasure Cup / Oceania Finals)
  if (url.includes('humanitix.com')) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const hasSoldOut = lower.includes('sold out') || lower.includes('join waitlist') || lower.includes('exhausted');
    const hasAddOrCheckout =
      lower.includes('checkout') ||
      lower.includes('add to order') ||
      lower.includes('order now') ||
      /\b1\b.*select/i.test(lower);

    // Essayer d'extraire les lignes contenant un prix ou "Entry" / "Ticket"
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (PRICE_REGEX.test(line) && !line.toLowerCase().includes('fee')) {
        const windowText = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 4)).join(' ');
        const winLower = windowText.toLowerCase();

        // Chercher un nom de billet pertinent dans les lignes voisines
        const nameCandidate =
          lines
            .slice(Math.max(0, i - 3), Math.min(lines.length, i + 4))
            .find(
              (l) =>
                l.length > 4 &&
                l.length < 80 &&
                !PRICE_REGEX.test(l) &&
                !/^(sold out|join waitlist|select|free|\+.*fee|qty|quantity)$/i.test(l)
            ) || 'Competitor Entry';

        let status = 'Unknown';
        if (winLower.includes('sold out') || winLower.includes('waitlist')) {
          status = 'Sold Out';
        } else if (hasAddOrCheckout || winLower.includes('available') || winLower.includes('remaining')) {
          status = 'Available';
        }

        if (!tickets.some((t) => t.type === nameCandidate && t.price === extractPrice(line))) {
          tickets.push({
            type: nameCandidate,
            price: extractPrice(line),
            status,
          });
        }
      }
    }

    if (tickets.length === 0 && hasSoldOut) {
      tickets.push({
        type: 'Competitor Entry',
        price: extractPrice(text),
        status: 'Sold Out',
      });
    }

    return tickets.slice(0, 6);
  }

  // 2. Weeztix (ex: London Europe Finals / Side Events / Retail)
  if (url.includes('weeztix.com') || url.includes('weeztix.shop')) {
    if (lower.includes('promo code') || lower.includes('voucher') || lower.includes('access code') || lower.includes('code promo')) {
      tickets.push({
        type: 'Invited Players (Code requis)',
        price: extractPrice(text),
        status: lower.includes('sold out') || lower.includes('uitverkocht') ? 'Sold Out' : 'Unknown',
      });
      return tickets;
    }

    if (
      lower.includes("aucun ticket n'est actuellement vendu") ||
      lower.includes('no tickets on sale') ||
      lower.includes('currently no tickets') ||
      lower.includes('geen tickets')
    ) {
      tickets.push({
        type: 'Boutique hors vente / Prochaine vague à venir',
        price: '—',
        status: 'Unknown',
      });
      return tickets;
    }

    if (lower.includes('sold out') || lower.includes('uitverkocht') || lower.includes('complet')) {
      tickets.push({
        type: 'Tournament Ticket',
        price: extractPrice(text),
        status: 'Sold Out',
      });
      return tickets;
    }

    if (PRICE_REGEX.test(text) && (lower.includes('add') || lower.includes('order') || lower.includes('checkout') || lower.includes('buy'))) {
      tickets.push({
        type: 'Tournament Ticket',
        price: extractPrice(text),
        status: 'Available',
      });
      return tickets;
    }
  }

  // 3. Organized Play Events (OPE)
  if (url.includes('organizedplay.events')) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase() === 'ticket' && lines[i + 2]?.toLowerCase() === 'price') {
        const typeName = lines[i + 1];
        const price = lines[i + 3] || 'Tarif officiel';
        const windowStr = lines.slice(i + 4, i + 8).join(' ').toLowerCase();
        const status = windowStr.includes('sold out')
          ? 'Sold Out'
          : windowStr.includes('available') || /\b[1-9]\d*\b/.test(windowStr)
          ? 'Available'
          : 'Unknown';
        if (typeName) tickets.push({ type: typeName, price, status });
      }
    }
    if (tickets.length > 0) return tickets.slice(0, 6);
  }

  // 4. Fallback générique (Weezevent, SangSang, Eventbrite, etc.)
  const isSoldOut =
    lower.includes('sold out') ||
    lower.includes('join waitlist') ||
    lower.includes('waiting list') ||
    lower.includes("liste d'attente") ||
    lower.includes('épuisé') ||
    lower.includes('complet');

  const isAvailable =
    !isSoldOut &&
    PRICE_REGEX.test(text) &&
    (lower.includes('buy ticket') ||
      lower.includes('add to cart') ||
      lower.includes('checkout') ||
      lower.includes('register now') ||
      lower.includes('in stock') ||
      lower.includes('disponible'));

  if (isSoldOut) {
    tickets.push({
      type: 'Inscription Tournoi',
      price: extractPrice(text),
      status: 'Sold Out',
    });
  } else if (isAvailable) {
    tickets.push({
      type: 'Inscription Tournoi',
      price: extractPrice(text),
      status: 'Available',
    });
  }

  return tickets;
}

async function inspectEvent(browser, ev) {
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-US',
  });
  const page = await context.newPage();

  try {
    console.log(`🔎 [${ev.game}] ${ev.name} -> ${ev.registrationLink}`);
    await page.goto(ev.registrationLink, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(2500);

    // Cliquer sur un éventuel bouton "Get tickets / Select tickets / Choisir ticket" pour ouvrir la modale JS
    const ticketBtnSelectors = [
      'button:has-text("Get tickets")',
      'button:has-text("Select tickets")',
      'button:has-text("Buy tickets")',
      'button:has-text("Tickets")',
      'button:has-text("Choisir")',
      'a:has-text("Get tickets")',
      'a:has-text("Select tickets")',
      '[data-testid*="ticket"]',
    ];

    for (const selector of ticketBtnSelectors) {
      const btn = page.locator(selector).first();
      if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
        console.log(`   ↳ Clic sur ${selector}...`);
        await btn.click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(2500);
        break;
      }
    }

    // Extraire tout le texte visible (y compris dans la modale ouverte)
    const bodyText = await page.evaluate(() => document.body.innerText || '');
    const tickets = parseRenderedTickets(ev.registrationLink, bodyText);

    // Vérifier si une date d'ouverture invalide (jour du tournoi ou billetterie déjà ouverte/sold out) doit être nettoyée
    let clearInvalidOpeningDate = false;
    if (ev.registrationOpeningDate) {
      const openMs = new Date(ev.registrationOpeningDate).getTime();
      const isCheckinDay = ev.timestamp && openMs >= ev.timestamp - 24 * 60 * 60 * 1000;
      const alreadyLiveOrSoldOut = tickets.some((t) => t.status === 'Sold Out' || t.status === 'Available');
      if (isCheckinDay || alreadyLiveOrSoldOut) {
        clearInvalidOpeningDate = true;
      }
    }

    console.log(`   ✅ ${tickets.length} ticket(s) détecté(s):`, JSON.stringify(tickets));

    return {
      id: ev.id,
      tickets,
      clearInvalidOpeningDate,
    };
  } catch (err) {
    console.warn(`   ⚠️ Échec sur ${ev.name}: ${err.message}`);
    return null;
  } finally {
    await context.close();
  }
}

async function main() {
  // 1. Récupérer la liste des événements à inspecter depuis l'API Next.js
  const listRes = await fetch(`${SITE_URL}/api/events/tickets-sync`, {
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });

  if (!listRes.ok) {
    throw new Error(`GET /api/events/tickets-sync failed: HTTP ${listRes.status}`);
  }

  const { events } = await listRes.json();
  console.log(`📋 ${events.length} billetterie(s) externe(s) à inspecter avec Playwright.`);

  if (!events || events.length === 0) {
    console.log('Rien à scanner.');
    return;
  }

  const browser = await chromium.launch({ headless: true });
  const updates = [];

  try {
    // Limiter à 20 événements par passage pour rester rapide (~1 à 2 min max)
    for (const ev of events.slice(0, 20)) {
      const result = await inspectEvent(browser, ev);
      if (result && (result.tickets.length > 0 || result.clearInvalidOpeningDate)) {
        updates.push(result);
      }
    }
  } finally {
    await browser.close();
  }

  if (updates.length === 0) {
    console.log('Aucune mise à jour de billets à envoyer.');
    return;
  }

  // 2. Sauvegarder les résultats dans Firestore via l'API Next.js
  const saveRes = await fetch(`${SITE_URL}/api/events/tickets-sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${CRON_SECRET}`,
    },
    body: JSON.stringify({ updates }),
  });

  if (!saveRes.ok) {
    throw new Error(`POST /api/events/tickets-sync failed: HTTP ${saveRes.status}`);
  }

  const saveData = await saveRes.json();
  console.log(`🚀 Synchronisation Playwright terminée : ${saveData.updatedCount} événement(s) mis à jour.`);
}

main().catch((err) => {
  console.error('❌ Erreur fatale Playwright:', err);
  process.exit(1);
});
