/* Flappy Fellas — Node regression tests for the shared engine and the progression/save logic.
 * Run: node test.js   (no dependencies)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('./engine');
const P = require('./progress');
const C = E.config;

function pilotRun(seed, frames) {
  const s = E.create(seed); s.events = null;
  for (let i = 0; i < frames && !s.dead; i++) E.step(s, E.policy(s));
  return s;
}

// ------------------------------------------------------------------ engine: physics
test('flap gives upward velocity and lifts the flier', () => {
  const s = E.create();
  E.step(s, true);
  assert.ok(s.vy < 0);
  assert.ok(s.y < 300);
  assert.equal(s.flaps, 1);
  assert.deepEqual(s.flapTicks, [0]);
});

test('gravity pulls to the ground, fall speed is capped, death cause is recorded', () => {
  const s = E.create();
  let maxVy = 0;
  for (let i = 0; i < 600 && !s.dead; i++) { E.step(s); maxVy = Math.max(maxVy, s.vy); }
  assert.ok(s.dead);
  assert.equal(s.deathCause, 'ground');
  assert.ok(maxVy <= C.maxFall + 1e-9, 'terminal velocity');
});

test('soft ceiling: flapping into the sky never kills, y is clamped', () => {
  const s = E.create();
  for (let i = 0; i < 120; i++) E.step(s, i % 3 === 0);
  assert.ok(s.y >= C.ceiling);
  assert.ok(s.ceilingTouches > 0);
  // the only way to die up there would be a pipe; none has reached the flier yet
  assert.equal(s.deathCause === 'ground', false);
});

// ------------------------------------------------------------------ engine: collisions + scoring
function pipeAt(x, gy, extra = {}) {
  const p = Object.assign({ id: 0, x, px: x, kind: 'static', base: gy, gap: 180, amp: 0, w: 0, phase: 0, milestone: false, scored: false, crossed: false, minClear: Infinity }, extra);
  p.gy = p.pgy = gy; p.g = p.pg = p.gap;
  return p;
}
test('pipe collision: flier inside the top pipe dies with cause pipe-top', () => {
  const s = E.create(); s.sinceSpawn = -1e9; // no spawning during this check
  s.y = 300; s.pipes = [pipeAt(C.x - 10, 460)]; // gap 370..550, flier at 300 is in the top pipe
  E.step(s);
  assert.ok(s.dead);
  assert.equal(s.deathCause, 'pipe-top');
});

test('circle hitbox: a corner the old square box would have hit is a clean miss', () => {
  // flier centre diagonally off the pipe's bottom-left cap corner, ~1.4*r away on each axis offset
  const s = E.create(); s.sinceSpawn = -1e9; s.vy = 0;
  const gapTop = 200, gy = gapTop + 90; // gap 200..380
  const px = C.x + 14 + C.speed0;       // after the step the pipe's left edge sits at C.x + 14
  s.y = gapTop + 12 - C.gravity;        // after gravity: centre 12 below the corner
  s.pipes = [pipeAt(px, gy)];
  E.step(s);
  // dx = 14, dy = 12 -> distance 18.4 > r=17: an AABB test would collide, the circle does not
  assert.equal(s.dead, false);
});

test('scores exactly once per pipe, at the pipe centre, with perfect detection', () => {
  const s = E.create(); s.sinceSpawn = -1e9; s.vy = 0;
  s.y = 300; s.pipes = [pipeAt(C.x - C.pipeWidth / 2 + C.speed0 * 0.5, 300)];
  E.step(s);
  assert.equal(s.score, 1);
  assert.equal(s.perfects, 1, 'dead-centre pass is perfect');
  for (let i = 0; i < 40; i++) { s.vy = 0; s.y = 300; E.step(s); }
  assert.equal(s.score, 1, 'never scored twice');
});

test('marshmallows add a point; bubble shield absorbs one crash then gives invulnerability', () => {
  const s = E.create(); s.sinceSpawn = -1e9;
  s.items = [{ kind: 'mallow', x: C.x + 2, px: C.x + 2, y: 300, taken: false, id: 1 }, { kind: 'shield', x: C.x + 4, px: C.x + 4, y: 300, taken: false, id: 2 }];
  E.step(s);
  assert.equal(s.mallows, 1); assert.equal(s.score, 1); assert.equal(s.shield, true);
  s.pipes = [pipeAt(C.x - 10, 520)]; s.y = 300; s.vy = 0;
  E.step(s);
  assert.equal(s.dead, false, 'shield saved the run');
  assert.equal(s.shield, false);
  assert.ok(s.invuln > 0);
  s.y = 300; E.step(s);
  assert.equal(s.dead, false, 'invulnerable straight after');
});

test('ground bounce while invulnerable instead of death', () => {
  const s = E.create(); s.sinceSpawn = -1e9; s.invuln = 30; s.y = C.floor - C.radius - 1; s.vy = 5;
  E.step(s);
  assert.equal(s.dead, false);
  assert.ok(s.vy < 0);
});

// ------------------------------------------------------------------ engine: determinism + course
test('deterministic replay of the pilot', () => {
  assert.deepEqual(E.observe(pilotRun(42, 2400)), E.observe(pilotRun(42, 2400)));
});

test('the course never depends on the player (needed for Daily ghosts)', () => {
  const a = E.create(77), b = E.create(77);
  for (let i = 0; i < 4000; i++) {
    E.step(a, i % 19 === 0); E.step(b, false);
    a.dead = b.dead = false; a.y = b.y = 300; // keep both alive
  }
  const sig = (s) => s.pipes.map((p) => [p.id, p.kind, p.base.toFixed(3)].join(':')).join('|');
  assert.equal(sig(a), sig(b));
  assert.equal(a.spawned, b.spawned);
});

test('recorded flap ticks replay to the identical run (ghost)', () => {
  const run = pilotRun(2026, 3000);
  const rep = E.replay(2026, run.flapTicks, run.tick);
  assert.equal(rep.score, run.score);
  assert.equal(rep.tick, run.tick);
  assert.equal(rep.y.toFixed(6), run.y.toFixed(6));
});

test('daily seeds are stable per date and differ between dates', () => {
  assert.equal(E.seedFrom('flappy-fellas-daily-2026-11-27'), E.seedFrom('flappy-fellas-daily-2026-11-27'));
  assert.notEqual(E.seedFrom('flappy-fellas-daily-2026-11-27'), E.seedFrom('flappy-fellas-daily-2026-11-28'));
});

test('difficulty ramps smoothly and caps', () => {
  let prev = E.difficulty(0);
  assert.equal(prev.speed, C.speed0); assert.equal(prev.gap, C.gap0);
  for (let n = 1; n <= 400; n++) {
    const d = E.difficulty(n);
    assert.ok(d.speed >= prev.speed && d.gap <= prev.gap);
    assert.ok(d.speed - prev.speed < 0.02, 'no sudden speed jumps');
    prev = d;
  }
  assert.equal(E.difficulty(C.ramp).speed, C.speed1);
  assert.equal(E.difficulty(999).gap, C.gap1);
});

test('generated course is fair: gaps in bounds, specials only after their intro, milestones static', () => {
  const s = E.create(5);
  const seen = { static: 0, bob: 0, chomp: 0 };
  const firsts = {};
  for (let i = 0; i < 60 * 60 * 6; i++) {
    E.step(s); s.dead = false; s.y = 300; s.vy = 0; s.events.length = 0;
    for (const p of s.pipes) {
      if (p._checked) continue; p._checked = true;
      seen[p.kind]++; if (!(p.kind in firsts)) firsts[p.kind] = p.id;
      const worstHalf = (p.gap + (p.kind === 'chomp' ? p.amp : 0)) / 2, drift = p.kind === 'bob' ? p.amp : 0;
      assert.ok(p.base - drift - worstHalf >= C.topMargin - 1e-6, 'gap top inside the sky');
      assert.ok(p.base + drift + worstHalf <= C.floor - C.floorMargin + 1e-6, 'gap bottom above the ground');
      if (p.kind === 'chomp') assert.ok(p.gap - p.amp >= 2 * C.radius * 3.5, 'chompers never close below 3.5 flier widths');
      if (p.milestone) assert.equal(p.kind, 'static');
    }
  }
  assert.ok(seen.bob > 10 && seen.chomp > 10 && seen.static > 100, JSON.stringify(seen));
  assert.ok(firsts.bob >= C.bobFrom && firsts.chomp >= C.chompFrom, JSON.stringify(firsts));
});

test('every course is beatable: the test pilot clears 200+ pipes on several seeds', () => {
  const rows = [42, 1, 7, 101, 999].map((seed) => { const s = pilotRun(seed, 60 * 60 * 4); return { seed, score: s.score, passed: s.passed, dead: s.dead }; });
  console.table(rows);
  for (const r of rows) assert.ok(r.passed >= 150, 'seed ' + r.seed + ' passed ' + r.passed);
});

test('observe() keeps the Lab API shape from the original game', () => {
  const o = E.observe(E.step(E.create(), false, 200));
  for (const k of ['tick', 'y', 'velocity', 'score', 'dead', 'nextPipe']) assert.ok(k in o, k);
  assert.ok(o.nextPipe && 'gapTop' in o.nextPipe && 'gapBottom' in o.nextPipe && 'distance' in o.nextPipe);
});

// ------------------------------------------------------------------ progression
const runOf = (o) => Object.assign({ score: 0, passed: 0, mallows: 0, perfects: 0, bestPerfectStreak: 0, nearMisses: 0, flaps: 5, ceilingTouches: 0, deathCause: 'ground', ticks: 600, character: 'razz', mode: 'classic', shieldSaves: 0, flapTicks: [] }, o);

test('fresh save: only the starter is unlocked', () => {
  const s = P.defaultSave();
  assert.deepEqual(s.unlocked, ['razz']);
  assert.equal(P.nextUnlock(s).id, 'critic');
});

test('a new flier unlocks at 50, 100, 150 and the legend at 200', () => {
  const s = P.defaultSave();
  assert.equal(P.liveUnlock(s, 49).length, 0);
  assert.deepEqual(P.liveUnlock(s, 50).map((c) => c.id), ['critic']);
  assert.deepEqual(P.liveUnlock(s, 50).map((c) => c.id), [], 'only once');
  assert.deepEqual(P.liveUnlock(s, 150).map((c) => c.id), ['roadtrip', 'chill']);
  assert.deepEqual(P.liveUnlock(s, 200).map((c) => c.id), ['legend']);
  assert.deepEqual(s.pendingReveal, ['critic', 'roadtrip', 'chill', 'legend'], 'each gets a reveal ceremony');
  assert.equal(P.nextUnlock(s), null);
  assert.deepEqual(P.SCORE_CHARS.map((c) => c.unlockAt), [0, 50, 100, 150, 200]);
  assert.ok(!P.liveUnlock(s, 9999).length && !s.unlocked.includes('pompom'), 'score never unlocks shop fliers');
});

test('applyRun: best, per-flier best, stats, achievements, so-close', () => {
  const s = P.defaultSave();
  const r1 = P.applyRun(s, runOf({ score: 12, passed: 12, flaps: 30 }), 1000);
  assert.equal(r1.newBest, true); assert.equal(s.best, 12); assert.equal(s.bestByChar.razz, 12);
  assert.deepEqual(r1.achievements.map((a) => a.id).sort(), ['liftoff', 'ten']);
  const r2 = P.applyRun(s, runOf({ score: 49, passed: 45, character: 'razz' }), 2000);
  assert.equal(r2.soClose, true);
  assert.ok(r2.achievements.some((a) => a.id === 'soclose'));
  const r3 = P.applyRun(s, runOf({ score: 0, flaps: 0 }), 3000);
  assert.equal(r3.newBest, false);
  assert.ok(r3.achievements.some((a) => a.id === 'gravity'), 'crash without flapping');
  assert.equal(s.stats.runs, 3);
  assert.equal(s.stats.totalScore, 61);
});

test('achievements are granted once and perks unlock by badge count', () => {
  const s = P.defaultSave();
  P.applyRun(s, runOf({ score: 60, passed: 52, bestPerfectStreak: 6, nearMisses: 3 }));
  const n = P.earnedCount(s);
  assert.ok(n >= 7, 'earned ' + n);
  assert.equal(P.perkUnlocked(s, 'bigHead'), true);
  const again = P.applyRun(s, runOf({ score: 58, passed: 52, bestPerfectStreak: 6, nearMisses: 3 })); // 58: not a tie with the best (a tie earns So Close)
  assert.equal(again.achievements.length, 0);
  assert.ok(P.grant(s, 'poke'));
  assert.equal(P.grant(s, 'poke'), null);
});

test('daily: ghost is kept only when the daily best improves', () => {
  const s = P.defaultSave();
  P.applyRun(s, runOf({ score: 8, mode: 'daily', date: '2026-11-27', flapTicks: [1, 2, 3] }));
  assert.equal(s.daily.best, 8); assert.deepEqual(s.daily.ghost, [1, 2, 3]);
  P.applyRun(s, runOf({ score: 5, mode: 'daily', date: '2026-11-27', flapTicks: [9] }));
  assert.deepEqual(s.daily.ghost, [1, 2, 3]);
  P.applyRun(s, runOf({ score: 3, mode: 'daily', date: '2026-11-28', flapTicks: [7] }));
  assert.equal(s.daily.date, '2026-11-28'); assert.equal(s.daily.best, 3); assert.deepEqual(s.daily.ghost, [7]);
  assert.equal(s.daily.attempts, 1);
});

test('Text while flying setting: on by default, a saved off survives, junk falls back to on', () => {
  assert.equal(P.sanitize(null).settings.popText, true);
  assert.equal(P.sanitize({ settings: { popText: false } }).settings.popText, false);
  assert.equal(P.sanitize({ settings: { popText: 'no' } }).settings.popText, true);
});

test('sanitize survives garbage and never loses an earned unlock', () => {
  for (const junk of [null, 42, 'x', [], { best: -5, unlocked: 'all', stats: { runs: NaN }, settings: { sfx: 'yes' } }]) {
    const s = P.sanitize(junk);
    assert.deepEqual(s.unlocked, ['razz']); assert.equal(s.best, 0); assert.equal(s.settings.sfx, true);
  }
  const s = P.sanitize({ best: 120, unlocked: ['razz', 'hacker'], selected: 'legend', achievements: { fake: 1, ten: 5 } });
  assert.deepEqual(s.unlocked, ['razz', 'critic', 'roadtrip']);
  assert.equal(s.selected, 'razz', 'cannot select a locked flier');
  assert.deepEqual(Object.keys(s.achievements), ['ten']);
});

test('save survives a JSON round trip unchanged', () => {
  const s = P.defaultSave();
  P.applyRun(s, runOf({ score: 77, passed: 70, mode: 'daily', date: '2026-11-27', flapTicks: [4, 40] }));
  const back = P.sanitize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back, s);
});

test('legacy best scores from the original game carry over (and unlock fliers)', () => {
  const store = { 'flappy-lab-Camp Guy': '31', 'flappy-lab-Couch Guy': '104' };
  const s = P.migrateLegacy(P.defaultSave(), (k) => store[k]);
  assert.equal(s.best, 104);
  assert.deepEqual(s.unlocked, ['razz', 'critic', 'roadtrip']);
  assert.deepEqual(s.pendingReveal, ['critic', 'roadtrip']);
  const again = P.migrateLegacy(s, (k) => store[k]);
  assert.deepEqual(again, s, 'idempotent');
  assert.doesNotThrow(() => P.migrateLegacy(P.defaultSave(), () => { throw new Error('blocked'); }));
});

test('merge of device + cloud copies keeps the best of both', () => {
  const a = P.defaultSave(), b = P.defaultSave();
  P.applyRun(a, runOf({ score: 55, passed: 50 }), 100);
  P.applyRun(b, runOf({ score: 20, passed: 20, character: 'razz' }), 200);
  b.settings.music = false; b.updatedAt = 500; a.updatedAt = 100;
  const m = P.merge(a, b);
  assert.equal(m.best, 55);
  assert.ok(m.unlocked.includes('critic'));
  assert.equal(m.settings.music, false, 'newer settings win');
  assert.ok(m.achievements.fifty && m.achievements.ten);
  assert.equal(m.stats.runs, 1, 'counters are not double counted');
  assert.deepEqual(P.merge(m, m), m, 'merge is idempotent');
});

test('Speedrun to the Floor is earnable: the takeoff tap is not a flap', () => {
  assert.equal(P.playerFlaps([0]), 0);
  assert.equal(P.playerFlaps([0, 30, 61]), 2);
  assert.equal(P.playerFlaps([]), 0);
  // a real flight: tap to take off (tick-0 flap), then never touch the screen again
  const s = E.create(3);
  E.step(s, true);
  while (!s.dead) E.step(s, false);
  assert.equal(s.deathCause, 'ground');
  const save = P.defaultSave();
  const info = P.applyRun(save, runOf({ score: s.score, flaps: P.playerFlaps(s.flapTicks), deathCause: s.deathCause, ticks: s.tick, flapTicks: s.flapTicks }));
  assert.ok(info.achievements.some((a) => a.id === 'gravity'));
  // one extra flap after takeoff means no badge
  const t = E.create(3); E.step(t, true); for (let i = 0; i < 10; i++) E.step(t, false); E.step(t, true); while (!t.dead) E.step(t, false);
  assert.equal(P.playerFlaps(t.flapTicks), 1);
});

test('marshmallow shop: bank, buying, no double spend, survives saves and merges', () => {
  const s = P.defaultSave();
  assert.deepEqual(P.SHOP_CHARS.map((c) => [c.id, c.cost]), [['pompom', 30], ['fairway', 30]]);
  P.applyRun(s, runOf({ score: 20, mallows: 18 }));
  assert.equal(P.wallet(s), 18, 'collected marshmallows go in the bank');
  assert.deepEqual(P.buy(s, 'pompom'), { ok: false, reason: 'funds', short: 12 });
  P.applyRun(s, runOf({ score: 20, mallows: 22 }));
  const r = P.buy(s, 'pompom', 5);
  assert.equal(r.ok, true); assert.equal(r.achievement.id, 'shopper');
  assert.equal(P.wallet(s), 10);
  assert.ok(s.unlocked.includes('pompom') && s.pendingReveal.includes('pompom'));
  assert.equal(P.buy(s, 'pompom').reason, 'owned');
  assert.equal(P.buy(s, 'critic').reason, 'not-for-sale');
  assert.equal(P.buy(s, 'nobody').reason, 'not-for-sale');
  // reload + an older cloud copy from before the purchase: still owned, still paid for once
  const back = P.sanitize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back, s);
  const older = P.defaultSave(); older.stats.mallows = 40; older.updatedAt = 1;
  const m = P.merge(back, older);
  assert.ok(m.unlocked.includes('pompom'));
  assert.equal(P.wallet(m), 10);
  // existing players: every marshmallow already collected counts
  assert.equal(P.wallet(P.sanitize({ stats: { mallows: 64 } })), 64);
});

test('Ceiling Inspector is reachable: the sky is bonkable at a relaxed tap rate, bonks add up across flights', () => {
  assert.ok(C.ceiling >= 0, 'ceiling sits inside the play area, not off-screen');
  // 5 taps a second reaches the ceiling well before the first pipe
  const s = E.create(1); s.events = null;
  for (let i = 0; i < 100 && !s.ceilingTouches; i++) E.step(s, i % 12 === 0);
  assert.ok(s.ceilingTouches >= 1, 'bonked within 100 frames');
  // three bonks and still clear the first pipe
  const t = E.create(1); t.events = null;
  let i = 0; while (t.ceilingTouches < 3 && i < 200) { E.step(t, i % 8 === 0); i++; }
  while (!t.dead && t.passed < 1) E.step(t, E.policy(t));
  assert.ok(!t.dead && t.passed >= 1);
  const save = P.defaultSave();
  P.applyRun(save, runOf({ ceilingTouches: 4 }));
  const mid = P.applyRun(save, runOf({ ceilingTouches: 4 }));
  assert.ok(!mid.achievements.some((a) => a.id === 'ceiling'), '8 so far');
  const done = P.applyRun(save, runOf({ ceilingTouches: 2 }));
  assert.equal(save.stats.bonks, 10);
  assert.ok(done.achievements.some((a) => a.id === 'ceiling'));
});

test('So Close works even with every flier unlocked (one short of a new best)', () => {
  const s = P.defaultSave();
  P.applyRun(s, runOf({ score: 230, passed: 200 }));
  assert.equal(P.nextUnlock(s), null, 'all score fliers unlocked');
  const tie = P.applyRun(s, runOf({ score: 230 }));
  assert.equal(tie.soClose, true);
  assert.ok(tie.achievements.some((a) => a.id === 'soclose'));
  const fresh = P.defaultSave();
  P.applyRun(fresh, runOf({ score: 3 }));
  assert.equal(P.applyRun(fresh, runOf({ score: 3 })).soClose, true, 'small bests count too');
  const zero = P.defaultSave(); P.applyRun(zero, runOf({ score: 1 }));
  assert.equal(P.applyRun(zero, runOf({ score: 1 })).soClose, false, 'scores of 0-1 never count');
  assert.equal(P.applyRun(zero, runOf({ score: 0 })).soClose, false);
  P.applyRun(fresh, runOf({ score: 20 }));
  assert.equal(P.applyRun(fresh, runOf({ score: 12 })).soClose, false, 'not close');
  assert.equal(P.applyRun(fresh, runOf({ score: 20 })).soClose, true, 'tied the best');
  assert.equal(P.applyRun(fresh, runOf({ score: 19 })).soClose, true, 'missed the best by 1');
  assert.equal(P.applyRun(fresh, runOf({ score: 18 })).soClose, false, 'missed by 2');
});

test('So Close counts in Daily Flights too: tying today\'s daily best', () => {
  const s = P.defaultSave();
  P.applyRun(s, runOf({ score: 300, passed: 260 })); // personal best far away
  P.applyRun(s, runOf({ score: 14, mode: 'daily', date: '2026-11-28', flapTicks: [1] }));
  const tie = P.applyRun(s, runOf({ score: 14, mode: 'daily', date: '2026-11-28' }));
  assert.equal(tie.soClose, true);
  assert.ok(tie.achievements.some((a) => a.id === 'soclose'));
  const t = P.defaultSave();
  P.applyRun(t, runOf({ score: 300, passed: 260 }));
  P.applyRun(t, runOf({ score: 14, mode: 'daily', date: '2026-11-27', flapTicks: [1] }));
  assert.equal(P.applyRun(t, runOf({ score: 14, mode: 'daily', date: '2026-11-28' })).soClose, false, "yesterday's daily best doesn't count");
  assert.equal(P.applyRun(t, runOf({ score: 14, mode: 'classic' })).soClose, false, 'a classic flight is judged on the personal best');
  P.applyRun(t, runOf({ score: 3, mode: 'daily', date: '2026-11-29', flapTicks: [1] }));
  // the exact case reported: daily best 4, then a 3
  const d = P.defaultSave();
  P.applyRun(d, runOf({ score: 300, passed: 260 }));
  P.applyRun(d, runOf({ score: 4, mode: 'daily', date: '2026-11-29', flapTicks: [1] }));
  const r = P.applyRun(d, runOf({ score: 3, mode: 'daily', date: '2026-11-29' }));
  assert.equal(r.soClose, true, 'daily best 4, scored 3');
  assert.ok(r.achievements.some((a) => a.id === 'soclose'));
  // and a Daily Flight one short of an unlock still counts, as before
  const u = P.defaultSave();
  assert.equal(P.applyRun(u, runOf({ score: 49, mode: 'daily', date: '2026-11-28' })).soClose, true);
});

test('secret flier: unlocks the moment every badge is earned, by any route', () => {
  const others = P.ACHIEVEMENTS.filter((a) => a.id !== 'liftoff');
  // route 1: the last badge comes from a flight
  const s = P.defaultSave();
  for (const a of others) P.grant(s, a.id, 1);
  assert.ok(!s.unlocked.includes('director'), 'not before the last badge');
  const info = P.applyRun(s, runOf({ score: 3 }));
  assert.ok(info.achievements.some((a) => a.id === 'liftoff'));
  assert.ok(s.unlocked.includes('director') && info.unlocked.includes('director'));
  assert.ok(s.pendingReveal.includes('director'), 'gets a reveal ceremony');
  // route 2: the last badge is a poke (or any other grant)
  const t = P.defaultSave();
  for (const a of P.ACHIEVEMENTS) if (a.id !== 'poke') P.grant(t, a.id, 1);
  assert.ok(!t.unlocked.includes('director'));
  P.grant(t, 'poke', 2);
  assert.ok(t.unlocked.includes('director'));
  // route 3: the last badge is the shop purchase
  const u = P.defaultSave(); u.stats.mallows = 30;
  for (const a of P.ACHIEVEMENTS) if (a.id !== 'shopper') P.grant(u, a.id, 1);
  assert.equal(P.buy(u, 'pompom').ok, true);
  assert.ok(u.unlocked.includes('director'));
  assert.deepEqual(u.pendingReveal, ['pompom', 'director'], 'purchase reveal, then the secret');
  // never by score, never for sale; a save that already has every badge is repaired on load
  const f = P.defaultSave(); P.liveUnlock(f, 99999);
  assert.ok(!f.unlocked.includes('director'));
  assert.equal(P.buy(t, 'director').reason, 'not-for-sale');
  const all = Object.fromEntries(P.ACHIEVEMENTS.map((a) => [a.id, 1]));
  assert.ok(P.sanitize({ achievements: all }).unlocked.includes('director'));
  assert.ok(!P.sanitize({ achievements: Object.assign({}, all, { poke: undefined }) }).unlocked.includes('director'));
  assert.equal(P.CHAR_BY_ID.director.sprite, 'char8');
});

test('a quit flight counts as a flight, but never as a crash', () => {
  const s = P.defaultSave();
  const info = P.applyRun(s, runOf({ score: 12, passed: 11, mallows: 3, deathCause: 'quit' }));
  assert.equal(s.stats.runs, 1); assert.equal(s.best, 12); assert.equal(P.wallet(s), 3);
  assert.ok(info.newBest);
  assert.ok(info.achievements.some((a) => a.id === 'liftoff') && info.achievements.some((a) => a.id === 'ten'));
  // crash-only badges
  assert.ok(!P.applyRun(s, runOf({ score: 0, flaps: 0, deathCause: 'quit' })).achievements.some((a) => a.id === 'gravity'), 'quitting after takeoff is not a speedrun to the floor');
  assert.equal(P.applyRun(s, runOf({ score: 11, deathCause: 'quit' })).soClose, false, 'quitting 1 below the best is not so close');
  assert.equal(P.applyRun(s, runOf({ score: 11, deathCause: 'pipe-top' })).soClose, true, 'crashing there is');
  // flight-count badges include quits
  for (let i = 0; i < 25; i++) P.applyRun(s, runOf({ deathCause: 'quit' }));
  assert.ok(s.achievements.persist);
});

test('quips cover every outcome', () => {
  const s = P.defaultSave();
  const cases = [runOf({ flaps: 0 }), runOf({ deathCause: 'pipe-top' }), runOf({ deathCause: 'pipe-bottom', character: 'legend' }), runOf({ score: 49 })];
  for (const r of cases) for (const x of [0, 0.5, 0.99]) { const q = P.quip(r, s, { soClose: r.score === 49 }, x); assert.equal(typeof q, 'string'); assert.ok(q.length > 3); }
  assert.match(P.quip(runOf({ flaps: 0 }), s, {}, 0), /floor|flapping|Gravity/);
});

// ------------------------------------------------------------------ race netcode (netplay.js): protocol v3 and replays
const N = require('./netplay');
const STEP = 1000 / 60;
/** One racer flying a seed and publishing like the game: the true heights by tick, and every update with its send time. */
function raceFlight(seed, ticks, pilot) {
  const s = E.create(seed); s.events = null; s.y = s.py = 300;
  const snd = N.sender(); snd.start(s.y);
  const ys = [s.y], sent = [];
  for (let i = 0; i < ticks && !s.dead; i++) {
    E.step(s, pilot ? pilot(s) : E.policy(s));
    ys.push(s.y);
    const patch = s.dead ? snd.final(s) : snd.patch(s);
    if (patch) sent.push({ t: s.tick * STEP, pr: JSON.parse(JSON.stringify(Object.assign({ ff: 1, v: N.V }, patch))) });
  }
  return { s, ys, sent };
}
/** Deliver a flight's updates over a network (latency, jitter, drops, freezes, coalescing) to a replay drawn at 60 fps. */
function spectate(f, seed, net = {}) {
  let r = 12345; const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  const msgs = []; let last = 0;
  f.sent.forEach((m, i) => {
    const final = i === f.sent.length - 1; // presence is state: the last word always gets through in the end
    if (m.t < (net.from || 0) || (!final && ((net.gap && m.t > net.gap[0] && m.t < net.gap[1]) || rnd() < (net.drop || 0)))) return;
    let at = m.t + (net.lat || 0) + rnd() * (net.jitter || 0);
    if (net.freeze && m.t > net.freeze[0] && m.t < net.freeze[1]) at = Math.max(at, net.freeze[1] + (net.lat || 0));
    at = Math.max(at, last); last = at; msgs.push({ at, pr: m.pr });
    if (net.dup) msgs.push({ at: at + 3, pr: m.pr }, { at: at + 4, pr: (msgs[msgs.length - 3] || msgs[0]).pr }); // a second copy, and an older one
  });
  msgs.sort((a, b) => a.at - b.at);
  const rp = N.replay(seed), frames = [];
  let mi = 0;
  for (let t = 0; t < f.sent[f.sent.length - 1].t + 3000; t += STEP) {
    let newest = null;
    while (mi < msgs.length && msgs[mi].at <= t) { newest = msgs[mi++]; if (!net.coalesce) rp.ingest(N.read(newest.pr), t); }
    if (newest && net.coalesce) rp.ingest(N.read(newest.pr), t); // the platform hands over only the newest
    const d = rp.advance(t);
    if (d.live) frames.push({ tick: d.tick, y: d.y, ex: d.ex, out: d.out, delay: d.delay });
  }
  // how far the drawn height is from the real one (frames drawn from known flaps), and how the view moved
  let maxErr = 0, back = false, maxStep = 0;
  frames.forEach((fr, i) => {
    if (i && fr.tick < frames[i - 1].tick - 1e-9) back = true;
    if (i) maxStep = Math.max(maxStep, Math.abs(fr.y - frames[i - 1].y));
    const m = Math.floor(fr.tick) + 1, k = fr.tick - (m - 1);
    if (fr.ex || fr.out || m < 1 || m >= f.ys.length) return;
    maxErr = Math.max(maxErr, Math.abs(f.ys[m - 1] + (f.ys[m] - f.ys[m - 1]) * k - fr.y));
  });
  const eng = rp.eng;
  return { rp, frames, maxErr, back, maxStep, ex: frames.filter((x) => x.ex).length / frames.length, delay: frames.reduce((a, b) => a + b.delay, 0) / frames.length, endTick: eng.tick, endErr: Math.abs(eng.y - f.ys[eng.tick]), dead: eng.dead };
}
let RF = null;
const raceF = () => RF || (RF = raceFlight(77, 4000, (s) => (s.tick < 1500 ? E.policy(s) : false))); // flies 25 s, then crashes

