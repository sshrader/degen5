// Creator signals: the wallet that launched a coin can prove it (by signing a message in Phantom) on that coin's
// antenna page, then send short signals that relay to the founder tower on every open receiver.
'use strict';

const crypto = require('crypto');
const bs58mod = require('bs58');
const bs58 = bs58mod.default || bs58mod;

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const NONCE_TTL = 5 * 60000, SESSION_TTL = 12 * 3600000;

// The message the wallet signs. It names the site, the coin and a one-time nonce, and asks for nothing else.
function message(host, mint, nonce) {
  return 'NIGHTJAR antenna\n\nSign in to send signals from your coin\u2019s antenna on ' + host + '.\nThis costs nothing and sends no transaction.\n\nCoin: ' + mint + '\nNonce: ' + nonce;
}
function verifySig(wallet, text, sig) {
  try {
    const pub = Buffer.from(bs58.decode(wallet)); if (pub.length !== 32) return false;
    let s; try { s = Buffer.from(bs58.decode(sig)); } catch (e) { s = Buffer.from(String(sig), 'base64'); }
    if (s.length !== 64) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, pub]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(text, 'utf8'), key, s);
  } catch (e) { return false; }
}

// What a signal may say: capitals, digits, spaces and . , ? ! ' - / only, 2 to 40 characters, and no links,
// handles or contract addresses, so the tower can't be used to advertise somewhere else.
const BLOCK = /(HTTP|WWW|\.COM|\.IO|\.XYZ|\.APP|\.FUN|\.NET|\.ORG|\.GG|T\.ME|DISCORD|TELEGRAM|PUMP\.|DEXSCREENER|JOIN\s+MY|AIRDROP|GIVEAWAY|SEND\s+SOL)/;
const SLURS = /\b(N[I1]GG|F[A4]GG?[O0]T|R[E3]T[A4]RD|K[I1]K[E3]|SP[I1]C|CH[I1]NK|TR[A4]NN)/;
function clean(text) {
  const t = String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (t.length < 2) return { error: 'Write a signal first.' };
  if (t.length > 40) return { error: 'Keep it to 40 characters.' };
  if (!/^[A-Z0-9 .,?!'\-/]+$/.test(t)) return { error: 'Use letters, numbers, spaces and . , ? ! \' - / only.' };
  if (BLOCK.test(t) || /[1-9A-HJ-NP-Z]{20,}/.test(t.replace(/ /g, ''))) return { error: 'Signals can\u2019t carry links, handles or addresses.' };
  if (SLURS.test(t)) return { error: 'The tower won\u2019t relay that.' };
  return { text: t };
}

function makeSignals({ secret, cooldownMs }) {
  const nonces = new Map();
  function nonce(mint) {
    const n = crypto.randomBytes(12).toString('hex');
    nonces.set(n, { mint, at: Date.now() });
    if (nonces.size > 5000) for (const [k, v] of nonces) if (Date.now() - v.at > NONCE_TTL) nonces.delete(k);
    return n;
  }
  function takeNonce(n, mint) {
    const v = nonces.get(n); nonces.delete(n);
    return !!v && v.mint === mint && Date.now() - v.at < NONCE_TTL;
  }
  const sign = (body) => crypto.createHmac('sha256', secret).update(body).digest('base64url');
  function session(mint, wallet) { const exp = Date.now() + SESSION_TTL, body = mint + '.' + wallet + '.' + exp; return body + '.' + sign(body); }
  function checkSession(tok, mint) {
    const p = String(tok || '').split('.'); if (p.length !== 4) return null;
    const body = p.slice(0, 3).join('.'), want = sign(body);
    if (want.length !== p[3].length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(p[3]))) return null;
    if (p[0] !== mint || Number(p[2]) < Date.now()) return null;
    return { mint: p[0], wallet: p[1] };
  }
  return { nonce, takeNonce, session, checkSession, cooldownMs };
}

module.exports = { makeSignals, message, verifySig, clean };
