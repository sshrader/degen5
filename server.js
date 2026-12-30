'use strict';
// NIGHTJAR: a numbers-station receiver at /, a public launcher at /launch, and the admin launcher behind /admin.
// Every launch call, and the private RPC proxy, need ADMIN_TOKEN. The admin signs everything in their own wallet.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const chain = require('./chain');
const live = require('./live');
const antennasLib = require('./antennas');
const xposts = require('./xposts');
const campaign = require('./campaign');
const sigLib = require('./signals');
const visitorsLib = require('./visitors');
const card = require('./card');
const lore = require('./lore');
const storyLib = require('./story');
const fairness = require('./fairness');
const conductLib = require('./conduct');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const META_DIR = path.join(DATA_DIR, 'meta');
const IMG_DIR = path.join(DATA_DIR, 'images');
fs.mkdirSync(META_DIR, { recursive: true }); fs.mkdirSync(IMG_DIR, { recursive: true });
const PUBLIC = path.join(__dirname, 'public');
const LAUNCH_JS = path.join(__dirname, 'dist', 'launch.js');

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{60,100}$/;
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const CHALLENGE_TTL = 5 * 60 * 1000;
const HOLD_TTL = 15 * 60 * 1000;
// Raydium's own platform config, used until PLATFORM_ID is set (create it on /admin).
const RAYDIUM_PLATFORM = { mainnet: '4Bu96XjU84XjPDSpveTVf6LYGCkfW5FK7SNkREWcEfV4', devnet: '2Jx4KTDrVSdWNazuGpcA8n3ZLTRGGBDxAWhuKe2Xcj2a' };
const RETRY_MS = Number(process.env.LAUNCH_RETRY_MS) || 1500;
const DEFAULT_FEE_WALLET = 'C8BdBLW1GdnCR86nSpcfRMbshvHqwKq9qSTTdSn71AeV';

const env = (k) => String(process.env[k] || '').trim();
const b58env = (k) => (B58_RE.test(env(k)) ? env(k) : '');
function pumpShare() {
  const wallet = env('PLATFORM_WALLET') || DEFAULT_FEE_WALLET, raw = env('PUMP_PLATFORM_BPS');
  if (!B58_RE.test(wallet)) return null;
  const bps = /^\d+$/.test(raw) ? Number(raw) : 100;
  return { wallet, bps: Math.max(1, Math.min(1000, bps)) };
}
// Read on each request, so settings can change in Railway without a code edit. Devnet unless CLUSTER=mainnet.
const cfg = () => ({
  cluster: env('CLUSTER') === 'mainnet' ? 'mainnet' : 'devnet',
  rpc: env('RPC_URL'),
  // On devnet, DEVNET_PLATFORM_ID (if set) wins, so one service can hold both the devnet and the mainnet platform.
  platformId: (env('CLUSTER') !== 'mainnet' && b58env('DEVNET_PLATFORM_ID')) || b58env('PLATFORM_ID'),
  tokenCa: b58env('TOKEN_CA'),
  founderWallet: b58env('FOUNDER_WALLET'),
  tokenSymbol: env('TOKEN_SYMBOL').replace(/^\$/, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 10),
  maxBuy: env('CLUSTER') === 'mainnet' ? 10 : 5,
  pump: pumpShare(),
});
const devnetRpc = () => (/^https?:\/\//.test(env('DEVNET_RPC_URL')) ? env('DEVNET_RPC_URL') : '');
const rpcUrl = (c) => (c.cluster === 'devnet' ? devnetRpc() || 'https://api.devnet.solana.com' : /^https?:\/\//.test(c.rpc) ? c.rpc : 'https://api.mainnet-beta.solana.com');
const platformFor = (c) => c.platformId || RAYDIUM_PLATFORM[c.cluster];
const venueOf = (r) => (r.venue === 'pump' ? 'pump' : 'launchlab');
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function b58decode(str) {
  const bytes = [];
  for (const ch of str) {
    const v = B58.indexOf(ch);
    if (v < 0) throw new Error('Invalid base58.');
    let carry = v;
    for (let j = 0; j < bytes.length; j++) { carry += bytes[j] * 58; bytes[j] = carry & 0xff; carry >>= 8; }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const ch of str) { if (ch === '1') bytes.push(0); else break; }
  return Buffer.from(bytes.reverse());
}
function verifySignature(wallet, message, sigB64) {
  try {
    const pub = b58decode(wallet), sig = Buffer.from(String(sigB64), 'base64');
    if (pub.length !== 32 || sig.length !== 64) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI, pub]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(message, 'utf8'), key, sig);
  } catch (e) { return false; }
}

// ---- requests ----
const hits = new Map();
function limited(key, max, peek) {
  const now = Date.now(), recent = (hits.get(key) || []).filter((t) => now - t < 3600 * 1000);
  if (recent.length >= max || peek) { hits.set(key, recent); return recent.length >= max; }
  recent.push(now); hits.set(key, recent);
  return false;
}
// Railway puts the real client last in X-Forwarded-For; earlier entries can be forged.
function clientIp(req) {
  const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] || req.socket.remoteAddress || 'unknown';
}
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
function send(res, status, body, headers) {
  const isStr = typeof body === 'string';
  res.writeHead(status, Object.assign({ 'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' }, BASE_HEADERS, headers || {}));
  res.end(isStr ? body : JSON.stringify(body));
}
function readBody(req, max) {
  const limit = max || 4096;
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('Request is too large.'), { status: 413 })); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function jsonBody(req, res, max) {
  try { const j = JSON.parse(await readBody(req, max)); if (j && typeof j === 'object' && !Array.isArray(j)) return j; }
  catch (e) { if (e.status) { send(res, e.status, { error: e.message }); return undefined; } }
  send(res, 400, { error: 'Body must be a JSON object.' });
  return undefined;
}
function baseUrl(req) {
  if (env('PUBLIC_URL')) return env('PUBLIC_URL').replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  return proto + '://' + req.headers.host;
}

// ---- admin token ----
// Sent as X-Admin-Token. Compared as hashes in constant time. Twenty wrong tries in an hour lock that address out.
// ADMIN_OPEN=1 lets any non-empty password into /admin (for testing). Anyone who finds /admin can then post Morse,
// list or remove coins and use the RPC proxy; launches still need the wallet's approval. Remove it to lock /admin again.
const adminOpen = () => /^(1|true|yes|on)$/i.test(env('ADMIN_OPEN'));
function adminOk(req) {
  if (adminOpen()) return String(req.headers['x-admin-token'] || '').trim().length > 0;
  const token = env('ADMIN_TOKEN');
  if (!token) return false;
  const a = crypto.createHash('sha256').update(String(req.headers['x-admin-token'] || '').trim()).digest();
  const b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
}
function guardAdmin(req, res) {
  if (!env('ADMIN_TOKEN') && !adminOpen()) { send(res, 503, { error: 'The launcher is off. Set ADMIN_TOKEN on the server.' }); return false; }
  const key = 'adminfail:' + clientIp(req);
  if (limited(key, 20, true)) { send(res, 429, { error: 'Too many wrong tokens. Wait an hour.' }); return false; }
  if (!adminOk(req)) { limited(key, 20); send(res, 401, { error: 'Wrong admin token.' }); return false; }
  return true;
}

// ---- the launch book: listed coins and open launch sessions, one file per network ----
// Coins launched by visitors from /launch go in their own book, so they never take over the NIGHTJAR story.
const bookFile = (c, pub) => path.join(DATA_DIR, (pub ? 'public-' : 'launches-') + c.cluster + '.json');
function loadBook(c, pub) {
  let d; try { d = JSON.parse(fs.readFileSync(bookFile(c, pub), 'utf8')); } catch (e) { d = {}; }
  d.launched = d.launched || {}; d.holds = d.holds || {};
  const now = Date.now();
  for (const k of Object.keys(d.holds)) if (d.holds[k].until < now) delete d.holds[k];
  return d;
}
function saveBook(c, d, pub) { const f = bookFile(c, pub); fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); }
const nextId = (d) => String(Object.keys(d.launched).reduce((m, k) => Math.max(m, Number(k) || 0), 0) + 1);