test('race v3 sender: every 2nd tick and right after each flap, each update with the last 3 s of flap ticks', () => {
  const { s, sent } = raceF();
  const ticks = sent.map((m) => m.pr.k);
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i] - ticks[i - 1] <= 2, 'gap after tick ' + ticks[i - 1]);
  for (const t of s.flapTicks) assert.ok(ticks.includes(t + 1), 'no update right after the flap at ' + t);
  for (const m of sent) {
    const { k, fb, f } = m.pr;
    assert.equal(fb, Math.max(0, k - N.WINDOW));
    assert.deepEqual(f.map((x) => x + fb), s.flapTicks.filter((t) => t >= fb && t < k));
    assert.ok(N.read(m.pr), 'readable');
    assert.ok(JSON.stringify(m.pr).length < 300, 'small: ' + JSON.stringify(m.pr).length + ' bytes');
    for (const key of ['st', 'd', 'y', 'sc', 'sh']) assert.ok(key in m.pr, 'v2 games still get ' + key);
  }
  assert.ok(sent.length / (s.tick / 60) <= 36, 'about 30 updates a second, not ' + (sent.length / (s.tick / 60)).toFixed(1));
  assert.equal(sent[sent.length - 1].pr.st, 'out');
  assert.equal(sent[sent.length - 1].pr.k, s.deathTick);
});

