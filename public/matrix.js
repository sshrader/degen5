// The NIGHTJAR receiver. The opening run tunes in and adds the visitor's receiver to the array, then shows the real decode:
// the one-time pad is the coin's bonding curve, pages are real buys, static is real sells. The story itself is fiction.
// (Internal names such as breach, cipher and pulse are kept from the engine this grew out of.)
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var narrow = window.matchMedia && window.matchMedia('(max-width: 860px)').matches;
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var running = false, skip = false, skipped = false, started = Date.now();
  var D = null, op = 0, coin = null; // latest /api/live, this visitor's operator number, the coin

  /* ---------- helpers ---------- */
  var HEX = '0123456789abcdef', B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function rnd(n) { return Math.floor(Math.random() * n); }
  function pick(s, n) { var o = ''; for (var i = 0; i < n; i++) o += s[rnd(s.length)]; return o; }
  function hex(n) { return pick(HEX, n); }
  function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
  function fmt(n) { return Number(n).toLocaleString(); }
  function short(a) { return a ? a.slice(0, 4) + '…' + a.slice(-4) : ''; }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, skip ? 0 : calm ? Math.min(ms, 120) : ms); }); }
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('nj:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('nj:' + k, JSON.stringify(v)); } catch (e) { /* convenience only */ } }
  };

  /* ---------- the log ---------- */
  var log = $('log');
  function nearBottom() { return log.scrollHeight - log.scrollTop - log.clientHeight < 80; }
  function add(cls) {
    var stick = nearBottom(), p = document.createElement('p');
    if (cls) p.className = cls;
    log.appendChild(p);
    while (log.childNodes.length > 600) log.removeChild(log.firstChild);
    if (stick) log.scrollTop = log.scrollHeight;
    return p;
  }
  function out(t, cls) { var p = add(cls); p.textContent = t; log.scrollTop = log.scrollHeight; return p; }
  function type(t, cls, cps) {
    var p = add(cls);
    if (skip || calm) { p.textContent = t; return Promise.resolve(p); }
    var i = 0, step = Math.max(1, Math.round((cps || 90) / 60));
    p.classList.add('cur');
    return new Promise(function (ok) {
      (function tick() {
        i = Math.min(t.length, i + step); p.textContent = t.slice(0, i); log.scrollTop = log.scrollHeight;
        if (i < t.length && !skip) requestAnimationFrame(tick); else { p.textContent = t; p.classList.remove('cur'); ok(p); }
      })();
    });
  }
  function gap() { add('gap'); }
  function bar(label, ms, cls) {
    var p = add(cls), w = narrow ? 14 : 28, t0 = performance.now();
    return new Promise(function (ok) {
      (function tick(now) {
        var f = skip || calm ? 1 : Math.max(0, Math.min(1, (now - t0) / ms));
        var shown = f < 1 ? Math.min(f, Math.pow(f, 1.4) + Math.sin(f * 17) * 0.02) : 1, n = Math.round(shown * w);
        p.textContent = pad(label, narrow ? 0 : 30) + (narrow ? '\n' : '') + '[' + Array(n + 1).join('#') + Array(w - n + 1).join('.') + '] ' + pad(Math.round(shown * 100) + '%', 4);
        log.scrollTop = log.scrollHeight;
        if (f < 1) requestAnimationFrame(tick); else ok(p);
      })(t0);
    });
  }
  function link(state, txt) { var l = $('link'); l.className = 'link ' + state; $('linktxt').textContent = txt; }
  function flicker() { if (calm) return; var c = $('crt'); c.classList.remove('flick'); void c.offsetWidth; c.classList.add('flick'); }

  /* ---------- instrument 1: the one-time pad. Decoded digits are the bonding curve's progress. ---------- */
  // Five groups of five digits per row, like the station reads them.
  var cv = $('cipher'), cx = cv.getContext('2d'), COLS = 29, ROWS = 14, slots = [];
  for (var r0 = 0; r0 < ROWS; r0++) for (var c0 = 0; c0 < COLS; c0++) if (c0 % 6 !== 5) slots.push(r0 * COLS + c0);
  var CELLS = slots.length, order = [], glyph = [], cipherShown = 0, cipherTarget = 0;
  (function () {
    // A fixed scatter, so the same digits decode in the same order on every visit.
    var seed = 7; var r = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (var i = 0; i < CELLS; i++) { order.push(i); glyph.push(String(Math.floor(r() * 10))); }
    for (i = CELLS - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
  })();
  var rank = []; order.forEach(function (c, i) { rank[c] = i; });
  var noise = []; for (var n0 = 0; n0 < CELLS; n0++) noise.push(String(rnd(10)));
  var padFlash = 0;
  function drawCipher() {
    var W = cv.width, H = cv.height, cw = W / COLS, ch = H / ROWS, done = Math.round(CELLS * cipherShown / 100);
    cx.fillStyle = '#05060c'; cx.fillRect(0, 0, W, H);
    cx.font = Math.round(ch * 0.95) + 'px VT323, monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    for (var i = 0; i < CELLS; i++) {
      var sl = slots[i], x = (sl % COLS) * cw + cw / 2, y = Math.floor(sl / COLS) * ch + ch / 2;
      if (rank[i] < done) { cx.fillStyle = rank[i] > done - 6 || (padFlash > 0 && rank[i] > done - 40) ? '#ffe6bf' : '#ffb547'; cx.fillText(glyph[i], x, y); }
      else { if (!calm && Math.random() < 0.07) noise[i] = String(rnd(10)); cx.fillStyle = '#3a2a12'; cx.fillText(noise[i], x, y); }
    }
    if (padFlash > 0) padFlash--;
    $('ciphpct').textContent = cipherShown.toFixed(1) + '% decoded';
  }

  /* ---------- instrument 2: the pages ---------- */
  var NAMES = ['Receiver log 0', 'Page 1: the date', 'Page 2: the position', 'Page 3: the receivers', 'Page 4: the ledger', 'Plain voice', 'Second carrier', 'The buoy', 'Below the buoy', 'Sign-off'];
  function drawWalls(b) {
    var ol = $('fw'); ol.textContent = '';
    var level = b ? b.level : 0, names = (b && b.names) || NAMES;
    for (var i = 1; i < names.length; i++) {
      var li = document.createElement('li'), st = i <= level ? 'down' : i === level + 1 && b && b.stage !== 'idle' ? 'active' : 'sealed';
      li.className = st;
      var a = document.createElement('span'); a.textContent = names[i]; li.appendChild(a);
      var s = document.createElement('span'); s.className = 'st';
      s.textContent = st === 'down' ? 'decoded' : st === 'active' ? (b.next && b.next.need ? 'at ' + b.next.need : 'active') : 'sealed';
      li.appendChild(s); ol.appendChild(li);
    }
    $('ciphnext').textContent = !b || b.stage === 'idle' ? 'no carrier yet' : b.stage === 'curve' ? 'page ' + Math.min(4, level + 1) + ' next' : b.stage === 'done' ? 'signed off' : 'plain voice';
  }

  /* ---------- instrument 3: the array. Receivers are holders; real trades travel between the station and them. ---------- */
  var bv = $('botnet'), bx = bv.getContext('2d'), dots = [], pulses = [], rings = [], mine = null, packetTimes = [];
  function layDots(n) {
    var want = Math.min(260, Math.max(0, n)), seed = 11;
    var r = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    dots = [];
    for (var i = 0; i < want; i++) { var a = r() * Math.PI * 2, d = 0.22 + Math.sqrt(r()) * 0.78; dots.push({ x: 0.5 + Math.cos(a) * d * 0.47, y: 0.5 + Math.sin(a) * d * 0.44, lit: 0 }); }
  }
  function pulse(kind, t) {
    // receiver.js (the 3D view) and radio.js (sound) turn these into signals and static.
    try { document.dispatchEvent(new CustomEvent('mf:wire', { detail: { kind: kind, t: t || null } })); } catch (e) { /* old browser: 2D only */ }
    var to = kind === 'mine' && mine ? mine : dots.length ? dots[rnd(dots.length)] : { x: Math.random(), y: Math.random() };
    pulses.push({ to: to, kind: kind, t: 0 });
    if (kind !== 'sell') rings.push({ t: 0, kind: kind });
    if (kind === 'buy' || kind === 'whale') padFlash = 8;
    if (kind !== 'mine') packetTimes.push(Date.now());
  }
  function drawBotnet(dt) {
    var W = bv.width, H = bv.height, cxm = W / 2, cym = H / 2;
    bx.fillStyle = '#05060c'; bx.fillRect(0, 0, W, H);
    // Radio waves leave the station on every page sent.
    rings = rings.filter(function (g) { g.t += dt / 1600; return g.t < 1; });
    rings.forEach(function (g) {
      bx.strokeStyle = 'rgba(255, 181, 71,' + (0.5 * (1 - g.t)).toFixed(3) + ')'; bx.lineWidth = g.kind === 'whale' ? 2.5 : 1.2;
      bx.beginPath(); bx.ellipse(cxm, cym, g.t * W * 0.5, g.t * H * 0.5, 0, 0, Math.PI * 2); bx.stroke();
    });
    bx.lineWidth = 1;
    dots.forEach(function (d) {
      d.lit = Math.max(0, d.lit - dt / 700);
      bx.fillStyle = d.lit > 0 ? '#ffe6bf' : '#a8742f'; var s = d.lit > 0 ? 4 : 3;
      bx.fillRect(d.x * W - s / 2, d.y * H - s / 2, s, s);
    });
    if (mine) { bx.fillStyle = '#7fe7ff'; bx.fillRect(mine.x * W - 3, mine.y * H - 3, 6, 6); }
    pulses = pulses.filter(function (p) { p.t += dt / 900; if (p.t >= 1 && p.kind !== 'sell') p.to.lit = 1; return p.t < 1; });
    pulses.forEach(function (p) {
      if (p.kind === 'sell') {
        // Static: a jagged burst at the receiver.
        bx.strokeStyle = 'rgba(127, 231, 255,' + (0.8 * (1 - p.t)).toFixed(3) + ')'; bx.beginPath();
        for (var k = 0; k < 6; k++) { var a = Math.random() * 6.28, r = 4 + Math.random() * 14; bx.moveTo(p.to.x * W, p.to.y * H); bx.lineTo(p.to.x * W + Math.cos(a) * r, p.to.y * H + Math.sin(a) * r); }
        bx.stroke(); return;
      }
      var x = cxm + (p.to.x * W - cxm) * p.t, y = cym + (p.to.y * H - cym) * p.t;
      bx.fillStyle = p.kind === 'whale' ? '#ffffff' : '#ffe6bf';
      var s = p.kind === 'whale' ? 6 : 4; bx.fillRect(x - s / 2, y - s / 2, s, s);
    });
    // NIGHTJAR's mast, in the middle.
    bx.strokeStyle = '#ffb547'; bx.beginPath(); bx.moveTo(cxm, cym - 14); bx.lineTo(cxm - 8, cym + 12); bx.moveTo(cxm, cym - 14); bx.lineTo(cxm + 8, cym + 12);
    bx.moveTo(cxm - 5, cym + 2); bx.lineTo(cxm + 5, cym + 2); bx.stroke();
    bx.fillStyle = '#ffe6bf'; bx.fillRect(cxm - 2, cym - 17, 4, 4);
    var now = Date.now(); packetTimes = packetTimes.filter(function (t) { return now - t < 60000; });
    $('pkts').textContent = packetTimes.length + ' signal' + (packetTimes.length === 1 ? '' : 's') + ' / min';
  }
  // Dots are holders when the RPC can count them; otherwise the wallets seen trading plus this site's operators.
  var walletsSeen = {};
  function drawNodes(b, trades) {
    (trades || []).forEach(function (t) { walletsSeen[t.wallet] = 1; });
    var n = b && b.nodes != null ? b.nodes : null, o = b ? b.operators : 0, w = Object.keys(walletsSeen).length;
    $('nodes').textContent = n != null ? fmt(n) + ' receivers' : w ? fmt(w) + ' wallets heard' : o ? fmt(o) + ' listening here' : '– receivers';
    layDots(n != null ? n : w + (o || 0));
  }

  function setCipher(v, idle) {
    cipherTarget = v;
    var st = { pct: v, idle: !!idle }; window.MF_VIEW_STATE = st;
    try { document.dispatchEvent(new CustomEvent('mf:cipher', { detail: st })); } catch (e) { /* no 3D view */ }
  }

  /* ---------- one loop for all three ---------- */
  var last = 0, lastT = performance.now();
  function frame(now) {
    var dt = now - lastT; lastT = now;
    if (cipherShown !== cipherTarget) { var d = cipherTarget - cipherShown; cipherShown = Math.abs(d) < 0.05 ? cipherTarget : cipherShown + d * Math.min(1, dt / 500); }
    if (now - last > 70) { last = now; drawCipher(); }
    if (bv.offsetParent) drawBotnet(dt);
    var s = Math.floor((Date.now() - started) / 1000);
    $('clock').textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(function (n) { return n < 10 ? '0' + n : n; }).join(':');
    requestAnimationFrame(frame);
  }

  /* ---------- data ---------- */
  window.NJ_VID = window.NJ_VID || (function () { try { var v = localStorage.getItem('nj:vid'); if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); localStorage.setItem('nj:vid', v); } return v; } catch (e) { return ''; } })();
  var firstData = fetch('/api/live?r=' + (window.NJ_TAB || (window.NJ_TAB = Math.random().toString(16).slice(2, 14).padEnd(12, '0'))) + '&v=' + window.NJ_VID + '&view=1').then(function (r) { return r.json(); }).catch(function () { return null; });
  function operatorNumber() {
    var n = store.get('op', 0);
    if (n) return Promise.resolve(n);
    return fetch('/api/operator', { method: 'POST' }).then(function (r) { return r.json(); }).then(function (j) { store.set('op', j.n); return j.n; }).catch(function () { return 0; });
  }
  function stageLine(b) {
    if (!b || b.stage === 'idle') return 'No carrier yet. NIGHTJAR has not read the address on air.';
    if (b.stage === 'curve') return 'The pad is ' + b.cipher.toFixed(1) + '% decoded. ' + (b.next ? b.next.name.replace(/:.*/, '') + ' decodes at ' + b.next.need.replace(' decoded', '') + '. ' : '') + 'Every buy is another page of the key.';
    if (b.stage === 'vault') return 'NIGHTJAR is speaking in plain voice. ' + (b.next ? b.next.name + ' at ' + b.next.need + '.' : '');
    return 'NIGHTJAR has signed off. See you at 03:00.';
  }
  function apply(d) {
    D = d; feedRain(d);
    if (d && d.coin) {
      coin = d.coin;
      var pb = $('payload'); pb.textContent = coin.symbol ? '$' + coin.symbol : 'payload'; pb.hidden = false;
    }
    var b = d && d.breach;
    if (!running) setCipher(b ? b.cipher : 0, !b || b.stage === 'idle');
    drawWalls(b); drawNodes(b, d && d.trades);
  }

  /* ---------- falling characters, cut from the coin's real transaction signatures and wallets ---------- */
  var rainPool = '';
  function feedRain(d) {
    // Every character becomes a digit, so the rain is numbers read off the real chain.
    var t = (d && d.trades) || [], s = t.map(function (x) { return x.sig + x.wallet.replace('…', ''); }).join('');
    if (d && d.coin) s += d.coin.mint;
    if (s.length > 40) rainPool = s.replace(/./g, function (ch) { return String(ch.charCodeAt(0) % 10); });
  }
  // The transition: radio rings pulse out from the middle while stacked oscilloscope traces sweep the screen,
  // their heights read from digits of the coin's real transaction signatures. Then every trace collapses into the
  // one carrier line, which shrinks to a dot and blinks out, like an old tube switching off.
  function rain(ms) {
    var c = $('rain');
    if (calm || !ms) return Promise.resolve();
    c.hidden = false; c.classList.remove('fade');
    var dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth || window.innerWidth, H = c.clientHeight || window.innerHeight;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    var x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    var gap = W < 600 ? 26 : 34, n = Math.max(8, Math.floor(H / gap)), pool = rainPool || '3141592653589793238462643383279502884197', k0 = rnd(pool.length);
    var lines = [];
    for (var i = 0; i < n; i++) {
      var d = +pool[(k0 + i * 7) % pool.length] || 0;
      lines.push({ amp: 0.25 + d / 9 * 0.75, freq: 0.008 + ((k0 + i) % 5) * 0.004 + d * 0.0006, speed: 2 + (d % 4) * 1.3, ph: i * 1.7, burst: (+pool[(k0 + i * 3 + 1) % pool.length] || 0) / 9 });
    }
    var cx = W / 2, cy = H / 2, t0 = performance.now(), last = t0, ringsT = [];
    x.fillStyle = '#030409'; x.fillRect(0, 0, W, H);
    return new Promise(function (done) {
      var ended = false;
      function end() { if (ended) return; ended = true; c.classList.add('fade'); setTimeout(function () { c.hidden = true; c.classList.remove('fade'); }, 520); done(); }
      // Whatever happens, the transition clears itself: a safety timer, and any drawing error ends it.
      setTimeout(end, ms + 1500);
      (function tick(now) {
        if (ended) return;
        try { draw(now); } catch (e) { end(); return; }
        if ((now - t0) / ms < 1) requestAnimationFrame(tick); else end();
      })(t0);
      function draw(now) {
        // A frame's timestamp can be slightly earlier than t0, so time never goes below zero.
        var el = Math.max(0, now - t0), f = Math.min(1, el / ms), t = el / 1000;
        last = now;
        x.fillStyle = 'rgba(3, 4, 9, 0.35)'; x.fillRect(0, 0, W, H);
        // Phases: spread out (0 to 0.18), full signal (to 0.68), collapse to the carrier (to 0.9), shrink to a dot (to 1).
        var spread = f < 0.18 ? f / 0.18 : f < 0.68 ? 1 : f < 0.9 ? 1 - (f - 0.68) / 0.22 : 0;
        var ease = spread * spread * (3 - 2 * spread), energy = f < 0.68 ? Math.min(1, f / 0.12) : Math.max(0, 1 - (f - 0.68) / 0.22);
        var shrink = f < 0.9 ? 1 : Math.max(0, 1 - (f - 0.9) / 0.1);
        // Rings from the mast, every quarter second while the signal is up.
        if (f < 0.7 && (!ringsT.length || t - ringsT[ringsT.length - 1] > 0.25)) ringsT.push(t);
        var maxR = Math.sqrt(cx * cx + cy * cy);
        ringsT.forEach(function (rt) {
          var a = (t - rt) / 1.6; if (a < 0 || a > 1) return;
          x.strokeStyle = 'rgba(255, 181, 71,' + (0.35 * (1 - a) * Math.max(0.2, energy)).toFixed(3) + ')'; x.lineWidth = 2;
          x.beginPath(); x.arc(cx, cy, a * maxR, 0, Math.PI * 2); x.stroke();
        });
        // The traces.
        var half = (W / 2) * shrink;
        lines.forEach(function (L, i) {
          var off = (i - (n - 1) / 2) * gap * ease, y0 = cy + off, A = gap * 0.55 * L.amp * energy;
          var hot = Math.abs(off) < 1 || (L.burst > 0.7 && energy > 0.5);
          x.strokeStyle = hot ? '#ffe6bf' : 'rgba(255, 181, 71,' + (0.45 + 0.5 * L.amp).toFixed(2) + ')';
          x.lineWidth = hot ? 2 : 1.4; x.beginPath();
          for (var px = cx - half; px <= cx + half; px += 4) {
            var u = (px - cx) / (W / 2), env = Math.pow(Math.max(0, 1 - u * u), 0.6);
            // A carrier with bursts, like the station between groups.
            var b = 0.4 + 0.6 * Math.pow(Math.abs(Math.sin(px * 0.004 + t * L.speed * 0.5 + L.ph)), 3);
            var y = y0 + env * b * A * Math.sin(px * L.freq + t * L.speed * 3 + L.ph) + (Math.random() - 0.5) * 2 * energy;
            if (px === cx - half) x.moveTo(px, y); else x.lineTo(px, y);
          }
          x.stroke();
        });
        if (f >= 0.9) { x.fillStyle = '#fff3df'; x.beginPath(); x.arc(cx, cy, 2 + 3 * shrink, 0, Math.PI * 2); x.fill(); }
      }
    });
  }

  /* ---------- the wake-up intro: once per visitor, then straight to the console ---------- */
  function typeInto(box, text, cls, cps) {
    var p = document.createElement('p'); if (cls) p.className = cls; box.appendChild(p);
    if (skip || calm) { p.textContent = text; return Promise.resolve(); }
    var i = 0;
    return new Promise(function (ok) {
      var iv = setInterval(function () { i++; p.textContent = text.slice(0, i) + (i < text.length ? '\u2588' : ''); if (i >= text.length || skip) { p.textContent = text; clearInterval(iv); ok(); } }, 1000 / (cps || 22));
    });
  }
  // The tuning dial behind the intro: a needle sweeps the band through static and locks on 6.977.
  function dial(box) {
    var c = $('dial'); if (!c) return function () {};
    var dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth || window.innerWidth, H = c.clientHeight || window.innerHeight;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    var x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    var t0 = performance.now(), stop = false, lockAt = calm ? 0 : 5200;
    function draw(now) {
      if (stop) return;
      var t = Math.max(0, now - t0), lockF = Math.min(1, t / lockAt || 1), ease = 1 - Math.pow(1 - lockF, 3);
      var f = 5.9 + ease * (6.977 - 5.9) + (lockF < 1 ? Math.sin(t / 140) * 0.06 * (1 - lockF) : 0);
      x.clearRect(0, 0, W, H);
      var y = H - (W < 600 ? 52 : 74), left = W * 0.08, right = W * 0.92, span = right - left;
      var fx = function (v) { return left + (v - 5.5) / (8.0 - 5.5) * span; };
      // Scale, with every 0.1 MHz ticked and each MHz numbered.
      x.strokeStyle = 'rgba(255, 181, 71,.35)'; x.fillStyle = 'rgba(255, 181, 71,.55)'; x.font = '16px VT323, monospace'; x.textAlign = 'center';
      x.beginPath(); x.moveTo(left, y); x.lineTo(right, y); x.stroke();
      for (var v = 55; v <= 80; v++) { var px = fx(v / 10), big = v % 10 === 0; x.beginPath(); x.moveTo(px, y); x.lineTo(px, y - (big ? 14 : 6)); x.stroke(); if (big) x.fillText((v / 10).toFixed(0) + ' MHz', px, y + 20); }
      // Static: a noisy trace above the scale that calms as the needle locks.
      x.strokeStyle = 'rgba(255, 181, 71,.6)'; x.beginPath();
      var amp = (W < 600 ? 22 : 34) * (1 - ease * 0.85);
      for (var px2 = left; px2 <= right; px2 += 3) {
        var near = Math.exp(-Math.pow((px2 - fx(6.977)) / 40, 2)) * ease;
        var yy = y - (W < 600 ? 44 : 64) + (Math.random() - 0.5) * amp - near * ((W < 600 ? 22 : 34) + Math.sin(t / 60 + px2 / 6) * (W < 600 ? 10 : 16));
        if (px2 === left) x.moveTo(px2, yy); else x.lineTo(px2, yy);
      }
      x.stroke();
      // The needle.
      var nx = fx(f);
      x.strokeStyle = lockF >= 1 ? '#ffe6bf' : '#ff5a5a'; x.lineWidth = 2; x.beginPath(); x.moveTo(nx, y - (W < 600 ? 80 : 110)); x.lineTo(nx, y + 6); x.stroke(); x.lineWidth = 1;
      x.fillStyle = lockF >= 1 ? '#ffe6bf' : '#ffb547'; x.font = '22px VT323, monospace'; x.fillText(f.toFixed(3) + ' MHz', nx, y - (W < 600 ? 86 : 118));
      if (lockF >= 1 && !box.locked) { box.locked = true; try { document.dispatchEvent(new CustomEvent('nj:locked')); } catch (e) { /* fine */ } }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
    return function () { stop = true; };
  }
  function intro() {
    return new Promise(function (done) {
      var box = $('intro'), txt = $('introtext'), over = false, stopDial = function () {};
      txt.textContent = ''; $('introstat').textContent = ''; $('choice').hidden = true; box.hidden = false; skip = false; box.locked = false;
      stopDial = dial(box);
      function finish() { if (over) return; over = true; stopDial(); store.set('woke', 1); skip = false; box.hidden = true; $('asleep').hidden = true; done(); }
      function goIn(sound) {
        if (over) return; $('asleep').hidden = true;
        // TUNE IN is a click, so the browser lets the station's sound start here (only if the visitor has not turned it off before).
        if (sound && window.NJ_RADIO && store.get('sound', null) !== false) window.NJ_RADIO.enable();
        rain(1900); setTimeout(finish, 650);
      }
      $('introskip').onclick = finish;
      $('join').onclick = function () { goIn(true); };
      $('wake').onclick = function () { goIn(true); };
      $('sleep').onclick = function () {
        $('asleep').hidden = false; box.hidden = true;
        $('counter').textContent = ('000000' + Math.max(1, (D && D.breach && D.breach.operators) || 1)).slice(-6);
        var m = $('wakemsg'); m.textContent = '';
        setTimeout(function () { if (!$('asleep').hidden) m.textContent = '6.977?'; }, 6000);
      };
      intro.skip = finish;
      (async function () {
        await wait(900);
        await typeInto(txt, '03:00 UTC.', '', 14); await wait(800);
        await typeInto(txt, 'Every night since 1977, a station reads five numbers and goes silent.', '', 26); await wait(700);
        await typeInto(txt, 'Nobody has ever found the transmitter.', 'quiet', 24); await wait(600);
        await typeInto(txt, 'Last month it read a Solana address.', '', 22); await wait(900);
        var d = await firstData, b = d && d.breach;
        if (over) return;
        $('introstat').textContent = !b || b.stage === 'idle' ? 'The address has not been read on air yet. You would be early.'
          : b.stage === 'curve' ? 'The pad is ' + b.cipher.toFixed(1) + '% decoded. ' + (b.nodes ? fmt(b.nodes) + ' receivers are already listening.' : 'The array is already listening.')
            : 'NIGHTJAR is already speaking in plain voice.';
        $('choice').hidden = false; $('join').focus();
      })();
    });
  }

  /* ---------- the run: your receiver tunes in and joins the array ---------- */
  function reset() { $('grant').hidden = true; setCipher(0, true); cipherShown = 0; mine = null; link('', 'no carrier'); }
  function nightsOnAir() { return Math.floor((Date.now() - Date.UTC(1977, 8, 2, 3)) / 86400000) + 1; }
  async function run() {
    if (running) return; running = true; skip = false; skipped = false; reset();
    await type('NIGHTJAR receiver 2.3  (array build)', 'h');
    await type('local receiver: ' + (navigator.hardwareConcurrency || 4) + ' cores, browser sandbox', 'd');
    gap();
    await type('$ tune 6.977');
    link('up', 'sweeping');
    await bar('sweeping 5.5 to 8.0 MHz', 1500);
    await type('carrier locked  6.977 MHz   on air ' + fmt(nightsOnAir()) + ' nights   last read 03:00 UTC', 'ok');
    await type('preamble: NINE CHIMES // FIVE-DIGIT GROUPS // NO CALL SIGN', 'd');
    gap();
    await type('$ array --join');
    await type('generating receiver key ' + hex(16) + '…', 'ok');
    await type('handshake with R-0 relay', 'ok');
    op = await operatorNumber();
    mine = { x: 0.08 + Math.random() * 0.84, y: Math.random() < 0.5 ? 0.12 : 0.88 };
    pulse('mine');
    out(op ? 'RECEIVER #' + fmt(op) : 'RECEIVER ONLINE', 'big');
    link('up', 'in the array');
    await wait(500); gap();

    await type('$ decode --pad');
    var d = await firstData; if (d) apply(d);
    var b = d && d.breach;
    if (!d || !d.coin) {
      await type('no address on air yet. NIGHTJAR has not read the coin.', 'w');
      await type('your receiver is registered and will hold its place.', 'd');
    } else {
      setCipher(b.cipher, b.stage === 'idle');
      await bar('aligning the one-time pad', 1800);
      var rows = [['coin', (coin.symbol ? '$' + coin.symbol + '  ' : '') + short(coin.mint)], ['pad', b.cipher.toFixed(1) + '% decoded'],
        ['pages', b.level >= 5 ? 'all four, plain voice' : b.firewalls + ' of 4 decoded']];
      if (b.nodes != null) rows.push(['receivers', fmt(b.nodes)]);
      if (b.next) rows.push(['next', b.next.name + ' at ' + b.next.need]);
      for (var i = 0; i < rows.length; i++) { out('  ' + pad(rows[i][0], 11) + rows[i][1], i === 1 ? 'h' : 'tbl'); await wait(140); }
      gap();
      await type('$ listen');
      var t = (d.trades || []).slice(0, 5).reverse();
      if (!t.length) await type('the band is quiet. the first page read opens the first transmission.', 'd');
      for (var k = 0; k < t.length; k++) { packetLine(t[k], true); pulse(t[k].side === 'sell' ? 'sell' : t[k].sol >= 5 ? 'whale' : 'buy', t[k]); await wait(280); }
    }
    await wait(300);
    await type('your receiver is listening.', 'ok');
    flicker();
    if (!skipped && window.MF_APPS) window.MF_APPS.badge('breach');
    running = false;
    if (D) apply(D);
    // No end screen: straight back to the receiver, with a pointer to the contract address and the transmissions.
    out(coin ? (coin.symbol ? '$' + coin.symbol + '  ' : '') + 'CA ' + coin.mint + '   type ca to copy it, logs for the transmissions.' : 'type logs for the transmissions.', 'h');
  }

  function grant() {
    if (window.MF_APPS) window.MF_APPS.close();
    $('grant').hidden = false;
    $('grantbig').textContent = 'Tuned in';
    $('grantsub').textContent = stageLine(D && D.breach);
    $('grantop').textContent = op ? 'You are receiver #' + fmt(op) + '.' : '';
    var box = $('ca');
    if (coin) {
      box.hidden = false;
      $('sym').textContent = coin.symbol ? '$' + coin.symbol : 'Contract address';
      $('catext').textContent = coin.mint;
      var t = $('trade'); t.href = D && D.links ? D.links.trade : 'https://pump.fun/coin/' + coin.mint; t.hidden = false;
    } else box.hidden = true;
    $('close').hidden = false;
    setTimeout(function () { (coin ? $('copy') : $('close')).focus(); }, 50);
  }
  function copyCa(btn) {
    if (!coin) return;
    var done = function (ok) { btn.textContent = ok ? 'Copied' : 'Select and copy'; setTimeout(function () { btn.textContent = 'Copy CA'; }, 1800); };
    try { navigator.clipboard.writeText(coin.mint).then(function () { done(true); }, function () { done(false); }); } catch (e) { done(false); }
  }
  $('copy').addEventListener('click', function () { copyCa(this); });
  $('readlogs').addEventListener('click', function () { $('grant').hidden = true; if (window.MF_APPS) window.MF_APPS.open('logs'); });
  $('close').addEventListener('click', function () { $('grant').hidden = true; $('cmd').focus(); });
  $('payload').addEventListener('click', grant);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('intro').hidden && intro.skip) { intro.skip(); return; }
    if (e.key === 'Escape') { if (!$('grant').hidden) { $('grant').hidden = true; $('cmd').focus(); } else if (running) { skip = true; skipped = true; } }
  });

  /* ---------- the live band: real buys are pages of the key, real sells are static ---------- */
  var tapeOn = true, tapeSince = Date.now(), tapeSeen = {}, seenLevel = null;
  function solAmt(v) { return v >= 100 ? fmt(Math.round(v)) : v >= 1 ? v.toFixed(2) : v.toFixed(3); }
  function packetLine(t, accepted) {
    var who = 'rx ' + t.wallet + (t.dev ? ' (R-0)' : '');
    if (narrow) { out((t.side === 'buy' ? '>> +' : '~~ -') + solAmt(t.sol) + ' SOL  ' + t.wallet + (t.dev ? ' R-0' : t.side === 'buy' && t.sol >= 5 ? ' \u25C6' : ''), t.side === 'buy' ? 'h' : 'w'); return; }
    if (t.side === 'buy') out('>> page     ' + pad(who, 22) + pad('+' + solAmt(t.sol) + ' SOL', 13) + (t.sol >= 5 ? '\u25C6 strong signal' : accepted ? '[key received]' : 'page of the key'), 'h');
    else out('~~ static   ' + pad(who, 22) + pad('-' + solAmt(t.sol) + ' SOL', 13) + 'interference', 'w');
  }
  // A new Morse message from the admin plays once on every open receiver, if it was keyed in the last 15 minutes.
  var morseQueue = null;
  function heardMorse(m) {
    if (!m || !m.id || !window.NJ_RADIO) return;
    var seen = store.get('morse', 0);
    if (m.id <= seen) return;
    store.set('morse', m.id);
    if ((m.age != null ? m.age : Date.now() - m.at) > 15 * 60000) return;
    morseQueue = m; playQueued();
  }
  function playQueued() {
    if (!morseQueue || running || window.NJ_RADIO.busy()) { if (morseQueue) setTimeout(playQueued, 2500); return; }
    var m = morseQueue; morseQueue = null;
    if (window.MF_APPS && window.MF_APPS.isOpen()) window.MF_APPS.close();
    $('grant').hidden = true;
    window.NJ_RADIO.morse(m.text, { at: m.at });
  }
  function hookLive() {
    if (!window.MF_LIVE) return;
    window.MF_LIVE.on(function (d) {
      if (!d) return;
      var b = d.breach;
      // A page decoding is the big moment: flicker, a banner, and a new transmission.
      if (b && seenLevel != null && b.level > seenLevel && !running) {
        rain(1500); flicker(); setTimeout(flicker, 300);
        try { document.dispatchEvent(new CustomEvent('mf:level', { detail: { level: b.level } })); } catch (e) { /* no 3D view */ }
        out('!!! ' + (b.names ? b.names[b.level] : 'level ' + b.level).toUpperCase() + ' DECODED. new transmission. type logs', 'big alert');
        if (window.MF_APPS) window.MF_APPS.kit.toast('New transmission: ' + (b.names ? b.names[b.level] : ''));
      }
      if (b) seenLevel = b.level;
      apply(d);
      heardMorse(d.morse);
      var trades = d.trades || [];
      var fresh = trades.filter(function (t) { return !tapeSeen[t.sig] && t.at >= tapeSince - 60000; }).reverse();
      trades.forEach(function (t) { tapeSeen[t.sig] = 1; });
      fresh.forEach(function (t) { pulse(t.side === 'sell' ? 'sell' : t.sol >= 5 ? 'whale' : 'buy', t); });
      if (!tapeOn || running || (window.MF_APPS && window.MF_APPS.isOpen()) || !$('grant').hidden) return;
      fresh.slice(-6).forEach(function (t) { if (t.sol >= 5 && t.side === 'buy') flicker(); packetLine(t, false); });
    });
  }
  window.addEventListener('load', hookLive);
  /* ---------- faint intercepts: story fragments that drift in while someone keeps listening (AMBIENT=off stops them) ---------- */
  var AMBIENT = [
    [0, 'faint voice under the carrier: "...seven... seven..."'], [0, 'carrier drift logged: 6.977, 6.976, 6.977. then steady.'],
    [0, 'R-0: if you are reading this, stay on the frequency.'], [0, 'R-0: the three groups before 00000 are not weather. read them in pairs. 01 is A.'], [0, 'a receiver in the array reports the chimes began four seconds early tonight.'],
    [0, 'someone in the array asked who R-0 is. no answer on 6.977.'], [0, 'the noise floor dipped for exactly nine seconds. then the band came back.'],
    [1, 'the date 1977-09-02 showed up in the noise floor twice in one hour.'], [1, 'a receiver swears the chimes are one note shorter than in 1977.'],
    [2, 'sonar contact logged near 52 N 31 W. no ship reported in the area.'], [2, 'a fishing boat near 52 N reported a light on the water at 03:00. no buoy on the charts.'],
    [3, 'note left by RECEIVER 07 (1985 to 1990): "it knows when you stop listening."'], [3, 'RECEIVER 04 signed off in 1986 with one word: "balanced".'],
    [4, 'the ledger has 17,950 pages. nobody has found where the entries go.'], [4, 'R-0: every buy is an entry now. we are writing in its book.'],
    [5, 'at 03:00:07 the voice said "hello" again. nobody had asked it anything.'], [5, 'the plain voice paused for breath. stations do not breathe.'],
    [6, 'the second carrier on 6.978 read tonight\u2019s numbers backwards.'], [7, 'the buoy\u2019s light is blinking in time with the chimes.'],
    [8, 'reel 17,951 has appeared in the count. there have only been 17,950 nights.'], [9, 'after sign-off the carrier stayed up for one more minute. nobody knows why.']
  ];
  var ambSeen = store.get('amb', []);
  function ambient() {
    var feats = D && D.features, lvl = D && D.breach ? D.breach.level : 0;
    var quiet = !running && !document.hidden && !(window.MF_APPS && window.MF_APPS.isOpen()) && $('grant').hidden && !(window.NJ_RADIO && window.NJ_RADIO.busy());
    if (quiet && !(feats && feats.ambient === false)) {
      var pool = AMBIENT.filter(function (a) { return a[0] <= lvl; }), fresh = pool.filter(function (a) { return ambSeen.indexOf(a[1]) < 0; });
      var pickOne = (fresh.length ? fresh : pool)[rnd((fresh.length ? fresh : pool).length)];
      if (pickOne) {
        out('~ ' + pickOne[1], 'amb');
        if (ambSeen.indexOf(pickOne[1]) < 0) { ambSeen.push(pickOne[1]); store.set('amb', ambSeen.slice(-40)); }
      }
    }
    setTimeout(ambient, (150 + rnd(150)) * 1000);
  }
  setTimeout(ambient, 75000);
  window.NJ_TERM = { out: out, packetLine: packetLine, data: function () { return D; }, receiver: function () { return op; }, running: function () { return running; } };

  /* ---------- commands ---------- */
  var history = [], hi = 0;
  var COMMANDS = {
    help: function () {
      out('receiver:', 'h');
      [['status', 'where the decode stands'], ['logs', 'the transmissions decoded so far'], ['listen', 'turn the station\u2019s sound on or off'], ['broadcast', 'hear tonight\u2019s broadcast now'], ['morse', 'hear the last morse message again'], ['solve <word>', 'the word hidden in tonight\u2019s broadcast'],
       ['whoami', 'your receiver number'], ['ca', 'the contract address'], ['price', 'price, market cap, curve'], ['scan', 'safety scan of the coin'],
       ['recording [n]', 'play one of the damaged tape recordings'], ['coins', 'every coin on the array, each with its own page'], ['antennas', 'the founder and the antenna array'], ['freq <wallet>', 'find your own frequency on the band'], ['tape on|off', 'live pages and static in this log'], ['launch', 'launch your own coin'], ['run', 'tune in again from the top']].forEach(function (c) { out('  ' + pad(c[0], 12) + c[1], 'd'); });
      out('programs:', 'h');
      [['live', 'decode status'], ['snipe', 'catch signals'], ['mine', 'brute-force a page'], ['scores', 'receivers and badges']].forEach(function (c) { out('  ' + pad(c[0], 12) + c[1], 'd'); });
      out('also: about, freq, clear, ls. Esc skips the run or closes a program.', 'd');
    },
    run: function () { if (running) out('already running. Esc to skip.', 'w'); else run(); },
    status: function () {
      var b = D && D.breach;
      out(stageLine(b), 'h');
      if (b && b.stage !== 'idle') NAMES.slice(1).forEach(function (n, i) { out('  ' + pad(n, 24) + (i + 1 <= b.level ? 'decoded' : i + 1 === b.level + 1 ? 'next, at ' + (b.next ? b.next.need : '') : 'sealed'), i + 1 <= b.level ? 'ok' : 'd'); });
    },
    logs: function () { if (window.MF_APPS) window.MF_APPS.open('logs'); },
    coins: function () { if (window.MF_APPS) window.MF_APPS.open('coins'); },
    recording: function (args) {
      if (!window.NJ_RADIO) return;
      if (window.NJ_RADIO.busy()) { out('the station is on air. try again in a moment.', 'w'); return; }
      var n = args && args.trim() ? parseInt(args.trim(), 10) - 1 : null;
      if (!window.NJ_RADIO.on()) out('sound is off: you get the transcript. press sound to hear the tape.', 'd');
      window.NJ_RADIO.tape(n != null && !isNaN(n) ? n : null);
    },
    antennas: function () {
      var a = D && D.array;
      if (!a) { out('the antenna array is switched off.', 'w'); return; }
      if (!a.founder) { out('no founder yet. the first coin launched on the pad becomes the founder.', 'w'); return; }
      out('founder  ' + (a.founder.symbol ? '$' + a.founder.symbol + '  ' : '') + a.founder.mint, 'h');
      a.antennas.slice(0, 12).forEach(function (x) { out('  ' + pad(x.symbol ? '$' + x.symbol : x.id, 14) + '+' + (+x.gain).toFixed(1) + (x.holders != null ? '   ' + fmt(x.holders) + ' holders' : ''), 'd'); });
      if (a.antennas.length > 12) out('  and ' + (a.antennas.length - 12) + ' more.', 'd');
      out('array gain +' + (a.gainDb || 0).toFixed(1) + ' dB from ' + a.count + (a.count === 1 ? ' antenna.' : ' antennas.') + (a.count ? '' : ' launch a coin to raise A-01.'), 'ok');
      if (window.MF_APPS) window.MF_APPS.open('antennas');
    },
    whoami: function () { out(op ? 'receiver #' + fmt(op) + '. one ear in the array.' : 'a receiver without a number yet. type run.'); },
    ca: function () {
      if (!coin) { out('NIGHTJAR has not read the address on air yet.', 'w'); return; }
      out((coin.symbol ? '$' + coin.symbol + '  ' : '') + coin.mint, 'h');
    },
    scan: function () {
      var d = D;
      if (!d || !d.coin) { out('no coin to scan yet.', 'w'); return; }
      if (!d.safety) { out('chain not read yet. try again in a few seconds.', 'w'); return; }
      var s = d.safety, rows = [
        ['mint authority', s.mintRevoked == null ? null : s.mintRevoked ? ['revoked', 'ok'] : ['ACTIVE', 'r']],
        ['freeze authority', s.freezeRevoked == null ? null : s.freezeRevoked ? ['revoked', 'ok'] : ['ACTIVE', 'r']],
        ['dev wallet holds', s.devPct == null ? null : [s.devPct.toFixed(2) + '%', s.devPct > 10 ? 'r' : s.devPct > 5 ? 'w' : 'ok']],
        ['top 10 wallets hold', s.top10Pct == null ? null : [s.top10Pct.toFixed(1) + '%', s.top10Pct > 40 ? 'r' : s.top10Pct > 25 ? 'w' : 'ok']]
      ];
      out('$ scan ' + d.coin.mint, 'h');
      rows.forEach(function (r, i) { setTimeout(function () { var v = r[1]; out('  ' + pad(r[0], 22) + (v ? v[0] : 'not available'), v ? v[1] : 'd'); }, 260 * (i + 1)); });
      if (window.MF_APPS) setTimeout(function () { window.MF_APPS.badge('scanner'); }, 1300);
    },
    price: function () {
      var d = D, f = window.MF_LIVE && window.MF_LIVE.fmt;
      if (!d || !d.coin || !f) { out('no coin yet.', 'w'); return; }
      out((d.coin.symbol ? '$' + d.coin.symbol + '  ' : '') + f.priceOf(d) + '   mc ' + f.mcapOf(d), 'h');
      if (d.curve) out('  curve ' + f.bar(d.curve.progress, narrow ? 14 : 24) + ' ' + d.curve.progress.toFixed(1) + '%' + (d.curve.complete ? '  graduated' : ''), 'd');
    },
    tape: function (a) { tapeOn = !/off/i.test(a || ''); out('live band ' + (tapeOn ? 'on. pages and static print here.' : 'off.'), 'd'); },
    about: function () {
      out('README', 'h');
      out('NIGHTJAR is fiction: a story that moves with the coin\u2019s real numbers. Pages of the one-time pad decode as the bonding curve fills, the station speaks in plain voice at graduation, and the last transmissions open with market cap. Pages are real buys and static is real sells. Every night at 03:00 UTC the receiver plays a broadcast built from that day\u2019s numbers. The coin is a meme with no utility and no promises.', 'd');
    },
    ls: function () { out('drwx------  tapes/\n-rw-------  PAD.otp        (partial)\ndrwxr-xr-x  logs/\n-rw-r--r--  README', 'd'); },
    cat: function (a) {
      var open = D && D.breach && D.breach.level >= 5;
      if (/readme/i.test(a)) COMMANDS.about();
      else if (/pad/i.test(a)) out(open ? 'complete. see logs.' : 'PAD.otp: partial. the last page decodes at graduation.', open ? 'h' : 'w');
      else if (/logs/i.test(a)) COMMANDS.logs();
      else out('cat: ' + (a || '') + ': no such file', 'r');
    },
    sudo: function () { out('NIGHTJAR does not take orders. it only reads.', 'w'); },
    listen: function () { if (window.NJ_RADIO) { var on = window.NJ_RADIO.toggle(); out('sound ' + (on ? 'on. pages chime, static crackles.' : 'off.'), 'd'); } },
    broadcast: function () { if (window.NJ_RADIO) window.NJ_RADIO.broadcast(true); },
    solve: function (a) {
      if (!window.NJ_RADIO) return;
      var guess = String(a || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
      if (!guess) { out('solve <word>: tonight\u2019s broadcast hides one word in the three groups before 00000. read them as pairs. 01 is A.', 'd'); return; }
      var w = window.NJ_RADIO.word(), night = Math.floor((Date.now() - Date.UTC(1977, 8, 2, 3)) / 86400000) + 1;
      if (guess !== w) { out('no. the pad does not balance with ' + guess + '. listen again: type broadcast.', 'w'); return; }
      out('DECODED. tonight\u2019s word is ' + w + '. the array logs your receiver as a codebreaker.', 'big');
      if (window.MF_APPS) { window.MF_APPS.badge('codebreaker'); var row = add('sharebox'); window.MF_APPS.kit.shareRow(row, 'code', night, 'I broke NIGHTJAR\u2019s code for night ' + fmt(night) + '. Can you?'); }
    },
    morse: function (a) {
      if (!window.NJ_RADIO) return;
      if (a && a.trim()) { window.NJ_RADIO.morse(a.slice(0, 60), { local: true, force: true }); return; }
      var m = D && D.morse;
      if (!m) { out('no morse from NIGHTJAR yet. type morse <text> to practise your own (only you hear it).', 'd'); return; }
      window.NJ_RADIO.morse(m.text, { at: m.at, force: true });
    },
    freq: function (a) {
      a = (a || '').trim();
      if (!a) { out('NIGHTJAR: 6.977 MHz. every night 03:00 UTC. on air ' + fmt(nightsOnAir()) + ' nights.', 'h'); out('type freq <your wallet address> to find your own frequency on the band.', 'd'); return; }
      if (a === 'clear') { try { localStorage.removeItem('nj:mywallet'); } catch (e) { /* fine */ } if (window.NJ_VIEW) window.NJ_VIEW.mark(null); out('your frequency marker is off.', 'd'); return; }
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) { out('freq: that is not a Solana address.', 'r'); return; }
      var f = window.NJ_FREQ ? window.NJ_FREQ(a) : null;
      try { localStorage.setItem('nj:mywallet', JSON.stringify(a)); } catch (e) { /* fine */ }
      if (window.NJ_VIEW) window.NJ_VIEW.mark(a);
      if (window.MF_APPS) window.MF_APPS.badge('tuned');
      out('your receiver sits at ' + (f ? f.toFixed(3) : '?') + ' MHz. it is marked in cyan on the band; your buys rise there.', 'h');
      out('saved on this device only. freq clear removes it.', 'd');
      // A card for X: the link preview shows this frequency in the receiver look.
      if (f && window.MF_APPS && window.MF_APPS.kit.shareRow) { var row = add('sharebox'); window.MF_APPS.kit.shareRow(row, 'freq', Math.round(f * 1000), 'My receiver is on ' + f.toFixed(3) + ' MHz. Every night at 03:00 UTC, NIGHTJAR reads.'); }
    },
    clear: function () { log.textContent = ''; },
    exit: function () { out('you can turn the receiver off. NIGHTJAR will still read at 03:00.', 'd'); },
    apps: function () { COMMANDS.help(); },
    wake: function () { if (running) return; intro().then(run); },
    launch: function () { out('opening the launcher…', 'd'); location.href = '/launch'; }
  };
  $('prompt').addEventListener('submit', function (e) {
    e.preventDefault();
    var input = $('cmd'), raw = input.value.trim(); input.value = '';
    out('r10@array:~$ ' + raw, 'h');
    if (!raw) return;
    history.push(raw); hi = history.length;
    var parts = raw.split(/\s+/), cmd = parts[0].toLowerCase(), fn = COMMANDS[cmd];
    if (fn) fn(parts.slice(1).join(' '));
    else if (window.MF_APPS && window.MF_APPS.has(cmd)) { out('launching ' + cmd + '…', 'd'); window.MF_APPS.open(cmd); }
    else out(cmd + ': command not found. try help', 'r');
  });
  $('cmd').addEventListener('keydown', function (e) {
    if (e.key === 'ArrowUp' && hi > 0) { hi--; this.value = history[hi]; e.preventDefault(); }
    else if (e.key === 'ArrowDown') { hi = Math.min(history.length, hi + 1); this.value = history[hi] || ''; e.preventDefault(); }
  });
  log.addEventListener('mouseup', function () { if (!window.getSelection().toString()) $('cmd').focus(); });

  drawWalls(null); layDots(0);
  requestAnimationFrame(frame);
  firstData.then(function (d) { if (d) feedRain(d); });
  (!store.get('woke', 0) || /[?&]intro\b/.test(location.search) ? intro() : Promise.resolve()).then(run);
})();
