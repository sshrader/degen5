// Record a clip: 10 seconds of the live band, with the HUD, the floating trade amounts, a REC badge and a watermark
// with the site's address and ticker, plus the station's sound if it is on. Made in the browser with MediaRecorder,
// as MP4 where the browser can (X takes MP4), otherwise WebM. Then download it, share it, or open a post on X.
// CLIPS=off hides the button.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var btn = $('clipbtn'); if (!btn) return;
  var can = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  var SECS = 10, OW = 1280, OH = 720, rec = null, out = null, ox = null, endAt = 0, lastBlob = null, lastType = '', silent = false, hadAudio = false;
  function pickType() {
    var c = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported(c[i])) return c[i];
    return '';
  }
  function show(on) { btn.hidden = !on || !can; }
  show(false);
  function features(d) { if (d && d.features) show(d.features.clips !== false && document.body.classList.contains('v3d')); }
  window.addEventListener('load', function () { if (window.MF_LIVE) window.MF_LIVE.on(features); setTimeout(function () { features({ features: { clips: true } }); }, 4000); });

  // Called by receiver.js right after each render, while the WebGL picture is still readable.
  function frame(gl) {
    if (!rec || !ox) return;
    var view = $('view'), vr = view.getBoundingClientRect(), sx = OW / vr.width, sy = OH / vr.height, s = Math.min(sx, sy);
    ox.fillStyle = '#05060c'; ox.fillRect(0, 0, OW, OH);
    ox.drawImage(gl, 0, 0, OW, OH);
    // The floating amounts and dial marks, copied from the page.
    ox.textBaseline = 'top';
    document.querySelectorAll('#view .vtag, #view .vdial span').forEach(function (e) {
      if (e.hidden || !e.textContent) return;
      var r = e.getBoundingClientRect(), x = (r.left - vr.left) * sx, y = (r.top - vr.top) * sy, op = +(getComputedStyle(e).opacity || 1);
      if (op <= 0.02) return;
      var tag = e.classList.contains('vtag'), hot = e.classList.contains('hot'), you = e.classList.contains('you');
      ox.globalAlpha = op; ox.font = Math.round((tag ? 17 : 15) * s) + 'px VT323, monospace';
      var w = ox.measureText(e.textContent).width + 12 * s, h = (tag ? 21 : 18) * s;
      ox.fillStyle = 'rgba(5, 6, 12,.75)'; ox.fillRect(x, y, w, h);
      if (tag) { ox.strokeStyle = you ? '#7fe7ff' : hot ? '#ffe6bf' : '#a8742f'; ox.lineWidth = 1; ox.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }
      ox.fillStyle = you ? '#7fe7ff' : hot ? '#ffffff' : tag ? '#ffe6bf' : '#ffb547'; ox.fillText(e.textContent, x + 6 * s, y + 3 * s);
      ox.globalAlpha = 1;
    });
    // HUD, REC badge and the watermark.
    var D = window.NJ_TERM && window.NJ_TERM.data(), sym = D && D.coin && D.coin.symbol ? '$' + D.coin.symbol : '', b = D && D.breach;
    ox.font = '30px VT323, monospace'; ox.fillStyle = '#ffe6bf'; ox.textAlign = 'left'; ox.fillText('NIGHTJAR', 24, 20);
    ox.fillStyle = '#ffb547'; ox.fillText('6.977 MHz', 140, 20);
    ox.textAlign = 'right'; ox.fillText(b && b.stage !== 'idle' ? 'pad ' + b.cipher.toFixed(1) + '% decoded' : 'no carrier', OW - 24, 20);
    var left = Math.max(0, Math.ceil((endAt - performance.now()) / 1000));
    ox.fillStyle = Math.floor(performance.now() / 500) % 2 ? '#ff5a5a' : '#7a2a2a'; ox.beginPath(); ox.arc(OW - 148, 66, 7, 0, 7); ox.fill();
    ox.fillStyle = '#ffe6bf'; ox.fillText('REC 00:' + ('0' + (SECS - left)).slice(-2), OW - 24, 54);
    ox.fillStyle = 'rgba(5, 6, 12,.8)'; ox.fillRect(0, OH - 46, OW, 46);
    ox.fillStyle = '#ffb547'; ox.textAlign = 'left'; ox.font = '26px VT323, monospace'; ox.fillText(location.host + '   every night 03:00 UTC', 24, OH - 36);
    ox.textAlign = 'right'; ox.fillStyle = '#ffe6bf'; ox.fillText(sym, OW - 24, OH - 36);
    ox.textAlign = 'left';
    // Scanlines, lightly.
    ox.fillStyle = 'rgba(0,0,0,.12)'; for (var y2 = 0; y2 < OH; y2 += 3) ox.fillRect(0, y2, OW, 1);
  }
  window.NJ_CLIP_FRAME = frame;

  function start() {
    if (rec || !can) return;
    if (!document.body.classList.contains('v3d')) { if (window.MF_APPS) window.MF_APPS.kit.toast('The 3D view is not running on this device, so there is nothing to record.'); return; }
    if (window.MF_APPS && window.MF_APPS.isOpen()) window.MF_APPS.close();
    out = document.createElement('canvas'); out.width = OW; out.height = OH; ox = out.getContext('2d');
    var stream = out.captureStream(30), audio = !silent && window.NJ_RADIO && window.NJ_RADIO.on() ? window.NJ_RADIO.stream() : null;
    hadAudio = !!audio;
    if (audio) audio.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
    var type = pickType(), chunks = [];
    try { rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6000000 } : undefined); } catch (e) { rec = null; if (window.MF_APPS) window.MF_APPS.kit.toast('This browser cannot record clips.'); return; }
    lastType = rec.mimeType || type || 'video/webm';
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      lastBlob = new Blob(chunks, { type: lastType }); rec = null; ox = null;
      btn.textContent = 'record a clip'; btn.classList.remove('rec');
      stream.getVideoTracks().forEach(function (t) { t.stop(); });
      if (window.MF_APPS) window.MF_APPS.open('clip');
    };
    rec.start(250); endAt = performance.now() + SECS * 1000; btn.classList.add('rec');
    (function count() {
      if (!rec) return;
      var left = Math.ceil((endAt - performance.now()) / 1000);
      btn.textContent = 'recording ' + Math.max(0, left) + 's';
      if (left <= 0) { try { rec.stop(); } catch (e) { /* already stopped */ } return; }
      setTimeout(count, 250);
    })();
  }
  btn.addEventListener('click', start);

  // The result, in a program window.
  function register() {
    if (!window.MF_APPS) return;
    var K = window.MF_APPS.kit, el = K.el;
    window.MF_APPS.register('clip', {
      title: 'your clip', sub: 'Ten seconds of the band. Download it and post it, or share it straight from your phone.',
      run: function (body) {
        if (!lastBlob) { body.appendChild(el('p', 'd', 'No clip yet. Press record a clip in the dock, and the next ten seconds of the band are recorded.')); return; }
        var url = URL.createObjectURL(lastBlob), mp4 = /mp4/.test(lastType), name = 'nightjar-clip.' + (mp4 ? 'mp4' : 'webm');
        var v = document.createElement('video'); v.src = url; v.controls = true; v.loop = true; v.muted = false; v.playsInline = true; v.className = 'clipvid'; body.appendChild(v);
        var row = el('div', 'row');
        var dl = el('a', 'abtn', 'Download ' + (mp4 ? 'MP4' : 'WebM')); dl.href = url; dl.download = name; row.appendChild(dl);
        var file = null; try { file = new File([lastBlob], name, { type: lastType }); } catch (e) { /* old browser */ }
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
          row.appendChild(K.btn('Share', 'ghost', function () { navigator.share({ files: [file], text: 'Listening to NIGHTJAR on 6.977 MHz. ' + location.origin }).catch(function () {}); }));
        }
        var D = window.NJ_TERM && window.NJ_TERM.data(), sym = D && D.coin && D.coin.symbol ? ' $' + D.coin.symbol : '';
        var x = el('a', 'abtn ghost', 'Open a post on X'); x.target = '_blank'; x.rel = 'noopener';
        x.href = 'https://x.com/intent/post?text=' + encodeURIComponent('Every night at 03:00 UTC since 1977, NIGHTJAR reads five numbers. I\u2019m listening.' + sym + '\n' + location.origin + '/?go');
        row.appendChild(x);
        row.appendChild(K.btn('Record another', 'ghost', function () { window.MF_APPS.close(); setTimeout(start, 300); }));
        body.appendChild(row);
        body.appendChild(el('p', 'd', mp4 ? 'X cannot attach a file from a link, so download the clip and add it to the post.' : 'This browser saved WebM. X needs MP4: record on Chrome or Safari, or convert the file first.'));
        // X wants AAC sound in an MP4. Some browsers can only record Opus sound; a silent clip always works.
        if (hadAudio && !/mp4a/.test(lastType)) {
          body.appendChild(el('p', 'w', 'This browser recorded the sound in a format X may refuse. If X will not take the clip, record it without sound.'));
          body.appendChild(K.btn('Record without sound', 'ghost', function () { silent = true; window.MF_APPS.close(); setTimeout(function () { start(); silent = false; }, 300); }));
        }
      }
    });
  }
  window.addEventListener('load', register);
})();
