'use strict';
const BRAND_NAME = (() => { try { return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'story', 'brand.json'), 'utf8')).name; } catch (e) { return 'NIGHTJAR'; } })();
// Link-preview and share images (1200 x 630 PNG) in the terminal's look, drawn in plain JS with a VT323 glyph atlas.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { encodePng } = require('./png');

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets', 'vt323-atlas.json'), 'utf8'));
const FONTS = {};
for (const k of Object.keys(RAW)) { const f = RAW[k]; FONTS[k] = { W: f.W, H: f.H, glyphs: f.glyphs, alpha: zlib.gunzipSync(Buffer.from(f.data, 'base64')) }; }
const W = 1200, H = 630;
const COLORS = { hot: [255, 230, 191], ph: [255, 181, 71], dim: [168, 116, 47], faint: [74, 52, 21], amber: [127, 231, 255], red: [255, 90, 90] };

// size: 40, 80 (40 doubled), 112 or 224 (112 doubled). The doubled sizes keep the pixel look.
function fontFor(size) { return size >= 224 ? [FONTS[112], 2] : size >= 112 ? [FONTS[112], 1] : size >= 80 ? [FONTS[40], 2] : [FONTS[40], 1]; }
function glyph(f, ch) { return f.glyphs[ch.codePointAt(0)] || f.glyphs[63]; }
function measure(text, size) { const [f, s] = fontFor(size); let w = 0; for (const ch of text) w += glyph(f, ch)[1] * s; return w; }
// Largest of the given sizes that fits in maxW.
function fit(text, sizes, maxW) { for (const s of sizes) if (measure(text, s) <= maxW) return s; return sizes[sizes.length - 1]; }

function stamp(mask, text, x, y, size) {
  const [f, s] = fontFor(size);
  let cx = Math.round(x);
  for (const ch of text) {
    const [gx, gw] = glyph(f, ch);
    for (let yy = 0; yy < f.H * s; yy++) {
      const py = y + yy; if (py < 0 || py >= H) continue;
      const row = ((yy / s) | 0) * f.W + gx;
      for (let xx = 0; xx < gw * s; xx++) {
        const px = cx + xx; if (px < 0 || px >= W) continue;
        const a = f.alpha[row + ((xx / s) | 0)];
        if (a > mask[py * W + px]) mask[py * W + px] = a;
      }
    }
    cx += gw * s;
  }
}
// Box blur, three passes, for the phosphor glow.
function blur(src, r) {
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < H; y++) { let acc = 0; const o = y * W; for (let x = -r; x < W; x++) { if (x + r < W) acc += a[o + x + r]; if (x - r - 1 >= 0) acc -= a[o + x - r - 1]; if (x >= 0) b[o + x] = acc / (2 * r + 1); } }
    for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y < H; y++) { if (y + r < H) acc += b[(y + r) * W + x]; if (y - r - 1 >= 0) acc -= b[(y - r - 1) * W + x]; if (y >= 0) a[y * W + x] = acc / (2 * r + 1); } }
  }
  return a;
}

// lines: [{ text, size, color, x, y, align }]. y is the top of the line.
function render(lines, wave, shapes) {
  const rgb = Buffer.alloc(W * H * 3);
  // Night sky: a deep blue centre fading to black at the edges.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x - W / 2) / (W * 0.6), dy = (y - H * 0.45) / (H * 0.62), d = Math.min(1, Math.sqrt(dx * dx + dy * dy));
    const i = (y * W + x) * 3, k = 1 - d * d;
    rgb[i] = 4 + 7 * k; rgb[i + 1] = 5 + 9 * k; rgb[i + 2] = 10 + 22 * k;
  }
  const glow = new Uint8Array(W * H), masks = [];
  for (const l of lines) {
    const m = new Uint8Array(W * H), x = l.align === 'center' ? (W - measure(l.text, l.size)) / 2 : l.align === 'right' ? W - l.x - measure(l.text, l.size) : l.x;
    stamp(m, l.text, x, l.y, l.size);
    if (l.color !== 'faint' && l.color !== 'dim') for (let i = 0; i < m.length; i++) if (m[i] > glow[i]) glow[i] = m[i];
    masks.push([m, COLORS[l.color] || COLORS.ph]);
  }
  // A received waveform across the card: a carrier with bursts, like the station between groups.
  if (wave) {
    const m = new Uint8Array(W * H);
    for (let x = 60; x < W - 60; x++) {
      const t = (x - 60) / (W - 120), env = Math.pow(Math.sin(Math.PI * t), 0.6);
      const burst = 0.35 + 0.65 * Math.pow(Math.abs(Math.sin(t * 9.0 * Math.PI)), 3);
      const y = Math.round(wave + env * burst * (Math.sin(x * 0.21) * 26 + Math.sin(x * 0.047) * 14));
      for (let d = -2; d <= 2; d++) { const yy = y + d; if (yy >= 0 && yy < H) m[yy * W + x] = Math.max(m[yy * W + x], d === 0 ? 255 : 150); }
    }
    for (let i = 0; i < m.length; i++) if (m[i] > glow[i]) glow[i] = m[i];
    masks.unshift([m, COLORS.dim]);
  }
  // Line drawings (a mast): each { segs: [[x1,y1,x2,y2],…], w, color }, antialiased by distance to the segment.
  for (const sh of shapes || []) {
    const m = new Uint8Array(W * H), r = sh.w / 2;
    for (const [x1, y1, x2, y2] of sh.segs) {
      const minX = Math.max(0, Math.floor(Math.min(x1, x2) - r - 1)), maxX = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + r + 1));
      const minY = Math.max(0, Math.floor(Math.min(y1, y2) - r - 1)), maxY = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + r + 1));
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)), px = x1 + t * dx - x, py = y1 + t * dy - y;
        const a = Math.max(0, Math.min(1, r + 0.5 - Math.sqrt(px * px + py * py)));
        const v = Math.round(a * 255); if (v > m[y * W + x]) m[y * W + x] = v;
      }
    }
    for (let i = 0; i < m.length; i++) if (m[i] > glow[i]) glow[i] = m[i];
    masks.push([m, COLORS[sh.color] || COLORS.ph]);
  }
  const g = blur(glow, 9);
  for (let i = 0; i < W * H; i++) {
    const a = Math.min(1, g[i] / 255 * 1.6) * 0.55; if (a <= 0.004) continue;
    const o = i * 3; rgb[o] += (255 - rgb[o]) * a; rgb[o + 1] += (181 - rgb[o + 1]) * a; rgb[o + 2] += (71 - rgb[o + 2]) * a;
  }
  for (const [m, c] of masks) for (let i = 0; i < W * H; i++) {
    const a = m[i] / 255; if (!a) continue;
    const o = i * 3; rgb[o] += (c[0] - rgb[o]) * a; rgb[o + 1] += (c[1] - rgb[o + 1]) * a; rgb[o + 2] += (c[2] - rgb[o + 2]) * a;
  }
  // Frame, then scanlines.
  for (let x = 40; x < W - 40; x++) for (const y of [96, H - 96]) { const o = (y * W + x) * 3; rgb[o] = 74; rgb[o + 1] = 52; rgb[o + 2] = 21; }
  for (let y = 2; y < H; y += 3) for (let x = 0; x < W; x++) { const o = (y * W + x) * 3; rgb[o] = rgb[o] * 0.72; rgb[o + 1] = rgb[o + 1] * 0.72; rgb[o + 2] = rgb[o + 2] * 0.72; }
  return encodePng(rgb, W, H);
}

