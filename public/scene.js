/* WITNESS: the case files. Polls /api/watch for every coin's grade, flags and pledge, and the public record of alerts.
   A case file (/api/watch/<mint>) adds the numbers, the creator's history on this pad and on-chain, and the signed
   pledge. The creator can sign a pledge from the case file with the wallet that launched the coin. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var short = function (a) { return a ? a.slice(0, 4) + '\u2026' + a.slice(-4) : ''; };
  var ago = function (t) { if (!t) return 'never'; var s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? Math.round(s) + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
  var pct = function (v) { return v == null ? '—' : (Math.round(v * 10) / 10) + '%'; };
  var GRADE = { clean: 'CLEAN', watch: 'WATCH', warning: 'WARNING', broken: 'BROKEN', pending: 'READING' };
  var W = { data: null, open: null, cluster: 'devnet' };
  var exp = function (kind, v) { return 'https://explorer.solana.com/' + kind + '/' + v + (W.cluster === 'mainnet' ? '' : '?cluster=devnet'); };

  function load() {
    fetch('/api/watch', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) { W.data = d; W.cluster = d.cluster || W.cluster; draw(); }).catch(function () {})
      .finally(function () { clearTimeout(W.t); W.t = setTimeout(load, document.hidden ? 20000 : 5000); });
  }
  function draw() {
    var d = W.data, t = d.totals || {};
    $('t-coins').textContent = t.coins || 0; $('t-active').textContent = t.active || 0; $('t-kept').textContent = t.kept || 0; $('t-broken').textContent = t.broken || 0; $('t-alerts').textContent = t.alerts24 || 0;
    var box = $('files'); box.textContent = '';
    if (!d.coins || !d.coins.length) box.appendChild(el('p', 'empty', 'No coins launched yet. Every coin launched on this pad gets a case file here from its first minute.'));
    (d.coins || []).forEach(function (c) {
      var b = el('button', 'case'); b.type = 'button'; b.setAttribute('aria-label', 'Open the case file for ' + (c.symbol ? '$' + c.symbol : c.mint) + ', graded ' + GRADE[c.grade]);
      var who = el('div', 'who', c.symbol ? '$' + c.symbol : short(c.mint)); if (c.name) who.appendChild(el('small', null, c.name)); b.appendChild(who);
      b.appendChild(el('div', 'stamp ' + c.grade, GRADE[c.grade] || c.grade));
      var meta = ['creator ' + (c.creator || 'unknown') + (c.padCoins > 1 ? ' · ' + c.padCoins + ' coins here' : ''), c.progress != null ? 'curve ' + Math.round(c.progress) + '%' : null, c.holders != null ? c.holders + ' holders' : null, 'last trade ' + ago(c.lastTrade)].filter(Boolean).join(' · ');
      b.appendChild(el('div', 'meta', meta));
      var f = el('div', 'flags');
      if (c.pledge) f.appendChild(el('span', 'flag' + (c.pledge.state === 'broken' ? '' : ' ok'), c.pledge.state === 'broken' ? 'Pledge broken' : c.pledge.state === 'kept' ? 'Pledge kept' : 'Pledged: sell ≤ ' + c.pledge.maxSellPct + '% until ' + new Date(c.pledge.until).toISOString().slice(0, 10)));
      (c.flags || []).forEach(function (x) { f.appendChild(el('span', 'flag', x.t)); });
      if (c.grade === 'clean') f.appendChild(el('span', 'flag ok', 'No red flags on-chain right now'));
      if (c.grade === 'pending') f.appendChild(el('span', 'flag ok', 'Reading the chain…'));
      b.appendChild(f);
      b.onclick = function () { openFile(c.mint); };
      box.appendChild(b);
    });
    var al = $('alerts'); al.textContent = '';
    if (!d.alerts || !d.alerts.length) al.appendChild(el('li', null, 'Nothing recorded yet. Creator sales, launch-wallet sales and pledges appear here, and stay here.'));
    (d.alerts || []).slice(0, 25).forEach(function (a) { var li = el('li', a.kind); li.appendChild(el('time', null, new Date(a.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))); li.appendChild(el('b', null, (a.symbol ? '$' + a.symbol + ': ' : ''))); li.appendChild(document.createTextNode(a.text)); al.appendChild(li); });
    if (W.open && W.fileData) drawFileTop();
  }

  // ---------- the case file ----------
  function openFile(mint) {
    W.open = mint; W.fileData = null; $('drawer').hidden = false; $('charter').hidden = true;
    var f = $('file'); f.textContent = ''; f.appendChild(el('p', 'note', 'Opening the case file and reading the creator\u2019s history on-chain…'));
    fetch('/api/watch/' + mint).then(function (r) { return r.json(); }).then(function (d) { if (W.open !== mint) return; W.fileData = d; drawFile(); }).catch(function () { f.textContent = 'Could not open the case file.'; });
    $('close').focus();
  }
  function row(t, k, v, href) { var tr = el('tr'); tr.appendChild(el('td', null, k)); var td = el('td'); if (href) { var a = el('a', null, v); a.href = href; a.target = '_blank'; a.rel = 'noopener'; td.appendChild(a); } else td.textContent = v; tr.appendChild(td); t.appendChild(tr); }
  function drawFileTop() {
    var c = (W.data.coins || []).find(function (x) { return x.mint === W.open; }); if (!c) return;
    var st = $('file-stamp'); if (st) { st.className = 'stamp ' + c.grade; st.textContent = GRADE[c.grade]; }
  }
  function drawFile() {
    var d = W.fileData, c = d.coin || {}, s = c.safety || {}, f = $('file'); f.textContent = '';
    var top = el('div', null); top.style.display = 'flex'; top.style.justifyContent = 'space-between'; top.style.gap = '16px'; top.style.alignItems = 'flex-start'; top.style.marginRight = '52px';
    var h = el('div'); h.appendChild(el('h3', null, c.symbol ? '$' + c.symbol : short(c.mint))); h.appendChild(el('div', 'note', (c.name || '') + (c.founder ? ' · the first coin on this pad' : '')));
    top.appendChild(h); var stamp = el('div', 'stamp ' + c.grade, GRADE[c.grade]); stamp.id = 'file-stamp'; top.appendChild(stamp); f.appendChild(top);

    f.appendChild(el('h4', null, 'What the chain shows'));
    var t = el('table');
    row(t, 'Coin', short(c.mint), exp('address', c.mint));
    row(t, 'Creator wallet', d.creatorWallet ? short(d.creatorWallet) : 'unknown', d.creatorWallet ? exp('address', d.creatorWallet) : null);
    row(t, 'Creator holds', pct(s.devPct) + (c.peakDev != null ? ' (peak ' + pct(c.peakDev) + ')' : ''));
    row(t, 'Launch-block wallets hold', pct(s.launchHeldPct) + (s.launchWallets ? ' across ' + s.launchWallets + ' wallets' : ''));
    row(t, 'Top 10 wallets hold', pct(s.top10Pct));
    row(t, 'Mint authority', s.mintRevoked == null ? '—' : s.mintRevoked ? 'revoked' : 'NOT revoked');
    row(t, 'Freeze authority', s.freezeRevoked == null ? '—' : s.freezeRevoked ? 'revoked' : 'NOT revoked');
    row(t, 'Bonding curve', c.progress != null ? Math.round(c.progress) + '%' + (c.complete ? ' (graduated)' : '') : '—');
    row(t, 'Last trade', ago(c.lastTrade));
    f.appendChild(t);
    if (c.flags && c.flags.length) { var ul = el('ul'); c.flags.forEach(function (x) { ul.appendChild(el('li', null, x.t)); }); f.appendChild(ul); }

    f.appendChild(el('h4', null, 'Pledge'));
    if (d.pledge) {
      var p = d.pledge, ps = p.state === 'active' ? 'Running: sell at most ' + p.maxSellPct + '% until ' + new Date(p.until).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : p.state === 'kept' ? 'Kept. The creator held to the end.' : 'BROKEN on ' + new Date(p.brokenAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC: holding fell from ' + pct(p.evidence && p.evidence.startDev) + ' to ' + pct(p.evidence && p.evidence.devPct) + ' of supply.';
      f.appendChild(el('p', null, ps));
      if (p.startDev != null) f.appendChild(el('p', 'note', 'Holding when the pledge was made: ' + pct(p.startDev) + ' of supply. Floor: ' + pct(p.startDev * (1 - p.maxSellPct / 100)) + '.'));
      f.appendChild(el('div', 'note', 'Signed message, as the creator signed it:'));
      f.appendChild(el('pre', null, p.message));
      f.appendChild(el('div', 'sig', 'Signature (ed25519, base64): ' + p.signature));
      var vb = el('button', 'btn', 'Check the signature in this browser'); vb.type = 'button'; var vm = el('div', 'msg');
      vb.onclick = function () { verifySig(p.wallet, p.message, p.signature).then(function (ok) { vm.textContent = ok === null ? 'This browser can\u2019t check ed25519 signatures. Any Solana tool can: the wallet is ' + p.wallet + '.' : ok ? 'Valid: signed by the creator wallet ' + short(p.wallet) + '.' : 'Not valid.'; vm.className = 'msg ' + (ok ? 'ok' : 'err'); }); };
      f.appendChild(vb); f.appendChild(vm);
    } else {
      f.appendChild(el('p', null, 'No pledge. The creator can make one below: it is free, signed with the wallet that launched the coin, and can\u2019t be changed afterwards.'));
      var form = el('div', 'row');
      var l1 = el('div'); l1.appendChild(el('label', null, 'Sell at most (%)')); var i1 = el('input'); i1.type = 'number'; i1.min = 0; i1.max = 100; i1.value = 10; i1.id = 'pl-max'; l1.querySelector('label').htmlFor = 'pl-max'; l1.appendChild(i1);
      var l2 = el('div'); l2.appendChild(el('label', null, 'For (days)')); var i2 = el('input'); i2.type = 'number'; i2.min = 1; i2.max = 90; i2.value = 30; i2.id = 'pl-days'; l2.querySelector('label').htmlFor = 'pl-days'; l2.appendChild(i2);
      var pb = el('button', 'btn solid', 'Sign the pledge'); pb.type = 'button';
      form.appendChild(l1); form.appendChild(l2); form.appendChild(pb); f.appendChild(form);
      var pm = el('div', 'msg'); f.appendChild(pm);
      pb.onclick = function () { pledge(c.mint, +i1.value, +i2.value, pm); };
    }

    f.appendChild(el('h4', null, 'Creator history'));
    if (d.pad && d.pad.length) { f.appendChild(el('p', null, 'Other coins this creator launched here:')); var ul2 = el('ul'); d.pad.forEach(function (x) { ul2.appendChild(el('li', null, (x.symbol ? '$' + x.symbol : short(x.mint)) + ' · ' + GRADE[x.grade])); }); f.appendChild(ul2); }
    else f.appendChild(el('p', null, 'No other coins from this creator on this pad.'));
    if (d.history) {
      var n = d.history.created.filter(function (x) { return x.mint !== c.mint; }).length;
      f.appendChild(el('p', null, 'On-chain: ' + n + ' other pump.fun coin' + (n === 1 ? '' : 's') + ' created in the wallet\u2019s last ' + d.history.scanned + ' transactions' + (d.history.oldest ? ' (back to ' + new Date(d.history.oldest).toISOString().slice(0, 10) + ')' : '') + '.'));
      if (n) { var ul3 = el('ul'); d.history.created.filter(function (x) { return x.mint !== c.mint; }).slice(0, 12).forEach(function (x) { var li = el('li'); var a = el('a', null, short(x.mint)); a.href = exp('address', x.mint); a.target = '_blank'; a.rel = 'noopener'; li.appendChild(a); if (x.at) li.appendChild(document.createTextNode(' · ' + new Date(x.at).toISOString().slice(0, 10))); ul3.appendChild(li); }); f.appendChild(ul3); }
    } else f.appendChild(el('p', 'note', 'The on-chain history scan didn\u2019t finish in time. Open the file again in a minute.'));

    f.appendChild(el('h4', null, 'Record'));
    if (!d.alerts.length) f.appendChild(el('p', 'note', 'Nothing recorded for this coin yet.'));
    var al = el('ul', 'alerts'); d.alerts.forEach(function (a) { var li = el('li', a.kind); li.appendChild(el('time', null, new Date(a.at).toLocaleString())); li.appendChild(document.createTextNode(a.text)); al.appendChild(li); }); f.appendChild(al);
  }
  async function verifySig(wallet, msg, sigB64) {
    try {
      var pub = b58decode(wallet), sig = Uint8Array.from(atob(sigB64), function (ch) { return ch.charCodeAt(0); });
      var key = await crypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
      return await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, new TextEncoder().encode(msg));
    } catch (e) { return null; }
  }
  function b58decode(s) {
    var A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', n = 0n;
    for (var i = 0; i < s.length; i++) n = n * 58n + BigInt(A.indexOf(s[i]));
    var out = []; while (n > 0n) { out.unshift(Number(n % 256n)); n /= 256n; }
    for (var j = 0; j < s.length && s[j] === '1'; j++) out.unshift(0);
    return new Uint8Array(out);
  }
  function post(path, body) { return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }); }
  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  async function pledge(mint, max, days, msg) {
    var p = (window.phantom && window.phantom.solana) || window.solana;
    if (!p) { msg.textContent = 'No Solana wallet found. Open this page in Phantom or another wallet app.'; msg.className = 'msg err'; return; }
    try {
      var r = await p.connect(); var wallet = (r.publicKey || p.publicKey).toString();
      var n = await post('/api/pledge/' + mint + '/nonce', { maxSellPct: max, days: days });
      if (!n.ok) { msg.textContent = n.j.error || 'Could not start.'; msg.className = 'msg err'; return; }
      var s = await p.signMessage(new TextEncoder().encode(n.j.message), 'utf8');
      var v = await post('/api/pledge/' + mint, { wallet: wallet, nonce: n.j.nonce, signature: b64(s.signature || s), maxSellPct: max, days: days });
      if (!v.ok) { msg.textContent = v.j.error || 'Failed.'; msg.className = 'msg err'; return; }
      msg.textContent = 'Pledge signed and published.'; msg.className = 'msg ok';
      setTimeout(function () { openFile(mint); load(); }, 800);
    } catch (e) { msg.textContent = (e && e.message) || 'Cancelled.'; msg.className = 'msg err'; }
  }

  // ---------- the rules (hash-committed, from /api/chapters) ----------
  async function sha256(t) { var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  function openCharter() {
    $('charter').hidden = false; $('drawer').hidden = true; $('close-charter').focus();
    fetch('/api/chapters').then(function (r) { return r.json(); }).then(async function (d) {
      var ul = $('rules'); ul.textContent = '';
      for (var c of d.chapters) {
        var li = el('li'); li.appendChild(el('b', null, c.n + '. ' + (c.title || 'sealed'))); if (c.text) li.appendChild(el('p', null, c.text));
        var h = c.text ? await sha256(c.id + '\n' + c.title + '\n' + c.text) : null;
        li.appendChild(el('code', null, 'sha256 ' + c.hash + (h ? (h === c.hash ? ' · matches' : ' · DOES NOT MATCH') : '')));
        if (c.memo) { var a = el('a', null, 'posted on-chain'); a.href = exp('tx', c.memo); a.target = '_blank'; a.rel = 'noopener'; li.appendChild(a); }
        ul.appendChild(li);
      }
    });
  }
  $('open-charter').onclick = openCharter;
  $('close').onclick = function () { $('drawer').hidden = true; W.open = null; };
  $('close-charter').onclick = function () { $('charter').hidden = true; };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('drawer').hidden = true; $('charter').hidden = true; W.open = null; } });
  load();
})();