// ---- live coin feed ----
async function rpc(method, params, tries = 3) {
  const url = rpcUrl(cfg());
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(12000) });
      if (r.status === 429 || r.status >= 500) { last = new Error('RPC ' + r.status); await new Promise((ok) => setTimeout(ok, 500 * (i + 1))); continue; }
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'RPC error');
      return j.result;
    } catch (e) { last = e; await new Promise((ok) => setTimeout(ok, 500 * (i + 1))); }
  }
  throw last || new Error('RPC failed');
}
async function fetchJson(u) {
  const r = await fetch(u, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(u.split('/')[2] + ' ' + r.status);
  return r.json();
}
// SOL in US dollars, from the first free source that answers. Cached for a minute.
let SOL_USD = { at: 0, v: null };
async function solUsd() {
  if (SOL_USD.v && Date.now() - SOL_USD.at < 60000) return SOL_USD.v;
  const tries = [
    async () => +(await fetchJson('https://api.coinbase.com/v2/prices/SOL-USD/spot')).data.amount,
    async () => +(await fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd')).solana.usd,
    async () => +(await fetchJson('https://api.binance.us/api/v3/ticker/price?symbol=SOLUSDT')).price,
  ];
  for (const t of tries) { try { const v = await t(); if (v > 0) { SOL_USD = { at: Date.now(), v }; return v; } } catch (e) { /* next source */ } }
  SOL_USD.at = Date.now() - 45000;
  return SOL_USD.v;
}
const feed = live.makeFeed({ rpc, cluster: () => cfg().cluster, rpcUrl: () => rpcUrl(cfg()), solUsd, fetchJson });
const oldest = (d) => Object.values(d.launched).sort((x, y) => x.at - y.at)[0] || null;
// The founder is the station's coin: TOKEN_CA, else the first coin FOUNDER_WALLET launched, else the first coin launched from /admin. Every coin launched on the pad
// after it (from /admin or /launch) raises an antenna. Coins launched before the founder are not part of the array.
function roster() {
  if (teaserOn()) return { founder: null, antennas: [] }; // teaser: no coins on the station yet
  const c = cfg(), adm = loadBook(c), pub = loadBook(c, true), seen = new Set(), all = [];
  Object.values(adm.launched).map((l) => Object.assign({ from: 'admin' }, l)).concat(Object.values(pub.launched).map((l) => Object.assign({ from: 'public' }, l)))
    .sort((x, y) => x.at - y.at).forEach((l) => { if (l.mint && !seen.has(l.mint)) { seen.add(l.mint); all.push(l); } });
  let founder = null;
  if (c.tokenCa) { const rec = all.find((l) => l.mint === c.tokenCa); founder = Object.assign({ at: 0 }, rec || { mint: c.tokenCa, name: '' }); if (c.tokenSymbol) founder.symbol = c.tokenSymbol; }
  // FOUNDER_WALLET: the first coin that wallet launches on the pad (from /admin or /launch) is the founder.
  else if (c.founderWallet) founder = all.find((l) => l.wallet === c.founderWallet) || null;
  else founder = all.find((l) => l.from === 'admin') || null;
  const antennas = founder ? all.filter((l) => l.mint !== founder.mint && l.at >= (founder.at || 0)) : [];
  return { founder, antennas };
}
const array = antennasLib.makeArray({ newFeed: () => live.makeFeed({ rpc, cluster: () => cfg().cluster, rpcUrl: () => rpcUrl(cfg()), solUsd, fetchJson }), roster, quiet: process.env.NODE_ENV === 'test' });
// The coin the terminal shows: the founder (TOKEN_CA, else FOUNDER_WALLET's first coin, else the first coin from /admin).
function currentCoin() {
  const c = cfg(), f = roster().founder;
  if (!f) return null;
  const rec = f.venue ? f : null;
  return { mint: f.mint, symbol: c.tokenCa && c.tokenSymbol ? c.tokenSymbol : f.symbol || '', name: f.name || '', dev: f.wallet || '', venue: rec ? venueOf(rec) : null };
}
// ---- the NIGHTJAR decode: story levels driven by the coin's real progress ----
// The highest level reached is saved per network and coin, so logs stay open if the price falls back.
const breachFile = (c) => path.join(DATA_DIR, 'breach-' + c.cluster + '.json');
function loadBreach(c, mint) {
  let b; try { b = JSON.parse(fs.readFileSync(breachFile(c), 'utf8')); } catch (e) { b = null; }
  return b && b.mint === mint ? b : { mint, level: 0, at: { 0: Date.now() } };
}
function saveBreach(c, b) { const f = breachFile(c); fs.writeFileSync(f + '.tmp', JSON.stringify(b)); fs.renameSync(f + '.tmp', f); }
// BREACH_LEVEL opens levels by hand (0 to 9), for previews or tests. It never closes a level.
const forcedLevel = () => { const n = parseInt(env('BREACH_LEVEL'), 10); return n >= 0 && n <= 9 ? n : 0; };
function breachLevel(snap) {
  const c = cfg();
  if (!snap || !snap.coin) return { level: Math.min(forcedLevel(), 0), at: { 0: Date.now() } };
  const b = loadBreach(c, snap.coin.mint), want = Math.max(lore.levelNow(snap), forcedLevel());
  if (want > b.level) {
    for (let i = b.level + 1; i <= want; i++) b.at[i] = Date.now();
    b.level = want; saveBreach(c, b);
    console.log('NIGHTJAR decode level ' + want + ' reached for ' + snap.coin.mint);
  }
  return b;
}
const OP_FILE = path.join(DATA_DIR, 'operators.json');
const operatorCount = () => { try { return JSON.parse(fs.readFileSync(OP_FILE, 'utf8')).count || 0; } catch (e) { return 0; } };
// A new visitor's operator number. The browser keeps it, so a visitor counts once.
function newOperator(req, res) {
  if (limited('op:' + clientIp(req), 10)) return send(res, 200, { n: operatorCount() || 1 });
  const n = operatorCount() + 1;
  fs.writeFileSync(OP_FILE + '.tmp', JSON.stringify({ count: n })); fs.renameSync(OP_FILE + '.tmp', OP_FILE);
  send(res, 200, { n });
}
let LAST_SNAP = null;
async function liveSnap() {
  const snap = await feed.get(currentCoin());
  const b = breachLevel(snap);
  snap.breach = Object.assign(lore.breachOf(snap, b.level), { operators: operatorCount(), nodes: snap.holders ? snap.holders.count : null, nextPct: Math.round(lore.towardNext(b.level, snap) * 100) });
  LAST_SNAP = snap;
  return { snap, b };
}
// ---- Signal stream: open receivers keep one Server-Sent Events connection, so a Morse message, an interruption or
// Broadcast now reaches them at once instead of at their next poll. Only "check now" pings go down it; the content
// itself still comes from /api/live. Polling carries on as the fallback if the stream drops. ----
const streams = new Set(), streamIps = new Map();
function signalStream(req, res) {
  const ip = clientIp(req), n = streamIps.get(ip) || 0;
  if (n >= 8 || streams.size >= 5000) return send(res, 429, { error: 'Too many open streams.' });
  streamIps.set(ip, n + 1);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 5000\n\n');
  streams.add(res);
  const beat = setInterval(() => { try { res.write(': beat\n\n'); } catch (e) { /* closed */ } }, 25000);
  req.on('close', () => { clearInterval(beat); streams.delete(res); const m = (streamIps.get(ip) || 1) - 1; if (m > 0) streamIps.set(ip, m); else streamIps.delete(ip); });
}
function signal(kind) {
  const line = 'event: signal\ndata: ' + JSON.stringify({ kind, at: Date.now() }) + '\n\n';
  for (const r of streams) { try { r.write(line); } catch (e) { streams.delete(r); } }
}

// ---- Morse: a message the admin keys out through NIGHTJAR. Every open receiver plays it once, at once. ----
// Letters, digits, spaces and the usual Morse punctuation only, up to 120 characters. Kept per network in DATA_DIR.
const MORSE_OK = /^[A-Z0-9 .,?'!\/()&:;=+\-_"$@]{1,120}$/;
const morseFile = (c) => path.join(DATA_DIR, 'morse-' + c.cluster + '.json');
function loadMorse(c) { try { const m = JSON.parse(fs.readFileSync(morseFile(c), 'utf8')); return m && m.text ? m : null; } catch (e) { return null; } }
async function adminMorse(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 4096); if (!body) return;
  const c = cfg();
  const text = String(body.text || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const prev = loadMorse(c), id = Math.max((prev && prev.id ? prev.id : 0) + 1, Date.now());
  if (!text) { try { fs.unlinkSync(morseFile(c)); } catch (e) { /* nothing to clear */ } return send(res, 200, { ok: true, cleared: true }); }
  if (!MORSE_OK.test(text)) return send(res, 400, { error: 'Use letters, numbers, spaces and . , ? \' ! / ( ) & : ; = + - _ " $ @ only, up to 120 characters.' });
  const m = { id, text, at: Date.now() };
  fs.writeFileSync(morseFile(c), JSON.stringify(m));
  console.log('Morse #' + id + ' keyed: ' + text);
  signal('morse');
  send(res, 200, Object.assign({ ok: true }, m));
}
// ---- Interruptions: the station cuts in with a test pattern, a tone and a spoken crawl. The admin can send one;
// the page also makes its own on big moments (unless AUTO_INTERRUPTS=off). Same rules as Morse: played once per id. ----
const INTERRUPT_OK = /^[\x20-\x7E]{1,200}$/;
const interruptFile = (c) => path.join(DATA_DIR, 'interrupt-' + c.cluster + '.json');
function loadInterrupt(c) { try { const m = JSON.parse(fs.readFileSync(interruptFile(c), 'utf8')); return m && m.text ? m : null; } catch (e) { return null; } }
async function adminInterrupt(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 4096); if (!body) return;
  const c = cfg(), text = String(body.text || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const prev = loadInterrupt(c), id = Math.max((prev && prev.id ? prev.id : 0) + 1, Date.now());
  if (!text) { try { fs.unlinkSync(interruptFile(c)); } catch (e) { /* nothing to clear */ } return send(res, 200, { ok: true, cleared: true }); }
  if (!INTERRUPT_OK.test(text) || /[<>]/.test(text)) return send(res, 400, { error: 'Plain text only (no < or >), up to 200 characters.' });
  const m = { id, text, at: Date.now() };
  fs.writeFileSync(interruptFile(c), JSON.stringify(m));
  console.log('Interruption #' + id + ': ' + text);
  signal('interrupt');
  send(res, 200, Object.assign({ ok: true }, m));
}
// Age on the server's clock, so a visitor whose clock is off still gets a fresh message.
function aged(m) { return m && m.at ? Object.assign({}, m, { age: Math.max(0, Date.now() - m.at) }) : m; }
// ---- Broadcast now: the admin makes every open receiver play the broadcast at once (played once per id, for 10 minutes). ----
// ---- Damaged recordings: the admin plays one tape for every open receiver. The server picks it, so everyone hears the same one.
const TAPE_COUNT = (() => { try { return JSON.parse(fs.readFileSync(path.join(PUBLIC, 'tapes', 'index.json'), 'utf8')).length; } catch (e) { return 0; } })();
const recFile = (c) => path.join(DATA_DIR, 'recording-' + c.cluster + '.json');
function loadRec(c) { try { return JSON.parse(fs.readFileSync(recFile(c), 'utf8')); } catch (e) { return null; } }
async function adminRec(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  if (!TAPE_COUNT) return send(res, 400, { error: 'No recordings on this server.' });
  let n = body.n == null || body.n === '' ? Math.floor(Math.random() * TAPE_COUNT) + 1 : Number(body.n);
  if (!Number.isInteger(n) || n < 1 || n > TAPE_COUNT) return send(res, 400, { error: 'Pick a tape from 1 to ' + TAPE_COUNT + '.' });
  const c = cfg(), prev = loadRec(c), m = { id: Math.max((prev && prev.id ? prev.id : 0) + 1, Date.now()), n, at: Date.now() };
  fs.writeFileSync(recFile(c), JSON.stringify(m));
  console.log('Recording now #' + m.id + ', tape ' + n);
  signal('recording');
  send(res, 200, Object.assign({ ok: true }, m));
}
// ---- The launch campaign: posts for X on the countdown (see campaign.js).
const campFile = (c) => path.join(DATA_DIR, 'campaign-' + c.cluster + '.json');
function loadCamp(c) { try { return JSON.parse(fs.readFileSync(campFile(c), 'utf8')); } catch (e) { return null; } }
function saveCamp(c, d) { fs.writeFileSync(campFile(c), JSON.stringify(d)); }
const campCtx = () => ({ coin: currentCoin(), tapes: (() => { try { return JSON.parse(fs.readFileSync(path.join(PUBLIC, 'tapes', 'index.json'), 'utf8')); } catch (e) { return []; } })() });
function campView(c) {
  const d = loadCamp(c); if (!d) return null;
  const ctx = campCtx(); d.posts.forEach((p) => { if (p.status === 'pending') campaign.refresh(p, ctx); });
  return d;
}
async function adminCamp(req, res) {
  if (!guardAdmin(req, res)) return;
  send(res, 200, { ok: true, campaign: campView(cfg()), xReady: !!campaign.xKeys(process.env), now: Date.now(), url: baseUrl(req) });
}
async function adminCampEdit(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 8192); if (!body) return;
  const c = cfg(), d = loadCamp(c); if (!d) return send(res, 400, { error: 'No campaign. Start pre-launch first.' });
  if (body.auto != null) d.auto = !!body.auto;
  if (body.key) {
    const p = d.posts.find((x) => x.key === body.key); if (!p) return send(res, 404, { error: 'No such post.' });
    if (typeof body.text === 'string') { p.text = body.text.slice(0, 1000); p.edited = true; }
    if (body.link != null) p.link = !!body.link;
    if (['posted', 'pending', 'skipped'].includes(body.status)) { p.status = body.status; if (body.status === 'posted') { p.postedAt = Date.now(); p.by = 'hand'; } else { delete p.error; } }
  }
  saveCamp(c, d); send(res, 200, { ok: true, campaign: campView(c) });
}
// Post one now through the X API (keys required). Also used by the scheduler.
async function sendCampPost(c, d, p) {
  const ctx = campCtx(); campaign.refresh(p, ctx);
  p.status = 'sending'; saveCamp(c, d);
  try { p.tweetId = await campaign.postToX(p.text + (p.link ? '\n\n' + (process.env.PUBLIC_URL || '').replace(/\/$/, '') : ''), process.env); p.status = 'posted'; p.postedAt = Date.now(); p.by = 'auto'; delete p.error; console.log('Posted to X: ' + p.key + ' (' + p.tweetId + ')'); }
  catch (e) { p.status = 'failed'; p.error = e.message; console.error('X post ' + p.key + ' failed: ' + e.message); }
  saveCamp(c, d);
}
async function adminCampSend(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  if (!campaign.xKeys(process.env)) return send(res, 400, { error: 'Set X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN and X_ACCESS_SECRET in Railway to post from here.' });
  const c = cfg(), d = loadCamp(c), p = d && d.posts.find((x) => x.key === body.key);
  if (!p) return send(res, 404, { error: 'No such post.' });
  if (p.status === 'posted' || p.status === 'sending') return send(res, 400, { error: 'Already ' + p.status + '.' });
  await sendCampPost(c, d, p);
  send(res, p.status === 'posted' ? 200 : 502, { ok: p.status === 'posted', error: p.error, campaign: campView(c) });
}
// Auto-post: every 20 seconds, send the next post that is due. A post more than 20 minutes late is skipped as missed
// (say the server was down), so a restart never dumps a backlog. The go-live post waits up to 45 minutes for the founder.
let campBusy = false;
async function campTick() {
  if (campBusy || !campaign.xKeys(process.env)) return;
  const c = cfg(), d = loadCamp(c); if (!d || !d.auto) return;
  const now = Date.now(), p = d.posts.find((x) => x.status === 'pending' && x.at <= now); if (!p) return;
  const late = now - p.at;
  if (p.key === 't-0' && !currentCoin() && late < 45 * 60000) return;
  if (late > (p.key === 't-0' ? 45 : 20) * 60000) { p.status = 'missed'; saveCamp(c, d); return; }
  campBusy = true; try { await sendCampPost(c, d, p); } finally { campBusy = false; }
}
setInterval(() => { campTick().catch((e) => console.error('campaign:', e.message)); }, Number(process.env.CAMPAIGN_TICK_MS) || 20000).unref();

// ---- Teaser mode (PRELAUNCH=true): the station is on air but shows no coins and no launch pad, so people can find it
// and follow it before launch. Start the countdown in /admin when ready: at go-live the teaser lifts by itself.
// It runs while PRELAUNCH=true is set or a teaser started on /admin is running (until it is ended, or for 12, 24 or 48
// hours), and ends at go-live: a countdown that reaches go-live after the teaser began lifts it.
const teaserSet = () => ['true', '1', 'on', 'yes'].includes(env('PRELAUNCH').toLowerCase());
const teaserFile = (c) => path.join(DATA_DIR, 'teaser-' + c.cluster + '.json');
function loadTeaser(c) { try { const t = JSON.parse(fs.readFileSync(teaserFile(c), 'utf8')); return t && t.since && (!t.until || t.until > Date.now()) ? t : null; } catch (e) { return null; } }
function teaserStatus() {
  const c = cfg(), t = loadTeaser(c), set = teaserSet();
  if (!set && !t) return { state: 'off' };
  const p = loadPre(c), since = t ? t.since : 0;
  if (p && Date.now() >= p.until && p.until >= since) return { state: 'lifted', at: p.until, env: set, admin: t };
  return { state: 'on', env: set, admin: t };
}
function teaserOn() { return teaserStatus().state === 'on'; }
async function adminTeaser(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  const c = cfg();
  if (body.end) { try { fs.unlinkSync(teaserFile(c)); } catch (e) { /* none */ } }
  else {
    const hours = body.hours == null || body.hours === '' ? 0 : Number(body.hours);
    if (![0, 12, 24, 48].includes(hours)) return send(res, 400, { error: 'Pick until I end it, 12, 24 or 48 hours.' });
    fs.writeFileSync(teaserFile(c), JSON.stringify({ since: Date.now(), until: hours ? Date.now() + hours * 3600000 : null }));
  }
  signal('prelaunch');
  send(res, 200, { ok: true, teaserStatus: teaserStatus() });
}

// ---- Pre-launch: until the go-live time, every open receiver plays damaged recordings more often and counts down.
const preFile = (c) => path.join(DATA_DIR, 'prelaunch-' + c.cluster + '.json');
function loadPre(c) { try { const p = JSON.parse(fs.readFileSync(preFile(c), 'utf8')); return p && p.until ? p : null; } catch (e) { return null; } }
// What receivers get: the time left on the server's clock, so a visitor's clock can't skew the countdown.
function preState(c) { const p = loadPre(c); if (!p) return null; const left = p.until - Date.now(); return left > -60000 ? { until: p.until, every: p.every, left, test: !!p.test } : null; }
async function adminPre(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  const c = cfg();
  if (body.clear) { try { fs.unlinkSync(preFile(c)); } catch (e) { /* none */ } try { fs.unlinkSync(campFile(c)); } catch (e) { /* none */ } signal('prelaunch'); return send(res, 200, { ok: true, prelaunch: null }); }
  const until = typeof body.until === 'number' ? body.until : Date.parse(body.until);
  const every = [1, 2, 3, 5].includes(Number(body.every)) ? Number(body.every) : 0;
  if (!Number.isFinite(until) || until < Date.now() + 60000 || until > Date.now() + 30 * 86400000) return send(res, 400, { error: 'Pick a go-live time between 1 minute and 30 days from now.' });
  if (!every) return send(res, 400, { error: 'Pick how often: 1, 2, 3 or 5 minutes.' });
  fs.writeFileSync(preFile(c), JSON.stringify({ until, every, test: !!body.test }));
  // A new go-live time gets a fresh campaign of posts for X; the auto-post switch carries over.
  const old = loadCamp(c);
  if (body.test) { try { fs.unlinkSync(campFile(c)); } catch (e) { /* none */ } }
  else if (!old || old.until !== until) saveCamp(c, { until, created: Date.now(), auto: old ? !!old.auto : false, posts: campaign.build(until, Date.now(), campCtx()) });
  console.log('Pre-launch until ' + new Date(until).toISOString() + ', every ' + every + ' min');
  signal('prelaunch');
  send(res, 200, { ok: true, prelaunch: preState(c) });
}
// ---- /admin/xpost: ready-made posts for X, opened in X's own compose window. Which ones were posted is kept here.
const xpostedFile = (c) => path.join(DATA_DIR, 'xposted-' + c.cluster + '.json');
function loadXposted(c) { try { return JSON.parse(fs.readFileSync(xpostedFile(c), 'utf8')) || {}; } catch (e) { return {}; } }
const TAPES_INDEX = (() => { try { return JSON.parse(fs.readFileSync(path.join(PUBLIC, 'tapes', 'index.json'), 'utf8')); } catch (e) { return []; } })();
async function adminXposts(req, res) {
  if (!guardAdmin(req, res)) return;
  const c = cfg(), f = features(), snap = (await liveSnap()).snap;
  const posts = xposts.buildPosts({ coin: currentCoin(), snap, morse: loadMorse(c), interrupt: loadInterrupt(c), tapes: TAPES_INDEX, array: f.antennas ? array.state(snap) : null, prelaunch: preState(c) });
  send(res, 200, { ok: true, posts, posted: loadXposted(c), url: baseUrl(req) });
}
async function adminXposted(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  const id = typeof body.id === 'string' ? body.id.slice(0, 120) : '';
  if (!id) return send(res, 400, { error: 'Missing post id.' });
  const c = cfg(), d = loadXposted(c);
  if (body.posted === false) delete d[id]; else d[id] = Date.now();
  const keys = Object.keys(d); if (keys.length > 2000) keys.sort((a, b) => d[a] - d[b]).slice(0, keys.length - 2000).forEach((k) => delete d[k]);
  fs.writeFileSync(xpostedFile(c), JSON.stringify(d));
  send(res, 200, { ok: true, posted: d });
}
const bcastFile = (c) => path.join(DATA_DIR, 'bcast-' + c.cluster + '.json');
function loadBcast(c) { try { return JSON.parse(fs.readFileSync(bcastFile(c), 'utf8')); } catch (e) { return null; } }
function adminBcast(req, res) {
  if (!guardAdmin(req, res)) return;
  const c = cfg(), prev = loadBcast(c), m = { id: Math.max((prev && prev.id ? prev.id : 0) + 1, Date.now()), at: Date.now() };
  fs.writeFileSync(bcastFile(c), JSON.stringify(m));
  console.log('Broadcast now #' + m.id);
  signal('broadcast');
  send(res, 200, Object.assign({ ok: true }, m));
}
// ---- Background transmissions: switched on from /admin; each open receiver then plays a random short transmission
// every few minutes between broadcasts. Saved per network; BACKGROUND=off in Railway overrides it. ----
const airFile = (c) => path.join(DATA_DIR, 'airplay-' + c.cluster + '.json');
function loadAir(c) { try { const a = JSON.parse(fs.readFileSync(airFile(c), 'utf8')); return { on: !!a.on, every: a.every }; } catch (e) { return { on: false, every: 5 }; } }
async function adminAir(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  const every = Number(body.every);
  if (![2, 5, 10, 15, 30].includes(every)) return send(res, 400, { error: 'Choose every 2, 5, 10, 15 or 30 minutes.' });
  const a = { on: !!body.on, every, at: Date.now() };
  fs.writeFileSync(airFile(cfg()), JSON.stringify(a));
  console.log('Background transmissions ' + (a.on ? 'on, every ~' + every + ' min' : 'off'));
  signal('airplay');
  send(res, 200, Object.assign({ ok: true }, a));
}
// Each extra is on unless its variable is set to off, so any of them can be switched off in Railway without a code change.
const featureOn = (k) => !/^(0|off|false|no)$/i.test(env(k));
const features = () => ({ signals: featureOn('SIGNALS'), recordings: featureOn('RECORDINGS'), antennas: featureOn('ANTENNAS'), background: featureOn('BACKGROUND'), listeners: featureOn('LISTENERS'), ambient: featureOn('AMBIENT'), autoInterrupts: featureOn('AUTO_INTERRUPTS'), interrupts: featureOn('INTERRUPTS'), clips: featureOn('CLIPS'), voice: featureOn('VOICE'), sound: featureOn('SOUND'), broadcast: featureOn('BROADCAST'), morse: featureOn('MORSE') });
// Listening now: each open tab sends a random id with its poll; tabs seen in the last 45 seconds are counted.
// Nothing about the visitor is kept beyond that id and the time.
const listeners = new Map();
function listening(req) {
  const id = new URL(req.url, 'http://x').searchParams.get('r') || '', now = Date.now();
  if (/^[a-f0-9]{8,32}$/.test(id)) { if (listeners.size < 50000 || listeners.has(id)) listeners.set(id, now); }
  let n = 0;
  for (const [k, t] of listeners) { if (now - t > 45000) listeners.delete(k); else n++; }
  return n;
}
async function liveApi(req, res) {
  if (limited('live:' + clientIp(req), 1500)) return send(res, 429, { error: 'Too many requests.' });
  const nowListening = listening(req);
  { const q = new URL(req.url, 'http://x').searchParams; visitors.seen(q.get('v'), q.get('view') === '1'); }
  try { const c = cfg(), f = features(), snap = (await liveSnap()).snap; if (f.antennas) array.view(); send(res, 200, Object.assign({}, snap, { array: f.antennas ? Object.assign(array.state(snap), { pending: c.tokenSymbol || 'NIGHTJAR' }) : null, morse: aged(f.morse ? loadMorse(c) : null), interrupt: aged(f.interrupts ? loadInterrupt(c) : null), features: f, listening: f.listeners ? nowListening : null, bcastNow: aged(f.broadcast ? loadBcast(c) : null), recording: aged(f.recordings ? loadRec(c) : null), prelaunch: f.recordings ? preState(c) : null, teaser: teaserOn(), relay: f.signals ? aged(loadRelays(c).list[0] || null) : null, airplay: f.background ? loadAir(c) : { on: false, every: 5 }, world: world(snap, f.antennas ? array.state(snap) : null) })); eventsKick(); } catch (e) { console.error(e); send(res, 200, { ok: false, coin: null, breach: lore.breachOf(null, 0) }); }
}
async function logsApi(req, res) {
  if (limited('live:' + clientIp(req), 1500)) return send(res, 429, { error: 'Too many requests.' });
  let level = 0, at = null, tease = null;
  try { const r = await liveSnap(); level = r.b.level; at = r.b.at; tease = lore.teaser(level, r.snap); } catch (e) { console.error(e); }
  send(res, 200, { level, logs: lore.logsFor(level, at, tease) });
}

// ---- share pages and link-preview images ----
const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const SHARE = {
  snipe: { min: 1, max: 2000000, big: (v) => v.toLocaleString('en-US'), line: (n) => n + ' strong signals caught' },
  mine: { min: 3, max: 8, big: (v) => '0'.repeat(v) + '\u2026', line: (n) => n + ' forced a page' },
  freq: { min: 6911, max: 7043, big: (v) => (v / 1000).toFixed(3) + ' MHz', line: (n) => n + ' is listening' },
  code: { min: 17000, max: 40000, big: () => 'DECODED', line: (n, v) => n + ' broke night ' + Number(v).toLocaleString('en-US') },
};
function shareOf(game, v, name) {
  const g = SHARE[game], n = Number(v);
  if (!g || !Number.isInteger(n) || n < g.min || n > g.max) return null;
  const who = /^[A-Za-z0-9_-]{2,12}$/.test(name || '') ? name : 'anon';
  return { game, v: n, who, big: g.big(n), line: g.line(who, n) };
}
const imgCache = new Map();
function cachedPng(key, make) {
  let b = imgCache.get(key);
  if (!b) { b = make(); imgCache.set(key, b); if (imgCache.size > 200) imgCache.delete(imgCache.keys().next().value); }
  return b;
}
function sendPng(res, buf) { res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=600', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' }); res.end(buf); }
const hostOf = (req) => baseUrl(req).replace(/^https?:\/\//, '');
function siteStatus(coin) {
  const br = LAST_SNAP && LAST_SNAP.breach && coin && LAST_SNAP.coin && LAST_SNAP.coin.mint === coin.mint ? LAST_SNAP.breach : null;
  return !br ? '' : br.stage === 'curve' ? Math.floor(br.cipher) + '% DECODED' : br.stage === 'done' ? 'SIGNED OFF' : 'PLAIN VOICE';
}
function siteImage(req, res) {
  const coin = currentCoin(), host = hostOf(req), status = siteStatus(coin);
  sendPng(res, cachedPng('site|' + host + '|' + (coin ? coin.mint + coin.symbol : '') + '|' + status, () => card.siteCard({ host, symbol: coin && coin.symbol, mint: coin && coin.mint, status })));
}
function shareImage(req, res, m) {
  const s = shareOf(m[1], m[2], m[3]); if (!s) return send(res, 404, 'Not found');
  const coin = currentCoin(), host = hostOf(req);
  sendPng(res, cachedPng([s.game, s.v, s.who, host, coin ? coin.symbol : ''].join('|'), () => card.scoreCard({ host, symbol: coin && coin.symbol, big: s.big, line: s.line })));
}
// A page crawlers read for the preview; people are sent on to the terminal.
function sharePage(req, res, m) {
  const s = shareOf(m[1], m[2], m[3]); if (!s) { res.writeHead(302, { Location: '/' }); return res.end(); }
  const base = baseUrl(req), img = base + '/og/' + s.game + '/' + s.v + '/' + s.who + '.png', title = s.line + ': ' + s.big;
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + esc(title) + '</title>'
    + '<meta property="og:type" content="website"><meta property="og:title" content="' + esc(title) + '"><meta property="og:description" content="NIGHTJAR has read numbers every night since 1977. Join the array.">'
    + '<meta property="og:image" content="' + esc(img) + '"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
    + '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + esc(title) + '"><meta name="twitter:image" content="' + esc(img) + '">'
    + '<meta http-equiv="refresh" content="0;url=/"><link rel="canonical" href="' + esc(base) + '/"></head><body style="background:#05060c;color:#ffb547;font-family:monospace">'
    + '<a href="/" style="color:#ffb547">Open the receiver</a></body></html>';
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' }, PAGE_HEADERS));
  res.end(html);
}

// ---- Antenna pages: one page per coin, /antenna/founder, /antenna/A-03 or /antenna/<mint> ----
function findAntenna(key) {
  const r = roster(); if (!r.founder) return null;
  const k = String(key || '');
  if (k === 'founder' || k === r.founder.mint) return { rec: r.founder, founder: true, id: 'founder', n: 0 };
  // By A-number (old links), mint, or ticker (the oldest coin with that ticker, if two share one).
  let i = r.antennas.findIndex((a) => a.mint === k);
  const m = /^A-(\d{1,4})$/i.exec(k);
  if (i < 0 && m) i = Number(m[1]) - 1;
  if (i < 0) { if (r.founder.symbol && r.founder.symbol.toUpperCase() === k.toUpperCase().replace(/^\$/, '')) return { rec: r.founder, founder: true, id: 'founder', n: 0 }; i = r.antennas.findIndex((a) => a.symbol && a.symbol.toUpperCase() === k.toUpperCase().replace(/^\$/, '')); }
  if (i < 0 || !r.antennas[i]) return null;
  return { rec: r.antennas[i], founder: false, id: 'A-' + String(i + 1).padStart(2, '0'), n: i + 1 };
}
// A short link for a coin's page: its ticker when no other coin on the array shares it, else its mint.
function slugOf(a) {
  if (a.founder) return 'founder';
  const r = roster(), s = (a.rec.symbol || '').toUpperCase();
  const clash = !/^[A-Z0-9]{1,12}$/.test(s) || /^A-?\d/.test(s) || [r.founder].concat(r.antennas).filter((x) => x && (x.symbol || '').toUpperCase() === s).length > 1;
  return clash ? a.rec.mint : s;
}
function freqOf(w) { let h = 2166136261; for (const ch of String(w)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } h >>>= 0; let f = 6.917 + (h % 997) / 997 * 0.12; if (Math.abs(f - 6.977) < 0.004) f += f < 6.977 ? -0.006 : 0.006; return f; }
async function antennaApi(req, res, key) {
  const a = findAntenna(key); if (!a) return send(res, 404, { error: 'No antenna by that name.' });
  const c = cfg(), f = features(), snap = (await liveSnap()).snap; if (f.antennas) array.view();
  const st = f.antennas ? array.state(snap) : null;
  const live = a.founder ? (st && st.founder) : (st && st.antennas.find((x) => x.mint === a.rec.mint));
  const rl = loadRelays(c), cool = c && rl.last[a.rec.mint] ? Math.max(0, rl.last[a.rec.mint] + SIGNAL_COOL - Date.now()) : 0;
  send(res, 200, {
    cluster: c.cluster, id: a.id, n: a.n, founder: a.founder, mint: a.rec.mint, symbol: a.rec.symbol || '', name: a.rec.name || '', img: a.rec.img || '', at: a.rec.at || null,
    venue: a.rec.venue || null, freq: +freqOf(a.rec.mint).toFixed(3), slug: slugOf(a),
    holders: live ? live.holders : null, mcapSol: live ? live.mcapSol : null, mcapUsd: live ? live.mcapUsd : null, progress: live ? live.progress : null, complete: live ? live.complete : null,
    gain: live && live.gain != null ? live.gain : null, trades: live && live.trades ? live.trades : (a.founder && snap && snap.trades ? snap.trades.slice(0, 6).map((t) => ({ side: t.side, sol: t.sol, at: t.at })) : []),
    array: st ? { count: st.count, gainDb: st.gainDb, founder: st.founder ? { symbol: st.founder.symbol, mint: st.founder.mint } : null } : null,
    signals: f.signals && !rl.muted[a.rec.mint], cooldownMs: cool, relays: rl.list.filter((x) => x.mint === a.rec.mint).slice(0, 8),
  });
}
function antennaPage(req, res, key) {
  const a = findAntenna(key);
  const base = baseUrl(req), sym = a && a.rec.symbol ? '$' + a.rec.symbol : '';
  const title = a ? (a.founder ? 'The NIGHTJAR founder' + (sym ? ' ' + sym : '') : (sym || 'A new coin') + ' raised an antenna') : 'NIGHTJAR antenna';
  const desc = a ? (a.founder ? 'The founder tower of the NIGHTJAR array, on 6.977 MHz.' : 'Relaying to NIGHTJAR on 6.977 MHz. Every coin launched on the pad raises an antenna.') : 'NIGHTJAR, 6.977 MHz.';
  const img = a ? base + '/og/antenna/' + a.rec.mint + '.png' : base + '/og.png';
  let html; try { html = fs.readFileSync(path.join(PUBLIC, 'antenna.html'), 'utf8'); } catch (e) { return send(res, 404, 'Not found'); }
  const head = '<title>' + esc(title) + '</title><meta name="description" content="' + esc(desc) + '">'
    + '<meta property="og:type" content="website"><meta property="og:title" content="' + esc(title) + '"><meta property="og:description" content="' + esc(desc) + '">'
    + '<meta property="og:image" content="' + esc(img) + '"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
    + '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + esc(title) + '"><meta name="twitter:description" content="' + esc(desc) + '"><meta name="twitter:image" content="' + esc(img) + '">';
  html = html.replace('<!--HEAD-->', head).replace('data-key=""', 'data-key="' + esc(key) + '"');
  res.writeHead(a ? 200 : 404, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }, PAGE_HEADERS));
  res.end(html);
}
function antennaImage(req, res, mint) {
  const a = findAntenna(mint); if (!a) return send(res, 404, 'Not found');
  const host = hostOf(req), founder = roster().founder;
  sendPng(res, cachedPng(['ant', mint, a.id, a.rec.symbol, host].join('|'), () => card.antennaCard({ host, id: a.founder ? 'FOUNDER' : a.id, symbol: a.rec.symbol, founderSymbol: founder && founder.symbol, founder: a.founder, freq: freqOf(a.rec.mint).toFixed(3) })));
}