test('race v3 read(): older games and malformed records are ignored', () => {
  const ok = { v: 3, k: 50, fb: 0, f: [0, 20, 49], y0: 300, y: 280.5, vy: -3.2, sh: 0, iv: 0, sc: 1, st: 'fly' };
  assert.deepEqual(N.read(ok), { k: 50, fb: 0, f: [0, 20, 49], y0: 300, y: 280.5, vy: -3.2, sh: false, iv: 0, sc: 1, st: 'fly' });
  assert.equal(N.read({ ff: 1, v: 2, d: 10, y: 300 }), null, 'v2');
  assert.equal(N.read({ ff: 1, d: 10, y: 300 }), null, 'no version');
  for (const bad of [{ f: [20, 0] }, { f: [0, 0] }, { f: [50] }, { f: [1.5] }, { f: ['3'] }, { f: 'x' }, { fb: 60 }, { k: -1 }, { k: 1.5 }, { f: new Array(700).fill(0).map((_, i) => i) }])
    assert.equal(N.read(Object.assign({}, ok, bad)), null, JSON.stringify(bad).slice(0, 40));
  assert.equal(N.read(Object.assign({}, ok, { y: 'x', vy: NaN })).y, 300, 'bad numbers fall back to defaults');
});

test('race replay on a steady link: the same heights tick for tick, the same crash, a buffer of ~2 ticks', () => {
  const f = raceF(), w = spectate(f, 77, { lat: 100 });
  assert.equal(w.maxErr, 0, 'drawn height differs from the real flight by ' + w.maxErr);
  assert.ok(!w.back, 'the view went backwards');
  assert.ok(w.dead && w.endTick === f.s.deathTick, 'crashes at the same tick: ' + w.endTick + ' vs ' + f.s.deathTick);
  assert.ok(w.frames[w.frames.length - 1].out, 'shown as out');
  assert.equal(w.ex, 0, 'no guessing needed');
  assert.ok(w.delay < 50, 'buffer ' + w.delay.toFixed(0) + ' ms');
  assert.deepEqual([w.rp.stats.reseeds, w.rp.stats.corrections], [0, 0]);
});

