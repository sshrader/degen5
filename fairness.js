'use strict';
// Fair random events. Each event is announced before its seed exists: it names a future Solana slot and freezes the
// list of nodes it can land on. Once that slot has passed, the seed is the hash of the first block at or after it,
// and the node is picked from the seed:
//   seed  = sha256(blockhash + ":" + eventId)          (hex)
//   index = first 12 hex digits of seed, as a number, mod the number of nodes
// Nobody, the operator included, knows a block hash before the block is made, so nobody can choose where an event
// lands. Anyone can redo the sum from the block hash (on any explorer) and the frozen node list (/verify).
const fs = require('fs');
const crypto = require('crypto');

const seedOf = (blockhash, id) => crypto.createHash('sha256').update(blockhash + ':' + id, 'utf8').digest('hex');
const pickOf = (seed, n) => (n > 0 ? Number(BigInt('0x' + seed.slice(0, 12)) % BigInt(n)) : -1);

function makeEvents({ rpc, file, kinds, everyMs, leadSlots, nodes, quiet }) {
  const read = () => { try { const d = JSON.parse(fs.readFileSync(file(), 'utf8')); return { list: d.list || [], n: d.n || 0 }; } catch (e) { return { list: [], n: 0 }; } };
  const write = (d) => { const f = file(); fs.writeFileSync(f + '.tmp', JSON.stringify(d)); fs.renameSync(f + '.tmp', f); };
  let busy = false;

  async function schedule(d, slot) {
    const list = nodes();
    if (!list.length) return false;
    const n = d.n + 1, kind = kinds[(n - 1) % kinds.length];
    d.list.unshift({ id: 'E' + String(n).padStart(4, '0'), kind, targetSlot: slot + leadSlots, at: Date.now(), nodes: list.map((x) => ({ mint: x.mint, symbol: x.symbol || '' })), state: 'pending' });
    d.n = n; d.list = d.list.slice(0, 60);
    return true;
  }
  async function resolve(e, slot) {
    if (slot < e.targetSlot + 40) return false; // wait until the target slot is well confirmed
    const blocks = await rpc('getBlocks', [e.targetSlot, e.targetSlot + 100]);
    if (!Array.isArray(blocks) || !blocks.length) return false;
    const bs = blocks[0];
    const b = await rpc('getBlock', [bs, { transactionDetails: 'none', rewards: false, maxSupportedTransactionVersion: 0 }]);
    if (!b || !b.blockhash) return false;
    const seed = seedOf(b.blockhash, e.id), idx = pickOf(seed, e.nodes.length);
    Object.assign(e, { state: 'resolved', blockSlot: bs, blockhash: b.blockhash, seed, index: idx, hit: e.nodes[idx] || null, resolvedAt: Date.now() });
    return true;
  }
  // Called while someone is watching. Resolves any due event and schedules the next one.
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const d = read();
      const slot = await rpc('getSlot', [{ commitment: 'confirmed' }]);
      if (typeof slot !== 'number') return;
      let changed = false;
      for (const e of d.list) if (e.state === 'pending') changed = (await resolve(e, slot)) || changed;
      const last = d.list[0];
      if (!d.list.some((e) => e.state === 'pending') && (!last || Date.now() - last.at >= everyMs)) changed = (await schedule(d, slot)) || changed;
      if (changed) write(d);
    } catch (e) { if (!quiet) console.error('events:', e.message); } finally { busy = false; }
  }
  const list = () => read().list;
  const resolvedCount = () => read().list.filter((e) => e.state === 'resolved').length;
  return { tick, list, resolvedCount, _schedule: schedule, _resolve: resolve };
}

module.exports = { makeEvents, seedOf, pickOf };
