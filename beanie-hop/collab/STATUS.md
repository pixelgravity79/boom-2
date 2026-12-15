# Beanie Hop: project status

**What it is:** an original voxel lane-hopping game for phone and desktop browsers. A chicken has to get across endless procedurally generated grass, roads, rivers and railways. The chicken's head is a real person's head: a sharp cut-out of their photo (hair, hat and all) that always turns to face you, like a photo bobblehead. The beak and wattle sit under the chin.

**Lead developer:** Claude (Claude Code). The code lives in git, which is the single source of truth: repo `pixelgravity79/boom-2`, branch `ccr-436599e2-f8j3sd`, folder `beanie-hop/`.

**Where it runs:**
- Online for anyone at https://beanie-hop-live.stillnylon4.chatgpt.site. The user built this with ChatGPT; it is hosted on chatgpt.site with ChatGPT's race server at `/api/race`. The page is `dist/live.html`.
- On claude.ai: https://claude.ai/artifact/VxvTRtJ4oRTmoPAramvLPV, from `dist/artifact.html`.

ChatGPT's online layer was ported back into this source from the deployed page (its source wasn't shared), so both builds come from the same code. The server is ChatGPT's and is not in this repo. See `collab/LOG.md`.

ChatGPT Work's earlier files for this game could not be recovered: they were not in the repo, Google Drive or the published pages. The project was therefore rebuilt from scratch.

## Done and tested

- **Face pipeline** (`tools/make_face.py`)
  - MediaPipe face landmarks straighten the head: the photo is turned so the line from forehead to chin is upright, which reads as straight even for a head turned to one side.
  - Multiclass segmentation keeps face, glasses and hair or hat, without the background, neck or clothes.
  - Above the eyes, a background remover (rembg ISNet) traces hair and yarn more finely and keeps things like a pom-pom.
  - The photo's hazy filter is colour-graded out.
  - It writes the head cut out at up to 768 px tall (`*head_photo.webp`), where the eyes and chin are (`*face_meta.json`), and a portrait for menus.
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
- **47 simulation tests pass:** `node tests/sim.test.js`. Add `--quick` for a short run. They include the round-1 regressions from ChatGPT and Grok, and the acceptance bar that the bot reaches row 150 on at least 95 of 100 seeds (it reaches 98).
- **Hazard runs are capped:** at most 3, 4, 5 or 7 dangerous rows in a row as the game progresses, with a grass row forced after.

## Playable now

