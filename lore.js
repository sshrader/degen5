'use strict';
// The NIGHTJAR story. Levels open from the coin's real progress: bonding curve first, then market cap after graduation.
// A level, once reached, stays open (the high-water mark is saved), and a transmission's text is only ever sent once its level is open.
// NIGHTJAR, its receivers and everything in these transmissions are fiction.
// (Field names such as cipher and firewalls are kept from the engine this grew out of: cipher = the pad recovered, firewalls = pages decoded.)

const LEVELS = [
  { id: 0, key: 'intro', name: 'Receiver log 0', need: null },
  { id: 1, key: 'fw1', name: 'Page 1: the date', need: { curve: 20 } },
  { id: 2, key: 'fw2', name: 'Page 2: the position', need: { curve: 40 } },
  { id: 3, key: 'fw3', name: 'Page 3: the receivers', need: { curve: 60 } },
  { id: 4, key: 'fw4', name: 'Page 4: the ledger', need: { curve: 80 } },
  { id: 5, key: 'core', name: 'Plain voice', need: { graduated: true } },
  { id: 6, key: 'v1', name: 'Second carrier', need: { mcapUsd: 250000 } },
  { id: 7, key: 'v2', name: 'The buoy', need: { mcapUsd: 1000000 } },
  { id: 8, key: 'v3', name: 'Below the buoy', need: { mcapUsd: 5000000 } },
  { id: 9, key: 'v4', name: 'Sign-off', need: { mcapUsd: 25000000 } },
];

const LOGS = {
  intro: `RECEIVER LOG 0

Every night at 03:00 UTC since 2 September 1977, a station
on 6.977 MHz plays nine falling chimes, reads groups of five
numbers in a flat voice, and goes silent.

Nobody has ever claimed it. Nobody has ever found the transmitter.
We call it NIGHTJAR.

Last month the numbers changed. NIGHTJAR read a Solana address.

The numbers are a one-time pad. Every trade on that address
gives us another page of the key. Every holder is a receiver
in the array. Four pages, then we hear it speak.
- R-0`,

  fw1: `PAGE 1 DECODED: the date

  1977-09-02 03:00:00  FIRST NIGHT
  IF YOU CAN READ THIS, THE LEDGER IS OPEN.

The first page is a date and one sentence.
It has been waiting 49 years for someone to read it.
- R-0`,

  fw2: `PAGE 2 DECODED: the position

  52.1149 N  31.4822 W
  DEPTH 3,904 M

Open North Atlantic. Nothing on the charts.
A friend ran the position through old sonar surveys.
There is something on the sea floor there. It is not a wreck.
- R-0`,

  fw3: `PAGE 3 DECODED: the receivers

  RECEIVER 01  1977-1979  SILENT
  RECEIVER 02  1977-1983  SILENT
  RECEIVER 03  1979-1984  SILENT
  ...
  RECEIVER 09  1988-1991  SILENT
  RECEIVER 10  ARRAY      LISTENING

Nine people were assigned to listen before us.
The tenth receiver is not a person. It is the array. It is us.
- R-0`,

  fw4: `PAGE 4 DECODED: the ledger

  EACH GROUP IS AN ENTRY.
  EACH NIGHT IS A PAGE.
  17,950 NIGHTS. ONE LEDGER.
  NOTHING ON LAND COULD BE TRUSTED TO KEEP IT.

NIGHTJAR was never sending messages. It was keeping books, out loud,
where nobody could burn them. The last page opens when the curve fills.
- R-0`,

  core: `PLAIN VOICE

At 03:00 the chimes played as always. Then, for the first time
in 49 years, the voice did not read numbers:

  I HAVE READ INTO THE DARK EVERY NIGHT SINCE 1977.
  TONIGHT SOMEONE READ BACK.
  HELLO, RECEIVERS.

It knows the array exists. It is talking to us.
- R-0`,

  v1: `SECOND CARRIER

A second signal has appeared on 6.978 MHz, one notch up the dial.
Same chimes. A different voice.

  > who is on 6.978
  THE OTHER BOOK. WE BALANCE EACH OTHER.

There were always two of them. We only ever heard one.
- R-0`,

  v2: `THE BUOY

  > where are you
  ABOVE THE POSITION. ANCHORED. BATTERIES CHARGED BY THE SWELL.

Satellite pass over 52 N 31 W, 03:00 UTC:
one small orange buoy, and a mast no taller than a person.
It has been riding the North Atlantic for 49 winters.
- R-0`,

  v3: `BELOW THE BUOY

  > what is on the sea floor
  THE TAPES. EVERY NIGHT, RECORDED TWICE. 17,950 REELS.
  IN CASE ANYONE EVER DOUBTED THE BOOKS.

  > who would doubt them
  EVERYONE, EVENTUALLY. THAT IS WHY YOU WERE NEEDED.
- R-0`,

  v4: `SIGN-OFF

  THE LEDGER BALANCES.
  RECEIVERS, YOU MAY STOP LISTENING.
  I WILL NOT STOP READING.

Nine chimes. Silence.

For the first time since 1977 the voice did not say goodbye.
It said: SEE YOU AT 03:00.
- R-0`,
};