// ---- Creator signals (see signals.js) ----
const SIGNAL_COOL = Number(process.env.SIGNAL_COOLDOWN_MS) || 30000;
const sigSecret = (() => { const f = path.join(DATA_DIR, 'signals-secret'); try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { const s = crypto.randomBytes(32).toString('hex'); try { fs.writeFileSync(f, s, { mode: 0o600 }); } catch (e2) { /* memory only */ } return s; } })();
const sig = sigLib.makeSignals({ secret: sigSecret, cooldownMs: SIGNAL_COOL });
const visitors = visitorsLib.makeVisitors({ file: path.join(DATA_DIR, 'visitors.json'), secret: sigSecret });
process.on('SIGTERM', () => { try { visitors.save(); } catch (e) { /* exiting */ } process.exit(0); });
function listeningNow() { const now = Date.now(); let n = 0; for (const t of listeners.values()) if (now - t <= 45000) n++; return n; }
async function adminVisitors(req, res) {
  if (!guardAdmin(req, res)) return;
  send(res, 200, Object.assign({ ok: true, now: listeningNow() }, visitors.stats()));
}
const relaysFile = (c) => path.join(DATA_DIR, 'relays-' + c.cluster + '.json');
function loadRelays(c) { try { const d = JSON.parse(fs.readFileSync(relaysFile(c), 'utf8')); return { list: d.list || [], muted: d.muted || {}, last: d.last || {} }; } catch (e) { return { list: [], muted: {}, last: {} }; } }
function saveRelays(c, d) { fs.writeFileSync(relaysFile(c), JSON.stringify(d)); }
// The creator: the wallet that launched the coin on the pad (for the founder, FOUNDER_WALLET also counts).
function creatorOf(a) { const c = cfg(); return [a.rec.wallet, a.founder ? c.founderWallet : null].filter(Boolean); }
async function antennaNonce(req, res, mint) {
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'No antenna for that coin.' });
  if (limited('nonce:' + clientIp(req), 60)) return send(res, 429, { error: 'Too many tries. Wait a while.' });
  const n = sig.nonce(mint);
  send(res, 200, { nonce: n, message: sigLib.message(hostOf(req), mint, n) });
}
async function antennaVerify(req, res, mint) {
  const body = await jsonBody(req, res, 2048); if (!body) return;
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'No antenna for that coin.' });
  const wallet = String(body.wallet || ''), n = String(body.nonce || '');
  if (!sig.takeNonce(n, mint)) return send(res, 400, { error: 'That sign-in expired. Try again.' });
  if (!sigLib.verifySig(wallet, sigLib.message(hostOf(req), mint, n), String(body.signature || ''))) return send(res, 400, { error: 'The signature didn\u2019t check out.' });
  if (!creatorOf(a).includes(wallet)) return send(res, 403, { error: 'This wallet didn\u2019t launch ' + (a.rec.symbol ? '$' + a.rec.symbol : 'this coin') + '. Only its creator can send signals from here.', creator: false });
  send(res, 200, { ok: true, token: sig.session(mint, wallet), creator: true });
}
async function antennaSignal(req, res, mint) {
  const body = await jsonBody(req, res, 2048); if (!body) return;
  const c = cfg(), f = features();
  if (!f.signals) return send(res, 403, { error: 'Creator signals are switched off on this station.' });
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'No antenna for that coin.' });
  const who = sig.checkSession(body.token, mint);
  if (!who || !creatorOf(a).includes(who.wallet)) return send(res, 401, { error: 'Connect the wallet that launched this coin first.' });
  const d = loadRelays(c);
  if (d.muted[mint]) return send(res, 403, { error: 'This antenna can\u2019t send signals right now.' });
  const left = (d.last[mint] || 0) + SIGNAL_COOL - Date.now();
  if (left > 0) return send(res, 429, { error: 'The tower is still relaying your last signal. Try again in ' + Math.ceil(left / 1000) + ' seconds.', cooldownMs: left });
  const t = sigLib.clean(body.text); if (t.error) return send(res, 400, { error: t.error });
  const r = { id: Math.max(d.list[0] ? d.list[0].id + 1 : 0, Date.now()), mint, antenna: a.id, symbol: a.rec.symbol || '', text: t.text, at: Date.now() };
  d.list.unshift(r); d.list = d.list.slice(0, 60); d.last[mint] = r.at; saveRelays(c, d);
  console.log('Signal from ' + (a.rec.symbol ? '$' + a.rec.symbol : a.id) + ' (' + mint + '): ' + r.text);
  signal('relay');
  send(res, 200, { ok: true, relay: r, cooldownMs: SIGNAL_COOL });
}
// Admin: see recent creator signals, take one down, or mute an antenna.
async function adminRelays(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 1024); if (!body) return;
  const c = cfg(), d = loadRelays(c);
  if (body.remove) { d.list = d.list.filter((x) => x.id !== Number(body.remove)); saveRelays(c, d); signal('relay'); }
  if (body.mute) { if (body.on === false) delete d.muted[body.mute]; else d.muted[body.mute] = Date.now(); saveRelays(c, d); }
  send(res, 200, { ok: true, list: d.list.slice(0, 30), muted: d.muted, on: features().signals });
}

