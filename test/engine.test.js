'use strict';
// Tests for the story engine: chapter hashes and unlocks, and fair events from a block hash.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const storyLib = require('../story');
const fair = require('../fairness');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eng-'));
const file = path.join(dir, 'ch.json');
fs.writeFileSync(file, JSON.stringify([
  { id: 'ch1', title: 'One', text: 'First.', unlock: { type: 'always' } },
  { id: 'ch2', title: 'Two', text: 'Second.', unlock: { type: 'launches', value: 3 } },
  { id: 'ch3', title: 'Three', text: 'Third.', unlock: { type: 'holders', value: 100 } },
]));

(async () => {
  // Hashes are sha256 of id \n title \n text, and sealed chapters show only the hash.
  const st = storyLib.makeStory({ file, stateFile: () => path.join(dir, 'state.json') });
  const want = crypto.createHash('sha256').update('ch2\nTwo\nSecond.').digest('hex');
  let l = st.list({ launches: 1, holders: 0 });
  assert.strictEqual(l[1].hash, want);
  assert.strictEqual(l[0].open, true); assert.strictEqual(l[0].text, 'First.');
  assert.strictEqual(l[1].open, false); assert.strictEqual(l[1].text, null); assert.strictEqual(l[1].title, null);
  // A chapter opens at its milestone and stays open after the numbers fall back.
  l = st.list({ launches: 3, holders: 0 }); assert.strictEqual(l[1].open, true); assert.strictEqual(l[1].text, 'Second.');
  l = st.list({ launches: 0, holders: 0 }); assert.strictEqual(l[1].open, true);
  assert.strictEqual(l[2].open, false);
  // The memo line names the brand, chapter and hash.
  assert.strictEqual(st.memoText('X', st.chapters[1]), 'X chapter ch2 sha256:' + want);
  assert.ok(st.setMemo('ch2', 'sig')); assert.strictEqual(st.list()[1].memo, 'sig'); assert.ok(!st.setMemo('nope', 'sig'));
  // CHAPTERS_OPEN-style forcing opens the first n.
  const st2 = storyLib.makeStory({ file, stateFile: path.join(dir, 's2.json'), forced: () => 3 });
  assert.ok(st2.list({}).every((c) => c.open));
  console.log('story ok');

  // Events: scheduled for a future slot with a frozen node list, resolved from the first block at or after it.
  const nodes = [{ mint: 'A'.repeat(32), symbol: 'AAA' }, { mint: 'B'.repeat(32), symbol: 'BBB' }, { mint: 'C'.repeat(32), symbol: 'CCC' }];
  let slot = 1000;
  const rpc = async (m, p) => {
    if (m === 'getSlot') return slot;
    if (m === 'getBlocks') return [p[0] + 2, p[0] + 3]; // the target slot itself was skipped
    if (m === 'getBlock') return { blockhash: 'HASH' + p[0] };
    throw new Error(m);
  };
  const ev = fair.makeEvents({ rpc, file: () => path.join(dir, 'ev.json'), kinds: ['raid', 'surge'], everyMs: 0, leadSlots: 300, nodes: () => nodes, quiet: true });
  await ev.tick();
  let list = ev.list();
  assert.strictEqual(list.length, 1); assert.strictEqual(list[0].state, 'pending'); assert.strictEqual(list[0].targetSlot, 1300); assert.strictEqual(list[0].kind, 'raid');
  assert.strictEqual(list[0].nodes.length, 3);
  slot = 1320; await ev.tick(); assert.strictEqual(ev.list()[0].state, 'pending'); // not confirmed deep enough yet
  slot = 1400; await ev.tick();
  list = ev.list();
  const e = list.find((x) => x.id === 'E0001');
  assert.strictEqual(e.state, 'resolved'); assert.strictEqual(e.blockSlot, 1302); assert.strictEqual(e.blockhash, 'HASH1302');
  const seed = crypto.createHash('sha256').update('HASH1302:E0001').digest('hex');
  assert.strictEqual(e.seed, seed);
  assert.strictEqual(e.index, Number(BigInt('0x' + seed.slice(0, 12)) % 3n));
  assert.deepStrictEqual(e.hit, nodes[e.index]);
  // The next event was scheduled once the first resolved, and kinds rotate.
  assert.strictEqual(list[0].id, 'E0002'); assert.strictEqual(list[0].kind, 'surge');
  assert.strictEqual(ev.resolvedCount(), 1);
  // No coins, no event.
  const ev2 = fair.makeEvents({ rpc, file: () => path.join(dir, 'ev2.json'), kinds: ['x'], everyMs: 0, leadSlots: 10, nodes: () => [], quiet: true });
  await ev2.tick(); assert.strictEqual(ev2.list().length, 0);
  console.log('events ok');
})().catch((e) => { console.error(e); process.exit(1); });

