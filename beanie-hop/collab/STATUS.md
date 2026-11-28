# Beanie Hop: project status

**What it is:** an original voxel lane-hopping game for phone and desktop browsers. A chicken has to get across endless procedurally generated grass, roads, rivers and railways. The chicken's head is a real person's head from a photo: a round 3D head with their face, skin, ears, and their real beanie or hair. The beak and wattle sit on the chin.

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
- **Chicken:** a classic blocky white voxel chicken (a tall body block, side wings, a stepped tail, orange legs and feet, a block beak and wattle). Its head is the person's: a round 3D head in their own skin colour with ears, their face moulded onto the front, and their real beanie or hair over it. There's no comb: real heads.
  - Animation: squash and stretch (a sub-stepped spring that is stable at any frame rate), hop lean, and it turns back to face the player.
  - Death animations: car (pancake, face up), train (launched), water (sinks), eagle (carried off).
- **Controls:** tap, swipe, and keyboard (arrows/WASD/Space). Input is buffered.
- **Sound:** synthesized effects and music, including crossing bells and train horns.
- **Screens:** title, HUD, pause, and game over with the portrait. Best score, corn and settings are saved.
- **Characters:** three characters bought with corn: Beanie, Red Tee (his real messy hair and cowlick) and Pom-Pom (teal pom-pom beanie). They're all white chickens; each one's face, hat or hair is what sets them apart. See `src/progress.js` and `src/characters.js`.
- **Secret character:** Curls (from the user's photo) unlocks once every achievement is earned; she can't be bought. Full Flock counts only the shop characters, so there is no circular unlock.
- **Round 3D heads:** `src/render/head.js` builds an egg-shaped head and moulds the photo's face cut-out (`*_head_cutout.webp`, with soft transparent edges) around its front. The face is lifted by the face detector's per-point depth (`tools/make_face.py` writes it into `*_face_meta.json`), so noses, brows and cheeks stand out and catch the light. The dog has a round head with its snout standing out.
- **Real beanies:** `tools/make_face.py` unwraps each real hat from the photo, crown to brim, into its own knit texture (`hat_knit.webp`; it reads either side of any logo and below the pom-pom), and finds where its brim meets the forehead (`cover.edge` in the face meta). `cover()` in `src/render/head.js`, style `knit`, puts it on the way people really wear one. It hugs the head and is pulled down to the brow in front (following the real brim), over the ears (bulging a little where they are) and down to the nape. It has some slack at the crown (the striped one slouches back), a folded cuff of even height all the way round with a ledge where it turns up, and knit stitch bumps. The photo's own hat front (logo, pattern) sits on the knit and fades into it at the sides. Pom-Pom's pom-pom is a fluffy ball of red and white yarn strands.
- **Real hair:** for people without a hat, `tools/make_face.py` builds a hair texture from many small patches of their real hair, blended (`hair_wrap.webp`, with uneven strand tips in its alpha). It keeps the photo's own colours and matches the hair's overall brightness. `cover()` in `src/render/head.js`, style `hair`, shapes it with some volume and messiness, meets the forehead along the real hairline, and keeps the photo's own fringe or parting on the front. Red Tee's is cut above the ears, with sideburns and a few stray cowlick strands. Curls' falls past her shoulders, fuller toward the ends, with curly locks (`ringlets()`) in her hair's colours.
- **Real heads:** heads have human proportions (narrower than they are deep, with the face filling the front) and are their own skin colour (sampled from the photo), with ears. Darker photos get a little extra light so every face reads equally well.
- **Achievements:** 21, each paying a corn bonus, with an in-run banner, a list on the game-over card and an achievements screen. Saves from before this are upgraded automatically.
- **The chaser is a dog** (from the user's photo; `tools/make_dog.py` with rembg). If you don't hop for 6 seconds (or fall too far behind), it sprints in from behind, barking. Hopping doesn't call it off: get 7 rows past where the chase began and it gives up; otherwise it pounces. It replaced the eagle; the sim still calls it `eagle` so saves and tests stay compatible.
- **Build:** a single-file build, `dist/index.html`, of about 1.1 MB.
- **Tests:**
  - `tests/progress.test.js`: 18 shop, achievement and save tests.
  - `tests/render.test.js`: 9 tests, including:
    - every face sits on its round head;
    - each beanie hugs the head, comes down over the ears and to the nape, and stops at the real brim above the eyes;
    - short hair is cut above the ears;
    - long curls fall past the head but never in front of the face.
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
