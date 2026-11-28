# Beanie Hop: round 1 review request for ChatGPT

You're joining a small team building **Beanie Hop**, an original voxel lane-hopping browser game for phones and desktop. The chicken's head is a real man's face from a photo.
Claude (Claude Code) is lead developer and integrates every change. Gemini (visual design, graphics, animation, performance optimisation, independent testing) and Grok (gameplay mechanics, code optimisation, edge-case detection, independent technical review) are reviewing in parallel.
Your review will be compared with theirs, so be specific and disagree openly where you think someone (including Claude) is wrong.

**Your role:** Architecture, advanced reasoning, code review, debugging, gameplay improvements, creative direction.

## How to work
The relevant source files are included at the end of this message. Reply in chat in the format below; it will be passed back to Claude.

**Ground rules**
- Only say `ran-it: yes` if you actually executed the code or tests. Reading the code is fine; just say so.
- Point at exact files and lines. Propose concrete changes (values, code) rather than general advice.
- Rank by impact on how the game plays and looks on a phone.

## What we need from you this round
1. Review the simulation architecture (src/sim): is the split between pure rules and rendering sound, and is anything going to hurt us once the renderer, input and UI are attached?
2. Hunt for logic bugs in game.js and world.js: hop/landing on logs and lily pads, collisions mid-hop, the camera creep and eagle, the input buffer. Point at exact lines.
3. Challenge the big design decision in STATUS.md: the chicken hops TOWARD the camera (down the screen) so the man's face is always visible. Is there a better way to keep the face visible? Argue for or against it.
4. Difficulty curve: look at difficulty(), the lane mix and the speeds/gaps in world.js. Suggest concrete number changes for the first 60 seconds of play and for row 150+.
5. Creative direction: game-over lines, a better title than 'Beanie Hop' if you have one, and one or two replayability ideas that fit the photo-face concept.

## Reply format (please keep it exactly, it is read by a script)
```
reviewer: chatgpt
round: 1
ran-it: yes | no        (yes only if you actually executed the code or the tests)

### F1 <short title>
- severity: high | medium | low
- area: gameplay | visuals | animation | performance | mobile | code | creative
- file: src/sim/game.js:120      (or n/a)
- problem: what is wrong or weak, concretely
- fix: the exact change you propose (numbers, code, or steps)
- confidence: high | medium | low

### F2 ...

## Tests
(optional) new tests as fenced ```js blocks in the style of tests/sim.test.js
```

## Source files
#### `collab/STATUS.md`
```markdown
# Beanie Hop: project status

**What it is:** an original voxel lane-hopping game for phone and desktop browsers. A chicken has to get across endless procedurally generated grass, roads, rivers and railways. The chicken's head is a real man's face from a photo, wearing his knit beanie. The face is the front of the 3D head cube, with a comb, beak and wattle attached to it.

**Lead developer:** Claude (Claude Code). The code lives in git, which is the single source of truth: repo `pixelgravity79/boom-2`, branch `ccr-436599e2-f8j3sd`, folder `beanie-hop/`.

ChatGPT Work's earlier files for this game could not be recovered: they were not in the repo, Google Drive or the published pages. The project was therefore rebuilt from scratch.

## Done and tested

- **Face pipeline** (`tools/make_face.py`)
  - MediaPipe face landmarks level the eyes.
  - Multiclass segmentation keeps face, glasses and beanie, and removes the background.
  - The photo's hazy filter is colour-graded out, and the face is composited onto a white feather texture.
  - It also produces the matching knit beanie side and top textures and a portrait for menus.
  - Output is in `assets/`.
- **Simulation** (`src/sim/`): pure JavaScript, no DOM, fixed 120 Hz step, deterministic per seed.
  - Lane generation, in strict row order from one seeded RNG:
    - grass with trees, rocks and bushes;
    - roads with cars, vans and trucks;
    - rivers with drifting logs or still lily pads;
    - railways with timed trains and warning lights.
  - Everything that moves is an analytic function of time, so any system can ask "where is it at time t?".
  - Rules:
    - hop, bump into trees or the edge;
    - ride logs and get swept off the edge;
    - splash, get hit by a car or train;
    - the camera creeps forward and an eagle takes you if you fall behind;
    - collect corn;
    - a 2-move input buffer.
- **Fairness guarantees,** checked over 300 seeds x 700 rows by `tests/sim.test.js`:
  - an always-open path through trees and lily pads;
  - road gaps that always leave a crossing window of at least 0.38 s;
  - log gaps between about 0.9 and 4.3 tiles;
  - trains always warn before they arrive.
- **Bot** (`src/sim/bot.js`): a lookahead autopilot playing the real rules, plus a static route map. It reaches row 160 on 10 of 12 test seeds.
- **40 simulation tests pass:** `node tests/sim.test.js`. Add `--quick` for a short run. They include the round-1 regressions from ChatGPT and Grok, and the acceptance bar that the bot reaches row 150 on at least 95 of 100 seeds (it reaches 98).
- **Hazard runs are capped:** at most 3, 4, 5 or 7 dangerous rows in a row as the game progresses, with a grass row forced after.

## Playable now

- **3D renderer:** Three.js r170, orthographic camera, shadows, edge-darkened playfield, instanced particles, adaptive quality. About 80 draw calls per frame.
- **Chicken:** a big round 3D head with the man's face moulded onto the front and a knitted beanie wrapped over it, plus comb, beak, wattle, wings and legs. There are no box heads: the body, wings and tail are soft-cornered.
  - Animation: squash and stretch (a sub-stepped spring that is stable at any frame rate), hop lean, and it turns back to face the player.
  - Death animations: car (pancake, face up), train (launched), water (sinks), eagle (carried off).
- **Controls:** tap, swipe, and keyboard (arrows/WASD/Space). Input is buffered.
- **Sound:** synthesized effects and music, including crossing bells and train horns.
- **Screens:** title, HUD, pause, and game over with the portrait. Best score, corn and settings are saved.
- **Characters:** three characters bought with corn: Beanie, Red Tee (hair, red tee) and Pom-Pom (teal pom-pom beanie, puffer jacket). See `src/progress.js` and `src/characters.js`.
- **Secret character:** Curls (from the user's photo) unlocks once every achievement is earned; she can't be bought. Full Flock counts only the shop characters, so there is no circular unlock.
- **Round 3D heads:** `src/render/head.js` builds an egg-shaped head and moulds the photo's face cut-out (`*_head_cutout.webp`, with soft transparent edges) around its front. The face is lifted by the face detector's per-point depth (`tools/make_face.py` writes it into `*_face_meta.json`), so noses, brows and cheeks stand out and catch the light. The dog has a round head with its snout standing out.
- **Character polish:** knitted dome with ribs running up to the crown, a rolled cuff, hair shells, round curls, a round pom-pom, feather textures, a fanned tail, layered wings, three-toed feet, sleeves, hems, a zip and a collar.
- **Achievements:** 21, each paying a corn bonus, with an in-run banner, a list on the game-over card and an achievements screen. Saves from before this are upgraded automatically.
- **The chaser is a dog** (from the user's photo; `tools/make_dog.py` with rembg). If you don't hop for 6 seconds (or fall too far behind), it sprints in from behind, barking. Hopping doesn't call it off: get 7 rows past where the chase began and it gives up; otherwise it pounces. It replaced the eagle; the sim still calls it `eagle` so saves and tests stay compatible.
- **Build:** a single-file build, `dist/index.html`, of about 1.1 MB.
- **Tests:**
  - `tests/progress.test.js`: 18 shop, achievement and save tests.
  - `tests/render.test.js`: 7 tests, including that every face sits on its round head and that hats and hair leave the face open.
  - `tests/e2e.cjs`: 56 browser checks on iPhone 13, Pixel 7, iPad Mini landscape and desktop, including the eagle warning, buying and wearing characters, and achievements. All pass.
- **Round 1 reviews from all three AIs are integrated;** see `collab/LOG.md`.

## Key design decision to challenge

In this genre the camera normally sits behind the character, so you mostly see the back of its head. Here the man's face must stay recognisable, so **the chicken hops toward the camera (down the screen)** and faces the player.

- Tap, or swipe down, moves forward. Swipe up moves back.
- After a sideways move the chicken turns back to look at you.
- When it's flattened by a car it lands face-up, so you can still see who it was.

The cost is that this is less conventional than hopping up the screen.

## Coordinates (for reading the code)

- Columns: x from -4 to 4 is the playfield.
- Rows: r increases forward, and world z = r. The camera is on the +z side, looking back.
- Directions: `f` forward (+r), `b` back, `l` = -x, `r` = +x.
```

#### `src/sim/config.js`
```js
// Shared tuning constants for the simulation. Distances are in tiles, times in seconds.
export const COL_MIN = -4;            // playable columns
export const COL_MAX = 4;
export const WRAP = 17;               // moving things live on a loop x in [-WRAP, WRAP)
export const LOOP = WRAP * 2;
export const DECOR_HALF = 15;         // scenery is generated out to here on each side
export const BACK_LIMIT = -3;         // rows below this are a wall of trees
export const START_SAFE_ROWS = 3;     // rows 0..3 are always plain grass

export const DT = 1 / 120;            // fixed simulation step
export const HOP_TICKS = 18;          // one hop = 0.15 s, a whole number of ticks so landing is exact
export const HOP_TIME = HOP_TICKS * DT;
export const BUMP_TIME = 0.11;        // bumping into a tree / the edge
export const HOP_HEIGHT = 0.42;
export const PLAYER_HALF = 0.28;      // half-width of the chicken's hitbox (x)
export const PLAYER_HALF_R = 0.22;    // half-depth of the chicken's hitbox (rows)
export const LANE_HALF_R = { road: 0.37, rail: 0.43 }; // half-depth of a car / train
export const LOG_TOLERANCE = 0.3;     // how far past a log's end a landing still counts (tiles)
export const SWEPT_X = COL_MAX + 0.95; // ride a log this far out and you're gone
export const QUEUE_MAX = 2;           // buffered inputs while mid-hop
export const INPUT_EXPIRE = 0.4;      // a buffered move older than this is dropped

// 'eagle' is the chaser. Since v4 it is drawn as the dog from the photo; the names stay so saves and tests keep working.
export const EAGLE_MARGIN = 4.3;      // fall this many rows behind the pressure line and the eagle comes
export const EAGLE_WARN_MARGIN = 3.0; // ...and this far behind, the dog comes after you (warning)
export const IDLE_DOG = 6;            // seconds without a hop before the dog comes after you
export const DOG_SPEED = 3.6;         // rows / second: the dog sprints
export const DOG_START = 9.5;         // it appears this many rows behind you, just off the top of the screen
export const DOG_POUNCE = 1.5;        // and pounces from this close
export const DOG_ESCAPE_ROWS = 7;     // get this many rows past where the chase started and it gives up
export const CAM_FOLLOW = 3.2;        // how fast the camera catches up with a player ahead of it
export const TRAIN_START = WRAP + 3;  // trains spawn this far off to the side
export const TRAIN_WARN = 1.25;       // minimum seconds of warning lights before a train arrives
export const trainWarn = (d) => 1.5 - 0.25 * d;

// difficulty 0..1 by row
export const difficulty = (row) => Math.min(1, Math.max(0, row) / 320);
// camera creep speed (rows / second) once the run has started
export const autoScroll = (score) => 0.30 + Math.min(0.38, score * 0.0018);
// longest run of dangerous rows (road / river / rail) before a grass row is forced
export const hazardCap = (row) => (row < 20 ? 3 : row < 60 ? 4 : row < 150 ? 5 : 7);
export const MAX_RIVER_RUN = 3;
export const MAX_CAR_SPEED = 5.8;

export const DIRS = {
  f: { dx: 0, dr: 1 },   // forward = toward the camera (down the screen)
  b: { dx: 0, dr: -1 },
  l: { dx: -1, dr: 0 },
  r: { dx: 1, dr: 0 },
};

export const VEHICLES = {
  car: { len: 1.45 },
  van: { len: 1.75 },
  truck: { len: 2.7 },
};
```

#### `src/sim/rng.js`
```js
// Small deterministic PRNG (mulberry32) with helpers.
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), // inclusive
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted(entries) { // [[value, weight], ...]
      let total = 0;
      for (const e of entries) total += e[1];
      let x = next() * total;
      for (const e of entries) { x -= e[1]; if (x <= 0) return e[0]; }
      return entries[entries.length - 1][0];
    },
  };
}

