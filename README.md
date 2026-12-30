# degen5: story launchpads

Three launchpad sites built on one engine, each on its own branch:

| Branch | Site | Idea |
|---|---|---|
| `substrate` | SUBSTRATE | The world is a simulation rendered by MF-7. Every coin is a district of one city; buys wake sleepers, sells send Wardens. |
| `deadhand` | DEADHAND | A Cold War machine still listening for signs of life. Every coin is a silo; a coin that goes quiet starts its silence countdown. |
| `witness` | WITNESS | A launchpad that watches its own coins for the problems that hurt buyers (see that branch's README). |

`main` is the shared base: the NIGHTJAR code plus the story engine every branch uses.

## The story engine (on every branch)

- **Pre-written chapters with public hashes** (`story.js`, `story/chapters.json`). Every chapter's SHA-256 hash is public from day one at `/api/chapters`. The admin posts each hash on-chain with the Memo program from `/admin` (Story commitments). A chapter's text is only sent once its milestone is reached, and anyone can check it against the hash (`/verify`, or the button on the chapter).
- **Fair random events** (`fairness.js`). Each event names a future slot and freezes its list of coins. The seed is `sha256(blockhash + ":" + id)` of the first block at or after that slot, and it picks the coin. Nobody, the operator included, can choose where an event lands. `/verify` redoes every sum in the browser.
- **Holder consoles** (`/api/node/<mint>/nonce|jack|cmd`). Any wallet that holds a coin (or its creator) signs a free message to open that coin's console: `scan`, `watch` (logged once per 10 minutes) and `signal <text>` (40 characters, no links).
- **Shared front end** (`public/engine.js`, `public/engine.css`): the live feed, chapters, events and console panels. Each site draws its own scene.

Settings added: `EVENTS=off` stops events. `EVENT_MINUTES` (default 15) is the gap between events, `EVENT_LEAD_SLOTS` (default 300, about 2 minutes) how far ahead the seed block is. `SILENCE_MINUTES` (default 30) is DEADHAND's silence window. `CHAPTERS_OPEN=n` opens the first n chapters by hand for previews.

## This branch: WITNESS

**The problem.** Most meme coins die within a day, a large share of rugs come from creators who have rugged before, and bundled launch-block wallets often hold a big part of supply without buyers knowing. Buyers can check all of this, but only by digging through explorers coin by coin, and a launchpad's own "safe" label means nothing without data behind it.

**What WITNESS does.** It launches coins like any pad (pump.fun or Raydium LaunchLab, from `/launch` or `/admin`), then keeps a permanent, public conduct record for every coin it launched:

- **Case files** for every coin, graded Clean, Watch, Warning or Broken from what the chain shows: creator holding (and its peak), launch-block wallets still holding, top 10, mint and freeze authority.
- **The record**: an alert each time the creator's holding falls another 25% below its peak, or the launch-block wallets sell another 25%. Alerts are never deleted.
- **Signed pledges**: the creator signs (free, no transaction) "I will sell at most X% in the next N days" with the launching wallet. The signed message and signature are published and checkable in the browser. If their holding drops below the floor before the end date, the pledge is recorded as broken, with the numbers, forever. Hold to the end and it is recorded as kept.
- **Creator history**: the other coins the creator launched on this pad, plus the pump.fun coins the creator's wallet created in its recent transactions (`CREATOR_SCAN`, default 60 transactions, cached 6 hours).
- **The rules are hash-committed** (the story engine's chapters, here "the rules"), so a change to the grading rules is visible to anyone. Post them on-chain from `/admin` (Story commitments).

API: `/api/watch` (every coin, grade, flags, pledge, the record), `/api/watch/<mint>` (case file with creator history), `POST /api/pledge/<mint>/nonce` then `POST /api/pledge/<mint>`. Fair events are off on this branch (`events: []` in `story/brand.json`).

What it can't do: a pledge can't stop a creator from selling. It makes breaking it public and permanent. Grades describe the chain right now; they are not advice.

---

# NIGHTJAR

A meme coin with a story you can hear. Every night at 03:00 UTC since 1977, a numbers station called NIGHTJAR has read groups of five numbers on 6.977 MHz and gone silent. Last month it read a Solana address. The site is a receiver: visitors tune in, join the listening array, and decode the station's one-time pad. The decode runs on the coin's real numbers.

| Coin | Story |
|---|---|
| Bonding curve % | How much of the one-time pad is decoded |
| 20 / 40 / 60 / 80 % | Pages 1 to 4 decode, each unlocking a transmission |
| Graduation | NIGHTJAR speaks in plain voice |
| $250K / $1M / $5M / $25M market cap | Second carrier, the buoy, below the buoy, sign-off |
| A buy | A page of the key: a bright peak at the buyer's own frequency, a bell, a radio ring in the array |
| A sell | Static: a cyan smear across the band and a crackle |
| A buy of 5 SOL or more | A strong signal; a sell of 5 SOL or more is a storm of static |
| Holders | Receivers in the array |

NIGHTJAR, its receivers and R-0 are fiction, and the site says so in the status bar, the `about` command, the transmissions and the end screen. Keep it that way: the coin is a meme with no utility and no promises.

## What a visitor sees

- **The intro** (first visit, or `?intro`): a tuning dial sweeps the shortwave band through static and locks on 6.977 MHz while the story types out. TUNE IN starts the sound and plays the signal transition: radio rings and stacked oscilloscope traces (heights read from the coin's real transaction signatures) that collapse into the carrier line and blink out, like an old tube. The same transition plays when a page decodes. TURN IT OFF shows a 1999 "weather beacon" page that insists the numbers are weather.
- **The receiver view** (`public/receiver.js`, three.js): a live 3D waterfall of the band, the way a radio receiver draws it. The middle ridge is NIGHTJAR's carrier, as tall as the curve is full. Every wallet has its own frequency (from its address, the same on every device), so a real buy rises as a peak in that wallet's spot with its amount floating above it. Sells smear static; faint background signals drift so the band is never dead. A glowing line marks "now"; time runs toward the horizon. Corner instruments: an oscilloscope (the real audio when sound is on) and a **signal meter**, the share of the last five minutes' volume that was buys.
- **Sound** (`public/radio.js`, Web Audio, no files): shortwave hiss, a bell for each buy (pitched by wallet; a chord for whales), a crackle for each sell, the nine falling chimes when a page decodes. Off until the visitor turns it on; silent when the tab is hidden.
- **The nightly broadcast**: a countdown in the status bar. At 03:00 UTC, everyone with the page open hears the chimes and a voice (the browser's speech) read eight five-digit groups built from that day's real numbers: the frequency, the night number since 1977, the pad %, the receiver count, three groups from the coin address and the date (the same for everyone), and a closing 00000. **replay broadcast** plays tonight's at any time.
- **Morse from the admin**: on `/admin`, under Transmit in Morse, type a message (letters, numbers, spaces and Morse punctuation, up to 120 characters), hear it first, and transmit. Every open receiver keys it out within a second (open pages keep a live stream connection, so the server tells them at once; polling is the fallback): a 700 Hz tone for anyone with sound on, the carrier pulsing on the band, the HUD showing MORSE, and the dots and dashes printing in the terminal with the letters decoding under them. Visitors who arrive within 15 minutes of it being sent hear it too, and the `morse` command replays the latest (`morse <text>` lets a visitor practise their own, heard only by them). Clear message stops it playing for anyone new. Kept per network in `DATA_DIR/morse-<network>.json`.
- **Station interruptions** (`public/interrupt.js`): the screen cuts to NIGHTJAR's own test pattern (amber and cyan bars, a station card with the UTC time, a reticle, a rolling tracking band and static), an alert tone of the station's own plays (deliberately not the real emergency alert tones), and a crawl runs along the bottom while the flat voice reads it; then it drops back to the band. Send one from `/admin` under Interrupt the station (presets included); every open receiver plays it within a poll, and visitors arriving within 15 minutes see it too. The page also interrupts itself on big moments: a page decoding, graduation (plain voice), a strong buy or heavy sell of 5 SOL or more (each at most once every 10 minutes per visitor), and holder milestones (100, 250, 500, 1,000, 2,500, 5,000, 10,000 receivers). Esc or Back to the band closes it.
- **Broadcast now**: on `/admin`, Play the broadcast for everyone now makes every open receiver play tonight's chimes and numbers at once (visitors arriving within 10 minutes hear it too). Handy during an X Space or a milestone.
- **The antenna array**: the founder coin is the station. Every coin launched on the pad after it, from `/admin` or `/launch`, raises an antenna: a lattice mast, labelled with its $TICKER, on the horizon of the main signal view, with the founder's mast tallest behind 6.977. When an antenna's coin trades, its beacon flashes, a pulse runs along an arc to the founder, and the burst lands on the band at that coin's own frequency. Each antenna adds gain (1 for being up, up to +4 for holders, up to +2 for trades in the last 10 minutes), and the total array gain in dB lowers the noise floor and lifts the carrier. A new launch raises its mast on every open receiver within seconds. The `antennas` window and command list the founder and every antenna with holders, market cap, curve and boost. Coins launched before the founder are not part of the array. The server polls one antenna every 5 seconds, only while someone is watching, so RPC load stays flat however long the array gets.
- **Damaged tape recordings**: 16 short voice recordings in `public/tapes/`, made with espeak-ng and MBROLA voices, then worn down: stutters, dropouts into static, tape wobble, low-bit stretches, a radio band, hiss, clicks and mains hum, some cut off mid-word. They play on their own on every open receiver (the first about a minute after the page opens, then every 4 to 8 minutes), also as part of the background transmissions, and the admin can play one for everyone from `/admin`. Each plays from one of the towers, whose beacon flickers while it speaks, and the transcript types out in the terminal as it plays. Anyone can play one with `recording [n]`. Rebuild them with `python3 tools/make-tapes.py` (needs espeak-ng, mbrola-us2, mbrola-en1 and ffmpeg).
- **Antenna pages**: every coin on the array has its own page, `/antenna/<TICKER>` (for example `/antenna/BUOY`; if two coins share a ticker, the oldest has it and the others use their mint), `/antenna/<mint>` or `/antenna/founder` (old `/antenna/A-03` links still work). Everywhere on the site a coin is named by its $TICKER. The page has its mast, ticker, name, image, when it was raised, holders, market cap, curve and boost, its own frequency on the band, the contract address, trade links, a Post on X button, and what it has relayed (trades and its creator's signals). Each page has its own link-preview card (`/og/antenna/<mint>.png`), so a post of it on X shows the coin's mast and name. The **coins** tab (and `coins` command) lists every coin with a link to its page; the antennas table links there too, and the launch page offers the new coin's page once it is live.
- **Visitors** (`/admin`): pages open now, unique visitors today, yesterday, the last 7 and 30 days and all time, page views today, and a 14-day chart (UTC days). Each browser keeps a random id in localStorage and sends it when it opens the main page; the server keeps only a keyed hash of it (`visitors.json` in `DATA_DIR`), never an IP address, and only browsers that run the page count.
- **Creator signals**: on its antenna page, a coin's creator connects the wallet that launched it (the founder's page also accepts `FOUNDER_WALLET`) and signs a message (no transaction, no cost) to prove it. They can then send short signals, up to 40 characters with no links, handles or addresses, one every 30 seconds (`SIGNAL_COOLDOWN_MS` changes it): on every open receiver the signal arcs from that coin's mast to the founder, shows over the mast, prints in the terminal and is keyed quietly in Morse. `/admin` lists recent signals with Remove and Mute antenna. `SIGNALS=off` switches them off.
- **The unlit mast**: before there is a founder coin, the founder's mast stands dark on the horizon, labelled \"$NIGHTJAR: unlit\" (the ticker is `TOKEN_SYMBOL`, else NIGHTJAR), with no beacon (a tape playing from it makes it flicker). At go-live its beacon starts a slow, weak blink ("founder: carrier back"), and when the founder coin appears it powers up, flickering into full light, and the terminal prints "the founder mast is lit".
- **Launch countdown**: during pre-launch the station broadcasts the countdown on every open receiver at 36, 30, 24, 18, 12, 9, 6, 3, 2 and 1 hours and 30, 15, 10, 5 and 1 minutes before go-live (chimes and a spoken line; the 24h, 12h, 6h, 1h, 10m and 1m marks also go full screen), keeps the last two minutes clear of recordings, and counts the final ten seconds out loud before go-live.
- **The station's recorded voice**: the countdown lines, the numbers ten to zero and the go-live line are recorded clips in `public/voice/` (espeak-ng with an MBROLA voice, through a radio band), played through Web Audio so they sound wherever the chimes do. The browser's own speech engine, which often stays silent when speech starts from a timer (iPhone, some Chrome setups), is only the fallback. Rebuild with `python3 tools/make-voice.py`.
- **Countdown campaign for X**: starting pre-launch writes a schedule of posts down to go-live (36h, 30h, 24h, 18h, 12h, 6h, 3h, 1h, 30m, 10m and the go-live post, which picks up the founder's CA when it goes out). On `/admin/xpost` each one can be edited; when one falls due it turns bright and you press Post on X. Or set `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN` and `X_ACCESS_SECRET` (an X developer app with read and write access, OAuth 1.0a user keys) and switch on auto-post: the server posts each one within about 20 seconds of its time, skips any post more than 20 minutes late instead of dumping a backlog, and holds the go-live post up to 45 minutes for the founder coin. About $0.015 a post on X's pay-per-use pricing, $0.20 with a link.
- **Posts for X** (`/admin/xpost`): ready-made posts built from what the station is doing (the latest Morse message in dots and dashes and decoded, the latest interruption, tonight's countdown and number groups, decode progress, the array and each new antenna, the contract address, the pre-launch countdown and go-live post, and every damaged recording's transcript). Edit any of them, press Post on X and X's own compose window opens with the text filled in; nothing goes out until you press Post there. No X API and no cost. Posts you open are marked, so you don't post one twice.
- **Teaser mode** (start it on `/admin` under Teaser, until you end it or for 12, 24 or 48 hours; or set `PRELAUNCH=true`): the station is on air, but the page shows no coins, no contract address, no coins or antennas tabs and no launch pad (`/launch` sends people to the main page, and public launches are refused), even if coins exist. The founder mast stands unlit, recordings (mostly the ~30-second reels) play every two or three minutes, and the nightly broadcast still runs, so people can find the station and follow it for a day or two. It ends when its time runs out, when you end it, or when a countdown (started after it) reaches go-live; an old test countdown never lifts a newer teaser. With `PRELAUNCH=true`, remove the variable after go-live.
- **Reels**: four longer damaged recordings (about 30 seconds) of an operator reaching out, with hints about the story: the ledger, the pad's four pages, the second carrier, the masts. During teaser mode and pre-launch most recordings are reels; afterwards, about one in four.
- **Pre-launch**: on `/admin`, pick a go-live time and how often recordings play (every 1, 2, 3 or 5 minutes). Until then every open receiver counts down ("on air in 2h 13m 04s") and plays damaged recordings that often, the first within about 20 seconds. At go-live, every receiver that is counting down gets a burst of static and a "NIGHTJAR IS ON AIR" interruption, and recordings go back to every 4 to 8 minutes. The countdown runs on the server's clock.
- **Towers talking**: every 15 to 45 seconds two masts trade a call in radio shorthand (QRV? / QRV, QTH? / BUOY, …): a faint pulse runs between them and the code shows above each. With sound on, a faint chirp.
- **Background transmissions**: on `/admin`, switch them on and choose about every 2, 5, 10, 15 or 30 minutes. Each open receiver then plays a random short transmission between broadcasts (a damaged tape recording, a few stray number groups, a phrase in Morse, a spoken line, a call sign in the phonetic alphabet, or a burst of static), quieter than the real broadcast, moving the band and printing a faint line in the terminal. Sound only for visitors who turned it on. `BACKGROUND=off` in Railway overrides the switch.
- **Record a clip** (`public/clip.js`): ten seconds of the live band with the HUD, the floating trade amounts, a REC badge and a watermark with the site's address and ticker, plus the station's sound if it is on. MP4 where the browser can (Chrome on Windows and Mac, Safari; X needs MP4 with AAC sound), WebM otherwise. Then download, share from a phone, or open a post on X. If a browser can only record the sound in a format X may refuse, the clip window offers Record without sound.
- **Read aloud**: every open transmission has a read aloud button that reads it in the flat voice.
- **Listening now**: the receiver view shows how many tabs have the site open (counted from a random id each tab sends with its poll; nothing else is kept).
- **The nightly word**: the three groups before 00000 in each broadcast hide that night's word (letter pairs, 01 = A ... 26 = Z, padded with 00, then a check digit). `solve <word>` earns the Codebreaker badge and a share card. A faint intercept and `solve` itself drop the hint.
- **Faint intercepts**: every few minutes, while someone keeps the receiver open and nothing else is happening, a fragment of the story drifts into the terminal. More unlock as pages decode.
- **10-minute warning** before 03:00, and since graduation the broadcast ends with one line in plain voice.
- **Find your frequency**: `freq <wallet>` shows where a holder's wallet sits on the band and marks it in cyan; their buys rise there. Saved on that device only.
- **Instruments**: the one-time pad (digit groups that decode with the curve), the pages list, and the array (receivers; each buy sends a radio ring out from the mast).
- **Transmissions**: open ones in full, the next one decrypting letter by letter as the curve approaches it (never more than 75%, and the server never sends the hidden letters), the rest encrypted.
- **Dock**: decode status (price, curve, safety scan, live pages and static), transmissions, replay broadcast, catch signals (arcade game with leaderboard), brute-force a page (real SHA-256 proof-of-work in the browser), receivers (leaderboards and badges), **launch a coin** (the public launcher), and the coin's ticker (contract address and trade link).
- **Terminal**: `help`, `status`, `logs`, `listen`, `broadcast`, `morse`, `solve`, `freq`, `whoami`, `ca`, `price`, `scan`, `tape`, `launch`, `about`, `run`.
- **Share cards**: `/og.png` is the link preview (NIGHTJAR, a waveform, and the decode % once the coin is live); game scores share as their own cards.

Phones get a lighter 3D scene. With reduced motion on, nothing moves on its own: the view shows still frames that update on each trade. Without WebGL the 2D instruments carry on.

## Settings

| Name | Meaning |
|---|---|
| `ADMIN_TOKEN` | unlocks `/admin`. Without it every launch call answers 503 |
| `ADMIN_OPEN` | `1` lets **any** password into `/admin`, for testing. While it is on, anyone who finds `/admin` can transmit Morse to every visitor, list or remove coins (which changes the coin the site follows) and use your RPC through the proxy. Launches still need the wallet's approval. Remove it to lock `/admin` again |
| `CLUSTER` | `mainnet`, anything else is devnet |
| `RPC_URL` | private mainnet RPC, kept on the server and reached only by the admin |
| `DEVNET_RPC_URL` | private devnet RPC (optional; the public one limits sending) |
| `PUBLIC_URL` | the site's https address, written into coin metadata |
| `TOKEN_CA`, `TOKEN_SYMBOL` | the founder coin, which drives the decode. If unset, the founder is the first coin `FOUNDER_WALLET` launches, else the first coin launched from `/admin` |
| `FOUNDER_WALLET` | the wallet whose first coin launched on the pad (from `/admin` or `/launch`) becomes the founder. Ignored when `TOKEN_CA` is set |
| `BREACH_LEVEL` | opens story levels by hand, 0 to 9 (previews and tests). Remove it before going live |
| `PLATFORM_ID` | your LaunchLab platform account (create it on `/admin` under Fees) |
| `DEVNET_PLATFORM_ID` | the LaunchLab platform used on devnet. If unset, devnet uses `PLATFORM_ID` |
| `PLATFORM_WALLET` | receives the platform share of pump.fun creator fees; defaults to `C8BdBLW1GdnCR86nSpcfRMbshvHqwKq9qSTTdSn71AeV` |
| `PUMP_PLATFORM_BPS` | that share in basis points, default 100 (1% of creator fees), at most 1000 |
| `PUBLIC_LAUNCH` | `off` turns off the public launcher at `/launch`. On by default |
| `INTERRUPTS` | `off` turns every station interruption off (yours and automatic) |
| `AUTO_INTERRUPTS` | `off` stops the automatic ones (page decoded, graduation, strong buy, heavy sell, holder milestones); yours still play |
| `CLIPS` | `off` hides record a clip |
| `VOICE` | `off` silences the spoken voice (broadcast numbers become tones, interruptions and read aloud go quiet) |
| `SOUND` | `off` removes sound from the site entirely |
| `BROADCAST` | `off` stops the nightly 03:00 broadcast, its countdown and the replay button |
| `MORSE` | `off` stops Morse messages from playing |
| `ANTENNAS` | `off` hides the antenna array |
| `PRELAUNCH` | `true` puts the site in teaser mode until go-live (see above) |
| `RECORDINGS` | `off` stops the damaged tape recordings |
| `SIGNALS` | `off` stops creator signals from antenna pages |
| `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` | optional: lets the countdown campaign auto-post to X |
| `BACKGROUND` | `off` stops background transmissions even if they are switched on in `/admin` |
| `LISTENERS` | `off` hides the listening-now count |
| `AMBIENT` | `off` stops the faint intercepts in the terminal |
| `PINATA_JWT` | a Pinata API key (JWT) that can write files. When set, the coin image and metadata are pinned as **public** IPFS files and the coin's on-chain link points there, so it never depends on this server. Unset: kept in `DATA_DIR` and served from here |
| `PINATA_GATEWAY` | optional IPFS host for those links, e.g. `yourname.mypinata.cloud`. Default `ipfs.io` |
| `DATA_DIR` | where data is kept (`/data` if present) |

## How a launch works

1. `/admin` takes the admin token. Every launch request and the RPC proxy check it; 20 wrong tokens in an hour lock that address out.
2. The wallet signs a free sign-in message; the server opens a session for one coin and saves its image and metadata.
3. The browser builds the launch with the Raydium or pump.fun SDK and checks it before signing (`src/guard.js`, `src/guard-pump.js`): only this coin, no more SOL than the first buy, and on pump.fun exactly the fee split shown.
4. It is dry run, then the wallet approves it.
5. The server reads the launch from the chain before listing it. The newest listed coin becomes the terminal's payoff.

## The live coin

The coin the receiver shows (the founder: `TOKEN_CA`, else `FOUNDER_WALLET`'s first coin, else the first coin launched from `/admin`) gets real numbers, read by the server and shared by every visitor (`live.js`, `GET /api/live`):

- **Bonding curve** progress and SOL raised, for pump.fun and LaunchLab coins, read from the chain.
- **Price, market cap, liquidity, 24h volume** from DexScreener once the coin has a pair (mainnet). Before that, price and market cap come from the curve, in SOL, or in dollars using SOL's price from Coinbase, CoinGecko or Binance.
- **Safety scan**: mint and freeze authority, the dev wallet's share, the top 10 wallets' share (the curve left out), and wallets that bought in the launch block.
- **Buys and sells**, read from the transactions that touch the coin. Transfers without SOL going the other way are left out. The dev's trades are tagged.
- **Holder count** only on a Helius `RPC_URL`.

It polls about every 6 seconds for trades and every minute for the chain, and only while someone has had the page open in the last 90 seconds. Use a private `RPC_URL` on mainnet; the public one rate-limits.

Where it shows: the ticker in the status bar, the decode status program, the 3D receiver view and its sound, and the terminal, where real buys print as `>> page` lines and sells as `~~ static` (`tape off` stops them), plus `scan` and `price`.

## Share cards

Every game result has **Share on X** and **Copy link**. The link (`/s/<game>/<score>/<handle>`) is a page with a 1200 × 630 preview image (`/og/...png`) showing the score, drawn on the server in the receiver look (`card.js`, VT323 glyphs in `assets/vt323-atlas.json`). The home page's preview is `/og.png`: NIGHTJAR over a waveform, the decode % once the coin is live, and the ticker. Set `PUBLIC_URL` so preview links point at your domain.

## Launch your own coin (`/launch`)

The **launch a coin** button in the dock (or the `launch` command) opens `/launch`, where any visitor can launch their own coin on pump.fun or Raydium LaunchLab from their own wallet. It runs the same checked, dry-run launch as `/admin`, with your fees built in: LaunchLab coins must use your `PLATFORM_ID` platform, and pump.fun coins must give `PLATFORM_WALLET` its `PUMP_PLATFORM_BPS` share of creator fees, or the server will not confirm them.

Visitor coins are kept in their own list (`DATA_DIR/public-<network>.json`) and shown under Recent launches. They never become the coin that drives NIGHTJAR. Their metadata does not link to this site, and names or tickers that copy the site's coin (`NIGHTJAR`, `TOKEN_SYMBOL`) are refused. Sign-ins, uploads and RPC calls are rate limited per address. While public launches are on, the RPC proxy answers visitors too (the launch needs it), limited to the calls a launch makes; with `PUBLIC_LAUNCH=off` it is admin only again.