// The site's default preview, and one per shared score.
function chrome(host, symbol) {
  return [
    { text: 'nightjar  6.977 MHz  03:00 UTC', size: 40, color: 'ph', x: 48, y: 38 },
    { text: host, size: 40, color: 'dim', x: 48, y: H - 76 },
    { text: symbol ? '$' + symbol : '', size: 40, color: 'hot', x: 48, y: H - 76, align: 'right' },
  ];
}
function siteCard({ host, symbol, mint, status }) {
  const l = chrome(host, '');
  l.push({ text: BRAND_NAME, size: fit(BRAND_NAME, [224, 112], W - 100), color: 'hot', y: 112, align: 'center' });
  const sub = status || 'JOIN THE ARRAY';
  l.push({ text: sub, size: fit(sub, [112, 80], W - 120), color: 'ph', y: 384, align: 'center' });
  if (symbol) l.push({ text: '$' + symbol, size: 40, color: 'hot', y: H - 76, x: 48, align: 'right' });
  return render(l, 348);
}
function scoreCard({ host, symbol, big, line }) {
  const l = chrome(host, symbol);
  l.push({ text: big, size: fit(big, [224, 112, 80], W - 120), color: 'hot', y: 140, align: 'center' });
  l.push({ text: line, size: fit(line, [80, 40], W - 120), color: 'ph', y: 410, align: 'center' });
  return render(l, 376);
}
// A lattice mast: legs, rungs, cross braces, whip and dipole, from base (cx, base) up to top.
function mastSegs(cx, base, top, bw, tw, n) {
  const at = (k, side) => { const y = base - (base - top) * k / n, w = bw + (tw - bw) * k / n; return [cx + side * w / 2, y]; };
  const segs = [[...at(0, -1), ...at(n, -1)], [...at(0, 1), ...at(n, 1)]];
  for (let k = 0; k <= n; k++) segs.push([...at(k, -1), ...at(k, 1)]);
  for (let k = 0; k < n; k++) { segs.push([...at(k, -1), ...at(k + 1, 1)]); segs.push([...at(k, 1), ...at(k + 1, -1)]); }
  const h = base - top; segs.push([cx, top, cx, top - h * 0.12]); segs.push([cx - tw * 1.6, top + h * 0.05, cx + tw * 1.6, top + h * 0.05]);
  return segs;
}
// One coin's antenna: its mast on the right, its name on the left.
function antennaCard({ host, id, symbol, founderSymbol, founder, freq }) {
  const l = chrome(host, founderSymbol);
  const big = symbol ? '$' + symbol : id;
  l.push({ text: founder ? 'THE FOUNDER' : 'ANTENNA ON THE ARRAY', size: 80, color: 'ph', x: 72, y: 150 });
  l.push({ text: big, size: fit(big, [224, 112, 80], 760), color: 'hot', x: 72, y: 250 });
  l.push({ text: founder ? 'the source of the array, ' + freq + ' MHz' : 'relaying to ' + BRAND_NAME + ' from ' + freq + ' MHz', size: 40, color: 'dim', x: 72, y: 470 });
  const top = founder ? 170 : 210, bt = top - (500 - top) * 0.12 - 4;
  const shapes = [{ segs: mastSegs(1010, 500, top, 150, 22, founder ? 8 : 7), w: 4, color: founder ? 'hot' : 'ph' }, { segs: [[1010, bt, 1010, bt]], w: 15, color: founder ? 'hot' : 'red' }];
  return render(l, 0, shapes);
}
module.exports = { siteCard, scoreCard, antennaCard, measure };