export function randomSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}
```

#### `src/sim/world.js`
```js
// Procedural lanes. Generated strictly in row order from one seeded RNG, so a seed always gives the same world.
// Everything that moves is an analytic function of time (no per-frame state), which keeps the simulation
// deterministic and lets the renderer, the tests and the bot ask "where is it at time t?" directly.
import { makeRng } from './rng.js';
import * as C from './config.js';

const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function wrapX(x) {
  let v = (x + C.WRAP) % C.LOOP;
  if (v < 0) v += C.LOOP;
  return v - C.WRAP;
}

export const moverX = (lane, m, t) => wrapX(m.x0 + lane.dir * lane.speed * t);

/** The car/truck at x (with the player's half-width), or null. */
export function vehicleAt(lane, x, t, half = C.PLAYER_HALF) {
  for (const m of lane.movers) {
    if (Math.abs(moverX(lane, m, t) - x) < m.len / 2 + half) return m;
  }
  return null;
}

/** Where the chicken would end up landing at `want` on a river lane at time t: on a log slot, a lily pad, or null (splash). */
export function landingSpot(lane, want, t) {
  if (lane.pads) {
    const col = Math.round(want);
    if (col < C.COL_MIN || col > C.COL_MAX) return null; // scenery pads outside the playfield never hold you
    return lane.pads.has(col) && Math.abs(want - col) <= 0.5 ? { x: col, pad: col } : null;
  }
  let best = null;
  for (let i = 0; i < lane.movers.length; i++) {
    const m = lane.movers[i];
    const c = moverX(lane, m, t);
    const half = m.len / 2;
    const local = want - c;
    if (Math.abs(local) > half + C.LOG_TOLERANCE) continue;
    const slot = clamp(Math.round(local + half - 0.5), 0, m.len - 1);
    const off = slot - half + 0.5;
    const d = Math.abs(local - off);
    if (!best || d < best.d) best = { x: c + off, log: { i, off }, d };
  }
  return best;
}

/** Train schedule for a rail lane at time t. */
export function trainState(lane, t) {
  const tr = lane.train;
  const res = { warn: false, active: false, head: 0, tail: 0 };
  const k = Math.floor((t - tr.phase) / tr.period);
  for (const kk of [k, k + 1]) {
    if (kk < 0) continue;
    const local = t - (tr.phase + kk * tr.period);
    if (local >= -(tr.warn || C.TRAIN_WARN) && local < tr.pass) res.warn = true;
    if (local >= 0 && local < tr.pass) {
      res.active = true;
      res.head = -lane.dir * C.TRAIN_START + lane.dir * tr.speed * local;
      res.tail = res.head - lane.dir * tr.len;
    }
  }
  return res;
}

export function trainAt(lane, x, t, half = C.PLAYER_HALF) {
  const s = trainState(lane, t);
  if (!s.active) return false;
  const lo = Math.min(s.head, s.tail), hi = Math.max(s.head, s.tail);
  return x + half > lo && x - half < hi;
}

