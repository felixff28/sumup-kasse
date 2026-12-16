// core.js – gemeinsame Kassenlogik.
// Läuft sowohl im Node-Server (Live-Betrieb) als auch im Browser (Demo-Modus ohne Server).

const uid = (prefix) =>
  `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

export function dayKey(iso, tz = 'Europe/Berlin') {
  // sv-SE liefert YYYY-MM-DD
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: tz });
}

// Pfandarten. vat = Steuersatz bei Rückgabe ohne Bezug zu einem Verkauf.
// Beim Verkauf übernimmt das Pfand den Steuersatz des Getränks (Warenumschließung).
// vat: 0 → Pfand immer ohne USt (z. B. Einwegpfand in Österreich).
export const DEFAULT_DEPOSITS = [{ id: 'pfand', name: 'Pfand', amount: 200, vat: 19 }];
const OLD_DEFAULT_IDS = 'einweg,mw08,mw15,becher';

// Bezeichnung auf dem Bon: „Pfand“ bzw. „Pfand Becher“, „Pfandrückgabe“ bzw. „Pfandrückgabe Becher“
export const depositLabel = (d, ret = false) => {
  const extra = d.name.replace(/^pfand\s*/i, '');
  return (ret ? 'Pfandrückgabe' : 'Pfand') + (extra ? ` ${extra}` : '');
};

// Beispiel-Zutaten für einen Cocktailstand (Gebinde = Flasche/Packung zum Einkaufen)
// [Name, Einheit, Gebindegröße, Gebinde, Kategorie, Gebinde je Karton]
export const SAMPLE_INGREDIENTS = [
  ['Rum weiß', 'cl', 70, 'Flasche', 'Spirituosen', 6], ['Rum braun', 'cl', 70, 'Flasche', 'Spirituosen', 6],
  ['Cachaça', 'cl', 70, 'Flasche', 'Spirituosen', 6], ['Wodka', 'cl', 70, 'Flasche', 'Spirituosen', 6],
  ['Gin', 'cl', 70, 'Flasche', 'Spirituosen', 6], ['Tequila', 'cl', 70, 'Flasche', 'Spirituosen', 6],
  ['Aperol', 'cl', 100, 'Flasche', 'Spirituosen', 6], ['Prosecco', 'cl', 75, 'Flasche', 'Wein & Sekt', 6],
  ['Holunderblütensirup', 'cl', 70, 'Flasche', 'Sirupe', 6], ['Zuckersirup', 'cl', 70, 'Flasche', 'Sirupe', 6],
  ['Kokossirup', 'cl', 70, 'Flasche', 'Sirupe', 6], ['Limettensaft', 'cl', 100, 'Flasche', 'Säfte', 6],
  ['Ananassaft', 'cl', 100, 'Packung', 'Säfte', 12], ['Maracujasaft', 'cl', 100, 'Packung', 'Säfte', 12],
  ['Sodawasser', 'cl', 100, 'Flasche', 'Mixer', 6], ['Tonic Water', 'cl', 100, 'Flasche', 'Mixer', 6],
  ['Limetten', 'Stück', 50, 'Netz', 'Obst & Kräuter', null], ['Minze', 'Zweig', 20, 'Bund', 'Obst & Kräuter', null],
  ['Rohrzucker', 'g', 1000, 'Packung', 'Sonstiges', 10], ['Crushed Ice', 'g', 10000, 'Sack', 'Sonstiges', null],
];
export const LOSS_REASONS = ['Bruch', 'Helfergetränk', 'Verschüttet', 'Abgelaufen', 'Sonstiges'];

export function seedDb() {
  const p = (name, price, category, color, vat) => ({
    id: uid('p'), name, price, category, color, vat, active: true, kitchen: category === 'Speisen',
  });
  return {
    version: 1,
    seq: 0,
    settings: {
      shopName: 'Mein Laden',
      receiptFooter: 'Vielen Dank für Ihren Einkauf!',
      readerId: null,
      currency: 'EUR',
      // 'switch' = Solo Lite über die SumUp-App (Payment Switch), 'cloud' = Solo über Cloud API
      cardMode: 'switch',
      // Ohne Mehrwertsteuer (z. B. Kleinunternehmer § 19 UStG): alle Positionen mit 0 %
      noVat: true,
      vatNote: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
    },
    products: [
      p('Espresso', 220, 'Getränke', '#8a5a3b', 19),
      p('Cappuccino', 340, 'Getränke', '#a8744f', 19),
      p('Latte Macchiato', 380, 'Getränke', '#c49a6c', 19),
      p('Tee', 280, 'Getränke', '#5f8a4e', 19),
      { ...p('Wasser 0,5 l', 250, 'Getränke', '#4f8bb3', 19), depositId: 'pfand' },
      { ...p('Limonade', 350, 'Getränke', '#d9a521', 19), depositId: 'pfand' },
      p('Croissant', 240, 'Speisen', '#d98b3a', 7),
      p('Bagel', 590, 'Speisen', '#b5683c', 7),
      p('Kuchen', 390, 'Speisen', '#c0566b', 7),
      p('Sandwich', 650, 'Speisen', '#7a8f3a', 7),
      p('Kaffeebohnen 250 g', 990, 'Shop', '#4a3a2e', 7),
      p('Becher to go', 100, 'Shop', '#6b6b6b', 19),
    ],
    orders: [],
  };
}

// Happy Hour: Zeitfenster (Ortszeit), auch über Mitternacht (z. B. 23:00–01:00)
const hm = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export function happyHourActive(hh, date = new Date(), tz) {
  if (!hh?.enabled) return false;
  const from = hm(hh.from), to = hm(hh.to);
  if (from == null || to == null || from === to) return false;
  const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', ...(tz ? { timeZone: tz } : {}) }).formatToParts(date);
  const now = Number(parts.find((x) => x.type === 'hour').value) % 24 * 60 + Number(parts.find((x) => x.type === 'minute').value);
  return from < to ? now >= from && now < to : now >= from || now < to;
}
// Aktueller Preis eines Artikels (Happy-Hour-Preis, falls aktiv und gesetzt)
export function priceOf(p, hhActive) {
  return hhActive && Number.isFinite(p.hhPrice) && p.hhPrice >= 0 && p.hhPrice < p.price ? p.hhPrice : p.price;
}
// Wertmarken: 'drink' = 1 Marke = 1 Getränk beliebig, 'value' = fester Betrag je Marke
export const voucherCfg = (s) => ({ mode: ['value', 'off'].includes(s?.voucher?.mode) ? s.voucher.mode : 'drink', value: Math.max(0, Math.round(Number(s?.voucher?.value) || 0)) });

// Payment Switch: öffnet die SumUp-App mit dem Betrag; die App ruft danach returnUrl auf.
// iOS nutzt amount/callbacksuccess/callbackfail, Android total/app-id/callback – wir senden beides.
export function buildSwitchUrl({ affiliateKey, appId }, order, returnUrl, title) {
  const amount = ((order.cardAmount ?? order.total) / 100).toFixed(2);
  const cb = `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}sumup-return=1`;
  const params = {
    amount, total: amount, currency: order.currency || 'EUR',
    'affiliate-key': affiliateKey, 'app-id': appId,
    title, 'foreign-tx-id': order.id, 'skip-screen-success': 'true',
    callbacksuccess: cb, callbackfail: cb, callback: cb,
  };
  const q = Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `sumupmerchant://pay/1.0?${q}`;
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

export function orderTotals(items) {
  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const byVat = {};
  for (const i of items) byVat[i.vat] = (byVat[i.vat] || 0) + i.price * i.qty;
  const vat = Object.entries(byVat)
    .map(([rate, gross]) => {
      const r = Number(rate);
      const net = Math.round(gross / (1 + r / 100));
      return { rate: r, gross, net, tax: gross - net };
    })
    .sort((a, b) => b.rate - a.rate);
  return { total, vat };
}

/**
 * payments-Adapter (Live = SumUp Cloud API, sonst Demo):
 *   info() -> { mode, merchant, webhook, affiliate }
 *   startCheckout({ order, readerId, description }) -> { clientTransactionId, checkoutId }
 *   cancelCheckout({ readerId })
 *   checkStatus(order) -> { status: 'paid'|'failed'|'pending', failureReason?, transactionCode?, transactionId? }
 *   listReaders(), pairReader(code, name), unpairReader(id), readerStatus(id)
 */