- **3D renderer:** Three.js r170, orthographic camera, shadows, edge-darkened playfield, instanced particles, adaptive quality. About 80 draw calls per frame.
- **Software renderer** (`src/render/soft.js`, ChatGPT's design): devices without WebGL2 still get the full game, drawn with a z-buffered quad rasteriser on a 2D canvas. Photo heads are drawn as images. It keeps shadows and see-through ghosts; the water is plainer.
- **Chicken:** a classic blocky white voxel chicken (a tall body block, side wings, a stepped tail, orange legs and feet, a block beak and wattle). Its head is the person's real photo (see Photo heads).
  - Animation: squash and stretch (a sub-stepped spring that is stable at any frame rate), hop lean, and it turns back to face the player.
  - Death animations: car (pancake, face up), train (launched), water (sinks), eagle (carried off).
- **Controls:** tap, swipe, and keyboard (arrows/WASD/Space). Input is buffered. Keyboard users can Tab between buttons (with a visible focus ring) and press them with Enter or Space.
- **Sound:** synthesized effects and music, including crossing bells and train horns.
- **Screens:** title, HUD, pause, and game over with the portrait. Best score, corn and settings are saved. On a phone held sideways (short, wide screens) the title, menus and game-over card go side by side, so the chicken and every button stay in view. The race countdown sits below your chicken, never over it.
- **Characters:** three characters bought with corn: Beanie, Red Tee and Pom-Pom. They're all white chickens; each one's photo head is what sets them apart. See `src/progress.js` and `src/characters.js`.
- **Secret character:** Curls (from the user's photo) unlocks once every achievement is earned; she can't be bought. Full Flock counts only the shop characters, so there is no circular unlock.
- **Photo heads** (`src/render/photo.js`): each head is the real photo, sharp and unlit, so it looks exactly like them. It sits on top of the body, on the axis the chicken turns round, and faces the camera every frame. So when the chicken turns, the body, wings and tail turn underneath while the face stays put, always visible whichever way it hops. All heads are sized so the eyes are the same distance apart. Heads never tilt in the game. When run over, the photo lies face-up on the road. The dog is blocky like the chickens, in the real dog's charcoal with its white chest, and its head is its photo too. It turns smoothly, and running away from you it shows the back of its head (its photo darkened to its fur colour). (Earlier versions rebuilt the heads in 3D. The user found that looked too low-resolution, so it was replaced; it's in the git history.)
- **Achievements:** 21, each paying a corn bonus, with an in-run banner, a list on the game-over card and an achievements screen. Saves from before this are upgraded automatically.
- **Versus** (`src/versus/`, `src/render/ghosts.js`): competing on different devices.
  - *Challenge codes* work anywhere: a 5-character code (Crockford base32 of a 25-bit seed) names a course, and the deterministic sim gives everyone the same world. An optional `-score` is a score to beat.
  - *Online races* (`server.js`, the online site only) go through ChatGPT's race server by HTTP polling. QUICK RACE matches strangers; rooms have a 5-character code and need no account or invite. The server picks the seed and the start time, and each page's countdown is synced to it. If the connection drops, the game retries with back-off, then says so and carries on as a solo run, or keeps your results if you were already out.
  - *Race rules* (ChatGPT's, for every live race): pause opens a LEAVE RACE? menu and the race keeps running behind it; no fast-forward or autopilot; the clock runs from GO, so the dog catches anyone standing still and every race ends; closing the page leaves the race.
  - *Live races on claude.ai* use the artifact `room` capability, presence only, so no player needs a special role. Each player shares their name, character and run (score, row, x, out). The host shares a race number, seed and an "open" flag for 4 s. Every page that sees a new race while it's open counts down and runs that course; later joiners wait for the next one. Other racers are drawn as translucent ghost chickens with name tags, with a live board and results. Everything other players share is validated (`readPlayer`); a forged start from a non-host is ignored. Only signed-in people the platform admits (the owner's organisation and invited guests) can connect, so anyone else gets a PLAY LIVE ONLINE button for the online site.
  - Ghosts fade almost away while they stand on your chicken (everyone starts on the same spot), so they never hide your own head.
- **The chaser is a dog** (from the user's photo; `tools/make_dog.py` with rembg). If you don't hop for 6 seconds (or fall too far behind), it sprints in from behind, barking. Hopping doesn't call it off: get 7 rows past where the chase began and it gives up; otherwise it pounces. It replaced the eagle; the sim still calls it `eagle` so saves and tests stay compatible.
- **Build:** three single-file pages of about 1.3 MB each: `dist/index.html`, `dist/artifact.html` (claude.ai) and `dist/live.html` (the online site, marked `data-live`).
  - The standalone and online pages carry their own tab icon and phone home-screen icon: the logo's "BH" in yellow and cream on green, drawn by `tools/make_icon.cjs`.
  - On claude.ai the tab icon comes from claude.ai itself, so it can't be a custom picture.
- **Tests:**
  - `tests/progress.test.js`: 18 shop, achievement and save tests.
  - `tests/render.test.js`: 5 tests:
    - the spring stays stable at any frame rate;
    - every head is a sharp, transparent cut-out;
    - each face's landmarks are sane;
    - the photo always turns to face the camera, and lies face-up when run over.
  - `tests/versus.test.js`: 20 tests (codes, untrusted presence, multi-device races on an in-memory room, and online races against `tests/race-server-mock.cjs`: matching, rooms, host hand-over, back-off and giving up).
  - `tests/e2e-versus.cjs`: 12 browser checks, including a full live race between two tabs through a stand-in room (`tests/fake-room-browser.js`) and the race menu.
  - `tests/e2e-live.cjs`: 12 browser checks of `dist/live.html` against the stand-in server: Quick Race, rooms, race rules, results, a dropped connection, the `#versus` link and the software renderer.
  - `tests/e2e.cjs`: 70 browser checks on iPhone 13, Pixel 7, iPad Mini landscape, iPhone 13 landscape and desktop. They include the eagle warning, buying and wearing characters, achievements, the chicken not hidden behind the title text, and the game-over card fitting on screen. All pass.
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