// ---- The story engine: a brand, pre-written chapters with public hashes, fair random events, and holder consoles ----
// story/brand.json names the site and its events; story/chapters.json holds the chapters (see story.js).
const BRAND = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'story', 'brand.json'), 'utf8')); } catch (e) { return { name: 'NIGHTJAR', title: 'NIGHTJAR', node: 'node', events: ['surge'] }; } })();
const storyState = () => path.join(DATA_DIR, 'story-' + cfg().cluster + '.json');
const story = storyLib.makeStory({ file: path.join(__dirname, 'story', 'chapters.json'), stateFile: storyState, forced: () => { const n = parseInt(env('CHAPTERS_OPEN'), 10); return n > 0 ? n : 0; } });
const nodesNow = () => { const r = roster(); return r.founder ? [r.founder].concat(r.antennas) : []; };
const events = fairness.makeEvents({
  rpc, file: () => path.join(DATA_DIR, 'events-' + cfg().cluster + '.json'), kinds: BRAND.events || ['surge'],
  everyMs: (Number(env('EVENT_MINUTES')) || 15) * 60000, leadSlots: Number(env('EVENT_LEAD_SLOTS')) || 300, nodes: nodesNow, quiet: process.env.NODE_ENV === 'test',
});
let eventsAt = 0;
function eventsKick() { if (featureOn('EVENTS') && (BRAND.events || []).length && Date.now() - eventsAt > 15000) { eventsAt = Date.now(); events.tick(); } }
// How long a coin may go without a trade before its silence alarm runs out (DEADHAND), in minutes.
const silenceMs = () => (Number(env('SILENCE_MINUTES')) || 30) * 60000;
const watchFile = (c) => path.join(DATA_DIR, 'watch-' + c.cluster + '.json');
function loadWatch(c) { try { return JSON.parse(fs.readFileSync(watchFile(c), 'utf8')); } catch (e) { return { by: {}, list: [] }; } }
function saveWatch(c, d) { fs.writeFileSync(watchFile(c) + '.tmp', JSON.stringify(d)); fs.renameSync(watchFile(c) + '.tmp', watchFile(c)); }
// The pad's live numbers, which open chapters.
function metrics(snap, st) {
  const ants = st ? st.antennas : [];
  const holders = ((snap && snap.holders && snap.holders.count) || 0) + ants.reduce((a, x) => a + (x.holders || 0), 0);
  const graduated = (snap && snap.curve && snap.curve.complete ? 1 : 0) + ants.filter((x) => x.complete).length;
  return { launches: nodesNow().length, holders, graduated, progress: snap && snap.curve ? snap.curve.progress || 0 : 0, events: events.resolvedCount() };
}
function world(snap, st) {
  const c = cfg(), w = loadWatch(c);
  const lastTrade = {};
  if (snap && snap.coin && snap.trades && snap.trades[0]) lastTrade[snap.coin.mint] = snap.trades[0].at;
  (st ? st.antennas : []).forEach((a) => { if (a.trades && a.trades[0]) lastTrade[a.mint] = a.trades[0].at; });
  return {
    brand: BRAND.name, chapters: story.list(metrics(snap, st)).map((ch) => Object.assign({}, ch, { text: ch.text ? ch.text.slice(0, 2000) : null })),
    events: featureOn('EVENTS') && (BRAND.events || []).length ? events.list().slice(0, 12).map((e) => Object.assign({}, e, { nodes: e.nodes.length })) : [],
    silenceMs: silenceMs(), lastTrade, watches: w.list.slice(0, 12), watchCount: Object.keys(w.by).length,
  };
}
function chaptersApi(req, res) {
  const snap = LAST_SNAP, st = features().antennas ? array.state(snap) : null;
  send(res, 200, { brand: BRAND.name, hashing: 'sha256 of id + "\\n" + title + "\\n" + text, UTF-8', chapters: story.list(metrics(snap, st)) });
}
function eventsApi(req, res) { send(res, 200, { rule: 'seed = sha256(blockhash + ":" + id); index = parseInt(seed[0..12], 16) mod nodes.length', events: events.list() }); }
// Admin: the memo line for each chapter, and recording the transaction that posted it (checked on-chain).
async function adminMemo(req, res) {
  if (!guardAdmin(req, res)) return;
  const body = await jsonBody(req, res, 2048); if (!body) return;
  const c = cfg();
  if (body.id && body.sig) {
    const ch = story.chapters.find((x) => x.id === body.id);
    if (!ch || !SIG_RE.test(String(body.sig))) return send(res, 400, { error: 'Unknown chapter or bad signature.' });
    const tx = await rpc('getTransaction', [String(body.sig), { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]).catch(() => null);
    const want = story.memoText(BRAND.name, ch);
    const memos = tx && tx.transaction ? tx.transaction.message.instructions.filter((i) => i.program === 'spl-memo').map((i) => i.parsed) : [];
    if (!memos.includes(want)) return send(res, 400, { error: 'That transaction does not carry this chapter\u2019s memo (yet). Wait a few seconds and try again.' });
    story.setMemo(ch.id, String(body.sig));
  }
  send(res, 200, { ok: true, cluster: c.cluster, chapters: story.list().map((x) => ({ id: x.id, n: x.n, open: x.open, hash: x.hash, memo: x.memo, line: story.memoText(BRAND.name, story.chapters.find((y) => y.id === x.id)) })) });
}
// ---- Holder consoles: any wallet holding a coin (or its creator) signs a free message to open that coin's console ----
const holderMsg = (host, mint, nonce) => BRAND.name + ' console\n\nSign in to open this coin\u2019s console on ' + host + '.\nThis costs nothing and sends no transaction.\n\nCoin: ' + mint + '\nNonce: ' + nonce;
async function holdsCoin(wallet, mint) {
  const r = await rpc('getTokenAccountsByOwner', [wallet, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]).catch(() => null);
  const list = (r && r.value) || [];
  return list.reduce((s, a) => s + Number(((a.account.data.parsed || {}).info || {}).tokenAmount ? a.account.data.parsed.info.tokenAmount.uiAmount || 0 : 0), 0);
}
async function nodeNonce(req, res, mint) {
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'No ' + (BRAND.node || 'node') + ' for that coin.' });
  if (limited('nonce:' + clientIp(req), 60)) return send(res, 429, { error: 'Too many tries. Wait a while.' });
  const n = sig.nonce('c:' + mint);
  send(res, 200, { nonce: n, message: holderMsg(hostOf(req), mint, n) });
}
async function nodeJack(req, res, mint) {
  const body = await jsonBody(req, res, 2048); if (!body) return;
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'No ' + (BRAND.node || 'node') + ' for that coin.' });
  const wallet = String(body.wallet || ''), n = String(body.nonce || '');
  if (!sig.takeNonce(n, 'c:' + mint)) return send(res, 400, { error: 'That sign-in expired. Try again.' });
  if (!sigLib.verifySig(wallet, holderMsg(hostOf(req), mint, n), String(body.signature || ''))) return send(res, 400, { error: 'The signature didn\u2019t check out.' });
  const creator = creatorOf(a).includes(wallet), held = creator ? 0 : await holdsCoin(wallet, mint);
  if (!creator && !(held > 0)) return send(res, 403, { error: 'This wallet doesn\u2019t hold ' + (a.rec.symbol ? '$' + a.rec.symbol : 'this coin') + '. Consoles open for holders and the creator.' });
  send(res, 200, { ok: true, token: sig.session('c:' + mint, wallet), creator, held, wallet: wallet.slice(0, 4) + '\u2026' + wallet.slice(-4) });
}
async function nodeCmd(req, res, mint) {
  const body = await jsonBody(req, res, 2048); if (!body) return;
  const c = cfg(), a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'No ' + (BRAND.node || 'node') + ' for that coin.' });
  const who = sig.checkSession(body.token, 'c:' + mint);
  if (!who) return send(res, 401, { error: 'Sign in with a wallet that holds this coin first.' });
  const cmd = String(body.cmd || '').toLowerCase(), short = who.wallet.slice(0, 4) + '\u2026' + who.wallet.slice(-4);
  const st = features().antennas ? array.state(LAST_SNAP) : null;
  const live = a.founder ? (st && st.founder) : (st && st.antennas.find((x) => x.mint === mint));
  const w = world(LAST_SNAP, st), last = w.lastTrade[mint];
  if (cmd === 'scan') {
    const lines = [(a.rec.symbol ? '$' + a.rec.symbol : mint.slice(0, 6)) + ' \u00b7 ' + (a.founder ? 'founder' : a.id)];
    if (live && live.holders != null) lines.push('holders: ' + live.holders);
    if (live && live.progress != null) lines.push('curve: ' + Math.round(live.progress) + '%');
    lines.push('last trade: ' + (last ? Math.round((Date.now() - last) / 60000) + ' min ago' : 'none seen yet'));
    const hits = events.list().filter((e) => e.hit && e.hit.mint === mint).length;
    lines.push('events here: ' + hits);
    return send(res, 200, { ok: true, lines });
  }
  if (cmd === 'watch') {
    const d = loadWatch(c), k = mint + ':' + who.wallet, prev = d.by[k] || 0;
    if (Date.now() - prev < 10 * 60000) return send(res, 429, { error: 'You logged a watch here less than 10 minutes ago.' });
    d.by[k] = Date.now(); d.list.unshift({ mint, symbol: a.rec.symbol || '', who: short, at: Date.now() }); d.list = d.list.slice(0, 60); saveWatch(c, d);
    signal('relay');
    return send(res, 200, { ok: true, lines: ['watch logged \u00b7 ' + new Date().toISOString().slice(11, 16) + ' UTC', Object.keys(d.by).length + ' watches on record'] });
  }
  if (cmd === 'signal') {
    if (!features().signals) return send(res, 403, { error: 'Signals are switched off right now.' });
    const d = loadRelays(c);
    if (d.muted[mint]) return send(res, 403, { error: 'This coin can\u2019t send signals right now.' });
    const key = mint + ':' + who.wallet, left = (d.last[key] || 0) + SIGNAL_COOL - Date.now();
    if (left > 0) return send(res, 429, { error: 'Still relaying your last signal. Try again in ' + Math.ceil(left / 1000) + ' seconds.' });
    const t = sigLib.clean(body.text); if (t.error) return send(res, 400, { error: t.error });
    const r = { id: Math.max(d.list[0] ? d.list[0].id + 1 : 0, Date.now()), mint, antenna: a.id, symbol: a.rec.symbol || '', text: t.text, who: short, at: Date.now() };
    d.list.unshift(r); d.list = d.list.slice(0, 60); d.last[key] = r.at; saveRelays(c, d);
    signal('relay');
    return send(res, 200, { ok: true, lines: ['signal sent: ' + r.text] });
  }
  send(res, 400, { error: 'Unknown command. Try scan, watch or signal <text>.' });
}

