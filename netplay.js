/* Flappy Fellas — race netcode (protocol v3): what a racer sends, and how an opponent's flight is replayed.
 * No browser dependencies (UMD): the game and the Node tests run this exact code.
 *
 * Every racer flies the same deterministic course (shared seed), so a flight is fully described by its
 * start height and the ticks it flapped at (engine.js replays those exactly; the Daily ghost does the same).
 * So besides the old fields (st, d, y, sc, sh) every presence update carries the sender's sim tick k, its
 * start height y0 and every flap tick of the last 3 seconds (f, as offsets from fb, the first tick the list
 * covers). The windows overlap from update to update, so an update the platform coalesces or drops loses
 * nothing. y, vy, sh and iv at tick k come along to check the replay against, and to pick a flight up
 * mid-race (late joiners, or a gap longer than the window).
 *
 * The receiver steps one engine per opponent through the ticks it knows, a small adaptive delay behind the
 * newest one, and draws it between steps like the player's own flier. The delay is a jitter buffer driven by
 * the sender's ticks, not by arrival times: for each update it notes how far behind the newest tick then
 * known the view would have had to be to never run dry, and keeps a high percentile of the last 3 seconds.
 * When updates run late anyway, a scratch copy of the engine flies on with the engine's own reflex pilot
 * (the course itself is exact; only the flaps are guessed) for up to ~0.7 s, then waits. Corrections and
 * resyncs blend in over a few frames instead of jumping.
 */