const CAR_COLORS = 6, TRUCK_COLORS = 4;

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.rng = makeRng(this.seed ^ 0x9e3779b9);
    this.lanes = new Map();
    this.nextRow = C.BACK_LIMIT - 14;
    this.pathCol = 0;
    this.segType = 'grass';
    this.segLeft = 0;
    this.hazRun = 0;     // consecutive dangerous rows generated so far
    this.prev = null;
    this.roadDir = this.rng.chance(0.5) ? 1 : -1;
    this.riverDir = this.rng.chance(0.5) ? 1 : -1;
  }

  lane(row) {
    if (row >= this.nextRow) this.ensure(row);
    return this.lanes.get(row) || null;
  }

  ensure(row) {
    while (this.nextRow <= row) {
      const lane = this.gen(this.nextRow);
      this.lanes.set(lane.row, lane);
      this.prev = lane;
      this.nextRow++;
    }
  }

  prune(belowRow) {
    for (const k of this.lanes.keys()) if (k < belowRow) this.lanes.delete(k);
  }

  pickType(row) {
    if (row <= C.START_SAFE_ROWS) return 'grass';
    if (this.segLeft > 0) { this.segLeft--; return this.segType; }
    const R = this.rng, d = C.difficulty(row);
    const budget = C.hazardCap(row) - this.hazRun;   // dangerous rows still allowed before a breather
    let type, len;
    if (this.segType !== 'grass' && (budget <= 0 || R.chance(0.78 - 0.33 * d))) {
      type = 'grass';
      len = R.int(1, d < 0.45 ? 3 : 2);
    } else {
      const opts = [['road', 0.5 + 0.05 * d]];
      if (row > 9) opts.push(['river', 0.3]);
      if (row > 18) opts.push(['rail', 0.17 + 0.05 * d]);
      const filtered = opts.filter((o) => o[0] !== this.segType);
      type = R.weighted(filtered.length ? filtered : opts);
      len = type === 'road' ? R.int(1, 2 + Math.round(3 * d))
        : type === 'river' ? R.int(1, Math.min(C.MAX_RIVER_RUN, 2 + Math.round(2 * d)))
        : R.int(1, d > 0.35 ? 2 : 1);
      len = Math.max(1, Math.min(len, budget));
    }
    this.segType = type;
    this.segLeft = len - 1;
    return type;
  }

  gen(row) {
    const type = row < C.BACK_LIMIT ? 'grass' : this.pickType(row);
    const lane = {
      row, type, d: C.difficulty(row),
      blocked: new Set(), decor: [], movers: [], dir: 1, speed: 0,
      pads: null, decorPads: null, train: null, coins: [], path: this.pathCol,
    };
    this.hazRun = type === 'grass' ? 0 : this.hazRun + 1;
    if (type === 'grass') this.genGrass(lane);
    else if (type === 'road') this.genRoad(lane);
    else if (type === 'river') this.genRiver(lane);
    else this.genRail(lane);
    return lane;
  }

  genGrass(lane) {
    const R = this.rng, row = lane.row, d = lane.d;
    const add = (x, kind, block = true) => {
      lane.decor.push({ x, kind, v: R.next() });
      if (block) lane.blocked.add(x);
    };
    const scenery = () => R.weighted([['tree', 0.62], ['rock', 0.16], ['bush', 0.12], ['stump', 0.1]]);
    if (row < C.BACK_LIMIT) { // the wall of trees behind the start
      for (let x = -C.DECOR_HALF; x <= C.DECOR_HALF; x++) if (R.chance(0.8)) add(x, 'tree');
      return;
    }
    for (let x = -C.DECOR_HALF; x <= C.DECOR_HALF; x++) {
      if (x >= C.COL_MIN && x <= C.COL_MAX) continue;
      if (R.chance(Math.abs(x) === C.COL_MAX + 1 ? 0.7 : 0.5)) add(x, scenery());
    }
    // the guaranteed path wanders by at most one column per grass row
    const from = this.pathCol;
    const to = clamp(from + R.int(-1, 1), C.COL_MIN + 1, C.COL_MAX - 1);
    const keep = new Set([from, to]);
    let density = row <= C.START_SAFE_ROWS ? 0.1 : lerp(0.13, 0.3, d);
    if (this.prev && this.prev.type === 'river') density *= 0.35; // lots of landing spots after water
    for (let x = C.COL_MIN; x <= C.COL_MAX; x++) {
      if (keep.has(x)) continue;
      if (row >= 0 && row <= 1 && Math.abs(x) <= 1) continue;
      if (row >= 0 && row <= C.START_SAFE_ROWS && x === 0) continue;
      if (R.chance(density)) add(x, scenery());
    }
    // never wall off more than 5 of the 9 columns
    while (lane.blocked.size > 0 && [...lane.blocked].filter((x) => x >= C.COL_MIN && x <= C.COL_MAX).length > 5) {
      const inside = lane.decor.filter((o) => o.x >= C.COL_MIN && o.x <= C.COL_MAX);
      const o = inside[Math.floor(R.next() * inside.length)];
      lane.decor.splice(lane.decor.indexOf(o), 1);
      lane.blocked.delete(o.x);
    }
    for (let x = -C.DECOR_HALF; x <= C.DECOR_HALF; x++) { // flowers and tufts never block
      if (!lane.blocked.has(x) && R.chance(0.14)) lane.decor.push({ x, kind: R.chance(0.5) ? 'flowers' : 'tuft', v: R.next(), soft: true });
    }
    this.pathCol = to;
    lane.path = to;
    if (row > C.START_SAFE_ROWS && R.chance(0.15)) {   // corn: the shop's currency
      const free = [];
      for (let x = C.COL_MIN; x <= C.COL_MAX; x++) if (!lane.blocked.has(x)) free.push(x);
      lane.coins.push(R.pick(free));
    }
  }

  genRoad(lane) {
    const R = this.rng, d = lane.d;
    if (R.chance(0.7)) this.roadDir = -this.roadDir;
    lane.dir = this.roadDir;
    let speed = lerp(1.65, 3.7, d) * R.range(0.85, 1.2);
    if (lane.row >= 20 && R.chance(0.08 + 0.1 * d)) speed *= 1.45; // the occasional speedster lane
    lane.speed = Math.min(speed, C.MAX_CAR_SPEED);
    speed = lane.speed;
    const truckLane = R.chance(0.25 + 0.2 * d);
    const minGap = 2 * C.PLAYER_HALF + speed * lerp(0.62, 0.4, d) + 0.55;
    const maxGap = minGap + lerp(6.5, 3.2, d);
    const start = R.range(0, C.LOOP);
    const color = R.int(0, truckLane ? TRUCK_COLORS - 1 : CAR_COLORS - 1);
    let used = 0;
    for (;;) {
      const kind = truckLane ? (R.chance(0.8) ? 'truck' : 'van') : (R.chance(0.78) ? 'car' : 'van');
      const len = C.VEHICLES[kind].len;
      if (used + len + minGap > C.LOOP && lane.movers.length) break;
      lane.movers.push({ x0: start + used + len / 2, len, kind, color: R.chance(0.7) ? color : R.int(0, truckLane ? TRUCK_COLORS - 1 : CAR_COLORS - 1) });
      used += len + R.range(minGap, maxGap);
    }
    lane.minGap = minGap;
    if (R.chance(0.035)) lane.coins.push(R.int(C.COL_MIN, C.COL_MAX));
  }

  genRiver(lane) {
    const R = this.rng, d = lane.d;
    const prevRiver = this.prev && this.prev.type === 'river';
    if (R.chance(lerp(0.38, 0.18, d)) && !(prevRiver && this.prev.pads)) {
      lane.pads = new Set([this.pathCol]);
      const extra = R.int(1, 3);
      for (let i = 0; i < extra; i++) lane.pads.add(R.int(C.COL_MIN, C.COL_MAX));
      lane.decorPads = new Set();
      for (let x = -C.DECOR_HALF; x <= C.DECOR_HALF; x++) { // scenery only: drawn, never landed on
        if ((x < C.COL_MIN || x > C.COL_MAX) && R.chance(0.15)) lane.decorPads.add(x);
      }
      lane.speed = 0;
      return;
    }
    this.riverDir = prevRiver ? -this.riverDir : (R.chance(0.5) ? 1 : -1);
    lane.dir = this.riverDir;
    lane.speed = lerp(0.95, 1.95, d) * R.range(0.85, 1.15);
    const maxLen = d < 0.5 ? 4 : 3;
    const gMin = 1.1, gMax = lerp(2.6, 3.6, d);
    // pick n logs with random gaps, then spread the leftover evenly so the loop closes inside [gMin, gMax]
    const meanLen = (2 + maxLen) / 2, meanGap = (gMin + gMax) / 2;
    const n = Math.max(3, Math.round(C.LOOP / (meanLen + meanGap)));
    let lens, gaps;
    for (let attempt = 0; ; attempt++) {
      lens = []; gaps = [];
      for (let i = 0; i < n; i++) { lens.push(R.int(2, maxLen)); gaps.push(R.range(gMin, gMax)); }
      const total = lens.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
      const adj = (C.LOOP - total) / n;
      gaps = gaps.map((g) => g + adj);
      if (gaps.every((g) => g >= gMin * 0.75 && g <= gMax + 0.7)) break;
      if (attempt > 30) { // fallback: even spacing always closes the loop
        lens = lens.map(() => 3);
        gaps = lens.map(() => C.LOOP / n - 3);
        break;
      }
    }
    let pos = R.range(0, C.LOOP);
    for (let i = 0; i < n; i++) {
      lane.movers.push({ x0: pos + lens[i] / 2, len: lens[i], kind: 'log' });
      pos += lens[i] + gaps[i];
    }
    lane.maxGap = gMax + 0.7;
  }

  genRail(lane) {
    const R = this.rng, d = lane.d;
    lane.dir = R.chance(0.5) ? 1 : -1;
    const cars = R.int(2, 4);
    const speed = R.range(24, 30);
    const len = 3.4 + cars * 3.3;
    const period = R.range(lerp(10, 6.5, d), lerp(14, 9, d));
    lane.train = { cars, speed, len, period, phase: R.range(0.6, period), pass: (2 * C.TRAIN_START + len) / speed, warn: C.trainWarn(d) };
    if (R.chance(0.05)) lane.coins.push(R.int(C.COL_MIN, C.COL_MAX));
  }
}
```

#### `src/sim/game.js`
```js
// The game rules. Pure logic, no DOM or WebGL: the renderer, the tests and the bot all drive this.
import * as C from './config.js';
import { World, moverX, vehicleAt, landingSpot, trainAt } from './world.js';
import { randomSeed } from './rng.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Game {
  constructor(seed = randomSeed(), world = null) {
    this.seed = seed >>> 0;
    this.world = world || new World(this.seed);
    this.t = 0;
    this.tick = 0;
    this.eagleWarn = false;
    this.dog = null;   // row of the chasing dog while it is after you, else null
    this.chaseRow = 0; // your row when the current chase started
    this.escapes = 0;  // chases survived this run
    this.state = 'ready'; // ready -> playing -> dead
    this.p = { x: 0, r: 0, face: 'f', hop: null, log: null, bumpT: -9, bumpUntil: 0, bumpDir: 'f', lastMoveT: 0 };
    this.queue = [];
    this.score = 0;
    this.corn = 0;
    this.collected = new Set();
    this.cam = 0;
    this.started = false;
    this.death = null;
    this.events = [];
    this.hops = 0;
  }

  clone() {
    const g = Object.create(Game.prototype);
    Object.assign(g, this);
    g.p = { ...this.p, hop: this.p.hop && { ...this.p.hop }, log: this.p.log && { ...this.p.log } };
    g.queue = this.queue.map((q) => ({ ...q }));
    g.collected = new Set(this.collected);
    g.events = [];
    return g;
  }

  lane(row) { return this.world.lane(row); }

  /** Queue a move: 'f' forward (toward the camera), 'b' back, 'l' left (-x), 'r' right (+x). */
  input(dir) {
    if (this.state === 'dead' || typeof dir !== 'string' || !Object.hasOwn(C.DIRS, dir)) return false;
    const q = this.queue;
    if (q.length >= C.QUEUE_MAX) {
      if (q[q.length - 1].dir === dir) return false;   // already buffered
      q[q.length - 1] = { dir, t: this.t };             // a correction replaces the stale last move
    } else q.push({ dir, t: this.t });
    if (this.state === 'ready') { this.state = 'playing'; this.started = true; this.p.lastMoveT = this.t; } // the stand-still timer starts with the run
    return true;
  }

  /** Continuous position at time t (defaults to now): x, r (row, fractional mid-hop), y (height), k (hop progress). */
  pos(t = this.t) {
    const p = this.p;
    if (this.death) return { x: this.death.x, r: this.death.r, y: 0, k: 1, rEff: Math.round(this.death.r) };
    if (p.hop) {
      const h = p.hop;
      const k = clamp((t - h.t0) / h.dur, 0, 1);
      return { x: h.fx + (h.tx - h.fx) * k, r: h.fr + (h.tr - h.fr) * k, y: C.HOP_HEIGHT * 4 * k * (1 - k), k, rEff: k < 0.5 ? h.fr : h.tr };
    }
    if (p.log) {
      const lane = this.lane(p.r);
      return { x: moverX(lane, lane.movers[p.log.i], t) + p.log.off, r: p.r, y: 0, k: 1, rEff: p.r };
    }
    return { x: p.x, r: p.r, y: 0, k: 1, rEff: p.r };
  }

  step(dt = C.DT) {
    this.t += dt;
    this.tick++;
    if (this.state !== 'playing') return;
    const p = this.p;
    if (p.hop && this.tick >= p.hop.endTick) this.land();
    if (this.state !== 'playing') return;
    // resolve where we are now before any buffered move can carry us out of it
    if (p.log && !p.hop) {
      p.x = this.pos().x;
      if (Math.abs(p.x) > C.SWEPT_X) return this.die('swept');
    }
    this.checkHazards();
    if (this.state !== 'playing') return;
    while (this.queue.length && this.t - this.queue[0].t > C.INPUT_EXPIRE) this.queue.shift();
    if (!p.hop && this.queue.length && this.t >= p.bumpUntil) this.startHop(this.queue.shift().dir);
    // pressure line: creeps forward on its own, catches up with a player ahead of it, never moves back
    const pr = this.pos().r;
    this.cam += C.autoScroll(this.score) * dt;
    if (pr > this.cam) this.cam += (pr - this.cam) * (1 - Math.exp(-C.CAM_FOLLOW * dt));
    const behind = this.cam - pr;
    // the dog comes if you stand still for IDLE_DOG seconds, or fall too far behind the pressure line.
    // Once it's after you, hopping doesn't call it off: get DOG_ESCAPE_ROWS rows past where it started.
    const idle = p.hop ? 0 : this.t - p.lastMoveT;
    if (!this.eagleWarn && (idle >= C.IDLE_DOG || behind > C.EAGLE_WARN_MARGIN)) {
      this.eagleWarn = true;
      this.chaseRow = p.r;
      if (this.dog === null || this.dog < pr - C.DOG_START) this.dog = pr - C.DOG_START;
      this.events.push({ type: 'eagleWarn' });
    }
    if (this.eagleWarn) {
      this.dog += C.DOG_SPEED * dt;
      if (this.dog >= pr - C.DOG_POUNCE) return this.die('eagle', { dogR: this.dog });
      if (p.r >= this.chaseRow + C.DOG_ESCAPE_ROWS) {   // landed 7 rows on (even mid-way through the next hop): it gives up
        this.eagleWarn = false;
        this.escapes++;
        p.lastMoveT = this.t;          // a fresh IDLE_DOG seconds before it can come back
        this.events.push({ type: 'eagleWarnEnd', reason: 'outran' });
      }
    } else if (this.dog !== null) {    // gave up: trots back off the top of the screen
      this.dog -= C.DOG_SPEED * 0.8 * dt;
      if (this.dog < pr - C.DOG_START - 3) this.dog = null;
    }
    if (behind > C.EAGLE_MARGIN) this.die('eagle', { dogR: this.dog === null ? pr - C.DOG_START : this.dog });
  }

  /** Take the events produced since the last call. */
  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  startHop(dir) {
    const p = this.p, { dx, dr } = C.DIRS[dir];
    p.face = dir;
    const tr = p.r + dr;
    if (tr < C.BACK_LIMIT) return this.bump(dir);
    const to = this.lane(tr);
    const t1 = this.t + C.HOP_TIME;
    const fx = this.pos().x;
    let tx, spot = null;
    if (to.type === 'river') {
      // sideways on a log keeps the log's drift; anything else jumps straight from where we are
      const base = dr === 0 && p.log ? moverX(to, to.movers[p.log.i], t1) + p.log.off : fx;
      const want = base + dx;
      if (dx !== 0 && Math.abs(want) > C.COL_MAX + 0.5) return this.bump(dir);
      spot = landingSpot(to, want, t1);
      tx = spot ? spot.x : want;
    } else {
      tx = Math.round(fx + dx);
      if (p.log && dx === 0) tx = clamp(tx, C.COL_MIN, C.COL_MAX); // stepping off a log near the edge still works
      if (tx < C.COL_MIN || tx > C.COL_MAX) return this.bump(dir);
      if (to.type === 'grass' && to.blocked.has(tx)) return this.bump(dir);
    }
    const from = this.lane(p.r);
    p.hop = { fx, fr: p.r, tx, tr, t0: this.t, dur: C.HOP_TIME, endTick: this.tick + C.HOP_TICKS, spot, dir, fromLog: !!p.log, fromPad: !!(from.pads && !p.log) };
    p.log = null;
    this.hops++;
    this.events.push({ type: 'hop', dir, from: this.lane(p.r).type, to: to.type });
  }

  bump(dir) {
    const p = this.p;
    p.face = dir;
    p.bumpT = this.t;
    p.bumpDir = dir;
    p.bumpUntil = this.t + C.BUMP_TIME;
    this.events.push({ type: 'bump', dir });
  }

  land() {
    const p = this.p, h = p.hop;
    p.hop = null;
    p.r = h.tr;
    p.x = h.tx;
    p.lastMoveT = this.t;
    const lane = this.lane(p.r);
    if (lane.type === 'river') {
      if (!h.spot) return this.die('splash');
      if (h.spot.log) {
        p.log = { ...h.spot.log };
        p.x = this.pos().x;
      } else p.x = h.spot.pad;
    }
    this.checkHazards();                 // a fatal landing earns nothing
    if (this.state !== 'playing') return;
    const col = Math.round(p.x);
    if (lane.coins.includes(col) && Math.abs(p.x - col) < 0.5) {
      const key = p.r + ':' + col;
      if (!this.collected.has(key)) {
        this.collected.add(key);
        this.corn++;
        this.events.push({ type: 'coin', x: col, r: p.r });
      }
    }
    if (p.r > this.score) {
      this.score = p.r;
      this.events.push({ type: 'score', score: this.score });
    }
    this.events.push({ type: 'land', lane: lane.type, onLog: !!p.log, pad: lane.pads ? true : false, x: p.x, r: p.r });
  }

  checkHazards() {
    const pos = this.pos();
    const r0 = Math.floor(pos.r), r1 = Math.ceil(pos.r);
    for (const row of r0 === r1 ? [r0] : [r0, r1]) {
      const lane = this.lane(row);
      const halfR = C.LANE_HALF_R[lane.type];
      if (!halfR || Math.abs(pos.r - row) >= C.PLAYER_HALF_R + halfR) continue; // mid-hop: only lanes the hitbox overlaps
      if (lane.type === 'road') {
        const m = vehicleAt(lane, pos.x, this.t);
        if (m) return this.die('car', { vehicle: m, dir: lane.dir, speed: lane.speed, vx: moverX(lane, m, this.t), row });
      } else if (trainAt(lane, pos.x, this.t)) return this.die('train', { dir: lane.dir, row });
    }
  }

  die(kind, info = {}) {
    const pos = this.pos();
    this.death = { kind, t: this.t, x: pos.x, r: info.row !== undefined ? info.row : pos.r, y: pos.y, face: this.p.face, ...info };
    this.state = 'dead';
    this.queue.length = 0;
    this.events.push({ type: 'death', kind });
  }

  /** Rows that should exist right now (used to prune memory). */
  prune() {
    this.world.prune(Math.floor(Math.min(this.cam, this.p.r)) - 30);
  }
}
```

#### `src/sim/bot.js`
```js
// A lookahead autopilot. It plays the real rules on cloned games, so it doubles as a fairness check:
// if the bot can routinely get deep into a seed, the generator isn't producing impossible layouts.
import * as C from './config.js';