// ---- WITNESS: the public conduct record for every coin on the pad (see conduct.js) ----
const conduct = conductLib.makeConduct({ file: () => path.join(DATA_DIR, 'conduct-' + cfg().cluster + '.json') });
function watchList(snap, st) {
  const r = roster(); if (!r.founder) return [];
  const all = [r.founder].concat(r.antennas), live = {};
  if (st) st.antennas.forEach((a) => { live[a.mint] = a; });
  return all.map((rec, i) => {
    const a = live[rec.mint], founder = i === 0;
    const safety = founder ? (snap && snap.coin && snap.coin.mint === rec.mint ? snap.safety : null) : a ? a.safety : null;
    return { n: i, founder, mint: rec.mint, symbol: rec.symbol || '', name: rec.name || '', img: rec.img || '', at: rec.at || null, creator: rec.wallet || null, venue: rec.venue || null,
      safety: safety || null, holders: founder ? (snap && snap.holders ? snap.holders.count : null) : a ? a.holders : null, progress: founder ? (snap && snap.curve ? snap.curve.progress : null) : a ? a.progress : null,
      complete: founder ? !!(snap && snap.curve && snap.curve.complete) : a ? !!a.complete : false, lastTrade: founder ? (snap && snap.trades && snap.trades[0] ? snap.trades[0].at : null) : a && a.trades && a.trades[0] ? a.trades[0].at : null };
  });
}
function watchState(snap, st) {
  const list = watchList(snap, st), d = conduct.update(list);
  const byCreator = {};
  list.forEach((c) => { if (c.creator) (byCreator[c.creator] = byCreator[c.creator] || []).push(c.mint); });
  const coins = list.map((c) => {
    const rec = d.coins[c.mint] || null, pledge = d.pledges[c.mint] || null, flags = conductLib.flagsOf(c.safety, rec);
    return Object.assign({}, c, { flags, grade: c.safety ? conductLib.gradeOf(flags, pledge) : (pledge && pledge.state === 'broken' ? 'broken' : 'pending'), peakDev: rec ? rec.peakDev : null,
      pledge: pledge ? { state: pledge.state, maxSellPct: pledge.maxSellPct, days: pledge.days, until: pledge.until, at: pledge.at, startDev: pledge.startDev != null ? pledge.startDev : null, brokenAt: pledge.brokenAt || null } : null,
      padCoins: c.creator ? byCreator[c.creator].length : 0, creator: c.creator ? c.creator.slice(0, 4) + '\u2026' + c.creator.slice(-4) : null });
  });
  const pl = Object.values(d.pledges);
  return { coins, alerts: d.alerts.slice(0, 40), totals: { coins: coins.length, pledges: pl.length, kept: pl.filter((p) => p.state === 'kept').length, broken: pl.filter((p) => p.state === 'broken').length, active: pl.filter((p) => p.state === 'active').length, alerts24: d.alerts.filter((a) => Date.now() - a.at < 86400000).length } };
}
// A creator's history on-chain: the pump.fun coins their wallet created, from its most recent transactions. Cached for 6 hours.
const creatorCache = new Map();
async function creatorHistory(wallet) {
  const hit = creatorCache.get(wallet); if (hit && Date.now() - hit.at < 6 * 3600000) return hit.v;
  const sigs = await rpc('getSignaturesForAddress', [wallet, { limit: Number(env('CREATOR_SCAN')) || 60 }]).catch(() => null);
  const out = { scanned: 0, created: [], oldest: null };
  if (Array.isArray(sigs)) {
    for (const s of sigs) {
      if (s.err) continue;
      out.scanned++; out.oldest = s.blockTime ? s.blockTime * 1000 : out.oldest;
      const tx = await rpc('getTransaction', [s.signature, { encoding: 'json', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]).catch(() => null);
      const msg = tx && tx.transaction && tx.transaction.message; if (!msg) continue;
      const keys = msg.accountKeys || [];
      for (const ix of msg.instructions || []) {
        if (keys[ix.programIdIndex] !== chain.PUMP) continue;
        let data; try { data = Buffer.from(b58decode(ix.data)); } catch (e) { continue; }
        if (data.length >= 8 && data.subarray(0, 8).equals(PUMP_CREATE) && ix.accounts && keys[ix.accounts[0]]) out.created.push({ mint: keys[ix.accounts[0]], at: s.blockTime ? s.blockTime * 1000 : null });
      }
    }
  }
  creatorCache.set(wallet, { at: Date.now(), v: out });
  return out;
}
async function watchApi(req, res) {
  if (limited('live:' + clientIp(req), 1500)) return send(res, 429, { error: 'Too many requests.' });
  try { const snap = (await liveSnap()).snap, f = features(); if (f.antennas) array.view(); send(res, 200, Object.assign({ ok: true, cluster: cfg().cluster }, watchState(snap, f.antennas ? array.state(snap) : null))); } catch (e) { console.error(e); send(res, 200, { ok: false, coins: [], alerts: [], totals: {} }); }
}
async function watchCoinApi(req, res, mint) {
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'That coin is not on this pad.' });
  if (limited('wcoin:' + clientIp(req), 30)) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
  const st = features().antennas ? array.state(LAST_SNAP) : null, w = watchState(LAST_SNAP, st), coin = w.coins.find((c) => c.mint === mint);
  const d = conduct.read(), pledge = d.pledges[mint] || null, wallet = a.rec.wallet || (a.founder ? cfg().founderWallet : '');
  const pad = wallet ? w.coins.filter((c) => c.mint !== mint && roster().antennas.concat([roster().founder]).some((r) => r && r.mint === c.mint && r.wallet === wallet)).map((c) => ({ mint: c.mint, symbol: c.symbol, grade: c.grade, at: c.at })) : [];
  const hist = wallet ? await Promise.race([creatorHistory(wallet), new Promise((ok) => setTimeout(() => ok(null), 25000))]) : null;
  send(res, 200, { ok: true, cluster: cfg().cluster, coin, creatorWallet: wallet || null, pad, history: hist, alerts: d.alerts.filter((x) => x.mint === mint).slice(0, 30),
    pledge: pledge ? Object.assign({}, pledge) : null });
}
async function pledgeNonce(req, res, mint) {
  const body = await jsonBody(req, res, 1024); if (!body) return;
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'That coin is not on this pad.' });
  if (limited('nonce:' + clientIp(req), 60)) return send(res, 429, { error: 'Too many tries. Wait a while.' });
  const max = Math.round(Number(body.maxSellPct)), days = Math.round(Number(body.days));
  if (!(max >= 0 && max <= 100) || !(days >= 1 && days <= 90)) return send(res, 400, { error: 'Pick 0 to 100% and 1 to 90 days.' });
  if (conduct.read().pledges[mint]) return send(res, 409, { error: 'This coin already has a pledge. Pledges can\u2019t be changed.' });
  const n = sig.nonce('p:' + mint + ':' + max + ':' + days);
  send(res, 200, { nonce: n, message: conduct.pledgeText(hostOf(req), mint, a.rec.symbol || '', max, days, n) });
}
async function pledgeMake(req, res, mint) {
  const body = await jsonBody(req, res, 4096); if (!body) return;
  const a = findAntenna(mint); if (!a || a.rec.mint !== mint) return send(res, 404, { error: 'That coin is not on this pad.' });
  const max = Math.round(Number(body.maxSellPct)), days = Math.round(Number(body.days)), wallet = String(body.wallet || ''), n = String(body.nonce || '');
  if (!sig.takeNonce(n, 'p:' + mint + ':' + max + ':' + days)) return send(res, 400, { error: 'That sign-in expired. Try again.' });
  const text = conduct.pledgeText(hostOf(req), mint, a.rec.symbol || '', max, days, n);
  if (!sigLib.verifySig(wallet, text, String(body.signature || ''))) return send(res, 400, { error: 'The signature didn\u2019t check out.' });
  if (!creatorOf(a).includes(wallet)) return send(res, 403, { error: 'Only the wallet that launched ' + (a.rec.symbol ? '$' + a.rec.symbol : 'this coin') + ' can pledge for it.' });
  const ok = conduct.addPledge(mint, { symbol: a.rec.symbol || '', wallet, maxSellPct: max, days, until: Date.now() + days * 86400000, message: text, signature: String(body.signature) });
  if (!ok) return send(res, 409, { error: 'This coin already has a pledge.' });
  signal('relay');
  send(res, 200, { ok: true });
}