(function (root, factory) {
  const api = factory(root.FlappyEngine || (typeof require === 'function' ? require('./engine.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlappyNet = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, (E) => {
  'use strict';
  const C = E.config, STEP = 1000 / 60;
  const V = 3;           // race protocol version
  const WINDOW = 180;    // flap history in each update, in ticks (3 s): rides out coalesced and dropped updates and short freezes
  const EVERY = 2;       // send every 2nd tick (30 a second), and right after a flap
  const LEAD = 1.5;      // ticks kept in hand on top of the jitter estimate (1 to draw between steps, 0.5 slack)
  const PCT = 0.85;      // the delay covers this share of recent updates; later ones are bridged by prediction
  const EXTRAP = 42;     // when updates run late: predict at most this many ticks past the newest known one, then wait
  const SPAN = 3000;     // ms of updates the jitter estimate looks back over
  const SNAP = 150;      // more than this many ticks behind (2.5 s): jump instead of fast-forwarding
  const TOL = 0.05;      // px: the sender rounds y and vy to 0.01; more than this off means the replay drifted
  // Presence comes from anyone in the room, so the work an update can cause is capped: a claimed tick past MAXK
  // (20 minutes of flight, far beyond any real run) is not replayed (that racer is drawn the v2 way), and one frame
  // steps an opponent's exact flight at most STEPS ticks (a big catch-up spreads over a few frames).
  const MAXK = 72000;
  const STEPS = 1200;
  const r2 = (v) => Math.round(v * 100) / 100;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const isTick = (v) => typeof v === 'number' && v >= 0 && v <= 1e8 && Math.floor(v) === v;
  const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : d);

  // ---------------------------------------------------------------- sending
  /** One per racer. patch(s) after every sim step returns a presence patch when one is due, else null. */
  function sender() {
    let y0 = 300, last = -99;
    function fields(s, st) {
      const fb = Math.max(0, s.tick - WINDOW), ft = s.flapTicks;
      let i = ft.length;
      while (i > 0 && ft[i - 1] >= fb) i--;
      const f = new Array(ft.length - i);
      for (let j = i; j < ft.length; j++) f[j - i] = ft[j] - fb;
      // d, y, sc, sh are what v2 games read; k, y0, fb, f, vy, iv are v3
      return { st, d: Math.round(s.dist), y: r2(s.y), sc: s.score, sh: s.shield ? 1 : 0, k: s.tick, y0, fb, f, vy: r2(s.vy), iv: s.invuln > 0 ? s.invuln : 0 };
    }
    return {
      /** at take-off: the start height (it follows the ready-screen bob, so it differs per player) */
      start(y) { y0 = y; last = -99; },
      /** fields for a fresh race (sent with st: 'fly' at the countdown): nothing flown yet */
      reset() { last = -99; return { k: 0, fb: 0, f: [], vy: 0, iv: 0 }; },
      patch(s, force) {
        const ft = s.flapTicks, flapped = ft.length > 0 && ft[ft.length - 1] === s.tick - 1;
        if (!force && !flapped && s.tick - last < EVERY) return null;
        last = s.tick;
        return fields(s, 'fly');
      },
      /** the last word: crashed (or quit) at tick k, with the flaps that led there */
      final(s) { last = s.tick; return fields(s, 'out'); },
    };
  }

  /** The v3 part of a presence object, checked (null for older games or anything malformed). */
  function read(pr) {
    if (!pr || typeof pr !== 'object' || !(num(pr.v, 0, 999, 0) >= 3)) return null;
    const k = pr.k, fb = pr.fb, f = pr.f;
    if (!isTick(k) || k > MAXK || !isTick(fb) || fb > k || !Array.isArray(f) || f.length > 600) return null;
    for (let i = 0, prev = -1; i < f.length; i++) { const x = f[i]; if (!isTick(x) || x <= prev || fb + x >= k) return null; prev = x; }
    return { k, fb, f, y0: num(pr.y0, -200, 900, 300), y: num(pr.y, -200, 900, 300), vy: num(pr.vy, -60, 60, 0), sh: pr.sh === 1, iv: num(pr.iv, 0, 10000, 0) | 0, sc: num(pr.sc, 0, 1e6, 0) | 0, st: pr.st === 'out' ? 'out' : 'fly' };
  }

  // ---------------------------------------------------------------- replaying one opponent
  const sortBuf = new Float64Array(256);
  // copy a state into a scratch one, reusing its objects (the prediction is re-made whenever new flaps arrive)
  const SCAL = ['seed', 'startSeed', 'tick', 'y', 'vy', 'py', 'score', 'passed', 'mallows', 'crossed', 'spawned', 'speed', 'dist', 'sinceSpawn', 'dead', 'deathCause', 'deathTick', 'shield', 'invuln', 'lastShieldAt', 'perfectStreak', 'bestPerfectStreak', 'perfects', 'nearMisses', 'flaps', 'ceilingTouches'];
  const PIPE = ['id', 'x', 'px', 'kind', 'base', 'gap', 'amp', 'w', 'phase', 'milestone', 'scored', 'crossed', 'minClear', 'gy', 'pgy', 'g', 'pg', 'nearChecked'];
  const ITEM = ['kind', 'x', 'px', 'y', 'taken', 'id'];
  function copyList(dl, sl, keys) {
    for (let i = 0; i < sl.length; i++) {
      if (i === dl.length) dl.push({});
      const d = dl[i], o = sl[i];
      for (let j = 0; j < keys.length; j++) d[keys[j]] = o[keys[j]];
    }
    dl.length = sl.length;
  }
  // engine.js's reflex pilot without its per-call closure (it runs every frame while a guess is shown)
  function reflex(s) {
    let p = null;
    for (let i = 0; i < s.pipes.length; i++) { const q = s.pipes[i]; if (q.x + C.pipeWidth >= C.x - C.radius) { p = q; break; } }
    let target = 300;
    if (p && p.x - C.x < 260) target = E.gapCenter(p, s.tick + Math.min(Math.max(0, (p.x + C.pipeWidth / 2 - C.x) / s.speed), 40)) + 4;
    return s.y > target + 6 && s.vy > -1.5;
  }
  function copyState(d, o) {
    for (let j = 0; j < SCAL.length; j++) d[SCAL[j]] = o[SCAL[j]];
    copyList(d.pipes, o.pipes, PIPE); copyList(d.items, o.items, ITEM);
    d.flapTicks.length = 0; d.events = null;
    return d;
  }
  /**
   * replay(seed): feed it read() results with their arrival time (ingest), call advance(now) once a frame,
   * then draw from .disp (and, for spectating, render the course from .eng at .disp.al). Times are ms on one
   * clock (performance.now() in the game). No allocations per frame.
   */
  function replay(seed, opt) {
    const o = opt || {}, extrap = o.extrap !== undefined ? o.extrap : EXTRAP, pct = o.pct !== undefined ? o.pct : PCT, lead = o.lead !== undefined ? o.lead : LEAD;
    let eng = null;                 // the opponent's flight, stepped through known ticks only
    let xs = null, xsFrom = -1;     // a guess past the newest known tick: a copy of eng flown on by the reflex pilot
    let kc = 0;                     // every flap before tick kc is known
    let endK = Infinity;            // they reported 'out' at this tick
    let lastFlap = -99;
    const FQ = 1024, fq = new Int32Array(FQ); let fh = 0, ft = 0; // flap ticks still to replay (ascending)
    const RN = 32, rk = new Float64Array(RN).fill(-1), ry = new Float64Array(RN), rvy = new Float64Array(RN), rsh = new Uint8Array(RN), riv = new Int32Array(RN), rsc = new Int32Array(RN);
    let ri = 0;                     // reported states, to check the replay against when it gets there
    const GN = 128, gs = new Float64Array(GN), ga = new Float64Array(GN);
    let gn = 0, gi = 0, G = 0, lastAt = -1e9;
    let P = NaN, lastT = NaN, errY = 0, errD = 0;
    let rawY = 300, rawD = 0, rawVy = 0, rawAl = 1, rawEx = 0, rawOut = false;
    const stats = { reseeds: 0, corrections: 0, extrapFrames: 0, holdFrames: 0, snaps: 0, frames: 0, updates: 0, stale: 0 };
    const disp = { live: false, y: 300, d: 0, dRaw: 0, vy: 0, tick: 0, al: 1, out: false, outAt: 0, shield: false, score: 0, flap: 0, ex: 0, delay: 0 };

    function sample(at, before) {
      if (at - lastAt > 4) { // updates handed over together count once: the first of them already saw the wait
        gs[gi] = at / STEP - before; ga[gi] = at; gi = (gi + 1) % GN; if (gn < GN) gn++;
        let n = 0;
        for (let j = 0; j < gn; j++) if (ga[j] > at - SPAN) sortBuf[n++] = gs[j];
        for (let a = 1; a < n; a++) { const v = sortBuf[a]; let b = a - 1; while (b >= 0 && sortBuf[b] > v) { sortBuf[b + 1] = sortBuf[b]; b--; } sortBuf[b + 1] = v; }
        if (n) G = sortBuf[Math.min(n - 1, Math.floor(pct * (n - 1) + 0.5))];
      }
      lastAt = at;
    }
    function pushFlaps(u, from) {
      for (let i = 0; i < u.f.length; i++) {
        const t = u.fb + u.f[i];
        if (t < from || t < eng.tick) continue;
        if (ft - fh >= FQ) fh++; // can't happen at human tap rates; the report check fixes the drift if it ever does
        fq[ft++ % FQ] = t;
      }
    }
    function stepOnce() {
      const t = eng.tick;
      while (fh < ft && fq[fh % FQ] < t) fh++;
      const flap = fh < ft && fq[fh % FQ] === t;
      if (flap) { fh++; lastFlap = t; }
      E.step(eng, flap);
      if (eng.dead) return;
      for (let j = 0; j < RN; j++) {
        if (rk[j] !== eng.tick) continue;
        if (Math.abs(eng.y - ry[j]) > TOL || Math.abs(eng.vy - rvy[j]) > TOL || eng.shield !== (rsh[j] === 1)) {
          withBlend(() => { eng.y = ry[j]; eng.vy = rvy[j]; eng.shield = rsh[j] === 1; eng.invuln = riv[j]; eng.score = rsc[j]; });
          stats.corrections++;
        }
      }
    }
    // bring the engines up to the shown tick: the exact one as far as the known flaps go, the guess the rest of the way
    function stepTo(m) {
      for (let n = STEPS; n > 0 && eng.tick < m && eng.tick < kc && eng.tick < endK && !eng.dead; n--) stepOnce();
      if (eng.tick < m && !eng.dead && eng.tick < endK) {
        const g = Math.min(m, eng.tick + extrap); // the guess never runs more than `extrap` ticks past the exact flight
        if (!xs) xs = copyState(E.create(seed), eng);
        if (xsFrom !== eng.tick || xs.tick > g) { copyState(xs, eng); xsFrom = eng.tick; }
        while (xs.tick < g && !xs.dead) E.step(xs, reflex(xs));
      }
    }
    function raw() {
      const m = Math.floor(P) + 1, fr = P - (m - 1);
      let q = eng;
      if (eng.tick >= m) { rawY = eng.tick === m ? eng.py + (eng.y - eng.py) * fr : eng.y; rawVy = eng.vy; rawEx = 0; }
      else if (eng.dead || eng.tick >= endK) { rawY = eng.y; rawVy = 0; rawEx = 0; }
      else { q = xs; rawY = xs.tick === m ? xs.py + (xs.y - xs.py) * fr : xs.y; rawVy = xs.vy; rawEx = m - eng.tick; } // predicted
      const pd = q.dead || q.tick >= endK ? Math.min(P, q.tick) : P;
      rawD = q.dist + q.speed * (pd - q.tick);       // the course runs at its own pace until the flier is down
      rawAl = clamp(pd - (q.tick - 1), 0, 1);
      view = q;
      rawOut = (eng.dead && P >= eng.tick) || P >= endK;
    }
    let view = null;
    // a change to what is shown (a correction, a resync) blends in instead of jumping; after a long gap
    // (more than ~a third of a second of course) it is a clean cut: sliding there would only look stranger
    function withBlend(fn) {
      if (!disp.live || P !== P) { fn(); return; }
      raw(); const y0 = rawY, d0 = rawD;
      fn();
      if (P < eng.tick - 1) P = eng.tick - 1;
      stepTo(Math.floor(P) + 1);
      raw();
      if (Math.abs(errD + d0 - rawD) > 60) { errY = errD = 0; return; }
      errY += y0 - rawY; errD += d0 - rawD;
    }
    // pick the flight up from a reported state: the course up to tick k with the flier parked out of harm's way
    function reseed(u) {
      if (!eng || eng.tick > u.k) { eng = E.create(seed); eng.events = null; }
      eng.dead = false; eng.deathCause = null; eng.deathTick = -1;
      while (eng.tick < u.k) { eng.y = C.ceiling; eng.vy = -1; eng.invuln = 1e9; E.step(eng, false); }
      eng.y = u.y; eng.py = u.y - u.vy; eng.vy = u.vy; eng.shield = u.sh; eng.invuln = u.iv; eng.score = u.sc;
      fh = ft = 0; kc = u.k;
      if (u.f.length) lastFlap = u.fb + u.f[u.f.length - 1];
      stats.reseeds++;
    }

    return {
      seed, disp, stats,
      get eng() { return eng; },
      /** the engine to draw the course from at disp.al: the exact one, or the guess while updates are late */
      get view() { return view || eng; },
      get known() { return kc; },
      get live() { return disp.live; },
      /** a read() result that just arrived at time `at`; returns true if it told us something new */
      ingest(u, at) {
        if (!u || u.k < 1) return false;             // still on the start line
        if (eng && u.k <= kc) {                      // nothing new (a copy through a second broker, or reordered)
          if (u.k === kc && u.st === 'out' && endK === Infinity) endK = u.k;
          stats.stale++;
          return false;
        }
        stats.updates++;
        rk[ri] = u.k; ry[ri] = u.y; rvy[ri] = u.vy; rsh[ri] = u.sh ? 1 : 0; riv[ri] = u.iv; rsc[ri] = u.sc; ri = (ri + 1) % RN;
        if (!eng) {
          if (u.fb === 0) { eng = E.create(seed); eng.events = null; eng.y = eng.py = u.y0; pushFlaps(u, 0); kc = u.k; }
          else reseed(u);                            // arriving mid-race: start from where they are
          gs[0] = at / STEP - (u.k - EVERY); gs[1] = gs[0] + 6; ga[0] = ga[1] = at; gn = 2; gi = 2; G = gs[1]; lastAt = at; // a cautious first guess
        } else if ((eng.dead && u.st === 'fly' && u.k > eng.tick) || u.fb > kc) {
          withBlend(() => reseed(u));                // the replay crashed where they didn't, or we missed more than the window
          sample(at, u.k - EVERY);
        } else {
          const before = kc, ahead = P === P && Math.floor(P) + 1 > eng.tick;
          if (ahead) withBlend(() => { pushFlaps(u, before); kc = u.k; });
          else { pushFlaps(u, before); kc = u.k; }
          sample(at, before);
        }
        if (u.st === 'out') endK = u.k;
        return true;
      },
      /** move the view to time t (once a frame) */
      advance(t) {
        if (!eng) return disp;
        const dt = lastT === lastT ? clamp(t - lastT, 0, 250) : 0; lastT = t;
        let lim = kc - 1 + extrap;                     // as far as the view may go: a little past the newest known tick,
        if (eng.dead) lim = Math.min(lim, eng.tick);   // and never past the crash or the moment they left
        if (endK < Infinity) lim = Math.min(lim, endK);
        const target = Math.min(lim, t / STEP - G - lead);
        if (P !== P) P = Math.max(target, eng.tick - 1);
        let err = target - P;
        if (err > SNAP) { withBlend(() => { P = target; }); err = 0; stats.snaps++; }
        let rate = 1 + clamp(err / 30, -0.25, 0.75);  // drift gently toward the target: never a visible jump
        if (P > kc - 1) rate = Math.min(rate, 0.8);  // running ahead of what we know: ease off
        P += (rate * dt) / STEP;
        if (P >= lim) { P = lim; if (!rawOut) stats.holdFrames++; }
        if (P < eng.tick - 1) P = eng.tick - 1;
        stepTo(Math.floor(P) + 1);
        raw();
        const k = Math.pow(0.86, dt / STEP); errY *= k; errD *= k;
        if (Math.abs(errY) < 0.01) errY = 0;
        if (Math.abs(errD) < 0.01) errD = 0;
        disp.live = true; disp.y = rawY + errY; disp.d = rawD + errD; disp.dRaw = rawD; disp.vy = rawVy; disp.tick = P; disp.al = rawAl; disp.ex = rawEx;
        const lf = rawEx && xs.flapTicks.length ? xs.flapTicks[xs.flapTicks.length - 1] : lastFlap; // a guessed flap beats the wings too
        disp.shield = eng.shield; disp.score = eng.score; disp.flap = Math.pow(0.82, Math.max(0, P - lf));
        if (rawOut && !disp.out) disp.outAt = t;
        disp.out = rawOut; disp.delay = (kc - P) * STEP;
        stats.frames++; if (rawEx > 0) stats.extrapFrames++;
        return disp;
      },
    };
  }

  return { V, WINDOW, EVERY, EXTRAP, PCT, STEP, MAXK, STEPS, sender, read, replay, reflex };
});