const ACTIONS = ['f', 'l', 'r', 'w', 'b'];

function advance(g, a) {
  if (a === 'w') {
    for (let i = 0; i < 10; i++) { g.step(C.DT); if (g.state === 'dead') return false; }
    return true;
  }
  g.input(a);
  for (let i = 0; i < 40; i++) {
    g.step(C.DT);
    if (g.state === 'dead') return false;
    if (!g.p.hop && !g.queue.length && g.t >= g.p.bumpUntil) break;
  }
  return true;
}

function survives(g, secs) {
  const h = g.clone();
  const n = Math.ceil(secs / C.DT);
  for (let i = 0; i < n; i++) { h.step(C.DT); if (h.state === 'dead') return false; }
  return true;
}

// Static route map: moves needed from each tile to reach `ahead` rows further, treating trees as walls,
// lily-pad rows as pads only and everything else (roads, rails, log rows) as open. Lets the bot plan
// around dead-end pockets that a short timing lookahead can't see out of.
function routeField(game, ahead = 10, behind = 5) {
  const r0 = game.p.r - behind, r1 = game.p.r + ahead, W = C.COL_MAX - C.COL_MIN + 1;
  const open = (x, r) => {
    if (r < C.BACK_LIMIT || x < C.COL_MIN || x > C.COL_MAX) return false;
    const l = game.lane(r);
    if (l.type === 'grass') return !l.blocked.has(x);
    if (l.pads) return l.pads.has(x);
    return true;
  };
  const dist = new Map(), q = [];
  for (let x = C.COL_MIN; x <= C.COL_MAX; x++) if (open(x, r1)) { dist.set(r1 * W + x, 0); q.push([x, r1]); }
  for (let i = 0; i < q.length; i++) {
    const [x, r] = q[i], d = dist.get(r * W + x);
    for (const [nx, nr] of [[x, r - 1], [x - 1, r], [x + 1, r], [x, r + 1]]) {
      if (nr < r0 || nr > r1 || !open(nx, nr) || dist.has(nr * W + nx)) continue;
      // sideways moves across a pad row are only possible pad-to-pad (handled by open), log rows are free
      dist.set(nr * W + nx, d + 1);
      q.push([nx, nr]);
    }
  }
  return { get: (x, r) => { const v = dist.get(r * W + Math.round(x)); return v === undefined ? 99 : v; }, r1 };
}

let field = null;

function value(g) {
  const pos = g.pos();
  let v = g.score * 4 + g.p.r * 2 - field.get(pos.x, g.p.r) * 6 - Math.abs(pos.x) * 0.3 + g.corn * 2;
  if (g.p.log) v -= Math.max(0, Math.abs(pos.x) - 2.5) * 3; // don't ride logs toward the edge
  v -= Math.max(0, g.cam - pos.r) * 4;                       // stay ahead of the eagle
  return v;
}

function search(g, depth) {
  if (depth === 0) return survives(g, 0.5) ? value(g) : -1e9;   // a plan must stay alive a beat longer than its last move
  let best = -1e9;
  for (const a of ACTIONS) {
    if (a === 'b' && depth < 2) continue;
    const h = g.clone();
    if (!advance(h, a)) continue;
    const v = search(h, depth - 1);
    if (v > best) best = v;
  }
  return best;
}

/** Best next action for the current game: 'f' | 'b' | 'l' | 'r' | null (wait a moment). */
export function decide(game, depth = 3) {
  if (game.state === 'dead') return null;
  field = routeField(game);
  let best = null, bestV = -Infinity;
  for (const a of ACTIONS) {
    const h = game.clone();
    if (!advance(h, a)) continue;
    const v = search(h, depth - 1) + (a === 'f' ? 0.5 : 0);
    if (v > bestV) { bestV = v; best = a; }
  }
  return best === 'w' ? null : best;
}

/** Play a headless game with the bot. Returns { score, kind, t, corn, hops }. */
export function autoplay(game, { maxRows = 200, maxTime = 600, depth = 3 } = {}) {
  game.input('f');
  let steps = 0;
  while (game.state === 'playing' && game.score < maxRows && game.t < maxTime) {
    if (!game.p.hop && !game.queue.length && game.t >= game.p.bumpUntil) {
      const a = decide(game, depth);
      if (a) game.input(a);
      else for (let i = 0; i < 6; i++) game.step(C.DT);
    }
    game.step(C.DT);
    if (++steps % 600 === 0) game.prune();
  }
  return { score: game.score, kind: game.death ? game.death.kind : null, t: +game.t.toFixed(1), corn: game.corn, hops: game.hops };
}
```

#### `tests/sim.test.js`
```js
// Simulation tests: determinism, generator guarantees, rules, and a bot fairness run.
// Run: node tests/sim.test.js            (add --quick to skip the long bot run)
import * as C from '../src/sim/config.js';
import { World, moverX, trainState, wrapX, landingSpot } from '../src/sim/world.js';
import { Game } from '../src/sim/game.js';
import { autoplay } from '../src/sim/bot.js';