export function createCore({ db, save, payments, tz = 'Europe/Berlin', log = console }) {
  const lastCheck = new Map();
  db.settings ||= {};
  db.settings.currency ||= 'EUR';
  db.settings.cardMode ||= 'switch';
  db.cashSessions ||= [];
  db.ingredients ||= [];
  db.inventories ||= [];
  db.purchases ||= [];
  db.losses ||= [];
  db.events ||= [];
  db.cupCounts ||= [];
  db.cupBreaks ||= [];
  db.batches ||= [];
  db.loyaltyCards ||= [];
  db.settings.training ||= { all: false, devices: [] };
  db.settings.loyalty ||= { enabled: false, stamps: 10, categories: null };
  db.invDraft ||= null;
  db.settings.areas ||= ['Lager'];
  // Inventur nur im Lager: unveränderte alte Voreinstellung „Bar, Lager“ einmalig umstellen
  if (!db.settings.areasMigrated) {
    if (JSON.stringify(db.settings.areas) === '["Bar","Lager"]') {
      db.settings.areas = ['Lager'];
      for (const g of db.ingredients || []) if (g.areas) { g.areas = g.areas.filter((x) => x === 'Lager'); if (!g.areas.length) g.areas = null; }
    }
    db.settings.areasMigrated = true;
  }
  db.settings.happyHour ||= { enabled: false, from: '17:00', to: '19:00' };
  db.settings.voucher ||= { mode: 'drink', value: 300 };
  if (db.settings.tipPrompt === undefined) db.settings.tipPrompt = false;
  if (db.settings.ageCheck === undefined) db.settings.ageCheck = true;
  // Bestehende Zutaten: Kategorie/Karton aus der Beispielliste ergänzen
  for (const g of db.ingredients) {
    if (g.category === undefined) {
      const smp = SAMPLE_INGREDIENTS.find((x) => x[0].toLowerCase() === g.name.toLowerCase());
      g.category = smp ? smp[4] : 'Sonstiges';
      if (g.caseSize === undefined) g.caseSize = smp ? smp[5] : null;
    }
  }
  // Bestehende Daten: Artikel der Kategorie „Speisen“ gehen standardmäßig in die Küche
  for (const p of db.products) if (p.kitchen === undefined) p.kitchen = (p.category || '') === 'Speisen';
  db.settings.noVat ??= true;
  db.settings.vatNote ??= 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.';
  db.settings.depositTypes ||= DEFAULT_DEPOSITS.map((d) => ({ ...d }));
  // Umstellung von den alten Standard-Pfandarten auf einheitlich 2 € Pfand
  if (db.settings.depositTypes.map((d) => d.id).join(',') === OLD_DEFAULT_IDS) {
    db.settings.depositTypes = DEFAULT_DEPOSITS.map((d) => ({ ...d }));
    for (const p of db.products) if (p.depositId) p.depositId = 'pfand';
  }
  // Bar- bzw. Kartenanteil einer Bestellung (bei geteilter Zahlung)
  const cashOf = (o) => (o.method === 'cash' ? o.total : o.cashPart || 0);
  const cardOf = (o) => (o.method === 'card' ? o.total - (o.cashPart || 0) : 0);
  const depositType = (id) => db.settings.depositTypes.find((d) => d.id === id) || null;

  // ---------- Kassenstand (Bargeld in der Schublade) ----------
  const openSession = () => db.cashSessions.find((c) => !c.closedAt) || null;
  const cleanAmount = (v, { allowZero = true } = {}) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0) || n > 100_000_000) throw httpError(400, 'Ungültiger Betrag');
    return n;
  };
  function cashSummary(c) {
    const sales = db.orders.filter((o) => o.cashSessionId === c.id && o.status === 'paid' && (o.method === 'cash' || o.cashPart));
    const salesTotal = sales.reduce((s, o) => s + cashOf(o), 0);
    const ins = c.moves.filter((m) => m.type === 'in').reduce((s, m) => s + m.amount, 0);
    const outs = c.moves.filter((m) => m.type === 'out').reduce((s, m) => s + m.amount, 0);
    const expected = c.opening + salesTotal + ins - outs;
    return {
      ...c,
      sales: salesTotal,
      salesCount: sales.length,
      ins,
      outs,
      expected: c.closedAt ? c.expected : expected,
      voided: db.orders.filter((o) => o.cashSessionId === c.id && o.status === 'voided').length,
    };
  }

  const findOrder = (id) => {
    const o = db.orders.find((x) => x.id === id);
    if (!o) throw httpError(404, 'Bestellung nicht gefunden');
    return o;
  };
  const findProduct = (id) => {
    const p = db.products.find((x) => x.id === id);
    if (!p) throw httpError(404, 'Artikel nicht gefunden');
    return p;
  };

  function cleanProduct(input, base = {}) {
    const out = { ...base };
    if (input.name !== undefined) {
      out.name = String(input.name).trim().slice(0, 60);
      if (!out.name) throw httpError(400, 'Name fehlt');
    }
    if (input.price !== undefined) {
      const price = Math.round(Number(input.price));
      if (!Number.isFinite(price) || price < 0 || price > 10_000_000) throw httpError(400, 'Ungültiger Preis');
      out.price = price;
    }
    if (input.vat !== undefined) {
      const vat = Number(input.vat);
      if (![0, 7, 19].includes(vat)) throw httpError(400, 'MwSt-Satz muss 0, 7 oder 19 sein');
      out.vat = vat;
    }
    if (input.category !== undefined) out.category = String(input.category).trim().slice(0, 40) || 'Sonstiges';
    if (input.color !== undefined) out.color = /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : '#6b6b6b';
    if (input.active !== undefined) out.active = Boolean(input.active);
    if (input.kitchen !== undefined) out.kitchen = Boolean(input.kitchen);
    if (input.age !== undefined) out.age = [0, 16, 18].includes(Number(input.age)) && input.age !== null && input.age !== '' ? Number(input.age) : null;
    if (input.hhPrice !== undefined) {
      const n = input.hhPrice === null || input.hhPrice === '' ? null : Math.round(Number(input.hhPrice));
      if (n !== null && (!Number.isFinite(n) || n < 0 || n > 10_000_000)) throw httpError(400, 'Ungültiger Happy-Hour-Preis');
      out.hhPrice = n;
    }
    if (input.recipe !== undefined) {
      if (!Array.isArray(input.recipe)) throw httpError(400, 'Rezept ungültig');
      const seen = new Set();
      out.recipe = input.recipe.slice(0, 30).map((r) => ({ ingredientId: String(r.ingredientId || ''), amount: Number(r.amount) }))
        .filter((r) => r.ingredientId && Number.isFinite(r.amount) && r.amount > 0 && !seen.has(r.ingredientId) && seen.add(r.ingredientId))
        .map((r) => {
          if (!db.ingredients.some((g) => g.id === r.ingredientId)) throw httpError(400, 'Unbekannte Zutat im Rezept');
          return { ingredientId: r.ingredientId, amount: Math.round(r.amount * 100) / 100 };
        });
    }
    if (input.depositId !== undefined) {
      if (input.depositId && !depositType(input.depositId)) throw httpError(400, 'Unbekannte Pfandart');
      out.depositId = input.depositId || null;
    }
    return out;
  }

  function buildItems(items) {
    if (!Array.isArray(items) || !items.length) throw httpError(400, 'Der Bon ist leer');
    const lines = buildLines(items);
    return db.settings.noVat ? lines.map((l) => ({ ...l, vat: 0 })) : lines;
  }
  function buildLines(items) {
    const hh = happyHourActive(db.settings.happyHour, new Date(), tz);
    const lines = items.flatMap((it) => {
      const qty = Math.min(999, Math.max(1, Math.floor(Number(it.qty) || 1)));
      if (it.productId) {
        const p = findProduct(it.productId);
        const price = priceOf(p, hh);
        const line = { productId: p.id, name: p.name, price, vat: p.vat, qty, ...(p.kitchen ? { kitchen: true } : {}), ...(price !== p.price ? { happyHour: true, listPrice: p.price } : {}),
          // Rezept zum Zeitpunkt des Verkaufs merken (spätere Rezeptänderungen verfälschen den Verbrauch nicht)
          ...(p.recipe?.length ? { recipe: p.recipe.map((r) => ({ ...r })) } : {}) };
        const d = p.depositId && depositType(p.depositId);
        if (!d || !d.amount) return [line];
        return [line, { kind: 'deposit', depositId: d.id, productId: p.id, name: depositLabel(d), price: d.amount, vat: d.vat === 0 ? 0 : p.vat, qty }];
      }
      if (it.depositReturn) {
        const d = depositType(it.depositReturn);
        if (!d) throw httpError(400, 'Unbekannte Pfandart');
        return [{ kind: 'depositReturn', depositId: d.id, name: depositLabel(d, true), price: -d.amount, vat: d.vat, qty }];
      }
      // Pfandspende: Becher kommt zurück, der Gast verzichtet auf das Geld – es bleibt als Spende in der Kasse
      if (it.depositDonate) {
        const d = depositType(it.depositDonate);
        if (!d) throw httpError(400, 'Unbekannte Pfandart');
        return [{ kind: 'depositDonate', depositId: d.id, name: 'Pfandspende', price: 0, vat: 0, qty, donation: d.amount }];
      }
      // Stempelkarte voll: ein berechtigtes Getränk gratis (Papierkarte oder digitale Karte)
      if (it.loyaltyFor) {
        const p = findProduct(it.loyaltyFor);
        if (!loyaltyOk(p)) throw httpError(400, `„${p.name}“ gibt es nicht auf Stempelkarte`);
        return [{ kind: 'loyalty', productId: p.id, name: `Stempelkarte (${p.name})`, price: -priceOf(p, hh), vat: p.vat, qty, ...(it.digital ? { digital: true } : {}) }];
      }
      // Helfergetränk bzw. Wertmarke für ein bestimmtes Getränk: Getränk wird gratis (Verbrauch zählt trotzdem)
      if ((it.voucherFor || it.voucher) && voucherCfg(db.settings).mode === 'off') throw httpError(400, 'Wertmarken sind in den Einstellungen deaktiviert');
      if (it.helper || it.voucherFor) {
        const p = findProduct(it.helper || it.voucherFor);
        const kind = it.helper ? 'helper' : 'voucher';
        return [{ kind, productId: p.id, name: kind === 'helper' ? `Helfergetränk (${p.name})` : `Wertmarke (${p.name})`, price: -priceOf(p, hh), vat: p.vat, qty }];
      }
      if (it.voucher) {
        const v = voucherCfg(db.settings);
        if (v.mode !== 'value' || !v.value) throw httpError(400, 'Wertmarken mit festem Betrag sind nicht eingerichtet');
        return [{ kind: 'voucher', name: `Wertmarke à ${(v.value / 100).toFixed(2).replace('.', ',')} €`, price: -v.value, vat: 0, qty, markValue: v.value }];
      }
      if (it.tip !== undefined) {
        const tip = Math.round(Number(it.tip));
        if (!Number.isFinite(tip) || tip <= 0 || tip > 100_000) throw httpError(400, 'Ungültiges Trinkgeld');
        return [{ kind: 'tip', name: 'Trinkgeld', price: tip, vat: 0, qty: 1 }];
      }
      const price = Math.round(Number(it.price));
      if (!Number.isFinite(price) || price <= 0) throw httpError(400, 'Ungültiger Betrag');
      const vat = [0, 7, 19].includes(Number(it.vat)) ? Number(it.vat) : 19;
      return { productId: null, name: String(it.name || 'Freier Betrag').slice(0, 80), price, vat, qty };
    });
    // Gratis-Getränke nur für Getränke, die auch auf dem Bon stehen
    const sold = {};
    for (const l of lines) if (l.productId && !l.kind) sold[l.productId] = (sold[l.productId] || 0) + l.qty;
    for (const l of lines) if ((l.kind === 'helper' || l.kind === 'voucher' || l.kind === 'loyalty') && l.productId) {
      sold[l.productId] = (sold[l.productId] || 0) - l.qty;
      if (sold[l.productId] < 0) throw httpError(400, `Mehr Gratis-Getränke als „${l.name.replace(/^.*\(|\)$/g, '')}“ auf dem Bon`);
    }
    // Helfergetränke ohne Pfand: Pfand-Zeile des Getränks entsprechend kürzen (Becher zählt nicht als „im Umlauf“)
    for (const h of lines) {
      if (h.kind !== 'helper' || !h.productId) continue;
      let left = h.qty;
      for (const d of lines) {
        if (!left || d.kind !== 'deposit' || d.productId !== h.productId || d.qty <= 0) continue;
        const n = Math.min(left, d.qty);
        d.qty -= n; left -= n;
        h.depositWaived = (h.depositWaived || 0) + n * d.price;
      }
    }
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i].kind === 'deposit' && lines[i].qty <= 0) lines.splice(i, 1);
    const goods = lines.filter((l) => !l.kind || l.kind === 'helper' || l.kind === 'voucher' || l.kind === 'loyalty').reduce((s, l) => s + l.price * l.qty, 0);
    if (goods < 0) throw httpError(400, 'Wertmarken sind mehr wert als die Getränke');
    return lines;
  }

  function applyResult(order, r) {
    if (!r || r.status === 'pending') return false;
    // Abgebrochene Bestellungen dürfen noch auf "bezahlt" springen, falls die Karte doch belastet wurde.
    const canUpdate = order.status === 'pending' || (order.status === 'cancelled' && r.status === 'paid');
    if (!canUpdate) return false;
    order.status = r.status === 'paid' ? 'paid' : 'failed';
    if (order.status === 'paid') { order.paidAt = new Date().toISOString(); applyLoyalty(order); }
    order.sumup = {
      ...order.sumup,
      failureReason: r.failureReason || null,
      transactionCode: r.transactionCode || order.sumup?.transactionCode || null,
      transactionId: r.transactionId || order.sumup?.transactionId || null,
    };
    return true;
  }

  async function refresh(order, force = false) {
    if (order.method !== 'card') return order;
    if (!['pending', 'cancelled'].includes(order.status)) return order;
    if (order.status === 'cancelled' && !force) return order;
    const now = Date.now();
    if (!force && now - (lastCheck.get(order.id) || 0) < 2000) return order;
    lastCheck.set(order.id, now);
    try {
      const r = await payments.checkStatus(order);
      if (applyResult(order, r)) await save();
    } catch (e) {
      log.warn?.(`Statusabfrage für ${order.id} fehlgeschlagen: ${e.message}`);
    }
    return order;
  }

  async function refreshByClientTransactionId(ctid) {
    const order = db.orders.find((o) => o.sumup?.clientTransactionId === ctid);
    if (!order) return null;
    return refresh(order, true);
  }

  // ---------- Zutatenverbrauch ----------
  const ingById = (id) => db.ingredients.find((g) => g.id === id);
  // Verbrauch je Zutat aus bezahlten Verkäufen; filter(at) entscheidet, welche Verkäufe zählen
  function consumption(filter) {
    const used = {};
    for (const o of db.orders) {
      if (o.status !== 'paid') continue;
      const at = o.paidAt || o.createdAt;
      if (!filter(at)) continue;
      for (const i of o.items) {
        if (i.kind || !i.productId) continue;
        const recipe = i.recipe || db.products.find((p) => p.id === i.productId)?.recipe || [];
        for (const r of recipe) used[r.ingredientId] = (used[r.ingredientId] || 0) + r.amount * i.qty;
      }
    }
    return used;
  }
  const round2 = (n) => Math.round(n * 100) / 100;
  function ingredientView(g) {
    const sinceStock = g.stockAt ? consumption((at) => at >= g.stockAt)[g.id] || 0 : 0;
    const remaining = g.stock == null ? null : round2(g.stock - sinceStock);
    return { ...g, usedSinceStock: round2(sinceStock), remaining,
      remainingPacks: remaining != null && g.packSize ? round2(remaining / g.packSize) : null,
      low: remaining != null && g.stock > 0 && remaining <= g.stock * 0.2 };
  }
  function usageReport(from, to) {
    const days = new Set();
    for (const o of db.orders) {
      if (o.status !== 'paid') continue;
      const k = dayKey(o.paidAt || o.createdAt, tz);
      if (k >= from && k <= to) days.add(k);
    }
    const used = consumption((at) => { const k = dayKey(at, tz); return k >= from && k <= to; });
    // Mix-Verbrauch auf die Zutaten umrechnen (für Einkaufsliste); der Mix selbst wird nicht eingekauft
    for (const g of db.ingredients) {
      if (!g.batch || !used[g.id]) continue;
      for (const it of g.batch.items) used[it.ingredientId] = (used[it.ingredientId] || 0) + (used[g.id] / g.batch.yield) * it.amount;
    }
    const salesDays = Math.max(1, days.size);
    const rows = db.ingredients.map((g) => {
      const amount = round2(used[g.id] || 0);
      const v = ingredientView(g);
      return {
        id: g.id, name: g.name, unit: g.unit, packSize: g.packSize || null, packLabel: g.packLabel || '', mix: Boolean(g.batch),
        amount, packs: g.packSize ? round2(amount / g.packSize) : null,
        perDay: round2(amount / salesDays), remaining: v.remaining, low: v.low,
      };
    }).filter((r) => r.amount > 0 || r.remaining != null).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
    const noRecipe = {};
    for (const o of db.orders) {
      if (o.status !== 'paid') continue;
      const k = dayKey(o.paidAt || o.createdAt, tz);
      if (k < from || k > to) continue;
      for (const i of o.items) {
        if (i.kind || !i.productId) continue;
        const recipe = i.recipe || db.products.find((p) => p.id === i.productId)?.recipe;
        if (!recipe?.length) noRecipe[i.name] = (noRecipe[i.name] || 0) + i.qty;
      }
    }
    return { from, to, salesDays: days.size, rows, withoutRecipe: Object.entries(noRecipe).map(([name, qty]) => ({ name, qty })) };
  }

  // Becher (Pfandartikel) im Umlauf: ausgegeben minus zurückgenommen, seit dem letzten Neustart der Zählung
  function cupStats(date) {
    const since = db.settings.cupsSince || null;
    const byType = {};
    const day = { issued: 0, returned: 0, donated: 0 };
    for (const o of db.orders) {
      if (o.status !== 'paid') continue;
      const at = o.paidAt || o.createdAt;
      const counted = !since || at >= since;
      const isDay = date && dayKey(at, tz) === date;
      for (const i of o.items) {
        if (!['deposit', 'depositReturn', 'depositDonate'].includes(i.kind)) continue;
        if (isDay) {
          day[i.kind === 'deposit' ? 'issued' : 'returned'] += i.qty;
          if (i.kind === 'depositDonate') day.donated += i.qty;
        }
        if (!counted) continue;
        const d = depositType(i.depositId);
        const t = (byType[i.depositId] ||= { id: i.depositId, name: d?.name || 'Pfand', issued: 0, returned: 0, donated: 0, donatedValue: 0, value: 0 });
        if (i.kind === 'deposit') { t.issued += i.qty; t.value += i.price * i.qty; }
        else if (i.kind === 'depositReturn') { t.returned += i.qty; t.value += i.price * i.qty; }
        else { t.returned += i.qty; t.donated += i.qty; t.donatedValue += (i.donation || 0) * i.qty; t.value -= (i.donation || 0) * i.qty; }
      }
    }
    // Glasbruch: bei Gästen zerbrochen → kommt nicht zurück, Pfand bleibt beim Verein; am Stand → nur Bestand
    const broken = { guest: 0, stand: 0, kept: 0, dayGuest: 0, dayStand: 0 };
    for (const b of db.cupBreaks) {
      if (date && dayKey(b.at, tz) === date) broken[b.where === 'guest' ? 'dayGuest' : 'dayStand'] += b.qty;
      if (since && b.at < since) continue;
      if (b.where === 'stand') { broken.stand += b.qty; continue; }
      broken.guest += b.qty;
      const d = depositType(b.depositId);
      const t = (byType[b.depositId] ||= { id: b.depositId, name: d?.name || 'Pfand', issued: 0, returned: 0, donated: 0, donatedValue: 0, value: 0 });
      t.broken = (t.broken || 0) + b.qty;
      t.value -= (b.amount || 0) * b.qty;
      broken.kept += (b.amount || 0) * b.qty;
    }
    day.brokenGuest = broken.dayGuest; day.brokenStand = broken.dayStand;
    const types = Object.values(byType).map((t) => ({ ...t, broken: t.broken || 0, inCirculation: t.issued - t.returned - (t.broken || 0) }));
    const sumOf = (k) => types.reduce((s, t) => s + t[k], 0);
    // Becher-Bestand: Becher im Besitz − Becher bei Gästen = Becher am Stand
    const cs = db.settings.cupStock;
    const stock = cs?.owned != null ? {
      owned: cs.owned, warnAt: cs.warnAt ?? 30,
      atStand: cs.owned - sumOf('inCirculation'),
      low: cs.owned - sumOf('inCirculation') <= (cs.warnAt ?? 30),
      lost: db.cupCounts.reduce((t, c) => t + Math.max(0, c.lost), 0),
      counts: db.cupCounts.slice(-10).reverse(),
    } : null;
    return {
      stock,
      broken: { guest: broken.guest, stand: broken.stand, keptValue: broken.kept, list: db.cupBreaks.slice(-8).reverse() },
      since,
      issued: sumOf('issued'),
      returned: sumOf('returned'),
      donated: sumOf('donated'),
      donatedValue: sumOf('donatedValue'),
      inCirculation: sumOf('inCirculation'),
      value: sumOf('value'),
      types,
      day,
    };
  }

  // ---------- Stempelkarte ----------
  const loyaltyOk = (p) => { const l = db.settings.loyalty; return Boolean(l?.enabled) && p && (!l.categories || l.categories.includes(p.category || 'Sonstiges')); };
  // Code aus Eingabe/QR („KASSE-STEMPEL:K7F3QX“ oder „k7f3qx“) holen
  const normCode = (c) => { const t = String(c || '').toUpperCase().split(':').pop().replace(/[^0-9A-Z]/g, ''); return /^K[0-9A-Z]{5}$/.test(t) ? t : null; };
  const findCard = (c) => { const code = normCode(c); return code ? db.loyaltyCards.find((x) => x.code === code) : null; };
  // Stempel einer bezahlten Bestellung: bezahlte, berechtigte Getränke (Gratis-Getränke zählen nicht)
  function loyaltyEarned(order) {
    let n = 0;
    for (const i of order.items) {
      const p = i.productId && db.products.find((x) => x.id === i.productId);
      if (!p || !loyaltyOk(p)) continue;
      if (!i.kind) n += i.qty;
      else if (['helper', 'voucher', 'loyalty'].includes(i.kind)) n -= i.qty;
    }
    return Math.max(0, n);
  }
  function applyLoyalty(order) {
    if (order.status !== 'paid' || order.loyaltyApplied) return;
    const earned = loyaltyEarned(order);
    const card = order.loyaltyCode && db.loyaltyCards.find((x) => x.code === order.loyaltyCode);
    if (!card) { if (earned) order.loyaltyHint = earned; return; }
    const redeemed = order.items.filter((i) => i.kind === 'loyalty' && i.digital).reduce((t, i) => t + i.qty, 0);
    card.stamps = Math.max(0, card.stamps - redeemed * (db.settings.loyalty?.stamps || 10)) + earned;
    card.total = (card.total || 0) + earned;
    card.redeemed = (card.redeemed || 0) + redeemed;
    card.lastAt = new Date().toISOString();
    order.loyaltyApplied = { earned, redeemed, after: card.stamps };
  }

  // ---------- Wareneinsatz & Gewinn ----------
  const unitCost = (g) => {
    if (g?.batch) { // Mix: Kosten der Zutaten je Ansatz / Menge je Ansatz
      let c = 0;
      for (const it of g.batch.items) { const u = unitCost(db.ingredients.find((x) => x.id === it.ingredientId && !x.batch)); if (u == null) return null; c += u * it.amount; }
      return c / g.batch.yield;
    }
    return g && g.packPrice && g.packSize ? g.packPrice / g.packSize : null;
  };
  function recipeCost(recipe) {
    if (!recipe?.length) return { cost: null, missing: true };
    let c = 0, missing = false;
    for (const r of recipe) {
      const u = unitCost(db.ingredients.find((g) => g.id === r.ingredientId));
      if (u == null) { missing = true; continue; }
      c += u * r.amount;
    }
    return { cost: Math.round(c), missing };
  }
  function profitOf(paid) {
    const per = {};
    let otherDiscount = 0;
    for (const o of paid) for (const i of o.items) {
      if (i.kind || !i.productId) continue;
      const p = (per[i.productId] ||= { productId: i.productId, name: i.name, qty: 0, free: 0, revenue: 0, cost: 0, incomplete: false });
      p.qty += i.qty; p.revenue += i.price * i.qty;
      const rc = recipeCost(i.recipe || db.products.find((x) => x.id === i.productId)?.recipe);
      p.cost += (rc.cost || 0) * i.qty;
      if (rc.missing) p.incomplete = true;
    }
    for (const o of paid) for (const i of o.items) {
      if (i.kind !== 'helper' && i.kind !== 'voucher' && i.kind !== 'loyalty') continue;
      if (i.productId && per[i.productId]) { per[i.productId].revenue += i.price * i.qty; per[i.productId].free += i.qty; }
      else otherDiscount += -i.price * i.qty;
    }
    const items = Object.values(per).map((p) => ({ ...p, profit: p.revenue - p.cost, margin: p.revenue > 0 ? Math.round(((p.revenue - p.cost) / p.revenue) * 100) : null }))
      .sort((a, b) => b.profit - a.profit);
    const revenue = items.reduce((t, p) => t + p.revenue, 0) - otherDiscount;
    const cost = items.reduce((t, p) => t + p.cost, 0);
    return { items, revenue, cost, profit: revenue - cost, margin: revenue > 0 ? Math.round(((revenue - cost) / revenue) * 100) : null,
      incomplete: items.filter((p) => p.incomplete).map((p) => p.name) };
  }
  function report(date, { allTop = false } = {}) {
    const orders = db.orders.filter((o) => dayKey(o.createdAt, tz) === date);
    const paid = orders.filter((o) => o.status === 'paid');
    const sum = (arr) => arr.reduce((s, o) => s + o.total, 0);
    const cash = paid.filter((o) => o.method === 'cash');
    const card = paid.filter((o) => o.method === 'card');
    let loyaltyQty = 0, loyaltyValue = 0;
    let helperQty = 0, helperValue = 0, voucherQty = 0, voucherValue = 0, tips = 0, tipsCash = 0, tipsCard = 0, happyQty = 0, happyDiscount = 0, split = 0;
    const { vat } = orderTotals(paid.flatMap((o) => o.items));
    const top = {};
    let depositIn = 0, depositOut = 0, depositDonated = 0, donatedCups = 0;
    for (const o of paid) { if (o.cashPart) split++; for (const i of o.items) {
      if (i.kind === 'helper') { helperQty += i.qty; helperValue += -i.price * i.qty; continue; }
      if (i.kind === 'loyalty') { loyaltyQty += i.qty; loyaltyValue += -i.price * i.qty; continue; }
      if (i.kind === 'voucher') { voucherQty += i.qty; voucherValue += -i.price * i.qty; continue; }
      if (i.kind === 'tip') { tips += i.price; if (o.method === 'cash') tipsCash += i.price; else tipsCard += i.price; continue; }
      if (i.happyHour) { happyQty += i.qty; happyDiscount += (i.listPrice - i.price) * i.qty; }
      if (i.kind === 'deposit') { depositIn += i.price * i.qty; continue; }
      if (i.kind === 'depositReturn') { depositOut += -i.price * i.qty; continue; }
      if (i.kind === 'depositDonate') { depositDonated += (i.donation || 0) * i.qty; donatedCups += i.qty; continue; }
      top[i.name] ||= { name: i.name, qty: 0, gross: 0 };
      top[i.name].qty += i.qty;
      top[i.name].gross += i.qty * i.price;
    } }
    // Umsatz je Stunde (Ortszeit), lückenlos von der ersten bis zur letzten Stunde mit Verkäufen
    const hourFmt = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tz });
    const hourOf = (iso) => Number(hourFmt.formatToParts(new Date(iso)).find((x) => x.type === 'hour').value) % 24;
    const byHour = {};
    for (const o of paid) {
      const h = hourOf(o.paidAt || o.createdAt);
      const b = (byHour[h] ||= { hour: h, total: 0, count: 0, cash: 0, card: 0 });
      b.total += o.total;
      b.count += 1;
      b.cash += cashOf(o);
      b.card += cardOf(o);
    }
    const hs = Object.keys(byHour).map(Number);
    const hours = [];
    if (hs.length) for (let h = Math.min(...hs); h <= Math.max(...hs); h++) hours.push(byHour[h] || { hour: h, total: 0, count: 0, cash: 0, card: 0 });

    return {
      date,
      hours,
      count: paid.length,
      total: sum(paid),
      cash: paid.reduce((s, o) => s + cashOf(o), 0),
      card: paid.reduce((s, o) => s + cardOf(o), 0),
      helperQty, helperValue, voucherQty, voucherValue, loyaltyQty, loyaltyValue, tips, tipsCash, tipsCard, happyQty, happyDiscount, split,
      cashCount: cash.length,
      cardCount: card.length,
      average: paid.length ? Math.round(sum(paid) / paid.length) : 0,
      voided: orders.filter((o) => o.status === 'voided').length,
      failed: orders.filter((o) => ['failed', 'cancelled'].includes(o.status)).length,
      vat,
      depositIn,
      depositOut,
      depositDonated,
      donatedCups,
      cups: cupStats(date),
      usage: usageReport(date, date),
      top: Object.values(top).sort((a, b) => b.gross - a.gross).slice(0, allTop ? 500 : 10),
      profit: profitOf(paid),
    };
  }

  // Event-Bericht: mehrere Tage zusammengefasst (z. B. alle Tage des Stadtfests)
  function eventReport(from, to) {
    const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    if (!valid(from) || !valid(to)) throw httpError(400, 'Zeitraum ungültig');
    if (from > to) [from, to] = [to, from];
    const days = [];
    for (let d = new Date(from + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      days.push(d.toISOString().slice(0, 10));
      if (days.length > 62) throw httpError(400, 'Zeitraum höchstens 62 Tage');
    }
    const reps = days.map((d) => report(d, { allTop: true }));
    const sum = (k) => reps.reduce((s, r) => s + r[k], 0);
    const top = {};
    for (const r of reps) for (const t of r.top) {
      top[t.name] ||= { name: t.name, qty: 0, gross: 0 };
      top[t.name].qty += t.qty;
      top[t.name].gross += t.gross;
    }
    const vat = {};
    for (const r of reps) for (const v of r.vat) {
      vat[v.rate] ||= { rate: v.rate, gross: 0, net: 0, tax: 0 };
      vat[v.rate].gross += v.gross; vat[v.rate].net += v.net; vat[v.rate].tax += v.tax;
    }
    const inRange = (iso) => { const k = iso && dayKey(iso, tz); return k && k >= from && k <= to; };
    const closings = db.cashSessions.filter((c) => c.closedAt && inRange(c.closedAt)).map((c) => ({
      number: c.number, openedAt: c.openedAt, closedAt: c.closedAt, cashier: c.cashier || null,
      expected: c.expected, counted: c.counted, difference: c.difference,
    }));
    const count = sum('count');
    const total = sum('total');
    const cupsIssued = reps.reduce((s, r) => s + r.cups.day.issued, 0);
    const cupsReturned = reps.reduce((s, r) => s + r.cups.day.returned, 0);
    return {
      from, to,
      days: reps.map((r) => ({
        date: r.date, total: r.total, count: r.count, cash: r.cash, card: r.card,
        cupsIssued: r.cups.day.issued, cupsReturned: r.cups.day.returned, donated: r.depositDonated,
        peak: r.hours.length ? r.hours.reduce((a, b) => (b.total > a.total ? b : a)) : null,
      })),
      total, count, cash: sum('cash'), card: sum('card'),
      average: count ? Math.round(total / count) : 0,
      depositIn: sum('depositIn'), depositOut: sum('depositOut'),
      depositDonated: sum('depositDonated'), donatedCups: sum('donatedCups'),
      helperQty: sum('helperQty'), helperValue: sum('helperValue'), loyaltyQty: sum('loyaltyQty'), loyaltyValue: sum('loyaltyValue'), voucherQty: sum('voucherQty'), voucherValue: sum('voucherValue'),
      tips: sum('tips'), tipsCash: sum('tipsCash'), tipsCard: sum('tipsCard'), happyQty: sum('happyQty'), happyDiscount: sum('happyDiscount'), split: sum('split'),
      cupsIssued, cupsReturned, cupsOpen: cupsIssued - cupsReturned,
      voided: sum('voided'), failed: sum('failed'),
      vat: Object.values(vat).sort((a, b) => b.rate - a.rate),
      top: Object.values(top).sort((a, b) => b.gross - a.gross),
      closings,
      closingsDifference: closings.reduce((s, c) => s + (c.difference || 0), 0),
      usage: usageReport(from, to),
      profit: profitOf(db.orders.filter((o) => o.status === 'paid' && inRange(o.createdAt))),
      hours: Object.values(reps.flatMap((r) => r.hours).reduce((m, h) => {
        const b = (m[h.hour] ||= { hour: h.hour, total: 0, count: 0, days: 0 });
        b.total += h.total; b.count += h.count; if (h.count) b.days++;
        return m;
      }, {})).sort((a, b) => ((a.hour + 18) % 24) - ((b.hour + 18) % 24)),
      salesDays: reps.filter((r) => r.count > 0).length,
      purchasesTotal: db.purchases.filter((x) => !x.undoneAt && inRange(x.at)).reduce((t, x) => t + (x.total || 0), 0),
      purchasesMissing: db.purchases.filter((x) => !x.undoneAt && inRange(x.at) && x.total == null).length,
      lossesValue: db.losses.filter((x) => inRange(x.at)).reduce((t, x) => t + (x.value || 0), 0),
      cupsBrokenGuest: db.cupBreaks.filter((x) => x.where === 'guest' && inRange(x.at)).reduce((t, x) => t + x.qty, 0),
      cupsBrokenStand: db.cupBreaks.filter((x) => x.where === 'stand' && inRange(x.at)).reduce((t, x) => t + x.qty, 0),
      depositKept: db.cupBreaks.filter((x) => x.where === 'guest' && inRange(x.at)).reduce((t, x) => t + (x.amount || 0) * x.qty, 0),
    };
  }

  function health() {
    const info = payments.info();
    return {
      ok: true,
      ...info,
      cardMode: db.settings.cardMode,
      currency: db.settings.currency,
      shopName: db.settings.shopName,
      readerId: db.settings.readerId,
      readerName: db.settings.readerName || null,
    };
  }

  let display = { status: 'idle', at: 0, lines: [], total: 0 };
  const seen = {}; // wann haben Bar-Display und Preistafel zuletzt nachgefragt (für den Generalprobe-Check)
  const devices = {}; // Akku-Wächter: Geräte melden sich regelmäßig (nur im Speicher)
  async function handle(method, path, body = {}, query = {}) {
    const seg = path.replace(/^\/?api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const [res, id, action] = seg;
    body ||= {};

    if (res === 'health' && method === 'GET') return health();
    if (res === 'kitchen' && method === 'GET') seen.bar = Date.now();
    if (res === 'display' && method === 'GET') seen.board = Date.now();
    if (res === 'presence' && method === 'GET') return { ...seen, now: Date.now() };
    if (res === 'devices') {
      const now = Date.now();
      for (const [k, d] of Object.entries(devices)) if (now - d.at > 6 * 3600_000) delete devices[k];
      if (method === 'POST' && id === 'ping') {
        const did = String(body.id || '').slice(0, 40);
        if (!/^[\w-]{6,40}$/.test(did)) throw httpError(400, 'Geräte-ID fehlt');
        const bat = body.battery == null || body.battery === '' ? null : Math.max(0, Math.min(100, Math.round(Number(body.battery))));
        const tr = db.settings.training || { all: false, devices: [] };
        devices[did] = { id: did, name: String(body.name || '').trim().slice(0, 40), role: ['kasse', 'bar', 'tafel', 'chef', 'live'].includes(body.role) ? body.role : 'kasse',
          battery: Number.isFinite(bat) ? bat : null, charging: body.charging == null ? null : Boolean(body.charging), at: now };
        return { ok: true, training: devices[did].role === 'kasse' && (tr.all || tr.devices.includes(did)) };
      }
      // Übungsmodus für eine Kasse (id) oder alle Kassen (id = 'all') ein-/ausschalten
      if (method === 'POST' && id && action === 'training') {
        const tr = (db.settings.training ||= { all: false, devices: [] });
        const on = Boolean(body.on);
        if (id === 'all') { tr.all = on; if (!on) tr.devices = []; }
        else if (/^[\w-]{6,40}$/.test(id)) tr.devices = on ? [...new Set([...tr.devices, id])] : tr.devices.filter((x) => x !== id);
        await save();
        return tr;
      }
      if (method === 'GET' && !id) {
        const tr = db.settings.training || { all: false, devices: [] };
        return Object.values(devices).map((d) => ({ ...d, ago: Math.round((now - d.at) / 1000), online: now - d.at < 3 * 60_000,
          training: d.role === 'kasse' && (tr.all || tr.devices.includes(d.id)),
          low: d.battery != null && !d.charging && d.battery <= 20 })).sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
      }
    }

    // Kundenmonitor: aktueller Bon der Kasse für die Preistafel (nur im Speicher)
    if (res === 'display') {
      if (method === 'GET') return display;
      if (method === 'PUT') {
        const n = (v) => { const x = Math.round(Number(v)); return Number.isFinite(x) && Math.abs(x) <= 10_000_000 ? x : 0; };
        const status = ['idle', 'cart', 'pay', 'done'].includes(body.status) ? body.status : 'idle';
        display = {
          status, at: Date.now(),
          lines: (Array.isArray(body.lines) ? body.lines : []).slice(0, 60).map((l) => ({
            name: String(l.name || '').slice(0, 60), sub: String(l.sub || '').slice(0, 60), qty: Math.max(0, Math.min(999, n(l.qty))), amount: n(l.amount) })),
          total: n(body.total), given: body.given == null ? null : n(body.given), change: body.change == null ? null : n(body.change),
          method: body.method === 'card' ? 'card' : body.method === 'cash' ? 'cash' : null,
          number: body.number == null ? null : n(body.number), pickup: Boolean(body.pickup),
        };
        return display;
      }
    }

    // ---------- Einstellungen ----------
    if (res === 'settings') {
      if (method === 'GET') return db.settings;
      if (method === 'PUT') {
        if (body.shopName !== undefined) db.settings.shopName = String(body.shopName).slice(0, 60);
        if (body.receiptFooter !== undefined) db.settings.receiptFooter = String(body.receiptFooter).slice(0, 300);
        if (['switch', 'cloud'].includes(body.cardMode)) db.settings.cardMode = body.cardMode;
        if (body.noVat !== undefined) db.settings.noVat = Boolean(body.noVat);
        if (Array.isArray(body.areas)) {
          const a = [...new Set(body.areas.map((x) => String(x).trim().slice(0, 30)).filter(Boolean))].slice(0, 12);
          if (!a.length) throw httpError(400, 'Mindestens ein Bereich nötig');
          db.settings.areas = a;
          for (const g of db.ingredients) if (g.areas) { g.areas = g.areas.filter((x) => a.includes(x)); if (!g.areas.length) g.areas = null; }
        }
        if (body.happyHour) {
          const t = (v, d) => (/^([01]?\d|2[0-3]):[0-5]\d$/.test(v || '') ? v.padStart(5, '0') : d);
          const cur = db.settings.happyHour;
          db.settings.happyHour = { enabled: body.happyHour.enabled !== undefined ? Boolean(body.happyHour.enabled) : cur.enabled,
            from: t(body.happyHour.from, cur.from), to: t(body.happyHour.to, cur.to) };
        }
        if (body.voucher) {
          const v = Math.round(Number(body.voucher.value));
          db.settings.voucher = { mode: ['value', 'off'].includes(body.voucher.mode) ? body.voucher.mode : 'drink',
            value: Number.isFinite(v) && v > 0 && v <= 100_000 ? v : db.settings.voucher.value };
        }
        if (body.tipPrompt !== undefined) db.settings.tipPrompt = Boolean(body.tipPrompt);
        if (body.ageCheck !== undefined) db.settings.ageCheck = Boolean(body.ageCheck);
        if (body.helpContact !== undefined) db.settings.helpContact = String(body.helpContact || '').trim().slice(0, 120);
        if (body.loyalty) {
          const cur = db.settings.loyalty, b = body.loyalty;
          const n = Math.round(Number(b.stamps));
          db.settings.loyalty = {
            enabled: b.enabled !== undefined ? Boolean(b.enabled) : cur.enabled,
            stamps: Number.isFinite(n) && n >= 2 && n <= 50 ? n : cur.stamps,
            categories: b.categories === undefined ? cur.categories : Array.isArray(b.categories) && b.categories.length ? b.categories.map((x) => String(x).slice(0, 40)).slice(0, 30) : null,
          };
        }
        if (body.board) {
          const b = body.board, txt = (v, n) => String(v ?? '').trim().slice(0, n);
          const ids = new Set(db.products.map((p) => p.id));
          const desc = {};
          for (const [k, v] of Object.entries(b.desc || {})) if (ids.has(k) && txt(v, 80)) desc[k] = txt(v, 80);
          db.settings.board = {
            title: txt(b.title, 60), subtitle: txt(b.subtitle, 120), footer: txt(b.footer, 200),
            items: Array.isArray(b.items) ? [...new Set(b.items.filter((x) => ids.has(x)))] : null,
            desc,
          };
        }
        if (body.vatNote !== undefined) db.settings.vatNote = String(body.vatNote).slice(0, 200);
        if (Array.isArray(body.depositTypes)) {
          const list = body.depositTypes.slice(0, 30).map((d) => {
            const name = String(d.name || '').trim().slice(0, 40);
            const amount = Math.round(Number(d.amount));
            const vat = Number(d.vat);
            if (!name || !Number.isFinite(amount) || amount <= 0 || amount > 100_000) throw httpError(400, 'Pfandart ungültig: Name und Betrag > 0 nötig');
            if (![0, 7, 19].includes(vat)) throw httpError(400, 'Pfand-MwSt muss 0, 7 oder 19 sein');
            return { id: /^[a-z0-9_-]{1,40}$/i.test(d.id || '') ? d.id : uid('dep'), name, amount, vat };
          });
          db.settings.depositTypes = list;
          for (const p of db.products) if (p.depositId && !list.some((d) => d.id === p.depositId)) p.depositId = null;
        }
        await save();
        return db.settings;
      }
    }

    // ---------- Artikel ----------
    if (res === 'products') {
      if (method === 'GET' && !id) return db.products;
      if (method === 'POST' && !id) {
        const p = cleanProduct(
          { category: 'Sonstiges', color: '#6b6b6b', vat: 19, active: true, ...body },
          { id: uid('p') },
        );
        if (!p.name || p.price === undefined) throw httpError(400, 'Name und Preis sind Pflicht');
        db.products.push(p);
        await save();
        return p;
      }
      if (method === 'PUT' && id) {
        const p = findProduct(id);
        Object.assign(p, cleanProduct(body, p));
        await save();
        return p;
      }
      if (method === 'DELETE' && id) {
        findProduct(id);
        db.products = db.products.filter((x) => x.id !== id);
        await save();
        return { ok: true };
      }
    }

    // ---------- Bestellungen ----------
    if (res === 'orders') {
      if (method === 'GET' && !id) {
        const date = query.date || dayKey(new Date().toISOString(), tz);
        const list = db.orders.filter((o) => dayKey(o.createdAt, tz) === date);
        return list.slice().reverse();
      }
      if (method === 'GET' && id) return refresh(findOrder(id));

      if (method === 'POST' && !id) {
        // Offline gespeicherter Verkauf: nur einmal anlegen, auch wenn er mehrfach nachgesendet wird
        const offlineId = body.offlineId ? String(body.offlineId).slice(0, 60) : null;
        if (offlineId) {
          const dup = db.orders.find((o) => o.offlineId === offlineId);
          if (dup) return dup;
          if (body.method === 'card') throw httpError(400, 'Offline sind nur Barverkäufe möglich');
        }
        const items = buildItems(body.items);
        const { total, vat } = orderTotals(items);
        const methodType = body.method === 'card' ? 'card' : 'cash';
        if (methodType === 'card' && total <= 0) throw httpError(400, 'Kartenzahlung nur bei positivem Betrag möglich – Pfand bitte bar auszahlen');
        // Geteilte Zahlung: ein Teil bar, der Rest mit Karte
        let cashPart = 0;
        if (methodType === 'card' && body.cashPart) {
          cashPart = Math.round(Number(body.cashPart));
          if (!Number.isFinite(cashPart) || cashPart <= 0 || total - cashPart < 100) throw httpError(400, 'Für die Karte muss mindestens 1,00 € übrig bleiben');
        }
        const order = {
          id: uid('o'),
          number: ++db.seq,
          createdAt: new Date().toISOString(),
          ...(offlineId ? { offlineId } : {}),
          items,
          total,
          vat,
          currency: db.settings.currency,
          method: methodType,
          status: 'pending',
          ...(cashPart ? { cashPart, cardAmount: total - cashPart } : {}),
        };
        if (cashPart) { const cs = openSession(); if (cs) order.cashSessionId = cs.id; }
        if (body.loyaltyCode) {
          const card = findCard(body.loyaltyCode);
          if (!card) throw httpError(400, 'Stempelkarte nicht gefunden');
          const need = items.filter((i) => i.kind === 'loyalty' && i.digital).reduce((t, i) => t + i.qty, 0) * (db.settings.loyalty?.stamps || 10);
          if (need > card.stamps) throw httpError(400, `Auf der Karte sind nur ${card.stamps} Stempel`);
          order.loyaltyCode = card.code;
        } else if (items.some((i) => i.kind === 'loyalty' && i.digital)) throw httpError(400, 'Digitale Stempelkarte fehlt');
        if (offlineId) {
          // Zeitpunkt des Verkaufs übernehmen (max. 2 Tage zurück, nicht in der Zukunft)
          const at = Date.parse(body.offlineAt);
          if (Number.isFinite(at) && at <= Date.now() + 5 * 60000 && at >= Date.now() - 2 * 86400000) order.createdAt = new Date(Math.min(at, Date.now())).toISOString();
        }
        // Küche: Bestellung erscheint auf dem Küchen-Tablet, sobald sie bezahlt ist
        if (items.some((i) => i.kitchen)) {
          order.kitchen = { status: 'new', done: [], note: String(body.kitchenNote || '').trim().slice(0, 200) };
        }

        if (methodType === 'cash') {
          // Negative Summe = Pfandauszahlung an den Kunden
          const given = total <= 0 ? 0 : body.cashGiven == null ? total : Math.round(Number(body.cashGiven));
          if (!Number.isFinite(given) || given < total) throw httpError(400, 'Gegebener Betrag ist zu niedrig');
          order.cash = { given, change: given - total };
          const cs = openSession();
          if (cs) order.cashSessionId = cs.id;
          order.status = 'paid';
          applyLoyalty(order);
          order.paidAt = order.createdAt;
          db.orders.push(order);
          await save();
          return order;
        }

        // Android-App: Kartenzahlung läuft direkt über das SumUp-SDK auf dem Gerät (Solo Lite per Bluetooth)
        if (body.via === 'app') {
          order.sumup = { mode: 'app', foreignTxId: order.id, startedAt: new Date().toISOString() };
          db.orders.push(order);
          await save();
          return order;
        }

        if (db.settings.cardMode === 'switch') {
          const cfg = payments.switchConfig?.();
          if (!cfg) throw httpError(400, 'SumUp-App-Übergabe nicht eingerichtet: SUMUP_AFFILIATE_KEY und SUMUP_APP_ID fehlen');
          const returnUrl = String(body.returnUrl || '');
          if (!/^https?:\/\//i.test(returnUrl)) throw httpError(400, 'Rücksprung-Adresse fehlt');
          order.sumup = { mode: 'switch', foreignTxId: order.id, startedAt: new Date().toISOString() };
          db.orders.push(order);
          await save();
          const title = `${db.settings.shopName || 'Kasse'} Bon ${order.number}`;
          return { ...order, switchUrl: buildSwitchUrl(cfg, order, returnUrl, title) };
        }

        const readerId = db.settings.readerId;
        if (!readerId) throw httpError(400, 'Kein Kartenterminal ausgewählt (Einstellungen → Terminal)');
        order.sumup = { readerId, startedAt: new Date().toISOString() };
        db.orders.push(order);
        try {
          const r = await payments.startCheckout({
            order,
            readerId,
            description: `${db.settings.shopName || 'Kasse'} – Bon ${order.number}`,
          });
          order.sumup.clientTransactionId = r.clientTransactionId;
          order.sumup.checkoutId = r.checkoutId || null;
        } catch (e) {
          order.status = 'failed';
          order.sumup.failureReason = e.message;
          await save();
          throw httpError(e.status && e.status < 500 ? e.status : 502, e.message);
        }
        await save();
        return order;
      }

      if (method === 'POST' && id && action === 'cancel') {
        const order = findOrder(id);
        if (order.status !== 'pending') return order;
        try {
          await payments.cancelCheckout({ readerId: order.sumup?.readerId });
        } catch (e) {
          log.warn?.(`Abbruch am Terminal fehlgeschlagen: ${e.message}`);
        }
        // Prüfen, ob die Zahlung kurz vorher doch noch durchging
        await refresh(order, true);
        if (order.status === 'pending') {
          order.status = 'cancelled';
          order.cancelledAt = new Date().toISOString();
          await save();
        }
        return order;
      }

      if (method === 'POST' && id && action === 'refresh') return refresh(findOrder(id), true);

      // Rückmeldung der SumUp-App (Payment Switch)
      if (method === 'POST' && id && action === 'switch-result') {
        const order = findOrder(id);
        if (!['switch', 'app'].includes(order.sumup?.mode)) throw httpError(400, 'Keine App-Zahlung');
        if (!['pending', 'cancelled'].includes(order.status)) return order;
        const ok = body.status === 'success';
        const failed = ['failed', 'invalidstate', 'cancelled'].includes(body.status);
        order.sumup.callbackStatus = String(body.status || 'unknown').slice(0, 20);
        if (body.txCode) order.sumup.transactionCode = String(body.txCode).slice(0, 40);
        if (payments.canVerify) {
          // Ergebnis bei SumUp gegenprüfen; bleibt es offen, prüft der Server weiter
          await refresh(order, true);
          if (order.status === 'paid') order.sumup.verified = true;
          else if (failed && order.status === 'pending') applyResult(order, { status: 'failed', failureReason: body.message || 'Nicht bezahlt' });
        } else {
          // Unklarer Status (z. B. Verbindungsabbruch) bleibt offen und wird manuell geklärt
          if (ok) applyResult(order, { status: 'paid', transactionCode: order.sumup.transactionCode });
          else if (failed) applyResult(order, { status: 'failed', failureReason: body.message || 'Nicht bezahlt' });
          order.sumup.verified = false;
        }
        if (body.message) order.sumup.message = String(body.message).slice(0, 200);
        await save();
        return order;
      }

      // Manuelle Klärung, falls die App nicht zurückgesprungen ist
      if (method === 'POST' && id && action === 'resolve') {
        const order = findOrder(id);
        if (!['switch', 'app'].includes(order.sumup?.mode) || order.status !== 'pending') throw httpError(400, 'Nur offene App-Zahlungen können manuell geklärt werden');
        applyResult(order, body.paid ? { status: 'paid' } : { status: 'failed', failureReason: 'Manuell als nicht bezahlt markiert' });
        order.sumup.manual = true;
        order.sumup.verified = false;
        await save();
        return order;
      }

      if (method === 'POST' && id && action === 'void') {
        const order = findOrder(id);
        if (order.method !== 'cash' || order.status !== 'paid')
          throw httpError(400, 'Nur bezahlte Barverkäufe können hier storniert werden. Kartenzahlungen erstattest du in der SumUp-App.');
        order.status = 'voided';
        order.voidedAt = new Date().toISOString();
        await save();
        return order;
      }
    }

    // ---------- Küche ----------
    // Jedes Stück ist ein eigenes Küchen-Ticket (key = Position:Stück) mit eigenem Status.
    if (res === 'kitchen') {
      const unitsOf = (o) => {
        const all = o.items.flatMap((i, idx) => !i.kitchen ? [] : Array.from({ length: i.qty }, (_, n) => ({ key: `${idx}:${n}`, name: i.name })));
        return all.map((u, pos) => {
          const st = o.kitchen.units?.[u.key] || { status: o.kitchen.status || 'new', readyAt: o.kitchen.readyAt || null, doneAt: o.kitchen.doneAt || null };
          return {
            id: `${o.id}|${u.key}`, orderId: o.id, key: u.key, number: o.number, name: u.name,
            pos: pos + 1, of: all.length, note: o.kitchen.note, paidAt: o.paidAt || o.createdAt, ...st,
          };
        });
      };
      if (method === 'GET' && !id) {
        const units = db.orders.filter((o) => o.kitchen && o.status === 'paid').flatMap(unitsOf);
        const open = units.filter((u) => u.status !== 'done')
          .sort((a, b) => a.paidAt.localeCompare(b.paidAt) || a.pos - b.pos);
        const recent = units.filter((u) => u.status === 'done')
          .sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')).slice(0, 40);
        return { tickets: open, recent };
      }
      if (method === 'POST' && id && action === 'status') {
        const order = findOrder(id);
        if (!order.kitchen) throw httpError(400, 'Keine Küchenbestellung');
        const st = ['new', 'ready', 'done'].includes(body.status) ? body.status : null;
        if (!st) throw httpError(400, 'Ungültiger Status');
        const unit = unitsOf(order).find((u) => u.key === String(body.key));
        if (!unit) throw httpError(400, 'Stück nicht gefunden');
        order.kitchen.units ||= {};
        const now = new Date().toISOString();
        order.kitchen.units[unit.key] = {
          status: st,
          readyAt: st === 'new' ? null : st === 'ready' ? now : unit.readyAt || now,
          doneAt: st === 'done' ? now : null,
        };
        await save();
        return unitsOf(order).find((u) => u.key === unit.key);
      }
    }

    // ---------- Zutaten ----------
    if (res === 'ingredients') {
      const clean = (b, base = {}) => {
        const out = { ...base };
        if (b.name !== undefined) { out.name = String(b.name).trim().slice(0, 50); if (!out.name) throw httpError(400, 'Name fehlt'); }
        if (b.unit !== undefined) out.unit = String(b.unit).trim().slice(0, 12) || 'cl';
        if (b.packSize !== undefined) { const n = Number(b.packSize); out.packSize = Number.isFinite(n) && n > 0 ? round2(n) : null; }
        if (b.packLabel !== undefined) out.packLabel = String(b.packLabel || '').trim().slice(0, 20);
        if (b.packPrice !== undefined) { const n = Math.round(Number(b.packPrice)); out.packPrice = Number.isFinite(n) && n > 0 ? n : null; }
        if (b.category !== undefined) out.category = String(b.category || '').trim().slice(0, 30) || 'Sonstiges';
        if (b.caseSize !== undefined) { const n = Math.round(Number(b.caseSize)); out.caseSize = Number.isFinite(n) && n > 1 ? n : null; }
        if (b.barcodes !== undefined) {
          out.barcodes = [...new Set((Array.isArray(b.barcodes) ? b.barcodes : []).map((x) => String(x).trim()).filter((x) => /^[0-9A-Za-z\-]{4,40}$/.test(x)))].slice(0, 20);
          for (const code of out.barcodes) {
            const other = db.ingredients.find((x) => x.id !== base.id && x.barcodes?.includes(code));
            if (other) throw httpError(400, `Code ${code} gehört schon zu „${other.name}“`);
          }
        }
        // Selbst angesetzter Mix (Prebatch): ein Ansatz ergibt „yield“ Einheiten aus diesen Zutaten
        if (b.batch !== undefined) {
          if (!b.batch) out.batch = null;
          else {
            const y = Number(b.batch.yield);
            if (!Number.isFinite(y) || y <= 0) throw httpError(400, 'Menge je Ansatz fehlt');
            const items = (Array.isArray(b.batch.items) ? b.batch.items : []).map((x) => ({ ingredientId: String(x.ingredientId), amount: round2(Number(x.amount)) }))
              .filter((x) => x.amount > 0 && x.ingredientId !== base.id && db.ingredients.some((g) => g.id === x.ingredientId && !g.batch));
            if (!items.length) throw httpError(400, 'Mix braucht mindestens eine Zutat');
            out.batch = { yield: round2(y), items };
          }
        }
        if (b.areas !== undefined) {
          const a = Array.isArray(b.areas) ? b.areas.filter((x) => db.settings.areas.includes(x)) : [];
          out.areas = a.length && a.length < db.settings.areas.length ? a : null; // null = in allen Bereichen
        }
        return out;
      };
      const find = (gid) => { const g = ingById(gid); if (!g) throw httpError(404, 'Zutat nicht gefunden'); return g; };
      if (method === 'GET' && !id) return db.ingredients.map(ingredientView).sort((a, b) => a.name.localeCompare(b.name));
      if (method === 'POST' && id === 'sample') {
        let added = 0;
        for (const [name, unit, packSize, packLabel, category, caseSize] of SAMPLE_INGREDIENTS) {
          if (db.ingredients.some((g) => g.name.toLowerCase() === name.toLowerCase())) continue;
          db.ingredients.push({ id: uid('ing'), name, unit, packSize, packLabel, category, caseSize, areas: null, stock: null, stockAt: null });
          added++;
        }
        await save();
        return { added };
      }
      if (method === 'POST' && !id) {
        const g = clean({ unit: 'cl', packSize: null, packLabel: '', ...body }, { id: uid('ing'), stock: null, stockAt: null });
        if (!g.name) throw httpError(400, 'Name fehlt');
        db.ingredients.push(g);
        await save();
        return ingredientView(g);
      }
      if (method === 'PUT' && id) {
        const g = find(id);
        Object.assign(g, clean(body, g));
        await save();
        return ingredientView(g);
      }
      if (method === 'POST' && id && action === 'stock') {
        const g = find(id);
        if (body.stock === null || body.stock === '') { g.stock = null; g.stockAt = null; }
        else {
          const n = Number(body.stock);
          if (!Number.isFinite(n) || n < 0) throw httpError(400, 'Bestand ungültig');
          g.stock = round2(n); g.stockAt = new Date().toISOString();
        }
        await save();
        return ingredientView(g);
      }
      // Mix ansetzen: Zutaten vom Bestand abziehen, Mix-Bestand erhöhen
      if (method === 'POST' && id && action === 'batch') {
        const mix = find(id);
        if (!mix.batch) throw httpError(400, `„${mix.name}“ ist kein Mix`);
        const count = Math.round(Number(body.count) * 100) / 100;
        if (!Number.isFinite(count) || count <= 0 || count > 100) throw httpError(400, 'Anzahl Ansätze ungültig');
        const at = new Date().toISOString();
        const items = [], short = [];
        for (const it of mix.batch.items) {
          const g = ingById(it.ingredientId);
          if (!g) continue;
          const n = round2(it.amount * count);
          const v = ingredientView(g);
          if (v.remaining != null && v.remaining < n) short.push(g.name);
          if (g.stock != null) g.stock = round2(g.stock - n);
          items.push({ ingredientId: g.id, name: g.name, unit: g.unit, amount: n, tracked: g.stock != null });
        }
        const made = round2(mix.batch.yield * count);
        const startedTracking = mix.stock == null;
        if (startedTracking) { mix.stock = made; mix.stockAt = at; } else mix.stock = round2(mix.stock + made);
        const batch = { id: uid('bat'), at, mixId: mix.id, name: mix.name, unit: mix.unit, count, made, items, startedTracking };
        db.batches.push(batch);
        await save();
        return { batch, short };
      }
      // Rückgabe an den Händler (Kommissionsware): Bestand runter, Gutschrift als negativer Einkauf
      if (method === 'POST' && id === 'return') {
        const list = Array.isArray(body.items) ? body.items : [];
        const at = new Date().toISOString();
        const items = [];
        for (const it of list) {
          const g = find(String(it.ingredientId));
          const n = Number(it.amount);
          if (!Number.isFinite(n) || n < 0) throw httpError(400, `Menge für ${g.name} ungültig`);
          if (n === 0) continue;
          if (g.stock != null) g.stock = round2(g.stock - n);
          items.push({ ingredientId: g.id, name: g.name, unit: g.unit, amount: -round2(n),
            packs: g.packSize ? -round2(n / g.packSize) : null, packLabel: g.packLabel || '',
            cost: g.packPrice && g.packSize ? -Math.round((n / g.packSize) * g.packPrice) : null });
        }
        if (!items.length) throw httpError(400, 'Keine Mengen angegeben');
        const purchase = { id: uid('buy'), number: db.purchases.length + 1, at, kind: 'return', note: String(body.note || '').slice(0, 200), items,
          total: items.some((x) => x.cost != null) ? items.reduce((s2, x) => s2 + (x.cost || 0), 0) : null };
        db.purchases.push(purchase);
        await save();
        return purchase;
      }
      // Wareneingang (Nachkauf): Mengen zum Bestand addieren, ohne neu zu zählen – einzeln oder mehrere auf einmal
      if (method === 'POST' && ((id && action === 'receive') || id === 'receive')) {
        const list = id === 'receive' ? (Array.isArray(body.items) ? body.items : []) : [{ ingredientId: id, amount: body.amount }];
        const at = new Date().toISOString();
        const items = [];
        for (const it of list) {
          const g = find(String(it.ingredientId));
          const n = Number(it.amount);
          if (!Number.isFinite(n) || n < 0) throw httpError(400, `Menge für ${g.name} ungültig`);
          if (n === 0) continue;
          const startedTracking = g.stock == null;
          if (startedTracking) { g.stock = round2(n); g.stockAt = at; } else g.stock = round2(g.stock + n);
          items.push({
            ingredientId: g.id, name: g.name, unit: g.unit, amount: round2(n), startedTracking,
            packs: g.packSize ? round2(n / g.packSize) : null, packLabel: g.packLabel || '',
            cost: g.packPrice && g.packSize ? Math.round((n / g.packSize) * g.packPrice) : null,
          });
        }
        if (!items.length) throw httpError(400, 'Keine Mengen angegeben');
        const purchase = {
          id: uid('buy'), number: db.purchases.length + 1, at, note: String(body.note || '').slice(0, 200), items,
          total: items.some((x) => x.cost != null) ? items.reduce((s2, x) => s2 + (x.cost || 0), 0) : null,
        };
        db.purchases.push(purchase);
        await save();
        return id === 'receive' ? purchase : ingredientView(find(id));
      }
      if (method === 'DELETE' && id) {
        find(id);
        db.ingredients = db.ingredients.filter((g) => g.id !== id);
        for (const p of db.products) if (p.recipe) p.recipe = p.recipe.filter((r) => r.ingredientId !== id);
        for (const g of db.ingredients) if (g.batch) { g.batch.items = g.batch.items.filter((x) => x.ingredientId !== id); if (!g.batch.items.length) g.batch = null; }
        await save();
        return { ok: true };
      }
    }
    // ---------- Nachkäufe ----------
    if (res === 'batches') {
      if (method === 'GET' && !id) return db.batches.slice(-20).reverse();
      if (method === 'DELETE' && id) {
        const b = db.batches.find((x) => x.id === id);
        if (!b) throw httpError(404, 'Ansatz nicht gefunden');
        if (b.undoneAt) return b;
        for (const it of b.items) { const g = ingById(it.ingredientId); if (g && g.stock != null && it.tracked) g.stock = round2(g.stock + it.amount); }
        const mix = ingById(b.mixId);
        if (mix && mix.stock != null) {
          if (b.startedTracking && mix.stockAt === b.at) { mix.stock = null; mix.stockAt = null; } else mix.stock = round2(mix.stock - b.made);
        }
        b.undoneAt = new Date().toISOString();
        await save();
        return b;
      }
    }

    if (res === 'purchases') {
      if (method === 'GET' && !id) {
        if (query.from && query.to) {
          const [f, t] = query.from <= query.to ? [query.from, query.to] : [query.to, query.from];
          return db.purchases.filter((x) => !x.undoneAt && (() => { const k = dayKey(x.at, tz); return k >= f && k <= t; })());
        }
        return db.purchases.slice(-30).reverse();
      }
      // Rückgängig: Mengen wieder vom Bestand abziehen
      if (method === 'DELETE' && id) {
        const pu = db.purchases.find((x) => x.id === id);
        if (!pu) throw httpError(404, 'Nachkauf nicht gefunden');
        if (pu.undoneAt) return pu;
        for (const it of pu.items) {
          const g = ingById(it.ingredientId);
          if (!g || g.stock == null) continue;
          if (it.startedTracking && g.stockAt === pu.at) { g.stock = null; g.stockAt = null; }
          else g.stock = round2(Math.max(0, g.stock - it.amount));
        }
        pu.undoneAt = new Date().toISOString();
        await save();
        return pu;
      }
    }

    // ---------- Inventur ----------
    const valueOf = (amount, g) => (g.packPrice && g.packSize ? Math.round((amount / g.packSize) * g.packPrice) : null);
    // Abweichung in Getränken ausdrücken: das meistverkaufte Rezept mit dieser Zutat
    const drinkFor = (gid) => {
      const sold = {};
      for (const o of db.orders) if (o.status === 'paid') for (const i of o.items) if (i.productId && !i.kind) sold[i.productId] = (sold[i.productId] || 0) + i.qty;
      const cands = db.products.map((p) => ({ p, r: p.recipe?.find((r) => r.ingredientId === gid) })).filter((x) => x.r && x.r.amount > 0)
        .sort((a, b) => (sold[b.p.id] || 0) - (sold[a.p.id] || 0));
      return cands[0] ? { name: cands[0].p.name, per: cands[0].r.amount } : null;
    };
    async function createInventory(inputs, note) {
      const at = new Date().toISOString();
      const lines = [];
      for (const l of inputs) {
        const g = ingById(String(l.ingredientId));
        if (!g) continue;
        const counted = Number(l.counted);
        if (!Number.isFinite(counted) || counted < 0) throw httpError(400, `Zählung für ${g.name} ungültig`);
        const expected = ingredientView(g).remaining;
        const diff = expected == null ? null : round2(counted - expected);
        const drink = diff ? drinkFor(g.id) : null;
        lines.push({
          ingredientId: g.id, name: g.name, unit: g.unit, category: g.category || 'Sonstiges',
          packSize: g.packSize || null, packLabel: g.packLabel || '', packPrice: g.packPrice || null,
          expected, counted: round2(counted), diff,
          value: valueOf(counted, g), diffValue: diff == null ? null : valueOf(diff, g),
          areas: l.areas || null,
          drinks: drink && diff ? { name: drink.name, count: Math.round((Math.abs(diff) / drink.per) * 10) / 10 } : null,
        });
      }
      if (!lines.length) throw httpError(400, 'Bitte mindestens eine Zutat zählen');
      const sumNullable = (arr, k) => (arr.some((x) => x[k] != null) ? arr.reduce((t, x) => t + (x[k] || 0), 0) : null);
      const group = (keyFn) => {
        const m = {};
        for (const l of lines) for (const [k, share] of keyFn(l)) {
          m[k] ||= { name: k, value: 0, diffValue: 0, hasValue: false };
          if (l.value != null) { m[k].value += Math.round(l.value * share); m[k].hasValue = true; }
          if (l.diffValue != null) m[k].diffValue += Math.round(l.diffValue * share);
        }
        return Object.values(m).sort((a, b) => b.value - a.value);
      };
      const inv = {
        id: uid('inv'), number: db.inventories.length + 1, at, note: String(note || '').slice(0, 300), lines,
        totalValue: sumNullable(lines, 'value'), diffValue: sumNullable(lines, 'diffValue'),
        byCategory: group((l) => [[l.category, 1]]),
        // Warenwert je Bereich anteilig nach gezählter Menge
        byArea: group((l) => (l.areas && l.counted > 0 ? Object.entries(l.areas).map(([a, amt]) => [a, amt / l.counted]) : [])),
      };
      for (const l of lines) { const g = ingById(l.ingredientId); g.stock = l.counted; g.stockAt = at; }
      db.inventories.push(inv);
      await save();
      return inv;
    }
    if (res === 'inventories') {
      if (method === 'GET' && !id) {
        return db.inventories.slice().reverse().map((v) => ({
          id: v.id, number: v.number, at: v.at, note: v.note, lines: v.lines.length,
          totalValue: v.totalValue, diffValue: v.diffValue, withDiff: v.lines.filter((l) => l.diff != null && Math.abs(l.diff) > 0.001).length,
        }));
      }
      if (method === 'GET' && id) {
        const v = db.inventories.find((x) => x.id === id);
        if (!v) throw httpError(404, 'Inventur nicht gefunden');
        return v;
      }
      if (method === 'POST' && !id) {
        if (!Array.isArray(body.lines)) throw httpError(400, 'Keine Zählung');
        return createInventory(body.lines.filter((l) => l.counted !== null && l.counted !== undefined && l.counted !== ''), body.note);
      }
    }

    // Gemeinsame Zählung: mehrere Geräte zählen gleichzeitig, jedes in seinem Bereich
    if (res === 'inventory-draft') {
      const inArea = (g, area) => !g.areas || !g.areas.length || g.areas.includes(area);
      const amountOf = (g, c) => {
        if (!g.packSize || c.unit) return round2(Number(c.full) || 0); // in Einheiten gezählt (z. B. Zweige, Stück)
        const full = (Number(c.full) || 0) + (Number(c.cases) || 0) * (g.caseSize || 0);
        const part = (c.partials || []).reduce((t, x) => t + (Number(x) || 0), 0) / 100;
        return round2((full + part) * g.packSize);
      };
      const view = () => {
        const d = db.invDraft;
        if (!d) return { draft: null, areas: db.settings.areas };
        const progress = db.settings.areas.map((a) => ({
          area: a,
          total: db.ingredients.filter((g) => inArea(g, a)).length,
          counted: Object.keys(d.counts[a] || {}).filter((gid) => ingById(gid) && inArea(ingById(gid), a)).length,
          done: d.doneAreas.includes(a),
        }));
        return { draft: d, areas: db.settings.areas, progress };
      };
      if (method === 'GET' && !id) return view();
      if (method === 'POST' && !id) {
        if (!db.invDraft) {
          db.invDraft = { id: uid('dr'), startedAt: new Date().toISOString(), note: String(body.note || '').slice(0, 200), counts: {}, doneAreas: [], updatedAt: new Date().toISOString() };
          await save();
        }
        return view();
      }
      const d = db.invDraft;
      if (!d) throw httpError(400, 'Keine Inventur offen');
      if (method === 'PUT' && id === 'count') {
        const area = String(body.area || '');
        if (!db.settings.areas.includes(area)) throw httpError(400, 'Unbekannter Bereich');
        const g = ingById(String(body.ingredientId));
        if (!g) throw httpError(404, 'Zutat nicht gefunden');
        d.counts[area] ||= {};
        if (body.clear) delete d.counts[area][g.id];
        else {
          const num = (v, max) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > max) throw httpError(400, 'Zahl ungültig'); return round2(n); };
          const partials = Array.isArray(body.partials) ? body.partials.slice(0, 20).map((x) => num(x, 100)) : [];
          d.counts[area][g.id] = { full: num(body.full || 0, 1000000), cases: num(body.cases || 0, 10000), partials, unit: Boolean(body.unit), by: String(body.by || '').slice(0, 30), at: new Date().toISOString() };
        }
        d.updatedAt = new Date().toISOString();
        await save();
        return { ok: true, amount: d.counts[area][g.id] ? amountOf(g, d.counts[area][g.id]) : null, progress: view().progress };
      }
      if (method === 'POST' && id === 'area') {
        const area = String(body.area || '');
        d.doneAreas = d.doneAreas.filter((a) => a !== area);
        if (body.done) d.doneAreas.push(area);
        d.updatedAt = new Date().toISOString();
        await save();
        return view();
      }
      if (method === 'POST' && id === 'finish') {
        const totals = {};
        for (const [area, map] of Object.entries(d.counts)) {
          if (!db.settings.areas.includes(area)) continue;
          for (const [gid, c] of Object.entries(map)) {
            const g = ingById(gid);
            if (!g || !inArea(g, area)) continue;
            const amt = amountOf(g, c);
            totals[gid] ||= { ingredientId: gid, counted: 0, areas: {} };
            totals[gid].counted = round2(totals[gid].counted + amt);
            totals[gid].areas[area] = amt;
          }
        }
        const inv = await createInventory(Object.values(totals), body.note ?? d.note);
        db.invDraft = null;
        await save();
        return inv;
      }
      if (method === 'DELETE' && !id) { db.invDraft = null; await save(); return { ok: true }; }
    }

    // ---------- Bruch & Verluste ----------
    if (res === 'losses') {
      if (method === 'GET' && !id) return { reasons: LOSS_REASONS, list: db.losses.slice(-30).reverse() };
      if (method === 'POST' && !id) {
        const reason = String(body.reason || 'Sonstiges').trim().slice(0, 40) || 'Sonstiges';
        let list = Array.isArray(body.items) ? body.items : [];
        // Ganzes Getränk (z. B. Helfergetränk): Rezeptmengen × Anzahl
        if (body.productId) {
          const p = findProduct(body.productId);
          const qty = Math.max(1, Math.min(999, Math.floor(Number(body.qty) || 1)));
          if (!p.recipe?.length) throw httpError(400, `${p.name} hat kein Rezept`);
          list = list.concat(p.recipe.map((r) => ({ ingredientId: r.ingredientId, amount: r.amount * qty })));
        }
        const at = new Date().toISOString();
        const merged = {};
        for (const it of list) {
          const g = ingById(String(it.ingredientId));
          if (!g) throw httpError(404, 'Zutat nicht gefunden');
          const n = Number(it.amount);
          if (!Number.isFinite(n) || n < 0) throw httpError(400, `Menge für ${g.name} ungültig`);
          if (n > 0) merged[g.id] = (merged[g.id] || 0) + n;
        }
        const items = Object.entries(merged).map(([gid, n]) => {
          const g = ingById(gid);
          if (g.stock != null) g.stock = round2(g.stock - n);
          return { ingredientId: g.id, name: g.name, unit: g.unit, amount: round2(n), packSize: g.packSize || null, packLabel: g.packLabel || '', value: valueOf(n, g), tracked: g.stock != null };
        });
        if (!items.length) throw httpError(400, 'Keine Mengen angegeben');
        const loss = {
          id: uid('loss'), at, reason, note: String(body.note || '').slice(0, 200), items,
          product: body.productId ? { name: findProduct(body.productId).name, qty: Math.max(1, Math.floor(Number(body.qty) || 1)) } : null,
          value: items.some((x) => x.value != null) ? items.reduce((t, x) => t + (x.value || 0), 0) : null,
        };
        db.losses.push(loss);
        await save();
        return loss;
      }
      if (method === 'DELETE' && id) {
        const l = db.losses.find((x) => x.id === id);
        if (!l) throw httpError(404, 'Eintrag nicht gefunden');
        if (!l.undoneAt) {
          for (const it of l.items) { const g = ingById(it.ingredientId); if (g && g.stock != null && it.tracked) g.stock = round2(g.stock + it.amount); }
          l.undoneAt = new Date().toISOString();
          await save();
        }
        return l;
      }
    }

    if (res === 'usage' && method === 'GET') {
      const today = dayKey(new Date().toISOString(), tz);
      // letzter Tag mit Verkäufen (Basis für den Einkaufsvorschlag)
      if (query.last) {
        let last = null;
        for (const o of db.orders) if (o.status === 'paid') { const k = dayKey(o.paidAt || o.createdAt, tz); if (!last || k > last) last = k; }
        return usageReport(last || today, last || today);
      }
      return usageReport(query.from || today, query.to || query.from || today);
    }

    // ---------- Becher im Umlauf ----------
    if (res === 'cups') {
      if (method === 'GET' && !id) return cupStats(query.date || dayKey(new Date().toISOString(), tz));
      if (method === 'POST' && id === 'stock') {
        const cur = db.settings.cupStock || { owned: null, warnAt: 30 };
        const int = (v, max = 1_000_000) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < 0 || n > max) throw httpError(400, 'Ungültige Anzahl'); return n; };
        if (body.owned !== undefined) cur.owned = body.owned === null || body.owned === '' ? null : int(body.owned);
        if (body.add !== undefined) { if (cur.owned == null) throw httpError(400, 'Bitte zuerst den Becher-Bestand eintragen'); cur.owned += int(body.add); }
        if (body.warnAt !== undefined) cur.warnAt = int(body.warnAt, 100_000);
        db.settings.cupStock = cur;
        await save();
        return cupStats(dayKey(new Date().toISOString(), tz));
      }
      if (method === 'POST' && id === 'break') {
        const qty = Math.round(Number(body.qty));
        if (!Number.isFinite(qty) || qty < 1 || qty > 10_000) throw httpError(400, 'Ungültige Anzahl');
        const where = body.where === 'stand' ? 'stand' : 'guest';
        const dt = depositType(body.depositId) || (db.settings.depositTypes || [])[0];
        if (where === 'guest') {
          const cur = cupStats(null);
          const out = (cur.types.find((t) => t.id === dt?.id) || cur).inCirculation;
          if (qty > out) throw httpError(400, `Nur ${Math.max(0, out)} Becher sind bei Gästen`);
        }
        db.cupBreaks.push({ id: uid('brk'), at: new Date().toISOString(), qty, where, depositId: dt?.id || null, amount: dt?.amount || 0, note: String(body.note || '').slice(0, 120) });
        if (db.settings.cupStock?.owned != null) db.settings.cupStock.owned = Math.max(0, db.settings.cupStock.owned - qty);
        await save();
        return cupStats(dayKey(new Date().toISOString(), tz));
      }
      if (method === 'DELETE' && id === 'break' && action) {
        const b = db.cupBreaks.find((x) => x.id === action);
        if (!b) throw httpError(404, 'Eintrag nicht gefunden');
        db.cupBreaks = db.cupBreaks.filter((x) => x !== b);
        if (db.settings.cupStock?.owned != null) db.settings.cupStock.owned += b.qty;
        await save();
        return cupStats(dayKey(new Date().toISOString(), tz));
      }
      if (method === 'POST' && id === 'count') {
        // Becher am Stand gezählt: Differenz = Schwund (Bruch/mitgenommen), Bestand wird angepasst
        const cur = db.settings.cupStock;
        if (cur?.owned == null) throw httpError(400, 'Bitte zuerst den Becher-Bestand eintragen');
        const counted = Math.round(Number(body.counted));
        if (!Number.isFinite(counted) || counted < 0 || counted > 1_000_000) throw httpError(400, 'Ungültige Anzahl');
        const before = cupStats(null);
        const expected = before.stock.atStand;
        const inCirc = cur.owned - expected;
        db.cupCounts.push({ id: uid('cup'), at: new Date().toISOString(), counted, expected, lost: expected - counted, ownedBefore: cur.owned });
        cur.owned = counted + inCirc;
        await save();
        return cupStats(dayKey(new Date().toISOString(), tz));
      }
      if (method === 'POST' && id === 'reset') {
        db.settings.cupsSince = new Date().toISOString();
        await save();
        return cupStats(dayKey(new Date().toISOString(), tz));
      }
    }

    // ---------- Kassenstand ----------
    if (res === 'cash') {
      if (method === 'GET' && !id) {
        const cur = openSession();
        const closed = db.cashSessions.filter((c) => c.closedAt).slice(-30).reverse().map(cashSummary);
        return { session: cur ? cashSummary(cur) : null, history: closed, suggestedOpening: closed[0]?.nextOpening ?? closed[0]?.counted ?? 0 };
      }
      if (method === 'GET' && id) {
        const c = db.cashSessions.find((x) => x.id === id);
        if (!c) throw httpError(404, 'Kassensitzung nicht gefunden');
        return cashSummary(c);
      }
      if (method === 'POST' && id === 'open') {
        if (openSession()) throw httpError(400, 'Die Kasse ist bereits geöffnet');
        const c = { id: uid('cs'), number: db.cashSessions.length + 1, openedAt: new Date().toISOString(), opening: cleanAmount(body.amount), moves: [] };
        db.cashSessions.push(c);
        await save();
        return cashSummary(c);
      }
      if (method === 'POST' && id === 'move') {
        const c = openSession();
        if (!c) throw httpError(400, 'Die Kasse ist nicht geöffnet');
        const type = body.type === 'out' ? 'out' : 'in';
        const amount = cleanAmount(body.amount, { allowZero: false });
        if (type === 'out' && amount > cashSummary(c).expected) throw httpError(400, 'Entnahme ist höher als der Kassenbestand');
        c.moves.push({ id: uid('m'), type, amount, note: String(body.note || '').slice(0, 120), createdAt: new Date().toISOString() });
        await save();
        return cashSummary(c);
      }
      if (method === 'POST' && id === 'close') {
        const c = openSession();
        if (!c) throw httpError(400, 'Die Kasse ist nicht geöffnet');
        const sum = cashSummary(c);
        c.counted = cleanAmount(body.counted);
        c.expected = sum.expected;
        c.difference = c.counted - sum.expected;
        c.denominations = body.denominations && typeof body.denominations === 'object'
          ? Object.fromEntries(Object.entries(body.denominations).filter(([k, v]) => /^\d+$/.test(k) && Number(v) > 0).map(([k, v]) => [k, Math.floor(Number(v))]))
          : null;
        // Optional: Geld, das in der Kasse bleibt (Wechselgeld für morgen); Rest gilt als abgeschöpft
        c.nextOpening = body.nextOpening == null ? c.counted : Math.min(cleanAmount(body.nextOpening), c.counted);
        c.note = String(body.note || '').slice(0, 300);
        c.closedAt = new Date().toISOString();
        await save();
        return cashSummary(c);
      }
    }

    // ---------- Stempelkarte ----------
    if (res === 'loyalty') {
      if (method === 'GET' && !id) {
        const cards = db.loyaltyCards;
        return { settings: db.settings.loyalty, cards: cards.length, stamps: cards.reduce((t, c) => t + c.stamps, 0), redeemed: cards.reduce((t, c) => t + (c.redeemed || 0), 0) };
      }
      if (method === 'POST' && id === 'cards') {
        const alpha = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
        let code;
        do { code = 'K' + Array.from({ length: 5 }, () => alpha[Math.floor(Math.random() * alpha.length)]).join(''); } while (db.loyaltyCards.some((c) => c.code === code));
        const card = { code, stamps: 0, total: 0, redeemed: 0, createdAt: new Date().toISOString() };
        db.loyaltyCards.push(card);
        await save();
        return card;
      }
      if (method === 'GET' && id === 'cards' && action) {
        const card = findCard(action);
        if (!card) throw httpError(404, 'Stempelkarte nicht gefunden');
        return card;
      }
    }

    // ---------- Event-Archiv ----------
    if (res === 'events') {
      if (method === 'GET' && !id) return db.events.slice().sort((a, b) => b.from.localeCompare(a.from));
      if (method === 'POST' && !id) {
        const name = String(body.name || '').trim().slice(0, 60);
        const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
        if (!name) throw httpError(400, 'Bitte einen Namen eingeben');
        if (!valid(body.from) || !valid(body.to)) throw httpError(400, 'Zeitraum ungültig');
        const [from, to] = body.from <= body.to ? [body.from, body.to] : [body.to, body.from];
        const ex = db.events.find((e) => e.name.toLowerCase() === name.toLowerCase());
        if (ex) Object.assign(ex, { from, to }); else db.events.push({ id: uid('ev'), name, from, to, createdAt: new Date().toISOString() });
        await save();
        return db.events;
      }
      if (method === 'DELETE' && id) {
        db.events = db.events.filter((e) => e.id !== id);
        await save();
        return db.events;
      }
    }

    // ---------- Tagesbericht ----------
    if (res === 'report' && id === 'event' && method === 'GET') {
      const today = dayKey(new Date().toISOString(), tz);
      return eventReport(query.from || today, query.to || today);
    }
    if (res === 'report' && method === 'GET') {
      return report(query.date || dayKey(new Date().toISOString(), tz));
    }

    // ---------- SumUp-Terminals ----------
    if (res === 'readers') {
      if (method === 'GET' && !id) {
        const readers = await payments.listReaders();
        const paired = readers.filter((r) => r.status !== 'expired');
        if (!db.settings.readerId && paired.length === 1) {
          db.settings.readerId = paired[0].id;
          db.settings.readerName = paired[0].name;
          await save();
        }
        return { readers, selected: db.settings.readerId };
      }
      if (method === 'POST' && id === 'pair') {
        const code = String(body.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{6,12}$/.test(code)) throw httpError(400, 'Kopplungscode ungültig');
        const name = String(body.name || 'Kasse').trim().slice(0, 100) || 'Kasse';
        const reader = await payments.pairReader(code, name);
        db.settings.readerId = reader.id;
        db.settings.readerName = reader.name;
        await save();
        return reader;
      }
      if (method === 'POST' && id === 'select') {
        db.settings.readerId = body.id || null;
        db.settings.readerName = body.name || null;
        await save();
        return { selected: db.settings.readerId };
      }
      if (method === 'GET' && id && action === 'status') return payments.readerStatus(id);
      if (method === 'DELETE' && id) {
        await payments.unpairReader(id);
        if (db.settings.readerId === id) {
          db.settings.readerId = null;
          db.settings.readerName = null;
        }
        await save();
        return { ok: true };
      }
    }

    throw httpError(404, `Unbekannte Route: ${method} /api/${seg.join('/')}`);
  }

  return { handle, refresh, refreshByClientTransactionId, report };
}

