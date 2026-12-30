'use strict';
// WITNESS: the conduct record for every coin on the pad.
// From each coin's live safety numbers (dev holding, launch-block wallets, top 10, mint and freeze authority) it keeps
// a permanent public record: the dev's peak holding, alerts when the dev or the launch-block wallets sell, and each
// creator pledge with its signature and whether it was kept. Records only grow: an alert or a broken pledge is never
// removed when the numbers move back.
const fs = require('fs');

const DEV_SELL_STEP = 25;   // an alert each time the dev's holding falls another 25% from its peak
const LAUNCH_SELL_STEP = 25; // the same for the wallets that bought in the launch block
const MAX_ALERTS = 200;

// The grading rules. They are also published (and hashed) as the site's charter, so they can't change quietly.
function flagsOf(s, rec) {
  const f = [];
  if (!s) return f;
  if (s.mintRevoked === false) f.push({ k: 'mint', t: 'Mint authority not revoked: more coins can be printed' });
  if (s.freezeRevoked === false) f.push({ k: 'freeze', t: 'Freeze authority not revoked: wallets can be frozen' });
  if (s.launchHeldPct != null && s.launchHeldPct > 20) f.push({ k: 'bundle', t: 'Launch-block wallets still hold ' + Math.round(s.launchHeldPct) + '%' });
  if (s.devPct != null && s.devPct > 10) f.push({ k: 'dev', t: 'Creator holds ' + Math.round(s.devPct) + '%' });
  if (s.top10Pct != null && s.top10Pct > 50) f.push({ k: 'top10', t: 'Top 10 wallets hold ' + Math.round(s.top10Pct) + '%' });
  if (rec && rec.peakDev > 1 && s.devPct != null && s.devPct < rec.peakDev * 0.5) f.push({ k: 'devsold', t: 'Creator has sold over half their peak holding' });
  return f;
}
function gradeOf(flags, pledge) {
  if (pledge && pledge.state === 'broken') return 'broken';
  if (flags.length >= 2) return 'warning';
  if (flags.length === 1) return 'watch';
  return 'clean';
}

function makeConduct({ file }) {
  const read = () => { try { const d = JSON.parse(fs.readFileSync(file(), 'utf8')); return { coins: d.coins || {}, alerts: d.alerts || [], pledges: d.pledges || {} }; } catch (e) { return { coins: {}, alerts: [], pledges: {} }; } };
  const write = (d) => { const f = file(); fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); };

  // Takes the latest safety numbers for every coin ({ mint, symbol, safety }) and records what changed.
  function update(list) {
    const d = read(); let changed = false;
    const alert = (a) => { d.alerts.unshift(Object.assign({ at: Date.now() }, a)); d.alerts = d.alerts.slice(0, MAX_ALERTS); changed = true; };
    for (const c of list) {
      const s = c.safety; if (!s) continue;
      const r = d.coins[c.mint] || (d.coins[c.mint] = { peakDev: null, devStep: 0, peakLaunch: null, launchStep: 0, first: Date.now() });
      if (s.devPct != null) {
        if (r.peakDev == null || s.devPct > r.peakDev) { r.peakDev = s.devPct; changed = true; }
        const soldPct = r.peakDev > 0.5 ? (1 - s.devPct / r.peakDev) * 100 : 0, step = Math.floor(soldPct / DEV_SELL_STEP);
        if (step > r.devStep) { r.devStep = step; alert({ mint: c.mint, symbol: c.symbol, kind: 'devsell', text: 'Creator has sold ' + Math.min(100, step * DEV_SELL_STEP) + '% or more of their peak holding (' + r.peakDev.toFixed(1) + '% \u2192 ' + s.devPct.toFixed(1) + '% of supply)' }); }
        r.lastDev = s.devPct;
      }
      if (s.launchHeldPct != null) {
        if (r.peakLaunch == null || s.launchHeldPct > r.peakLaunch) { r.peakLaunch = s.launchHeldPct; changed = true; }
        const sold = r.peakLaunch > 1 ? (1 - s.launchHeldPct / r.peakLaunch) * 100 : 0, step = Math.floor(sold / LAUNCH_SELL_STEP);
        if (step > r.launchStep) { r.launchStep = step; alert({ mint: c.mint, symbol: c.symbol, kind: 'bundlesell', text: 'Launch-block wallets have sold ' + Math.min(100, step * LAUNCH_SELL_STEP) + '% or more of what they held (' + r.peakLaunch.toFixed(1) + '% \u2192 ' + s.launchHeldPct.toFixed(1) + '%)' }); }
      }
      const p = d.pledges[c.mint];
      if (p && p.state === 'active') {
        if (Date.now() > p.until) { p.state = 'kept'; p.endedAt = Date.now(); changed = true; alert({ mint: c.mint, symbol: c.symbol, kind: 'kept', text: 'Pledge kept: the creator held through ' + new Date(p.until).toISOString().slice(0, 10) }); }
        else if (s.devPct != null && p.startDev != null && s.devPct < p.startDev * (1 - p.maxSellPct / 100) - 0.01) {
          p.state = 'broken'; p.brokenAt = Date.now(); p.evidence = { startDev: p.startDev, devPct: s.devPct }; changed = true;
          alert({ mint: c.mint, symbol: c.symbol, kind: 'broken', text: 'PLEDGE BROKEN: the creator pledged to sell at most ' + p.maxSellPct + '% before ' + new Date(p.until).toISOString().slice(0, 10) + ', and their holding fell from ' + p.startDev.toFixed(1) + '% to ' + s.devPct.toFixed(1) + '% of supply' });
        }
        else if (s.devPct != null && p.startDev == null) { p.startDev = s.devPct; changed = true; }
      }
    }
    if (changed) write(d);
    return d;
  }
  const pledgeText = (host, mint, symbol, maxSellPct, days, nonce) => 'WITNESS pledge\n\nI created ' + (symbol ? '$' + symbol : 'this coin') + ' (' + mint + ').\nI pledge to sell at most ' + maxSellPct + '% of my holding in the next ' + days + ' days.\nWITNESS on ' + host + ' will watch my wallet and record publicly whether I keep it.\nThis costs nothing and sends no transaction.\n\nNonce: ' + nonce;
  function addPledge(mint, pl) {
    const d = read(); if (d.pledges[mint]) return false;
    d.pledges[mint] = Object.assign({ state: 'active', at: Date.now() }, pl);
    const r = d.coins[mint]; if (r && r.lastDev != null) d.pledges[mint].startDev = r.lastDev;
    d.alerts.unshift({ at: Date.now(), mint, symbol: pl.symbol, kind: 'pledge', text: 'Pledge made: sell at most ' + pl.maxSellPct + '% in ' + pl.days + ' days, signed by the creator' });
    write(d); return true;
  }
  return { update, read, addPledge, pledgeText };
}

module.exports = { makeConduct, flagsOf, gradeOf };
