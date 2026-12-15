# Beanie Hop

An original voxel lane-hopping game for phone and desktop browsers. A chicken whose head is the man from the photo, beanie and all, has to cross endless roads, rivers and railways.

This is a separate project from Flappy Fellas, which is in the repo root. Nothing outside `beanie-hop/` belongs to this game.

**Status: playable** in two places:
- **Online, for anyone:** https://beanie-hop-live.stillnylon4.chatgpt.site. Built with ChatGPT and hosted on chatgpt.site, with ChatGPT's race server. Its page is `dist/live.html`.
- **On claude.ai:** https://claude.ai/artifact/VxvTRtJ4oRTmoPAramvLPV (share it from the page's Share menu). Its page is `dist/artifact.html`.

Build with `node build.js`, then open `dist/index.html`. Each page is one self-contained file that works offline or from any web host (live races need the online site's server). See `collab/STATUS.md` for details.

**Photo heads:** each character's head is a sharp cut-out of their real photo, hair, hat and all. Every head is straightened and always turns to face you, like a photo bobblehead on the blocky chicken. The dog is blocky too, with its photo for a head.

**Versus (compete on different devices):** tap VERSUS on the title screen.
- **Race live (online site):** no account and no invite.
  - **QUICK RACE** matches you with the next person who taps it.
  - **CREATE ROOM** gives a 5-character code for friends to JOIN. The host starts each race.
  - Everyone counts down together and runs the same course on their own device. You see each other as see-through ghost chickens with name tags, and a live scoreboard. Best score wins.
  - In a race, pause opens a LEAVE RACE? menu and the race keeps going behind it. There's no fast-forward, and the dog comes for anyone who stands still, so every race ends.
- **Race live (claude.ai):** the same rooms, through the claude.ai room feature, for people invited to the game (Share, then add them by email). Anyone else gets a PLAY LIVE ONLINE button that opens the online site.
- **Challenge a friend:** works anywhere, even offline. A code like `K7Q2M` is a course: everyone who plays it gets exactly the same roads, rivers and trains. After a run you get a code with your score (`K7Q2M-57`) to send. Your friend plays it and sees who won.

**Characters and achievements:**
- Four characters: **Beanie** (the original), **Red Tee** (50 corn), **Pom-Pom** (100 corn) and **Curls**, a secret character unlocked by earning every achievement.
- 21 achievements, each paying a corn bonus.
- Stand still for 6 seconds and the family dog comes after you. Get 7 rows past where the chase began and it gives up, or it pounces. In the code it's still called the "eagle".
- Progress is saved in the browser, and older saves are upgraded automatically.

**Controls:**
- Tap or swipe down hops toward you. Swipe left or right steps sideways, and swipe up hops back.
- Keyboard: arrows or WASD, and Space hops. P or Esc pauses. Tab moves between buttons, and Enter or Space presses one.
- Phones work upright or sideways: held sideways, the menus and cards go side by side.

## Commands

```sh
npm install
npm test               # simulation tests (300 seeds x 700 rows + bot run) and collaboration-tool tests
npm run test:quick     # shorter version
npm run handoff        # rebuild the messages for ChatGPT / Gemini / Grok in collab/out/
npm run feedback       # read their replies (pasted files and pushed collab/<name> branches)
npm run ask:gemini     # send Gemini its message through the API and save the reply
npm run build          # -> dist/index.html, dist/artifact.html (claude.ai) and dist/live.html (the online site)
npm run test:e2e       # browser tests: iPhone (upright and sideways), Pixel, iPad, desktop, then live races (claude.ai rooms and the online server)
node tests/e2e.cjs artifact   # same tests on dist/artifact.html, the published variant
```

## Layout

| Path | What |
|---|---|
| `src/sim/` | game rules and level generator: pure JS, deterministic, runs in Node |
| `src/render/` | Three.js voxel renderer: models, chicken, lanes, particles, camera |
| `src/main.js`, `src/ui.js`, `src/input.js`, `src/audio.js`, `src/storage.js` | game loop, menus/HUD, controls, synthesized sound, saving |
| `src/render/photo.js` | the photo heads: a sharp, unlit cut-out that turns to face the camera |
| `src/versus/` | competing: challenge codes (`codes.js`), live races over the claude.ai room capability (`live.js`) and through the online site's race server (`server.js`, ChatGPT's design) |
| `src/render/ghosts.js` | other racers drawn as ghost chickens with name tags |
| `src/render/soft.js` | a software renderer for devices without WebGL2 (ChatGPT's design) |
| `src/progress.js`, `src/characters.js` | shop, achievements, save repair; each character's textures and look |
| `assets/` | the head cut-outs, portraits and face positions made from the photos |
| `assets-src/*-photo.*` | the original photos (Beanie, Red Tee, Pom-Pom, Curls, the dog) |
| `tools/make_dog.py` | dog photo to the chaser's head cut-out and portrait (rembg) |
| `tools/make_icon.cjs` | draws the tab icon and phone home-screen icon (`assets/icon-32.png`, `assets/icon-180.png`): the logo's "BH" |
| `tools/make_face.py` | photo to a sharp head cut-out (MediaPipe landmarks and segmentation, plus rembg for hair and hat edges), a portrait, and where the eyes and chin are; `--prefix` per character |
| `collab/` | working with the other AIs; start at `collab/README.md` |
| `tests/` | `sim.test.js`, `progress.test.js`, `render.test.js`, `versus.test.js`, `collab.test.js`; in the browser `e2e.cjs`, `e2e-versus.cjs` (claude.ai rooms) and `e2e-live.cjs` (the online version against `race-server-mock.cjs`, a stand-in for its server) |
