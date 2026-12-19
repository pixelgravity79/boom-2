/* Race netcode bench: how smoothly do opponents fly in a race, side by side and while spectating,
 * over a bad network? It loads the game in Playwright (phone emulation) with a fake claude.ai `room`
 * whose deliveries go through a network model (60-300 ms latency drifting per link, jitter, bursts,
 * 5% drops, occasional 800 ms freezes, coalesced deliveries), and bot opponents that fly the shared
 * course with the engine's own autopilot (E.policy) and publish presence the way the game does
 * (protocol v2: {st,d,y,sc,sh} every 4 ticks; v3: the game's own FlappyNet sender, when the page has it).
 * Every frame the game reports where it drew each opponent (window.__raceProbe); the bench compares
 * that with the bots' true flights:
 *   path error  how far the drawn height is from the bot's real height at the drawn spot on the course
 *   lag         how long ago the bot really was where it is drawn
 *   jumps       frames where the drawn flier leaps off its path (> 3 px) or along the course (> 2x speed, or backwards)
 *   stalls      frames where the drawn flier doesn't move along the course while the bot does
 *   world       spectating: a drawn pipe's screen x plus the camera's course distance must stay put; any
 *               change means the pipes and the camera disagree (counted when it moves more than 0.5 px)
 *   frame cost  time spent in the game's frame callback; long frames = gaps over 25 ms
 *
 * Run: node tools/race-netbench.js [--root DIR] [--secs 25] [--bots 3] [--view side|watch|both]
 *                                  [--proto auto|2] [--net bad|good|none] [--seed N] [--json FILE]
 *   --root DIR   game folder to test (default: this repo); point it at an export of an older commit to compare
 *   --proto 2    make the bots speak the old protocol even if the game has FlappyNet (old peers in a new game)
 *   --opt JSON   options passed to every FlappyNet.replay (tuning: {"pct":0.9,"lead":1.5,"extrap":42})
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf('--' + name); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const ROOT = path.resolve(opt('root', path.join(__dirname, '..')));
const SECS = +opt('secs', 25), BOTS = +opt('bots', 3), VIEW = opt('view', 'both'), PROTO = opt('proto', 'auto'), NET = opt('net', 'bad');
const SEED = +opt('seed', 7), JSON_OUT = opt('json', ''), NET_OPT = JSON.parse(opt('opt', '{}'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function serve() {
  const srv = http.createServer((req, res) => {
    const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// ------------------------------------------------------------------ in the page: fake room, network, bots, probes
function benchInit(cfg) {
  const STEP = 1000 / 60;
  const rng = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
  const B = window.__bench = { cfg, bots: [], probe: [], cost: [], frameT: [], world: [], measuring: false, switches: [], net: { sent: 0, dropped: 0, delivered: 0, fires: 0, bytes: 0, maxBytes: 0, latSum: 0 } };
  if (cfg.netOpt && Object.keys(cfg.netOpt).length) {
    document.addEventListener('DOMContentLoaded', () => { // tuning: options for every replay the game makes
      const N = window.FlappyNet; if (!N) return;
      const orig = N.replay; N.replay = (seed, o) => orig(seed, Object.assign({}, cfg.netOpt, o));
    });
  }
  const NETS = {
    bad: { lat0: 60, lat1: 300, jitter: 80, drop: 0.05, burst: 0.015, freezeEvery: [8000, 14000], freezeMs: 800 },
    good: { lat0: 40, lat1: 80, jitter: 15, drop: 0, burst: 0, freezeEvery: null, freezeMs: 0 },
    none: { lat0: 0, lat1: 0, jitter: 0, drop: 0, burst: 0, freezeEvery: null, freezeMs: 0 },
  };
  const NP = NETS[cfg.net] || NETS.bad;

  // frame cost: time inside the game's frame callback
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => {
    if (cb.name !== 'frame') { cb(t); return; }
    B.now = t;
    const a = performance.now(); cb(t);
    if (B.measuring) { B.cost.push(performance.now() - a); B.frameT.push(t); const lf = window.FlappyLab.lastFrame(); B.world.push([t, lf.id, lf.pipe]); }
  });
  window.__raceProbe = (kind, peer, x, y, at) => {
    if (!B.measuring) return;
    const bi = B.bots.findIndex((b) => b.peer === peer);
    B.probe.push([B.now, kind, bi, x, y, at]);
  };

  // ---- fake claude.ai room (same contract as tests/mock-room.js), with the bots as the other peers
  const rooms = new Map();
  function makeRoom(name) {
    const st = { name, mine: {}, mineAt: Date.now(), others: new Map(), handlers: new Set(), snapshot: Object.freeze([]), fireT: 0 };
    const freeze = (o) => Object.freeze(JSON.parse(JSON.stringify(o)));
    st.snap = () => {
      const arr = [Object.freeze({ peer: 'me', by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: freeze(st.mine), updatedAt: st.mineAt })];
      for (const [peer, v] of st.others) arr.push(Object.freeze({ peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: freeze(v.presence), updatedAt: v.at }));
      return (st.snapshot = Object.freeze(arr));
    };
    // the platform hands over whatever is newest when it gets round to it: several deliveries in one go show only the last
    st.fire = () => { if (st.fireT) return; st.fireT = setTimeout(() => { st.fireT = 0; B.net.fires++; const peers = st.snap(); for (const h of st.handlers) h({ peers, joined: [], left: [], updated: [] }); }, 12); };
    st.api = {
      name,
      presence(patch) { for (const k of Object.keys(patch)) { if (patch[k] === null) delete st.mine[k]; else st.mine[k] = JSON.parse(JSON.stringify(patch[k])); } st.mineAt = Date.now(); st.fire(); return Promise.resolve(); },
      peers: () => st.snapshot,
      onPeers(h) { st.handlers.add(h); setTimeout(() => { const p = st.snap(); h({ peers: p, joined: p, left: [], updated: [] }); }, 0); return () => st.handlers.delete(h); },
      connected: () => true,
      onConnection(h) { setTimeout(() => h(true), 0); return () => {}; },
      emit: () => Promise.resolve(), on: () => () => {},
      leave() { rooms.delete(name); st.handlers.clear(); return Promise.resolve(); },
    };
    return st;
  }
  const lobby = makeRoom('__lobby'); rooms.set('__lobby', lobby);
  const roomOf = (name) => { if (!rooms.has(name)) rooms.set(name, makeRoom(name)); return rooms.get(name); };
  const room = Object.assign({}, lobby.api, { async join(name) { return roomOf(name).api; } });
  window.claude = { use: async (n) => (n === 'room' ? room : null) };

  // ---- the network between each bot and this page
  const queue = [];
  function link(seed) { const r = rng(seed); return { r, lat: NP.lat0 + (NP.lat1 - NP.lat0) * r() * 0.5, last: 0, freezeAt: NP.freezeEvery ? performance.now() + 4000 + r() * 5000 : Infinity, freezeEnd: 0, holdUntil: 0 }; }
  function transmit(bot) {
    const L = bot.link, r = L.r, t = performance.now(), body = JSON.stringify(bot.pres);
    B.net.sent++; B.net.bytes += body.length; B.net.maxBytes = Math.max(B.net.maxBytes, body.length); bot.sent++; bot.bytes += body.length;
    L.lat = Math.min(NP.lat1, Math.max(NP.lat0, L.lat + (r() - 0.5) * 18));
    if (r() < NP.drop) { B.net.dropped++; return; }
    let at = t + L.lat + r() * r() * NP.jitter;
    if (t >= L.freezeAt) { L.freezeEnd = L.freezeAt + NP.freezeMs; L.freezeAt += NP.freezeEvery[0] + r() * (NP.freezeEvery[1] - NP.freezeEvery[0]); }
    if (t < L.freezeEnd) at = Math.max(at, L.freezeEnd + L.lat * 0.5);
    if (r() < NP.burst) L.holdUntil = t + 150 + r() * 250;
    if (t < L.holdUntil) at = Math.max(at, L.holdUntil);
    at = Math.max(at, L.last); L.last = at; // one connection: in order
    queue.push({ at, bot, body, t });
  }
  setInterval(() => {
    const t = performance.now();
    for (let i = 0; i < queue.length; i++) {
      const m = queue[i]; if (m.at > t) continue;
      queue.splice(i--, 1); B.net.delivered++; B.net.latSum += t - m.t;
      const st = rooms.get(m.bot.room); if (!st) continue;
      st.others.set(m.bot.peer, { presence: JSON.parse(m.body), at: Date.now() }); st.fire();
    }
  }, 2);

  // ---- bots: the engine's own autopilot, each a little different, publishing like the game does
  function publish(bot, patch) {
    for (const k of Object.keys(patch)) { if (patch[k] === null) delete bot.pres[k]; else bot.pres[k] = patch[k]; }
    transmit(bot);
  }
  B.setup = (n, roomName, proto) => {
    const E = window.FlappyEngine, P = window.FlappyProgress;
    const v3 = proto !== 2 && window.FlappyNet && typeof window.FlappyNet.sender === 'function';
    B.proto = v3 ? 3 : 2;
    roomOf(roomName);
    for (let i = 0; i < n; i++) {
      const bot = { i, peer: 'bot' + i, room: roomName, nick: 'Bot' + (i + 1), link: link(cfg.seed * 977 + i * 131 + 1), r: rng(cfg.seed * 31 + i * 7 + 3), s: null, startT: 0, flying: false, sent: 0, bytes: 0,
        horizon: [46, 34, 60, 40, 52, 30, 56, 44][i % 8], y0: 300 + [0, -9, 8, -4, 5, -12, 11, 2][i % 8], truth: { T: [], d: [], y: [] }, deadAt: -1, sender: v3 ? window.FlappyNet.sender() : null, crashAt: Infinity, pend: 0 };
      bot.pres = { ff: 1, v: v3 ? window.FlappyNet.V : 2, nick: bot.nick, ch: P.CHARACTERS[(i + 1) % P.CHARACTERS.length].id, j: Date.now() - 60000 + i, st: 'wait', rid: null, d: 0, y: 300, sc: 0, race: null };
      B.bots.push(bot); transmit(bot);
    }
    return B.proto;
  };
  // the host announces the race; everyone counts down 3-2-1 (3 x 560 ms) and flies
  B.startRace = (seed, rid) => {
    const t = performance.now();
    for (const bot of B.bots) {
      bot.s = window.FlappyEngine.create(seed); bot.s.events = null; bot.s.y = bot.s.py = bot.y0;
      bot.startT = t + 1680 + 20 + bot.r() * 60; bot.flying = true;
      bot.truth = { T: [bot.startT], d: [0], y: [bot.y0] };
      if (bot.sender) bot.sender.start(bot.y0);
      publish(bot, Object.assign({ st: 'fly', rid, d: 0, y: 300, sc: 0 }, bot.sender ? bot.sender.reset() : {}, bot.i === 0 ? { race: { id: rid, seed } } : {}));
    }
  };
  B.crashBot = (i, afterMs) => { B.bots[i].crashAt = performance.now() + afterMs; };
  function stepBot(bot) {
    const E = window.FlappyEngine, s = bot.s;
    let flap = false;
    if (performance.now() < bot.crashAt) {
      // a human-ish pilot: the autopilot's call, sometimes a couple of ticks late
      if (bot.pend > 0) { if (--bot.pend === 0) flap = true; }
      else if (E.policy(s, bot.horizon)) { if (bot.r() < 0.2) bot.pend = 1 + Math.floor(bot.r() * 2); else flap = true; }
    }
    E.step(s, flap);
    bot.truth.T.push(bot.startT + s.tick * STEP); bot.truth.d.push(s.dist); bot.truth.y.push(s.y);
    if (s.dead) {
      bot.flying = false; bot.deadAt = s.tick;
      publish(bot, bot.sender ? bot.sender.final(s) : { st: 'out', d: Math.round(s.dist), y: Math.round(s.y), sc: s.score });
      return;
    }
    if (bot.sender) { const patch = bot.sender.patch(s); if (patch) publish(bot, patch); }
    else if (s.tick % 4 === 0) publish(bot, { st: 'fly', d: Math.round(s.dist), y: Math.round(s.y * 10) / 10, sc: s.score, sh: s.shield ? 1 : 0 });
  }
  setInterval(() => { for (const bot of B.bots) if (!bot.flying || performance.now() < bot.startT) transmit(bot); }, 1000); // heartbeat (a dropped hello isn't lost for good)
  setInterval(() => {
    const t = performance.now();
    for (const bot of B.bots) {
      if (!bot.flying || t < bot.startT) continue;
      const due = Math.floor((t - bot.startT) / STEP);
      for (let n = 0; bot.flying && bot.s.tick < due && n < 8; n++) stepBot(bot);
    }
  }, 4);
}

// ------------------------------------------------------------------ analysis
const CX = require(path.join(ROOT, 'engine.js')).config.x;
const pct = (arr, p) => { if (!arr.length) return 0; const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1) + 0.5))]; };
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const r2 = (v) => Math.round(v * 100) / 100;

function analyse(data, kinds, label) {
  const { probe, bots, cost, frameT, switches } = data;
  const STEP = 1000 / 60;
  const truthAt = (b, d) => { // course distance -> the bot's real height and the time it was there
    const tr = bots[b].truth, D = tr.d, n = D.length;
    if (n < 2 || d < D[0] || d > D[n - 1]) return null;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (D[m] <= d) lo = m; else hi = m; }
    const u = D[hi] > D[lo] ? (d - D[lo]) / (D[hi] - D[lo]) : 0;
    return { y: tr.y[lo] + (tr.y[hi] - tr.y[lo]) * u, T: tr.T[lo] + (tr.T[hi] - tr.T[lo]) * u, speed: D[hi] - D[lo] };
  };
  const progressAt = (b, t) => { const tr = bots[b].truth; return t >= tr.T[0] && (bots[b].deadAt < 0 || t <= tr.T[tr.T.length - 1]); };
  const nearSwitch = (t) => switches.some((w) => t > w - 100 && t < w + 400);
  const err = [], lag = [], camJ = [];
  let n = 0, ahead = 0, jumpsY = 0, jumpsX = 0, stalls = 0, longest = 0, camStalls = 0, camJumps = 0, camN = 0;
  const seq = new Map();
  for (const [t, kind, b, x, y, at] of probe) {
    if (!kinds.includes(kind) || b < 0 || nearSwitch(t)) continue;
    const d = x - CX + at, tr = truthAt(b, d);
    if (!tr) { ahead++; continue; }
    n++;
    const e = y - tr.y; err.push(Math.abs(e)); lag.push(t - tr.T);
    const key = kind + ':' + b, prev = seq.get(key);
    if (prev && t - prev.t < 40 && progressAt(b, t)) {
      const frames = (t - prev.t) / STEP, dd = d - prev.d, want = tr.speed * frames;
      if (Math.abs(e - prev.e) > 3) jumpsY++;
      if (dd > want * 2 + 2 || dd < -1) jumpsX++;
      if (dd < want * 0.2) { stalls++; prev.still += t - prev.t; longest = Math.max(longest, prev.still); } else prev.still = 0;
      if (kind === 2) { // the camera follows the watched flier: the whole world moves with `at`
        camN++; const da = at - prev.at;
        if (da < want * 0.2) camStalls++;
        if (da > want * 2 + 2 || da < -1) camJumps++;
        camJ.push(Math.abs(da - want));
      }
      prev.t = t; prev.d = d; prev.e = e; prev.at = at;
    } else seq.set(key, { t, d, e, at, still: 0 });
  }
  const iv = []; for (let i = 1; i < frameT.length; i++) iv.push(frameT[i] - frameT[i - 1]);
  const secs = frameT.length > 1 ? (frameT[frameT.length - 1] - frameT[0]) / 1000 : 1;
  const out = {
    view: label, samples: n, notYetThere: ahead,
    pathErrMean: r2(mean(err)), pathErrP95: r2(pct(err, 0.95)), pathErrMax: r2(err.length ? Math.max(...err) : 0),
    lagMean: Math.round(mean(lag)), lagP95: Math.round(pct(lag, 0.95)),
    jumpsY, jumpsX, jumpsPerMin: r2(((jumpsY + jumpsX) / Math.max(1, secs)) * 60),
    stallPct: r2((stalls / Math.max(1, n)) * 100), longestStallMs: Math.round(longest),
    frameMs: r2(mean(cost)), frameMsP95: r2(pct(cost, 0.95)), frameMsP99: r2(pct(cost, 0.99)), longFrames: iv.filter((v) => v > 25).length, fps: r2(frameT.length / secs),
  };
  if (kinds.includes(2)) {
    Object.assign(out, { camStallPct: r2((camStalls / Math.max(1, camN)) * 100), camJumps, camErrMean: r2(mean(camJ)) });
    const camAt = new Map(); for (const [t, kind, , , , at] of probe) if (kind === 2) camAt.set(t, at);
    let wj = 0, wmax = 0, prev = null;
    for (const [t, id, px] of data.world || []) {
      const at = camAt.get(t); if (at === undefined || px === null || nearSwitch(t)) { prev = null; continue; }
      const v = px - CX + at;
      if (prev && prev.id === id) { const dv = Math.abs(v - prev.v); wmax = Math.max(wmax, dv); if (dv > 0.5) wj++; }
      prev = { id, v };
    }
    Object.assign(out, { worldJumps: wj, worldStepMax: r2(wmax) });
  }
  const sent = bots.reduce((a, b) => a + b.sent, 0), bytes = bots.reduce((a, b) => a + b.bytes, 0), up = Math.max(1, data.botSecs);
  Object.assign(out, { netLatencyMean: Math.round(data.net.latSum / Math.max(1, data.net.delivered)), lagOverNetwork: Math.round(mean(lag) - data.net.latSum / Math.max(1, data.net.delivered)), proto: data.proto, sendsPerSecPerBot: r2(sent / bots.length / up), bytesPerSecPerBot: Math.round(bytes / bots.length / up), maxMsgBytes: data.net.maxBytes, delivered: data.net.delivered, dropped: data.net.dropped, replay: data.replay || null });
  return out;
}

// ------------------------------------------------------------------ scenarios
async function scenario(browser, url, view) {
  const ctx = await browser.newContext(devices['iPhone 13']);
  await ctx.addInitScript(benchInit, { seed: SEED, net: NET, netOpt: NET_OPT });
  await ctx.addInitScript(() => { try { localStorage.setItem('flappy-fellas-nick', 'You'); } catch (e) { /* fine */ } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
  await page.waitForTimeout(400);
  const seed = 1234567 + SEED, rid = 'rbench' + SEED;
  const proto = await page.evaluate(([n, p]) => window.__bench.setup(n, 'race-camp-4242', p), [BOTS, PROTO === '2' ? 2 : 3]);
  const joinRoom = async () => {
    await page.click('#raceBtn');
    await page.waitForFunction(() => FlappyLab.race().avail === true, null, { timeout: 5000 });
    await page.fill('#raceCode', '4242'); await page.click('#raceJoin');
    await page.waitForFunction((n) => FlappyLab.race().players.length === n, BOTS + 1, { timeout: 8000 });
  };
  if (view === 'side') {
    await joinRoom();
    await page.waitForTimeout(1700); // the room has settled: a race announced now pulls us in
    await page.evaluate(([sd, id]) => window.__bench.startRace(sd, id), [seed, rid]);
    await page.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 8000 });
    await page.evaluate(() => FlappyLab.autopilot(true));
    await page.waitForTimeout(2500);
  } else {
    await page.evaluate(([sd, id]) => window.__bench.startRace(sd, id), [seed, rid]);
    await page.waitForTimeout(5000); // arrive late, while the race is on
    await joinRoom();
    await page.waitForSelector('#raceWatch:not([hidden])', { timeout: 8000 });
    await page.click('#raceWatch');
    await page.waitForFunction(() => FlappyLab.mode() === 'watch', null, { timeout: 8000 });
    await page.waitForTimeout(1500);
  }
  await page.evaluate(() => { window.__bench.measuring = true; window.__bench.mStart = performance.now(); });
  if (view === 'watch') { // switch fliers twice on the way, like a spectator would
    for (let i = 0; i < 2; i++) {
      await page.waitForTimeout((SECS * 1000) / 3);
      await page.evaluate(() => window.__bench.switches.push(performance.now()));
      await page.keyboard.press('ArrowRight');
    }
    await page.waitForTimeout((SECS * 1000) / 3);
  } else await page.waitForTimeout(SECS * 1000);
  const data = await page.evaluate(() => {
    const B = window.__bench; B.measuring = false;
    const rs = window.FlappyLab.race();
    return { probe: B.probe, cost: B.cost, frameT: B.frameT, world: B.world, switches: B.switches, net: B.net, proto: B.proto, botSecs: (performance.now() - Math.min(...B.bots.map((b) => b.startT))) / 1000,
      bots: B.bots.map((b) => ({ truth: b.truth, deadAt: b.deadAt, sent: b.sent, bytes: b.bytes })), replay: rs && rs.net ? rs.net : null, mode: window.FlappyLab.mode() };
  });
  data.proto = proto;
  await ctx.close();
  if (errors.length) console.log('  page errors: ' + errors.slice(0, 3).join(' | '));
  return { data, errors };
}

