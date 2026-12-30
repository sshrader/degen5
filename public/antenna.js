// One coin's antenna page: its mast, its numbers, what it relays, and, for its creator, signals to the tower.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var root = $('ant'), KEY = root.getAttribute('data-key'), A = null, token = null, coolUntil = 0;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(n) { return n == null ? '–' : Math.round(n).toLocaleString('en-US'); }
  function sol(v) { return v == null ? '–' : (v >= 100 ? fmt(v) : (+v).toFixed(v >= 10 ? 1 : 2)) + ' SOL'; }
  function usd(v) { return v == null ? '' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v); }
  function ago(t) { var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.round(s) + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; }

  function links(a) {
    if (a.cluster !== 'mainnet') return [['Solana Explorer (devnet)', 'https://explorer.solana.com/address/' + a.mint + '?cluster=devnet']];
    var l = [];
    if (a.venue === 'pump' || !a.venue) l.push(['Trade on pump.fun', 'https://pump.fun/coin/' + a.mint]);
    l.push(['GMGN', 'https://gmgn.ai/sol/token/' + a.mint]);
    return l;
  }
  function draw() {
    var a = A, sym = a.symbol ? '$' + a.symbol : '(no ticker)';
    root.classList.toggle('founder', a.founder);
    $('aid').textContent = a.founder ? 'THE FOUNDER' : 'ANTENNA';
    $('asym').textContent = sym;
    $('aname').textContent = a.name || '';
    $('afreq').textContent = a.founder ? '6.977 MHz' : a.freq.toFixed(3) + ' MHz';
    if (a.img) { $('aimg').src = a.img; $('aimg').alt = (a.name || sym) + ' coin image'; $('aimg').hidden = false; }
    $('araised').textContent = a.at ? (a.founder ? 'Founder since ' : 'Raised ') + new Date(a.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    var st = $('astats'); st.textContent = '';
    [['holders', fmt(a.holders)], a.founder && a.array ? ['array gain', '+' + (+a.array.gainDb).toFixed(1) + ' dB'] : null, ['market cap', a.mcapSol == null ? '–' : sol(a.mcapSol) + (a.mcapUsd ? '  ' + usd(a.mcapUsd) : '')],
      a.founder ? ['array', a.array ? a.array.count + (a.array.count === 1 ? ' antenna' : ' antennas') : '–'] : ['curve', a.complete ? 'graduated' : a.progress == null ? '–' : (+a.progress).toFixed(0) + '%'],
      a.founder ? null : ['boost', a.gain == null ? '+1.0' : '+' + (+a.gain).toFixed(1)]].filter(Boolean).forEach(function (p) { var d = el('div', 'antstat'); d.appendChild(el('dt', null, p[0])); d.appendChild(el('dd', null, p[1])); st.appendChild(d); });
    $('aca').hidden = false; $('amint').textContent = a.mint;
    var b = $('abtns'); b.textContent = '';
    links(a).forEach(function (l, i) { var x = el('a', i ? 'ghost' : '', l[0]); x.href = l[1]; x.target = '_blank'; x.rel = 'noopener'; b.appendChild(x); });
    var share = el('a', 'ghost', 'Post on X'); share.href = 'https://x.com/intent/tweet?text=' + encodeURIComponent(a.founder ? 'The founder tower of the NIGHTJAR array: ' + sym + '\n' : sym + ' raised an antenna on the NIGHTJAR array.\n') + '&url=' + encodeURIComponent(location.origin + '/antenna/' + (a.founder ? 'founder' : a.slug || a.mint)); share.target = '_blank'; share.rel = 'noopener'; b.appendChild(share);
    var mk = el('a', 'ghost', 'Launch a coin, raise an antenna'); mk.href = '/launch'; b.appendChild(mk);
    $('astory').textContent = a.founder ? 'The founder is the station itself. Every coin launched on the pad after it raises an antenna that relays to this tower and boosts its signal.'
      : sym + ' raised an antenna on the NIGHTJAR array. Its trades flash this mast and relay to the founder' + (a.array && a.array.founder && a.array.founder.symbol ? ' ($' + a.array.founder.symbol + ')' : '') + ' on 6.977 MHz, and it adds to the array\u2019s gain.';
    document.title = a.founder ? 'The NIGHTJAR founder ' + sym : sym + ' on the NIGHTJAR array';
    // what this antenna has relayed: trades and its creator's signals, newest first
    var log = $('alog'); log.textContent = '';
    var items = (a.relays || []).map(function (r) { return { at: r.at, sig: r.text }; }).concat((a.trades || []).map(function (t) { return { at: t.at, t: t }; }))
      .sort(function (x, y) { return (y.at || 0) - (x.at || 0); }).slice(0, 12);
    if (!items.length) log.appendChild(el('li', 'd', 'Nothing relayed yet. Trades on ' + sym + ' and signals from its creator show up here.'));
    items.forEach(function (it) {
      var li = el('li', it.sig ? 'sig' : it.t.side);
      li.appendChild(el('span', 'when', it.at ? ago(it.at) : ''));
      li.appendChild(el('span', null, it.sig ? 'signal: \u201C' + it.sig + '\u201D' : (it.t.side === 'sell' ? 'sell ' : 'buy ') + sol(it.t.sol)));
      log.appendChild(li);
    });
    // creator panel
    if (!a.signals) { $('creator').hidden = true; } else { $('creator').hidden = false; }
    if (a.cooldownMs) coolUntil = Math.max(coolUntil, Date.now() + a.cooldownMs);
  }
  function load() {
    return fetch('/api/antenna/' + encodeURIComponent(KEY)).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }).then(function (r) {
      if (!r.ok) { $('asym').textContent = 'No antenna here'; $('aid').textContent = ''; $('astory').textContent = r.j.error || 'This antenna isn\u2019t on the array.'; $('creator').hidden = true; return; }
      A = r.j; draw();
      if (!token) { try { token = sessionStorage.getItem('nj:sig:' + A.mint); } catch (e) { /* fine */ } if (token) creatorReady(); }
    }).catch(function () { /* try again on the next tick */ });
  }

  /* ---------- the creator: connect, prove it, send ---------- */
  function provider() { var p = (window.phantom && window.phantom.solana) || window.solana; return p && p.isPhantom ? p : (p || null); }
  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  function say(id, t, cls) { var e = $(id); e.textContent = t || ''; e.className = 'msg' + (cls ? ' ' + cls : ''); }
  function post(path, body) { return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); }); }
  function creatorReady() {
    $('crow').hidden = true; $('cform').hidden = false; $('chelp').hidden = false;
    $('cnote').textContent = 'Wallet checked: you launched ' + (A.symbol ? '$' + A.symbol : 'this coin') + '. Signals you send relay to the founder tower and show on every open receiver.';
  }
  $('cconnect').addEventListener('click', function () {
    var p = provider();
    if (!p) {
      say('cmsg', '');
      var x = el('a', null, 'Open this page in Phantom'); x.href = 'https://phantom.app/ul/browse/' + encodeURIComponent(location.href) + '?ref=' + encodeURIComponent(location.origin);
      $('cmsg').appendChild(document.createTextNode('No Solana wallet found in this browser. ')); $('cmsg').appendChild(x); return;
    }
    $('cconnect').disabled = true; say('cmsg', 'Connecting…');
    var wallet;
    p.connect().then(function (r) {
      wallet = (r && r.publicKey ? r.publicKey : p.publicKey).toString();
      return post('/api/antenna/' + A.mint + '/nonce', {});
    }).then(function (n) {
      if (!n.ok) throw new Error(n.j.error || 'Could not start sign-in.');
      say('cmsg', 'Sign the message in your wallet. It sends no transaction and costs nothing.');
      return p.signMessage(new TextEncoder().encode(n.j.message), 'utf8').then(function (s) { return post('/api/antenna/' + A.mint + '/verify', { wallet: wallet, nonce: n.j.nonce, signature: b64(s.signature || s) }); });
    }).then(function (v) {
      $('cconnect').disabled = false;
      if (!v.ok) { say('cmsg', v.j.error || 'That didn\u2019t check out.', 'err'); return; }
      token = v.j.token; try { sessionStorage.setItem('nj:sig:' + A.mint, token); } catch (e) { /* fine */ }
      say('cmsg', ''); creatorReady(); $('ctext').focus();
    }).catch(function (e) { $('cconnect').disabled = false; say('cmsg', e && e.message && !/reject/i.test(e.message) ? e.message : 'Cancelled.', 'err'); });
  });
  $('ctext').addEventListener('input', function () { var v = $('ctext').value.toUpperCase().replace(/[^A-Z0-9 .,?!'\-/]/g, ''); if (v !== $('ctext').value) $('ctext').value = v; });
  $('cform').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('ctext').value.trim(); if (!text) return;
    if (Date.now() < coolUntil) { say('csent', 'The tower is still relaying your last signal. Try again in ' + Math.ceil((coolUntil - Date.now()) / 1000) + ' seconds.', 'err'); return; }
    $('csend').disabled = true;
    post('/api/antenna/' + A.mint + '/signal', { token: token, text: text }).then(function (r) {
      $('csend').disabled = false;
      if (r.status === 401) { token = null; try { sessionStorage.removeItem('nj:sig:' + A.mint); } catch (e2) { /* fine */ } $('cform').hidden = true; $('crow').hidden = false; say('cmsg', r.j.error, 'err'); return; }
      if (r.j.cooldownMs) coolUntil = Date.now() + r.j.cooldownMs;
      if (!r.ok) { say('csent', r.j.error || 'Not sent.', 'err'); return; }
      $('ctext').value = ''; say('csent', 'Sent. Every open receiver hears it from ' + (A.symbol ? '$' + A.symbol : 'your antenna') + ' now.', 'ok');
      load();
    });
  });

  load(); setInterval(function () { if (!document.hidden) load(); }, 15000);
})();
