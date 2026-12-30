/* SUBSTRATE: the city. Every coin on the pad is a district (a named tower). The founder's bonding curve is the
   render integrity: as it climbs, the city comes apart into wireframe and the ledger rains through the sky.
   Buys wake sleepers (green pings), sells send Wardens, fair events raid or surge a district, and graduation wakes
   everyone up: the view pulls back to MF-7 in orbit. */
(function () {
  'use strict';
  var cv = document.getElementById('scene'), ctx = cv.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, DPR = 1, GROUND = 0;
  var GLY = '0123456789ABCDEFXΣ<>/|=+*#';
  var S = { integ: 100, nodes: [], fx: [], wardens: [], cols: [], filler: [], towers: {}, wake: false, wakeAt: 0, sound: false, bubbles: [] };

  function rnd(seed) { var x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; GROUND = Math.round(H * 0.86);
    cv.width = W * DPR; cv.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S.cols = []; for (var i = 0; i < Math.ceil(W / 18); i++) S.cols.push({ x: i * 18 + 4, sp: 120 + rnd(i) * 180, off: rnd(i + 7) * 900, n: 8 + Math.floor(rnd(i + 3) * 14) });
    S.filler = []; var x = -10, k = 0;
    while (x < W + 10) { var w = 40 + rnd(k) * 70, h = H * (0.18 + rnd(k + 50) * 0.42); S.filler.push({ x: x, w: w, h: h, ph: rnd(k + 9), wins: winsFor(k) }); x += w + 3 + rnd(k + 2) * 10; k++; }
    layoutTowers();
  }
  function winsFor(seed) { var a = []; for (var i = 0; i < 36; i++) a.push([rnd(seed * 31 + i), rnd(seed * 17 + i * 3), rnd(seed + i * 7) < 0.45]); return a; }
  // Coin towers stand in front of the filler skyline, spread across the width. The founder stands tallest, in the middle.
  function layoutTowers() {
    var list = S.nodes, n = list.length; if (!n) return;
    var order = list.slice(); var mid = Math.floor(n / 2), slots = [];
    for (var i = 0; i < n; i++) slots.push(i);
    var span = Math.min(W * 0.86, n * 150), left = (W - span) / 2, step = span / n;
    // the founder goes to the middle slot, the rest fill around it
    var placed = [order[0]].concat(order.slice(1)), pos = [];
    for (var j = 0; j < n; j++) { var off = j === 0 ? 0 : (j % 2 ? -1 : 1) * Math.ceil(j / 2); pos.push(Math.max(0, Math.min(n - 1, mid + off))); }
    var used = {}; placed.forEach(function (nd, idx) { var p = pos[idx]; while (used[p]) p = (p + 1) % n; used[p] = 1; var t = S.towers[nd.mint] || (S.towers[nd.mint] = { born: performance.now(), wins: winsFor(Math.floor(hashStr(nd.mint) * 1e6)) });
      var hv = hashStr(nd.mint);
      t.w = Math.min(110, step * 0.72); t.x = left + p * step + (step - t.w) / 2; t.h = nd.founder ? H * 0.62 : H * (0.32 + hv * 0.22); t.node = nd; });
  }

  // ---------- sound ----------
  var AC = null;
  function tone(f, d, v, type) {
    if (!S.sound) return; try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); var o = AC.createOscillator(), g = AC.createGain(); o.type = type || 'sine'; o.frequency.value = f; g.gain.setValueAtTime(v || 0.08, AC.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + d); o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + d); } catch (e) { /* no audio */ }
  }
  $('sound').addEventListener('click', function () { S.sound = !S.sound; this.textContent = S.sound ? 'Sound on' : 'Sound off'; this.setAttribute('aria-pressed', S.sound); if (S.sound) tone(660, 0.15, 0.06); });

  // ---------- reactions ----------
  function towerOf(mint) { return S.towers[mint] && S.towers[mint].node ? S.towers[mint] : null; }
  function alert(text, good) { var a = $('alert'); a.textContent = text; a.className = 'alert' + (good ? ' good' : ''); clearTimeout(alert.t); alert.t = setTimeout(function () { a.textContent = ''; }, 6000); }
  function wardenPack(mint, count, big) {
    var t = towerOf(mint); var tx = t ? t.x + t.w / 2 : W * 0.5, ty = t ? GROUND - t.h * 0.75 : H * 0.35;
    for (var i = 0; i < count; i++) S.wardens.push({ x: -80 - i * 90 - Math.random() * 60, y: ty - 60 + (Math.random() - 0.5) * 120, tx: tx, ty: ty, sc: (big ? 1.4 : 1) * (0.6 + Math.random() * 0.5), ph: Math.random() * 6, born: performance.now(), life: 7000 + i * 400 });
  }
  function onTrade(n, t) {
    var tw = towerOf(n.mint);
    if (t.side === 'buy') { if (tw) S.fx.push({ k: 'ping', x: tw.x + tw.w / 2, y: GROUND - tw.h * (0.3 + Math.random() * 0.5), born: performance.now() }); tone([523, 659, 784, 988][Math.floor(Math.random() * 4)], 0.25, 0.06); }
    else { wardenPack(n.mint, Math.min(6, 1 + Math.floor((+t.sol || 0) / 1.5)), false); tone(220, 0.5, 0.07, 'sawtooth'); alert('TRACE DETECTED · ' + (n.symbol ? '$' + n.symbol : 'district') + ' · WARDENS DISPATCHED'); }
  }
  var NAMES = { raid: 'WARDEN RAID', glitch: 'RENDER GLITCH', surge: 'SLEEPER SURGE' };
  function onEvent(e) {
    if (e.state !== 'resolved' || !e.hit) { if (e.state === 'pending') alert((NAMES[e.kind] || e.kind) + ' INBOUND · seed block ' + e.targetSlot.toLocaleString(), true); return; }
    var nm = e.hit.symbol ? '$' + e.hit.symbol : 'a district';
    if (e.kind === 'raid') { wardenPack(e.hit.mint, 7, true); alert('WARDEN RAID · ' + nm + ' · fair block ' + e.blockSlot.toLocaleString()); tone(110, 1.2, 0.1, 'square'); }
    else if (e.kind === 'glitch') { S.glitchUntil = performance.now() + 1800; alert('RENDER GLITCH · ' + nm); tone(80, 0.8, 0.1, 'sawtooth'); }
    else { var tw = towerOf(e.hit.mint); for (var i = 0; i < 8; i++) if (tw) S.fx.push({ k: 'ping', x: tw.x + Math.random() * tw.w, y: GROUND - tw.h * Math.random(), born: performance.now() + i * 120 }); alert('SLEEPER SURGE · ' + nm, true); [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { tone(f, 0.3, 0.06); }, i * 120); }); }
  }
  function onSignal(r) { var tw = towerOf(r.mint); S.bubbles.push({ text: (r.symbol ? '$' + r.symbol + ': ' : '') + r.text, x: tw ? tw.x + tw.w / 2 : W / 2, y: tw ? GROUND - tw.h - 20 : H * 0.3, born: performance.now() }); tone(880, 0.2, 0.05); }
  function onLaunch(n) { var t = S.towers[n.mint]; if (t) t.born = performance.now(); alert('NEW DISTRICT RENDERED · ' + (n.symbol ? '$' + n.symbol : ''), true); tone(392, 0.6, 0.07); }
  function onData(d, nodes) {
    var changed = nodes.map(function (n) { return n.mint; }).join() !== S.nodes.map(function (n) { return n.mint; }).join();
    S.nodes = nodes; if (changed) layoutTowers(); else nodes.forEach(function (n) { if (S.towers[n.mint]) S.towers[n.mint].node = n; });
    var f = nodes[0], prog = f && f.progress != null ? +f.progress : 0, grad = !!(f && f.complete);
    S.integ = grad ? 0 : Math.max(0, Math.round(100 - prog));
    $('integ').textContent = S.integ + '%'; $('hud').className = 'hud' + (S.integ <= 40 ? ' low' : '');
    var holders = nodes.reduce(function (a, n) { return a + (n.holders || 0); }, 0);
    $('sleepers').textContent = 'sleepers awake: ' + holders.toLocaleString(); $('districts').textContent = 'districts: ' + nodes.length;
    var note = $('note');
    if (!nodes.length) { note.hidden = false; note.textContent = 'No districts rendered yet. The first coin launched on the pad becomes the founder tower.'; } else note.hidden = true;
    if (grad && !S.wake) { S.wake = true; S.wakeAt = performance.now(); $('wake').hidden = false; }
  }

  // ---------- drawing ----------
  function warden(x, y, sc, t, ph, beam) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    if (beam) { var g = ctx.createLinearGradient(0, 0, 0, 260); g.addColorStop(0, 'rgba(255,50,40,0.42)'); g.addColorStop(1, 'rgba(255,50,40,0)'); ctx.save(); ctx.rotate(0.25 * Math.sin(t * 2.2 + ph)); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-6, 10); ctx.lineTo(-70, 260); ctx.lineTo(70, 260); ctx.lineTo(6, 10); ctx.fill(); ctx.restore(); }
    for (var q = 0; q < 3; q++) { ctx.save(); ctx.rotate(t * 9 + ph + q * 2.094); ctx.fillStyle = 'rgba(90,97,115,0.9)'; ctx.beginPath(); ctx.moveTo(14, -3); ctx.lineTo(46, -9); ctx.lineTo(50, 0); ctx.lineTo(14, 4); ctx.fill(); ctx.restore(); }
    ctx.beginPath(); for (var k = 0; k < 6; k++) { var a = k * 1.047; ctx[k ? 'lineTo' : 'moveTo'](22 * Math.cos(a), 22 * Math.sin(a)); } ctx.closePath();
    ctx.fillStyle = '#24262f'; ctx.fill(); ctx.strokeStyle = 'rgba(153,158,178,0.9)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-8, -20); ctx.lineTo(-14, -36); ctx.moveTo(8, -20); ctx.lineTo(14, -36); ctx.stroke();
    ctx.fillStyle = '#ff3828'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.283); ctx.fill(); ctx.fillStyle = '#ffd9cc'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, 6.283); ctx.fill();
    ctx.restore();
  }
  function building(x, w, h, cut, wins, t, lit, label, labelCol) {
    var top = GROUND - h; cut = Math.max(top, Math.min(GROUND, cut));
    ctx.save(); ctx.beginPath(); ctx.rect(x, cut, w, GROUND - cut); ctx.clip();
    ctx.fillStyle = lit ? '#161a2c' : '#12131f'; ctx.fillRect(x, top, w, h);
    for (var i = 0; i < wins.length; i++) { var u = wins[i]; if (u[2] && Math.sin(t * 0.7 + u[0] * 20 + u[1] * 13) > -0.6) { ctx.fillStyle = 'rgba(255,204,128,0.85)'; ctx.fillRect(x + 5 + u[0] * (w - 14), top + 10 + u[1] * (h - 24), 4, 6); } }
    ctx.restore();
    if (cut > top) {
      ctx.save(); ctx.beginPath(); ctx.rect(x - 2, top - 2, w + 4, cut - top + 2); ctx.clip();
      ctx.strokeStyle = 'rgba(61,255,110,0.9)'; ctx.lineWidth = 1.5; ctx.strokeRect(x, top, w, h);
      ctx.strokeStyle = 'rgba(61,255,110,0.3)'; ctx.lineWidth = 1; ctx.beginPath();
      for (var yy = top; yy < cut; yy += 18) { ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); }
      for (var xx = x; xx < x + w; xx += 16) { ctx.moveTo(xx, top); ctx.lineTo(xx, cut); }
      ctx.stroke(); ctx.restore();
      ctx.strokeStyle = 'rgba(220,255,230,0.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, cut); ctx.lineTo(x + w, cut); ctx.stroke();
    }
    if (lit) { ctx.strokeStyle = 'rgba(160,255,190,0.55)'; ctx.lineWidth = 2; ctx.strokeRect(x, top, w, h); }
    if (label) { ctx.font = '22px VT323, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = labelCol || '#c8ffd4'; ctx.fillText(label, x + w / 2, top - 10); }
  }
  function city(now) {
    var t = now / 1000, cor = 1 - S.integ / 100;
    var g = ctx.createLinearGradient(0, 0, 0, GROUND); g.addColorStop(0, '#0d0f29'); g.addColorStop(0.65, '#6b334d'); g.addColorStop(1, '#f28c52');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, GROUND);
    ctx.fillStyle = 'rgba(255,199,128,0.9)'; ctx.beginPath(); ctx.arc(W * 0.77, GROUND - 40, Math.min(90, W * 0.06), 0, 6.283); ctx.fill();
    if (cor > 0.02) {
      ctx.font = '22px VT323, monospace'; ctx.textAlign = 'left';
      for (var c = 0; c < S.cols.length; c++) { var col = S.cols[c], head = (col.off + t * col.sp) % (GROUND + col.n * 20);
        for (var k = 0; k < col.n; k++) { var y = head - k * 20; if (y < -20 || y > GROUND) continue; var a = (k ? Math.max(0.08, 1 - k / col.n) : 1) * Math.max(0, Math.min(1, cor * 1.4 - y / GROUND * 0.6)); if (a <= 0) continue;
          ctx.fillStyle = k ? 'rgba(61,255,110,' + a + ')' : 'rgba(225,255,232,' + a + ')'; ctx.fillText(GLY[(c * 7 + k + Math.floor(t * 6)) % GLY.length], col.x, y); } }
    }
    var cutBase = GROUND - H * 0.75 * (1 - Math.min(1, cor * 1.15));
    S.filler.forEach(function (b, i) { building(b.x, b.w, b.h * 0.85, cutBase + 50 * Math.sin(b.ph * 9 + i), b.wins, t, false); });
    ctx.fillStyle = 'rgba(5,6,12,0.25)'; ctx.fillRect(0, 0, W, GROUND);
    Object.keys(S.towers).forEach(function (m) { var tw = S.towers[m]; if (!tw.node || S.nodes.indexOf(tw.node) < 0) return;
      var grow = Math.min(1, (now - tw.born) / 2500), h = tw.h * (reduce ? 1 : 0.15 + 0.85 * grow), np = tw.node.progress != null ? +tw.node.progress : 0;
      var dcor = tw.node.complete ? 1 : np / 100, cut = GROUND - h * (1 - Math.min(1, dcor * 1.1));
      building(tw.x, tw.w, h, Math.max(GROUND - h, cut), tw.wins, t, true, (tw.node.symbol ? '$' + tw.node.symbol : '') + (tw.node.founder ? ' ★' : ''), tw.node.founder ? '#ffffff' : '#c8ffd4'); });
    ctx.fillStyle = '#07070c'; ctx.fillRect(0, GROUND, W, H - GROUND);
    // buys: pings
    S.fx = S.fx.filter(function (f) { var k = (now - f.born) / 1000; if (k < 0) return true; if (k > 1.2) return false;
      ctx.strokeStyle = 'rgba(150,255,180,' + (1 - k / 1.2) + ')'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(f.x, f.y, 6 + 60 * k, 0, 6.283); ctx.stroke();
      ctx.fillStyle = 'rgba(230,255,236,' + (1 - k / 1.2) + ')'; ctx.beginPath(); ctx.arc(f.x, f.y, 4, 0, 6.283); ctx.fill(); return true; });
    // sells and raids: wardens fly in, hover over the district, then leave
    S.wardens = S.wardens.filter(function (w) { var age = now - w.born; if (age > w.life + 3000) return false;
      var k = Math.min(1, age / 2200); var x = age < w.life ? w.x + (w.tx - w.x) * (1 - Math.pow(1 - k, 3)) + 30 * Math.sin(t + w.ph) : w.tx + (age - w.life) * 0.6;
      warden(x, w.y + (w.ty - 90 - w.y) * k + 10 * Math.sin(t * 3 + w.ph), w.sc, t, w.ph, age > 1500 && age < w.life); return true; });
    // signals: speech bubbles over the tower
    S.bubbles = S.bubbles.filter(function (b) { var k = (now - b.born) / 6000; if (k > 1) return false; ctx.font = '22px VT323, monospace'; var tw = ctx.measureText(b.text).width + 20, bx = Math.max(8, Math.min(W - tw - 8, b.x - tw / 2)), by = b.y - 40 - 20 * k;
      ctx.globalAlpha = Math.min(1, (1 - k) * 3); ctx.fillStyle = 'rgba(0,12,5,0.9)'; ctx.fillRect(bx, by, tw, 32); ctx.strokeStyle = '#3dff6e'; ctx.strokeRect(bx, by, tw, 32); ctx.fillStyle = '#c8ffd4'; ctx.textAlign = 'left'; ctx.fillText(b.text, bx + 10, by + 22); ctx.globalAlpha = 1; return true; });
  }
  function orbit(now) {
    var u = (now - S.wakeAt) / 1000, t = now / 1000;
    ctx.fillStyle = '#000207'; ctx.fillRect(0, 0, W, H);
    for (var i = 0; i < 200; i++) { ctx.fillStyle = 'rgba(205,225,255,' + (0.3 + 0.4 * rnd(i)) + ')'; ctx.fillRect(rnd(i + 1) * W, rnd(i + 2) * H, 1.4, 1.4); }
    var er = Math.max(W, H) * 1.3, ey = H + er - H * 0.28 - Math.min(1, u / 3) * H * 0.06;
    var atm = ctx.createRadialGradient(W / 2, ey, er - 10, W / 2, ey, er + 70); atm.addColorStop(0, 'rgba(77,178,255,0.9)'); atm.addColorStop(1, 'rgba(77,178,255,0)');
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(W / 2, ey, er + 70, 0, 6.283); ctx.fill(); ctx.fillStyle = '#05101a'; ctx.beginPath(); ctx.arc(W / 2, ey, er, 0, 6.283); ctx.fill();
    var mx = W / 2, my = H * 0.3 + 12 * Math.sin(u);
    ctx.fillStyle = 'rgba(61,255,110,0.12)'; ctx.beginPath(); ctx.moveTo(mx - 14, my + 20); ctx.lineTo(mx - 160, H); ctx.lineTo(mx + 160, H); ctx.lineTo(mx + 14, my + 20); ctx.fill();
    ctx.save(); ctx.translate(mx, my); ctx.strokeStyle = 'rgba(190,215,230,1)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(0, 0, 150, 48, 0, 0, 6.283); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); for (var q = 0; q < 12; q++) { var a = q * 0.5236 + u * 0.4; ctx.moveTo(0, 0); ctx.lineTo(150 * Math.cos(a), 48 * Math.sin(a)); } ctx.stroke();
    ctx.fillStyle = '#1f3352'; ctx.fillRect(-260, -18, 100, 36); ctx.fillRect(160, -18, 100, 36);
    ctx.fillStyle = '#d9e5eb'; ctx.fillRect(-26, -40, 52, 80); ctx.fillStyle = '#3dff6e'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.283); ctx.fill(); ctx.restore();
    for (var w = 0; w < 6; w++) { var aa = u * 0.9 + w * 1.047; warden(mx + 250 * Math.cos(aa), my + 70 * Math.sin(aa) - 10, 0.75 + 0.25 * Math.sin(aa), t, w, false); }
  }
  function frame(now) {
    if (S.wake) orbit(now); else city(now);
    if (S.glitchUntil && now < S.glitchUntil) { for (var i = 0; i < 10; i++) { var y = Math.random() * H, h = 4 + Math.random() * 30; try { ctx.drawImage(cv, 0, y * DPR, W * DPR, h * DPR, (Math.random() - 0.5) * 60, y, W, h); } catch (e) { /* skip */ } } }
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize); resize();
  Engine.start({ onData: onData, onTrade: onTrade, onEvent: onEvent, onSignal: onSignal, onLaunch: onLaunch, eventNames: NAMES, nodeWord: 'districts', chapterWord: 'Entry' });
  requestAnimationFrame(frame);
})();