// Public: what the front end needs. The coin it shows is the founder.
function publicState(res) {
  const c = cfg(), f = currentCoin();
  send(res, 200, { cluster: c.cluster, coin: f ? { mint: f.mint, symbol: f.symbol } : null, venue: f ? f.venue : null });
}

// Admin: settings the launch code needs, every listed coin, and open sessions.
function adminState(req, res) {
  if (!guardAdmin(req, res)) return;
  const c = cfg(), d = loadBook(c), now = Date.now();
  const rows = Object.keys(d.launched).sort((x, y) => d.launched[y].at - d.launched[x].at).map((k) => { const L = d.launched[k]; return { id: k, state: 'launched', venue: venueOf(L), shareBps: L.shareBps || 0, name: L.name, symbol: L.symbol, mint: L.mint, dev: L.wallet, at: L.at }; });
  const sessions = Object.keys(d.holds).map((k) => ({ id: k, state: 'held', dev: d.holds[k].wallet, holdSeconds: Math.max(0, Math.round((d.holds[k].until - now) / 1000)) }));
  send(res, 200, {
    cluster: c.cluster, maxBuy: c.maxBuy, program: chain.PROGRAMS[c.cluster], platformId: platformFor(c), ownPlatform: !!c.platformId,
    pump: c.pump, devnetProxy: c.cluster === 'devnet' && !!devnetRpc(), tokenCa: c.tokenCa || null, rows: sessions.concat(rows),
    morse: loadMorse(c), interrupt: loadInterrupt(c), features: features(), airplay: loadAir(c), prelaunch: preState(c), teaser: teaserOn(), teaserStatus: teaserStatus(),
  });
}

// Step 1: the admin's wallet signs a free message and gets a launch session for one coin.
const challenges = new Map();
const challengeMessage = (wallet, nonce, expires) => 'NIGHTJAR launch\nSign to prove you own this wallet. This sends no transaction and costs nothing.\nWallet: ' + wallet + '\nNonce: ' + nonce + '\nExpires: ' + new Date(expires).toISOString();
// Public launches (/launch): on unless PUBLIC_LAUNCH=off. No admin token, but sign-ins and uploads are rate limited per address.
const publicOn = () => env('PUBLIC_LAUNCH').toLowerCase() !== 'off' && !teaserOn();
function guardPublic(req, res, what, max) {
  if (!publicOn()) { send(res, 503, { error: 'Launching is turned off on this site.' }); return false; }
  if (what && limited(what + ':' + clientIp(req), max)) { send(res, 429, { error: 'Too many tries from this address. Wait an hour.' }); return false; }
  return true;
}
const gate = (req, res, pub, what, max) => (pub ? guardPublic(req, res, what, max) : guardAdmin(req, res));
function publicLaunchState(req, res) {
  if (!guardPublic(req, res)) return;
  const c = cfg();
  send(res, 200, { cluster: c.cluster, maxBuy: c.maxBuy, program: chain.PROGRAMS[c.cluster], platformId: platformFor(c), ownPlatform: !!c.platformId, pump: c.pump, devnetProxy: c.cluster === 'devnet' && !!devnetRpc(), rows: [] });
}
function publicRecent(req, res) {
  const c = cfg(), d = loadBook(c, true);
  const rows = Object.values(d.launched).sort((x, y) => y.at - x.at).slice(0, 12).map((L) => ({ name: L.name, symbol: L.symbol, mint: L.mint, venue: venueOf(L), img: L.img || '', at: L.at }));
  send(res, 200, { cluster: c.cluster, rows });
}
async function challenge(req, res, pub) {
  if (!gate(req, res, pub, 'signin', 40)) return;
  const body = await jsonBody(req, res); if (!body) return;
  if (typeof body.wallet !== 'string' || !B58_RE.test(body.wallet)) return send(res, 400, { error: 'Wallet address looks wrong.' });
  const now = Date.now();
  for (const [k, v] of challenges) if (v.expires < now) challenges.delete(k);
  const nonce = crypto.randomBytes(16).toString('hex'), expires = now + CHALLENGE_TTL;
  challenges.set(nonce, { wallet: body.wallet, expires });
  send(res, 200, { nonce, message: challengeMessage(body.wallet, nonce, expires) });
}
async function reserve(req, res, pub) {
  if (!gate(req, res, pub)) return;
  const c = cfg(), body = await jsonBody(req, res); if (!body) return;
  const { wallet, nonce } = body;
  if (typeof wallet !== 'string' || !B58_RE.test(wallet) || typeof nonce !== 'string') return send(res, 400, { error: 'Missing wallet or nonce.' });
  const ch = challenges.get(nonce); challenges.delete(nonce);
  if (!ch || ch.wallet !== wallet || ch.expires < Date.now()) return send(res, 401, { error: 'That sign-in expired. Press Launch again.' });
  if (!verifySignature(wallet, challengeMessage(wallet, nonce, ch.expires), body.signature)) return send(res, 401, { error: 'The signature did not match this wallet.' });
  const d = loadBook(c, pub);
  for (const k of Object.keys(d.holds)) if (d.holds[k].wallet === wallet || d.holds[k].until < Date.now()) delete d.holds[k];
  const token = crypto.randomBytes(24).toString('hex'), key = 'h' + crypto.randomBytes(6).toString('hex');
  d.holds[key] = { wallet, token, until: Date.now() + HOLD_TTL, pending: {} };
  saveBook(c, d, pub);
  send(res, 200, { token, expires: d.holds[key].until, cluster: c.cluster });
}
// The session token (from reserve) travels as X-Launch-Session next to the admin token.
function authHold(req, res, pub) {
  if (!gate(req, res, pub)) return null;
  const token = String(req.headers['x-launch-session'] || '').trim(), c = cfg(), d = loadBook(c, pub);
  const slot = token.length >= 32 ? Object.keys(d.holds).find((k) => d.holds[k].token === token && d.holds[k].until > Date.now()) : null;
  if (!slot) { send(res, 401, { error: 'The launch session expired. Press Launch again.' }); return null; }
  return { c, d, slot, hold: d.holds[slot], pub: !!pub };
}

