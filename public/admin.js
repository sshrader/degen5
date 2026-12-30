// /admin: launch a coin from your own wallet (Raydium LaunchLab or pump.fun), list and remove coins, claim fees.
// The launch itself is built, checked, dry run and sent by /launch.js (window.MatrixLaunch); this page drives it.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  // The same launcher runs on /admin and, for visitors, on /launch (body data-mode="public": no admin token, its own API).
  var PUB = document.body.getAttribute('data-mode') === 'public', API = PUB ? '/api/launch' : '/api/admin';
  function on(id, ev, fn) { var e = $(id); if (e) e.addEventListener(ev, fn); }
  var token = '', st = null, pubkey = null, running = false, logo = null, venue = 'launchlab';
  var NOCODE = 'The launch code is missing. The server needs npm run build.';
  var NAMES = { launchlab: 'Raydium LaunchLab', pump: 'pump.fun' };
  function short(a) { return a ? a.slice(0, 4) + '…' + a.slice(-4) : ''; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function say(id, t, cls) { var m = $(id); m.textContent = t || ''; m.className = 'msg' + (cls ? ' ' + cls : ''); }
  function phantom() { var p = window.phantom && window.phantom.solana; return p && p.isPhantom ? p : window.solana && window.solana.isPhantom ? window.solana : null; }

  function post(path, body, session, wait) {
    var ac = new AbortController(), tm = setTimeout(function () { ac.abort(); }, wait || 60000);
    var h = { 'Content-Type': 'application/json' };
    if (!PUB) h['X-Admin-Token'] = token;
    if (session) h['X-Launch-Session'] = session;
    return fetch(path, { method: 'POST', signal: ac.signal, headers: h, body: JSON.stringify(body || {}) }).then(function (r) {
      clearTimeout(tm);
      return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, json: j }; });
    }, function () { clearTimeout(tm); return { ok: false, status: 0, json: { error: 'The server did not answer.' } }; });
  }
  // A step log: step('Label') returns done(state, detail, href).
  function stepper(box) {
    var list = [];
    function draw() {
      box.textContent = '';
      list.forEach(function (s) {
        var d = el('div', s.st === 'run' ? '' : s.st, s.t + (s.d ? ': ' + s.d : s.st === 'run' ? '…' : ''));
        if (s.href && /^https:\/\//.test(s.href)) { var a = el('a', null, 'view'); a.href = s.href; a.target = '_blank'; a.rel = 'noopener'; d.appendChild(a); }
        box.appendChild(d);
      });
    }
    return function (t) { var s = { t: t, d: '', st: 'run' }; list.push(s); draw(); return function (stt, d, href) { s.st = stt; s.d = d || ''; s.href = href || ''; draw(); }; };
  }
  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  function copy(b, t) { try { navigator.clipboard.writeText(t).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Select and copy'; }); } catch (e) { b.textContent = 'Select and copy'; } }

  /* ---------- sign in ---------- */
  function load() {
    return post(API + '/state').then(function (r) {
      if (r.status === 401) { say('msg', 'Wrong admin token.', 'err'); return false; }
      if (!r.ok) { say('msg', r.json.error || 'Failed (' + r.status + ').', 'err'); return false; }
      st = r.json; window.MATRIX_DEVNET_PROXY = !!st.devnetProxy; if (!PUB) window.MATRIX_ADMIN_TOKEN = token;
      draw(); return true;
    });
  }
  on('tokform', 'submit', function (e) {
    e.preventDefault();
    token = $('tok').value.trim();
    if (!token) { say('msg', 'Enter the admin token.', 'err'); return; }
    load().then(function (ok) { if (ok) { $('signin').hidden = true; $('tools').hidden = false; $('nm').focus(); } });
  });

  function draw() {
    var main = st.cluster === 'mainnet';
    $('net').textContent = main ? 'Solana mainnet' : 'Solana devnet'; $('net').className = main ? 'h' : '';
    $('air').hidden = main;
    $('buyhint').textContent = '0 to ' + st.maxBuy + ' SOL';
    if ($('afterhint')) $('afterhint').textContent = main ? 'Opens a new tab when the coin is live' : 'Mainnet only: GMGN and Padre do not list devnet coins';
    if (PUB) { drawVenue(); recent(); return; }
    mNow(st.morse);
    visitorsLoad();
    if ($('rlist')) relays();
    if ($('memolist')) memos();
    teaserNow(st.teaserStatus);
    preNow(st.prelaunch); if (st.prelaunch && $('pevery')) $('pevery').value = String(st.prelaunch.every);
    if (st.airplay) { airSet(!!st.airplay.on); if ($('airevery')) $('airevery').value = String(st.airplay.every || 5); airNow(st.airplay, st.features); }
    iNow(st.interrupt); if ($('iauto') && st.features) $('iauto').textContent = st.features.interrupts === false ? 'off (INTERRUPTS=off)' : st.features.autoInterrupts ? 'on' : 'off';
    $('platid').textContent = st.ownPlatform ? st.platformId : 'not set, using Raydium\'s platform';
    drawVenue();
    var launched = st.rows.filter(function (r) { return r.state === 'launched'; });
    $('showing').textContent = st.tokenCa ? st.tokenCa + ' (TOKEN_CA)' : launched.length ? '$' + launched[0].symbol + ' ' + launched[0].mint : 'nothing yet';
    var box = $('list'); box.textContent = '';
    if (!st.rows.length) box.appendChild(el('p', 'd', 'No coins launched yet.'));
    st.rows.forEach(function (b) {
      var row = el('div', 'item'), title = b.state === 'launched' ? '$' + b.symbol + '  ' + b.name + '  (' + NAMES[b.venue] + ')' : 'Open launch session, ' + Math.ceil(b.holdSeconds / 60) + ' min left';
      row.appendChild(el('span', b.state === 'launched' ? 'h' : 'd', title));
      var label = b.state === 'launched' ? 'Remove from list' : 'Clear session', btn = el('button', 'warn sm', label); btn.type = 'button';
      btn.addEventListener('click', function () {
        if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Press again to confirm'; setTimeout(function () { btn.dataset.sure = ''; btn.textContent = label; }, 4000); return; }
        btn.disabled = true;
        post('/api/admin/remove', { id: b.id }).then(function (r) { if (r.ok) load(); else { btn.disabled = false; btn.textContent = r.json.error || 'Failed'; } });
      });
      row.appendChild(btn);
      var meta = el('div', 'meta');
      if (b.mint) { var a = el('a', null, b.mint); a.href = main ? 'https://solscan.io/token/' + b.mint : 'https://explorer.solana.com/address/' + b.mint + '?cluster=devnet'; a.target = '_blank'; a.rel = 'noopener'; meta.appendChild(a); meta.appendChild(document.createTextNode('  ')); row.appendChild(openIn(b.mint, b.venue, false)); }
      meta.appendChild(document.createTextNode((b.dev ? 'wallet ' + short(b.dev) : '') + (b.at ? '  ' + new Date(b.at).toLocaleString() : '')));
      row.appendChild(meta); box.appendChild(row);
    });
  }

  /* ---------- Morse: a message keyed out through every open receiver ---------- */
  var MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
    0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
    '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.' };
  function mClean(v) { return String(v || '').toUpperCase().replace(/\s+/g, ' ').trim(); }
  function mCode(t) { return t.split('').map(function (ch) { return ch === ' ' ? '/' : MORSE[ch] || ''; }).join(' '); }
  function mDraw() {
    if (!$('mtext')) return;
    var t = mClean($('mtext').value), bad = t.split('').filter(function (ch) { return ch !== ' ' && !MORSE[ch]; });
    $('mcount').textContent = t.length + ' / 120';
    $('mbad').textContent = bad.length ? 'Not in Morse: ' + bad.filter(function (c, i, a) { return a.indexOf(c) === i; }).join(' ') : '';
    $('mprev').textContent = t ? mCode(t) : '';
    $('msend').disabled = !t || !!bad.length;
  }
  function mNow(m) { if ($('mnow')) $('mnow').textContent = m && m.text ? 'On air: ' + m.text + '  (sent ' + new Date(m.at).toLocaleString() + ')' : 'On air: nothing yet.'; }
  var mCtx = null, mPlaying = false;
  function mHear() {
    var t = mClean($('mtext').value); if (!t || mPlaying) return;
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    mCtx = mCtx || new AC(); if (mCtx.state === 'suspended') mCtx.resume();
    var DOT = 0.060, GAP = 1.1, at = mCtx.currentTime + 0.1;
    t.split('').forEach(function (ch) {
      if (ch === ' ') { at += DOT * 7 * GAP; return; }
      (MORSE[ch] || '').split('').forEach(function (s) {
        var len = s === '.' ? DOT : DOT * 3, o = mCtx.createOscillator(), g = mCtx.createGain();
        o.frequency.value = 700; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.2, at + 0.006); g.gain.setValueAtTime(0.2, at + len - 0.006); g.gain.linearRampToValueAtTime(0, at + len);
        o.connect(g); g.connect(mCtx.destination); o.start(at); o.stop(at + len + 0.02); at += len + DOT;
      });
      at += DOT * 3 * GAP - DOT;
    });
    mPlaying = true; $('mhear').textContent = 'Playing…';
    setTimeout(function () { mPlaying = false; $('mhear').textContent = 'Hear it first'; }, (at - mCtx.currentTime) * 1000);
  }
  on('mtext', 'input', mDraw);
  on('mhear', 'click', mHear);
  on('msend', 'click', function () {
    var t = mClean($('mtext').value); if (!t) return;
    $('msend').disabled = true; say('mmsg', 'Transmitting…');
    post('/api/admin/morse', { text: t }).then(function (r) {
      $('msend').disabled = false;
      if (r.ok) { say('mmsg', 'On air. Open receivers play it within a few seconds.', 'ok'); mNow(r.json); }
      else say('mmsg', r.json.error || 'Failed (' + r.status + ').', 'err');
    });
  });
  on('mclear', 'click', function () {
    post('/api/admin/morse', { text: '' }).then(function (r) { if (r.ok) { say('mmsg', 'Cleared. Nothing new will play.', 'ok'); mNow(null); } else say('mmsg', r.json.error || 'Failed.', 'err'); });
  });
  mDraw();

  /* ---------- creator signals ---------- */
  function relays(body) {
    return post('/api/admin/relays', body || {}).then(function (r) {
      var ul = $('rlist'); if (!ul) return; ul.textContent = '';
      if (!r.ok) { say('rlmsg', r.json.error || 'Failed.', 'err'); return; }
      say('rlmsg', r.json.on ? '' : 'Switched off in Railway (SIGNALS=off).');
      if (!r.json.list.length) ul.appendChild(el('li', 'd', 'No signals yet.'));
      r.json.list.forEach(function (x) {
        var li = el('li', 'sig'), muted = !!r.json.muted[x.mint];
        li.appendChild(el('span', 'when', new Date(x.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })));
        li.appendChild(el('span', null, (x.symbol ? '$' + x.symbol : x.antenna) + ': \u201C' + x.text + '\u201D'));
        var rm = el('button', 'ghost sm', 'Remove'); rm.type = 'button'; rm.onclick = function () { relays({ remove: x.id }); };
        var mu = el('button', 'ghost sm', muted ? 'Unmute antenna' : 'Mute antenna'); mu.type = 'button'; mu.onclick = function () { relays({ mute: x.mint, on: !muted }); };
        li.appendChild(rm); li.appendChild(mu); ul.appendChild(li);
      });
    });
  }
  on('rrefresh', 'click', function () { relays(); });

  /* ---------- story commitments ---------- */
  function memos(body) {
    return post('/api/admin/memo', body || {}).then(function (r) {
      var ul = $('memolist'); if (!ul) return; ul.textContent = '';
      if (!r.ok) { say('memomsg', r.json.error || 'Failed.', 'err'); return; }
      r.json.chapters.forEach(function (x) {
        var li = el('li', 'sig');
        li.appendChild(el('span', 'when', 'Chapter ' + x.n + (x.open ? ' (open)' : ' (sealed)')));
        li.appendChild(el('code', null, x.line));
        if (x.memo) {
          var a = el('a', null, 'posted'); a.href = 'https://explorer.solana.com/tx/' + x.memo + (r.json.cluster === 'mainnet' ? '' : '?cluster=devnet'); a.target = '_blank'; a.rel = 'noopener'; li.appendChild(a);
        } else {
          var b = el('button', 'ghost sm', 'Post on-chain'); b.type = 'button';
          b.onclick = function () {
            withWallet(async function (p, user, log) {
              var s = await window.MatrixLaunch.postMemo({ cluster: st.cluster, wallet: p, user: user, memo: x.line }, log);
              var rr; for (var i = 0; i < 6; i++) { rr = await post('/api/admin/memo', { id: x.id, sig: s }); if (rr.ok) break; await new Promise(function (ok) { setTimeout(ok, 3000); }); }
              say('memomsg', rr.ok ? 'Chapter ' + x.n + ' posted and checked.' : (rr.json.error || 'Posted, but the server could not check it yet. Refresh in a minute.'), rr.ok ? 'ok' : 'err');
              memos();
            });
          };
          li.appendChild(b);
        }
        ul.appendChild(li);
      });
    });
  }
  on('memoload', 'click', function () { memos(); });


  /* ---------- visitors ---------- */
  function visitorsLoad() {
    if (!$('vispanel')) return;
    post('/api/admin/visitors', {}).then(function (r) {
      if (!r.ok) return;
      var v = r.json, n = function (x) { return Number(x || 0).toLocaleString(); };
      $('v-now').textContent = n(v.now); $('v-today').textContent = n(v.today); $('v-yest').textContent = n(v.yesterday);
      $('v-7').textContent = n(v.last7); $('v-30').textContent = n(v.last30); $('v-all').textContent = n(v.all); $('v-views').textContent = n(v.viewsToday);
      var ch = $('v-chart'), max = Math.max(1, Math.max.apply(null, v.chart.map(function (c) { return c.unique; }))); ch.textContent = '';
      v.chart.forEach(function (c) {
        var col = el('div', 'vcol'); col.title = c.day + ': ' + c.unique + ' unique, ' + c.views + ' views';
        var bar = el('div', 'vbar'); bar.style.height = Math.max(2, Math.round(c.unique / max * 100)) + '%';
        col.appendChild(el('span', 'vnum', c.unique ? String(c.unique) : '')); col.appendChild(bar); col.appendChild(el('span', 'vday', c.day.slice(5)));
        ch.appendChild(col);
      });
    });
  }
  setInterval(function () { if (!document.hidden && token) visitorsLoad(); }, 30000);

  /* ---------- teaser ---------- */
  function teaserNow(ts) {
    if (!$('tnow')) return;
    ts = ts || { state: 'off' };
    var t = ts.admin, end = t && t.until ? ' until ' + new Date(t.until).toLocaleString() : t ? ' until you end it' : '';
    $('tnow').textContent = ts.state === 'on' ? 'Now: the teaser is running' + (t ? end : ' (PRELAUNCH=true in Railway)') + '. Start the countdown below when you are ready.'
      : ts.state === 'lifted' ? 'Now: off. A countdown went live at ' + new Date(ts.at).toLocaleString() + ' and lifted it. Start the teaser again to bring it back.'
      : 'Now: off.';
  }
  on('tstart', 'click', function () {
    $('tstart').disabled = true;
    post('/api/admin/teaser', { hours: $('tfor').value ? +$('tfor').value : null }).then(function (r) {
      $('tstart').disabled = false;
      say('tmsg', r.ok ? 'Teaser on. Open pages switch over within a few seconds.' : (r.json.error || 'Failed.'), r.ok ? 'ok' : 'err');
      if (r.ok) teaserNow(r.json.teaserStatus);
    });
  });
  on('tend', 'click', function () {
    post('/api/admin/teaser', { end: true }).then(function (r) {
      say('tmsg', r.ok ? (r.json.teaserStatus.state === 'on' ? 'Ended here, but PRELAUNCH=true in Railway keeps it on. Remove that variable too.' : 'Teaser ended. The site is open.') : (r.json.error || 'Failed.'), r.ok ? 'ok' : 'err');
      if (r.ok) teaserNow(r.json.teaserStatus);
    });
  });

  /* ---------- pre-launch ---------- */
  function preNow(p) {
    if (!$('pnow')) return;
    if (!p || p.left <= 0) { $('pnow').textContent = 'Now: off.'; return; }
    var m = Math.round(p.left / 60000), h = Math.floor(m / 60);
    $('pnow').textContent = (p.test ? 'Now: TEST countdown to ' : 'Now: counting down to ') + new Date(p.until).toLocaleString() + ' (in ' + (h ? h + 'h ' : '') + (m % 60) + 'm), recordings about every ' + p.every + (p.every === 1 ? ' minute.' : ' minutes.');
  }
  (function () { var d = new Date(Date.now() + 3 * 3600000); d.setMinutes(0, 0, 0); var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); if ($('pwhen')) $('pwhen').value = z.toISOString().slice(0, 16); })();
  on('pstart', 'click', function () {
    var v = $('pwhen').value; if (!v) { say('pmsg', 'Pick a go-live time.', 'err'); return; }
    $('pstart').disabled = true;
    post('/api/admin/prelaunch', { until: new Date(v).getTime(), every: +$('pevery').value }).then(function (r) {
      $('pstart').disabled = false;
      if (r.ok) { say('pmsg', 'Pre-launch on. Open receivers start counting down within a few seconds.', 'ok'); preNow(r.json.prelaunch); } else say('pmsg', r.json.error || 'Failed.', 'err');
    });
  });
  on('ptest', 'click', function () {
    $('ptest').disabled = true;
    post('/api/admin/prelaunch', { until: Date.now() + 10 * 60000 + 2000, every: 2, test: true }).then(function (r) {
      $('ptest').disabled = false;
      if (r.ok) { say('pmsg', 'Test countdown on: go-live in 10 minutes. Open the main page with sound on.', 'ok'); preNow(r.json.prelaunch); } else say('pmsg', r.json.error || 'Failed.', 'err');
    });
  });
  on('pclear', 'click', function () {
    post('/api/admin/prelaunch', { clear: true }).then(function (r) { say('pmsg', r.ok ? 'Pre-launch ended.' : (r.json.error || 'Failed.'), r.ok ? 'ok' : 'err'); if (r.ok) preNow(null); });
  });

  /* ---------- damaged recordings ---------- */
  on('rnow', 'click', function () {
    $('rnow').disabled = true;
    post('/api/admin/recording', { n: $('rtape').value ? +$('rtape').value : null }).then(function (r) {
      $('rnow').disabled = false;
      say('rmsg', r.ok ? 'Tape ' + String(r.json.n).padStart(2, '0') + ' on air. Open receivers play it within a few seconds.' : (r.json.error || 'Failed.'), r.ok ? 'ok' : 'err');
    });
  });

  /* ---------- background transmissions ---------- */
  var airOn = false;
  function airSet(onNow) { airOn = onNow; if ($('airon')) { $('airon').setAttribute('aria-pressed', onNow ? 'true' : 'false'); $('airoff').setAttribute('aria-pressed', onNow ? 'false' : 'true'); $('airon').classList.toggle('on', onNow); $('airoff').classList.toggle('on', !onNow); } }
  function airNow(a, feats) {
    if (!$('airnow')) return;
    if (feats && feats.background === false) { $('airnow').textContent = 'Now: off in Railway (BACKGROUND=off). Remove that variable to use this.'; return; }
    $('airnow').textContent = a && a.on ? 'Now: on, about every ' + a.every + ' minutes on each open receiver.' : 'Now: off.';
  }
  on('airon', 'click', function () { airSet(true); });
  on('airoff', 'click', function () { airSet(false); });
  on('airsave', 'click', function () {
    $('airsave').disabled = true;
    post('/api/admin/airplay', { on: airOn, every: +$('airevery').value }).then(function (r) {
      $('airsave').disabled = false;
      if (r.ok) { say('airmsg', r.json.on ? 'On. Open receivers start within about 20 seconds.' : 'Off.', 'ok'); airNow(r.json, st && st.features); }
      else say('airmsg', r.json.error || 'Failed.', 'err');
    });
  });

  /* ---------- interruptions ---------- */
  function iNow(m) { if ($('inow')) $('inow').textContent = m && m.text ? 'Last interruption: ' + m.text + '  (sent ' + new Date(m.at).toLocaleString() + ')' : 'Last interruption: none.'; }
  function iDraw() { if ($('itext')) { $('icount').textContent = $('itext').value.trim().length + ' / 200'; $('isend').disabled = !$('itext').value.trim(); } }
  on('itext', 'input', iDraw);
  if ($('ipresets')) $('ipresets').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && b.dataset.t) { $('itext').value = b.dataset.t; iDraw(); } });
  on('isend', 'click', function () {
    var t = $('itext').value.trim(); if (!t) return;
    $('isend').disabled = true; say('imsg', 'Interrupting…');
    post('/api/admin/interrupt', { text: t }).then(function (r) {
      $('isend').disabled = false;
      if (r.ok) { say('imsg', 'Sent. Open receivers cut in within a few seconds.', 'ok'); iNow(r.json); }
      else say('imsg', r.json.error || 'Failed (' + r.status + ').', 'err');
    });
  });
  on('iclear', 'click', function () { post('/api/admin/interrupt', { text: '' }).then(function (r) { if (r.ok) { say('imsg', 'Cleared.', 'ok'); iNow(null); } else say('imsg', r.json.error || 'Failed.', 'err'); }); });
  iDraw();
  on('bnow', 'click', function () {
    $('bnow').disabled = true;
    post('/api/admin/broadcast', {}).then(function (r) { $('bnow').disabled = false; say('bmsg', r.ok ? 'On air. Open receivers start within a few seconds.' : (r.json.error || 'Failed.'), r.ok ? 'ok' : 'err'); });
  });

  /* ---------- recent launches (public page) ---------- */
  function recent() {
    var box = $('recent'); if (!box) return;
    fetch('/api/launch/recent').then(function (r) { return r.json(); }).then(function (j) {
      box.textContent = '';
      if (!j.rows || !j.rows.length) { box.appendChild(el('p', 'd', 'No coins launched here yet. Yours could be first.')); return; }
      j.rows.forEach(function (b) {
        var row = el('div', 'item');
        if (b.img) { var t = el('span', 'thumb sm'); t.style.backgroundImage = 'url(' + b.img + ')'; row.appendChild(t); }
        row.appendChild(el('span', 'h', '$' + b.symbol + '  ' + b.name));
        row.appendChild(openIn(b.mint, b.venue, false));
        var meta = el('div', 'meta', b.mint + '  ' + new Date(b.at).toLocaleString()); row.appendChild(meta);
        box.appendChild(row);
      });
    }).catch(function () {});
  }

  /* ---------- wallet ---------- */
  function connect() {
    var p = phantom();
    if (!p) { say('msg', 'Phantom was not found in this browser.', 'err'); alert('Phantom was not found in this browser.'); return Promise.resolve(); }
    return p.connect().then(function (r) { pubkey = r.publicKey.toString(); $('wbtn').textContent = short(pubkey); }).catch(function () {});
  }
  $('wbtn').addEventListener('click', connect);

  /* ---------- the launch form ---------- */
  function feeText(v) {
    if (PUB) return v === 'pump' ? (st.pump ? 'This site gets ' + st.pump.bps / 100 + '% of your coin\'s creator fees, written into the launch. You keep the other ' + (100 - st.pump.bps / 100) + '%.' : '')
      : 'Trading fees follow ' + (st.ownPlatform ? 'this site\'s LaunchLab platform, which takes its platform fee. You earn the creator fee.' : 'Raydium\'s own platform. You earn the creator fee.');
    if (v === 'pump') return st.pump ? 'The platform wallet ' + short(st.pump.wallet) + ' gets ' + st.pump.bps / 100 + '% of this coin\'s creator fees, set inside the launch. Your own wallet\'s launches keep all of them if it is the platform wallet.' : '';
    return 'Trading fees follow ' + (st.ownPlatform ? 'your platform account.' : 'Raydium\'s own platform. Create your own under Fees to earn the platform fee.');
  }
  function drawVenue() {
    var off = !st.pump; if (off && venue === 'pump') venue = 'launchlab';
    [].forEach.call(document.querySelectorAll('.venue'), function (b) {
      var on = b.dataset.v === venue; b.className = 'venue' + (on ? ' on' : ''); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.disabled = running || (b.dataset.v === 'pump' && off);
    });
    $('pumpnote').textContent = off ? (PUB ? 'Not available here' : 'Set PLATFORM_WALLET to turn on') : 'Bonding curve on pump.fun';
    $('vfee').textContent = feeText(venue);
  }
  [].forEach.call(document.querySelectorAll('.venue'), function (b) { b.addEventListener('click', function () { if (running) return; venue = b.dataset.v; $('review').hidden = true; drawVenue(); }); });

  function squareTo(im, px) { var c = document.createElement('canvas'); c.width = c.height = px; var x = c.getContext('2d'), s = Math.min(im.width, im.height); x.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, px, px); return c.toDataURL('image/png'); }
  $('img').addEventListener('change', function () {
    var f = this.files && this.files[0]; logo = null; $('thumb').style.backgroundImage = '';
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { say('msg', 'That image is over 8 MB.', 'err'); this.value = ''; return; }
    var u = URL.createObjectURL(f), im = new Image();
    im.onload = function () {
      URL.revokeObjectURL(u);
      if (im.width < 64 || im.height < 64) { alert('That image is too small (64 px at least).'); return; }
      var d = null; [512, 384, 256].some(function (px) { d = squareTo(im, px); return d.length < 1.4 * 1024 * 1024; });
      logo = d; $('thumb').style.backgroundImage = 'url(' + d + ')';
    };
    im.onerror = function () { URL.revokeObjectURL(u); alert('That file could not be read as an image.'); };
    im.src = u;
  });
  ['nm', 'tk', 'buy', 'ds', 'tw', 'ws'].forEach(function (id) { $(id).addEventListener('input', function () { $('review').hidden = true; }); });
  function sym() { return $('tk').value.trim().toUpperCase().replace(/^\$/, ''); }
  function buy() { var v = $('buy').value.trim().replace(',', '.') || '0'; return /^\./.test(v) ? '0' + v : v; }
  function check() {
    if (!$('nm').value.trim()) return 'Add a coin name.';
    if (!/^[A-Za-z0-9._-]{1,10}$/.test(sym())) return 'The ticker needs 1 to 10 letters or digits.';
    if (!/^\d{1,2}(\.\d{1,3})?$/.test(buy()) || +buy() > st.maxBuy) return 'The first buy must be from 0 to ' + st.maxBuy + ' SOL.';
    if (!logo) return 'Choose an image.';
    return '';
  }
  var revMsg = el('p', 'msg'); $('rev').parentNode.after(revMsg);
  $('rev').addEventListener('click', function () {
    var e = check(); revMsg.textContent = e; revMsg.className = 'msg' + (e ? ' err' : '');
    if (e) return;
    $('rvtext').textContent = $('nm').value.trim() + ' ($' + sym() + ') on ' + NAMES[venue] + ', ' + (st.cluster === 'mainnet' ? 'Solana MAINNET with real SOL' : 'Solana devnet with test SOL') + '. First buy ' + buy() + ' SOL plus network fees and rent.';
    $('rvnote').textContent = venue === 'pump' ? 'The first pump.fun launch from a wallet asks you to approve a one-time lookup table. Then you approve the launch. Nothing is sent before you approve.' : 'Your wallet asks you to approve the launch. Nothing is sent before that.';
    $('review').hidden = false;
  });
  $('edit').addEventListener('click', function () { $('review').hidden = true; });

  on('air', 'click', async function () {
    if (!window.MatrixLaunch) { alert(NOCODE); return; }
    if (!pubkey) await connect(); if (!pubkey) return;
    var s = stepper($('log'))('Faucet');
    try { await window.MatrixLaunch.airdrop(pubkey, 1); s('ok', '1 devnet SOL requested'); } catch (e) { s('err', 'The faucet did not answer. Try https://faucet.solana.com'); }
  });

  // "Open in" menu for a launched coin: the launchpad, GMGN, DexScreener and Solscan. Devnet coins only exist on Explorer.
  function openIn(mint, where, open) {
    var main = st.cluster === 'mainnet', d = el('details', 'openin'), list = el('div', 'openlist');
    if (open) d.open = true;
    d.appendChild(el('summary', null, 'Open in…'));
    var links = main ? [
      [where === 'pump' ? 'pump.fun' : 'Raydium', (where === 'pump' ? 'https://pump.fun/coin/' : 'https://raydium.io/launchpad/token/?mint=') + mint],
      ['GMGN', 'https://gmgn.ai/sol/token/' + mint],
      ['Padre', 'https://trade.padre.gg/trade/solana/' + mint],
      ['DexScreener', 'https://dexscreener.com/solana/' + mint],
      ['Solscan', 'https://solscan.io/token/' + mint]
    ] : [['Explorer (devnet)', 'https://explorer.solana.com/address/' + mint + '?cluster=devnet']];
    links.forEach(function (l) { var a = el('a', null, l[0]); a.href = l[1]; a.target = '_blank'; a.rel = 'noopener'; list.appendChild(a); });
    if (!main) list.appendChild(el('span', 'd', 'GMGN and DexScreener only list mainnet coins.'));
    d.appendChild(list);
    return d;
  }

  // "After launch": a trading site to open the new coin on. The tab opens on the Launch click (browsers allow that), and is
  // pointed at the coin once it exists.
  var SITES = { gmgn: { name: 'GMGN', url: 'https://gmgn.ai/sol/token/' }, padre: { name: 'Padre', url: 'https://trade.padre.gg/trade/solana/' } };
  function waitingTab(symbol, site) {
    var w = null; try { w = window.open('about:blank', '_blank'); } catch (e) { /* blocked */ }
    if (w) { try { w.document.title = 'Waiting for $' + symbol; w.document.body.style.cssText = 'font:16px monospace;padding:24px;background:#05060c;color:#ffb547'; w.document.body.textContent = 'Waiting for $' + symbol + ' to launch. Approve it in your wallet; this tab then opens ' + SITES[site].name + '.'; } catch (e2) { /* cross-origin */ } }
    return w;
  }

  function resultBox(r, session, step, where, tab, site) {
    var box = el('div', 'result');
    if (!r.ok && !r.unknown) { box.classList.add('bad'); box.textContent = '$' + r.symbol + ' did not launch: ' + r.error; if (tab) { try { tab.close(); } catch (e) { /* gone */ } } return box; }
    var M = r.mint, main = st.cluster === 'mainnet';
    box.appendChild(el('p', 'h', r.ok ? '$' + r.symbol + ' is live.' : '$' + r.symbol + ' is not confirmed yet. Check Explorer before launching it again.'));
    box.appendChild(el('code', null, M));
    var acts = el('div', 'row'); box.appendChild(acts);
    var cp = el('button', 'ghost sm', 'Copy mint'); cp.type = 'button'; cp.onclick = function () { copy(cp, M); }; acts.appendChild(cp);
    acts.appendChild(openIn(M, where, true));
    var note = !r.ok ? r.error : r.splitError ? 'The coin was created, but its fee split did not go through: ' + r.splitError + ' Press Add fee split, then it is listed.' : r.buyError ? 'The coin was created but the first buy did not go through: ' + r.buyError : !r.atomic ? 'The launch and first buy were separate transactions, so someone could have bought in between.' : '';
    if (note) box.appendChild(el('p', 'd', note));
    var status = el('p', 'd', 'Listing it…'); box.appendChild(status);
    var retry = el('button', 'sm', 'Try listing again'); retry.type = 'button'; retry.hidden = true; acts.appendChild(retry);
    async function list() {
      retry.disabled = true;
      var s = step('List $' + r.symbol), res = await post(API + '/launched', { id: r.id, mint: M, signature: r.signature, splitSignature: r.splitSignature || '' }, session);
      if (res.ok) {
        s('ok', PUB ? 'confirmed on chain' : 'listed. The terminal now shows this coin');
        status.textContent = PUB ? 'Confirmed. Your coin has its own antenna page: open it, connect this wallet, and you can send signals from it to the NIGHTJAR tower.' : 'Listed. If it is the founder, the station now shows this coin; otherwise it raised an antenna.';
        var pg = el('a', 'btnlink', 'Open its antenna page'); pg.href = '/antenna/' + M; pg.target = '_blank'; pg.rel = 'noopener'; acts.appendChild(pg);
        retry.hidden = true; load();
      }
      else { s('warn', res.json.error || 'could not confirm'); status.textContent = res.json.error || 'Could not list it yet.'; retry.hidden = false; retry.disabled = false; }
    }
    retry.onclick = list;
    if (r.ok && r.splitError) {
      status.textContent = 'Not listed until the fee split is added.';
      var fix = el('button', 'sm', 'Add fee split'); fix.type = 'button'; acts.appendChild(fix);
      fix.onclick = async function () {
        fix.disabled = true;
        try { r.splitSignature = await window.MatrixLaunch.addPumpSplit({ cluster: st.cluster, wallet: phantom(), user: pubkey, platform: st.pump, mint: M }, step); fix.remove(); list(); } catch (e) { console.error(e); fix.disabled = false; }
      };
    } else if (r.signature) list();
    if (site && SITES[site]) {
      var to = SITES[site], gu = to.url + M, opened = false;
      try { if (tab && !tab.closed) { try { tab.opener = null; } catch (e7) { /* fine */ } tab.location.href = gu; opened = true; } } catch (e5) { /* blocked */ }
      var ga = el('a', 'sm golink', opened ? to.name + ' opened in a new tab. Open it again' : 'Open on ' + to.name); ga.href = gu; ga.target = '_blank'; ga.rel = 'noopener'; acts.appendChild(ga);
      if (!opened) box.appendChild(el('p', 'd', 'Your browser did not open ' + to.name + ' by itself (pop-ups are often blocked). Press the button, and allow pop-ups for this site.'));
    }
    return box;
  }

  $('go').addEventListener('click', async function () {
    if (running) return;
    var bad = check(); if (bad) { revMsg.textContent = bad; revMsg.className = 'msg err'; $('review').hidden = true; return; }
    if (!window.MatrixLaunch) { alert(NOCODE); return; }
    $('results').textContent = '';
    var step = stepper($('log')), session = null, sent = false, where = venue;
    var site = $('after') && st.cluster === 'mainnet' && SITES[$('after').value] ? $('after').value : '';
    var tab = site ? waitingTab(sym(), site) : null;
    running = true; $('go').disabled = $('rev').disabled = true; drawVenue();
    try {
      if (!pubkey) { await connect(); if (!pubkey) return; }
      var p = phantom(), s1 = step('Sign in with wallet');
      var ch = await post(API + '/challenge', { wallet: pubkey });
      if (!ch.ok) { s1('err', ch.json.error || 'server replied ' + ch.status); return; }
      var signed;
      try { signed = await p.signMessage(new TextEncoder().encode(ch.json.message), 'utf8'); } catch (e) { s1('err', 'The signature request was declined.'); return; }
      var rs = await post(API + '/reserve', { wallet: pubkey, nonce: ch.json.nonce, signature: b64(signed.signature || signed) });
      if (!rs.ok) { s1('err', rs.json.error || 'server replied ' + rs.status); return; }
      session = rs.json.token; s1('ok', short(pubkey));
      var s2 = step('Details for $' + sym());
      var md = await post(API + '/metadata', { logo: logo, name: $('nm').value.trim(), symbol: sym(), description: $('ds').value.trim(), twitter: $('tw').value.trim(), website: $('ws').value.trim() }, session);
      if (!md.ok) { s2('err', md.json.error || 'server replied ' + md.status); return; }
      s2('ok', md.json.ipfs ? 'image and metadata pinned to IPFS' : 'image and metadata saved on this server');
      var coins = [{ id: md.json.id, name: $('nm').value.trim(), symbol: sym(), uri: md.json.uri, buySol: +buy() }];
      var results = await window.MatrixLaunch.launchBatch({ venue: where, platform: st.pump, cluster: st.cluster, wallet: p, user: pubkey, programId: st.program, platformId: st.platformId, coins: coins }, step);
      sent = results.some(function (r) { return r.ok || r.unknown; });
      results.forEach(function (r) { $('results').appendChild(resultBox(r, session, step, where, tab, site)); tab = null; });
      $('review').hidden = true;
    } catch (e) { console.error(e); step('Stopped')('err', (e && e.message) || 'The launch stopped.'); }
    finally {
      if (session && !sent) post(API + '/release', {}, session);
      if (tab) { try { tab.close(); } catch (e) { /* gone */ } }
      running = false; $('go').disabled = $('rev').disabled = false; drawVenue();
    }
  });

  /* ---------- list an existing coin ---------- */
  on('attach', 'click', function () {
    var b = this; say('amsg', '');
    b.disabled = true;
    post('/api/admin/attach', { name: $('aname').value.trim(), symbol: $('asym').value.trim().toUpperCase().replace(/^\$/, ''), mint: $('amint').value.trim(), signature: $('asig').value.trim() }).then(function (r) {
      b.disabled = false;
      if (r.ok) { say('amsg', 'Listed.', 'ok'); load(); } else say('amsg', r.json.error || 'Failed (' + r.status + ').', 'err');
    });
  });

  /* ---------- fees ---------- */
  var feeBusy = false;
  function feeRow(text, label, on, run) {
    var row = el('div', 'item'); row.appendChild(el('span', null, text));
    var b = el('button', 'sm', label); b.type = 'button'; b.disabled = !on; row.appendChild(b); $('feelist').appendChild(row);
    b.addEventListener('click', async function () {
      if (feeBusy) return; b.disabled = true;
      try { await run(stepper($('feelog'))); } catch (e) { console.error(e); }
      checkFees();
    });
  }
  async function checkFees() {
    if (feeBusy) return;
    if (!window.MatrixLaunch) { $('feelog').textContent = NOCODE; return; }
    if (!pubkey) await connect(); if (!pubkey) return;
    feeBusy = true; $('feechk').disabled = true; $('feelist').textContent = '';
    var L = window.MatrixLaunch, d = stepper($('feelog'))('Reading fees for ' + short(pubkey)), failed = 0;
    var wallet = function () { return { cluster: st.cluster, programId: st.program, wallet: phantom(), user: pubkey }; };
    try { var n = await L.creatorFees(st.cluster, st.program, pubkey); feeRow('LaunchLab creator vault: ' + n.toFixed(6) + ' SOL', 'Claim', n > 0, function (s) { return L.claimCreatorFees(wallet(), s); }); } catch (e) { console.error(e); failed++; }
    try { var p = await L.pumpCreatorFees(st.cluster, pubkey); feeRow('pump.fun creator vault: ' + p.toFixed(6) + ' SOL', 'Claim', p > 0, function (s) { return L.claimPumpCreatorFees(wallet(), s); }); } catch (e) { console.error(e); failed++; }
    var split = st.rows.filter(function (r) { return r.venue === 'pump' && r.shareBps > 0; });
    for (var i = 0; i < split.length; i++) {
      await (async function (r) {
        try {
          var w = await L.pumpCoinFees(st.cluster, r.mint);
          feeRow('$' + r.symbol + ' split vault: ' + w.toFixed(6) + ' SOL (' + (10000 - r.shareBps) / 100 + '% to the dev)', 'Pay out', w > 0, function (s) { return L.payOutPumpFees(Object.assign(wallet(), { mint: r.mint }), s); });
        } catch (e) { console.error(e); failed++; }
      })(split[i]);
    }
    d(failed ? 'warn' : 'ok', failed ? 'some fees could not be read. Try again.' : 'done');
    feeBusy = false; $('feechk').disabled = false;
  }
  on('feechk', 'click', checkFees);

  async function withWallet(fn) {
    var log = stepper(($('plog').textContent = '', $('plog')));
    if (!window.MatrixLaunch) { log('Launch code')('err', 'missing. The server needs npm run build.'); return; }
    if (!pubkey) await connect(); if (!pubkey) return;
    $('mkplat').disabled = $('claimplat').disabled = true;
    try { await fn(phantom(), pubkey, log); } catch (e) { console.error(e); log('Stopped')('err', (e && e.message) || String(e)); }
    $('mkplat').disabled = $('claimplat').disabled = false;
  }
  on('mkplat', 'click', function () {
    withWallet(async function (p, user, log) {
      var id = await window.MatrixLaunch.createPlatform({ cluster: st.cluster, programId: st.program, wallet: p, user: user, web: location.origin, img: location.origin + '/favicon.svg', feeBps: Math.round(parseFloat($('pfee').value) * 100), creatorFeeBps: Math.round(parseFloat($('cfee').value) * 100) }, log);
      log('Platform address')('ok', id + '  (set PLATFORM_ID to this)');
    });
  });
  on('claimplat', 'click', function () {
    withWallet(async function (p, user, log) {
      if (!st.ownPlatform) { log('Platform')('err', 'PLATFORM_ID is not set'); return; }
      var n = await window.MatrixLaunch.platformFees(st.cluster, st.program, st.platformId);
      if (!(n > 0)) { log('Platform fees')('ok', 'nothing to claim'); return; }
      log('Waiting')('ok', n.toFixed(6) + ' SOL');
      await window.MatrixLaunch.claimPlatformFees({ cluster: st.cluster, programId: st.program, platformId: st.platformId, wallet: p, user: user }, log);
    });
  });
  if (PUB) load().then(function (ok) { if (ok) { $('tools').hidden = false; } });
})();
