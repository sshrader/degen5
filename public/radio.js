// The station's sound, made live in the browser with the Web Audio API (no audio files).
// Off until the visitor turns it on (TUNE IN in the intro, the sound button, or the listen command).
//   - a shortwave hiss under everything
//   - a real buy rings a bell, pitched from the buyer's wallet; a whale rings a chord
//   - a real sell is a crackle of static
//   - a page decoding plays NIGHTJAR's nine falling chimes
// And the nightly broadcast: at 03:00 UTC, while the page is open, the receiver plays the chimes and reads five-digit
// groups built from that day's real numbers (frequency, night number, pad %, receivers, and groups from the coin's
// address and the date, the same for everyone). The replay button plays tonight's broadcast at any time.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('nj:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('nj:' + k, JSON.stringify(v)); } catch (e) { /* convenience only */ } }
  };
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, analyser = null, hiss = null, whistle = null, on = false, waveBuf = null, lastChime = 0, reading = false;
  // A minor pentatonic over two octaves: any two notes sound fine together.
  var SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99];

  function build() {
    if (ctx || !AC) return !!ctx;
    ctx = new AC();
    var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = 0;
    analyser = ctx.createAnalyser(); analyser.fftSize = 512; waveBuf = new Uint8Array(analyser.fftSize);
    master.connect(comp); comp.connect(analyser); analyser.connect(ctx.destination);
    // Shortwave hiss: looping noise through a band-pass whose centre wanders.
    var len = ctx.sampleRate * 2, nb = ctx.createBuffer(1, len, ctx.sampleRate), ch = nb.getChannelData(0);
    for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    hiss = ctx.createBufferSource(); hiss.buffer = nb; hiss.loop = true;
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.6;
    var hg = ctx.createGain(); hg.gain.value = 0.035;
    var lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.13; lg.gain.value = 700; lfo.connect(lg); lg.connect(bp.frequency); lfo.start();
    hiss.connect(bp); bp.connect(hg); hg.connect(master); hiss.start();
    // A faint heterodyne whistle that drifts, like a receiver slightly off the carrier.
    whistle = ctx.createOscillator(); whistle.type = 'sine'; whistle.frequency.value = 620;
    var wg = ctx.createGain(); wg.gain.value = 0.0035; whistle.connect(wg); wg.connect(master); whistle.start();
    var wl = ctx.createOscillator(), wlg = ctx.createGain(); wl.frequency.value = 0.07; wlg.gain.value = 40; wl.connect(wlg); wlg.connect(whistle.frequency); wl.start();
    return true;
  }
  function fade(to, s) { if (!master) return; var t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(to, t + (s || 0.4)); }

  function bell(freq, when, vol, dur) {
    if (!ctx) return;
    var t = when || ctx.currentTime;
    [[1, 1], [2.76, 0.35], [5.4, 0.12]].forEach(function (p) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq * p[0];
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * p[1], t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 1.6) / p[0] * 1.4);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + (dur || 1.6) * 1.5);
    });
  }
  function crackle(size) {
    if (!ctx) return;
    var t = ctx.currentTime, d = 0.25 + Math.min(0.9, size * 0.08), len = Math.floor(ctx.sampleRate * d), b = ctx.createBuffer(1, len, ctx.sampleRate), c = b.getChannelData(0);
    // Gated noise: bursts and gaps, the sound of interference.
    var gate = 1;
    for (var i = 0; i < len; i++) { if (i % 300 === 0) gate = Math.random() < 0.55 ? Math.random() : 0; c[i] = (Math.random() * 2 - 1) * gate * (1 - i / len); }
    var s = ctx.createBufferSource(); s.buffer = b;
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    var g = ctx.createGain(); g.gain.value = Math.min(0.5, 0.18 + size * 0.03);
    s.connect(hp); hp.connect(g); g.connect(master); s.start(t);
  }
  function hashOf(str) { var h = 2166136261; str = String(str || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function chimes(when) {
    // Nine falling notes: NIGHTJAR's preamble.
    var t = when || ctx.currentTime + 0.05;
    for (var i = 0; i < 9; i++) bell(SCALE[9 - i] , t + i * 0.32, 0.22, 1.4);
    return t + 9 * 0.32;
  }

  /* ---------- on and off ---------- */
  function setBtn() { var b = $('snd'); if (!b) return; b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.textContent = on ? 'sound on' : 'sound off'; b.classList.toggle('on', on); }
  // The Railway switches, read from the live feed: SOUND=off, BROADCAST=off.
  var F = {};
  function applyFeatures(d) {
    if (!d || !d.features) return; F = d.features;
    // The admin pressed Broadcast now: play it once per id, if it was pressed in the last 10 minutes.
    var bn = d.bcastNow;
    if (bn && bn.id && bn.id > store.get('bcastNow', 0)) { store.set('bcastNow', bn.id); if ((bn.age != null ? bn.age : Date.now() - bn.at) < 600000 && F.broadcast !== false) setTimeout(function () { broadcast(false); }, 1500); }
    // The admin pressed Play a recording: play that tape once per id, if it was pressed in the last 5 minutes.
    var rc = d.recording;
    if (rc && rc.id && rc.id > store.get('recNow', 0)) { store.set('recNow', rc.id); if ((rc.age != null ? rc.age : Date.now() - rc.at) < 300000 && F.recordings !== false) whenQuiet(function () { tape(rc.n - 1); }, 1200); }
    applyPre(d.prelaunch);
    // Teaser (PRELAUNCH=true): no coins or launch pad on the page, and recordings, mostly reels, every few minutes.
    var wasTease = TEASE; TEASE = !!d.teaser; document.body.classList.toggle('teaser', TEASE);
    if (TEASE && !wasTease && recTimer && !PRE) recNext((10 + Math.random() * 15) * 1000);
    recStart();
    var b = $('snd'); if (b) b.hidden = F.sound === false;
    var r = $('replay'); if (r) r.hidden = F.broadcast === false;
    var bc = $('bcast'); if (bc) bc.hidden = F.broadcast === false;
    if (F.sound === false && on) disable();
  }
  window.addEventListener('load', function () { if (window.MF_LIVE) window.MF_LIVE.on(applyFeatures); });
  function enable() {
    if (F.sound === false) return false;
    if (!build()) return false;
    if (ctx.state === 'suspended') ctx.resume();
    on = true; fade(0.6, 0.8); store.set('sound', true); setBtn();
    // iPhone only lets a page speak after it has spoken once during a tap: a silent word unlocks it.
    try { if (window.speechSynthesis && !window.speechSynthesis.speaking) { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); } } catch (e) { /* fine */ }
    loadVoice('core'); if (PRE) loadVoice('countdown');
    return true;
  }
  function disable() { on = false; fade(0, 0.3); store.set('sound', false); setBtn(); if (window.speechSynthesis) window.speechSynthesis.cancel(); }
  function toggle() { if (on) disable(); else enable(); return on; }
  var snd = $('snd'); if (snd) snd.addEventListener('click', toggle);
  setBtn();
  // Remember sound on: a visitor who left it on gets it back at their first click, tap or key press anywhere
  // (browsers only let sound start from one). Their click on the sound button itself is left to the button.
  if (store.get('sound', null) === true && F.sound !== false) {
    if (snd) { snd.textContent = 'tap for sound'; snd.classList.add('resume'); }
    var resume = function (e) {
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (k) { document.removeEventListener(k, resume, true); });
      if (snd) snd.classList.remove('resume');
      if (e && e.target && snd && (e.target === snd || snd.contains(e.target))) { setBtn(); return; }
      if (!on) enable();
    };
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (k) { document.addEventListener(k, resume, true); });
  }
  // Be polite in the background: silence when the tab is hidden, back on when it returns.
  document.addEventListener('visibilitychange', function () { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (on || reading) ctx.resume(); });

  /* ---------- trades ---------- */
  document.addEventListener('mf:wire', function (e) {
    if (!on || !ctx || document.hidden) return;
    var d = e.detail || {}, tr = d.t || {}, now = performance.now();
    if (now - lastChime < 110) return; lastChime = now;
    var v = +tr.sol || 0.2;
    if (d.kind === 'sell') crackle(v);
    else if (d.kind === 'whale') { var f = SCALE[hashOf(tr.wallet) % 5]; bell(f, 0, 0.3, 2.4); bell(f * 1.5, ctx.currentTime + 0.06, 0.2, 2.2); bell(f * 2, ctx.currentTime + 0.12, 0.16, 2.0); }
    else if (d.kind === 'buy') bell(SCALE[hashOf(tr.wallet) % SCALE.length], 0, Math.min(0.28, 0.1 + Math.log(1 + v) * 0.08), 1.6);
    else if (d.kind === 'mine') bell(SCALE[7], 0, 0.12, 1.2);
  });
  document.addEventListener('mf:level', function () { if (on && ctx && !document.hidden) chimes(); });

  /* ---------- the nightly broadcast ---------- */
  function utcDay(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }
  function nextAt(now) { var d = new Date(now), t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 3, 0, 0); return t <= now ? t + 86400000 : t; }
  function p5(n) { n = Math.max(0, Math.floor(n)) % 100000; return ('00000' + n).slice(-5); }
  // Tonight's groups: the same for every receiver, built from the coin's real numbers and the date.
  // Tonight's word: one from the story, the same for everyone, hidden in groups 5 to 7 as letter pairs (01 = A ... 26 = Z),
  // padded with 00 and ended with a check digit (the sum of the other fourteen digits, mod 10).
  var CODEWORDS = ['BUOY', 'LEDGER', 'TAPES', 'ARRAY', 'CHIMES', 'CARRIER', 'SWELL', 'SONAR', 'RECEIVE', 'BALANCE', 'REELS', 'SIGNAL', 'STATIC', 'ANCHOR',
    'NORTH', 'DEPTH', 'NIGHT', 'LISTEN', 'PAGES', 'ENTRY', 'BOOKS', 'MAST', 'OCEAN', 'SILENT', 'VOICE', 'ECHO', 'TENTH', 'DIAL', 'KEEPER', 'TIDE'];
  function word() {
    var D = window.NJ_TERM && window.NJ_TERM.data(), mint = D && D.coin ? D.coin.mint : 'NO-CARRIER';
    return CODEWORDS[hashOf(mint + utcDay(Date.now() - 3 * 3600000) + 'w') % CODEWORDS.length];
  }
  function groups() {
    var D = window.NJ_TERM && window.NJ_TERM.data(), b = D && D.breach;
    var night = Math.floor((Date.now() - Date.UTC(1977, 8, 2, 3)) / 86400000) + 1;
    var g = ['06977', p5(night), p5(b ? b.cipher * 100 : 0), p5(b && b.nodes != null ? b.nodes : (b ? b.operators : 0))];
    var digits = word().split('').map(function (ch) { return ('0' + (ch.charCodeAt(0) - 64)).slice(-2); }).join('');
    while (digits.length < 14) digits += '00';
    var sum = 0; for (var i = 0; i < 14; i++) sum += +digits[i];
    digits += String(sum % 10);
    g.push(digits.slice(0, 5), digits.slice(5, 10), digits.slice(10, 15));
    g.push('00000');
    return g;
  }
  var WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  function voice() {
    var vs = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    return vs.filter(function (v) { return /^en/i.test(v.lang) && /female|samantha|zira|susan|karen|moira|tessa|serena|google uk english female/i.test(v.name); })[0] || vs.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }
  function say(digit) {
    // the recorded station voice when it has loaded, else the browser's own
    if (on && ctx && F.voice !== false && VOICE['d-' + digit]) return clip('d-' + digit, WORDS[digit]).then(function () { return wait(120); });
    return new Promise(function (ok) {
      if (!window.speechSynthesis || !on || F.voice === false) { if (ctx && on) bell(330 + digit * 22, 0, 0.18, 0.4); setTimeout(ok, 520); return; }
      var u = new SpeechSynthesisUtterance(WORDS[digit]); var v = voice(); if (v) u.voice = v;
      u.rate = 0.72; u.pitch = 0.55; u.volume = 0.9;
      var done = false, fin = function () { if (!done) { done = true; setTimeout(ok, 140); } };
      u.onend = fin; u.onerror = fin; setTimeout(fin, 1500);
      window.speechSynthesis.speak(u);
    });
  }
  function emit(onAir, digit, mode) { try { document.dispatchEvent(new CustomEvent('nj:bcast', { detail: { on: onAir, digit: digit, mode: mode } })); } catch (e) { /* fine */ } }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  async function broadcast(manual) {
    if (reading) return; reading = true;
    var audible = on;
    // A replay is a click, so it may play aloud even when sound is off; the setting itself is left as it was.
    if (manual && !on && build()) { if (ctx.state === 'suspended') ctx.resume(); fade(0.6, 0.3); on = true; audible = true; var restore = true; }
    var term = window.NJ_TERM, g = groups();
    if (term) term.out((manual ? 'replay: ' : '') + 'NIGHTJAR  6.977 MHz  ' + new Date().toISOString().slice(0, 10) + '  03:00 UTC', 'big alert');
    if (!audible && window.MF_APPS) window.MF_APPS.kit.toast('NIGHTJAR is reading. Turn sound on to hear it.');
    emit(true, -1);
    if (audible && ctx) { var end = chimes(); await wait((end - ctx.currentTime) * 1000 + 600); } else await wait(2400);
    var line = term ? term.out('', 'h bc') : null;
    for (var i = 0; i < g.length; i++) {
      for (var k = 0; k < 5; k++) {
        var dg = +g[i][k]; emit(true, dg);
        if (line) { line.textContent = g.slice(0, i).join(' ') + (i ? ' ' : '') + g[i].slice(0, k + 1); line.parentNode.scrollTop = line.parentNode.scrollHeight; }
        if (audible) await say(dg); else await wait(380);
        emit(true, -1);
      }
      await wait(audible ? 650 : 320);
    }
    // Since graduation the station adds one line in plain voice after the numbers.
    var Dd = window.NJ_TERM && window.NJ_TERM.data(), lv = Dd && Dd.breach ? Dd.breach.level : 0;
    if (lv >= 5) {
      var plain = lv >= 9 ? 'THE LEDGER BALANCES. SEE YOU AT 03:00.' : lv >= 6 ? 'THE OTHER BOOK IS LISTENING TOO.' : 'HELLO, RECEIVERS.';
      if (term) term.out(plain, 'bc');
      if (audible) await clip('plain-' + (lv >= 9 ? 2 : lv >= 6 ? 1 : 0), plain); else await wait(1500);
    }
    if (audible && ctx) { bell(SCALE[2], 0, 0.2, 1.8); await wait(500); bell(SCALE[0], 0, 0.2, 2.2); }
    if (term) term.out('end of broadcast. see you at 03:00.', 'd');
    emit(false, null);
    if (restore) { on = false; fade(0, 1.5); setBtn(); }
    reading = false;
  }
  var rp = $('replay'); if (rp) rp.addEventListener('click', function () { broadcast(true); });

  /* ---------- for interruptions: an alert tone of NIGHTJAR's own, and the flat voice ---------- */
  // Two notes alternating, triangle-shaped. Deliberately not the real emergency alert tones.
  function alarm(sec, force) {
    var restore = false;
    if (force && !on && build()) { if (ctx.state === 'suspended') ctx.resume(); fade(0.6, 0.1); on = true; restore = true; }
    if (!on || !ctx) return { audible: false, restore: false };
    var t = ctx.currentTime + 0.05, step = 0.22, n = Math.floor(sec / step);
    for (var i = 0; i < n; i++) {
      var o = ctx.createOscillator(), g = ctx.createGain(), at = t + i * step;
      o.type = 'triangle'; o.frequency.value = i % 2 ? 820 : 610;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.16, at + 0.01); g.gain.setValueAtTime(0.16, at + step - 0.02); g.gain.linearRampToValueAtTime(0, at + step);
      o.connect(g); g.connect(master); o.start(at); o.stop(at + step + 0.02);
    }
    return { audible: true, restore: restore };
  }
  function speak(text, voiceOn) {
    return new Promise(function (ok) {
      var est = 1200 + String(text).length * 72;
      if (!voiceOn || !on || !window.speechSynthesis) { setTimeout(ok, est); return; }
      var u = new SpeechSynthesisUtterance(String(text).toLowerCase()); var v = voice(); if (v) u.voice = v;
      u.rate = 0.82; u.pitch = 0.5; u.volume = 0.95;
      var done = false, fin = function () { if (!done) { done = true; ok(); } };
      u.onend = fin; u.onerror = fin; setTimeout(fin, est * 2.5);
      // Chrome can drop a line spoken right after cancel(), so cancel only if something is talking, and wait a beat.
      var ss = window.speechSynthesis;
      if (ss.speaking || ss.pending) { ss.cancel(); setTimeout(function () { ss.speak(u); }, 80); } else ss.speak(u);
    });
  }
  function hush() { if (window.speechSynthesis) window.speechSynthesis.cancel(); }

  /* ---------- Morse: messages the admin keys out through the station ---------- */
  var MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
    0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
    '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.' };
  var DOT = 60, GAP = 1.1; // about 20 words per minute; gaps between letters and words a little wider so it is easier to follow
  function tone(ms, vol, hz) {
    if (!ctx) return;
    var v = vol || 0.22, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = hz || 700;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.006); g.gain.setValueAtTime(v, t + ms / 1000 - 0.006); g.gain.linearRampToValueAtTime(0, t + ms / 1000);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + ms / 1000 + 0.02);
  }
  function emitKey(down) { try { document.dispatchEvent(new CustomEvent('nj:bcast', { detail: { on: true, digit: down ? 1 : -1, mode: 'morse' } })); } catch (e) { /* fine */ } }
  async function morse(text, opts) {
    opts = opts || {};
    text = String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
    if (!text || reading) return false;
    reading = true;
    var audible = on, restore = false;
    if (opts.force && !on && build()) { if (ctx.state === 'suspended') ctx.resume(); fade(0.6, 0.2); on = true; audible = true; restore = true; }
    var term = window.NJ_TERM, bg = !!opts.background;
    if (term && !bg) term.out(opts.local ? 'local practice: morse' : 'NIGHTJAR  6.977 MHz  incoming morse' + (opts.at ? '  ' + new Date(opts.at).toISOString().slice(11, 16) + ' UTC' : ''), opts.local ? 'h' : 'big alert');
    if (!audible && !opts.local && !bg && window.MF_APPS) window.MF_APPS.kit.toast('NIGHTJAR is keying a message. Turn sound on to hear it.');
    var codeLine = term ? term.out(bg ? '~ ' : '', bg ? 'amb' : 'h mc') : null, textLine = term && !bg ? term.out('', 'bc') : null, codeSoFar = bg ? '~ faint morse: ' : '', textSoFar = '';
    function show() {
      if (codeLine) codeLine.textContent = codeSoFar; if (textLine) textLine.textContent = textSoFar + '\u2588';
      if (codeLine) codeLine.parentNode.scrollTop = codeLine.parentNode.scrollHeight;
    }
    await wait(200);
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === ' ') { codeSoFar += ' / '; textSoFar += ' '; show(); await wait(DOT * 7 * GAP); continue; }
      var code = MORSE[ch]; if (!code) continue;
      for (var k = 0; k < code.length; k++) {
        var len = code[k] === '.' ? DOT : DOT * 3;
        emitKey(true); if (audible) tone(len, bg ? 0.08 : 0.22, bg ? 640 : 700);
        codeSoFar += code[k]; show();
        await wait(len); emitKey(false); await wait(DOT);
      }
      codeSoFar += ' '; textSoFar += ch; show();
      await wait(DOT * 3 * GAP);
    }
    if (textLine) textLine.textContent = textSoFar;
    if (bg && codeLine) codeLine.textContent = codeSoFar + '  (' + text + ')';
    if (term && !bg) term.out(opts.local ? 'end of practice.' : 'end of message. type morse to hear it again.', 'd');
    try { document.dispatchEvent(new CustomEvent('nj:bcast', { detail: { on: false, digit: null } })); } catch (e) { /* fine */ }
    if (restore) { on = false; fade(0, 1); setBtn(); }
    reading = false;
    return true;
  }

  // The countdown in the status bar, and the broadcast itself at 03:00 UTC for anyone with the page open.
  var target = nextAt(Date.now());
  function tick() {
    var now = Date.now(), left = target - now, el = $('bcastin');
    if (left <= 0) { target = nextAt(now + 1000); if (left > -60000 && F.broadcast !== false) broadcast(false); }
    // Ten minutes before, once per night: a heads-up in the terminal and a toast.
    if (left <= 600000 && left > 595000 && F.broadcast !== false && store.get('warned', 0) !== target) {
      store.set('warned', target);
      if (window.NJ_TERM) window.NJ_TERM.out('NIGHTJAR reads in 10 minutes. Turn your sound on and stay tuned.', 'h');
      if (window.MF_APPS) window.MF_APPS.kit.toast('NIGHTJAR reads in 10 minutes.');
    }
    if (el) {
      var s = Math.max(0, Math.floor((target - Date.now()) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
      el.textContent = reading ? 'on air' : h ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m + 'm ' + ('0' + (s % 60)).slice(-2) + 's';
    }
  }
  setInterval(tick, 1000); tick();
  if (window.speechSynthesis) { window.speechSynthesis.getVoices(); window.speechSynthesis.onvoiceschanged = function () { window.speechSynthesis.getVoices(); }; }

  /* ---------- background transmissions: switched on from /admin, random and short, between broadcasts ---------- */
  var AIR = { on: false, every: 5 }, airTimer = 0;
  var AIR_MORSE = ['CQ CQ DE NJ', 'LEDGER OPEN', 'R10 STAND BY', 'THE BUOY HOLDS', '52N 31W', 'QRV 6977', 'BALANCE', 'NJ NJ NJ', 'HOLD POSITION', 'TAPES SAFE'];
  var AIR_LINES = ['Receivers, hold position.', 'This is Nightjar. Stand by.', 'The ledger is open.', 'Ten receivers. One array.', 'Do not adjust your receiver.',
    'Six. Nine. Seven. Seven. Stand by.', 'The swell is charging the batteries.', 'Every entry is kept.', 'Receiver ten, acknowledge.', 'Nothing on land could keep it.'];
  var PHONETIC = { A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu' };
  var AIR_CALLS = ['NJ', 'NJX', 'RZ', 'NJR', 'TEN'];
  function pickA(a) { return a[Math.floor(Math.random() * a.length)]; }
  function airIdle() {
    var intro = $('intro'), intr = $('intr');
    return !reading && !document.hidden && !(intro && !intro.hidden) && !(intr && !intr.hidden) && !(window.NJ_TERM && window.NJ_TERM.running());
  }
  /* ---------- damaged tape recordings: real recorded voices (public/tapes), worn, cut and buried in static ---------- */
  var TAPES = null, tapeBufs = {}, lastTape = -1;
  function tapeIndex() { if (!TAPES) TAPES = fetch('/tapes/index.json').then(function (r) { return r.json(); }).catch(function () { TAPES = null; return []; }); return TAPES; }
  async function tape(n, opts) {
    opts = opts || {};
    var list = await tapeIndex(); if (!list.length) return false;
    // n: a tape by number; else a random one, a reel if opts.long, a short tape if opts.long === false
    var pool = list.map(function (t, k) { return k; }).filter(function (k) { return opts.long == null || !!list[k].long === !!opts.long; });
    if (!pool.length) pool = list.map(function (t, k) { return k; });
    var i = n != null && list[n] ? n : pool[Math.floor(Math.random() * pool.length)];
    if (n == null && i === lastTape && pool.length > 1) i = pool[(pool.indexOf(i) + 1) % pool.length];
    lastTape = i;
    var tp = list[i], term = window.NJ_TERM, label = tp.name || 'tape ' + String(i + 1).padStart(2, '0');
    var line = term ? term.out('~ a damaged recording on 6.977, ' + label + ': "', 'amb') : null, head = line ? line.textContent : '';
    reading = true; emit(true, 1, 'tape');
    try { document.dispatchEvent(new CustomEvent('nj:tape', { detail: { n: i, sec: tp.sec, text: tp.text, name: label } })); } catch (e) { /* fine */ }
    var dur = tp.sec * 1000, src = null;
    try {
      if (on && ctx) {
        if (!tapeBufs[i]) { var ab = await (await fetch('/tapes/' + tp.file)).arrayBuffer(); tapeBufs[i] = await new Promise(function (res, rej) { ctx.decodeAudioData(ab, res, rej); }); }
        crackle(2);
        src = ctx.createBufferSource(); src.buffer = tapeBufs[i]; src.playbackRate.value = 0.97 + Math.random() * 0.05;
        var g = ctx.createGain(); g.gain.value = opts.background ? 0.75 : 0.95; src.connect(g); g.connect(master); src.start(ctx.currentTime + 0.05);
        dur = tapeBufs[i].duration / src.playbackRate.value * 1000;
      }
      // the transcript types out over the length of the tape
      var t0 = Date.now(), txt = tp.text;
      while (Date.now() - t0 < dur) {
        var k = Math.floor(txt.length * Math.min(1, (Date.now() - t0) / dur));
        if (line) line.textContent = head + txt.slice(0, k);
        await wait(90);
      }
      if (line) line.textContent = head + txt + (/—$/.test(txt) ? '"  [tape ends]' : '"');
      if (on && ctx) crackle(1);
    } catch (e) { if (line) line.textContent = head + tp.text + '"'; }
    finally { emit(false, null); reading = false; }
    return true;
  }

  // Run fn once nothing else is on air (checked every 1.5 s, for up to 2 minutes).
  function whenQuiet(fn, delay) {
    var tries = 0;
    function go() { if (!reading && !document.hidden && !($('intro') && !$('intro').hidden)) fn(); else if (++tries < 80) setTimeout(go, 1500); }
    setTimeout(go, delay || 0);
  }
  // Recordings also surface on their own: the first about a minute after the page opens, then every 4 to 8 minutes.
  // Before go-live (pre-launch, set in /admin) they come every 1 to 5 minutes, and the first within about 20 seconds.
  var TEASE = false, recTimer = null, PRE = null, preDeadline = 0, wentLive = false;
  // Before go-live, most of what plays is a reel (about 30 seconds); after, a reel now and then. Not in the last six minutes.
  function reelNext() { if (preDeadline && preDeadline - Date.now() < 6 * 60000) return false; return Math.random() < (PRE || TEASE ? 0.65 : 0.25); }
  function recGap() { return PRE ? PRE.every * (0.7 + Math.random() * 0.6) * 60000 : TEASE ? (1.8 + Math.random() * 1.4) * 60000 : (4 + Math.random() * 4) * 60000; }
  function recNext(ms) {
    clearTimeout(recTimer);
    recTimer = setTimeout(function () {
      if (F.recordings === false) { recTimer = null; return; }
      if (preDeadline && preDeadline - Date.now() < 120000) recNext(30000); // keep the last two minutes clear for the countdown
      else if (airIdle()) tape(null, { background: !PRE, long: reelNext() }).then(function () { recNext(recGap()); }, function () { recNext(240000); });
      else recNext(15000);
    }, ms);
  }
  function recStart() { if (recTimer || F.recordings === false) return; recNext(PRE || TEASE ? (10 + Math.random() * 15) * 1000 : (40 + Math.random() * 40) * 1000); }
  function applyPre(p) {
    var was = !!PRE;
    PRE = p && p.left > 0 ? p : null;
    preDeadline = PRE ? Date.now() + PRE.left : 0;
    window.NJ_PRE = PRE ? { deadline: preDeadline, every: PRE.every } : null;
    if (PRE && ctx) loadVoice('countdown');
    if (PRE && !was) { wentLive = false; finalDone = false; prevLeft = null; recNext((10 + Math.random() * 15) * 1000); }
    if (p && p.left <= 0 && p.left > -60000 && !wentLive && was) goLive();
  }
  // Go-live, on every receiver that was counting down: static, then the station announces itself.
  function goLive() {
    wentLive = true; window.NJ_PRE = null;
    try { document.dispatchEvent(new CustomEvent('nj:golive')); } catch (e) { /* fine */ }
    if (on && ctx) crackle(5);
    try { document.dispatchEvent(new CustomEvent('nj:static')); } catch (e) { /* fine */ }
    if (window.NJ_TERM) window.NJ_TERM.out('~ the carrier is back. NIGHTJAR is on air.', 'big');
    if (window.NJ_INTERRUPT) setTimeout(function () { window.NJ_INTERRUPT.show('NIGHTJAR IS ON AIR. ALL RECEIVERS, TUNE TO 6.977.', 'THE CARRIER IS BACK', 'live'); }, 1800);
  }
  /* ---------- the station's recorded voice (public/voice, built by tools/make-voice.py) ----------
     Recorded clips play through Web Audio, so they sound wherever the chimes do; the browser's speech engine is the fallback. */
  // Two sets: 'core' (digits, station lines, call signs) once sound is on; 'countdown' during pre-launch.
  var VOICE = {}, voiceIndex = null, voiceLoading = {};
  function loadVoice(set) {
    set = set || 'countdown';
    if (voiceLoading[set] || !ctx) return voiceLoading[set];
    if (!voiceIndex) voiceIndex = fetch('/voice/index.json').then(function (r) { return r.json(); }).then(function (j) { return Array.isArray(j) ? { countdown: j, core: [] } : j; });
    voiceLoading[set] = voiceIndex.then(function (idx) {
      return Promise.all((idx[set] || []).map(function (k) {
        if (VOICE[k]) return null;
        return fetch('/voice/' + k + '.mp3').then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
          return new Promise(function (res) { ctx.decodeAudioData(ab, function (b) { VOICE[k] = b; res(); }, function () { res(); }); });
        }).catch(function () { /* that clip falls back to speech */ });
      }));
    }).catch(function () { voiceLoading[set] = null; voiceIndex = null; });
    return voiceLoading[set];
  }
  // Play a clip and resolve when it ends; with no clip, speak the fallback text instead.
  function clip(key, fallback) {
    if (F.voice === false) return speak(fallback, false);
    if (on && ctx && VOICE[key]) {
      var src = ctx.createBufferSource(), g = ctx.createGain(), d = VOICE[key].duration;
      src.buffer = VOICE[key]; g.gain.value = 0.95; src.connect(g); g.connect(master); src.start(ctx.currentTime + 0.02);
      return new Promise(function (ok) { var done = false, fin = function () { if (!done) { done = true; ok(); } }; src.onended = fin; setTimeout(fin, d * 1000 + 400); });
    }
    if (on) loadVoice(/^(d|air|p|plain)-/.test(key) ? 'core' : 'countdown');
    return speak(fallback, true);
  }
  function sayCount(n) { // a single number in the final count (not word(): that is tonight's code word): the clip, else a quick spoken word
    if (!on || F.voice === false) return;
    if (ctx && VOICE['n-' + n]) { clip('n-' + n, n); return; }
    if (window.speechSynthesis) { var u = new SpeechSynthesisUtterance(n); var v = voice(); if (v) u.voice = v; u.rate = 1; u.pitch = 0.5; var ss = window.speechSynthesis; if (ss.speaking || ss.pending) ss.cancel(); ss.speak(u); }
  }

  /* ---------- countdown broadcasts: at each mark before go-live, every open receiver hears the station count down ---------- */
  // [minutes before go-live, spoken, also show it full screen]
  var MARKS = [[2160, 'thirty six hours'], [1800, 'thirty hours'], [1440, 'twenty four hours', 1], [1080, 'eighteen hours'], [720, 'twelve hours', 1], [540, 'nine hours'], [360, 'six hours', 1],
    [180, 'three hours'], [120, 'two hours'], [60, 'one hour', 1], [30, 'thirty minutes'], [15, 'fifteen minutes'], [10, 'ten minutes', 1], [5, 'five minutes', 1], [4, 'four minutes'], [3, 'three minutes'], [2, 'two minutes'], [1, 'one minute', 1], [0.5, 'thirty seconds']];
  var prevLeft = null, finalDone = false, COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  async function countdownCast(words, big) {
    var term = window.NJ_TERM, text = 'the carrier returns in ' + words + '.';
    if (term) term.out('~ NIGHTJAR, countdown: ' + text + (big ? ' all receivers, stand by.' : ''), big ? 'big' : 'amb');
    try { document.dispatchEvent(new CustomEvent('nj:static')); } catch (e) { /* fine */ }
    // The big marks go full screen, and the full-screen card reads itself aloud, so the station only rings the chimes first.
    var key = words.replace(/ /g, '-');
    var show = function () { if (big && window.NJ_INTERRUPT) window.NJ_INTERRUPT.show('THE CARRIER RETURNS IN ' + words.toUpperCase() + '. ALL RECEIVERS, STAND BY.', 'COUNTDOWN', 'big-' + key); };
    if (!on || !ctx) { show(); return; }
    reading = true; emit(true, 1, 'countdown');
    try {
      crackle(3); var end = chimes(); await wait(Math.max(0, (end - ctx.currentTime) * 1000) + 300);
      if (!big) await clip('cd-' + key, 'nightjar. ' + text);
    } finally { emit(false, null); reading = false; }
    show();
  }
  // The last ten seconds: a tick and a spoken number each second, then go-live.
  async function finalCount(left) {
    finalDone = true;
    var term = window.NJ_TERM, line = term ? term.out('~ NIGHTJAR, countdown: ', 'big') : null, head = line ? line.textContent : '';
    reading = true; emit(true, 1, 'countdown');
    try {
      for (var n = Math.min(10, Math.ceil(left / 1000)); n >= 1; n--) {
        var t0 = Date.now();
        if (line) line.textContent = head + n + '…';
        if (on && ctx) { bell(n <= 3 ? 880 : 660, 0, 0.2, 0.25); sayCount(COUNT[n]); }
        await wait(preDeadline ? Math.max(0, preDeadline - (n - 1) * 1000 - Date.now()) : Math.max(0, 1000 - (Date.now() - t0)));
      }
      // zero, right on time, and straight into go-live
      if (line) line.textContent = head + '0';
      if (on && ctx) { bell(1320, 0, 0.24, 0.6); sayCount('zero'); }
    } finally { emit(false, null); reading = false; }
    if (!wentLive) { PRE = null; preDeadline = 0; goLive(); }
  }
  function tickCountdown() {
    if (!preDeadline || wentLive) { prevLeft = null; return; }
    var left = preDeadline - Date.now();
    if (prevLeft != null) {
      MARKS.forEach(function (m) { var at = m[0] * 60000; if (prevLeft > at && left <= at && left > at - 120000) whenQuiet(function () { countdownCast(m[1], !!m[2]); }, 0); });
      if (!finalDone && left <= 10500 && left > 1000) finalCount(left);
    }
    prevLeft = left;
  }
  setInterval(function () {
    tickCountdown();
    if (preDeadline && !wentLive && Date.now() >= preDeadline) { PRE = null; preDeadline = 0; goLive(); }
  }, 1000);

  async function airOnce() {
    var term = window.NJ_TERM, kind = pickA(['tape', 'tape', 'tape', 'numbers', 'numbers', 'morse', 'morse', 'voice', 'phonetic', 'static']);
    if (kind === 'morse') { await morse(pickA(AIR_MORSE), { background: true }); return; }
    if (kind === 'tape') { await tape(null, { background: true, long: Math.random() < 0.2 }); return; }
    reading = true; emit(true, -1);
    try {
      if (kind === 'numbers') {
        var g = []; for (var i = 0; i < 3; i++) g.push(p5(Math.floor(Math.random() * 100000)));
        var line = term ? term.out('~ between broadcasts, on 6.977: ', 'amb') : null, shown = '~ between broadcasts, on 6.977: ';
        if (on && ctx) { bell(SCALE[9], 0, 0.1, 1.2); bell(SCALE[8], ctx.currentTime + 0.3, 0.1, 1.2); bell(SCALE[7], ctx.currentTime + 0.6, 0.1, 1.4); await wait(1400); }
        for (var j = 0; j < g.length; j++) {
          for (var k = 0; k < 5; k++) { emit(true, +g[j][k]); shown += g[j][k]; if (line) line.textContent = shown; if (on) await say(+g[j][k]); else await wait(300); emit(true, -1); }
          shown += ' '; await wait(on ? 500 : 250);
        }
      } else if (kind === 'voice') {
        var l = pickA(AIR_LINES);
        if (term) term.out('~ a voice on 6.977: "' + l + '"', 'amb');
        if (on && ctx) { bell(SCALE[5], 0, 0.1, 1.4); await wait(700); }
        emit(true, 1); await clip('air-' + AIR_LINES.indexOf(l), l); emit(true, -1);
      } else if (kind === 'phonetic') {
        var call = pickA(AIR_CALLS), words = call.split('').map(function (c) { return PHONETIC[c]; });
        if (term) term.out('~ a call sign on 6.977: ' + words.join(' ').toUpperCase(), 'amb');
        for (var w = 0; w < words.length; w++) { emit(true, 1); await clip('p-' + words[w].toLowerCase(), words[w]); emit(true, -1); await wait(250); }
      } else {
        if (term) term.out('~ the carrier drifted to 6.976 and back. static for a moment.', 'amb');
        if (on && ctx) crackle(4);
        try { document.dispatchEvent(new CustomEvent('nj:static')); } catch (e) { /* fine */ }
        await wait(1500);
      }
    } finally { emit(false, null); reading = false; }
  }
  function airSchedule() {
    clearTimeout(airTimer);
    if (!AIR.on || F.background === false) return;
    var mins = AIR.every * (0.6 + Math.random() * 0.8);
    airTimer = setTimeout(function () {
      if (AIR.on && airIdle()) airOnce().then(airSchedule, airSchedule);
      else { airTimer = setTimeout(airSchedule, 20000); }
    }, mins * 60000);
  }
  function airFromData(d) {
    if (!d || !d.airplay) return;
    var next = { on: !!d.airplay.on && !(d.features && d.features.background === false), every: d.airplay.every || 5 };
    if (next.on === AIR.on && next.every === AIR.every) return;
    var wasOff = !AIR.on; AIR = next;
    // Just switched on: the first one comes soon, so it is clear it worked.
    if (AIR.on && wasOff) { clearTimeout(airTimer); airTimer = setTimeout(function () { if (airIdle()) airOnce().then(airSchedule, airSchedule); else airSchedule(); }, 8000 + Math.random() * 12000); }
    else airSchedule();
  }
  window.addEventListener('load', function () { if (window.MF_LIVE) window.MF_LIVE.on(airFromData); });

  // A creator's signal relayed to the founder: keyed quietly in Morse, if nothing else is on air.
  document.addEventListener('nj:relay', function (e) { var r = e.detail || {}; if (!on || !ctx || reading || F.morse === false || !r.text) return; morse(r.text, { background: true, local: true }); });
  // Two towers trading a call: a faint chirp, only with sound on and nothing else on air.
  document.addEventListener('nj:chatter', function (e) { if (!on || !ctx || reading) return; var st = e.detail && e.detail.step; tone(35, 0.025, st ? 1500 : 1900); setTimeout(function () { if (on && !reading) tone(35, 0.02, st ? 1300 : 2100); }, 70); });
  window.NJ_RADIO = {
    background: function () { return AIR; }, airOnce: function () { return airOnce(); },
    enable: enable, disable: disable, toggle: toggle, on: function () { return on; },
    broadcast: broadcast, groups: groups, word: word, morse: morse, busy: function () { return reading; },
    alarm: alarm, speak: speak, hush: hush, release: function (restore) { if (restore) { on = false; fade(0, 0.8); setBtn(); } },
    tape: function (n) { return tape(n); }, tapes: tapeIndex, clip: clip, loadVoice: loadVoice, voiceReady: function () { return Object.keys(VOICE).length; },
    stream: function () { if (!ctx || !master) return null; if (!this._dest) { this._dest = ctx.createMediaStreamDestination(); master.connect(this._dest); } return this._dest.stream; },
    wave: function () { if (!analyser || !on) return null; analyser.getByteTimeDomainData(waveBuf); return waveBuf; }
  };
})();
