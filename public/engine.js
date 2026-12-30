/* The shared front end of the story engine. Each site (SUBSTRATE, DEADHAND, ...) draws its own scene in scene.js
   and uses this for the live data and the panels every site has: the trade feed, chapters (with a hash check you can
   run in the browser), fair events, and the holder console.
   Engine.start({ onData, onTrade, onEvent, onSignal, onLaunch }) begins polling /api/live. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var short = function (a) { return a ? a.slice(0, 4) + '\u2026' + a.slice(-4) : ''; };
  var ago = function (t) { var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.round(s) + 's' : s < 3600 ? Math.round(s / 60) + 'm' : Math.round(s / 3600) + 'h'; };
  var rid = (function () { try { var k = sessionStorage.getItem('eng-r'); if (!k) { k = Math.random().toString(16).slice(2, 14); sessionStorage.setItem('eng-r', k); } return k; } catch (e) { return Math.random().toString(16).slice(2, 14); } })();

  var E = { data: null, nodes: [], hooks: {}, seen: {}, seenEv: {}, seenSig: {}, seenNode: {}, first: true };

  // Every coin on the pad as one list: the founder first, then each coin launched after it.
  function nodesOf(d) {
    var out = [], a = d.array, w = d.world || {}, lt = w.lastTrade || {};
    if (a && a.founder) out.push({ n: 0, id: 'founder', founder: true, mint: a.founder.mint, symbol: a.founder.symbol || (d.coin && d.coin.symbol) || '', holders: a.founder.holders, progress: d.curve ? d.curve.progress : null, complete: d.curve ? d.curve.complete : null, trades: (d.trades || []).slice(0, 8), lastTrade: lt[a.founder.mint] || null });
    else if (d.coin && d.coin.mint) out.push({ n: 0, id: 'founder', founder: true, mint: d.coin.mint, symbol: d.coin.symbol || '', holders: d.holders ? d.holders.count : null, progress: d.curve ? d.curve.progress : null, complete: d.curve ? d.curve.complete : null, trades: (d.trades || []).slice(0, 8), lastTrade: lt[d.coin.mint] || null });
    ((a && a.antennas) || []).forEach(function (x) { out.push({ n: x.n, id: x.id, founder: false, mint: x.mint, symbol: x.symbol, holders: x.holders, progress: x.progress, complete: x.complete, trades: x.trades || [], lastTrade: lt[x.mint] || null, at: x.at }); });
    return out;
  }
  function fire(name, arg, arg2) { (E.hooks[name] || []).forEach(function (f) { try { f(arg, arg2); } catch (e) { console.error(e); } }); }

  function ingest(d) {
    E.data = d; E.nodes = nodesOf(d);
    E.nodes.forEach(function (n) {
      if (!E.seenNode[n.mint]) { E.seenNode[n.mint] = 1; if (!E.first) fire('onLaunch', n); }
      (n.trades || []).slice().reverse().forEach(function (t) {
        var k = n.mint + ':' + (t.sig || t.at + t.side);
        if (E.seen[k]) return; E.seen[k] = 1;
        if (!E.first && Date.now() - t.at < 10 * 60000) fire('onTrade', n, t);
      });
    });
    var w = d.world || {};
    (w.events || []).forEach(function (e) {
      var k = e.id + ':' + e.state; if (E.seenEv[k]) return; E.seenEv[k] = 1;
      if (!E.first) fire('onEvent', e);
    });
    if (d.relay && !E.seenSig[d.relay.id]) { E.seenSig[d.relay.id] = 1; if (!E.first) fire('onSignal', d.relay); }
    fire('onData', d, E.nodes);
    drawFeed(); drawEvents(); drawChapters(); drawNodes();
    E.first = false;
  }
  function poll() {
    fetch('/api/live?r=' + rid + '&view=1', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(ingest).catch(function () { /* next poll */ })
      .finally(function () { clearTimeout(E.t); E.t = setTimeout(poll, document.hidden ? 15000 : 4000); });
  }
  function stream() {
    try { var es = new EventSource('/api/stream'); es.addEventListener('signal', function () { clearTimeout(E.t); E.t = setTimeout(poll, 150); }); } catch (e) { /* polling only */ }
  }

  // ---------- panels ----------
  var FEED = [];
  function drawFeed() {
    var box = $('eng-feed'); if (!box) return;
    var rows = [];
    E.nodes.forEach(function (n) { (n.trades || []).forEach(function (t) { rows.push({ n: n, t: t }); }); });
    rows.sort(function (a, b) { return b.t.at - a.t.at; });
    box.textContent = '';
    if (!rows.length) { box.appendChild(el('li', 'dim', E.nodes.length ? 'Waiting for the first trade\u2026' : 'No coins on the pad yet.')); return; }
    rows.slice(0, 12).forEach(function (r) {
      var li = el('li', r.t.side);
      li.appendChild(el('b', null, r.t.side.toUpperCase()));
      li.appendChild(el('span', null, (r.n.symbol ? '$' + r.n.symbol : short(r.n.mint)) + ' ' + (+r.t.sol).toFixed(2) + ' SOL'));
      li.appendChild(el('i', null, ago(r.t.at)));
      box.appendChild(li);
    });
  }
  function nodeName(m) { var n = E.nodes.find(function (x) { return x.mint === m; }); return n && n.symbol ? '$' + n.symbol : short(m); }
  function drawEvents() {
    var box = $('eng-events'); if (!box) return;
    var w = (E.data && E.data.world) || {}, list = w.events || [];
    box.textContent = '';
    if (!list.length) { box.appendChild(el('li', 'dim', 'The first event is announced once a coin is on the pad.')); return; }
    list.slice(0, 6).forEach(function (e) {
      var li = el('li', e.state);
      var label = (E.cfg.eventNames && E.cfg.eventNames[e.kind]) || e.kind.toUpperCase();
      if (e.state === 'pending') {
        li.appendChild(el('b', null, label));
        li.appendChild(el('span', null, 'seed: block at slot ' + e.targetSlot.toLocaleString() + ' \u00b7 ' + e.nodes + ' ' + (E.cfg.nodeWord || 'nodes')));
      } else {
        li.appendChild(el('b', null, label + ' \u2192 ' + (e.hit ? (e.hit.symbol ? '$' + e.hit.symbol : short(e.hit.mint)) : '?')));
        li.appendChild(el('span', null, 'block ' + e.blockSlot.toLocaleString() + ' \u00b7 hash ' + String(e.blockhash).slice(0, 10) + '\u2026'));
      }
      box.appendChild(li);
    });
    var v = el('li', 'verify'); var a = el('a', null, 'Check every event yourself \u2192'); a.href = '/verify'; v.appendChild(a); box.appendChild(v);
  }
  async function sha256(text) {
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  var chKey = '';
  function drawChapters() {
    var box = $('eng-chapters'); if (!box) return;
    var list = ((E.data && E.data.world) || {}).chapters || [];
    var key = list.map(function (c) { return c.id + (c.open ? 1 : 0) + (c.memo || ''); }).join('|');
    if (key === chKey) return; chKey = key;
    box.textContent = '';
    var cl = E.data && E.data.cluster;
    list.forEach(function (c) {
      var li = el('li', c.open ? 'open' : 'sealed');
      li.appendChild(el('b', null, (E.cfg.chapterWord || 'Chapter') + ' ' + c.n + (c.open ? ': ' + c.title : ' \u00b7 sealed')));
      if (c.open) li.appendChild(el('p', null, c.text));
      else li.appendChild(el('p', 'dim', 'Opens at: ' + c.needs + (c.hint ? '. ' + c.hint : '')));
      li.appendChild(el('code', 'hash', 'sha256 ' + c.hash));
      var row = el('div', 'row');
      if (c.memo) { var a = el('a', null, 'posted on-chain'); a.href = 'https://explorer.solana.com/tx/' + c.memo + (cl === 'mainnet' ? '' : '?cluster=devnet'); a.target = '_blank'; a.rel = 'noopener'; row.appendChild(a); }
      if (c.open) {
        var b = el('button', 'sm', 'Check the hash'); b.type = 'button';
        b.onclick = async function () { var h = await sha256(c.id + '\n' + c.title + '\n' + c.text); b.textContent = h === c.hash ? 'MATCH \u2713' : 'NO MATCH'; b.className = 'sm ' + (h === c.hash ? 'ok' : 'bad'); };
        row.appendChild(b);
      }
      li.appendChild(row);
      box.appendChild(li);
    });
  }

  // ---------- the holder console ----------
  var C = { mint: null, token: null, busy: false };
  function drawNodes() {
    var sel = $('eng-node'); if (!sel) return;
    var have = Array.from(sel.options).map(function (o) { return o.value; }).join(','), want = E.nodes.map(function (n) { return n.mint; }).join(',');
    if (have === want) return;
    var cur = sel.value; sel.textContent = '';
    E.nodes.forEach(function (n) { var o = el('option', null, (n.symbol ? '$' + n.symbol : short(n.mint)) + (n.founder ? ' (founder)' : '')); o.value = n.mint; sel.appendChild(o); });
    if (cur && want.indexOf(cur) >= 0) sel.value = cur;
  }
  function out(text, cls) { var box = $('eng-out'); if (!box) return; var d = el('div', cls || null, text); box.appendChild(d); box.scrollTop = box.scrollHeight; while (box.children.length > 80) box.removeChild(box.firstChild); }
  function provider() { var p = (window.phantom && window.phantom.solana) || window.solana; return p || null; }
  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  function post(path, body) { return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }); }
  async function jackIn() {
    var p = provider(), mint = $('eng-node').value;
    if (!mint) { out('No coin selected.', 'err'); return; }
    if (!p) { out('No Solana wallet found. Open this page in Phantom or another wallet app.', 'err'); return; }
    try {
      var r = await p.connect(); var wallet = (r.publicKey || p.publicKey).toString();
      out('> connect wallet', 'cmd'); out('  ' + short(wallet));
      var n = await post('/api/node/' + mint + '/nonce', {});
      if (!n.ok) { out(n.j.error || 'Could not start sign-in.', 'err'); return; }
      out('> sign message', 'cmd'); out('  free \u00b7 sends no transaction');
      var s = await p.signMessage(new TextEncoder().encode(n.j.message), 'utf8');
      var v = await post('/api/node/' + mint + '/jack', { wallet: wallet, nonce: n.j.nonce, signature: b64(s.signature || s) });
      if (!v.ok) { out(v.j.error || 'Sign-in failed.', 'err'); return; }
      C.mint = mint; C.token = v.j.token;
      out('  signature verified \u00b7 ' + (v.j.creator ? 'creator' : 'holder') + ' OK', 'ok');
      out('  commands: scan \u00b7 watch \u00b7 signal <text> \u00b7 help');
      $('eng-cmd').disabled = false; $('eng-cmd').focus();
    } catch (e) { out((e && e.message) || 'Cancelled.', 'err'); }
  }
  async function command(line) {
    var t = line.trim(); if (!t) return;
    out('> ' + t, 'cmd');
    var parts = t.split(/\s+/), cmd = parts[0].toLowerCase();
    if (cmd === 'help') { out('  scan: this coin\u2019s status \u00b7 watch: log your watch (every 10 min) \u00b7 signal <text>: a short message to every screen (no links)'); return; }
    if (!C.token || C.mint !== $('eng-node').value) { out('  sign in to this coin first.', 'err'); return; }
    var r = await post('/api/node/' + C.mint + '/cmd', { token: C.token, cmd: cmd, text: parts.slice(1).join(' ') });
    if (!r.ok) { out('  ' + (r.j.error || 'Failed.'), 'err'); return; }
    (r.j.lines || []).forEach(function (l) { out('  ' + l, 'ok'); });
    if (cmd === 'signal' || cmd === 'watch') { clearTimeout(E.t); E.t = setTimeout(poll, 300); }
  }

  // Panels open and close from buttons with data-panel="id".
  function wirePanels() {
    document.querySelectorAll('[data-panel]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-panel'), p = $(id), open = p.hidden;
        document.querySelectorAll('.eng-drawer').forEach(function (x) { x.hidden = true; });
        p.hidden = !open;
      });
    });
    document.querySelectorAll('.eng-drawer .x').forEach(function (b) { b.addEventListener('click', function () { b.closest('.eng-drawer').hidden = true; }); });
    if ($('eng-jack')) $('eng-jack').addEventListener('click', jackIn);
    if ($('eng-form')) $('eng-form').addEventListener('submit', function (ev) { ev.preventDefault(); var i = $('eng-cmd'); command(i.value); i.value = ''; });
    if ($('eng-node')) $('eng-node').addEventListener('change', function () { if (C.mint !== $('eng-node').value) { $('eng-cmd').disabled = true; out('  switched coin: sign in again for this one.'); } });
  }

  window.Engine = {
    start: function (cfg) {
      E.cfg = cfg || {};
      ['onData', 'onTrade', 'onEvent', 'onSignal', 'onLaunch'].forEach(function (k) { if (E.cfg[k]) (E.hooks[k] = E.hooks[k] || []).push(E.cfg[k]); });
      wirePanels(); poll(); stream();
    },
    nodes: function () { return E.nodes; }, data: function () { return E.data; }, nodeName: nodeName, short: short, ago: ago, el: el,
  };
})();
