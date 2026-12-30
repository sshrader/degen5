// The launch campaign: posts for X spread over the pre-launch countdown, ending with the go-live post.
// Each post can be posted by hand from /admin/xpost when it is due, or automatically if X API keys are set
// (X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET) and auto-post is switched on.
'use strict';

const crypto = require('crypto');
const { toMorse } = require('./xposts');

const H = 3600000, M = 60000;
// [key, time before go-live, title, include the site link by default]
const PLAN = [
  ['t-36h', 36 * H, '36 hours out'], ['t-30h', 30 * H, '30 hours out'], ['t-24h', 24 * H, '24 hours out'], ['t-18h', 18 * H, '18 hours out'],
  ['t-12h', 12 * H, '12 hours out'], ['t-6h', 6 * H, '6 hours out'], ['t-3h', 3 * H, '3 hours out'], ['t-1h', H, '1 hour out', true],
  ['t-30m', 30 * M, '30 minutes out'], ['t-10m', 10 * M, '10 minutes out'], ['t-0', 0, 'Go-live', true],
];
const tapeLine = (tapes, n) => { const t = tapes && tapes[n - 1]; return t ? '[tape ' + String(n).padStart(2, '0') + ', damaged]\n\n\u201C' + t.text + '\u201D' : ''; };

function textFor(key, ctx) {
  const tapes = ctx.tapes || [];
  switch (key) {
    case 't-36h': return '6.977 MHz has been silent since 1977.\n\nSomething is warming up on the band.\n\nThe carrier returns in 36 hours.';
    case 't-30h': return (tapeLine(tapes, 1) || 'This is relay ten.') + '\n\n30 hours.';
    case 't-24h': return '24 hours.\n\nEvery night at 03:00 UTC, a numbers station called NIGHTJAR read five-digit groups to no one.\n\nTomorrow it reads to you.';
    case 't-18h': return (tapeLine(tapes, 5) || 'We switched it off. It kept reading.') + '\n\n18 hours.';
    case 't-12h': return '12 hours until the carrier returns.\n\nWhen it does, every coin launched on the pad raises an antenna, and every antenna boosts the signal.';
    case 't-6h': return 'Intercepted on 6.977 MHz:\n\n' + toMorse('NIGHTJAR') + '\n\n6 hours.';
    case 't-3h': return '3 hours.\n\nReceivers, stand by.';
    case 't-1h': return '1 hour.\n\nTune to 6.977 MHz and turn the sound on.\nThe countdown is live.';
    case 't-30m': return (tapeLine(tapes, 14) || 'Do not tune away.') + '\n\n30 minutes.';
    case 't-10m': return '10 minutes.\n\nThe buoy is still transmitting.';
    case 't-0': { const c = ctx.coin; return 'The carrier is back.\nNIGHTJAR is on air.' + (c ? '\n\n' + (c.symbol ? '$' + c.symbol + '\n' : '') + 'CA: ' + c.mint : ''); }
  }
  return '';
}

// A fresh campaign for a go-live time: only the posts still ahead of now, plus one to open the campaign right away
// if the countdown starts between two marks.
function build(until, now, ctx) {
  const posts = [];
  const ahead = PLAN.filter((p) => until - p[1] > now + 60000);
  const first = ahead[0];
  if (!first || until - now - first[1] > 2 * H) {
    const h = Math.round((until - now) / H);
    if (h >= 1) posts.push({ key: 'start', at: now + 60000, title: 'Countdown starts', text: '6.977 MHz has been silent since 1977.\n\nSomething is warming up on the band.\n\nThe carrier returns in ' + h + (h === 1 ? ' hour.' : ' hours.'), link: false, status: 'pending' });
  }
  ahead.forEach((p) => posts.push({ key: p[0], at: until - p[1], title: p[2], text: textFor(p[0], ctx), link: !!p[3], status: 'pending', auto: p[0] === 't-0' ? 'ca' : undefined }));
  return posts;
}
// The go-live post is written when it goes out, so it carries the founder's contract address.
function refresh(post, ctx) { if (post.key === 't-0' && !post.edited) post.text = textFor('t-0', ctx); return post; }

/* ---------- posting to X with OAuth 1.0a (user context) ---------- */
const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
function oauthHeader(method, url, keys, extra, fixed) {
  const o = Object.assign({ oauth_consumer_key: keys.key, oauth_nonce: crypto.randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: keys.token, oauth_version: '1.0' }, fixed || {});
  const all = Object.assign({}, extra || {}, o);
  const params = Object.keys(all).sort().map((k) => enc(k) + '=' + enc(all[k])).join('&');
  const base = method.toUpperCase() + '&' + enc(url) + '&' + enc(params);
  o.oauth_signature = crypto.createHmac('sha1', enc(keys.secret) + '&' + enc(keys.tokenSecret)).update(base).digest('base64');
  return { header: 'OAuth ' + Object.keys(o).sort().map((k) => enc(k) + '="' + enc(o[k]) + '"').join(', '), signature: o.oauth_signature, base };
}
function xKeys(env) {
  const k = { key: env.X_API_KEY, secret: env.X_API_SECRET, token: env.X_ACCESS_TOKEN, tokenSecret: env.X_ACCESS_SECRET };
  return k.key && k.secret && k.token && k.tokenSecret ? k : null;
}
async function postToX(text, env) {
  const keys = xKeys(env); if (!keys) throw new Error('X API keys are not set.');
  const url = (env.X_API_BASE || 'https://api.x.com') + '/2/tweets';
  const r = await fetch(url, { method: 'POST', headers: { Authorization: oauthHeader('POST', url, keys).header, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.data || !j.data.id) throw new Error('X said ' + r.status + ': ' + (j.detail || j.title || (j.errors && j.errors[0] && j.errors[0].message) || 'no post id'));
  return j.data.id;
}

module.exports = { PLAN, build, refresh, textFor, oauthHeader, xKeys, postToX };
