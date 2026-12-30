/* DEADHAND: the globe. Every coin on the pad is a silo. Trades are the heartbeat: each one pulses its silo and the
   line along the bottom. A silo that goes quiet counts down its silence clock (SILENCE_MINUTES since its last trade
   on-chain, so anyone can check it); it turns amber, then red, then goes dark. One trade resets it.
   Fair events: a drill sounds the alarm on the silo a future block picks, a ping lights every silo, a blackout
   flickers the map. */
(function () {
  'use strict';
  var cv = document.getElementById('scene'), ctx = cv.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, DPR = 1, CX = 0, CY = 0, R = 0;
  var S = { nodes: [], silence: 30 * 60000, beats: [], fx: [], land: [], sound: false, flash: {}, drill: null, blackoutUntil: 0, loaded: Date.now() };

  function rnd(seed) { var x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  (function makeLand() { var k = 0; while (S.land.length < 1400 && k < 20000) { k++; var lat = Math.asin(rnd(k) * 2 - 1), lon = rnd(k + 0.5) * 6.283; var n = Math.sin(lon * 3) + Math.cos(lat * 4 + lon) + Math.sin(lon * 1.7 + lat * 2.3); if (n > 0.9) S.land.push([lat, lon]); } })();
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var wide = W > 900; R = Math.min(wide ? W * 0.27 : W * 0.42, H * 0.36); CX = wide ? W * 0.66 : W * 0.5; CY = wide ? H * 0.46 : H * 0.6;
  }
  // A silo's place on the globe comes from its mint, so it never moves between visits.
  function siloPos(mint) { var a = hashStr(mint), b = hashStr(mint + 'x'); return [Math.asin(b * 1.6 - 0.8), a * 6.283]; }
  function proj(lat, lon, rot) {
    var tilt = 0.35, x = Math.cos(lat) * Math.sin(lon + rot), y = Math.sin(lat), z = Math.cos(lat) * Math.cos(lon + rot);
    return [CX + R * x, CY - R * (y * Math.cos(tilt) - z * Math.sin(tilt)), y * Math.sin(tilt) + z * Math.cos(tilt)];
  }
  // How long a silo has left: the silence window minus the time since its last trade (or since it was armed).
  function left(n) { var last = n.lastTrade || (n.at && n.at > 0 ? n.at : S.loaded); return S.silence - (Date.now() - last); }
  function stateOf(n) { var l = left(n), f = l / S.silence; return l <= 0 ? 'dark' : f < 0.1 ? 'red' : f < 0.3 ? 'warn' : 'ok'; }
  var COL = { ok: [57, 255, 136], warn: [255, 181, 71], red: [255, 59, 48], dark: [90, 110, 100], hi: [255, 255, 255] };
  var rgba = function (c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; };

  // ---------- sound ----------
  var AC = null;
  function tone(f, d, v, type) {
    if (!S.sound) return; try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); var o = AC.createOscillator(), g = AC.createGain(); o.type = type || 'sine'; o.frequency.value = f; g.gain.setValueAtTime(v || 0.08, AC.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + d); o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + d); } catch (e) { /* no audio */ }
  }
  $('sound').addEventListener('click', function () { S.sound = !S.sound; this.textContent = S.sound ? 'Sound on' : 'Sound off'; this.setAttribute('aria-pressed', S.sound); if (S.sound) tone(1050, 0.09, 0.06); });

  function alert(text, good) { var a = $('alert'); a.textContent = text; a.className = 'alert' + (good ? ' good' : ''); clearTimeout(alert.t); alert.t = setTimeout(function () { a.textContent = ''; }, 7000); }
  var NAMES = { drill: 'DRILL ALERT', ping: 'NETWORK PING', blackout: 'BLACKOUT' };
  function name(n) { return n.symbol ? '$' + n.symbol : Engine.short(n.mint); }
  function onTrade(n, t) {
    S.beats.push({ at: performance.now(), amp: Math.min(1.4, 0.6 + (+t.sol || 0) / 4), sell: t.side === 'sell' });
    S.flash[n.mint] = performance.now();
    tone(t.side === 'buy' ? 1050 : 760, 0.09, 0.07);
    var before = S.prevState && S.prevState[n.mint];
    if ((before === 'red' || before === 'dark') && Date.now() - t.at < S.silence) alert((before === 'dark' ? 'SILO RELIT · ' : 'HEARTBEAT RESTORED · ') + name(n) + ' · CLOCK RESET', true);
  }
  function onEvent(e) {
    if (e.state !== 'resolved' || !e.hit) { if (e.state === 'pending') alert((NAMES[e.kind] || e.kind.toUpperCase()) + ' SCHEDULED · seed block ' + e.targetSlot.toLocaleString(), true); return; }
    var nm = e.hit.symbol ? '$' + e.hit.symbol : 'a silo';
    if (e.kind === 'drill') { S.drill = { mint: e.hit.mint, until: performance.now() + 12000 }; alert('DRILL ALERT · ' + nm + ' · fair block ' + e.blockSlot.toLocaleString()); [0, 500, 1000, 1500].forEach(function (d) { setTimeout(function () { tone(330, 0.25, 0.08, 'square'); tone(220, 0.25, 0.06, 'square'); }, d); }); }
    else if (e.kind === 'ping') { S.nodes.forEach(function (n) { S.flash[n.mint] = performance.now(); }); alert('NETWORK PING · ' + nm + ' answered first', true); tone(880, 0.3, 0.06); }
    else { S.blackoutUntil = performance.now() + 2500; alert('BLACKOUT · ' + nm); tone(60, 1, 0.1, 'sawtooth'); }
  }
  function onSignal(r) { S.fx.push({ k: 'msg', mint: r.mint, text: (r.symbol ? '$' + r.symbol + ': ' : '') + r.text, born: performance.now() }); tone(1320, 0.15, 0.05); }
  function onLaunch(n) { S.fx.push({ k: 'born', mint: n.mint, born: performance.now() }); alert('NEW SILO ARMED · ' + name(n), true); tone(523, 0.4, 0.07); }
  function onData(d, nodes) {
    S.nodes = nodes; if (d.world && d.world.silenceMs) S.silence = d.world.silenceMs;
    $('note').hidden = !!nodes.length; if (!nodes.length) $('note').textContent = 'No silos armed yet. The first coin launched on the pad arms the founder silo.';
  }
  // The HUD updates every frame from the clocks.
  function hud() {
    var nodes = S.nodes, crit = null, cl = Infinity, counts = { ok: 0, warn: 0, red: 0, dark: 0 }, lastAny = 0;
    S.prevState = S.curState || {}; S.curState = {};
    nodes.forEach(function (n) { var st = stateOf(n), l = left(n); counts[st]++; S.curState[n.mint] = st; if (st !== 'dark' && l < cl) { cl = l; crit = n; } if (n.lastTrade > lastAny) lastAny = n.lastTrade; });
    var hudEl = $('hud'), silent = crit && stateOf(crit) === 'red';
    $('status').textContent = !nodes.length ? 'LISTENING…' : counts.dark === nodes.length ? 'NO SIGNS OF LIFE' : silent ? 'SILENCE DETECTED' : 'SIGNS OF LIFE: DETECTED';
    $('beat').textContent = 'last heartbeat: ' + (lastAny ? Engine.ago(lastAny) + ' ago' : '—');
    if (crit) { var s = Math.max(0, Math.floor(cl / 1000)); $('clock').textContent = 'T-' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); $('which').textContent = 'quietest silo: ' + name(crit) + ' · buy to reset'; }
    else { $('clock').textContent = nodes.length ? 'T-00:00' : 'T-––:––'; $('which').textContent = nodes.length ? 'every silo is dark · one trade relights it' : 'no silos armed yet'; }
    $('counts').textContent = nodes.length ? nodes.length + ' silos · ' + counts.ok + ' steady · ' + (counts.warn + counts.red) + ' quiet · ' + counts.dark + ' dark' : '';
    hudEl.className = 'hud' + (silent ? ' red' : crit && stateOf(crit) === 'warn' ? ' warn' : '');
    $('border').hidden = !(silent && Math.floor(performance.now() / 600) % 2 === 0) || reduce;
  }

  function globe(now) {
    var t = now / 1000, rot = t * (reduce ? 0.05 : 0.18);
    ctx.lineWidth = 1.1;
    for (var lon = 0; lon < 6.283; lon += Math.PI / 9) { var prev = null; for (var i = 0; i <= 36; i++) { var p = proj(-1.5708 + i * 3.1416 / 36, lon, rot); if (prev) { ctx.strokeStyle = rgba(COL.ok, p[2] > 0 ? 0.3 : 0.06); ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); } prev = p; } }
    for (var lat = -1.047; lat < 1.5; lat += 0.5236) { prev = null; for (var j = 0; j <= 54; j++) { var q = proj(lat, j * 6.283 / 54, rot); if (prev) { ctx.strokeStyle = rgba(COL.ok, q[2] > 0 ? 0.3 : 0.06); ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); } prev = q; } }
    ctx.strokeStyle = rgba(COL.ok, 0.9); ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.283); ctx.stroke();
    for (var k = 0; k < S.land.length; k++) { var L = proj(S.land[k][0], S.land[k][1], rot); if (L[2] > 0) { ctx.fillStyle = rgba(COL.ok, 0.2 + 0.5 * L[2]); ctx.fillRect(L[0] - 1, L[1] - 1, 2, 2); } }
    // silos
    ctx.font = '22px VT323, monospace'; ctx.textAlign = 'left';
    S.nodes.forEach(function (n) {
      var pos = siloPos(n.mint), P = proj(pos[0], pos[1], rot); if (P[2] < -0.05) return;
      var st = stateOf(n), fl = S.flash[n.mint] && now - S.flash[n.mint] < 600, drill = S.drill && S.drill.mint === n.mint && now < S.drill.until;
      var c = fl ? COL.hi : drill ? (Math.floor(now / 250) % 2 ? COL.warn : COL.red) : COL[st];
      var pl = ((t * (st === 'red' || drill ? 2.5 : 0.8)) + hashStr(n.mint)) % 1, sc = n.founder ? 1.3 : 1;
      if (st !== 'dark') { ctx.strokeStyle = rgba(c, (1 - pl) * 0.7); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(P[0], P[1], (10 + 30 * pl) * sc, 0, 6.283); ctx.stroke(); }
      ctx.fillStyle = rgba(c, st === 'dark' ? 0.6 : 1); ctx.beginPath(); ctx.moveTo(P[0] - 9 * sc, P[1] + 7 * sc); ctx.lineTo(P[0], P[1] - 11 * sc); ctx.lineTo(P[0] + 9 * sc, P[1] + 7 * sc); ctx.closePath(); ctx.fill();
      if (fl) { var k2 = (now - S.flash[n.mint]) / 600; ctx.strokeStyle = 'rgba(230,255,240,' + (1 - k2) + ')'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(P[0], P[1], 12 + 50 * k2, 0, 6.283); ctx.stroke(); }
      ctx.fillStyle = rgba(c, 0.95); ctx.fillText(name(n) + (n.founder ? ' ★' : '') + (st === 'dark' ? ' LOST' : ''), P[0] + 14, P[1] - 12);
      n._P = P;
    });
    // a red arc from every silo in its last tenth, toward the centre
    S.nodes.forEach(function (n) { if (!n._P || stateOf(n) !== 'red' || n._P[2] < 0) return; var P = n._P, tx = CX + R * 0.15, ty = CY - R * 0.15, mx = (P[0] + tx) / 2, my = Math.min(P[1], ty) - R * 0.5;
      ctx.strokeStyle = rgba(COL.red, 0.75); ctx.setLineDash([6, 6]); ctx.lineDashOffset = -t * 40; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.quadraticCurveTo(mx, my, tx, ty); ctx.stroke(); ctx.setLineDash([]); });
    // signals and new silos
    S.fx = S.fx.filter(function (f) { var k = (now - f.born) / 6000; if (k > 1) return false; var n = S.nodes.find(function (x) { return x.mint === f.mint; }), P = n && n._P; if (!P) return k < 1;
      if (f.k === 'born') { var kk = Math.min(1, (now - f.born) / 1500); ctx.strokeStyle = 'rgba(230,255,240,' + (1 - kk) + ')'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(P[0], P[1], 10 + 120 * kk, 0, 6.283); ctx.stroke(); return kk < 1; }
      ctx.font = '22px VT323, monospace'; var w = ctx.measureText(f.text).width + 20, bx = Math.max(8, Math.min(W - w - 8, P[0] - w / 2)), by = P[1] - 70 - 20 * k;
      ctx.globalAlpha = Math.min(1, (1 - k) * 3); ctx.fillStyle = 'rgba(0,16,6,0.92)'; ctx.fillRect(bx, by, w, 32); ctx.strokeStyle = '#39ff88'; ctx.strokeRect(bx, by, w, 32); ctx.fillStyle = '#d8ffe6'; ctx.fillText(f.text, bx + 10, by + 22); ctx.globalAlpha = 1; return true; });
  }
  // The heartbeat: a steady trace that spikes on every trade and goes flat while every silo is quiet.
  function heartbeat(now) {
    var y0 = H - 110, quiet = S.nodes.length && S.nodes.every(function (n) { var s = stateOf(n); return s === 'red' || s === 'dark'; });
    var col = quiet ? COL.red : COL.ok; ctx.strokeStyle = rgba(col, 1); ctx.lineWidth = 2.4; ctx.beginPath();
    var span = 6000;
    for (var x = 0; x <= W; x += 2) {
      var tau = now - span * (1 - x / W), v = 0;
      if (!quiet && S.nodes.length) { var k = ((tau / 1000) % 1.2) / 0.3; if (k > 0.4 && k < 0.8) v = [0, 0.1, -0.4, 0.5, -0.15, 0][Math.floor((k - 0.4) / 0.4 * 5.99)] * 0.6; }
      for (var i = 0; i < S.beats.length; i++) { var d = (tau - S.beats[i].at) / 35; if (d > 0 && d < 6) { var SH = [0, 0.15, -0.8, 1.0, -0.3, 0, 0], f0 = Math.floor(d), fr = d - f0; v += (SH[f0] + (SH[f0 + 1] - SH[f0]) * fr) * S.beats[i].amp * (S.beats[i].sell ? -0.7 : 1); } }
      ctx[x ? 'lineTo' : 'moveTo'](x, y0 - 46 * Math.max(-1.2, Math.min(1.4, v)));
    }
    ctx.stroke();
    S.beats = S.beats.filter(function (b) { return now - b.at < span + 1000; });
  }
  function frame(now) {
    ctx.clearRect(0, 0, W, H);
    var dark = now < S.blackoutUntil && Math.random() < 0.6;
    if (!dark) globe(now);
    heartbeat(now); hud();
    requestAnimationFrame(frame);
  }
  addEventListener('resize', resize); resize();
  Engine.start({ onData: onData, onTrade: onTrade, onEvent: onEvent, onSignal: onSignal, onLaunch: onLaunch, eventNames: NAMES, nodeWord: 'silos', chapterWord: 'Envelope' });
  requestAnimationFrame(frame);
})();
