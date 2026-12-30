// The antenna array. The founder coin is the station itself; every coin launched on the pad after it raises an
// antenna (A-01, A-02, …) that relays its own trades to the founder and boosts the station's signal.
// Live numbers for each antenna come from its own copy of the live feed, polled one antenna at a time and only
// while someone is watching, so a long array never multiplies the RPC load.
'use strict';

const TICK = 5000, MAX_LIVE = 30, WATCHED = 120000, RECENT = 10 * 60000;

// How much one antenna adds: 1 for being up, more for holders (up to +4) and for trades in the last 10 minutes (up to +2).
function weight(s) {
  if (!s) return 1;
  const h = s.holders || 0, recent = (s.trades || []).filter((t) => Date.now() - t.at < RECENT).length;
  return 1 + Math.min(4, h / 25) + Math.min(2, recent * 0.25);
}
// Array gain in dB: ten antennas that are only up give about +10 dB.
const gainDb = (ws) => Math.round(10 * Math.log10(1 + ws.reduce((a, w) => a + w, 0)) * 10) / 10;

function summarize(s) {
  if (!s || !s.coin) return null;
  return {
    holders: s.holders ? s.holders.count : null,
    mcapSol: s.mcapSol, mcapUsd: s.mcapUsd,
    progress: s.curve ? s.curve.progress : null, complete: s.curve ? !!s.curve.complete : null,
    venue: s.venue || null, links: s.links || null,
    trades: (s.trades || []).slice(0, 6).map((t) => ({ sig: String(t.sig || '').slice(0, 20), side: t.side, sol: t.sol, at: t.at })),
    safety: s.safety || null,
    at: Date.now(),
  };
}

function makeArray({ newFeed, roster, quiet }) {
  const feeds = new Map(), stats = new Map();
  let idx = 0, timer = null, lastView = 0, busy = false;

  async function tick() {
    if (busy || Date.now() - lastView > WATCHED) return;
    const list = roster().antennas.slice(-MAX_LIVE);
    const keep = new Set(list.map((a) => a.mint));
    for (const k of feeds.keys()) if (!keep.has(k)) { feeds.delete(k); stats.delete(k); }
    if (!list.length) return;
    const a = list[idx++ % list.length];
    busy = true;
    try {
      let f = feeds.get(a.mint);
      if (!f) { f = newFeed(); feeds.set(a.mint, f); }
      const s = summarize(await f.get({ mint: a.mint, symbol: a.symbol, name: a.name, dev: a.wallet }));
      if (s) stats.set(a.mint, s);
    } catch (e) { if (!quiet) console.error('antenna ' + a.mint + ':', e.message); } finally { busy = false; }
  }
  function view() {
    lastView = Date.now();
    if (!timer) { timer = setInterval(tick, TICK); if (timer.unref) timer.unref(); setTimeout(tick, 50).unref?.(); }
  }
  // What every receiver gets. founderSnap is the station's own live snapshot.
  function state(founderSnap) {
    const r = roster();
    const antennas = r.antennas.map((a, i) => {
      const s = stats.get(a.mint) || null, w = weight(s);
      return {
        n: i + 1, id: 'A-' + String(i + 1).padStart(2, '0'), mint: a.mint, symbol: a.symbol || '', name: a.name || '', at: a.at || null, from: a.from,
        holders: s ? s.holders : null, mcapSol: s ? s.mcapSol : null, mcapUsd: s ? s.mcapUsd : null, progress: s ? s.progress : null, complete: s ? s.complete : null,
        venue: s ? s.venue : null, links: s ? s.links : null, trades: s ? s.trades : [], safety: s ? s.safety : null, gain: Math.round(w * 10) / 10, live: !!s,
      };
    });
    const f = r.founder, fs = founderSnap && founderSnap.coin && f && founderSnap.coin.mint === f.mint ? founderSnap : null;
    return {
      founder: f ? { mint: f.mint, symbol: f.symbol || '', name: f.name || '', at: f.at || null, holders: fs && fs.holders ? fs.holders.count : null, mcapSol: fs ? fs.mcapSol : null, mcapUsd: fs ? fs.mcapUsd : null } : null,
      antennas, count: antennas.length, gainDb: gainDb(antennas.map((a) => a.gain)),
    };
  }
  return { view, state, tick, _stats: stats };
}

module.exports = { makeArray, weight, gainDb };
