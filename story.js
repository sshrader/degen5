'use strict';
// The pre-written story. Every chapter is written before launch, and its SHA-256 hash is public from day one
// (/api/chapters), so the admin can post the hashes on-chain with the Memo program (/admin, "Story commitments").
// A chapter's text is only sent once its milestone is reached. Anyone can then hash the text and check it against the
// hash that was public, and posted on-chain, before it opened.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// What gets hashed: the chapter's id, title and text, joined by newlines, as UTF-8.
const canonical = (ch) => ch.id + '\n' + ch.title + '\n' + ch.text;
const hashOf = (ch) => crypto.createHash('sha256').update(canonical(ch), 'utf8').digest('hex');

function load(file) {
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new Error('chapters file must be a list');
  return list.map((c, i) => ({ id: String(c.id || 'ch' + (i + 1)), title: String(c.title || ''), text: String(c.text || ''), unlock: c.unlock || { type: 'always' }, hint: c.hint || '' }));
}

// Milestones are read from the pad's live numbers: m = { launches, holders, graduated, progress, trades, events }.
function reached(unlock, m) {
  const v = Number(unlock.value) || 0;
  switch (unlock.type) {
    case 'always': return true;
    case 'launches': return (m.launches || 0) >= v;
    case 'holders': return (m.holders || 0) >= v;
    case 'graduated': return (m.graduated || 0) >= v;
    case 'progress': return (m.progress || 0) >= v; // the founder's bonding curve, 0 to 100
    case 'trades': return (m.trades || 0) >= v;
    case 'events': return (m.events || 0) >= v;
    default: return false;
  }
}
const describe = (u) => ({ always: 'open from the start', launches: u.value + ' coins launched on the pad', holders: u.value + ' holders across the pad', graduated: u.value + ' coins graduated', progress: 'founder curve at ' + u.value + '%', trades: u.value + ' trades seen', events: u.value + ' events resolved' }[u.type] || 'sealed');

function makeStory({ file, stateFile, forced }) {
  const chapters = load(file);
  chapters.forEach((c) => { c.hash = hashOf(c); });
  const sf = () => (typeof stateFile === 'function' ? stateFile() : stateFile);
  const readState = () => { try { const d = JSON.parse(fs.readFileSync(sf(), 'utf8')); return { opened: d.opened || {}, memo: d.memo || {} }; } catch (e) { return { opened: {}, memo: {} }; } };
  const writeState = (s) => { fs.writeFileSync(sf() + '.tmp', JSON.stringify(s)); fs.renameSync(sf() + '.tmp', sf()); };

  // Opens every chapter whose milestone is reached. Once open, a chapter stays open.
  function update(m) {
    const s = readState(); let changed = false;
    const n = forced ? forced() : 0;
    chapters.forEach((c, i) => {
      if (!s.opened[c.id] && (reached(c.unlock, m) || i < n)) { s.opened[c.id] = Date.now(); changed = true; }
    });
    if (changed) writeState(s);
    return s;
  }
  function list(m) {
    const s = m ? update(m) : readState();
    return chapters.map((c, i) => {
      const open = !!s.opened[c.id];
      return { n: i + 1, id: c.id, title: open ? c.title : null, hash: c.hash, open, openedAt: s.opened[c.id] || null, text: open ? c.text : null,
        needs: describe(c.unlock), hint: c.hint || null, memo: s.memo[c.id] || null };
    });
  }
  // The line posted on-chain for one chapter, and where its proof transaction is recorded once the admin has sent it.
  const memoText = (brand, c) => brand + ' chapter ' + c.id + ' sha256:' + c.hash;
  function setMemo(id, sig) {
    if (!chapters.some((c) => c.id === id)) return false;
    const s = readState(); s.memo[id] = sig; writeState(s); return true;
  }
  return { chapters, update, list, memoText, setMemo, hashOf, canonical };
}

module.exports = { makeStory, hashOf, canonical, reached };
