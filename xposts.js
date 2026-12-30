// Ready-to-post drafts for X, built from what the station is doing right now. /admin/xpost lists them; each one
// opens X's own compose window with the text filled in, so nothing is posted until the admin presses Post there.
'use strict';

const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', '!': '-.-.--', '/': '-..-.', '-': '-....-' };
const toMorse = (t) => String(t || '').toUpperCase().split(' ').map((w) => w.split('').map((c) => MORSE[c] || '').filter(Boolean).join(' ')).filter(Boolean).join(' / ');

function hm(ms) { const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60); return (h ? h + 'h ' : '') + (m % 60) + 'm'; }
// The next 03:00 UTC.
function nextReading(now) { const d = new Date(now); d.setUTCHours(3, 0, 0, 0); if (d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1); return d.getTime(); }
// Five-digit groups that stay the same for a whole UTC day.
function dayGroups(day) {
  let x = 0; for (const ch of day) x = (x * 131 + ch.charCodeAt(0)) >>> 0;
  const out = []; for (let i = 0; i < 6; i++) { x = (x * 1103515245 + 12345) >>> 0; out.push(String(x % 100000).padStart(5, '0')); }
  out[5] = '00000';
  return out;
}

// ctx: { coin, snap, morse, interrupt, tapes, array, prelaunch, now }
function buildPosts(ctx) {
  const now = ctx.now || Date.now(), posts = [], coin = ctx.coin, sym = coin && coin.symbol ? '$' + coin.symbol : '';
  const day = new Date(now).toISOString().slice(0, 10);
  const add = (id, kind, title, text, link) => posts.push({ id, kind, title, text, link: link !== false });

  const pre = ctx.prelaunch;
  if (pre && pre.left > 0) {
    add('pre-' + pre.until + '-' + Math.floor(pre.left / 3600000), 'countdown', 'Pre-launch countdown',
      'The carrier returns in ' + hm(pre.left) + '.\n\n6.977 MHz has been quiet since 1977. Not for much longer.');
    add('golive-' + pre.until, 'go-live', 'Go-live (post at go-live time)',
      'The carrier is back.\nNIGHTJAR is on air.' + (coin ? '\n\n' + (sym ? sym + '\n' : '') + 'CA: ' + coin.mint : ''));
  }
  const toRead = nextReading(now) - now;
  add('tonight-' + day + '-' + Math.floor(toRead / 3600000), 'tonight', 'Tonight\u2019s broadcast',
    'NIGHTJAR reads in ' + hm(toRead) + '.\n03:00 UTC. 6.977 MHz.\n\nHave your pad ready.');
  if (ctx.morse && ctx.morse.text) {
    add('morse-' + ctx.morse.id, 'morse', 'Latest Morse message', 'Intercepted on 6.977 MHz, in Morse:\n\n' + toMorse(ctx.morse.text) + '\n\nDecode it.', false);
    add('morse-answer-' + ctx.morse.id, 'morse', 'Latest Morse message, decoded', 'Decoded from 6.977 MHz:\n\n' + ctx.morse.text);
  }
  if (ctx.interrupt && ctx.interrupt.text) {
    add('intr-' + ctx.interrupt.id, 'interruption', 'Latest interruption', 'NIGHTJAR cut into its own band:\n\n\u201C' + ctx.interrupt.text + '\u201D\n\n6.977 MHz');
  }
  const b = ctx.snap && ctx.snap.breach;
  if (coin && b && b.stage !== 'idle') {
    add('pad-' + b.firewalls + '-' + Math.floor(b.cipher / 5), 'pad', 'Decode progress',
      'The pad is ' + (+b.cipher).toFixed(1) + '% decoded.\n' + b.firewalls + ' of 4 pages read.' + (b.next ? '\nNext: ' + b.next.name + ', at ' + b.next.need + '.' : '') + (sym ? '\n\n' + sym : ''));
  }
  const g = dayGroups(day);
  add('groups-' + day, 'numbers', 'Tonight\u2019s number groups',
    'Copied on 6.977 MHz, 03:00 UTC:\n\n' + g.slice(0, 3).join(' ') + '\n' + g.slice(3).join(' ') + '\n\nIf you hold the pad, you know what it says.', false);
  const arr = ctx.array;
  if (arr && arr.founder) {
    if (arr.count) add('array-' + arr.count, 'array', 'The antenna array',
      'The NIGHTJAR array: ' + arr.count + (arr.count === 1 ? ' antenna' : ' antennas') + ' relaying to the founder.\nArray gain +' + (+arr.gainDb).toFixed(1) + ' dB.\n\nEvery coin launched on the pad raises a mast.');
    arr.antennas.slice().reverse().forEach((a) => add('antenna-' + a.mint, 'antenna', (a.symbol ? '$' + a.symbol : 'A new coin') + ' raised an antenna',
      (a.symbol ? '$' + a.symbol : 'A new coin') + ' raised an antenna.\nIt now relays to the founder on 6.977 MHz.\n\nThe array is at +' + (+arr.gainDb).toFixed(1) + ' dB.'));
  }
  if (coin) add('ca-' + coin.mint, 'contract', 'Contract address', (sym ? sym + ' on 6.977 MHz.\n\n' : '') + 'CA: ' + coin.mint);
  add('station', 'station', 'What NIGHTJAR is',
    '6.977 MHz.\nEvery night at 03:00 UTC since 1977, a station called NIGHTJAR reads five-digit numbers to no one.\n\nTonight it reads again.' + (sym ? '\n\n' + sym : ''));
  (ctx.tapes || []).forEach((t, i) => { if (t.long) return; add('tape-' + (i + 1), 'recording', 'Damaged recording, tape ' + String(i + 1).padStart(2, '0'),
    '[tape ' + String(i + 1).padStart(2, '0') + ', damaged]\n\n\u201C' + t.text + '\u201D\n\nRecovered from 6.977 MHz.', false); });
  return posts;
}

module.exports = { buildPosts, toMorse, dayGroups, nextReading };