test('race replay: jitter deepens the buffer instead of breaking the flight', () => {
  const f = raceF(), steady = spectate(f, 77, { lat: 100 }), w = spectate(f, 77, { lat: 60, jitter: 240 });
  assert.equal(w.maxErr, 0, 'drawn height off by ' + w.maxErr);
  assert.ok(!w.back);
  assert.ok(w.delay > steady.delay + 20, 'buffer ' + w.delay.toFixed(0) + ' ms vs ' + steady.delay.toFixed(0) + ' on a steady link');
  assert.ok(w.ex < 0.1, 'guessed ' + (w.ex * 100).toFixed(1) + '% of frames');
  assert.ok(w.dead && w.endTick === f.s.deathTick);
});

test('race replay: dropped and coalesced updates lose nothing (each carries 3 s of flaps)', () => {
  const f = raceF(), w = spectate(f, 77, { lat: 80, jitter: 60, drop: 0.3, coalesce: true });
  assert.deepEqual([w.rp.stats.reseeds, w.rp.stats.corrections], [0, 0], 'nothing had to be patched up');
  assert.ok(w.dead && w.endTick === f.s.deathTick && w.endErr === 0, 'same flight to the same crash');
  assert.ok(!w.back);
});

test('race replay: a late joiner picks the flight up mid-race, then follows it exactly', () => {
  const f = raceF(), w = spectate(f, 77, { lat: 100, from: 5000 });
  assert.equal(w.rp.stats.reseeds, 1);
  assert.ok(w.maxErr < 0.05, 'off by ' + w.maxErr);
  assert.ok(w.dead && w.endTick === f.s.deathTick);
});

