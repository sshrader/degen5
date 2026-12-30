// /admin/xpost: ready-made posts for X. Each opens X's compose window with the text filled in.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var token = '', data = null;
  function api(path, body) {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, json: j }; }); });
  }
  // X counts a link as 23 characters, and emoji and most CJK as 2.
  function xlen(text, link) {
    var n = 0; Array.from(text).forEach(function (ch) { var c = ch.codePointAt(0); n += c > 0x10FF && !(c >= 0x2000 && c <= 0x206F) ? 2 : 1; });
    return n + (link ? 24 : 0);
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function mark(id, posted) { return api('/api/admin/xposted', { id: id, posted: posted }).then(function (r) { if (r.ok) data.posted = r.json.posted; }); }
  function draw() {
    var list = $('list'); list.textContent = '';
    var hide = $('hideposted').checked, shown = 0, done = 0;
    data.posts.forEach(function (p) {
      var posted = !!data.posted[p.id]; if (posted) done++;
      if (posted && hide) return; shown++;
      var card = el('section', 'panel xcard' + (posted ? ' done' : ''));
      var head = el('div', 'xhead'); head.appendChild(el('h2', null, p.title)); head.appendChild(el('span', 'xkind', p.kind));
      if (posted) head.appendChild(el('span', 'xdone', 'posted ' + new Date(data.posted[p.id]).toLocaleString()));
      card.appendChild(head);
      var ta = el('textarea', 'xtext'); ta.value = p.text; ta.rows = Math.min(10, p.text.split('\n').length + 1); ta.setAttribute('aria-label', p.title); card.appendChild(ta);
      var row = el('div', 'row');
      var lk = el('label', 'inline'), cb = el('input'); cb.type = 'checkbox'; cb.checked = $('linkall').checked || p.link; lk.appendChild(cb); lk.appendChild(document.createTextNode(' add link (' + data.url.replace(/^https?:\/\//, '') + ')')); row.appendChild(lk);
      var cnt = el('span', 'xcount'); row.appendChild(cnt);
      function count() { var n = xlen(ta.value, cb.checked); cnt.textContent = n + ' / 280'; cnt.classList.toggle('over', n > 280); go.disabled = n > 280 || !ta.value.trim(); }
      var copy = el('button', 'ghost', 'Copy'); copy.type = 'button';
      copy.onclick = function () { var t = ta.value + (cb.checked ? '\n\n' + data.url : ''); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy'; }, 1500); }, function () { ta.select(); }); };
      var go = el('button', null, 'Post on X'); go.type = 'button';
      go.onclick = function () {
        var u = 'https://x.com/intent/tweet?text=' + encodeURIComponent(ta.value) + (cb.checked ? '&url=' + encodeURIComponent(data.url) : '');
        window.open(u, '_blank', 'noopener');
        mark(p.id, true).then(function () { setTimeout(draw, 400); });
      };
      var tog = el('button', 'ghost sm', posted ? 'Mark not posted' : 'Mark posted'); tog.type = 'button';
      tog.onclick = function () { mark(p.id, !posted).then(draw); };
      ta.oninput = count; cb.onchange = count;
      row.appendChild(copy); row.appendChild(go); row.appendChild(tog);
      card.appendChild(row); list.appendChild(card); count();
    });
    $('count').textContent = data.posts.length + ' drafts, ' + done + ' posted' + (hide && done ? ' (hidden)' : '') + '.';
    if (!shown) list.appendChild(el('p', 'd', 'Nothing left to post. Refresh after the station does something new.'));
  }
  /* ---------- the countdown campaign ---------- */
  var camp = null, skew = 0;
  function rel(ms) { var a = Math.abs(ms), m = Math.round(a / 60000), h = Math.floor(m / 60), t = (h ? h + 'h ' : '') + (m % 60) + 'm'; return ms >= 0 ? 'in ' + t : t + ' ago'; }
  function campEdit(body) { return api('/api/admin/campaign/edit', body).then(function (r) { if (r.ok) camp.campaign = r.json.campaign; else $('cmsg').textContent = r.json.error || 'Failed.'; return r; }); }
  function drawCamp() {
    var c = camp && camp.campaign;
    $('camp').hidden = false;
    if (!c) { $('campsum').textContent = 'No campaign yet. Start pre-launch on /admin with a go-live time, and a schedule of posts appears here: one every few hours down to go-live.'; $('autorow').hidden = true; $('autonote').textContent = ''; $('camplist').textContent = ''; return; }
    var now = Date.now() + skew, done = c.posts.filter(function (p) { return p.status === 'posted'; }).length;
    $('campsum').textContent = 'Go-live ' + new Date(c.until).toLocaleString() + ' (' + rel(c.until - now) + '). ' + c.posts.length + ' posts, ' + done + ' posted.';
    $('autorow').hidden = false; $('auto').checked = !!c.auto; $('auto').disabled = !camp.xReady;
    $('autonote').textContent = camp.xReady ? (c.auto ? 'Auto-post is on: the server posts each one within about 20 seconds of its time. A post more than 20 minutes late (say the server was down) is skipped, never dumped in a burst. The go-live post waits up to 45 minutes for the founder coin so it can carry the CA.' : 'Auto-post is off: when a post is due it turns bright here; press Post on X.')
      : 'Auto-post needs X API keys in Railway: X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET (about $0.015 a post, $0.20 with a link). Without them, post each one by hand when it turns bright.';
    var list = $('camplist'); list.textContent = '';
    c.posts.forEach(function (p) {
      var due = p.status === 'pending' && p.at <= now, card = el('div', 'xcard camp ' + p.status + (due ? ' due' : ''));
      var head = el('div', 'xhead'); head.appendChild(el('h2', null, p.title));
      head.appendChild(el('span', 'xkind', new Date(p.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ', ' + rel(p.at - now)));
      var st = p.status === 'posted' ? 'posted' + (p.by === 'auto' ? ' automatically' : '') + ' ' + new Date(p.postedAt).toLocaleTimeString() : p.status === 'failed' ? 'failed: ' + p.error : p.status === 'missed' ? 'missed (too late to auto-post)' : p.status === 'skipped' ? 'skipped' : due ? 'due now' : 'scheduled';
      head.appendChild(el('span', 'xdone', st)); card.appendChild(head);
      var ta = el('textarea', 'xtext'); ta.value = p.text; ta.rows = Math.min(9, p.text.split('\n').length + 1); ta.setAttribute('aria-label', p.title); card.appendChild(ta);
      var row = el('div', 'row');
      var lk = el('label', 'inline'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!p.link; lk.appendChild(cb); lk.appendChild(document.createTextNode(' add link')); row.appendChild(lk);
      var cnt = el('span', 'xcount'); row.appendChild(cnt);
      function count() { var n = xlen(ta.value, cb.checked); cnt.textContent = n + ' / 280'; cnt.classList.toggle('over', n > 280); }
      ta.oninput = count; count();
      ta.onchange = function () { campEdit({ key: p.key, text: ta.value }); };
      cb.onchange = function () { count(); campEdit({ key: p.key, link: cb.checked }); };
      var go = el('button', null, 'Post on X'); go.type = 'button';
      go.onclick = function () {
        window.open('https://x.com/intent/tweet?text=' + encodeURIComponent(ta.value) + (cb.checked ? '&url=' + encodeURIComponent(camp.url) : ''), '_blank', 'noopener');
        campEdit({ key: p.key, text: ta.value, status: 'posted' }).then(drawCamp);
      };
      row.appendChild(go);
      if (camp.xReady && (p.status === 'pending' || p.status === 'failed' || p.status === 'missed')) {
        var now2 = el('button', 'ghost', 'Post now via API'); now2.type = 'button';
        now2.onclick = function () { now2.disabled = true; campEdit({ key: p.key, text: ta.value }).then(function () { return api('/api/admin/campaign/send', { key: p.key }); }).then(function (r) { if (r.json.campaign) camp.campaign = r.json.campaign; $('cmsg').textContent = r.ok ? 'Posted.' : (r.json.error || 'Failed.'); drawCamp(); }); };
        row.appendChild(now2);
      }
      var tog = el('button', 'ghost sm', p.status === 'posted' || p.status === 'skipped' ? 'Back to scheduled' : 'Skip'); tog.type = 'button';
      tog.onclick = function () { campEdit({ key: p.key, status: p.status === 'posted' || p.status === 'skipped' ? 'pending' : 'skipped' }).then(drawCamp); };
      row.appendChild(tog);
      card.appendChild(row); list.appendChild(card);
    });
    $('otherhead').hidden = false;
  }
  function loadCamp() { return api('/api/admin/campaign').then(function (r) { if (r.ok) { camp = r.json; skew = r.json.now - Date.now(); drawCamp(); } }); }
  // Keep the times fresh, and flag a post the moment it falls due.
  var lastDue = 0;
  setInterval(function () {
    if (!camp || !camp.campaign) return;
    var now = Date.now() + skew, due = camp.campaign.posts.filter(function (p) { return p.status === 'pending' && p.at <= now; }).length;
    if (document.activeElement && document.activeElement.tagName === 'TEXTAREA') return;
    if (due !== lastDue) { lastDue = due; loadCamp(); if (due && !camp.campaign.auto) document.title = '(' + due + ' due) Posts for X'; else document.title = 'Posts for X · NIGHTJAR admin'; }
    else if (Math.random() < 0.05) loadCamp(); else drawCamp();
  }, 15000);

  function load() {
    loadCamp();
    $('tmsg').textContent = 'Loading…';
    return api('/api/admin/xposts').then(function (r) {
      if (r.status === 401) { $('tools').hidden = true; $('signin').hidden = false; $('list').textContent = ''; $('msg').textContent = 'Wrong token.'; return; }
      if (!r.ok) { $('tmsg').textContent = r.json.error || 'Failed.'; return; }
      data = r.json; $('signin').hidden = true; $('tools').hidden = false; $('tmsg').textContent = ''; draw();
    });
  }
  $('tokform').addEventListener('submit', function (e) { e.preventDefault(); token = $('tok').value.trim(); if (token) load(); });
  $('refresh').addEventListener('click', load);
  $('auto').addEventListener('change', function () { campEdit({ auto: $('auto').checked }).then(function (r) { $('cmsg').textContent = r.ok ? ($('auto').checked ? 'Auto-post on.' : 'Auto-post off.') : $('cmsg').textContent; drawCamp(); }); });
  $('hideposted').addEventListener('change', function () { if (data) draw(); });
  $('linkall').addEventListener('change', function () { if (data) draw(); });
})();