const quick = process.argv.includes('--quick');
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n       ')); }
}
function assert(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

function stepFor(g, secs) { const n = Math.round(secs / C.DT); for (let i = 0; i < n; i++) g.step(C.DT); }

// A world whose first rows are hand-made, for rule tests
function custom(lanes, seed = 1, rows = 40) {
  const w = new World(seed);
  w.ensure(C.BACK_LIMIT - 1);
  const base = (row) => ({ row, type: 'grass', d: 0, blocked: new Set(), decor: [], movers: [], dir: 1, speed: 0, pads: null, train: null, coins: [] });
  for (let row = C.BACK_LIMIT; row < rows; row++) w.lanes.set(row, { ...base(row), ...(lanes[row] || {}) });
  w.nextRow = rows;
  w.pathCol = 0;
  return new Game(seed, w);
}

console.log('determinism');
test('same seed, same world', () => {
  const a = new World(1234), b = new World(1234);
  for (let r = 0; r < 600; r++) {
    const la = a.lane(r), lb = b.lane(r);
    assert(la.type === lb.type, 'type differs at ' + r);
    assert(JSON.stringify(la.movers) === JSON.stringify(lb.movers), 'movers differ at ' + r);
    assert([...la.blocked].join() === [...lb.blocked].join(), 'trees differ at ' + r);
  }
});
test('different seeds, different worlds', () => {
  const a = new World(1), b = new World(2);
  let diff = 0;
  for (let r = 0; r < 200; r++) if (a.lane(r).type !== b.lane(r).type) diff++;
  assert(diff > 20, 'only ' + diff + ' differing rows');
});
test('wrapX stays in range', () => {
  for (const x of [-100, -17, -16.99, 0, 16.99, 17, 33.5, 1000]) { const v = wrapX(x); assert(v >= -C.WRAP && v < C.WRAP, x + ' -> ' + v); }
});

console.log('generator guarantees (300 seeds x 700 rows)');
const SEEDS = quick ? 60 : 300, ROWS = 700;
const stats = { grass: 0, road: 0, river: 0, rail: 0 };
test('start area is safe grass', () => {
  for (let s = 0; s < SEEDS; s++) {
    const w = new World(s);
    for (let r = 0; r <= C.START_SAFE_ROWS; r++) assert(w.lane(r).type === 'grass', 'seed ' + s + ' row ' + r);
    assert(!w.lane(0).blocked.has(0), 'start tile blocked');
  }
});
test('a static path always exists (trees, lily pads) from the start to row ' + ROWS, () => {
  for (let s = 0; s < SEEDS; s++) {
    const w = new World(s);
    let reach = new Set([0]);
    for (let r = 1; r < ROWS; r++) {
      const lane = w.lane(r);
      stats[lane.type]++;
      const ok = (x) => x >= C.COL_MIN && x <= C.COL_MAX && (lane.type !== 'grass' || !lane.blocked.has(x)) && (!lane.pads || lane.pads.has(x));
      // forward from any reachable column, then sideways along open tiles (not on pads: you can't walk on water)
      let next = new Set([...reach].filter(ok));
      if (lane.type !== 'river' || !lane.pads) {
        const all = lane.type === 'river' ? null : true;
        if (all) {
          let grew = true;
          while (grew) { grew = false; for (const x of [...next]) for (const nx of [x - 1, x + 1]) if (ok(nx) && !next.has(nx)) { next.add(nx); grew = true; } }
        } else { // log lane: logs sweep every column, so anything is reachable
          next = new Set(); for (let x = C.COL_MIN; x <= C.COL_MAX; x++) next.add(x);
        }
      }
      assert(next.size > 0, 'seed ' + s + ': dead end at row ' + r + ' (' + lane.type + ')');
      reach = next;
    }
  }
});
test('road gaps always leave a crossing window', () => {
  for (let s = 0; s < SEEDS; s++) {
    const w = new World(s);
    for (let r = 0; r < ROWS; r++) {
      const l = w.lane(r);
      if (l.type !== 'road') continue;
      const xs = l.movers.map((m) => ({ a: moverX(l, m, 0) - m.len / 2, b: moverX(l, m, 0) + m.len / 2 })).sort((p, q) => p.a - q.a);
      for (let i = 0; i < xs.length; i++) {
        const nxt = xs[(i + 1) % xs.length];
        let gap = nxt.a - xs[i].b;
        if (i === xs.length - 1) gap += C.LOOP;
        if (xs.length === 1) gap = C.LOOP - (xs[0].b - xs[0].a);
        assert(gap >= l.minGap - 1e-6, `seed ${s} row ${r}: gap ${gap.toFixed(2)} < ${l.minGap.toFixed(2)}`);
        const window = (gap - 2 * C.PLAYER_HALF) / l.speed;
        assert(window >= 0.38, `seed ${s} row ${r}: crossing window ${window.toFixed(2)}s`);
      }
    }
  }
});
test('log gaps are jumpable-to (never a long empty stretch)', () => {
  for (let s = 0; s < SEEDS; s++) {
    const w = new World(s);
    for (let r = 0; r < ROWS; r++) {
      const l = w.lane(r);
      if (l.type !== 'river' || l.pads) continue;
      const xs = l.movers.map((m) => ({ a: moverX(l, m, 0) - m.len / 2, b: moverX(l, m, 0) + m.len / 2 })).sort((p, q) => p.a - q.a);
      for (let i = 0; i < xs.length; i++) {
        let gap = (i === xs.length - 1 ? xs[0].a + C.LOOP : xs[i + 1].a) - xs[i].b;
        assert(gap > 0.5 && gap < 4.4, `seed ${s} row ${r}: log gap ${gap.toFixed(2)}`);
      }
    }
  }
});
test('lily pad rows contain the path column and never stack', () => {
  for (let s = 0; s < SEEDS; s++) {
    const w = new World(s);
    for (let r = 1; r < ROWS; r++) {
      const l = w.lane(r);
      if (!l.pads) continue;
      assert(l.pads.has(l.path), `seed ${s} row ${r}`);
      assert(!w.lane(r - 1).pads, `seed ${s} row ${r}: two pad rows in a row`);
    }
  }
});
test('trains never overlap themselves and always warn first', () => {
  for (let s = 0; s < 80; s++) {
    const w = new World(s);
    for (let r = 0; r < ROWS; r++) {
      const l = w.lane(r);
      if (l.type !== 'rail') continue;
      assert(l.train.pass + l.train.warn < l.train.period && l.train.warn >= C.TRAIN_WARN, `seed ${s} row ${r}`);
      const arrive = l.train.phase + l.train.period * 3;
      assert(trainState(l, arrive - 0.5).warn && !trainState(l, arrive - 0.5).active, 'no warning');
      assert(trainState(l, arrive + 0.3).active, 'not active');
    }
  }
});
console.log('       lane mix:', JSON.stringify(stats));

console.log('rules');
test('hop forward moves one row toward the camera and scores', () => {
  const g = custom({});
  assert(g.input('f'));
  assert(g.state === 'playing');
  stepFor(g, C.HOP_TIME / 2);
  assert(g.p.hop && g.pos().y > 0.3, 'mid-air');
  stepFor(g, C.HOP_TIME);
  assert(g.p.r === 1 && g.score === 1 && !g.p.hop);
});
test('trees and the edge block moves (bump, no move)', () => {
  const g = custom({ 1: { blocked: new Set([0]) } });
  g.input('f'); stepFor(g, 0.3);
  assert(g.p.r === 0, 'walked into a tree');
  for (let i = 0; i < 6; i++) { g.input('r'); stepFor(g, 0.25); }
  assert(g.p.x === C.COL_MAX, 'went past the edge: ' + g.p.x);
});
test('cannot walk behind the tree wall', () => {
  const g = custom({});
  for (let i = 0; i < 6; i++) { g.input('b'); stepFor(g, 0.2); }
  assert(g.p.r === C.BACK_LIMIT, 'r=' + g.p.r);
});
test('input buffer holds two moves', () => {
  const g = custom({});
  assert(g.input('f') && g.input('f') && !g.input('f'));
  stepFor(g, C.HOP_TIME * 2 + 0.05);
  assert(g.p.r === 2, 'r=' + g.p.r);
});
test('a car kills', () => {
  const g = custom({ 1: { type: 'road', dir: 1, speed: 2, movers: [{ x0: -3, len: 1.45, kind: 'car', color: 0 }] } });
  g.input('f'); stepFor(g, 2);
  assert(g.state === 'dead' && g.death.kind === 'car', 'state ' + g.state);
});
test('you can cross a road between cars', () => {
  const g = custom({ 1: { type: 'road', dir: 1, speed: 2, movers: [{ x0: -8, len: 1.45, kind: 'car', color: 0 }] } });
  g.input('f'); g.input('f'); stepFor(g, 0.5);
  assert(g.state === 'playing' && g.p.r === 2);
});
test('water without a log splashes', () => {
  const g = custom({ 1: { type: 'river', dir: 1, speed: 1, movers: [{ x0: 8, len: 3, kind: 'log' }] } });
  g.input('f'); stepFor(g, 0.3);
  assert(g.state === 'dead' && g.death.kind === 'splash');
});
test('logs carry you, and sweep you off the edge', () => {
  const g = custom({ 1: { type: 'river', dir: 1, speed: 1.5, movers: [{ x0: 0, len: 3, kind: 'log' }] } });
  g.input('f'); stepFor(g, 0.2);
  assert(g.state === 'playing' && g.p.log, 'not on log');
  const x0 = g.pos().x;
  stepFor(g, 1);
  assert(near(g.pos().x - x0, 1.5, 0.02), 'drift ' + (g.pos().x - x0));
  stepFor(g, 6);
  assert(g.state === 'dead' && g.death.kind === 'swept', g.state);
});
test('landing on a log snaps to a slot; hopping off rounds to a column', () => {
  const g = custom({ 1: { type: 'river', dir: 1, speed: 0.001, movers: [{ x0: 0.3, len: 3, kind: 'log' }] } });
  g.input('f'); stepFor(g, 0.2);
  assert(near(g.pos().x, 0.3, 0.01), 'x ' + g.pos().x);
  g.input('f'); stepFor(g, 0.2);
  assert(g.p.r === 2 && g.p.x === 0, 'x ' + g.p.x);
});
test('lily pads hold, open water next to them does not', () => {
  const g = custom({ 1: { type: 'river', pads: new Set([0]), speed: 0 } });
  g.input('f'); stepFor(g, 0.2);
  assert(g.state === 'playing' && g.p.r === 1);
  g.input('r'); stepFor(g, 0.2);
  assert(g.state === 'dead' && g.death.kind === 'splash');
});
test('trains kill on the tracks', () => {
  const g = custom({ 1: { type: 'rail', dir: 1, train: { cars: 2, speed: 25, len: 10, period: 6, phase: 0.5, pass: (2 * C.TRAIN_START + 10) / 25 } } });
  g.input('f'); stepFor(g, 2.5);
  assert(g.state === 'dead' && g.death.kind === 'train', g.state);
});
test('standing still too long brings the eagle', () => {
  const g = custom({});
  g.input('f'); stepFor(g, 4);
  assert(g.state === 'playing', 'died too early');
  stepFor(g, 12);
  assert(g.state === 'dead' && g.death.kind === 'eagle', g.state);
});
test('corn is collected once', () => {
  const g = custom({ 1: { coins: [0] } });
  g.input('f'); stepFor(g, 0.2); g.input('b'); stepFor(g, 0.2); g.input('f'); stepFor(g, 0.2);
  assert(g.corn === 1, 'corn ' + g.corn);
});
test('clone is independent', () => {
  const g = custom({});
  g.input('f'); stepFor(g, 0.05);
  const h = g.clone(); stepFor(h, 0.3); h.input('f'); stepFor(h, 0.3);
  assert(h.p.r === 2 && g.p.r === 0 && g.p.hop, 'clone leaked');
});

console.log('round 1 review regressions (ChatGPT, Grok)');
// ChatGPT F3
test('a queued hop cannot escape the swept boundary', () => {
  const g = custom({ 1: { type: 'river', speed: 1, dir: 1, movers: [{ x0: 4.945, len: 3, kind: 'log' }] } });
  g.state = 'playing'; g.p.r = 1; g.p.x = 4.945; g.p.log = { i: 0, off: 0 };
  g.input('f');
  g.step(C.DT);
  assert(g.state === 'dead' && g.death.kind === 'swept', g.state);
});
// ChatGPT F5
test('decorative lily pads outside the playfield cannot be landed on', () => {
  const g = custom({ 0: { type: 'river', speed: 0, movers: [{ x0: 4.7, len: 3, kind: 'log' }] }, 1: { type: 'river', pads: new Set([0, 5]) } });
  g.state = 'playing'; g.p.log = { i: 0, off: 0 };
  g.input('f');
  stepFor(g, 0.2);
  assert(g.state === 'dead' && g.death.kind === 'splash', g.state);
});
test('generated scenery pads are kept apart from playable ones', () => {
  for (let s = 0; s < 40; s++) {
    const w = new World(s);
    for (let r = 0; r < 300; r++) {
      const l = w.lane(r);
      if (l.pads) for (const x of l.pads) assert(x >= C.COL_MIN && x <= C.COL_MAX, `seed ${s} row ${r}: playable pad at ${x}`);
    }
  }
});
// ChatGPT F6
test('a fatal landing awards neither corn nor score', () => {
  const g = custom({ 1: { type: 'road', dir: 1, speed: 2, movers: [{ x0: -1.295, len: 1.45, kind: 'car' }], coins: [0] } });
  g.input('f');
  stepFor(g, 0.2);
  assert(g.state === 'dead' && g.death.kind === 'car', g.state);
  assert(g.corn === 0 && g.score === 0, `corn ${g.corn} score ${g.score}`);
  assert(!g.events.some((e) => e.type === 'coin' || e.type === 'land'), 'reward events emitted');
});
// ChatGPT F9
test('invalid and inherited direction names are rejected', () => {
  const g = custom({});
  for (const dir of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'invalid', null, undefined, 3]) assert(!g.input(dir), String(dir));
  assert(g.queue.length === 0 && g.state === 'ready');
});
test('a correction replaces the stale buffered move when the buffer is full', () => {
  const g = custom({});
  g.input('f'); g.input('f');
  assert(g.input('r') && g.queue.map((q) => q.dir).join() === 'f,r', JSON.stringify(g.queue));
  stepFor(g, C.HOP_TIME * 2 + 0.05);
  assert(g.p.r === 1 && g.p.x === 1, `r ${g.p.r} x ${g.p.x}`);
});
test('stale buffered moves expire', () => {
  const g = custom({});
  g.input('f');
  g.queue[0].t -= 1;
  stepFor(g, 0.3);
  assert(g.p.r === 0, 'an expired move was still executed');
});
// ChatGPT F2
test('runs of dangerous rows respect the difficulty cap', () => {
  for (let seed = 0; seed < (quick ? 60 : 300); seed++) {
    const w = new World(seed);
    let streak = 0;
    for (let row = 0; row < 700; row++) {
      streak = w.lane(row).type === 'grass' ? 0 : streak + 1;
      assert(streak <= C.hazardCap(row), `seed ${seed}, row ${row}: ${streak} dangerous rows in a row`);
    }
  }
});
// ChatGPT test: determinism
test('seeded replay produces an identical game', () => {
  const a = new Game(12345), b = new Game(12345);
  const inputs = new Map([[0, 'f'], [20, 'f'], [40, 'r'], [60, 'f'], [90, 'l'], [120, 'f']]);
  for (let tick = 0; tick < 600; tick++) {
    if (inputs.has(tick)) { a.input(inputs.get(tick)); b.input(inputs.get(tick)); }
    a.step(C.DT); b.step(C.DT);
    assert(a.state === b.state && a.score === b.score && a.corn === b.corn, 'diverged at ' + tick);
    assert(near(a.cam, b.cam) && near(a.pos().x, b.pos().x) && near(a.pos().r, b.pos().r), 'diverged at ' + tick);
  }
});
// ChatGPT F4 / Grok F3
test('mid-hop: a car you have already cleared does not kill you', () => {
  // car (speed 10) reaches x=0 in row 1 only when the hop to row 2 is ~80% done
  const g = custom({ 1: { type: 'road', dir: 1, speed: 10, movers: [{ x0: -12, len: 1.45, kind: 'car' }] } });
  g.state = 'playing'; g.p.r = 1;
  g.t = (-(1.005 + 10 * C.HOP_TIME * 0.8) + 12) / 10;   // so the car arrives 0.8 of a hop after we jump
  g.input('f');
  stepFor(g, 0.3);
  assert(g.state === 'playing' && g.p.r === 2, g.state + (g.death ? ' ' + g.death.kind : ''));
});
test('mid-hop: a car in the lane you are jumping into kills you before you land', () => {
  const g = custom({ 1: { type: 'road', dir: 1, speed: 0.001, movers: [{ x0: 0, len: 1.45, kind: 'car' }] } });
  g.input('f');
  stepFor(g, 0.3);
  assert(g.state === 'dead' && g.death.kind === 'car' && g.death.r === 1, g.state);
  assert(g.death.t < C.HOP_TIME, 'only died on landing');
});
test('hops land on an exact tick', () => {
  const g = custom({});
  g.input('f');
  g.step(C.DT);                                   // the buffered move starts on the next step
  assert(g.p.hop, 'hop did not start');
  for (let i = 0; i < C.HOP_TICKS - 1; i++) g.step(C.DT);
  assert(g.p.hop, 'landed early');
  g.step(C.DT);
  assert(!g.p.hop && g.p.r === 1, 'did not land on tick ' + C.HOP_TICKS);
});
// ChatGPT F8
test('the eagle circles (warning event) before it strikes', () => {
  const g = custom({});
  g.input('f');
  const seen = [];
  for (let i = 0; i < 120 * 30 && g.state === 'playing'; i++) { g.step(C.DT); seen.push(...g.drainEvents()); }
  const warn = seen.findIndex((e) => e.type === 'eagleWarn'), death = seen.findIndex((e) => e.type === 'death' && e.kind === 'eagle');
  assert(warn >= 0 && death > warn, `warn ${warn} death ${death}`);
});
test('the dog sprints: about 2 s after the warning it catches a chicken that stands still', () => {
  const g = custom({});
  g.input('f');
  let warnT = null;
  for (let i = 0; i < 120 * 30 && g.state === 'playing'; i++) {
    g.step(C.DT);
    for (const e of g.drainEvents()) if (e.type === 'eagleWarn' && warnT === null) warnT = g.t;
  }
  const took = g.t - warnT;
  assert(g.death && g.death.kind === 'eagle', 'not caught');
  assert(took > 1.5 && took < 3, 'caught ' + took.toFixed(2) + ' s after the warning');
  assert(g.death.dogR >= g.death.r - C.DOG_POUNCE - 0.05, 'pounced from too far: ' + (g.death.r - g.death.dogR).toFixed(2));
});
test('the dog comes after exactly 6 seconds without a hop', () => {
  const g = custom({});
  g.input('f');
  let landT = null, warnT = null;
  for (let i = 0; i < 120 * 12 && warnT === null; i++) {
    g.step(C.DT);
    for (const e of g.drainEvents()) { if (e.type === 'land') landT = g.t; if (e.type === 'eagleWarn') warnT = g.t; }
  }
  assert(landT !== null && warnT !== null, 'no warning');
  assert(Math.abs(warnT - landT - C.IDLE_DOG) < 0.02, 'came after ' + (warnT - landT).toFixed(2) + ' s');
});
test('the timer only starts with the run (title-screen time does not count)', () => {
  const g = custom({});
  stepFor(g, 20);                 // sitting on the title screen: traffic moves, the clock runs
  g.input('f');
  stepFor(g, 1);
  assert(g.state === 'playing' && !g.eagleWarn && g.dog === null, 'dog came straight away');
});
test('hopping every 2 s keeps the dog away (any hop resets the timer)', () => {
  const g = custom({});
  g.input('f');
  for (let k = 0; k < 15; k++) {
    stepFor(g, 2);
    assert(g.state === 'playing' && !g.eagleWarn, 'dog came at ' + g.t.toFixed(1) + ' s');
    g.input(k % 3 === 2 ? 'r' : 'f');
  }
});
const startChase = (g) => { g.input('f'); for (let i = 0; i < 120 * 30 && !g.eagleWarn; i++) g.step(C.DT); assert(g.eagleWarn && g.dog !== null, 'no chase'); };
test('once the dog is after you, hopping does not call it off', () => {
  const g = custom({});
  startChase(g);
  for (let k = 0; k < 4; k++) { g.input('f'); stepFor(g, 0.4); }   // 2.5 rows/s: slower than the dog
  assert(g.eagleWarn && g.dog !== null, 'chase stopped after hopping');
  stepFor(g, 4);
  assert(g.state === 'dead' && g.death.kind === 'eagle', 'a slow chicken should still get caught: ' + g.state);
});
test('outrun the dog and it gives up', () => {
  const g = custom({}, 1, 90);
  startChase(g);
  const ends = [];
  for (let i = 0; i < 120 * 4; i++) { if (i % 6 === 0) g.input('f'); g.step(C.DT); ends.push(...g.drainEvents().filter((e) => e.type === 'eagleWarnEnd')); }
  assert(g.state === 'playing' && !g.eagleWarn && ends.length === 1 && ends[0].reason === 'outran', JSON.stringify(ends));
  assert(g.escapes === 1, 'escape not counted');
});
test('the dog gives up exactly when you are 7 rows past where the chase began', () => {
  const g = custom({}, 1, 90);
  startChase(g);
  const from = g.p.r, ends = [];
  for (let k = 1; k <= C.DOG_ESCAPE_ROWS; k++) {
    g.input('f');
    stepFor(g, 0.3);
    ends.push(...g.drainEvents().filter((e) => e.type === 'eagleWarnEnd'));
    assert(g.state === 'playing', 'caught at hop ' + k);
    if (k < C.DOG_ESCAPE_ROWS) assert(g.eagleWarn && !ends.length, `gave up after only ${k} rows`);
  }
  assert(!g.eagleWarn && ends.length === 1 && g.p.r - from === C.DOG_ESCAPE_ROWS && g.escapes === 1, `rows ${g.p.r - from}, ends ${ends.length}`);
});
// Grok F1 / ChatGPT F11
test('a landing 0.25 past a log end still holds (documented tolerance)', () => {
  const lane = { type: 'river', dir: 1, speed: 0, movers: [{ x0: 0, len: 3, kind: 'log' }] };
  const s = landingSpot(lane, 1.75, 0);
  assert(s && s.log, 'expected landing at 1.75, got ' + JSON.stringify(s));
  assert(!landingSpot(lane, 1.85, 0), '0.35 past the end should splash');
});
// Grok F2 (its test corrected: start on the log, the original jumped into water before reaching it)
test('hopping forward off a log that drifted past the edge lands on the edge column', () => {
  const g = custom({ 1: { type: 'river', dir: 1, speed: 0, movers: [{ x0: 4.2, len: 2, kind: 'log' }] } });
  g.state = 'playing'; g.p.r = 1; g.p.log = { i: 0, off: 0.5 };   // x = 4.7
  g.input('f');
  stepFor(g, C.HOP_TIME + 0.02);
  assert(g.state === 'playing' && g.p.r === 2 && g.p.x === C.COL_MAX, `r=${g.p.r} x=${g.p.x} state=${g.state}`);
});