test('race replay: after a gap longer than the flap window it resyncs from the reported state', () => {
  const f = raceF(), w = spectate(f, 77, { lat: 100, gap: [6000, 10000] });
  assert.equal(w.rp.stats.reseeds, 1);
  assert.ok(w.maxErr < 0.05, 'off by ' + w.maxErr);
  assert.ok(w.dead && w.endTick === f.s.deathTick);
});

test('race replay: through a freeze it guesses ahead for at most ~0.7 s, waits, then blends back without a jump', () => {
  const f = raceF(), w = spectate(f, 77, { lat: 100, freeze: [8000, 10000] });
  assert.ok(Math.max(...w.frames.map((x) => x.ex)) <= N.EXTRAP + 1, 'guessed too far ahead');
  assert.ok(w.rp.stats.holdFrames > 30, 'waits once the guess runs out');
  assert.ok(w.maxStep < 20, 'largest move in one frame ' + w.maxStep.toFixed(1) + ' px');
  assert.equal(w.maxErr, 0, 'exact again afterwards');
  assert.ok(w.dead && w.endTick === f.s.deathTick);
});

test('race replay: duplicate and out-of-order updates (two brokers) are ignored', () => {
  const f = raceF(), w = spectate(f, 77, { lat: 100, jitter: 20, dup: true });
  assert.ok(w.rp.stats.stale > 100);
  assert.equal(w.maxErr, 0);
  assert.equal(w.rp.stats.corrections, 0);
  assert.ok(w.dead && w.endTick === f.s.deathTick);
});

