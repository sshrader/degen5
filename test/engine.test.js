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