function cleanTwitter(v) {
  const t = text(v, 120);
  if (!t) return '';
  const host = '^(?:https?:\\/\\/)?(?:www\\.|mobile\\.)?(?:x|twitter)\\.com\\/';
  let m = new RegExp(host + '@?([A-Za-z0-9_]{1,15})\\/?(?:[?#].*)?$', 'i').exec(t);
  if (m) return 'https://x.com/' + m[1];
  m = new RegExp(host + '([A-Za-z0-9_]{1,15})\\/status\\/(\\d{1,25})\\/?(?:[?#].*)?$', 'i').exec(t);
  if (m) return 'https://x.com/' + m[1] + '/status/' + m[2];
  m = new RegExp(host + 'i\\/communities\\/(\\d{1,25})\\/?(?:[?#].*)?$', 'i').exec(t);
  if (m) return 'https://x.com/i/communities/' + m[1];
  return /^@?[A-Za-z0-9_]{1,15}$/.test(t) ? 'https://x.com/' + t.replace(/^@/, '') : null;
}
function cleanWebsite(v) {
  const t = text(v, 120);
  if (!t) return '';
  let u;
  try { u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.') || /\s/.test(t)) return null;
  return u.href.length <= 150 ? u.href : null;
}

// Step 2: the coin's image and details, hosted here as its metadata.
// Pinata (IPFS). With PINATA_JWT set, the coin image and its metadata JSON are pinned as public IPFS files,
// so the on-chain link never depends on this server. Without it they are kept in DATA_DIR and served from here.
const pinataJwt = () => env('PINATA_JWT');
function ipfsBase() {
  const g = env('PINATA_GATEWAY').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(g) ? 'https://' + g + '/ipfs/' : 'https://ipfs.io/ipfs/';
}
async function pin(buf, name, type) {
  const fd = new FormData();
  fd.append('network', 'public'); // Pinata's default is private, which wallets and launchpads cannot read.
  fd.append('name', name);
  fd.append('file', new Blob([buf], { type }), name);
  let r, j = {};
  try {
    r = await fetch(env('PINATA_UPLOAD_URL') || 'https://uploads.pinata.cloud/v3/files', { method: 'POST', headers: { Authorization: 'Bearer ' + pinataJwt() }, body: fd, signal: AbortSignal.timeout(30000) });
    j = await r.json().catch(() => ({}));
  } catch (e) { throw new Error('Pinata did not answer (' + e.message + ').'); }
  if (r.status === 401 || r.status === 403) throw new Error('Pinata refused the key. Check PINATA_JWT and that it can write files.');
  const cid = j && j.data && j.data.cid;
  if (!r.ok || typeof cid !== 'string' || !/^[A-Za-z0-9]{40,100}$/.test(cid)) throw new Error('Pinata answered ' + r.status + ' without a file id.');
  return cid;
}

async function createMetadata(req, res, pub) {
  if (pub && !guardPublic(req, res, 'upload', 12)) return;
  const a = authHold(req, res, pub); if (!a) return;
  const input = await jsonBody(req, res, 1.8 * 1024 * 1024); if (!input) return;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(input.logo || ''));
  const logo = m ? Buffer.from(m[1], 'base64') : null;
  if (!logo) return send(res, 400, { error: 'Add a coin image first.' });
  if (logo.length < 100 || logo.length > 1.3 * 1024 * 1024 || logo.subarray(0, 4).toString('hex') !== '89504e47') return send(res, 400, { error: 'The coin image must be a PNG under 1 MB.' });
  const iw = logo.readUInt32BE(16), ih = logo.readUInt32BE(20);
  if (iw < 64 || ih < 64 || iw > 1024 || ih > 1024) return send(res, 400, { error: 'The coin image must be between 64 and 1024 px.' });
  const name = text(input.name, 32), symbol = text(input.symbol, 10), description = text(input.description, 500);
  if (!name) return send(res, 400, { error: 'Name is required.' });
  if (!/^[A-Za-z0-9$._-]{1,10}$/.test(symbol)) return send(res, 400, { error: 'Ticker must be 1 to 10 letters or digits.' });
  const twitter = cleanTwitter(input.twitter);
  if (twitter === null) return send(res, 400, { error: 'Twitter must be a handle like @yourcoin, or an x.com link.' });
  const website = cleanWebsite(input.website);
  if (website === null) return send(res, 400, { error: 'Website must be a link starting with https://.' });
  if (Object.keys(a.hold.pending || {}).length) return send(res, 409, { error: 'One coin per launch.' });
  if (a.pub) {
    if (BAD_NAME.test(name + ' ' + symbol + ' ' + description)) return send(res, 400, { error: 'Please choose different words for the name, ticker or description.' });
    // Visitors cannot launch look-alikes of this site's own coin.
    const own = [a.c.tokenSymbol, 'NIGHTJAR'].filter(Boolean).map((x) => x.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const flat = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (own.some((o) => flat(symbol) === o || flat(name).includes(o))) return send(res, 400, { error: 'That name or ticker belongs to this site\'s own coin. Choose your own.' });
  }
  const id = crypto.randomBytes(8).toString('hex'), base = baseUrl(req), ipfs = !!pinataJwt();
  fs.writeFileSync(path.join(IMG_DIR, id + '.png'), logo); // kept here too, for the admin preview
  // A visitor's coin does not point at this site, so nobody mistakes it for the site's own coin.
  const doc = a.pub ? { name, symbol, description, image: base + '/images/' + id + '.png' } : { name, symbol, description, image: base + '/images/' + id + '.png', external_url: base };
  if (twitter) doc.twitter = twitter;
  if (website) doc.website = website;
  let uri = base + '/metadata/' + id + '.json';
  if (ipfs) {
    try {
      doc.image = ipfsBase() + await pin(logo, symbol + '.png', 'image/png');
      const json = Buffer.from(JSON.stringify(doc, null, 2));
      uri = ipfsBase() + await pin(json, symbol + '.json', 'application/json');
    } catch (e) { return send(res, 502, { error: 'Could not store the coin on IPFS: ' + e.message }); }
  }
  fs.writeFileSync(path.join(META_DIR, id + '.json'), JSON.stringify(doc, null, 2));
  a.hold.pending = { [id]: { name, symbol, uri, img: '/images/' + id + '.png' } };
  a.hold.until = Date.now() + HOLD_TTL;
  saveBook(a.c, a.d, a.pub);
  send(res, 201, { id, uri, image: doc.image, ipfs });
}

// Reads a launch transaction from the chain: the configured node first, then the public one.
async function readTx(c, sig) {
  const urls = [rpcUrl(c)], pub = c.cluster === 'devnet' ? 'https://api.devnet.solana.com' : 'https://api.mainnet-beta.solana.com';
  if (!urls.includes(pub)) urls.push(pub);
  const host = (u) => { try { return new URL(u).host; } catch (e) { return 'rpc'; } };
  let tx = null, why = '';
  const until = Date.now() + 30000;
  for (let i = 0; i < 8 && !tx && Date.now() < until; i++) {
    for (const u of urls) {
      try {
        const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [sig, { encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }] }), signal: AbortSignal.timeout(8000) });
        const j = await r.json();
        if (j.error) why = host(u) + ' said: ' + String(j.error.message || 'error').slice(0, 100);
        else if (!j.result) why = host(u) + ' has no record of this transaction yet';
        else { tx = j.result; break; }
      } catch (e) { why = host(u) + ' did not answer'; }
    }
    if (!tx) await new Promise((ok) => setTimeout(ok, RETRY_MS));
  }
  if (tx && tx.meta && tx.meta.err) return { error: 'That transaction failed on ' + c.cluster + ', so there is nothing to list.' };
  if (!tx) return { error: 'Could not find that launch on ' + c.cluster + ' (' + why + '). If it just went through, try again in a few seconds.' };
  const msg = tx.transaction && tx.transaction.message;
  let keys = ((msg && msg.accountKeys) || []).slice();
  if (tx.meta && tx.meta.loadedAddresses) keys = keys.concat(tx.meta.loadedAddresses.writable || [], tx.meta.loadedAddresses.readonly || []);
  return { msg, keys, signers: keys.slice(0, (msg && msg.header && msg.header.numRequiredSignatures) || 1) };
}
const PUMP_CREATE = Buffer.from([214, 144, 76, 236, 95, 139, 49, 180]);
const PUMP_SPLIT = Buffer.from([111, 251, 49, 6, 78, 78, 106, 18]);
async function verifyLaunch(c, sig, mint) {
  const t = await readTx(c, sig);
  if (t.error) return t;
  const { msg, keys, signers } = t;
  const dataOf = (program) => (msg.instructions || []).filter((ix) => keys[ix.programIdIndex] === program).map((ix) => { try { return chain.b58decode(ix.data); } catch (e) { return Buffer.alloc(0); } });
  const program = chain.PROGRAMS[c.cluster];
  if (signers.includes(mint) && keys.includes(program) && keys.includes(chain.poolFor(mint, program))) return { venue: 'launchlab', wallet: signers[0], keys, data: dataOf(program) };
  const created = dataOf(chain.PUMP).filter((d) => d.subarray(0, 8).equals(PUMP_CREATE));
  if (signers.includes(mint) && created.length && keys.includes(chain.curveFor(mint))) return { venue: 'pump', wallet: signers[0], keys, data: created, feeData: dataOf(chain.PUMP_FEES) };
  return { error: 'That transaction is not a LaunchLab or pump.fun launch for this coin.' };
}
// True when a transaction set exactly this fee split: the launcher keeps the rest, the platform wallet gets its share.
function hasShare(vr, share) {
  const one = (address, bps) => { const b = Buffer.alloc(34); chain.b58decode(address).copy(b); b.writeUInt16LE(bps, 32); return b; };
  const want = Buffer.concat([PUMP_SPLIT, Buffer.from([2, 0, 0, 0]), one(vr.wallet, 10000 - share.bps), one(share.wallet, share.bps)]);
  return (vr.feeData || []).some((d) => d.equals(want));
}
async function verifySplit(c, sig, mint, wallet, share) {
  const t = await readTx(c, sig);
  if (t.error) return false;
  const feeData = (t.msg.instructions || []).filter((ix) => t.keys[ix.programIdIndex] === chain.PUMP_FEES && t.keys[(ix.accounts || [])[4]] === mint)
    .map((ix) => { try { return chain.b58decode(ix.data); } catch (e) { return Buffer.alloc(0); } });
  return t.signers[0] === wallet && hasShare({ wallet, feeData }, share);
}

// Step 3: after the launch lands, the server reads it from the chain and lists the coin.
async function launched(req, res, pub) {
  const a = authHold(req, res, pub); if (!a) return;
  const b = await jsonBody(req, res, 2000); if (!b) return;
  const mint = text(b.mint, 60), sig = text(b.signature, 120), id = text(b.id, 20);
  if (!B58_RE.test(mint) || b58decode(mint).length !== 32) return send(res, 400, { error: 'That is not a valid coin address.' });
  if (!SIG_RE.test(sig)) return send(res, 400, { error: 'That is not a valid transaction signature.' });
  const p = a.hold.pending && Object.prototype.hasOwnProperty.call(a.hold.pending, id) ? a.hold.pending[id] : null;
  if (!p) return send(res, 400, { error: 'That coin is not part of this launch.' });
  if (Object.values(a.d.launched).some((l) => l.mint === mint)) return send(res, 409, { error: 'That coin is already listed.' });
  const vr = await verifyLaunch(a.c, sig, mint);
  if (vr.error) return send(res, 422, { error: vr.error });
  if (vr.wallet !== a.hold.wallet) return send(res, 422, { error: 'That transaction is not a launch by the signed-in wallet.' });
  let shareBps = 0;
  if (vr.venue === 'launchlab') {
    if (!vr.keys.includes(platformFor(a.c))) return send(res, 422, { error: 'That coin was not launched on the configured platform.' });
  } else if (a.c.pump && a.c.pump.wallet !== vr.wallet) {
    const splitSig = text(b.splitSignature, 120);
    const ok = hasShare(vr, a.c.pump) || (SIG_RE.test(splitSig) && await verifySplit(a.c, splitSig, mint, vr.wallet, a.c.pump));
    if (!ok) return send(res, 422, { error: 'That launch did not include the platform creator fee share.' });
    shareBps = a.c.pump.bps;
  }
  if (!vr.data.some((x) => x.includes(Buffer.from(p.uri, 'utf8')))) return send(res, 422, { error: 'That launch used different coin details.' });
  const d = loadBook(a.c, a.pub), hold = d.holds[a.slot];
  if (Object.values(d.launched).some((l) => l.mint === mint)) return send(res, 409, { error: 'That coin is already listed.' });
  if (!hold || !hold.pending || !hold.pending[id]) return send(res, 409, { error: 'That coin was already handled.' });
  d.launched[nextId(d)] = { venue: vr.venue, shareBps, mint, signature: sig, wallet: a.hold.wallet, name: p.name, symbol: p.symbol, uri: p.uri, img: p.img, at: Date.now() };
  delete d.holds[a.slot];
  saveBook(a.c, d, a.pub);
  signal('antenna');
  send(res, 200, { ok: true });
}
async function releaseHold(req, res, pub) {
  const a = authHold(req, res, pub); if (!a) return;
  delete a.d.holds[a.slot]; saveBook(a.c, a.d, a.pub);
  send(res, 200, { ok: true });
}
// List a coin that is already on the chain, when the automatic listing did not go through.
async function adminAttach(req, res) {
  if (!guardAdmin(req, res)) return;
  const b = await jsonBody(req, res, 2000); if (!b) return;
  const c = cfg(), d = loadBook(c), mint = text(b.mint, 60), sig = text(b.signature, 120);
  if (!B58_RE.test(mint) || b58decode(mint).length !== 32) return send(res, 400, { error: 'That is not a valid coin address.' });
  if (!SIG_RE.test(sig)) return send(res, 400, { error: 'That is not a valid transaction signature.' });
  if (Object.values(d.launched).some((l) => l.mint === mint)) return send(res, 409, { error: 'That coin is already listed.' });
  const name = text(b.name, 32), symbol = text(b.symbol, 10);
  if (!name || !/^[A-Za-z0-9$._-]{1,10}$/.test(symbol)) return send(res, 400, { error: 'Add the coin name and ticker.' });
  const vr = await verifyLaunch(c, sig, mint);
  if (vr.error) return send(res, 422, { error: vr.error });
  d.launched[nextId(d)] = { venue: vr.venue, shareBps: vr.venue === 'pump' && c.pump && hasShare(vr, c.pump) ? c.pump.bps : 0, mint, signature: sig, wallet: vr.wallet, name, symbol, uri: '', img: '', at: Date.now() };
  saveBook(c, d);
  signal('antenna');
  send(res, 200, { ok: true });
}
// Take a coin off the list (the coin stays on-chain), or clear an open session.
async function adminRemove(req, res) {
  if (!guardAdmin(req, res)) return;
  const b = await jsonBody(req, res, 500); if (!b) return;
  const c = cfg(), d = loadBook(c), id = text(String(b.id == null ? '' : b.id), 40);
  if (!id || (!d.launched[id] && !d.holds[id])) return send(res, 404, { error: 'No such entry.' });
  delete d.launched[id]; delete d.holds[id]; saveBook(c, d);
  send(res, 200, { ok: true });
}

// Forwards one JSON-RPC call to the private RPC, so its address stays private. Open to the admin, and to visitors while
// public launches are on (their wallets need it to launch), limited per address and to the calls a launch makes.
const RPC_METHODS = new Set(['getLatestBlockhash', 'getBlockHeight', 'getAccountInfo', 'getMultipleAccounts', 'getBalance', 'getSlot',
  'simulateTransaction', 'sendTransaction', 'getSignatureStatuses', 'getTransaction', 'getGenesisHash', 'getFeeForMessage', 
  'getMinimumBalanceForRentExemption', 'getRecentPrioritizationFees', 'getTokenAccountBalance', 'getTokenAccountsByOwner', 'getEpochInfo', 'getVersion']);
async function rpcProxy(req, res, cluster) {
  if (!adminOk(req)) {
    if (!publicOn()) { if (!guardAdmin(req, res)) return; }
    else if (limited('rpc:' + clientIp(req), 3000)) return send(res, 429, { error: 'Too many requests. Try again later.' });
  }
  const c = cfg(), target = c.cluster !== cluster ? '' : cluster === 'devnet' ? devnetRpc() : /^https?:\/\//.test(c.rpc) ? c.rpc : '';
  if (!target) return send(res, 404, { error: 'No private RPC is set up here for ' + cluster + '.' });
  let body;
  try { body = JSON.parse(await readBody(req, 200 * 1024)); } catch (e) { return send(res, e.status || 400, { error: e.status ? e.message : 'Body must be JSON.' }); }
  if (!body || Array.isArray(body) || typeof body !== 'object' || !RPC_METHODS.has(body.method)) return send(res, 400, { error: 'That call is not allowed.' });
  try {
    const r = await fetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: body.id == null ? 1 : body.id, method: body.method, params: Array.isArray(body.params) ? body.params : [] }), signal: AbortSignal.timeout(20000) });
    const out = await r.text();
    res.writeHead(r.status === 429 ? 429 : 200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, BASE_HEADERS));
    res.end(out);
  } catch (e) { send(res, 502, { error: 'The RPC did not answer.' }); }
}