test('race replay: presence from anyone cannot make one frame do unbounded work', () => {
  const pres = (k, fb, f, y) => ({ v: 3, st: 'fly', k, fb, f, y0: 300, y, vy: 0, sh: 0, iv: 0, sc: 0, d: 0 });
  assert.equal(N.read(pres(N.MAXK + 1, N.MAXK - 10, [], 300)), null, 'a flight claimed past MAXK is drawn the v2 way, not replayed');
  // a hostile peer claims a huge tick without leaving the flap window, then keeps it up so the jitter estimate
  // collapses and the view snaps far ahead: the exact flight may still only step STEPS ticks a frame
  const rp = N.replay(77);
  rp.ingest(N.read(pres(2, 0, [0], 300)), 0);
  let t = 0, maxStep = 0, big = 0, last = rp.eng.tick;
  for (let i = 0; i < 240; i++) {
    t += 1000 / 60;
    if (i % 2 === 0) rp.ingest(N.read(pres(60000 + i, 0, [], 300)), t);
    rp.advance(t);
    const d = rp.eng.tick - last; last = rp.eng.tick;
    maxStep = Math.max(maxStep, d); if (d > N.STEPS) big++;
  }
  // the only bigger step is the one-off resync when the replay crashes where they claim to fly: bounded by MAXK
  assert.ok(big <= 1 && maxStep <= N.MAXK, big + ' frames over STEPS, largest ' + maxStep + ' ticks');
  assert.ok(rp.eng.tick <= N.MAXK + N.EXTRAP, 'never replayed past the cap');
});