console.log('bot fairness');
test('the bot gets deep into most seeds', () => {
  const n = quick ? 4 : 12, target = quick ? 60 : 160;
  const res = [];
  const t0 = Date.now();
  for (let s = 0; s < n; s++) res.push(autoplay(new Game(1000 + s), { maxRows: target }));
  const made = res.filter((r) => r.score >= target).length;
  console.log('       ' + res.map((r) => r.score + (r.kind ? '/' + r.kind : '')).join('  ') + `   (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  assert(made >= Math.ceil(n * 0.75), `only ${made}/${n} reached row ${target}`);
});
if (!quick) test('acceptance (ChatGPT F13): the bot reaches row 150 on at least 95 of 100 seeds', () => {
  const t0 = Date.now();
  const res = [];
  for (let s = 0; s < 100; s++) res.push(autoplay(new Game(5000 + s), { maxRows: 150 }));
  const made = res.filter((r) => r.score >= 150).length;
  console.log(`       ${made}/100 reached row 150 (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  assert(made >= 95, `only ${made}/100`);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
```

#### `src/render/chicken.js`
```js
// The hero: a chicken whose head is a real person's head from a photo, rounded and sculpted in 3D.
// The face is moulded onto the front of a round head (src/render/head.js): it follows the head's curve and
// the photo's own depth. Their beanie or hair wraps the head as real 3D shapes, and the comb, beak and
// wattle sit on top. Each character (src/characters.js) picks the textures, a body (feathers, a tee, a
// puffer jacket), what covers the head (knit, hair, curls) and a topper (comb, cowlick, pom-pom).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { roundHead, capShell, cuffBand, capAngle } from './head.js';

const HEAD_A = 0.38, HEAD_B = 0.46, HEAD_C = 0.34;   // round head: half width, half height, half depth
const SCALE = 1.1;
export const RELIEF = 0.3;   // how far faces stand out from the round head: share of the measured depth
const BODY_W = 0.5, BODY_H = 0.4, BODY_D = 0.54;
const LEG_H = 0.15;
const YAW = { f: 0, b: Math.PI, l: -Math.PI / 2, r: Math.PI / 2 };

const lambert = (opts) => new THREE.MeshLambertMaterial(opts);
const boxMesh = (w, h, d, mat, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
const roundMesh = (w, h, d, r, mat, x, y, z) => {   // soft-cornered box, bottom-centre at (x, y, z)
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) - 1e-4), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
const ball = (r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
};
/** Many small spheres in two colours merged into one mesh (curls, pom-poms). */
function blobs(list, colors) {
  const parts = list.map(([x, y, z, r], i) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    const col = new THREE.Color(colors[i % 3 ? 0 : 1]);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < arr.length; k += 3) { arr[k] = col.r; arr[k + 1] = col.g; arr[k + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  });
  return mergeGeometries(parts);
}
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function canvasTex(size, draw, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}

function pufferTexture(hex) {
  const base = '#' + new THREE.Color(hex).getHexString();
  return canvasTex(32, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 32, 32);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (let y = 0; y < 32; y += 8) g.fillRect(0, y + 1, 32, 3);   // puffy highlight on each baffle
    g.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 7; y < 32; y += 8) g.fillRect(0, y, 32, 1);       // stitch line
  });
}

let featherTex = null;
function featherTexture() {   // white with soft scalloped feather rows
  if (featherTex) return featherTex;
  featherTex = canvasTex(32, (g) => {
    g.fillStyle = '#f8f5ef'; g.fillRect(0, 0, 32, 32);
    g.strokeStyle = 'rgba(150,138,118,0.28)';
    g.lineWidth = 1;
    for (let y = 0; y < 40; y += 8) {
      for (let x = (y / 8) % 2 ? 4 : 0; x < 40; x += 8) { g.beginPath(); g.arc(x, y, 4, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    }
  }, 2);
  return featherTex;
}

/** The hat / hair pattern for the round head. A knit's photo strip also has the old cuff bands on its top
 *  and bottom, so only its speckled middle is used, with ribs that run from the cuff up to the crown. */
function capSource(img, knit) {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  if (knit) {
    g.drawImage(img, 0, img.height * 0.32, img.width, img.height * 0.36, 0, 0, S, S);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 0; x < S; x += 8) g.fillRect(x, 0, 2, S);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 4; x < S; x += 8) g.fillRect(x, 0, 2, S);
  } else g.drawImage(img, 0, 0, S, S);
  return cv;
}
const repeatTex = (cv, rx, ry) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
};

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();