// ---- public leaderboard for the dock games. Scores come from the browser, so this is for fun, not proof. ----
const SCORE_FILE = path.join(DATA_DIR, 'scores.json');
const GAMES = { snipe: 2000000 }; // highest believable score for each
const BAD_NAME = /nigg|fag|hitler|nazi|rape|kike|chink|cunt/i;
function loadScores() { try { return JSON.parse(fs.readFileSync(SCORE_FILE, 'utf8')); } catch (e) { return {}; } }
function scoresApi(req, res) {
  const s = loadScores(), out = {};
  for (const g of Object.keys(GAMES)) out[g] = (s[g] || []).slice(0, 10).map((e) => ({ name: e.name, score: e.score, at: e.at }));
  send(res, 200, out);
}
async function postScore(req, res) {
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'Send JSON.' });
  if (limited('score:' + clientIp(req), 40)) return send(res, 429, { error: 'Too many scores this hour. Try again later.' });
  const b = await jsonBody(req, res, 500); if (!b) return;
  if (!Object.prototype.hasOwnProperty.call(GAMES, b.game)) return send(res, 400, { error: 'Unknown game.' });
  const name = text(b.name, 12);
  if (!/^[A-Za-z0-9_-]{2,12}$/.test(name)) return send(res, 400, { error: 'Handle: 2 to 12 letters, digits, - or _.' });
  if (BAD_NAME.test(name)) return send(res, 400, { error: 'Pick another handle.' });
  const score = Math.round(Number(b.score));
  if (!Number.isFinite(score) || score < 0 || score > GAMES[b.game]) return send(res, 400, { error: 'That score is out of range.' });
  const s = loadScores(), entry = { name, score, at: Date.now() };
  s[b.game] = (s[b.game] || []).concat(entry).sort((x, y) => y.score - x.score || x.at - y.at).slice(0, 50);
  fs.writeFileSync(SCORE_FILE + '.tmp', JSON.stringify(s)); fs.renameSync(SCORE_FILE + '.tmp', SCORE_FILE);
  send(res, 200, { rank: s[b.game].indexOf(entry) + 1 || null });
}

// ---- files ----
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/admin': ['admin.html', 'text/html; charset=utf-8'],
  '/admin/xpost': ['xpost.html', 'text/html; charset=utf-8'],
  '/antenna.js': ['antenna.js', 'application/javascript; charset=utf-8'],
  '/admin/xpost/': ['xpost.html', 'text/html; charset=utf-8'],
  '/xpost.js': ['xpost.js', 'application/javascript; charset=utf-8'],
  '/launch': ['launch.html', 'text/html; charset=utf-8'],
  '/matrix.css': ['matrix.css', 'text/css; charset=utf-8'],
  '/matrix.js': ['matrix.js', 'application/javascript; charset=utf-8'],
  '/admin.js': ['admin.js', 'application/javascript; charset=utf-8'],
  '/programs.js': ['programs.js', 'application/javascript; charset=utf-8'],
  '/degen.js': ['degen.js', 'application/javascript; charset=utf-8'],
  '/receiver.js': ['receiver.js', 'application/javascript; charset=utf-8'],
  '/radio.js': ['radio.js', 'application/javascript; charset=utf-8'],
  '/interrupt.js': ['interrupt.js', 'application/javascript; charset=utf-8'],
  '/clip.js': ['clip.js', 'application/javascript; charset=utf-8'],
  '/miner-worker.js': ['miner-worker.js', 'application/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/verify': ['verify.html', 'text/html; charset=utf-8'],
  '/engine.js': ['engine.js', 'application/javascript; charset=utf-8'],
  '/engine.css': ['engine.css', 'text/css; charset=utf-8'],
  '/scene.js': ['scene.js', 'application/javascript; charset=utf-8'],
  '/fonts/plex-sans.woff2': ['fonts/plex-mono-500.woff2', 'font/woff2'],
  '/fonts/vt323.woff2': ['fonts/vt323.woff2', 'font/woff2'],
  '/fonts/plex-mono-400.woff2': ['fonts/plex-mono-400.woff2', 'font/woff2'],
  '/fonts/plex-mono-500.woff2': ['fonts/plex-mono-500.woff2', 'font/woff2'],
};
// three.js for the bridge view, served from the installed package: versioned URL, cached for a week, gzipped once.
const THREE_DIR = path.join(__dirname, 'node_modules', 'three'), THREE_VER = JSON.parse(fs.readFileSync(path.join(THREE_DIR, 'package.json'), 'utf8')).version, THREE_URL = '/vendor/three-' + THREE_VER + '.min.js';
let threeJs = null;
function serveThree(req, res) {
  if (!threeJs) { const raw = fs.readFileSync(path.join(THREE_DIR, 'build', 'three.min.js')); threeJs = { raw, gz: require('zlib').gzipSync(raw, { level: 9 }) }; }
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, Object.assign({ 'Content-Type': 'application/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=604800, immutable', Vary: 'Accept-Encoding' }, gz ? { 'Content-Encoding': 'gzip' } : {}));
  res.end(gz ? threeJs.gz : threeJs.raw);
}
const PAGE_HEADERS = { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' };
function serveFile(res, file, type, extra) {
  let data;
  try { data = fs.readFileSync(file); } catch (e) { return send(res, 404, 'Not found'); }
  res.writeHead(200, Object.assign({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }, extra || {}));
  res.end(data);
}

const ROUTES = {
  'POST /api/operator': newOperator,
  'GET /api/scores': scoresApi,
  'POST /api/scores': postScore,
  'POST /api/admin/state': adminState,
  'POST /api/admin/challenge': (q, r) => challenge(q, r, false),
  'POST /api/admin/reserve': (q, r) => reserve(q, r, false),
  'POST /api/admin/metadata': (q, r) => createMetadata(q, r, false),
  'POST /api/admin/launched': (q, r) => launched(q, r, false),
  'POST /api/admin/release': (q, r) => releaseHold(q, r, false),
  'POST /api/launch/state': publicLaunchState,
  'POST /api/launch/challenge': (q, r) => challenge(q, r, true),
  'POST /api/launch/reserve': (q, r) => reserve(q, r, true),
  'POST /api/launch/metadata': (q, r) => createMetadata(q, r, true),
  'POST /api/launch/launched': (q, r) => launched(q, r, true),
  'POST /api/launch/release': (q, r) => releaseHold(q, r, true),
  'POST /api/admin/attach': adminAttach,
  'POST /api/admin/remove': adminRemove,
  'POST /api/admin/morse': adminMorse,
  'POST /api/admin/interrupt': adminInterrupt,
  'POST /api/admin/broadcast': adminBcast,
  'POST /api/admin/recording': adminRec,
  'POST /api/admin/prelaunch': adminPre,
  'POST /api/admin/teaser': adminTeaser,
  'POST /api/admin/visitors': adminVisitors,
  'POST /api/admin/xposts': adminXposts,
  'POST /api/admin/relays': adminRelays,
  'POST /api/admin/campaign': adminCamp,
  'POST /api/admin/campaign/edit': adminCampEdit,
  'POST /api/admin/campaign/send': adminCampSend,
  'POST /api/admin/xposted': adminXposted,
  'POST /api/admin/airplay': adminAir,
  'POST /api/admin/memo': adminMemo,
};
const server = http.createServer(async (req, res) => {
  try {
    const p = new URL(req.url, 'http://x').pathname, route = ROUTES[req.method + ' ' + p];
    if ((p === '/launch' || p === '/launch/') && teaserOn()) { res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }); return res.end(); } // the pad opens at go-live
    if (route) return await route(req, res);
    { const m = /^\/api\/rpc\/(mainnet|devnet)$/.exec(p); if (m && req.method === 'POST') return await rpcProxy(req, res, m[1]); }
    { const m = /^\/api\/pledge\/([1-9A-HJ-NP-Za-km-z]{32,44})(\/nonce)?$/.exec(p); if (m && req.method === 'POST') return await (m[2] ? pledgeNonce : pledgeMake)(req, res, m[1]); }
    { const m = /^\/api\/node\/([1-9A-HJ-NP-Za-km-z]{32,44})\/(nonce|jack|cmd)$/.exec(p); if (m && req.method === 'POST') return await (m[2] === 'nonce' ? nodeNonce : m[2] === 'jack' ? nodeJack : nodeCmd)(req, res, m[1]); }
    { const m = /^\/api\/antenna\/([1-9A-HJ-NP-Za-km-z]{32,44})\/(nonce|verify|signal)$/.exec(p); if (m && req.method === 'POST') return await (m[2] === 'nonce' ? antennaNonce : m[2] === 'verify' ? antennaVerify : antennaSignal)(req, res, m[1]); }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (p === '/api/state') return publicState(res);
    if (p === '/api/launch/recent') return publicRecent(req, res);
    if (p === '/api/stream') return signalStream(req, res);
    if (p === '/api/live') return await liveApi(req, res);
    if (p === '/api/logs') return await logsApi(req, res);
    if (p === '/api/chapters') return chaptersApi(req, res);
    if (p === '/api/watch') return await watchApi(req, res);
    { const wm = /^\/api\/watch\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(p); if (wm) return await watchCoinApi(req, res, wm[1]); }
    if (p === '/api/events') return eventsApi(req, res);
    if (p === '/og.png') return siteImage(req, res);
    { const sm = /^\/og\/([a-z]+)\/(\d{1,7})\/([A-Za-z0-9_-]{1,12})\.png$/.exec(p); if (sm) return shareImage(req, res, sm); }
    { const sm = /^\/s\/([a-z]+)\/(\d{1,7})\/([A-Za-z0-9_-]{1,12})$/.exec(p); if (sm) return sharePage(req, res, sm); }
    { const am = /^\/antenna\/(founder|A-\d{1,4}|[1-9A-HJ-NP-Za-km-z]{32,44}|\$?[A-Za-z0-9]{1,12})\/?$/i.exec(p); if (am) return antennaPage(req, res, decodeURIComponent(am[1])); }
    { const am = /^\/api\/antenna\/(founder|A-\d{1,4}|[1-9A-HJ-NP-Za-km-z]{32,44}|\$?[A-Za-z0-9]{1,12})$/i.exec(p); if (am) return await antennaApi(req, res, decodeURIComponent(am[1])); }
    { const am = /^\/og\/antenna\/([1-9A-HJ-NP-Za-km-z]{32,44})\.png$/.exec(p); if (am) return antennaImage(req, res, am[1]); }
    if (p === '/api/health') return send(res, 200, { ok: true });
    if (p === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n'); }
    if (p === THREE_URL) return serveThree(req, res);
    if (p === '/launch.js') {
      if (!fs.existsSync(LAUNCH_JS)) return send(res, 404, 'Not built yet. Run npm run build.');
      return serveFile(res, LAUNCH_JS, 'application/javascript; charset=utf-8');
    }
    let m = /^\/metadata\/([a-f0-9]{16})\.json$/.exec(p);
    if (m) return serveFile(res, path.join(META_DIR, m[1] + '.json'), 'application/json; charset=utf-8', { 'Access-Control-Allow-Origin': '*' });
    // The damaged tape recordings (built by tools/make-tapes.py).
    m = /^\/voice\/([a-z0-9-]{2,40}\.mp3|index\.json)$/.exec(p);
    if (m) return serveFile(res, path.join(PUBLIC, 'voice', m[1]), m[1].endsWith('.json') ? 'application/json; charset=utf-8' : 'audio/mpeg', { 'Cache-Control': 'public, max-age=3600' });
    m = /^\/tapes\/((?:tape|reel)\d{2}\.mp3|index\.json)$/.exec(p);
    if (m) return serveFile(res, path.join(PUBLIC, 'tapes', m[1]), m[1].endsWith('.json') ? 'application/json; charset=utf-8' : 'audio/mpeg', { 'Cache-Control': 'public, max-age=3600' });
    m = /^\/images\/([a-f0-9]{16})\.png$/.exec(p);
    if (m) return serveFile(res, path.join(IMG_DIR, m[1] + '.png'), 'image/png', { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=86400' });
    if (p === '/' || p === '/index.html') {
      let html; try { html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'); } catch (e) { return send(res, 404, 'Not found'); }
      const coin = currentCoin();
      const ogv = crypto.createHash('sha1').update((coin ? coin.mint + coin.symbol : '') + '|' + siteStatus(coin)).digest('hex').slice(0, 8);
      html = html.split('%OGV%').join(ogv).split('%THREE%').join(THREE_URL).split('%ORIGIN%').join(esc(baseUrl(req))).split('%TITLE%').join(esc(coin && coin.symbol ? (BRAND.title || BRAND.name) + ' · $' + coin.symbol : (BRAND.title || BRAND.name))).split('%BRAND%').join(esc(BRAND.name));
      res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }, PAGE_HEADERS));
      return res.end(html);
    }
    const s = STATIC[p];
    if (s) return serveFile(res, path.join(PUBLIC, s[0]), s[1], s[1].startsWith('text/html') ? Object.assign({}, PAGE_HEADERS, p.startsWith('/admin') ? { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' } : {}) : null);
    return send(res, 404, 'Not found');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'Server error.' });
  }
});

if (require.main === module) server.listen(PORT, '0.0.0.0', () => { if (adminOpen()) console.warn('ADMIN_OPEN is on: /admin accepts any password.'); console.log('NIGHTJAR listening on ' + PORT + ', data in ' + DATA_DIR + (env('ADMIN_TOKEN') || adminOpen() ? '' : ' (ADMIN_TOKEN not set: /admin is off)')); });
module.exports = server;
