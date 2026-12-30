'use strict';
// Server tests against a fake chain. No packages needed.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

let failed = 0;
function check(label, ok, extra) { console.log((ok ? 'PASS ' : 'FAIL ') + label + (ok ? '' : ' ' + (extra || ''))); if (!ok) failed++; }

(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-'));
  process.env.LAUNCH_RETRY_MS = '5';
  process.env.CAMPAIGN_TICK_MS = '150';
  const ADMIN = 'a'.repeat(32);
  const chain = require('../chain.js');
  const wallet = () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { address: chain.b58encode(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)), sign: (m) => crypto.sign(null, Buffer.from(m), privateKey).toString('base64') };
  };
  const txs = {};
  const rpc = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c));
    req.on('end', () => { const j = JSON.parse(b); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: j.method === 'getTransaction' ? txs[j.params[0]] || null : 42 })); });
  });
  await new Promise((ok) => rpc.listen(0, '127.0.0.1', ok));
  process.env.DEVNET_RPC_URL = 'http://127.0.0.1:' + rpc.address().port;

  const server = require('../server.js');
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = async (p, body, opts = {}) => {
    const h = { 'Content-Type': 'application/json' };
    if (opts.admin !== false) h['X-Admin-Token'] = opts.admin || ADMIN;
    if (opts.session) h['X-Launch-Session'] = opts.session;
    const r = await fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const pub = async () => (await fetch(base + '/api/state')).json();

  // Off until ADMIN_TOKEN is set.
  check('the launcher is off without ADMIN_TOKEN', (await post('/api/admin/state', {})).status === 503);
  process.env.ADMIN_TOKEN = ADMIN;
  check('a wrong token is refused', (await post('/api/admin/state', {}, { admin: 'b'.repeat(32) })).status === 401);
  check('no token is refused', (await post('/api/admin/challenge', { wallet: wallet().address }, { admin: false })).status === 401);
  const st = (await post('/api/admin/state', {})).json;
  check('the right token opens admin state on devnet', st.cluster === 'devnet' && st.program === chain.PROGRAMS.devnet && Array.isArray(st.rows));
  check('admin state does not leak the RPC address', !JSON.stringify(st).includes(String(rpc.address().port)));

  // The RPC proxy: admin only when public launches are off; open (rate limited) to visitors while they are on.
  process.env.PUBLIC_LAUNCH = 'off';
  check('with PUBLIC_LAUNCH=off the RPC proxy refuses the public', (await post('/api/rpc/devnet', { method: 'getBalance', params: [] }, { admin: false })).status === 401);
  check('with PUBLIC_LAUNCH=off the public launcher is off', (await post('/api/launch/state', {}, { admin: false })).status === 503);
  delete process.env.PUBLIC_LAUNCH;
  const pubRpc = await post('/api/rpc/devnet', { method: 'getBalance', params: ['x'] }, { admin: false });
  check('visitors can reach the RPC proxy for a launch', pubRpc.status === 200 && pubRpc.json.result === 42);
  check('visitors still cannot call other RPC methods', (await post('/api/rpc/devnet', { method: 'getProgramAccounts' }, { admin: false })).status === 400);
  const via = await post('/api/rpc/devnet', { jsonrpc: '2.0', id: 7, method: 'getBalance', params: ['x'] });
  check('the RPC proxy forwards for the admin', via.status === 200 && via.json.result === 42, JSON.stringify(via.json));
  check('an unlisted RPC method is refused', (await post('/api/rpc/devnet', { method: 'getProgramAccounts' })).status === 400);

  const empty = await pub();
  check('public state has no coin yet', empty.coin === null && empty.cluster === 'devnet');

  // The launch flow.
  const me = wallet();
  const ch = (await post('/api/admin/challenge', { wallet: me.address })).json;
  const forged = await post('/api/admin/reserve', { wallet: me.address, nonce: ch.nonce, signature: wallet().sign(ch.message) });
  check('a signature from another wallet is refused', forged.status === 401);
  const ch2 = (await post('/api/admin/challenge', { wallet: me.address })).json;
  const rs = await post('/api/admin/reserve', { wallet: me.address, nonce: ch2.nonce, signature: me.sign(ch2.message) });
  check('the signed wallet gets a session', rs.status === 200 && !!rs.json.token);
  const session = rs.json.token;
  check('a session alone, without the admin token, is refused', (await post('/api/admin/metadata', {}, { admin: false, session })).status === 401);

  const png = Buffer.alloc(200); Buffer.from('89504e470d0a1a0a', 'hex').copy(png); png.writeUInt32BE(128, 16); png.writeUInt32BE(128, 20);
  const logo = 'data:image/png;base64,' + png.toString('base64');
  const a = await post('/api/admin/metadata', { logo, name: 'Quantum Breach', symbol: 'BREACH' }, { session });
  check('the coin details are saved', a.status === 201 && !!a.json.id, JSON.stringify(a.json));
  check('a second coin in the same session is refused', (await post('/api/admin/metadata', { logo, name: 'Other', symbol: 'OTH' }, { session })).status === 409);
  const meta = await (await fetch(base + '/metadata/' + a.json.id + '.json')).json();
  check('metadata is served publicly', meta.symbol === 'BREACH');

  const fakeTx = (mint, uri, opts = {}) => {
    const program = chain.PROGRAMS.devnet;
    const keys = [opts.payer || me.address, mint, program, chain.poolFor(mint, program), opts.platform || st.platformId];
    return { meta: { err: opts.err || null }, transaction: { message: { header: { numRequiredSignatures: 2 }, accountKeys: keys, instructions: [{ programIdIndex: 2, data: chain.b58encode(Buffer.concat([Buffer.from([1, 2, 3]), Buffer.from(uri)])) }] } } };
  };
  const sigOf = () => chain.b58encode(crypto.randomBytes(64));
  const launch = async (opts, uri) => { const mint = wallet().address, signature = sigOf(); txs[signature] = fakeTx(mint, uri || a.json.uri, opts); return { mint, res: await post('/api/admin/launched', { id: a.json.id, mint, signature }, { session }) }; };
  check('another platform is refused', (await launch({ platform: wallet().address })).res.status === 422);
  check('another wallet\'s transaction is refused', (await launch({ payer: wallet().address })).res.status === 422);
  check('a failed transaction is refused', (await launch({ err: { x: 1 } })).res.status === 422);
  check('different metadata is refused', (await launch({}, 'https://example.com/other.json')).res.status === 422);
  const la = await launch();
  check('a real launch is listed', la.res.status === 200, JSON.stringify(la.res.json));
  check('the session ends after the launch', (await post('/api/admin/metadata', { logo, name: 'X', symbol: 'X' }, { session })).status === 401);

  const after = await pub();
  check('the terminal shows the newest coin', after.coin && after.coin.mint === la.mint && after.coin.symbol === 'BREACH' && after.venue === 'launchlab', JSON.stringify(after));
  const ca = wallet().address;
  process.env.TOKEN_CA = ca; process.env.TOKEN_SYMBOL = '$MTRX';
  const pinned = await pub();
  check('TOKEN_CA takes over', pinned.coin.mint === ca && pinned.coin.symbol === 'MTRX', JSON.stringify(pinned));
  delete process.env.TOKEN_CA; delete process.env.TOKEN_SYMBOL;

  // pump.fun: listed only with the platform's fee share in it.
  const platform = wallet();
  process.env.PLATFORM_WALLET = platform.address;
  const ch3 = (await post('/api/admin/challenge', { wallet: me.address })).json;
  const s2 = (await post('/api/admin/reserve', { wallet: me.address, nonce: ch3.nonce, signature: me.sign(ch3.message) })).json.token;
  const p1 = await post('/api/admin/metadata', { logo, name: 'Pumped', symbol: 'PMP' }, { session: s2 });
  const pumpTx = (mint, shares) => {
    const keys = [me.address, mint, chain.PUMP, chain.curveFor(mint), chain.PUMP_FEES];
    const ixs = [{ programIdIndex: 2, data: chain.b58encode(Buffer.concat([Buffer.from([214, 144, 76, 236, 95, 139, 49, 180]), Buffer.from(p1.json.uri)])) }];
    if (shares) {
      const parts = shares.map(([who, bps]) => { const x = Buffer.alloc(34); chain.b58decode(who).copy(x); x.writeUInt16LE(bps, 32); return x; });
      ixs.push({ programIdIndex: 4, data: chain.b58encode(Buffer.concat([Buffer.from([111, 251, 49, 6, 78, 78, 106, 18]), Buffer.from([shares.length, 0, 0, 0]), ...parts])) });
    }
    return { meta: { err: null }, transaction: { message: { header: { numRequiredSignatures: 2 }, accountKeys: keys, instructions: ixs } } };
  };
  const pumpLaunch = async (shares) => { const mint = wallet().address, signature = sigOf(); txs[signature] = pumpTx(mint, shares); return { mint, res: await post('/api/admin/launched', { id: p1.json.id, mint, signature }, { session: s2 }) }; };
  check('a pump.fun launch without the share is refused', (await pumpLaunch(null)).res.status === 422);
  check('a share to another wallet is refused', (await pumpLaunch([[me.address, 9900], [wallet().address, 100]])).res.status === 422);
  const pl = await pumpLaunch([[me.address, 9900], [platform.address, 100]]);
  check('a pump.fun launch with the share is listed', pl.res.status === 200, JSON.stringify(pl.res.json));
  const rows = (await post('/api/admin/state', {})).json.rows;
  check('admin sees both coins, newest first', rows.length === 2 && rows[0].mint === pl.mint && rows[0].shareBps === 100);
  check('the first coin stays the founder', (await pub()).coin.mint === rows[1].mint);
  const arr = (await (await fetch(base + '/api/live')).json()).array;
  check('the next coin raises antenna A-01', arr && arr.founder.mint === rows[1].mint && arr.antennas.length === 1 && arr.antennas[0].id === 'A-01' && arr.antennas[0].mint === pl.mint && arr.gainDb > 0, JSON.stringify(arr));
  process.env.FOUNDER_WALLET = wallet().address;
  check('FOUNDER_WALLET with no coin yet: no founder, no antennas', (await (await fetch(base + '/api/live')).json()).array.founder === null);
  process.env.FOUNDER_WALLET = rows[0].dev;
  const fw = (await (await fetch(base + '/api/live')).json()).array;
  check('FOUNDER_WALLET: its first coin is the founder, later coins are antennas', fw.founder.mint === rows[1].mint && fw.antennas.length === 1 && fw.antennas[0].mint === rows[0].mint && (await pub()).coin.mint === rows[1].mint, JSON.stringify(fw));
  delete process.env.FOUNDER_WALLET;
  process.env.ANTENNAS = 'off';
  check('ANTENNAS=off hides the array', (await (await fetch(base + '/api/live')).json()).array === null);
  delete process.env.ANTENNAS;
  delete process.env.PLATFORM_WALLET;

  check('a coin can be taken off the list', (await post('/api/admin/remove', { id: rows[0].id })).status === 200 && (await pub()).coin.mint === la.mint);

  // Pinata: with PINATA_JWT the image and metadata are pinned as public IPFS files and the coin's uri points there.
  const pins = [];
  let pinFail = false;
  const pinata = http.createServer(async (rq, rs) => {
    const body = await new Response(rq, { headers: { 'content-type': rq.headers['content-type'] } }).formData().catch(() => null);
    pins.push({ auth: rq.headers.authorization, network: body && body.get('network'), size: body && body.get('file') ? body.get('file').size : 0 });
    rs.setHeader('Content-Type', 'application/json');
    if (pinFail) { rs.statusCode = 403; return rs.end('{"error":"no"}'); }
    rs.end(JSON.stringify({ data: { cid: 'bafkrei' + String(pins.length).padStart(52, 'a') } }));
  }).listen(0);
  await new Promise((ok) => pinata.once('listening', ok));
  process.env.PINATA_JWT = 'test-jwt'; process.env.PINATA_UPLOAD_URL = 'http://127.0.0.1:' + pinata.address().port + '/v3/files';
  const newSession = async () => { const c = (await post('/api/admin/challenge', { wallet: me.address })).json; return (await post('/api/admin/reserve', { wallet: me.address, nonce: c.nonce, signature: me.sign(c.message) })).json.token; };
  const s3 = await newSession();
  const ip = await post('/api/admin/metadata', { logo, name: 'Pinned', symbol: 'PIN' }, { session: s3 });
  check('with PINATA_JWT the metadata uri is on IPFS', ip.status === 201 && ip.json.ipfs === true && ip.json.uri === 'https://ipfs.io/ipfs/bafkrei' + '2'.padStart(52, 'a'), JSON.stringify(ip.json));
  check('the image is pinned first and named in the metadata', ip.json.image === 'https://ipfs.io/ipfs/bafkrei' + '1'.padStart(52, 'a'));
  check('pins are public and sent with the key', pins.length === 2 && pins.every((x) => x.network === 'public' && x.auth === 'Bearer test-jwt' && x.size > 50));
  await post('/api/admin/release', {}, { session: s3 });
  process.env.PINATA_GATEWAY = 'https://mf7.mypinata.cloud/';
  const s4 = await newSession();
  const gw = await post('/api/admin/metadata', { logo, name: 'Gate', symbol: 'GATE' }, { session: s4 });
  check('PINATA_GATEWAY sets the IPFS host', gw.json.uri.startsWith('https://mf7.mypinata.cloud/ipfs/'), JSON.stringify(gw.json));
  await post('/api/admin/release', {}, { session: s4 });
  pinFail = true;
  const s5 = await newSession();
  const bad = await post('/api/admin/metadata', { logo, name: 'Fail', symbol: 'FAIL' }, { session: s5 });
  check('a refused Pinata key stops the launch with a clear error', bad.status === 502 && /PINATA_JWT/.test(bad.json.error), JSON.stringify(bad.json));
  await post('/api/admin/release', {}, { session: s5 });
  delete process.env.PINATA_JWT; delete process.env.PINATA_UPLOAD_URL; delete process.env.PINATA_GATEWAY; pinata.close();

  // Public launches from /launch: no admin token, their own list, and they never take over the NIGHTJAR coin.
  const before = (await pub()).coin;
  const ps = (await post('/api/launch/state', {}, { admin: false })).json;
  check('the public launcher shares the platform settings', ps.program === chain.PROGRAMS.devnet && ps.platformId === st.platformId && !JSON.stringify(ps).includes(String(rpc.address().port)));
  const vis = wallet();
  const pch = (await post('/api/launch/challenge', { wallet: vis.address }, { admin: false })).json;
  const prs = await post('/api/launch/reserve', { wallet: vis.address, nonce: pch.nonce, signature: vis.sign(pch.message) }, { admin: false });
  check('a visitor gets a launch session without the admin token', prs.status === 200 && !!prs.json.token);
  const psess = prs.json.token;
  check('a visitor session does not open admin calls', (await post('/api/admin/metadata', { logo, name: 'Sneaky', symbol: 'SNK' }, { admin: false, session: psess })).status === 401);
  check('a look-alike of the site coin is refused', (await post('/api/launch/metadata', { logo, name: 'Nightjar Two', symbol: 'NJX' }, { admin: false, session: psess })).status === 400);
  check('the site ticker is refused', (await post('/api/launch/metadata', { logo, name: 'Other', symbol: 'NIGHTJAR' }, { admin: false, session: psess })).status === 400);
  const pm = await post('/api/launch/metadata', { logo, name: 'Visitor Coin', symbol: 'VIS' }, { admin: false, session: psess });
  check('a visitor coin gets metadata', pm.status === 201, JSON.stringify(pm.json));
  const pmeta = await (await fetch(base + '/metadata/' + pm.json.id + '.json')).json();
  check('a visitor coin does not point at this site', pmeta.symbol === 'VIS' && !pmeta.external_url);
  const pmint = wallet().address, psig = sigOf();
  txs[psig] = fakeTx(pmint, pm.json.uri, { payer: vis.address });
  const pl2 = await post('/api/launch/launched', { id: pm.json.id, mint: pmint, signature: psig }, { admin: false, session: psess });
  check('a visitor launch is confirmed', pl2.status === 200, JSON.stringify(pl2.json));
  const rec = await (await fetch(base + '/api/launch/recent')).json();
  check('it shows in recent launches', rec.rows.length === 1 && rec.rows[0].mint === pmint && rec.rows[0].symbol === 'VIS');
  check('a visitor launch does not take over the NIGHTJAR coin', JSON.stringify((await pub()).coin) === JSON.stringify(before));
  check('admin does not list visitor coins', !(await post('/api/admin/state', {})).json.rows.some((r) => r.mint === pmint));
  check('the launch page is served', (await fetch(base + '/launch')).status === 200);

  // The signal stream pings open receivers the moment the admin sends something.
  const ac = new AbortController(), sr = await fetch(base + '/api/stream', { signal: ac.signal });
  check('the signal stream is an event stream', sr.status === 200 && /text\/event-stream/.test(sr.headers.get('content-type')));
  const reader = sr.body.getReader(), got = (async () => { let txt = ''; for (let i = 0; i < 10; i++) { const { value, done } = await reader.read(); if (done) break; txt += new TextDecoder().decode(value); if (txt.includes('event: signal')) return txt; } return txt; })();
  await post('/api/admin/morse', { text: 'PING' });
  const streamed = await Promise.race([got, new Promise((ok) => setTimeout(() => ok('timeout'), 3000))]);
  check('a Morse message pings the stream at once', streamed.includes('event: signal') && streamed.includes('"kind":"morse"'), streamed);
  ac.abort();
  await post('/api/admin/morse', { text: '' });

  // Morse: the admin keys a message; every receiver gets it in /api/live; bad characters are refused; it can be cleared.
  check('morse needs the admin token', (await post('/api/admin/morse', { text: 'HELLO' }, { admin: false })).status === 401);
  check('morse refuses characters it cannot key', (await post('/api/admin/morse', { text: 'hi <b>' })).status === 400);
  check('morse refuses long messages', (await post('/api/admin/morse', { text: 'A'.repeat(121) })).status === 400);
  const m1 = await post('/api/admin/morse', { text: '  the ledger   is open  ' });
  check('morse is saved upper case and tidied', m1.status === 200 && m1.json.text === 'THE LEDGER IS OPEN', JSON.stringify(m1.json));
  const mlv = await (await fetch(base + '/api/live')).json();
  check('every receiver gets the message in /api/live', mlv.morse && mlv.morse.text === 'THE LEDGER IS OPEN' && mlv.morse.id === m1.json.id);
  check('a new message gets a new id', (await post('/api/admin/morse', { text: 'SEE YOU AT 03:00' })).json.id > m1.json.id);
  check('admin state shows what is on air', (await post('/api/admin/state', {})).json.morse.text === 'SEE YOU AT 03:00');
  check('morse can be cleared', (await post('/api/admin/morse', { text: '' })).json.cleared === true && (await (await fetch(base + '/api/live')).json()).morse === null);

  // ADMIN_OPEN: any non-empty password gets in; an empty one still does not; removing it locks /admin again.
  process.env.ADMIN_OPEN = '1';
  check('with ADMIN_OPEN any password opens admin', (await post('/api/admin/state', {}, { admin: 'anything' })).status === 200);
  check('with ADMIN_OPEN an empty password still does not', (await post('/api/admin/state', {}, { admin: false })).status === 401);
  delete process.env.ADMIN_OPEN;
  check('without ADMIN_OPEN a wrong password is refused again', (await post('/api/admin/state', {}, { admin: 'anything' })).status === 401);

  // Interruptions from the admin, and the feature switches every receiver reads.
  check('an interruption needs the admin token', (await post('/api/admin/interrupt', { text: 'HI' }, { admin: false })).status === 401);
  check('an interruption refuses markup', (await post('/api/admin/interrupt', { text: 'hi <script>' })).status === 400);
  const i1 = await post('/api/admin/interrupt', { text: 'the buoy   has moved' });
  check('an interruption is saved upper case', i1.status === 200 && i1.json.text === 'THE BUOY HAS MOVED' && i1.json.id > 0);
  const il = await (await fetch(base + "/api/live")).json();
  check('every receiver gets the interruption and the switches', il.interrupt && il.interrupt.id === i1.json.id && il.features && il.features.clips === true && il.features.autoInterrupts === true);
  process.env.INTERRUPTS = 'off'; process.env.AUTO_INTERRUPTS = 'off'; process.env.CLIPS = 'off';
  const il2 = await (await fetch(base + '/api/live')).json();
  check('switches turn features off', il2.interrupt === null && il2.features.interrupts === false && il2.features.autoInterrupts === false && il2.features.clips === false);
  delete process.env.INTERRUPTS; delete process.env.AUTO_INTERRUPTS; delete process.env.CLIPS;
  check('an interruption can be cleared', (await post('/api/admin/interrupt', { text: '' })).json.cleared === true);
  check('serves /interrupt.js and /clip.js', (await fetch(base + '/interrupt.js')).status === 200 && (await fetch(base + '/clip.js')).status === 200);

  // Frequency cards: in range only.
  const fq = await fetch(base + '/og/freq/6997/neo.png');
  check('a frequency card is a PNG', fq.status === 200 && fq.headers.get('content-type') === 'image/png');
  check('a frequency off the band is refused', (await fetch(base + '/og/freq/9000/neo.png')).status === 404);
  check('the frequency share page names it', (await (await fetch(base + '/s/freq/6997/neo')).text()).includes('6.997 MHz'));
  const ln = await (await fetch(base + '/api/live?r=abcdef123456')).json();
  check('listening now counts open tabs', ln.listening >= 1);

  check('a codebreaker card names the night', (await (await fetch(base + '/s/code/18015/neo')).text()).includes('neo broke night 18,015'));

  check('broadcast now needs the admin token', (await post('/api/admin/broadcast', {}, { admin: false })).status === 401);
  const bn = await post('/api/admin/broadcast', {});
  check('broadcast now reaches every receiver', bn.status === 200 && (await (await fetch(base + '/api/live')).json()).bcastNow.id === bn.json.id);

  // Clearing an interruption never resets its id, or receivers that saw an older one would ignore the next.
  const ic1 = (await post("/api/admin/interrupt", { text: "ONE" })).json; await post('/api/admin/interrupt', { text: '' });
  const ic2 = (await post("/api/admin/interrupt", { text: "TWO" })).json;
  const iclr = await (await fetch(base + "/api/live")).json();
  check('interruption ids keep rising after a clear', ic2.id > ic1.id && iclr.interrupt.id === ic2.id && iclr.interrupt.age >= 0);
  await post('/api/admin/interrupt', { text: '' });

  // Damaged recordings: the admin plays one for everyone, the server picks the tape, RECORDINGS=off hides it.
  check('recordings need the admin token', (await post('/api/admin/recording', {}, { admin: false })).status === 401);
  check('recordings refuse a tape that does not exist', (await post('/api/admin/recording', { n: 99 })).status === 400);
  const rc1 = await post('/api/admin/recording', { n: 7 }), rcr = await post('/api/admin/recording', {});
  const rcl = (await (await fetch(base + '/api/live')).json()).recording;
  check('a recording goes to every receiver', rc1.json.n === 7 && rcr.json.n >= 1 && rcr.json.n <= 16 && rcl.id === rcr.json.id && rcl.id > rc1.json.id && rcl.age >= 0);
  process.env.RECORDINGS = 'off';
  check('RECORDINGS=off hides them', (await (await fetch(base + '/api/live')).json()).recording === null);
  delete process.env.RECORDINGS;

  // Pre-launch: a countdown and frequent recordings until the go-live time.
  check('pre-launch needs the admin token', (await post('/api/admin/prelaunch', { until: Date.now() + 3600000, every: 2 }, { admin: false })).status === 401);
  check('pre-launch refuses a time in the past', (await post('/api/admin/prelaunch', { until: Date.now() - 1000, every: 2 })).status === 400);
  check('pre-launch refuses odd intervals', (await post('/api/admin/prelaunch', { until: Date.now() + 3600000, every: 4 })).status === 400);
  await post('/api/admin/prelaunch', { until: Date.now() + 3600000, every: 2 });
  const prl = (await (await fetch(base + '/api/live')).json()).prelaunch;
  check('every receiver gets the countdown', prl && prl.every === 2 && prl.left > 3500000 && prl.left <= 3600000);
  await post('/api/admin/prelaunch', { clear: true });
  check('ending pre-launch clears it', (await (await fetch(base + '/api/live')).json()).prelaunch === null);

  // Posts for X: drafts need the admin token, include the latest Morse in Morse code, and remember what was posted.
  check('posts for X need the admin token', (await post('/api/admin/xposts', {}, { admin: false })).status === 401);
  await post('/api/admin/morse', { text: 'SOS' });
  const xp = await post('/api/admin/xposts', {});
  const xm = xp.json.posts.find((p) => p.kind === 'morse');
  check('posts for X include the Morse message as dots and dashes', xp.status === 200 && xm && xm.text.includes('... --- ...') && xp.json.posts.some((p) => p.kind === 'recording') && xp.json.posts.some((p) => p.kind === 'tonight'));
  await post('/api/admin/xposted', { id: xm.id });
  check('a posted draft is remembered', !!(await post('/api/admin/xposts', {})).json.posted[xm.id]);
  check('the posts page is served and not indexed', (await fetch(base + '/admin/xpost')).headers.get('x-robots-tag') === 'noindex');

  // The launch campaign: a schedule of X posts down to go-live, edited on /admin/xpost, posted by hand or through the X API.
  {
    const camp = require('../campaign.js');
    const sig = camp.oauthHeader('POST', 'https://api.twitter.com/1.1/statuses/update.json', { key: 'xvz1evFS4wEEPTGEFPHBog', secret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw', token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb', tokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE' }, { include_entities: 'true', status: 'Hello Ladies + Gentlemen, a signed OAuth request!' }, { oauth_nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg', oauth_timestamp: '1318622958' }).signature;
    check('X request signing matches the example in X\u2019s docs', sig === 'hCtSmYh+iHYCEqBWrE7C7hYmtUk=', sig);
    await post('/api/admin/prelaunch', { until: Date.now() + 36.5 * 3600000, every: 2 });
    const c1 = (await post('/api/admin/campaign', {})).json;
    const keys = c1.campaign.posts.map((p) => p.key);
    check('a 36-hour countdown gets the full schedule of posts', keys.join(',') === 't-36h,t-30h,t-24h,t-18h,t-12h,t-6h,t-3h,t-1h,t-30m,t-10m,t-0' && c1.xReady === false, keys.join(','));
    check('posting through the API without keys is refused', (await post('/api/admin/campaign/send', { key: 't-36h' })).status === 400);
    const ed = await post('/api/admin/campaign/edit', { key: 't-3h', text: 'THREE HOURS.', link: true });
    check('a campaign post can be edited', ed.json.campaign.posts.find((p) => p.key === 't-3h').text === 'THREE HOURS.');
    // A fake X API: records what it receives.
    const got = [];
    const xs = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { got.push({ url: q.url, auth: q.headers.authorization || '', body: b }); r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ data: { id: String(1000 + got.length), text: 'x' } })); }); });
    await new Promise((ok) => xs.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { X_API_KEY: 'k', X_API_SECRET: 's', X_ACCESS_TOKEN: 't', X_ACCESS_SECRET: 'ts', X_API_BASE: 'http://127.0.0.1:' + xs.address().port });
    const sent = await post('/api/admin/campaign/send', { key: 't-36h' });
    check('Post now sends a signed request to X', sent.status === 200 && got.length === 1 && got[0].url === '/2/tweets' && /^OAuth .*oauth_signature="/.test(got[0].auth) && JSON.parse(got[0].body).text.startsWith('6.977 MHz'), JSON.stringify(got[0]));
    // Auto-post: a post that falls due goes out by itself; one far too late is skipped, never sent.
    const f = path.join(process.env.DATA_DIR, 'campaign-devnet.json'), d = JSON.parse(fs.readFileSync(f, 'utf8'));
    d.auto = true; d.posts.find((p) => p.key === 't-30h').at = Date.now() - 1000; d.posts.find((p) => p.key === 't-24h').at = Date.now() - 2000; d.posts.find((p) => p.key === 't-24h').at = Date.now() - 25 * 60000;
    fs.writeFileSync(f, JSON.stringify(d));
    await new Promise((ok) => setTimeout(ok, 900));
    const d2 = (await post('/api/admin/campaign', {})).json.campaign.posts;
    const p30 = d2.find((p) => p.key === 't-30h'), p24 = d2.find((p) => p.key === 't-24h');
    check('auto-post sends a post when it falls due', p30.status === 'posted' && p30.by === 'auto' && !!p30.tweetId && got.length === 2, JSON.stringify(p30));
    check('a post 25 minutes late is skipped, not sent', p24.status === 'missed' && got.length === 2);
    ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET', 'X_API_BASE'].forEach((k) => delete process.env[k]);
    xs.close();
    await post('/api/admin/prelaunch', { clear: true });
    check('ending pre-launch removes the campaign', (await post('/api/admin/campaign', {})).json.campaign === null);
  }

  // Antenna pages and creator signals.
  {
    const crypto = require('crypto'), bs58 = (require('bs58').default || require('bs58'));
    const { message, clean } = require('../signals.js');
    check('signals carry no links or addresses', !!clean('visit pump.fun/x').error && !!clean('CA 4mK3hJ2xYZpQ9wL8vB7nR6tF5dS1aGc').error && clean('hold the frequency').text === 'HOLD THE FREQUENCY' && !!clean('x').error && !!clean('A'.repeat(41)).error);
    // Launch two coins' worth of book by hand: a founder and an antenna whose creator has a real keypair.
    const kp = crypto.generateKeyPairSync('ed25519'), pubRaw = kp.publicKey.export({ format: 'der', type: 'spki' }).subarray(12), creator = bs58.encode(pubRaw);
    const pubBook = path.join(process.env.DATA_DIR, 'public-devnet.json'), saved = fs.existsSync(pubBook) ? fs.readFileSync(pubBook, 'utf8') : null;
    const antMint = 'Ant1111111111111111111111111111111111111111';
    const pb = saved ? JSON.parse(saved) : { launched: {}, holds: {} };
    pb.launched['999'] = { venue: 'pump', mint: antMint, symbol: 'MAST', name: 'Mast', wallet: creator, at: Date.now(), img: '' };
    fs.writeFileSync(pubBook, JSON.stringify(pb));
    const live = await (await fetch(base + '/api/live')).json();
    const ant = live.array.antennas.find((x) => x.mint === antMint);
    check('the new coin is on the array', !!ant, JSON.stringify(live.array));
    const api = await (await fetch(base + '/api/antenna/' + ant.id)).json();
    check('each coin has an antenna API by id', api.mint === antMint && api.symbol === 'MAST' && api.freq > 6.9 && api.signals === true);
    const pg = await fetch(base + '/antenna/' + antMint); const html = await pg.text();
    check('each coin has its own page with a preview card', pg.status === 200 && html.includes('og:image') && html.includes('/og/antenna/' + antMint + '.png') && html.includes('$MAST'));
    const og = await fetch(base + '/og/antenna/' + antMint + '.png');
    check('the preview card renders', og.status === 200 && og.headers.get('content-type') === 'image/png');
    check('a coin that is not on the array has no page', (await fetch(base + '/antenna/A-99')).status === 404);
    const byTicker = await (await fetch(base + '/api/antenna/MAST')).json();
    check('a coin\u2019s page also opens by its ticker, and its short link is the ticker', byTicker.mint === antMint && byTicker.slug === 'MAST' && (await fetch(base + '/antenna/mast')).status === 200);
    // Sign in as the creator: nonce, sign, verify.
    const n1 = await post('/api/antenna/' + antMint + '/nonce', {}, { admin: false });
    const sigB = crypto.sign(null, Buffer.from(n1.json.message, 'utf8'), kp.privateKey).toString('base64');
    const other = crypto.generateKeyPairSync('ed25519'), otherAddr = bs58.encode(other.publicKey.export({ format: 'der', type: 'spki' }).subarray(12));
    const n2 = await post('/api/antenna/' + antMint + '/nonce', {}, { admin: false });
    const bad = await post('/api/antenna/' + antMint + '/verify', { wallet: otherAddr, nonce: n2.json.nonce, signature: crypto.sign(null, Buffer.from(n2.json.message), other.privateKey).toString('base64') }, { admin: false });
    check('a wallet that did not launch the coin cannot send signals', bad.status === 403);
    const forged = await post('/api/antenna/' + antMint + '/verify', { wallet: creator, nonce: n1.json.nonce, signature: sigB.replace(/^./, sigB[0] === 'A' ? 'B' : 'A') }, { admin: false });
    check('a bad signature is refused', forged.status === 400);
    const n3 = await post('/api/antenna/' + antMint + '/nonce', {}, { admin: false });
    const ok = await post('/api/antenna/' + antMint + '/verify', { wallet: creator, nonce: n3.json.nonce, signature: crypto.sign(null, Buffer.from(n3.json.message, 'utf8'), kp.privateKey).toString('base64') }, { admin: false });
    check('the creator signs in with their wallet', ok.status === 200 && !!ok.json.token, JSON.stringify(ok.json));
    check('a used sign-in nonce cannot be replayed', (await post('/api/antenna/' + antMint + '/verify', { wallet: creator, nonce: n3.json.nonce, signature: crypto.sign(null, Buffer.from(n3.json.message, 'utf8'), kp.privateKey).toString('base64') }, { admin: false })).status === 400);
    const s1 = await post('/api/antenna/' + antMint + '/signal', { token: ok.json.token, text: 'hold the frequency' }, { admin: false });
    const rl = (await (await fetch(base + '/api/live')).json()).relay;
    check('a creator signal reaches every receiver', s1.status === 200 && rl && rl.text === 'HOLD THE FREQUENCY' && rl.mint === antMint && rl.antenna === ant.id);
    check('one signal every 30 seconds', (await post('/api/antenna/' + antMint + '/signal', { token: ok.json.token, text: 'again' }, { admin: false })).status === 429);
    check('a signal needs the signed-in session', (await post('/api/antenna/' + antMint + '/signal', { token: 'x.y.z.w', text: 'hi there' }, { admin: false })).status === 401);
    const ar = await post('/api/admin/relays', { remove: rl.id });
    check('the admin can take a signal down', ar.status === 200 && !ar.json.list.some((x) => x.id === rl.id));
    await post('/api/admin/relays', { mute: antMint });
    check('a muted antenna shows no signal panel', (await (await fetch(base + '/api/antenna/' + antMint)).json()).signals === false);
    await post('/api/admin/relays', { mute: antMint, on: false });
    if (saved) fs.writeFileSync(pubBook, saved); else fs.unlinkSync(pubBook);
  }

  // No two functions with the same name in one front-end file: the later one silently replaces the first
  // (a countdown helper called word() once knocked out the nightly broadcast's word()).
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'public')).filter((n) => n.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), seen = {}, dup = [];
    for (const m of src.matchAll(/^ {2}function ([A-Za-z_$][\w$]*)\s*\(/gm)) { if (seen[m[1]]) dup.push(m[1]); seen[m[1]] = 1; }
    check(f + ' has no two functions with the same name', !dup.length, dup.join(', '));
  }

  // Teaser mode: PRELAUNCH=true hides every coin and the launch pad until go-live, then lifts by itself.
  {
    const before = await (await fetch(base + '/api/live')).json();
    process.env.PRELAUNCH = 'true';
    const tz = await (await fetch(base + '/api/live')).json();
    check('teaser mode hides the coin and the array', tz.teaser === true && !tz.coin && tz.array && tz.array.founder === null && (await (await fetch(base + '/api/state')).json()).coin === null, JSON.stringify({ coin: tz.coin, founder: tz.array && tz.array.founder }));
    const lp = await fetch(base + '/launch', { redirect: 'manual' });
    check('teaser mode closes the launch pad', lp.status === 302 && (await post('/api/launch/state', {}, { admin: false })).status === 503);
    const fcoin = before.array && before.array.founder ? before.array.founder.mint : null;
    check('teaser mode hides antenna pages', !fcoin || (await fetch(base + '/antenna/founder')).status === 404);
    // a countdown whose go-live has passed lifts the teaser
    const pf = path.join(process.env.DATA_DIR, 'prelaunch-devnet.json');
    fs.writeFileSync(pf, JSON.stringify({ until: Date.now() - 1000, every: 2 }));
    const after = await (await fetch(base + '/api/live')).json();
    check('at go-live the teaser lifts by itself', after.teaser === false && (!before.coin || (after.coin && after.coin.mint === before.coin.mint)));
    fs.unlinkSync(pf); delete process.env.PRELAUNCH;
  }

  // Teaser from /admin: until ended or for a set time; a newer teaser ignores an old countdown's go-live.
  {
    const pf = path.join(process.env.DATA_DIR, 'prelaunch-devnet.json');
    fs.writeFileSync(pf, JSON.stringify({ until: Date.now() - 3600000, every: 2 })); // an old test countdown that went live
    check('starting the teaser needs the admin token', (await post('/api/admin/teaser', {}, { admin: false })).status === 401);
    check('the teaser takes until-ended, 12, 24 or 48 hours', (await post('/api/admin/teaser', { hours: 5 })).status === 400);
    const t1 = await post('/api/admin/teaser', { hours: 24 });
    const lv = await (await fetch(base + '/api/live')).json();
    check('a teaser started on /admin runs, despite an old countdown', t1.json.teaserStatus.state === 'on' && lv.teaser === true && !lv.coin && t1.json.teaserStatus.admin.until > Date.now() + 23 * 3600000);
    await new Promise((ok) => setTimeout(ok, 20));
    fs.writeFileSync(pf, JSON.stringify({ until: t1.json.teaserStatus.admin.since + 5, every: 2 })); // a countdown reaches go-live after it began
    check('go-live lifts the teaser', (await (await fetch(base + '/api/live')).json()).teaser === false);
    fs.unlinkSync(pf);
    await post('/api/admin/teaser', {});
    check('until I end it', (await (await fetch(base + '/api/live')).json()).teaser === true);
    await post('/api/admin/teaser', { end: true });
    check('ending it opens the site', (await (await fetch(base + '/api/live')).json()).teaser === false);
  }

  // Unique visitors: one per browser id, page views counted, ids never stored in the clear.
  {
    const v0 = (await post('/api/admin/visitors', {})).json;
    check('visitor counts need the admin token', (await post('/api/admin/visitors', {}, { admin: false })).status === 401);
    await fetch(base + '/api/live?v=aaaaaaaaaaaaaaaaaaaa1111&view=1'); await fetch(base + '/api/live?v=aaaaaaaaaaaaaaaaaaaa1111'); await fetch(base + '/api/live?v=aaaaaaaaaaaaaaaaaaaa1111&view=1');
    await fetch(base + '/api/live?v=bbbbbbbbbbbbbbbbbbbb2222&view=1'); await fetch(base + '/api/live?v=bad id');
    const v1 = (await post('/api/admin/visitors', {})).json;
    check('two browsers count as two unique visitors, three page views', v1.today - v0.today === 2 && v1.viewsToday - v0.viewsToday === 3 && v1.all - v0.all === 2 && v1.chart.length === 14, JSON.stringify(v1));
  }

  // Background transmissions: admin switch, every receiver reads it, BACKGROUND=off overrides.
  check('background transmissions need the admin token', (await post('/api/admin/airplay', { on: true, every: 5 }, { admin: false })).status === 401);
  check('background transmissions refuse odd intervals', (await post('/api/admin/airplay', { on: true, every: 3 })).status === 400);
  const ap = await post('/api/admin/airplay', { on: true, every: 2 });
  const apl = await (await fetch(base + '/api/live')).json();
  check('every receiver reads the background setting', ap.status === 200 && apl.airplay.on === true && apl.airplay.every === 2);
  process.env.BACKGROUND = 'off';
  check('BACKGROUND=off overrides it', (await (await fetch(base + '/api/live')).json()).airplay.on === false);
  delete process.env.BACKGROUND;
  await post('/api/admin/airplay', { on: false, every: 5 });

  // Leaderboard.
  const sc = async (body) => post('/api/scores', body, { admin: false });
  check('a good score is posted', (await sc({ game: 'snipe', name: 'neo', score: 1200 })).json.rank === 1);
  check('a higher score ranks first', (await sc({ game: 'snipe', name: 'trinity', score: 5000 })).json.rank === 1);
  check('an unknown game is refused', (await sc({ game: 'chess', name: 'neo', score: 1 })).status === 400);
  check('a bad handle is refused', (await sc({ game: 'snipe', name: 'n', score: 1 })).status === 400 && (await sc({ game: 'snipe', name: '<b>x</b>', score: 1 })).status === 400);
  check('an impossible score is refused', (await sc({ game: 'snipe', name: 'neo', score: 1e9 })).status === 400 && (await sc({ game: 'crack', name: 'neo', score: 5 })).status === 400);
  const board = await (await fetch(base + '/api/scores')).json();
  check('the board lists names in order', board.snipe.map((e) => e.name).join() === 'trinity,neo' && board.crack === undefined);

  // NIGHTJAR: transmissions open with the breach level and stay open; sealed logs never carry their text.
  const logs0 = await (await fetch(base + '/api/logs')).json();
  check('only the intro log is open at level 0', logs0.level === 0 && !!logs0.logs[0].text && logs0.logs.slice(1).every((l) => !l.open && l.text === undefined && !!l.need));
  process.env.BREACH_LEVEL = '3';
  const logs3 = await (await fetch(base + '/api/logs')).json();
  check('levels open up to the breach level', logs3.level === 3 && logs3.logs[3].text.includes('PAGE 3 DECODED') && logs3.logs[4].text === undefined);
  check('only the next sealed log carries a partial', typeof logs3.logs[4].partial === 'string' && logs3.logs.slice(5).every((l) => l.partial === undefined) && !logs3.logs[4].partial.includes('The last page opens when the curve fills'));
  delete process.env.BREACH_LEVEL;
  check('an open level stays open', (await (await fetch(base + '/api/logs')).json()).level === 3);
  const lvb = await (await fetch(base + '/api/live')).json();
  check('the live feed carries the breach', lvb.breach && lvb.breach.level === 3 && lvb.breach.next && lvb.breach.next.id === 4);
  const o1 = (await post('/api/operator', {}, { admin: false })).json.n, o2 = (await post('/api/operator', {}, { admin: false })).json.n;
  check('operator numbers count up', o1 >= 1 && o2 === o1 + 1);

  // Share pages and preview images.
  const sp = await fetch(base + '/s/snipe/12400/neo', { redirect: 'manual' }), sph = await sp.text();
  check('the share page carries the preview image', sp.status === 200 && sph.includes('/og/snipe/12400/neo.png') && sph.includes('12,400') && sph.includes('summary_large_image'));
  const img = await fetch(base + '/og/snipe/12400/neo.png');
  check('the share image is a PNG', img.status === 200 && img.headers.get('content-type') === 'image/png' && Buffer.from(await img.arrayBuffer()).subarray(1, 4).toString() === 'PNG');
  check('an out-of-range share is refused', (await fetch(base + '/og/hands/1240/neo.png')).status === 404 && (await fetch(base + '/s/chess/5/neo', { redirect: 'manual' })).status === 302);
  check('a bad name in a share becomes anon', (await (await fetch(base + '/s/snipe/500/a')).text()).includes('anon strong signals caught'));
  check('the site preview image is a PNG', (await fetch(base + '/og.png')).headers.get('content-type') === 'image/png');
  const home = await (await fetch(base + '/')).text();
  check('the home page has absolute, versioned preview tags', new RegExp('name="twitter:image" content="' + base + '/og\\.png\\?v=[0-9a-f]{8}"').test(home) && home.includes('name="twitter:title"') && !/%(ORIGIN|OGV|TITLE)%/.test(home));
  const ogr = await fetch(base + '/og.png?v=abc');
  check('the versioned preview image loads with its length', ogr.status === 200 && +ogr.headers.get('content-length') > 1000);
  check('robots.txt lets crawlers read the page', /Allow: \//.test(await (await fetch(base + '/robots.txt')).text()));
  const lv = await (await fetch(base + '/api/live')).json();
  check('the live feed answers', lv.ok === true || lv.coin === null);

  for (const p of ['/', '/admin', '/programs.js', '/miner-worker.js', '/degen.js', '/matrix.js', '/matrix.css', '/admin.js', '/favicon.svg', '/fonts/vt323.woff2', '/api/health']) check('serves ' + p, (await fetch(base + p)).status === 200);
  check('an unknown path is 404', (await fetch(base + '/server.js')).status === 404);
  // The receiver view: receiver.js and radio.js plus a versioned, gzipped, cached three.js that the page points at.
  check('serves /receiver.js and /radio.js', (await fetch(base + '/receiver.js')).status === 200 && (await fetch(base + '/radio.js')).status === 200);
  const tm = /window\.MF_THREE = '([^']+)'/.exec(home);
  check('the home page names the three.js build', !!tm && /^\/vendor\/three-[\d.]+\.min\.js$/.test(tm[1]) && !home.includes('%THREE%'));
  if (tm) {
    const tr = await fetch(base + tm[1]), body = await tr.text();
    check('three.js is served, cached and compressed', tr.status === 200 && /immutable/.test(tr.headers.get('cache-control')) && tr.headers.get('content-encoding') === 'gzip' && body.includes('WebGLRenderer'));
  }
  check('another three.js version is 404', (await fetch(base + '/vendor/three-0.0.1.min.js')).status === 404);

  // The story engine: chapters with public hashes, fair events, the verify page and holder consoles.
  const chs = await (await fetch(base + '/api/chapters')).json();
  check('chapters list every hash and send text only for open ones', Array.isArray(chs.chapters) && chs.chapters.length >= 2 && chs.chapters.every((c) => /^[0-9a-f]{64}$/.test(c.hash)) && chs.chapters[0].open && chs.chapters[0].text && chs.chapters.every((c) => c.open || (!c.text && !c.title)));
  const c0 = chs.chapters[0];
  check('an open chapter matches its hash', crypto.createHash('sha256').update(c0.id + '\n' + c0.title + '\n' + c0.text).digest('hex') === c0.hash);
  const evs = await (await fetch(base + '/api/events')).json();
  check('events answer with the rule', Array.isArray(evs.events) && /sha256/.test(evs.rule));
  for (const p of ['/verify', '/engine.js', '/engine.css']) check('serves ' + p, (await fetch(base + p)).status === 200);
  check('a console for an unknown coin is 404', (await post('/api/node/' + 'D'.repeat(32) + '/nonce', {}, { admin: false })).status === 404);
  check('a command without sign-in is refused', [401, 404].includes((await post('/api/node/' + 'D'.repeat(32) + '/cmd', { cmd: 'scan' }, { admin: false })).status));
  const memo = await post('/api/admin/memo', {});
  check('admin sees a memo line per chapter', memo.status === 200 && memo.json.chapters.every((c) => c.line.includes('sha256:' + c.hash)));
  check('a memo that is not on-chain is refused', (await post('/api/admin/memo', { id: c0.id, sig: '5'.repeat(88) })).status === 400);

  if (fs.existsSync(path.join(__dirname, '..', 'conduct.js'))) {
    const wl = await (await fetch(base + '/api/watch')).json();
    check('the watch list answers with totals', wl.ok === true && Array.isArray(wl.coins) && typeof wl.totals === 'object');
    check('a case file for a coin not on the pad is 404', (await fetch(base + '/api/watch/' + 'D'.repeat(32))).status === 404);
    check('a pledge for a coin not on the pad is 404', (await post('/api/pledge/' + 'D'.repeat(32) + '/nonce', { maxSellPct: 10, days: 7 }, { admin: false })).status === 404);
  }
  server.close(); rpc.close();
  console.log(failed ? failed + ' FAILED' : 'All tests passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
