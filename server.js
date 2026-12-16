// server.js – Kassen-Server ohne externe Abhängigkeiten (Node 20+)
import http from 'node:http';
import { readFile, writeFile, rename, mkdir, readdir, stat, statfs } from 'node:fs/promises';
import os from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCore, seedDb, createMockPayments } from './public/core.js';
import { createSumUpPayments } from './sumup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// .env einlesen (ohne Zusatzpaket); echte Umgebungsvariablen haben Vorrang
const envFile = path.join(__dirname, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined)
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const env = process.env;

const PORT = Number(env.PORT || 3000);
const HOST = env.HOST || '0.0.0.0';
const TZ = env.TZ_POS || 'Europe/Berlin';
const PIN = env.POS_PIN || '';
const DATA_DIR = env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const hasApi = Boolean(env.SUMUP_API_KEY && env.SUMUP_MERCHANT_CODE);
const hasSwitch = Boolean(env.SUMUP_AFFILIATE_KEY && env.SUMUP_APP_ID);
const live = (hasApi || hasSwitch) && env.SUMUP_MOCK !== '1';

// ---------- Datenbank (JSON-Datei, atomar geschrieben) ----------
await mkdir(DATA_DIR, { recursive: true });
const db = existsSync(DB_FILE) ? JSON.parse(readFileSync(DB_FILE, 'utf8')) : seedDb();
if (env.CURRENCY) db.settings.currency = env.CURRENCY;
if (['switch', 'cloud'].includes(env.SUMUP_CARD_MODE)) db.settings.cardMode = env.SUMUP_CARD_MODE;
let writing = Promise.resolve();
let restoring = false; // während einer Wiederherstellung nichts mehr speichern
const save = () =>
  (writing = writing.then(async () => {
    if (restoring) return;
    const tmp = `${DB_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(db, null, 1));
    await rename(tmp, DB_FILE);
  }).catch((e) => console.error('Speichern fehlgeschlagen:', e)));
await save();

// ---------- Zahlungsanbieter ----------
const payments = live
  ? createSumUpPayments({
      apiKey: env.SUMUP_API_KEY,
      merchantCode: env.SUMUP_MERCHANT_CODE,
      affiliateKey: env.SUMUP_AFFILIATE_KEY,
      appId: env.SUMUP_APP_ID,
      publicUrl: env.PUBLIC_URL,
      currency: db.settings.currency,
    })
  : createMockPayments(db);

const core = createCore({ db, save, payments, tz: TZ });

// Hintergrund-Abgleich: offene Kartenzahlungen regelmäßig prüfen (falls kein Webhook ankommt)
setInterval(async () => {
  const pending = db.orders.filter((o) => o.method === 'card' && o.status === 'pending');
  for (const o of pending) await core.refresh(o);
}, 5000).unref();

// ---------- HTTP ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Anfrage zu groß'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Ungültiges JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function pinOk(req) {
  if (!PIN) return true;
  const given = Buffer.from(String(req.headers['x-pos-pin'] || ''));
  const want = Buffer.from(PIN);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Nicht gefunden');
  }
}

// ---------- Uhrzeit vom Kassengerät übernehmen (Raspberry Pi ohne Internet/Echtzeituhr) ----------
// Aktiv mit TIME_FROM_CLIENTS=1. Ist die Pi-Uhr nicht per NTP synchronisiert und weicht sie mehr als
// 2 Minuten von der Uhr des Handys/Tablets ab, wird sie über `sudo date -s` gestellt (sudoers-Regel vom Installer).
let lastTimeFix = 0;
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 5000 }, (err, out) => resolve(err ? null : String(out).trim())));
async function syncTimeFromClient(clientNow) {
  const diff = clientNow - Date.now();
  const result = { serverNow: Date.now(), diffSeconds: Math.round(diff / 1000), adjusted: false };
  if (env.TIME_FROM_CLIENTS !== '1' || Math.abs(diff) < 120_000) return result;
  if (!Number.isFinite(clientNow) || clientNow < Date.UTC(2024, 0, 1) || clientNow > Date.UTC(2100, 0, 1)) return result;
  if (Date.now() - lastTimeFix < 10 * 60_000) return result;
  if ((await run('timedatectl', ['show', '-p', 'NTPSynchronized', '--value'])) === 'yes') return result;
  lastTimeFix = Date.now();
  const ok = (await run('sudo', ['-n', '/usr/bin/date', '-s', '@' + Math.round(clientNow / 1000)])) !== null;
  console.log(`Uhrzeit ${ok ? 'gestellt' : 'NICHT gestellt'} (Abweichung ${result.diffSeconds} s)`);
  return { ...result, adjusted: ok, serverNow: Date.now() };
}

// ---------- Raspberry Pi: Status, Update per Knopf, Herunterfahren ----------
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const readText = (f) => readFile(f, 'utf8').then((x) => x.trim()).catch(() => null);
async function versionInfo() {
  try { return JSON.parse(await readFile(path.join(APP_DIR, 'VERSION'), 'utf8')); } catch { return { commit: null }; }
}
let latestCache = { at: 0, data: null };
async function latestVersion(repo) {
  if (!repo) return null;
  if (Date.now() - latestCache.at < 10 * 60_000 && latestCache.data) return latestCache.data;
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/commits/main`, { headers: { 'User-Agent': 'sumup-kasse', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = await r.json();
    latestCache = { at: Date.now(), data: { commit: j.sha.slice(0, 7), date: j.commit?.committer?.date, message: String(j.commit?.message || '').split('\n')[0].slice(0, 120) } };
    return latestCache.data;
  } catch { return null; }
}
async function systemStatus() {
  const v = await versionInfo();
  const [tempRaw, throttled, ntp, wifiRaw, usb] = await Promise.all([
    readText('/sys/class/thermal/thermal_zone0/temp'),
    run('vcgencmd', ['get_throttled']),
    run('timedatectl', ['show', '-p', 'NTPSynchronized', '--value']),
    run('nmcli', ['-t', '-f', 'ACTIVE,SSID,SIGNAL', 'device', 'wifi', 'list', '--rescan', 'no']),
    readText(path.join(DATA_DIR, 'usb-backup.txt')),
  ]);
  let disk = null;
  try { const f = await statfs(DATA_DIR); disk = { total: f.blocks * f.bsize, free: f.bavail * f.bsize }; } catch {}
  let lastBackup = null;
  try {
    const dir = path.join(DATA_DIR, 'backups');
    const files = (await readdir(dir)).filter((x) => x.startsWith('db-'));
    for (const f of files) { const m = (await stat(path.join(dir, f))).mtimeMs; if (!lastBackup || m > lastBackup) lastBackup = m; }
  } catch {}
  const wifiLine = (wifiRaw || '').split('\n').find((l) => l.startsWith('yes:'));
  const wifi = wifiLine ? { ssid: wifiLine.split(':').slice(1, -1).join(':'), signal: Number(wifiLine.split(':').pop()) } : null;
  const ips = Object.entries(os.networkInterfaces()).flatMap(([n, a]) => (a || []).filter((x) => x.family === 'IPv4' && !x.internal).map((x) => ({ iface: n, ip: x.address })));
  const thr = throttled ? parseInt(throttled.split('=')[1], 16) : null;
  const temp = tempRaw ? Math.round(Number(tempRaw) / 100) / 10 : null;
  const latest = await latestVersion(v.repo);
  const warnings = [];
  if (thr != null && thr & 0x1) warnings.push('Unterspannung JETZT – Netzteil zu schwach (offizielles Pi-Netzteil verwenden)');
  else if (thr != null && thr & 0x10000) warnings.push('Seit dem Start gab es Unterspannung – Netzteil/Kabel prüfen');
  if (temp != null && temp >= 75) warnings.push(`Pi ist sehr warm (${temp} °C) – für Luft sorgen`);
  if (disk && disk.free / disk.total < 0.1) warnings.push('Speicherkarte fast voll');
  if (lastBackup && Date.now() - lastBackup > 2 * 3600_000) warnings.push('Letzte Sicherung ist älter als 2 Stunden');
  if (!wifi && !ips.length) warnings.push('Keine Netzwerkverbindung');
  if (wifi && wifi.signal < 35) warnings.push(`Schwaches WLAN (${wifi.signal} %)`);
  return {
    hostname: os.hostname(), uptime: Math.round(os.uptime()), load: Math.round(os.loadavg()[0] * 100) / 100,
    now: Date.now(), mem: { total: os.totalmem(), free: os.freemem() }, disk, temp, throttled: thr, ntp: ntp === 'yes',
    wifi, ips, lastBackup, usbBackup: usb, node: process.version, version: v, latest,
    updateAvailable: Boolean(latest && v.commit && latest.commit !== v.commit), warnings,
  };
}
async function updateState() {
  const log = await readText(path.join(DATA_DIR, 'update.log'));
  const running = (await run('systemctl', ['is-active', 'sumup-kasse-update'])) === 'active';
  return { running, log: log ? log.split('\n').slice(-25).join('\n') : '', version: await versionInfo() };
}
// ---------- Sicherungen auflisten, ansehen, wiederherstellen ----------
const BACKUP_SOURCES = () => [
  { src: 'sd', label: 'SD-Karte', dir: path.join(DATA_DIR, 'backups') },
  { src: 'usb', label: 'USB-Stick', dir: '/mnt/kasse-usb/KASSE-BACKUP' },
];
async function listBackups() {
  const out = [];
  for (const b of BACKUP_SOURCES()) {
    let files = [];
    try { files = await readdir(b.dir); } catch { continue; }
    for (const f of files) {
      if (!/^db-[\w.-]+\.json$/.test(f)) continue;
      try { const st = await stat(path.join(b.dir, f)); out.push({ name: f, src: b.src, label: b.label, size: st.size, mtime: st.mtimeMs }); } catch {}
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 120);
}
function backupPath(src, name) {
  const b = BACKUP_SOURCES().find((x) => x.src === src);
  if (!b || !/^db-[\w.-]+\.json$/.test(String(name || ''))) throw Object.assign(new Error('Ungültige Sicherung'), { status: 400 });
  return path.join(b.dir, name);
}
function summarize(d) {
  const paid = (d.orders || []).filter((o) => o.status === 'paid');
  const last = paid.reduce((m, o) => (!m || (o.paidAt || o.createdAt) > m ? o.paidAt || o.createdAt : m), null);
  return { shopName: d.settings?.shopName || '', orders: paid.length, revenue: paid.reduce((t, o) => t + (o.total || 0), 0), lastSale: last,
    products: (d.products || []).length, ingredients: (d.ingredients || []).length, cashOpen: (d.cashSessions || []).some((c) => !c.closedAt),
    closings: (d.cashSessions || []).filter((c) => c.closedAt).length };
}
async function readBackup(src, name) {
  const d = JSON.parse(await readFile(backupPath(src, name), 'utf8'));
  if (!d || !Array.isArray(d.orders) || !Array.isArray(d.products) || !d.settings) throw Object.assign(new Error('Die Datei ist keine gültige Kassen-Sicherung'), { status: 400 });
  return d;
}

async function systemRoute(req, pathname) {
  if (pathname === '/api/system/backups' && req.method === 'GET') return { current: summarize(db), list: await listBackups() };
  if (pathname === '/api/system/backups/preview' && req.method === 'POST') {
    const b = await readBody(req);
    return summarize(await readBackup(b.src, b.name));
  }
  if (pathname === '/api/system/backups/restore' && req.method === 'POST') {
    const b = await readBody(req);
    const d = await readBackup(b.src, b.name);
    await writing; // laufendes Speichern abwarten
    // aktuellen Stand vorher sichern, damit man zurück kann
    const n = new Date(), z = (x) => String(x).padStart(2, '0');
    const stamp = `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())}_${z(n.getHours())}${z(n.getMinutes())}${z(n.getSeconds())}`;
    await mkdir(path.join(DATA_DIR, 'backups'), { recursive: true });
    await writeFile(path.join(DATA_DIR, 'backups', `db-vor-wiederherstellung-${stamp}.json`), JSON.stringify(db, null, 1));
    restoring = true;
    const tmp = `${DB_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(d, null, 1));
    await rename(tmp, DB_FILE);
    console.log(`Sicherung ${b.src}/${b.name} wiederhergestellt – Neustart`);
    // Neustart, damit alles sauber aus der Datei geladen wird (systemd startet die Kasse neu)
    setTimeout(() => process.exit(0), 800);
    return { ok: true, restored: b.name, savedCurrentAs: `db-vor-wiederherstellung-${stamp}.json` };
  }
  if (pathname === '/api/system/status' && req.method === 'GET') return systemStatus();
  if (pathname === '/api/system/update' && req.method === 'GET') return updateState();
  if (pathname === '/api/system/update' && req.method === 'POST') {
    const out = await new Promise((resolve) => execFile('sudo', ['-n', path.join(APP_DIR, 'pi/selfupdate.sh')], { timeout: 20000 }, (err, so, se) => resolve({ ok: !err, msg: String(so || se || err?.message || '').trim() })));
    if (!out.ok) {
      const hint = /password|Passwort|sudoers|not allowed/i.test(out.msg) ? 'Dem Pi fehlen die Rechte dafür' : (out.msg.split('\n').pop() || 'unbekannter Fehler');
      throw Object.assign(new Error(`Update konnte nicht gestartet werden (${hint}). Einmalig per ssh: cd ~/sumup-kasse && git pull && sudo ./pi/update.sh`), { status: 500 });
    }
    return { started: true, message: out.msg };
  }
  if (pathname === '/api/system/power' && req.method === 'POST') {
    const body = await readBody(req);
    const action = body.action === 'reboot' ? 'reboot' : body.action === 'poweroff' ? 'poweroff' : null;
    if (!action) throw Object.assign(new Error('Unbekannte Aktion'), { status: 400 });
    try { await save(); } catch {}
    setTimeout(() => execFile('sudo', ['-n', '/usr/bin/systemctl', action], () => {}), 1500);
    return { ok: true, action };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  try {
    // SumUp-Webhook: Ergebnis kommt hier an, wird aber über die API gegengeprüft
    if (pathname === '/api/sumup/webhook' && req.method === 'POST') {
      const body = await readBody(req).catch(() => ({}));
      const p = body.payload || body;
      const ctid = p.client_transaction_id;
      send(res, 200, { ok: true });
      if (ctid) {
        const o = await core.refreshByClientTransactionId(ctid);
        console.log(`Webhook ${body.event_type || ''} für ${ctid}: ${o ? o.status : 'unbekannte Bestellung'}`);
      }
      return;
    }

    if (pathname.startsWith('/api/')) {
      if (pathname !== '/api/health' && !pinOk(req)) return send(res, 401, { error: 'PIN erforderlich' });
      if (pathname.startsWith('/api/system/')) {
        const r = await systemRoute(req, pathname);
        if (r) return send(res, 200, r);
      }
      if (pathname === '/api/time' && req.method === 'POST') {
        const body = await readBody(req);
        return send(res, 200, await syncTimeFromClient(Number(body.now)));
      }
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
      const result = await core.handle(req.method, pathname, body, Object.fromEntries(url.searchParams));
      return send(res, 200, pathname === '/api/health' ? { ...result, pinRequired: Boolean(PIN) } : result);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Methode nicht erlaubt' });
    return serveStatic(req, res, pathname);
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500) console.error(e);
    send(res, status, { error: e.message || 'Serverfehler' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Kasse läuft auf http://localhost:${PORT}`);
  console.log(`  Modus: ${live ? 'LIVE (SumUp)' : 'DEMO (keine echten Zahlungen)'} · Karte über ${db.settings.cardMode === 'switch' ? 'SumUp-App / Solo Lite' : 'Cloud API / Solo'}`);
  if (live && !hasSwitch)
    console.warn('  ⚠ SUMUP_AFFILIATE_KEY / SUMUP_APP_ID fehlen – beide Kartenwege brauchen sie.');
  if (live && hasSwitch && !hasApi)
    console.log('  Hinweis: Ohne SUMUP_API_KEY werden App-Zahlungen nicht bei SumUp gegengeprüft.');
  if (live && hasApi && db.settings.cardMode === 'cloud' && !env.PUBLIC_URL)
    console.log('  Hinweis: Ohne PUBLIC_URL kein Webhook – Zahlungsstatus wird per API-Abfrage ermittelt.');
  if (!PIN) console.log('  Hinweis: Kein POS_PIN gesetzt – jeder im Netzwerk kann die Kasse bedienen.');
  console.log('');
});