(async () => {
  const srv = await serve();
  const file = fs.existsSync(path.join(ROOT, 'index.html')) ? '/index.html' : '/dist/index.html';
  const url = 'http://127.0.0.1:' + srv.address().port + file;
  const browser = await chromium.launch();
  console.log('race-netbench: ' + ROOT + file + ' · ' + BOTS + ' bots · ' + SECS + ' s · net ' + NET + ' · proto ' + PROTO);
  const results = [];
  for (const view of VIEW === 'both' ? ['side', 'watch'] : [VIEW]) {
    const { data, errors } = await scenario(browser, url, view);
    const kinds = view === 'side' ? [0] : [2, 1];
    const r = analyse(data, kinds, view === 'side' ? 'side by side' : 'spectating');
    r.errors = errors.length;
    if (view === 'watch') { r.watched = analyse(data, [2], 'watched flier'); r.others = analyse(data, [1], 'others while watching'); }
    results.push(r);
    console.log('\n' + r.view + ' (bots speak v' + r.proto + ')');
    const show = (o) => console.log('  path error ' + o.pathErrMean + ' px avg, ' + o.pathErrP95 + ' p95, ' + o.pathErrMax + ' max · lag ' + o.lagMean + ' ms avg, ' + o.lagP95 + ' p95 · jumps ' + o.jumpsY + ' off-path + ' + o.jumpsX + ' along (' + o.jumpsPerMin + '/min) · stalls ' + o.stallPct + '% (longest ' + o.longestStallMs + ' ms) · samples ' + o.samples + (o.notYetThere ? ' (+' + o.notYetThere + ' drawn past where the bot was)' : ''));
    if (r.watched) { console.log(' watched flier:'); show(r.watched); console.log('  camera: stalls ' + r.watched.camStallPct + '% · jumps ' + r.watched.camJumps + ' · avg step error ' + r.watched.camErrMean + ' px · pipes vs camera: ' + r.watched.worldJumps + ' jumps (largest ' + r.watched.worldStepMax + ' px)'); console.log(' others:'); show(r.others); } else show(r);
    console.log('  frame ' + r.frameMs + ' ms avg, ' + r.frameMsP95 + ' p95, ' + r.frameMsP99 + ' p99 · ' + r.longFrames + ' long frames · ' + r.fps + ' fps');
    console.log('  lag beyond the network itself: ' + r.lagOverNetwork + ' ms (network delivery ' + r.netLatencyMean + ' ms avg)');
    console.log('  network: ' + r.sendsPerSecPerBot + ' updates/s per bot, ' + r.bytesPerSecPerBot + ' B/s per bot, biggest message ' + r.maxMsgBytes + ' B · ' + r.delivered + ' delivered, ' + r.dropped + ' dropped' + (r.replay ? ' · replay ' + JSON.stringify(r.replay) : ''));
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ root: ROOT, bots: BOTS, secs: SECS, net: NET, proto: PROTO, results }, null, 1));
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