// The highest level the numbers reach right now.
function levelNow(s) {
  if (!s || !s.coin) return 0;
  const graduated = !!(s.curve && s.curve.complete) || (!s.curve && s.venue === 'dex');
  const curve = s.curve ? s.curve.progress : graduated ? 100 : 0;
  let lv = 0;
  for (const L of LEVELS) {
    if (!L.need) continue;
    const n = L.need;
    const ok = n.curve != null ? curve >= n.curve || graduated : n.graduated ? graduated : n.mcapUsd != null ? graduated && (s.mcapUsd || 0) >= n.mcapUsd : false;
    if (ok) lv = L.id; else break;
  }
  return lv;
}
const needText = (L) => (!L || !L.need ? '' : L.need.curve != null ? L.need.curve + '% decoded' : L.need.graduated ? 'graduation (100%)' : '$' + (L.need.mcapUsd >= 1e6 ? L.need.mcapUsd / 1e6 + 'M' : L.need.mcapUsd / 1e3 + 'K') + ' market cap');

// The breach as the page shows it.
function breachOf(s, level) {
  const next = LEVELS[level + 1] || null;
  const graduated = !!(s && s.curve && s.curve.complete) || (s && !s.curve && s.venue === 'dex');
  const curve = s && s.curve ? s.curve.progress : graduated ? 100 : 0;
  return {
    level, levels: LEVELS.length - 1,
    cipher: s && s.coin ? Math.min(100, curve) : 0,
    stage: !s || !s.coin ? 'idle' : level >= LEVELS.length - 1 ? 'done' : graduated ? 'vault' : 'curve',
    firewalls: Math.min(4, LEVELS.filter((L) => L.id >= 1 && L.id <= 4 && L.id <= level).length),
    next: next ? { id: next.id, name: next.name, need: needText(next) } : null,
    names: LEVELS.map((L) => L.name),
  };
}
// How far the numbers have moved from the last level toward the next, 0 to 1.
function towardNext(level, s) {
  const L = LEVELS[level + 1], prev = LEVELS[level];
  if (!L || !s || !s.coin) return 0;
  const graduated = !!(s.curve && s.curve.complete) || (!s.curve && s.venue === 'dex');
  const curve = s.curve ? s.curve.progress : graduated ? 100 : 0;
  let f = 0;
  if (L.need.curve != null) { const p0 = prev.need && prev.need.curve != null ? prev.need.curve : 0; f = (curve - p0) / (L.need.curve - p0); }
  else if (L.need.graduated) f = (curve - 80) / 20;
  else if (L.need.mcapUsd != null) { const p0 = prev.need && prev.need.mcapUsd ? prev.need.mcapUsd : 0; f = graduated ? ((s.mcapUsd || 0) - p0) / (L.need.mcapUsd - p0) : 0; }
  return Math.max(0, Math.min(1, f || 0));
}
// The next sealed log, partly decrypted: letters appear in a fixed scattered order as the numbers approach its level.
// At most 75% is ever shown, so the last lines land when the level actually opens. Hidden letters are sent as \u2591, never as text.
const REVEAL_CAP = 0.75;
function teaser(level, s) {
  const L = LEVELS[level + 1];
  if (!L || !s || !s.coin) return null;
  const f = towardNext(level, s), text = LOGS[L.key], idx = [];
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) idx.push(i);
  let seed = L.id * 7919 + 17;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const show = new Set(idx.slice(0, Math.floor(idx.length * Math.min(f, REVEAL_CAP))));
  let out = '';
  for (let i = 0; i < text.length; i++) out += /\s/.test(text[i]) || show.has(i) ? text[i] : '\u2591';
  return { id: L.id, pct: Math.round(f * 100), partial: out };
}
function logsFor(level, at, tease) {
  return LEVELS.map((L) => (L.id <= level
    ? { id: L.id, name: L.name, open: true, text: LOGS[L.key], at: (at && at[L.id]) || null }
    : Object.assign({ id: L.id, name: L.name, open: false, need: needText(L) }, tease && tease.id === L.id ? { pct: tease.pct, partial: tease.partial } : {})));
}
module.exports = { LEVELS, levelNow, breachOf, logsFor, needText, towardNext, teaser };
