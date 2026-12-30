// Station interruptions: NIGHTJAR cuts into its own routine. The screen drops to a test pattern of the station's own
// design, an alert tone of its own plays (deliberately not the real emergency alert tones), and a crawl runs along the
// bottom while the flat voice reads it. Then it drops back to the band.
//   - The admin sends one from /admin (played once per message, on every open receiver, and for 15 minutes after).
//   - The page makes its own on big moments, unless AUTO_INTERRUPTS=off: a page decoding, graduation, a strong buy or a
//     heavy sell (each at most once every 10 minutes per visitor), and holder milestones.
// INTERRUPTS=off turns every interruption off; VOICE=off keeps the crawl but not the voice.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var box = $('intr'); if (!box) return;
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('nj:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('nj:' + k, JSON.stringify(v)); } catch (e) { /* convenience only */ } }
  };
  var F = { interrupts: true, autoInterrupts: true, voice: true }, loadedAt = Date.now(), queue = [], showing = false, D = null;

  /* ---------- the test pattern ---------- */
  var cv = $('intrcv'), cx = cv.getContext('2d'), raf = 0, t0 = 0;
  var BARS = ['#ffe6bf', '#ffb547', '#7fe7ff', '#a8742f', '#ff5a5a', '#6e4a1c', '#2e6f86'];
  function pattern(now) {
    var dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var t = (now - t0) / 1000, top = H * 0.62, mid = H * 0.08, bw = W / BARS.length;
    // Bars, a strip of mirrored bars, then a dark band with grey steps.
    BARS.forEach(function (c, i) { cx.fillStyle = c; cx.fillRect(i * bw, 0, bw + 1, top); });
    BARS.slice().reverse().forEach(function (c, i) { cx.fillStyle = i % 2 ? '#05060c' : c; cx.fillRect(i * bw, top, bw + 1, mid); });
    cx.fillStyle = '#05060c'; cx.fillRect(0, top + mid, W, H - top - mid);
    for (var s = 0; s < 6; s++) { var v = 20 + s * 40; cx.fillStyle = 'rgb(' + v + ',' + Math.round(v * 0.8) + ',' + Math.round(v * 0.55) + ')'; cx.fillRect(W * 0.06 + s * (W * 0.88 / 6), top + mid + 18, W * 0.88 / 6 - 4, 26); }
    // The reticle and the station card in the middle.
    var cxm = W / 2, cym = top * 0.52, r = Math.min(W, H) * 0.24;
    cx.strokeStyle = 'rgba(5, 6, 12,.85)'; cx.lineWidth = 3;
    cx.beginPath(); cx.arc(cxm, cym, r, 0, Math.PI * 2); cx.stroke();
    cx.beginPath(); cx.arc(cxm, cym, r * 0.62, 0, Math.PI * 2); cx.stroke();
    cx.beginPath(); cx.moveTo(cxm - r * 1.2, cym); cx.lineTo(cxm + r * 1.2, cym); cx.moveTo(cxm, cym - r * 1.2); cx.lineTo(cxm, cym + r * 1.2); cx.stroke();
    var bwid = Math.min(W * 0.7, 520), bh = Math.min(120, H * 0.18);
    cx.fillStyle = '#05060c'; cx.fillRect(cxm - bwid / 2, cym - bh / 2, bwid, bh);
    cx.strokeStyle = '#ffb547'; cx.lineWidth = 2; cx.strokeRect(cxm - bwid / 2 + 6, cym - bh / 2 + 6, bwid - 12, bh - 12);
    cx.fillStyle = '#ffe6bf'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.font = Math.round(bh * 0.42) + 'px VT323, monospace'; cx.fillText('NIGHTJAR', cxm, cym - bh * 0.12);
    cx.fillStyle = '#ffb547'; cx.font = Math.round(bh * 0.2) + 'px VT323, monospace';
    var d = new Date(); cx.fillText('6.977 MHz   ' + d.toISOString().slice(11, 19) + ' UTC', cxm, cym + bh * 0.24);
    if (!calm) {
      // A tracking band rolling down, line jitter and specks of static.
      var y = ((t * 0.35) % 1.2 - 0.1) * H;
      cx.fillStyle = 'rgba(255, 243, 223,.10)'; cx.fillRect(0, y, W, 26);
      for (var k = 0; k < 14; k++) { var ly = Math.random() * H; cx.drawImage(cv, 0, ly * dpr, W * dpr, 3 * dpr, (Math.random() - 0.5) * 18, ly, W, 3); }
      cx.fillStyle = 'rgba(255,255,255,.5)';
      for (var n = 0; n < 220; n++) cx.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
      if (Math.random() < 0.04) { cx.fillStyle = 'rgba(5, 6, 12,.5)'; cx.fillRect(0, 0, W, H); }
      raf = requestAnimationFrame(pattern);
    }
  }

  /* ---------- showing one ---------- */
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  var closeNow = null;
  async function show(item) {
    showing = true;
    var R = window.NJ_RADIO, head = item.head || 'STATION INTERRUPTION';
    $('intrhead').textContent = head;
    $('intrsub').textContent = item.sub || (item.admin ? 'A message on 6.977 MHz' : '6.977 MHz');
    var crawl = $('intrtext'); crawl.textContent = item.text;
    var secs = Math.max(9, Math.min(34, 4 + item.text.length * 0.09));
    crawl.style.animationDuration = Math.max(8, item.text.length * 0.16 + 6) + 's';
    box.hidden = false; box.classList.remove('out'); void box.offsetWidth; box.classList.add('in');
    t0 = performance.now(); cancelAnimationFrame(raf); pattern(t0);
    $('intrsnd').hidden = !!(R && R.on());
    if (window.MF_APPS && window.MF_APPS.isOpen()) window.MF_APPS.close();
    var stopped = false, done;
    var finished = new Promise(function (ok) { done = ok; });
    closeNow = function () { stopped = true; if (R) R.hush(); done(); };
    (async function () {
      var a = R ? R.alarm(3.1) : { audible: false };
      await wait(3300); if (stopped) return;
      if (R && a.audible) await (item.clip && R.clip ? R.clip(item.clip, head + '. ' + item.text) : R.speak(head + '. ' + item.text, F.voice)); else await wait(secs * 1000 - 3300);
      if (!stopped) { await wait(1200); done(); }
    })();
    await finished;
    box.classList.remove('in'); box.classList.add('out');
    await wait(calm ? 0 : 420);
    box.hidden = true; cancelAnimationFrame(raf); showing = false; closeNow = null;
    if (window.NJ_TERM) window.NJ_TERM.out('interruption: ' + item.text, 'w');
    next();
  }
  $('intrclose').addEventListener('click', function () { if (closeNow) closeNow(); });
  $('intrsnd').addEventListener('click', function () { if (window.NJ_RADIO) { window.NJ_RADIO.enable(); this.hidden = true; } });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden && closeNow) closeNow(); });

  // Automatic interruptions wait for a quiet moment; one sent from /admin only waits for the intro or another interruption to finish.
  function busy(admin) {
    var intro = $('intro');
    if (showing || (intro && !intro.hidden)) return true;
    if (admin) return Date.now() - loadedAt < 2000;
    return (window.NJ_RADIO && window.NJ_RADIO.busy()) || Date.now() - loadedAt < 12000;
  }
  function next() {
    if (!queue.length) return;
    if (busy(queue[0].admin)) { setTimeout(next, queue[0].admin ? 600 : 2500); return; }
    if (queue[0].admin && window.NJ_RADIO && window.NJ_RADIO.hush) window.NJ_RADIO.hush();
    show(queue.shift());
  }
  function push(item) {
    if (!F.interrupts) return;
    if (queue.length > 3) queue.shift();
    if (item.admin) queue.unshift(item); else queue.push(item);
    next();
  }

  /* ---------- triggers ---------- */
  function throttled(key, ms) { var last = store.get(key, 0); if (Date.now() - last < ms) return true; store.set(key, Date.now()); return false; }
  function amt(v) { return v >= 100 ? Math.round(v) : v >= 1 ? v.toFixed(1) : v.toFixed(2); }
  function pct() { var b = D && D.breach; return b ? b.cipher.toFixed(1) : '0'; }
  var MILESTONES = [100, 250, 500, 1000, 2500, 5000, 10000];
  function onData(d) {
    if (!d) return; D = d;
    if (d.features) F = d.features;
    if (!F.interrupts) return;
    // From the admin.
    var m = d.interrupt;
    if (m && m.id && m.id > store.get('intr', 0)) {
      store.set('intr', m.id);
      if ((m.age != null ? m.age : Date.now() - m.at) < 15 * 60000) push({ text: m.text, admin: true });
    }
    // Holder milestones: the first count seen is only noted, so nobody gets an old milestone on arrival.
    var n = d.breach && d.breach.nodes;
    if (F.autoInterrupts && n != null) {
      var best = store.get('rxbest', null);
      if (best == null) store.set('rxbest', n);
      else if (n > best) {
        var hit = MILESTONES.filter(function (x) { return x > best && x <= n; }).pop();
        store.set('rxbest', n);
        if (hit) push({ head: 'ARRAY MILESTONE', text: hit.toLocaleString('en-US') + ' RECEIVERS ARE NOW LISTENING ON 6.977. NIGHTJAR HAS NEVER HAD THIS MANY EARS. THE PAD IS ' + pct() + '% DECODED.' });
      }
    }
  }
  document.addEventListener('mf:level', function (e) {
    if (!F.autoInterrupts) return;
    var lv = e.detail && e.detail.level, names = D && D.breach && D.breach.names;
    var name = names && names[lv] ? names[lv].toUpperCase() : 'A NEW PAGE';
    var text = lv === 5 ? 'NIGHTJAR IS SPEAKING IN PLAIN VOICE FOR THE FIRST TIME SINCE 1977. ALL RECEIVERS, LISTEN NOW. THE TRANSMISSION IS OPEN.'
      : lv > 5 ? name + ' HAS OPENED. A NEW TRANSMISSION IS AVAILABLE. TYPE LOGS TO READ IT.'
        : name + ' HAS DECODED. A NEW TRANSMISSION IS AVAILABLE. RECEIVERS, READ IT NOW.';
    setTimeout(function () { push({ head: lv === 5 ? 'PLAIN VOICE' : 'PAGE DECODED', text: text }); }, 2200);
  });
  document.addEventListener('mf:wire', function (e) {
    if (!F.autoInterrupts || Date.now() - loadedAt < 30000) return; // the opening run replays old trades; skip those
    var d = e.detail || {}, t = d.t || {}, v = +t.sol || 0;
    // A short pause first, so the peak or the static is seen on the band before the station cuts in.
    if (d.kind === 'whale' && v >= 5 && !throttled('intr-whale', 10 * 60000)) setTimeout(function () {
      push({ head: 'STRONG SIGNAL', text: 'A STRONG SIGNAL ON 6.977. RECEIVER ' + String(t.wallet || '').toUpperCase() + ' JUST SENT ' + amt(v) + ' SOL. THE PAD IS ' + pct() + '% DECODED.' }); }, 2600);
    if (d.kind === 'sell' && v >= 5 && !throttled('intr-dump', 10 * 60000)) setTimeout(function () {
      push({ head: 'INTERFERENCE', text: 'HEAVY INTERFERENCE ON 6.977. ' + amt(v) + ' SOL OF STATIC. RECEIVERS, HOLD POSITION. NIGHTJAR IS STILL READING.' }); }, 2600);
  });
  function hook() { if (window.MF_LIVE) window.MF_LIVE.on(onData); }
  window.addEventListener('load', hook);
  window.NJ_INTERRUPT = { show: function (text, head, clip) { push({ text: String(text).toUpperCase(), head: head, clip: clip }); } };
})();