// ---------- Demo-Zahlungen (ohne SumUp-Konto) ----------
// Kartenzahlungen werden nach ~5 s als erfolgreich gemeldet.
// Beträge, die auf ,66 enden, werden zum Testen abgelehnt.
export function createMockPayments(db) {
  db.mockReaders ||= [
    {
      id: 'rdr_DEMO00000000000000000000001',
      name: 'Demo Solo',
      status: 'paired',
      device: { model: 'virtual-solo', identifier: 'DEMO-001' },
    },
  ];
  return {
    info: () => ({ mode: 'demo', merchant: 'DEMO', webhook: false, affiliate: true, cloud: true, switch: true }),
    canVerify: false,
    switchConfig: () => ({ affiliateKey: 'DEMO', appId: 'demo' }),
    async startCheckout() {
      return { clientTransactionId: uid('demo-ctx'), checkoutId: null };
    },
    async cancelCheckout() {},
    async checkStatus(order) {
      const age = Date.now() - new Date(order.sumup.startedAt).getTime();
      if (order.status === 'cancelled' || ['switch', 'app'].includes(order.sumup?.mode)) return { status: 'pending' };
      if (age < 5000) return { status: 'pending' };
      if (order.total % 100 === 66) return { status: 'failed', failureReason: 'Demo: Karte abgelehnt' };
      return { status: 'paid', transactionCode: `DEMO${String(order.number).padStart(5, '0')}` };
    },
    async listReaders() {
      return db.mockReaders;
    },
    async pairReader(code, name) {
      const r = {
        id: `rdr_DEMO${code.padEnd(25, '0').slice(0, 25)}`,
        name,
        status: 'paired',
        device: { model: 'virtual-solo', identifier: code },
      };
      db.mockReaders.push(r);
      return r;
    },
    async unpairReader(id) {
      db.mockReaders = db.mockReaders.filter((r) => r.id !== id);
    },
    async readerStatus() {
      return { status: 'ONLINE', state: 'IDLE', battery_level: 87, connection_type: 'wifi', firmware_version: 'demo' };
    },
  };
}