// WITNESS conduct records (only on branches that have conduct.js).
if (fs.existsSync(path.join(__dirname, '..', 'conduct.js'))) (async () => {
  const cl = require('../conduct');
  const cd = cl.makeConduct({ file: () => path.join(dir, 'conduct.json') });
  const M = 'M'.repeat(32), base = { mintRevoked: true, freezeRevoked: true, top10Pct: 20 };
  cd.update([{ mint: M, symbol: 'X', safety: Object.assign({ devPct: 8, launchHeldPct: 30 }, base) }]);
  assert.strictEqual(cd.read().coins[M].peakDev, 8);
  // The creator sells a quarter, then more than half: one alert per 25% step, never removed.
  cd.update([{ mint: M, symbol: 'X', safety: Object.assign({ devPct: 5.9, launchHeldPct: 30 }, base) }]);
  assert.strictEqual(cd.read().alerts.filter((a) => a.kind === 'devsell').length, 1);
  cd.update([{ mint: M, symbol: 'X', safety: Object.assign({ devPct: 3, launchHeldPct: 10 }, base) }]);
  let d = cd.read();
  assert.strictEqual(d.alerts.filter((a) => a.kind === 'devsell').length, 2);
  assert.strictEqual(d.alerts.filter((a) => a.kind === 'bundlesell').length, 1);
  cd.update([{ mint: M, symbol: 'X', safety: Object.assign({ devPct: 8, launchHeldPct: 30 }, base) }]);
  assert.strictEqual(cd.read().alerts.filter((a) => a.kind === 'devsell').length, 2);
  // Flags and grades follow the published rules.
  const f = cl.flagsOf({ mintRevoked: false, freezeRevoked: true, launchHeldPct: 25, devPct: 2, top10Pct: 10 }, { peakDev: 2 });
  assert.deepStrictEqual(f.map((x) => x.k), ['mint', 'bundle']);
  assert.strictEqual(cl.gradeOf(f, null), 'warning'); assert.strictEqual(cl.gradeOf([f[0]], null), 'watch'); assert.strictEqual(cl.gradeOf([], null), 'clean');
  assert.strictEqual(cl.gradeOf([], { state: 'broken' }), 'broken');
  // A pledge: one per coin, broken when the holding falls below the floor before the end date.
  const P = 'P'.repeat(32);
  cd.update([{ mint: P, symbol: 'P', safety: Object.assign({ devPct: 10, launchHeldPct: 0 }, base) }]);
  assert.ok(cd.addPledge(P, { symbol: 'P', wallet: 'w', maxSellPct: 20, days: 7, until: Date.now() + 7 * 86400000, message: 'm', signature: 's' }));
  assert.ok(!cd.addPledge(P, { maxSellPct: 100 }));
  assert.strictEqual(cd.read().pledges[P].startDev, 10);
  cd.update([{ mint: P, symbol: 'P', safety: Object.assign({ devPct: 8.5, launchHeldPct: 0 }, base) }]);
  assert.strictEqual(cd.read().pledges[P].state, 'active');
  cd.update([{ mint: P, symbol: 'P', safety: Object.assign({ devPct: 7.5, launchHeldPct: 0 }, base) }]);
  d = cd.read(); assert.strictEqual(d.pledges[P].state, 'broken'); assert.ok(d.alerts.some((a) => a.kind === 'broken' && a.mint === P));
  cd.update([{ mint: P, symbol: 'P', safety: Object.assign({ devPct: 10, launchHeldPct: 0 }, base) }]);
  assert.strictEqual(cd.read().pledges[P].state, 'broken');
  // A pledge that reaches its end date is kept.
  const K = 'K'.repeat(32);
  cd.update([{ mint: K, symbol: 'K', safety: Object.assign({ devPct: 5, launchHeldPct: 0 }, base) }]);
  cd.addPledge(K, { symbol: 'K', wallet: 'w', maxSellPct: 0, days: 1, until: Date.now() - 1, message: 'm', signature: 's' });
  cd.update([{ mint: K, symbol: 'K', safety: Object.assign({ devPct: 5, launchHeldPct: 0 }, base) }]);
  assert.strictEqual(cd.read().pledges[K].state, 'kept');
  // The pledge message names the coin, the terms and the nonce.
  const msg = cd.pledgeText('h', P, 'P', 20, 7, 'n1');
  assert.ok(/at most 20% of my holding in the next 7 days/.test(msg) && msg.includes(P) && msg.includes('Nonce: n1'));
  console.log('conduct ok');
})().catch((e) => { console.error(e); process.exit(1); });