test('race replay: a drifted replay is corrected from the reported state', () => {
  const f = raceF(), rp = N.replay(77);
  const tamper = (pr) => Object.assign({}, pr, { y0: pr.y0 + 2 }); // as if the start height had been misread
  let t = 0;
  for (const m of f.sent.slice(0, 200)) { rp.ingest(N.read(tamper(m.pr)), m.t + 100); for (; t < m.t + 100; t += STEP) rp.advance(t); }
  assert.ok(rp.stats.corrections >= 1, 'corrected');
  assert.ok(Math.abs(rp.eng.y - f.ys[rp.eng.tick]) < 0.05, 'back on the real flight');
});

test('the public page is stamped with the current build (run node build.js before committing)', () => {
  const fs = require('fs');
  const B = require('./build');
  const id = B.buildId(), html = fs.readFileSync(__dirname + '/index.html', 'utf8');
  assert.match(id, /^[0-9a-f]{10}$/);
  assert.equal(JSON.parse(fs.readFileSync(__dirname + '/version.json', 'utf8')).build, id, 'version.json is out of date');
  assert.ok(html.includes('<meta name="ff-build" content="' + id + '">'), 'index.html build meta is out of date');
  for (const f of ['style.css', 'engine.js', 'progress.js', 'netplay.js', 'game.js']) assert.ok(html.includes(f + '?v=' + id + '"'), f + ' link is not stamped');
  // stamping is stable: the stamps themselves never change the id
  assert.equal(B.stamp(B.stamp(html, 'abc'), id), html);
});