export class Chicken {
  /**
   * char: { id, tex: { cutout, top, ... } (THREE.Textures), meta (face_meta.json),
   *         look: { body: 'feathers' | 'tee' | 'puffer', bodyColor, cover: 'knit' | 'hair', cuffLine,
   *                 topper: 'comb' | 'tuft' | 'pom', hairColor, hairColor2, curls, pomColors } }
   */
  constructor(char) {
    const { tex, meta } = char;
    const look = char.look || {};
    this.charId = char.id;
    this.root = new THREE.Group();       // world position + facing
    this.pose = new THREE.Group();       // squash & stretch, death poses
    this.root.add(this.pose);

    const feathers = lambert({ map: featherTexture() });
    const orange = lambert({ color: PAL.orange });
    const red = lambert({ color: PAL.red });
    const bodyMat = look.body === 'tee' ? lambert({ color: look.bodyColor || 0xd8262e })
      : look.body === 'puffer' ? lambert({ map: pufferTexture(look.bodyColor || 0x8b9099) })
      : feathers;
    const wingMat = look.body === 'puffer' ? bodyMat : feathers;   // puffer sleeves; a tee leaves feathery wings out
    const vc = lambert({ vertexColors: true });                    // merged detail meshes
    this.mats = { feathers, orange, red, body: bodyMat };

    // legs + three-toed feet (one merged mesh per foot)
    this.legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.12, LEG_H, 0.02);
      leg.add(roundMesh(0.06, LEG_H, 0.06, 0.02, orange, 0, -LEG_H, 0));
      const foot = new VoxelBuilder();
      for (const dx of [-0.05, 0, 0.05]) foot.box(0.04, 0.035, 0.13, dx, 0, 0.06 + (dx ? -0.01 : 0), PAL.orange, NO_BOTTOM);
      foot.box(0.035, 0.03, 0.07, 0, 0, -0.04, shade(PAL.orange, 0.85), NO_BOTTOM);
      const fm = new THREE.Mesh(foot.build(), vc);
      fm.position.y = -LEG_H;
      leg.add(fm);
      this.pose.add(leg);
      this.legs.push(leg);
    }
    // body: soft-cornered, no hard edges
    this.body = roundMesh(BODY_W, BODY_H, BODY_D, 0.12, bodyMat, 0, LEG_H, -0.04);
    this.pose.add(this.body);
    const front = -0.04 + BODY_D / 2;
    if (look.body === 'tee') {
      const c = look.bodyColor || 0xd8262e;
      this.pose.add(roundMesh(BODY_W + 0.014, 0.06, BODY_D + 0.014, 0.03, lambert({ color: shade(c, 0.78) }), 0, LEG_H, -0.04));   // hem
    } else if (look.body === 'puffer') {
      this.pose.add(boxMesh(0.026, BODY_H - 0.1, 0.012, lambert({ color: 0x2b2d33 }), 0, LEG_H + 0.05, front + 0.004));         // zip
      this.pose.add(ball(0.03, lambert({ color: 0xb8bec6 }), 0, LEG_H + BODY_H - 0.11, front + 0.012, 1, 1, 0.5));            // zip pull
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 10, 24), lambert({ map: pufferTexture(shade(look.bodyColor || 0x8b9099, 0.8)) }));
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, LEG_H + BODY_H - 0.02, -0.02);
      this.pose.add(collar);                                                                                                  // stand collar
    } else {
      this.pose.add(ball(0.26, feathers, 0, LEG_H + BODY_H - 0.04, -0.02, 1, 0.35, 1));        // neck ruff
      this.pose.add(ball(0.17, lambert({ color: 0xfbf9f4 }), 0, LEG_H + 0.2, front - 0.02, 1, 0.9, 0.45)); // fluffy chest
    }
    // tail: three fanned, rounded feathers
    const tail = new THREE.Group();
    tail.position.set(0, LEG_H + 0.26, -0.3);
    for (const [rz, h] of [[-0.38, 0.22], [0, 0.27], [0.38, 0.22]]) {
      const f = roundMesh(0.09, h, 0.06, 0.03, feathers, Math.sin(rz) * 0.05, 0, 0);
      f.rotation.set(-0.5, 0, rz);
      tail.add(f);
    }
    this.pose.add(tail);
    // wings: a rounded main wing with a layer of longer flight feathers; tees add a sleeve on top
    this.wings = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (BODY_W / 2), LEG_H + BODY_H - 0.06, -0.06);
      pivot.add(roundMesh(0.07, 0.24, 0.3, 0.035, wingMat, s * 0.035, -0.24, 0.02));
      if (look.body !== 'puffer') pivot.add(roundMesh(0.06, 0.12, 0.2, 0.03, lambert({ map: featherTexture(), color: 0xe6e1d6 }), s * 0.04, -0.3, -0.1));
      if (look.body === 'tee') pivot.add(roundMesh(0.085, 0.1, 0.32, 0.04, lambert({ color: look.bodyColor || 0xd8262e }), s * 0.035, -0.09, 0.02));
      this.pose.add(pivot);
      this.wings.push({ pivot, s });
    }

    // head: round, with the face moulded onto its front
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const capFrac = look.cover === 'knit' ? (look.cuffLine || 0.4) + 0.06 : look.curls ? 0.5 : look.cover === 'hair' ? 0.5 : 0;
    const A = HEAD_A, B = HEAD_B, Cc = HEAD_C;
    const knit = look.cover === 'knit';
    const capCv = tex.top && tex.top.image ? capSource(tex.top.image, knit) : null;
    const H = roundHead({ a: A, b: B, c: Cc, cutout: tex.cutout, depth: meta && meta.depth, relief: RELIEF, capImg: capCv, capFrac, emissive: 0.24 });
    this.head = new THREE.Group();
    this.head.position.set(0, LEG_H + BODY_H - 0.06, 0.03);
    H.group.position.y = B;
    this.head.add(H.group);
    this.faceMat = H.faceMat;
    this.face = H.face;
    let top = 2 * B;
    if (knit && capCv) {   // a knitted dome hugging the head, with a rolled, ribbed cuff
      const dome = capShell(A, B, Cc, capFrac, lambert({ map: repeatTex(capCv, 5, 2) }), { grow: 0.025, gap: 1.6 });
      const cuff = cuffBand(A, B, Cc, capFrac, lambert({ map: repeatTex(capCv, 7, 0.5), color: 0xd8d8d8 }), { height: 0.12, out: 0.045, gap: 1.5 });
      dome.position.y = B;
      cuff.position.y += B;
      this.head.add(dome, cuff);
      top = 2 * B + 0.025;
    } else if (look.cover === 'hair' && capCv) {   // hair standing a little proud of the head
      const shell = capShell(A, B, Cc, capFrac, lambert({ map: repeatTex(capCv, 3, 1.5) }), { grow: 0.04, gap: look.curls ? 1.9 : 1.75 });
      shell.position.y = B;
      this.head.add(shell);
      top = 2 * B + 0.035;
    }
    if (look.curls) {                      // round curls framing the face and falling to the shoulders
      const list = [];
      for (const s of [-1, 1]) {
        for (const [y, z, r] of [[0.66, 0.06, 0.08], [0.62, -0.12, 0.09], [0.42, 0.08, 0.085], [0.38, -0.1, 0.1],
          [0.16, 0.04, 0.09], [0.13, -0.14, 0.095], [-0.06, 0.0, 0.085], [-0.1, -0.16, 0.09]]) {
          list.push([s * (A * Math.sqrt(Math.max(0.2, 1 - ((y * 2 * B - B) / B) ** 2)) + r * 0.3), y * 2 * B, z, r]);
        }
      }
      for (const [x, y] of [[-0.24, 0.66], [0, 0.72], [0.24, 0.66], [-0.22, 0.4], [0.03, 0.42], [0.25, 0.38], [-0.15, 0.14], [0.14, 0.12]]) {
        list.push([x, y * 2 * B, -(Cc * 0.85), 0.11]);
      }
      const curls = new THREE.Mesh(blobs(list, [look.hairColor || 0x6a4128, look.hairColor2 || 0x8e5a36]), vc);
      curls.castShadow = true;
      this.head.add(curls);
      this.curlsMesh = curls;
    }

    // topper: a rounded comb, a cowlick, or a pom-pom
    if (look.topper === 'pom') {
      const [pc, pc2] = look.pomColors || [0xe8424b, 0xffffff];
      const list = [[0, top + 0.1, -0.02, 0.13]];
      for (const [x, y, z] of [[-0.08, 0.16, 0.06], [0.07, 0.17, -0.08], [0.09, 0.14, 0.07], [-0.08, 0.13, -0.07], [0, 0.22, 0.02], [0.02, 0.1, 0.11]]) list.push([x, top + y, z, 0.045]);
      this.head.add(new THREE.Mesh(blobs(list, [pc, pc2]), vc));
    } else {
      const back = look.topper === 'tuft' ? -0.08 : 0;
      for (const [z, r, h] of [[0.1, 0.06, 0.9], [-0.02, 0.075, 1.15], [-0.14, 0.055, 0.85]]) this.head.add(ball(r, red, 0.02, top + r * h * 0.55, z + back, 0.65, h, 1));
    }
    if (look.topper === 'tuft') {
      const hair = lambert({ color: look.hairColor || 0x3a2a1c });
      for (const [x, h, rz, rx] of [[-0.06, 0.2, 0.35, 0.25], [-0.02, 0.26, 0.05, 0.3], [0.03, 0.18, -0.3, 0.2]]) {
        const strand = new THREE.Mesh(new THREE.ConeGeometry(0.03, h, 6), hair);
        strand.position.set(x, top + h * 0.4 - 0.04, 0.14);
        strand.rotation.set(rx, 0, rz);
        this.head.add(strand);
      }
    }
    // beak (a rounded cone) + wattle, on the chin of the moulded face
    const chin = meta && meta.chin ? meta.chin : [0.55, 0.9];
    const at = H.surface(chin[0], Math.min(0.97, chin[1] + 0.03));
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.17, 10), orange);
    beak.rotation.x = Math.PI / 2 + 0.15;
    beak.position.set(at.x, at.y + B - 0.02, at.z + 0.07);
    beak.scale.set(1.15, 1, 0.8);
    this.beak = beak;
    this.head.add(beak);
    this.head.add(ball(0.04, red, at.x - 0.02, at.y + B - 0.1, at.z + 0.02, 1, 1.3, 0.8));
    this.head.add(ball(0.035, red, at.x + 0.025, at.y + B - 0.11, at.z + 0.015, 1, 1.25, 0.8));
    this.pose.add(this.head);

    // only the big volumes cast shadows; small details are too small to matter (Gemini review F4)
    const major = new Set([this.body, H.base, ...this.wings.map((w) => w.pivot.children[0]), ...this.legs.map((l) => l.children[0])]);
    if (this.curlsMesh) major.add(this.curlsMesh);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = major.has(o); o.receiveShadow = false; } });
    this.root.scale.setScalar(SCALE);

    this.yaw = 0;
    this.headYaw = 0;
    this.sq = { v: 1, vel: 0, target: 1 };   // squash spring on Y
    this.lastHopT = -9;
    this.deathT = -1;
    this.flight = null;
  }

  reset() {
    this.yaw = 0; this.headYaw = 0;
    this.sq.v = 1; this.sq.vel = 0; this.sq.target = 1;
    this.deathT = -1; this.flight = null;
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.pose.scale.set(1, 1, 1);
    this.pose.position.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
  }

  press() { this.sq.target = 0.82; }
  release() { this.sq.target = 1; }
  kick(v) { this.sq.vel += v; }

  /**
   * view: { x, y, z, hopK (0..1 or 1 when grounded), hopping, face, idleFor, bumpK, now, dt, title }
   */
  update(view) {
    const { dt } = view;
    // squash spring
    const s = this.sq;
    springStep(s, s.target, 380, 18, dt, 0.55, 1.45);

    this.root.position.set(view.x, view.y, view.z);

    // facing: turn toward the move; after a moment of standing still, turn back to look at the player
    let target = YAW[view.face] ?? 0;
    if (!view.hopping && view.idleFor > 0.55) target = 0;
    const turnRate = view.hopping ? 26 : 9;
    this.yaw += angleDiff(this.yaw, target) * (1 - Math.exp(-turnRate * dt));   // same feel at 30, 60 or 120 fps
    this.root.rotation.y = this.yaw;

    // the head leads the body when looking back at the camera
    const headTarget = !view.hopping && view.idleFor > 0.3 ? angleDiff(this.yaw, 0) : 0;
    this.headYaw += (headTarget - this.headYaw) * (1 - Math.exp(-14 * dt));
    this.head.rotation.y = this.headYaw;

    // squash & stretch + hop pose
    const sy = s.v * (view.hopping ? 1 + Math.sin(view.hopK * Math.PI) * 0.12 : 1);
    const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
    this.pose.scale.set(sxz, sy, sxz);
    const flap = view.hopping ? Math.sin(view.hopK * Math.PI) : 0;
    for (const w of this.wings) w.pivot.rotation.z = w.s * (0.1 + flap * 1.1 + (view.title ? Math.max(0, Math.sin(view.now * 9)) * 0.15 * (Math.sin(view.now * 0.7) > 0.6 ? 1 : 0) : 0));
    for (let i = 0; i < 2; i++) this.legs[i].rotation.x = view.hopping ? (i ? 1 : -1) * Math.sin(view.hopK * Math.PI) * 0.4 : 0;
    // idle life: breathing, a little head bob and the odd curious tilt
    const idle = view.hopping ? 0 : 1;
    this.head.position.y = LEG_H + BODY_H - 0.05 + idle * Math.sin(view.now * 2.4) * 0.008;
    this.head.rotation.z = idle * Math.sin(view.now * 0.9) * 0.05 * (Math.sin(view.now * 0.31) > 0.4 ? 1 : 0.2);
    this.head.rotation.x = view.hopping ? -0.08 * flap : -0.04;
    // bump: lean into the obstacle and pop back
    this.pose.rotation.x = view.bumpK > 0 ? Math.sin(view.bumpK * Math.PI) * 0.25 : view.hopping ? Math.sin(view.hopK * Math.PI) * 0.16 : 0;
    this.pose.position.y = view.bumpK > 0 ? Math.sin(view.bumpK * Math.PI) * 0.12 : 0;
  }

  /** Death poses. kind: car | train | splash | swept | eagle; k = seconds since death */
  updateDeath(death, k, dt, baseY) {
    const p = this.pose;
    this.head.rotation.set(0, 0, 0);
    if (death.kind === 'car') {
      // pancake, face up, so you can still see who it was
      this.root.rotation.y = 0;
      const e = Math.min(1, k / 0.08);
      p.rotation.x = -Math.PI / 2 * e;
      p.scale.set(1.25, 1.25, 1 - 0.86 * e);
      p.position.set(0, 0.03, 0.04 * e);
      this.root.position.y = baseY;
    } else if (death.kind === 'train') {
      if (!this.flight) this.flight = { vx: death.dir * 16, vy: 7, vz: -1.5, spin: 14 };
      const f = this.flight;
      f.vy -= 22 * dt;
      this.root.position.x += f.vx * dt;
      this.root.position.y += f.vy * dt;
      this.root.position.z += f.vz * dt;
      p.rotation.z += f.spin * dt * -death.dir;
      p.rotation.x += f.spin * 0.6 * dt;
      if (k > 2) this.root.visible = false;
    } else if (death.kind === 'splash' || death.kind === 'swept') {
      const e = Math.min(1, k / 0.6);
      this.root.position.y = baseY - 0.15 - e * e * 1.0;
      p.rotation.z = Math.sin(k * 18) * 0.25 * (1 - e);
      p.rotation.x = -0.4 * e;
      if (k > 0.9) this.root.visible = false;
    } else if (death.kind === 'eagle') {
      // pinned under the dog (the chaser): squashed, face still peeking out toward the camera
      const e = Math.min(1, k / 0.08);
      p.scale.set(1 + 0.12 * e, 1 - 0.3 * e, 1 + 0.12 * e);
      p.rotation.x = -0.32 * e;                 // knocked back: the face tips up toward the camera
      p.rotation.z = Math.sin(k * 14) * 0.06;
      this.root.rotation.y = 0;
    }
  }
}
```

