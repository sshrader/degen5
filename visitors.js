// Unique visitors, for /admin. Each browser keeps a random id (localStorage) and sends it with its first look at the
// station; only a keyed hash of it is stored, never an IP address. Only browsers that run the page are counted.
'use strict';

const fs = require('fs');
const crypto = require('crypto');

const KEEP_DAYS = 120;
const day = (t) => new Date(t).toISOString().slice(0, 10);

function makeVisitors({ file, secret }) {
  let d = { days: {}, all: [] };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && j.days) d = { days: j.days, all: j.all || [] }; } catch (e) { /* new */ }
  const allSet = new Set(d.all), daySets = {};
  for (const k of Object.keys(d.days)) daySets[k] = new Set(d.days[k].ids || []);
  let dirty = false;

  const hash = (vid) => crypto.createHmac('sha256', secret).update(vid).digest('base64url').slice(0, 16);
  function seen(vid, view) {
    if (!/^[a-z0-9]{12,40}$/i.test(vid || '')) return;
    const k = day(Date.now()), h = hash(vid);
    if (!d.days[k]) { d.days[k] = { views: 0, ids: [] }; daySets[k] = new Set(); }
    if (view) { d.days[k].views++; dirty = true; }
    if (!daySets[k].has(h)) { daySets[k].add(h); dirty = true; }
    if (!allSet.has(h)) { allSet.add(h); dirty = true; }
  }
  function save() {
    if (!dirty) return;
    const keys = Object.keys(d.days).sort(), cut = keys.slice(0, Math.max(0, keys.length - KEEP_DAYS));
    cut.forEach((k) => { delete d.days[k]; delete daySets[k]; });
    for (const k of Object.keys(d.days)) d.days[k].ids = [...daySets[k]];
    d.all = [...allSet];
    try { fs.writeFileSync(file + '.tmp', JSON.stringify(d)); fs.renameSync(file + '.tmp', file); dirty = false; } catch (e) { console.error('visitors:', e.message); }
  }
  const timer = setInterval(save, 30000); if (timer.unref) timer.unref();
  function union(n) { const u = new Set(); for (let i = 0; i < n; i++) { const s = daySets[day(Date.now() - i * 86400000)]; if (s) for (const h of s) u.add(h); } return u.size; }
  function stats() {
    const today = day(Date.now()), yest = day(Date.now() - 86400000);
    const chart = []; for (let i = 13; i >= 0; i--) { const k = day(Date.now() - i * 86400000); chart.push({ day: k, unique: daySets[k] ? daySets[k].size : 0, views: d.days[k] ? d.days[k].views : 0 }); }
    return { today: daySets[today] ? daySets[today].size : 0, yesterday: daySets[yest] ? daySets[yest].size : 0, last7: union(7), last30: union(30), all: allSet.size, viewsToday: d.days[today] ? d.days[today].views : 0, chart };
  }
  return { seen, stats, save };
}

module.exports = { makeVisitors };
