// The receiver view: a live 3D waterfall of the band around 6.977 MHz, the way a radio receiver draws it.
// The middle ridge is NIGHTJAR's carrier, as tall as the bonding curve is full. Every wallet has its own frequency
// (from its address), so a real buy rises as a bright peak in that wallet's spot, with its amount floating above it.
// Real sells smear cyan static across the band; a big dump is a storm. Time runs away from you, toward the horizon.
// Events arrive from matrix.js (mf:wire, mf:cipher, mf:level) and radio.js (nj:bcast, during the nightly broadcast).
(function () {
  'use strict';
  var view = document.getElementById('view'), stage = document.getElementById('viewgl');
  if (!view || !stage) return;
  function webgl() { try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; } }
  var scope = scopeStart();
  window.NJ_FREQ = function (w) { return freqOf(shortW(w)); };
  if (!webgl()) return;
  var sc = document.createElement('script');
  sc.src = window.MF_THREE || '/vendor/three.min.js';
  sc.onload = function () { try { start(window.THREE); } catch (e) { console.error(e); off(); } };
  sc.onerror = off;
  document.head.appendChild(sc);
  function off() { document.body.classList.remove('v3d'); }

  /* ---------- shared signal state (also drives the oscilloscope, even without WebGL) ---------- */
  var S = { cipher: 0, idle: true, bursts: [], bcast: 0, digit: -1, buyTimes: [], energy: 0, flash: 0 };
  function hash(str) { var h = 2166136261; str = String(str || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function freqOf(w) { var f = 6.917 + (hash(w) % 997) / 997 * 0.12; if (Math.abs(f - 6.977) < 0.004) f += f < 6.977 ? -0.006 : 0.006; return f; }
  function shortW(w) { w = String(w || '').trim(); return w.length > 12 && w.indexOf('…') < 0 ? w.slice(0, 4) + '…' + w.slice(-4) : w; }
  function sol(t) { return t && t.sol ? +t.sol : 0.2; }
  function short(w) { return w ? String(w).replace('…', '..') : ''; }
  function amt(v) { return v >= 100 ? Math.round(v) : v >= 1 ? v.toFixed(2) : v.toFixed(3); }
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Buy pressure over the last five minutes, for the signal meter: buys against buys plus sells, in SOL.
  var flow = [];
  function meter() {
    var now = Date.now(), b = 0, s = 0; flow = flow.filter(function (f) { return now - f.at < 300000; });
    flow.forEach(function (f) { if (f.buy) b += f.sol; else s += f.sol; });
    var m = document.getElementById('vmeter'); if (!m) return;
    var p = b + s > 0 ? b / (b + s) : 0.5;
    m.style.width = Math.round(p * 100) + '%'; m.className = p > 0.6 ? 'hi' : p < 0.4 ? 'lo' : '';
    m.parentNode.title = b + s > 0 ? Math.round(p * 100) + '% of the last five minutes\u2019 volume was buys' : 'No trades in the last five minutes';
  }
  setInterval(meter, 2000); meter();
  // Listening now, from the live feed (LISTENERS=off hides it).
  window.addEventListener('load', function () {
    if (!window.MF_LIVE) return;
    window.MF_LIVE.on(function (d) {
      var e = document.getElementById('vlisten'); if (!e || !d) return;
      var n = d.listening; e.hidden = n == null;
      if (n != null) e.textContent = n + (n === 1 ? ' receiver' : ' receivers') + ' listening now';
    });
    window.MF_LIVE.on(function (d) { if (!d || d.array === undefined) return; arrayData = d.array; if (arrayHook) arrayHook(d.array); });
    window.MF_LIVE.on(function (d) { if (d && d.relay !== undefined) { relayData = d.relay; if (relayHook) relayHook(d.relay); } });
  });

  var arrayData = null, arrayHook = null, relayData = null, relayHook = null;

  /* ---------- the oscilloscope under the HUD ---------- */
  function scopeStart() {
    var c = document.getElementById('scope'); if (!c) return null;
    var x = c.getContext('2d'), t = 0, raf = 0;
    function draw() {
      raf = 0;
      var W = c.clientWidth, H = c.clientHeight; if (!W || !H) return;
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      x.strokeStyle = 'rgba(255, 181, 71,.18)'; x.lineWidth = 1;
      for (var g = 1; g < 4; g++) { x.beginPath(); x.moveTo(0, H * g / 4); x.lineTo(W, H * g / 4); x.stroke(); }
      var live = window.NJ_RADIO && window.NJ_RADIO.wave && window.NJ_RADIO.wave();
      x.strokeStyle = S.energy > 0.4 ? '#ffe6bf' : '#ffb547'; x.lineWidth = 1.6; x.beginPath();
      for (var i = 0; i <= 120; i++) {
        var u = i / 120, v;
        if (live) v = Math.max(-1, Math.min(1, (live[Math.floor(u * (live.length - 1))] - 128) / 128 * 5));
        else v = Math.sin(u * 40 + t * 9) * (0.12 + S.cipher / 400) + Math.sin(u * 7 - t * 3) * 0.05 + (Math.random() - 0.5) * (0.1 + S.energy * 0.9);
        var y = H / 2 - v * H * 0.42;
        if (i === 0) x.moveTo(u * W, y); else x.lineTo(u * W, y);
      }
      x.stroke();
      t += 1 / 60; S.energy = Math.max(0, S.energy * 0.965);
      if (!document.hidden && !calm) raf = requestAnimationFrame(draw);
    }
    draw();
    return { kick: function () { if (!raf) raf = requestAnimationFrame(draw); } };
  }

  function start(T) {
    var mq = function (q) { return window.matchMedia && window.matchMedia(q).matches; };
    var lite = mq('(max-width: 860px)') || (navigator.hardwareConcurrency || 4) <= 4;
    var NF = lite ? 72 : 128, NT = lite ? 56 : 96, WIDTH = 26, DEPTH = 34, ROWS_PER_SEC = lite ? 10 : 12;
    var Q = { pr: lite ? 1 : Math.min(1.5, window.devicePixelRatio || 1), labels: lite ? 3 : 6 };
    var W = stage.clientWidth || 600, H = stage.clientHeight || 300;
    var renderer = new T.WebGLRenderer({ antialias: !lite, powerPreference: 'low-power' });
    renderer.setPixelRatio(Q.pr); renderer.setSize(W, H);
    var cvs = renderer.domElement; cvs.setAttribute('role', 'img'); stage.appendChild(cvs);
    document.body.classList.add('v3d');
    cvs.addEventListener('webglcontextlost', function (e) { e.preventDefault(); off(); stage.textContent = ''; });

    var BG = new T.Color('#05060c');
    var scene = new T.Scene(); scene.background = BG.clone(); scene.fog = new T.Fog(BG.getHex(), DEPTH * 0.45, DEPTH * 1.05);
    var cam = new T.PerspectiveCamera(50, W / H, 0.1, 300);

    /* sky: a few stars and a faint horizon band */
    var sp = [];
    for (var i = 0; i < (lite ? 260 : 600); i++) sp.push((Math.random() - 0.5) * 160, 4 + Math.random() * 40, -DEPTH - 10 - Math.random() * 60);
    var sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3));
    var stars = new T.Points(sg, new T.PointsMaterial({ color: '#ffe2b8', size: 0.25, fog: false, transparent: true, opacity: 0.8 }));
    scene.add(stars);
    var glow = new T.Mesh(new T.PlaneGeometry(220, 26), new T.MeshBasicMaterial({ color: '#a8742f', transparent: true, opacity: 0.08, fog: false, depthWrite: false }));
    glow.position.set(0, 2, -DEPTH - 8); glow.material.opacity = 0.05; scene.add(glow);

    /* the waterfall: rows of the band, newest at the front */
    var geo = new T.PlaneGeometry(WIDTH, DEPTH, NF - 1, NT - 1); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -DEPTH / 2 + 2);
    var pos = geo.attributes.position, nV = pos.count, col = new Float32Array(nV * 3);
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    var surf = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }));
    var gridMat = new T.MeshBasicMaterial({ color: '#ffb547', wireframe: true, transparent: true, opacity: lite ? 0.08 : 0.11 });
    var grid = new T.Mesh(geo, gridMat); grid.position.y = 0.004;
    scene.add(surf); scene.add(grid);
    // rows[r][f]: height; stat[r][f]: how much of it is static (sells), 0..1.
    var rows = [], stat = [];
    for (var r = 0; r < NT; r++) { rows.push(new Float32Array(NF)); stat.push(new Float32Array(NF)); }
    var CAR = Math.floor(NF / 2);
    // Faint other signals on the band, drifting slowly, so it never looks dead between trades.
    var ghosts = [];
    for (var gi = 0; gi < (lite ? 3 : 5); gi++) ghosts.push({ bin: 6 + Math.random() * (NF - 12), amp: 0.12 + Math.random() * 0.22, drift: (Math.random() - 0.5) * 0.03, ph: Math.random() * 6, w: 0.6 + Math.random() * 1.4 });
    var NOW = 5, nowPos = new Float32Array(NF * 3), nowGeo = new T.BufferGeometry();
    nowGeo.setAttribute('position', new T.BufferAttribute(nowPos, 3));
    var nowLine = new T.Line(nowGeo, new T.LineBasicMaterial({ color: '#fff3df', transparent: true, opacity: 0.85 })); nowLine.frustumCulled = false; scene.add(nowLine);

    /* the tuning line over the carrier, and the dial labels along the front */
    var tune = new T.Mesh(new T.PlaneGeometry(0.06, DEPTH), new T.MeshBasicMaterial({ color: '#ff5a5a', transparent: true, opacity: 0.35, depthWrite: false }));
    tune.rotation.x = -Math.PI / 2; tune.position.set(0, 0.02, -DEPTH / 2 + 2); scene.add(tune);
    var labelBox = document.createElement('div'); labelBox.className = 'vlabels'; labelBox.setAttribute('aria-hidden', 'true'); view.appendChild(labelBox);
    var dialLbl = document.createElement('div'); dialLbl.className = 'vdial'; labelBox.appendChild(dialLbl);
    var marks = [6.917, 6.947, 6.977, 7.007, 7.037].map(function (f) { var e = document.createElement('span'); e.textContent = f.toFixed(3); dialLbl.appendChild(e); return { f: f, e: e }; });

    /* signals: each trade is a burst at its wallet's frequency, fed into new rows for a while */
    var colLow = new T.Color('#121a33'), colMid = new T.Color('#6e4a1c'), colHi = new T.Color('#ffb547'), colTop = new T.Color('#fff3df'), colStat = new T.Color('#7fe7ff');
    var tmpC = new T.Color(), labels = [];
    var mark = new T.Mesh(new T.PlaneGeometry(0.14, DEPTH), new T.MeshBasicMaterial({ color: '#7fe7ff', transparent: true, opacity: 0.7, depthWrite: false }));
    mark.rotation.x = -Math.PI / 2; mark.visible = false; scene.add(mark);
    var markTag = document.createElement('span'); markTag.className = 'vtag you'; markTag.hidden = true; labelBox.appendChild(markTag);
    var markBin = -1;

    /* ---------- the antenna array: lattice masts on the horizon. The founder stands behind the carrier; every coin
       launched on the pad after it raises a mast. An antenna's trades flash its beacon and relay to the founder. ---------- */
    var masts = [], mastBox = document.createElement('div'); mastBox.className = 'vmasts'; labelBox.appendChild(mastBox);
    var powered = false; document.addEventListener('nj:golive', function () { powered = true; masts.forEach(function (m) { if (m.a.unlit) m.flash = 1; }); wake(); });
    var MS = 1, arcs = [], pulseQ = [], arrayReady = false, MAX_MASTS = lite ? 12 : 24, ZF = -DEPTH + 2 - 3;
    function lattice(h, base, topW) {
      var v = [], seg = Math.max(4, Math.round(h / 0.7));
      function at(k, c) { var y = h * k / seg, w = base + (topW - base) * k / seg, sx = c === 0 || c === 3 ? -1 : 1, sz = c < 2 ? -1 : 1; return [sx * w / 2, y, sz * w / 2]; }
      function ln(a, b) { v.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
      for (var k = 0; k < seg; k++) for (var c = 0; c < 4; c++) {
        var n = (c + 1) % 4;
        ln(at(k, c), at(k + 1, c)); ln(at(k + 1, c), at(k + 1, n));
        if (c < 2 || !lite) ln(at(k, c), at(k + 1, n));
      }
      ln([0, h, 0], [0, h + h * 0.16, 0]); // the whip on top
      ln([-topW * 0.9, h * 0.93, 0], [topW * 0.9, h * 0.93, 0]); // a crossbar of dipoles
      var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); return g;
    }
    function slot(i) { // where antenna i stands: alternating right and left of the founder, a second row behind the first
      var row = i < 10 ? 0 : 1, j = row ? i - 10 : i, k = Math.floor(j / 2), side = j % 2 ? -1 : 1;
      return row ? { x: side * (5.5 + k * 7), z: ZF - 10, s: 1.15 } : { x: side * (9 + k * 7), z: ZF - (k % 2) * 3 - (side < 0 ? 1.2 : 0), s: 1.3 };
    }
    function hashOf(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return (h % 1000) / 1000; }
    function mastHeight(a) { return a.founder ? 7.2 : (3.4 + Math.min(2.4, ((a.gain || 1) - 1) * 0.6)) * (0.88 + hashOf(a.mint || '') * 0.3); }
    function makeMast(a, i, rising) {
      var p = a.founder ? { x: 0, z: ZF - 1.5, s: 1.3 } : slot(i), h = mastHeight(a);
      var g = new T.Group(); g.position.set(p.x, 0, p.z); g.scale.setScalar(p.s);
      var mat = new T.LineBasicMaterial({ color: a.unlit ? '#6b4a1c' : a.founder ? '#ffb547' : '#c98b3a', transparent: true, opacity: a.unlit ? 0.5 : a.founder ? 0.8 : 0.55, fog: false, depthWrite: false });
      var body = new T.LineSegments(lattice(h, a.founder ? 1.3 : 0.8, a.founder ? 0.22 : 0.16), mat); g.add(body);
      var bm = new T.PointsMaterial({ color: a.founder ? '#ffe6bf' : '#ff5a5a', size: a.founder ? 0.9 : 0.65, transparent: true, opacity: 1, fog: false, depthWrite: false });
      var bg = new T.BufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute([0, h * 1.16, 0], 3));
      var beacon = new T.Points(bg, bm); g.add(beacon);
      scene.add(g);
      var tag = document.createElement('span'); tag.className = 'vmast' + (a.founder ? ' f' : ''); mastBox.appendChild(tag);
      var m = { key: a.mint, a: a, g: g, mat: mat, beacon: bm, h: h, s: p.s, x: p.x, z: p.z, tag: tag, ph: Math.random() * 6, flash: 0, grow: rising && !calm ? 0 : 1, light: 1, seen: {} };
      if (a.unlit) { bm.opacity = 0; tag.classList.add('u'); }
      (a.trades || []).forEach(function (t) { m.seen[t.sig] = 1; });
      g.scale.y = p.s * Math.max(0.02, m.grow);
      return m;
    }
    function tagText(m, lit) { var a = m.a, sym = a.symbol ? '$' + a.symbol : ''; if (a.unlit) return '$' + (a.pending || 'NIGHTJAR') + (powered ? ': carrier back' : ': unlit'); return a.founder ? (lite ? sym : 'founder ' + sym) : sym || a.id; }
    function growF(m) { return Math.max(0.02, m.grow < 1 ? 1 - Math.pow(1 - m.grow, 3) : 1); }
    function topOf(m) { return new T.Vector3(m.x * MS, m.h * 1.16 * m.s * MS * growF(m), m.z); }
    function syncArray(d) {
      if (!d) { masts.forEach(dropMast); masts = []; S.gain = 0; S.antennas = 0; arrayReady = true; return; }
      // No founder yet: the founder's mast stands dark on the horizon, waiting.
      var wasUnlit = masts.some(function (x) { return x.a.unlit; });
      var want = d.founder ? [Object.assign({ founder: true }, d.founder)].concat(d.antennas.slice(0, MAX_MASTS)) : [{ founder: true, unlit: true, mint: '__unlit', symbol: '', pending: d.pending || 'NIGHTJAR' }];
      var keep = {}; want.forEach(function (a) { keep[a.mint] = a.founder ? 'f' : 'a'; });
      masts = masts.filter(function (m) { if (keep[m.key] === (m.a.founder ? 'f' : 'a')) return true; dropMast(m); return false; });
      var fresh = [];
      want.forEach(function (a, i) {
        var m = masts.filter(function (x) { return x.key === a.mint; })[0];
        if (!m) {
          var lighting = a.founder && !a.unlit && wasUnlit;
          m = makeMast(a, i - 1, arrayReady && !a.founder); masts.push(m);
          if (arrayReady && !a.founder) fresh.push(m);
          if (lighting) { m.light = 0; m.flash = 1; if (window.NJ_TERM) window.NJ_TERM.out('the founder mast is lit' + (a.symbol ? ': $' + a.symbol : '') + '. the array has a source.', 'big'); }
        }
        else {
          var newT = (a.trades || []).filter(function (t) { return !m.seen[t.sig]; });
          newT.forEach(function (t) { m.seen[t.sig] = 1; });
          m.a = a;
          if (!a.founder) { var p = slot(i - 1); m.x = p.x; m.z = p.z; m.s = p.s; m.g.position.set(p.x, 0, p.z); m.g.scale.set(p.s, p.s * Math.max(0.02, m.grow < 1 ? 1 - Math.pow(1 - m.grow, 3) : 1), p.s); }
          if (arrayReady) newT.slice(0, 3).reverse().forEach(function (t) { pulseQ.push({ m: m, t: t }); });
        }
        m.tag.textContent = tagText(m);
      });
      S.gain = d.founder ? d.gainDb || 0 : 0; S.antennas = d.founder ? d.count || 0 : 0; S.hidden = Math.max(0, (S.antennas || 0) - MAX_MASTS);
      fresh.forEach(raised);
      arrayReady = true; wake();
    }
    function dropMast(m) { scene.remove(m.g); m.g.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); m.tag.remove(); }
    function raised(m) {
      m.flash = 1;
      if (window.NJ_TERM) window.NJ_TERM.out((m.a.symbol ? '$' + m.a.symbol : 'a new coin') + ' raised an antenna. array gain now +' + (S.gain || 0).toFixed(1) + ' dB.', 'big');
      document.dispatchEvent(new CustomEvent('nj:antenna', { detail: m.a }));
    }
    // A trade on an antenna: its beacon flashes, a pulse runs along an arc to the founder, and the band answers.
    function pulse(m, t) {
      var f = masts.filter(function (x) { return x.a.founder; })[0];
      m.flash = 1;
      if (f) arc(m, f, t && t.side === 'sell' ? '#7fe7ff' : '#ffe6bf', 0.95, 1.1);
      var sym = m.a.symbol ? '$' + m.a.symbol : m.a.id, v = t && t.sol ? +t.sol : 0.2;
      addBurst(t && t.side === 'sell' ? 'sell' : 'buy', { sol: v, wallet: m.a.mint, quiet: true });
      var last = S.bursts[S.bursts.length - 1];
      if (last && t && t.side !== 'sell') label(last, sym + ' +' + amt(v) + ' SOL', false);
      wake();
    }
    // A pulse along an arc from one mast to another. done() runs when it lands.
    function arc(from, to, color, op, secs, done) {
      var A = topOf(from), B = topOf(to), mid = A.clone().lerp(B, 0.5); mid.y += 2.2 * MS + Math.abs(A.x - B.x) * 0.12;
      var g = new T.BufferGeometry().setFromPoints(new T.QuadraticBezierCurve3(A, mid, B).getPoints(40));
      var mat = new T.LineBasicMaterial({ color: color, transparent: true, opacity: op, fog: false, depthWrite: false });
      var line = new T.Line(g, mat); line.frustumCulled = false; g.setDrawRange(0, 0); scene.add(line);
      arcs.push({ line: line, g: g, mat: mat, age: 0, f: to, op: op, secs: secs || 1.1, done: done });
    }
    // The towers talk: now and then one calls another in radio shorthand and the other answers.
    var CHAT = [['QRV?', 'QRV'], ['QSL?', 'QSL'], ['QRZ?', 'R10'], ['6.977?', 'HOLD'], ['CQ CQ', '73'], ['QTH?', 'BUOY'], ['SYNC', 'SYNC'], ['PING', 'ACK'], ['GAIN?', '+3 DB'], ['TAPE?', 'NEG']];
    function sayOn(m, code, secs) { m.say = code; m.sayT = t + (secs || 1.8); m.flash = Math.max(m.flash, 0.6); }
    function chatter() {
      if (masts.length < 2 || document.hidden) return;
      var free = masts.filter(function (x) { return !(x.speak && t < x.speak); }); // a tower playing a tape doesn't chatter
      if (free.length < 2) return;
      var a = free[Math.floor(Math.random() * free.length)], others = free.filter(function (x) { return x !== a; }), b = others[Math.floor(Math.random() * others.length)];
      var pair = CHAT[Math.floor(Math.random() * CHAT.length)];
      sayOn(a, pair[0]);
      try { document.dispatchEvent(new CustomEvent('nj:chatter', { detail: { step: 0 } })); } catch (e) { /* fine */ }
      arc(a, b, '#7fe7ff', 0.55, 0.9, function () {
        setTimeout(function () {
          if (masts.indexOf(a) < 0 || masts.indexOf(b) < 0) return;
          sayOn(b, pair[1]);
          try { document.dispatchEvent(new CustomEvent('nj:chatter', { detail: { step: 1 } })); } catch (e) { /* fine */ }
          arc(b, a, '#7fe7ff', 0.45, 0.9); wake();
        }, 500);
      });
      wake();
    }
    // A tape plays from one of the towers: an antenna if there are any, else the founder.
    document.addEventListener('nj:tape', function (e) {
      var pool = masts.filter(function (x) { return !x.a.founder; }); if (!pool.length) pool = masts;
      var m = pool[Math.floor(Math.random() * pool.length)]; if (!m) return;
      var d = e.detail || {};
      m.speak = t + (d.sec || 5); m.say = '\u25B8 ' + (d.name || 'tape ' + String((d.n || 0) + 1).padStart(2, '0')); m.sayT = m.speak;
      wake();
    });
    function stepArray(dt) {
      if (!S.chatAt) S.chatAt = t + 8 + Math.random() * 10;
      if (t > S.chatAt) { S.chatAt = t + (calm ? 45 : 16) + Math.random() * 30; chatter(); }
      var tt = t;
      if (pulseQ.length && (!S.pulseAt || tt - S.pulseAt > 0.45)) { var q = pulseQ.shift(); S.pulseAt = tt; if (masts.indexOf(q.m) >= 0) pulse(q.m, q.t); }
      masts.forEach(function (m) {
        if (m.grow < 1) m.grow = Math.min(1, m.grow + dt / 2.4);
        m.g.position.x = m.x * MS; m.g.scale.set(m.s * MS, m.s * MS * growF(m), m.s * MS);
        m.flash = Math.max(0, m.flash - dt * 1.2);
        if (m.speak && tt < m.speak && !calm) m.flash = Math.max(m.flash, Math.random() < 0.35 ? 0.9 : 0.2); // flickers while a tape plays
        var blink = calm ? 0.85 : (Math.sin(tt * (m.a.founder ? 2.1 : 3.9) + m.ph) > 0.2 ? 1 : 0.18);
        if (m.light < 1) m.light = Math.min(1, m.light + dt / 2.2); // the founder mast powering up
        if (m.a.unlit) {
          // dark: no beacon until go-live, then a slow, weak blink; a tape playing from it makes the lattice flicker
          m.beacon.opacity = powered ? (calm ? 0.35 : Math.sin(tt * 1.3 + m.ph) > 0.6 ? 0.55 : 0.04) : Math.min(0.5, m.flash * 0.6);
          m.beacon.size = 0.7; m.mat.opacity = 0.45 + m.flash * 0.35;
        } else {
          var L = m.light, on = L < 1 ? (Math.random() < 0.25 + L * 0.75 ? 1 : 0.15) : 1;
          m.beacon.opacity = Math.min(1, (blink + m.flash) * on);
          m.beacon.size = (m.a.founder ? 0.9 : 0.65) * (1 + m.flash * 1.4);
          m.mat.opacity = ((m.a.founder ? 0.8 : 0.55) * (0.35 + 0.65 * L) + m.flash * 0.4) * (L < 1 ? on * 0.6 + 0.4 : 1);
        }
      });
      arcs = arcs.filter(function (a) {
        a.age += dt; var k = a.age / a.secs;
        if (k < 1) a.g.setDrawRange(0, Math.max(2, Math.round(41 * k)));
        else { a.g.setDrawRange(0, 41); a.mat.opacity = Math.max(0, a.op - (k - 1) * 1.6); if (k - dt / a.secs < 1) { a.f.flash = 1; if (a.done) { var d = a.done; a.done = null; d(); } } }
        if (a.mat.opacity <= 0) { scene.remove(a.line); a.g.dispose(); a.mat.dispose(); return false; }
        return true;
      });
    }
    function drawMasts() {
      masts.forEach(function (m) {
        var tp = topOf(m), q = project(tp.x, tp.y + 0.5 * MS, tp.z);
        m.tag.style.transform = 'translate(' + Math.round(q.x) + 'px,' + Math.round(q.y) + 'px) translate(-50%,-100%)';
        m.tag.style.opacity = m.grow < 1 ? m.grow.toFixed(2) : '';
        var lit = m.flash > 0.3, saying = m.say && t < m.sayT, txt = saying ? (m.a.symbol ? '$' + m.a.symbol : m.a.founder ? 'founder' : m.a.id) + ' ' + m.say : tagText(m, lit);
        if (m.tag.textContent !== txt) m.tag.textContent = txt;
        m.tag.classList.toggle('lit', lit);
        m.tag.hidden = MS < 1 && !m.a.founder && !lit && !saying;
        m.tag.classList.toggle('say', !!saying);
      });
    }
    function setMark(w) {
      if (!w) { mark.visible = false; markTag.hidden = true; markBin = -1; return null; }
      var sw = shortW(w); markBin = binOf(sw); mark.position.set(fx(markBin), 0.03, -DEPTH / 2 + 2); mark.visible = true;
      markTag.textContent = 'you  ' + freqOf(sw).toFixed(3); markTag.hidden = false; settle(1); return freqOf(sw);
    }
    // A wallet's frequency is the same on every device: 6.917 to 7.037 MHz, never on the carrier itself.
    function binOf(w) { var f = freqOf(w); return Math.max(2, Math.min(NF - 3, Math.round(CAR + (f - 6.977) / 0.06 * (NF / 2 - 4)))); }
    function addBurst(kind, t) {
      var v = sol(t), size = Math.min(3.4, 0.7 + Math.log(1 + v * 2) * 0.8);
      if (kind === 'sell') {
        var spread = Math.min(NF / 2, 6 + v * 5);
        S.bursts.push({ kind: 'sell', bin: binOf(t && t.wallet), amp: Math.min(1.3, 0.35 + v * 0.18), spread: spread, rows: 16 + Math.min(24, v * 4), age: 0 });
        if (v >= 5) { S.bursts.push({ kind: 'storm', bin: CAR, amp: 0.9, spread: NF, rows: 40, age: 0 }); S.storm = 1; }
        S.energy = Math.min(1, S.energy + 0.25 + v * 0.05);
      } else {
        var whale = kind === 'whale';
        var b = { kind: whale ? 'whale' : 'buy', bin: binOf(t && t.wallet), amp: size * (whale ? 1.35 : 1), spread: whale ? 2.1 : 1.25, rows: whale ? 46 : 28, age: 0 };
        S.bursts.push(b);
        S.energy = Math.min(1, S.energy + (whale ? 0.9 : 0.4));
        if (t && t.wallet && !t.quiet) label(b, '+' + amt(v) + ' SOL  ' + short(t.wallet), whale);
      }
      if (S.bursts.length > 40) S.bursts.splice(0, S.bursts.length - 40);
      if (scope) scope.kick();
    }
    function label(b, text, hot) {
      if (labels.length >= Q.labels) { var old = labels.shift(); old.e.remove(); }
      var e = document.createElement('span'); e.className = 'vtag' + (hot ? ' hot' : ''); e.textContent = text; labelBox.appendChild(e);
      labels.push({ e: e, bin: b.bin, born: performance.now(), amp: b.amp, rowAt: 0 });
    }

    function newRow(t) {
      // Shift every row one step toward the horizon, then write the new front row.
      var last = rows.pop(), lastS = stat.pop(); rows.unshift(last); stat.unshift(lastS);
      var boost = S.gain || 0, row = rows[0], st = stat[0], car = (S.idle ? 0.18 : 0.35 + S.cipher / 100 * 2.0) * (1 + boost / 25), floor = 1 / (1 + boost / 15);
      var pulseCar = S.bcast ? (S.digit >= 0 ? 1.6 : 0.6) : 0;
      for (var f = 0; f < NF; f++) {
        var d = f - CAR, n = Math.random();
        // Noise floor, with a slow ripple so the band breathes.
        var h = (0.04 + n * n * 0.1 + Math.max(0, Math.sin(f * 0.21 + t * 0.7) * Math.sin(f * 0.053 - t * 0.31)) * 0.06) * floor;
        // The carrier: a sharp ridge with sidebands that flutter.
        h += car * Math.exp(-d * d / 1.4) * (0.92 + Math.sin(t * 7) * 0.08) + car * 0.25 * Math.exp(-Math.pow(Math.abs(d) - 3, 2) / 0.8) * (0.5 + 0.5 * Math.sin(t * 11 + f));
        if (pulseCar) h += pulseCar * Math.exp(-d * d / (S.digit >= 0 ? 6 : 2)) * (0.7 + 0.3 * Math.random());
        for (var gk = 0; gk < ghosts.length; gk++) { var gh = ghosts[gk], gd = f - gh.bin; if (gd > -5 && gd < 5) h += gh.amp * Math.exp(-gd * gd / gh.w) * (0.6 + 0.4 * Math.sin(t * 1.3 + gh.ph)); }
        row[f] = h; st[f] = 0;
      }
      ghosts.forEach(function (gh) { gh.bin += gh.drift; if (gh.bin < 4 || gh.bin > NF - 5 || Math.abs(gh.bin - CAR) < 3) gh.drift = -gh.drift; });
      // Now and then a faint blip somewhere on the band.
      if (Math.random() < 0.04) S.bursts.push({ kind: 'buy', bin: 3 + Math.floor(Math.random() * (NF - 6)), amp: 0.25 + Math.random() * 0.3, spread: 0.9, rows: 6 + Math.floor(Math.random() * 10), age: 0 });
      S.bursts = S.bursts.filter(function (b) {
        var life = 1 - b.age / b.rows; if (life <= 0) return false;
        var env = b.age < 3 ? (b.age + 1) / 4 : Math.pow(life, 1.3);
        for (var f = 0; f < NF; f++) {
          var d = f - b.bin;
          if (b.kind === 'sell' || b.kind === 'storm') {
            var w = Math.exp(-d * d / (b.spread * b.spread));
            if (w < 0.02) continue;
            var spike = Math.random() < 0.35 ? Math.random() : Math.random() * 0.2;
            row[f] += b.amp * w * env * spike; st[f] = Math.min(1, st[f] + w * env * 1.4);
          } else {
            var g = Math.exp(-d * d / (b.spread * b.spread));
            if (g < 0.01) continue;
            row[f] += b.amp * g * env * (0.9 + Math.random() * 0.15);
          }
        }
        b.age++; return true;
      });
      labels.forEach(function (l) { l.rowAt++; });
    }
    function writeGeometry() {
      var p = pos.array, flash = S.flash;
      for (var r = 0; r < NT; r++) {
        var row = rows[r], st = stat[r], fade = 1 - r / NT * 0.35, lip = r < 5 ? (r + 1) / 6 : 1;
        for (var f = 0; f < NF; f++) {
          var vi = (NT - 1 - r) * NF + f, h = row[f] * lip; // the plane's first row is the far one
          p[vi * 3 + 1] = h;
          var k = Math.min(1, h / 2.6);
          if (k < 0.18) tmpC.copy(colLow).lerp(colMid, k / 0.18);
          else if (k < 0.6) tmpC.copy(colMid).lerp(colHi, (k - 0.18) / 0.42);
          else tmpC.copy(colHi).lerp(colTop, (k - 0.6) / 0.4);
          if (st[f] > 0) tmpC.lerp(colStat, Math.min(0.85, st[f] * 0.8));
          if (flash > 0) tmpC.lerp(colTop, flash * 0.6);
          col[vi * 3] = tmpC.r * fade; col[vi * 3 + 1] = tmpC.g * fade; col[vi * 3 + 2] = tmpC.b * fade;
        }
      }
      pos.needsUpdate = true; geo.attributes.color.needsUpdate = true;
      for (var q = 0; q < NF; q++) { nowPos[q * 3] = fx(q); nowPos[q * 3 + 1] = rows[NOW][q] + 0.03; nowPos[q * 3 + 2] = rz(NOW); }
      nowGeo.attributes.position.needsUpdate = true;
    }

    /* camera: low over the front of the band, drifting slowly */
    var t = 0, shake = 0, rowAcc = 0, P = new T.Vector3();
    function place() {
      // High enough to look down into the band, so the nearest rows never stand up as a silhouette.
      var a = W / H, tall = a < 1.2, back = tall ? 4.2 : 10, up = tall ? 9.2 : 7.4; MS = tall ? 0.42 : 1;
      cam.position.set(Math.sin(t * 0.07) * 1.4 + (Math.random() - 0.5) * shake, up + Math.sin(t * 0.11) * 0.35 + (Math.random() - 0.5) * shake, back);
      cam.lookAt(Math.sin(t * 0.05) * 0.7, tall ? -1.5 : 0.4, tall ? -DEPTH * 0.28 : -DEPTH * 0.4);
      cam.fov = tall ? 70 : 50; cam.aspect = a; cam.updateProjectionMatrix();
    }
    function project(x, y, z) { P.set(x, y, z).project(cam); return { x: (P.x + 1) / 2 * W, y: (1 - P.y) / 2 * H, front: P.z < 1 }; }
    function fx(f) { return -WIDTH / 2 + f / (NF - 1) * WIDTH; }
    function rz(r) { return 2 - r / (NT - 1) * DEPTH; }
    function drawLabels(now) {
      drawMasts();
      marks.forEach(function (m) {
        var f = CAR + (m.f - 6.977) / 0.06 * (NF / 2 - 4), q = project(fx(f), 0.1, rz(Math.round(NT * 0.12)));
        m.e.style.transform = 'translate(' + Math.round(q.x) + 'px,' + Math.round(q.y) + 'px)';
        m.e.className = Math.abs(m.f - 6.977) < 0.001 ? 'car' : '';
      });
      if (markBin >= 0) { var mq2 = project(fx(markBin), 0.1, rz(Math.round(NT * 0.2))); markTag.style.transform = 'translate(' + Math.round(mq2.x) + 'px,' + Math.round(mq2.y) + 'px) translate(-50%,-100%)'; }
      labels = labels.filter(function (l) {
        var age = (now - l.born) / 1000; if (age > 5 || l.rowAt >= NT) { l.e.remove(); return false; }
        var r = Math.min(NT - 1, l.rowAt), q = project(fx(l.bin), Math.max(0.5, rows[r][l.bin]) + 0.35, rz(r));
        l.e.style.transform = 'translate(' + Math.round(q.x) + 'px,' + Math.round(q.y) + 'px) translate(-50%,-100%)';
        l.e.style.opacity = Math.max(0, Math.min(1, 1.6 - age / 3)).toFixed(2);
        return true;
      });
    }

    /* HUD text */
    var hud = { gain: document.getElementById('vgain'), pct: document.getElementById('vpct'), warn: document.getElementById('vwarn'), rate: document.getElementById('vrate') }, lastLabel = '';
    function hudText() {
      var now = Date.now(); S.buyTimes = S.buyTimes.filter(function (x) { return now - x < 60000; });
      var pre = window.NJ_PRE, preLeft = pre ? Math.max(0, pre.deadline - Date.now()) : 0;
      function hms(ms) { var x = Math.floor(ms / 1000), h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, sec = x % 60; return (h ? h + 'h ' : '') + String(m).padStart(2, '0') + 'm ' + String(sec).padStart(2, '0') + 's'; }
      if (hud.pct) hud.pct.textContent = S.bcast && S.mode === 'tape' ? 'RECORDING' : S.bcast && S.mode === 'countdown' && pre ? 'on air in ' + hms(preLeft) : pre ? 'on air in ' + hms(preLeft) : S.idle ? 'no carrier' : S.bcast ? (S.mode === 'morse' ? 'MORSE' : S.mode === 'tape' ? 'RECORDING' : S.mode === 'countdown' ? 'COUNTDOWN' : 'BROADCAST') : 'pad ' + S.cipher.toFixed(1) + '% decoded';
      if (hud.rate) hud.rate.textContent = S.buyTimes.length + ' on air / min';
      if (hud.gain) { hud.gain.hidden = !S.antennas; hud.gain.textContent = 'array +' + (S.gain || 0).toFixed(1) + ' dB  ' + S.antennas + (S.antennas === 1 ? ' antenna' : ' antennas'); }
      if (hud.warn) { var storm = S.bursts.some(function (b) { return b.kind === 'storm'; }); hud.warn.hidden = !storm && !S.bcast; hud.warn.textContent = S.bcast ? (S.mode === 'morse' ? 'NIGHTJAR is keying' : S.mode === 'tape' ? 'a damaged recording' : S.mode === 'countdown' ? 'NIGHTJAR counts down' : 'NIGHTJAR is reading') : 'heavy static'; hud.warn.className = 'vwarn' + (S.bcast ? ' on' : ''); }
      var lab = 'Receiver view of the band around 6.977 megahertz. Pad ' + Math.round(S.cipher) + ' percent decoded. ' + S.buyTimes.length + ' signals in the last minute.';
      if (lab !== lastLabel) { cvs.setAttribute('aria-label', lab); lastLabel = lab; }
    }

    /* events */
    document.addEventListener('mf:wire', function (e) {
      var d = e.detail || {}; if (d.kind === 'mine') { S.energy = Math.min(1, S.energy + 0.3); return; }
      addBurst(d.kind, d.t); S.buyTimes.push(Date.now());
      flow.push({ buy: d.kind !== 'sell', sol: sol(d.t), at: Date.now() }); meter();
      if (d.kind === 'whale') shake = 0.25;
      settle(30);
    });
    document.addEventListener('mf:cipher', function (e) { var d = e.detail || {}; S.cipher = Math.max(0, Math.min(100, +d.pct || 0)); S.idle = !!d.idle; settle(10); });
    document.addEventListener('mf:level', function () { S.flash = 1; shake = 0.5; settle(20); });
    // Static from a background transmission: on the band only, not counted as a trade.
    document.addEventListener('nj:static', function () { addBurst('sell', { sol: 3 }); settle(20); });
    document.addEventListener('nj:bcast', function (e) { var d = e.detail || {}; S.bcast = d.on ? 1 : 0; S.mode = d.mode || ''; S.digit = d.digit == null ? -1 : d.digit; if (d.digit != null && d.digit >= 0) S.energy = Math.min(1, S.energy + 0.5); wake(); });

    /* the loop: only while the view can be seen */
    var seen = true, last = performance.now(), raf = 0, hudT = 0;
    function covered() { var w = document.getElementById('win'), i = document.getElementById('intro'); return (w && !w.hidden) || (i && !i.hidden); }
    function live() { return seen && !document.hidden && !covered(); }
    function step(dt) {
      t += dt; rowAcc += dt * ROWS_PER_SEC;
      var n = 0; while (rowAcc >= 1 && n < 4) { newRow(t); rowAcc -= 1; n++; }
      if (rowAcc > 4) rowAcc = 0;
      S.flash = Math.max(0, S.flash - dt * 0.8); shake = Math.max(0, shake - dt * 0.6);
      gridMat.opacity = (lite ? 0.08 : 0.11) + S.flash * 0.3;
      tune.material.opacity = S.bcast ? 0.55 + Math.sin(t * 12) * 0.2 : 0.3;
      stars.rotation.z = Math.sin(t * 0.02) * 0.02;
      stepArray(dt); place(); writeGeometry();
    }
    function loop(now) {
      raf = 0; var dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
      if (!live()) return;
      step(dt); renderer.render(scene, cam); drawLabels(now);
      if (window.NJ_CLIP_FRAME) window.NJ_CLIP_FRAME(cvs);
      hudT += dt; if (hudT > 0.25) { hudT = 0; hudText(); }
      raf = requestAnimationFrame(loop);
    }
    setInterval(function () { if (window.NJ_PRE) hudText(); }, 1000); // the countdown ticks even when nothing moves
    function wake() { if (calm) { settle(0); return; } if (!raf && live()) { last = performance.now(); raf = requestAnimationFrame(loop); } if (scope) scope.kick(); }
    // Reduced motion: nothing moves on its own. Each event plays out as a few quick, still frames.
    function settle(n) {
      if (!calm) { wake(); return; }
      for (var i = 0; i < n; i++) step(1 / ROWS_PER_SEC);
      renderer.render(scene, cam); drawLabels(performance.now()); hudText();
    }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { seen = es[0].isIntersecting; wake(); }).observe(view);
    document.addEventListener('visibilitychange', wake);
    if ('MutationObserver' in window) {
      var mo = new MutationObserver(wake);
      ['win', 'intro'].forEach(function (id) { var nd = document.getElementById(id); if (nd) mo.observe(nd, { attributes: true, attributeFilter: ['hidden'] }); });
    }
    function resize() {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h || (w === W && h === H)) return;
      W = w; H = h; renderer.setSize(W, H); place();
      if (calm || !raf) settle(1);
    }
    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage); else window.addEventListener('resize', resize);

    // Fill the band before the first frame, so the view opens full rather than empty.
    for (var k = 0; k < NT; k++) { t += 1 / ROWS_PER_SEC; newRow(t); }
    place(); writeGeometry();
    if (window.MF_VIEW_STATE) { S.cipher = +window.MF_VIEW_STATE.pct || 0; S.idle = !!window.MF_VIEW_STATE.idle; }
    if (calm) settle(1); else wake();
    try { var saved = JSON.parse(localStorage.getItem('nj:mywallet') || 'null'); if (saved) setMark(saved); } catch (e) { /* none */ }
    arrayHook = syncArray; if (arrayData !== null) syncArray(arrayData);
    // A creator's signal from their antenna page: it relays from that coin's mast to the founder on every receiver.
    var relaySeen = null;
    function onRelay(r) {
      if (!r || !r.id) return;
      var last = +(localStorage.getItem('nj:relay') || 0);
      if (relaySeen === null) { relaySeen = r.id; if (r.id <= last || (r.age != null ? r.age : 0) > 120000) { try { localStorage.setItem('nj:relay', String(Math.max(last, r.id))); } catch (e) { /* fine */ } return; } }
      if (r.id <= last) return;
      try { localStorage.setItem('nj:relay', String(r.id)); } catch (e) { /* fine */ }
      var m = masts.filter(function (x) { return x.key === r.mint; })[0], f = masts.filter(function (x) { return x.a.founder; })[0];
      var label = r.symbol ? '$' + r.symbol : r.antenna === 'founder' ? 'the founder' : r.antenna, sym = '';
      if (m) { sayOn(m, '\u201C' + r.text + '\u201D', 7); if (f && f !== m) arc(m, f, '#7fe7ff', 0.95, 1.4, function () { sayOn(f, 'relay from ' + label, 3); }); }
      if (window.NJ_TERM) window.NJ_TERM.out('~ ' + label + sym + ' relays to the founder: \u201C' + r.text + '\u201D', 'big');
      try { document.dispatchEvent(new CustomEvent('nj:relay', { detail: r })); } catch (e) { /* fine */ }
      wake();
    }
    relayHook = onRelay; if (relayData) onRelay(relayData);
    window.NJ_VIEW = { chat: function () { chatter(); }, masts: function () { return masts.map(function (m) { return { id: m.a.id || 'founder', symbol: m.a.symbol, grow: m.grow }; }); }, pulse: function (i, side) { var m = masts.filter(function (x) { return !x.a.founder; })[i || 0]; if (m) pulse(m, { side: side || 'buy', sol: 0.8 }); }, mark: setMark, state: function () { return S; }, step: function (n) { for (var i = 0; i < n; i++) step(1 / 30); renderer.render(scene, cam); drawLabels(performance.now()); hudText(); } };
  }
})();
