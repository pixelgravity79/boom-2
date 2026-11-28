# Beanie Hop

An original voxel lane-hopping game for phone and desktop browsers. A chicken whose head is the man from the photo, beanie and all, has to cross endless roads, rivers and railways.

This is a separate project from Flappy Fellas, which is in the repo root. Nothing outside `beanie-hop/` belongs to this game.

**Status: playable.** Published privately on claude.ai: https://claude.ai/artifact/VxvTRtJ4oRTmoPAramvLPV (share it from the page's Share menu). Build it with `node build.js`, then open `dist/index.html`. It's one self-contained file that works offline or from any web host. See `collab/STATUS.md` for details.

**Real 3D heads:** no boxes. Every character, and the dog, has a smooth round head. Each person's head has human proportions and is their own skin colour, with ears. Their face from the photo is moulded around its front and stands out by the photo's own depth (nose, brow and cheeks).
- **Beanies** are knitted from each real hat's own yarn colours and stripes, and keep the real hat's front (logo and all). They're worn the way people really wear them: snug, pulled down to the brow and over the ears, with a folded cuff.
- **Hair** is made from patches of their real hair and meets the forehead along the real hairline. Short hair is cut above the ears; long curly hair falls past the shoulders in curly locks.

**Characters and achievements:**
- Four characters: **Beanie** (the original), **Red Tee** (50 corn), **Pom-Pom** (100 corn) and **Curls**, a secret character unlocked by earning every achievement.
- 21 achievements, each paying a corn bonus.
- Stand still for 6 seconds and the family dog comes after you. Get 7 rows past where the chase began and it gives up, or it pounces. In the code it's still called the "eagle".
- Progress is saved in the browser, and older saves are upgraded automatically.

**Controls:**
- Tap or swipe down hops toward you. Swipe left or right steps sideways, and swipe up hops back.
- Keyboard: arrows or WASD, and Space hops. P or Esc pauses.

## Commands

```sh
npm install
npm test               # simulation tests (300 seeds x 700 rows + bot run) and collaboration-tool tests
npm run test:quick     # shorter version
npm run handoff        # rebuild the messages for ChatGPT / Gemini / Grok in collab/out/
npm run feedback       # read their replies (pasted files and pushed collab/<name> branches)
npm run ask:gemini     # send Gemini its message through the API and save the reply
npm run build          # -> dist/index.html
npm run test:e2e       # browser tests: iPhone, Pixel, iPad, desktop
node tests/e2e.cjs artifact   # same tests on dist/artifact.html, the published variant
```

## Layout

| Path | What |
|---|---|
| `src/sim/` | game rules and level generator: pure JS, deterministic, runs in Node |
| `src/render/` | Three.js voxel renderer: models, chicken, lanes, particles, camera |
| `src/main.js`, `src/ui.js`, `src/input.js`, `src/audio.js`, `src/storage.js` | game loop, menus/HUD, controls, synthesized sound, saving |
| `src/render/head.js` | the round 3D head (an egg-shaped head in their skin colour with the face cut-out moulded onto its front), and what covers it: a real knitted beanie or their real hair, plus curly ringlets |
| `src/render/relief.js` | reads a face's depth map (how far each point of the face stands out) |
| `src/progress.js`, `src/characters.js` | shop, achievements, save repair; each character's textures and look |
| `assets/` | face and beanie textures made from the photo |
| `assets-src/*-photo.*` | the original photos (Beanie, Red Tee, Pom-Pom, Curls, the dog) |
| `tools/make_dog.py` | dog photo to the chaser's face cut-out, snout depth and fur (rembg) |
| `tools/make_face.py` | photo to a soft-edged face cut-out, a depth map, their skin colour, where their hat or hair meets the forehead, and the hat's yarn or their hair as a texture (MediaPipe landmarks and segmentation); `--prefix` and `--style knit` or `--style hair` per character |
| `collab/` | working with the other AIs; start at `collab/README.md` |
| `tests/` | `sim.test.js`, `progress.test.js`, `render.test.js`, `collab.test.js`, `e2e.cjs` (browser) |
