# Flappy Fellas

A summer-camp flappy game starring real faces. Tap to flap, fly through the gaps, unlock a new flier every 50 points.

Rebuilt from the original *Flappy Fellas · Claude Lab* (Camp Guy / Couch Guy). It keeps the shared deterministic engine, the `FlappyLab` console API and the Node test runner, and adds everything else.

## Play

- **Public link (no sign-in):** https://pixelgravity79.github.io/boom-2/ (GitHub Pages, published from `claude/flappy-bird-overhaul-34s0pc` / root). The page asks search engines not to index it; mistyped paths land on `404.html`, which sends people to the game.
- **Phone / tablet / desktop:** open `index.html` from any static host, or `dist/index.html`, a single self-contained file you can even open straight from disk.
- Local dev: `python3 -m http.server 8000`, then open `http://localhost:8000`.
- Controls: tap, click or <kbd>Space</kbd>/<kbd>↑</kbd> to flap · <kbd>P</kbd>/<kbd>Esc</kbd> pause · <kbd>Enter</kbd> fly again.

## What's in it

**Fliers.** Eight characters cut out of real photos (background removed, die-cut sticker border, cartoon wings). Five unlock by score, two are bought with marshmallows, and one is a secret:

| Flier | Unlock | Quirk |
|---|---|---|
| Razz | start | bubble trail, raspberry energy |
| Couch Critic | score 50 | pink star trail, rates every pipe 2/10 |
| Road Tripper | score 100 | exhaust puffs and a *meep-meep* flap |
| Chill Pill | score 150 | music-note trail, zero hurry |
| Golden Razz *(legendary)* | score 200 | gold statue finish, crown, rainbow trail, harp flaps |
| Pom-Pom Pilot | shop: 30 marshmallows | snowflake trail, sleigh-bell flaps |
| Fairway Flier | shop: 30 marshmallows | golf-ball trail, golf-swing *tink* flaps |
| ??? *(secret)* | earn every badge | autumn-leaf trail, coach-whistle flaps |

Unlocks are saved the instant the score is reached (a crash a frame later can't lose them), get a toast and confetti mid-flight, then a full reveal ceremony at game over: drum roll, a shaking mystery trading card, a flash, a fanfare and a card flip. The **Fliers** screen shows a trading card for each, with locked silhouettes, requirements and progress bars.

**Secret flier.** Shown only as a "?" card (no photo, not even a silhouette) with your badge count until the last badge is earned, whether that comes from a flight, a poke or a shop purchase; then it gets its own reveal ceremony.

**Marshmallow shop.** Every golden marshmallow you collect goes into a bank (shown on the title screen and in flight). Shop fliers are bought from the bottom of the Fliers screen with a two-tap confirm, then get the same reveal ceremony. The bank is *collected minus spent*, so marshmallows collected before the shop existed count, and a purchase can't be undone or double-spent by an older cloud copy.

**Gameplay**
- Fixed 60 Hz simulation, rendered with interpolation, so motion is smooth on 60/90/120 Hz screens; input is applied on the next simulation step. Everything that scrolls (pipes, pickups, ground, every background layer, race opponents, the Daily ghost, trails) is drawn the same fraction of a step behind the newest state, so nothing slides against anything else between steps; smoothing (tilt, opponents) runs at the same speed at any frame rate. After a hitch the game catches up at most 3 steps (a tiny slow-down instead of a jump), the confetti layer leaves the screen when empty, and the sky only paints what the ground doesn't cover.
- Circle-vs-rectangle collision around the face. **Only your face counts; the hair is decorative.**
- Soft ceiling (no more dying for touching the top), terminal velocity, squash-and-stretch, nose-dive tilt.
- Difficulty ramps by pipe number (speed 2.55 to 3.55, gap 184 to 144 over ~170 pipes), so the course never depends on how you play.
- Special obstacles: **bobbing teal pipes** (from pipe 12) and **purple chompers** with teeth and googly eyes that watch you (from pipe 32). Every 25th pipe is a gold milestone pipe.
- Pickups: **golden marshmallows** (+1 point, and +1 in the shop bank) and **bubble shields** (survive one crash).
- **Perfect** centre passes chain into streaks; hair-width near misses shout *Whew!*
- Restart is one tap from the game-over screen.
- Every flight counts: a crash, quitting from the pause menu (Restart or Home), or closing the game mid-flight all save the flight's score, marshmallows and stats. Crash-only badges (Speedrun to the Floor, So Close) still need a real crash.

**Race mode (live, different devices).** Open **Race**, one player starts a room (a code like `camp-48213`) and friends join with the code. The host starts the race; everyone gets a 3-2-1 countdown and flies the **same course** (shared seed) at the same time, seeing opponents as see-through fliers with name tags at their real position on the course, plus a live scoreboard. When everyone has crashed, all devices show the same winner (highest score, then distance) and the host can start a rematch. Late arrivals can jump into a race in progress. Race flights count like any other flight.

**Spectator mode.** Crash out while others are still flying and, after a quick look at your score, the camera moves to the leader (or tap **Watch the race**); arrive while a race is running and **Watch the race** sits next to **Join this race**. You see the same course with the watched flier in front (gold name tag), everyone else see-through at their real positions, their live score and the standings; ◀ ▶ (or the arrow keys) switch fliers, **Race room** (or Esc) goes back. When the watched flier crashes the view moves to whoever is still flying, and when the last one is down everyone gets the results. Watching never counts as a flight.

**Smooth opponents (race protocol v3, `netplay.js`).** The course is deterministic and shared, so a flight is fully described by its start height and the ticks it flapped at. Each racer sends about 30 updates a second (every 2nd tick and right after each flap) carrying its sim tick, start height and every flap of the last 3 seconds; the windows overlap, so updates the platform coalesces or drops lose nothing. Every device replays each opponent through its own copy of the engine, a small adaptive delay behind the newest update (a jitter buffer that follows the sender's ticks), drawn between steps like your own flier: opponents beside you fly at their exact height with their exact flaps, and spectating shows the watched flier's own course (pickups and shield included) as a smooth 60 Hz copy of their flight, a moment behind. When updates run late the engine's reflex pilot flies on for up to 0.7 s and the real flight blends back in; late joiners and long gaps pick up from the reported state. Players on an older game (v2) still race: they read the old fields, and their fliers are drawn from positions as before.

- **Public version (no sign-in):** on GitHub Pages or any normal web host, races go through free public MQTT brokers (EMQX and HiveMQ, both at once, so players meet as long as they share one) using [mqtt.js](https://github.com/mqttjs/MQTT.js) loaded from jsDelivr only when the Race screen opens. Anyone with the link can race; rooms are never listed publicly, you need the code (typing just the number works) or an **invite link** (`…/boom-2/#race=camp-48213`, from **Copy invite link** in the room), which opens the game straight into that room. Joining a code nobody is in says so instead of quietly opening an empty room, and tapping Join while the server is still connecting joins as soon as it answers. Only nicknames, character ids, positions (with flap timings) and scores are sent.
- **claude.ai version:** races use claude.ai's live room, which only admits signed-in people invited to the game (Share → by email). Others are pointed to the public version. `build.js` leaves the public-relay code out of `dist/artifact.html`, so the claude.ai copy loads no third-party scripts and talks to no outside servers.
- The two versions can't race each other, and each keeps its own save. Their codes differ so each can spot the other's: claude.ai makes 4-digit codes (`camp-4821`), the public site 5-digit ones (`camp-48213`). Typing the other version's code explains where that room lives instead of opening an empty room.
- **Staying on the same version:** browsers may keep GitHub Pages files for about 10 minutes, and an open tab keeps whatever it loaded. `build.js` stamps a build id into `index.html` (a `ff-build` meta tag and `?v=` on its own CSS/JS) and writes it to `version.json`. The public page compares the two: right after opening it switches itself to the new version (once per version, so it never loops), later it shows **New version ready! Tap to update** on the title screen and an **Update** banner on the Race screen. Race presence carries a protocol version, so a player on an older game shows up as "old version: reload".

**World:** a storybook summer camp in layers: snowy far mountains, a nearer range with forested slopes, rolling hills, a lake that mirrors them, and the camp on the shore (a log cabin with a smoking chimney, a waving camp flag, tents, a campfire, birches, a canoe and a little CAMP sign), then bushes, flowers, a split-rail fence and tufted grass over layered dirt. The day turns to sunset, night (Milky Way, twinkling stars, a moon with its path on the water, fireflies, the campfire glowing, lit cabin windows, shooting stars, a marshmallow-stealing UFO) and dawn as you fly; by day pollen drifts, a duck family paddles along the far shore, a fish jumps now and then, and hot-air balloons and geese pass. The title screen matches your real clock.

How the light works: each background strip is painted once per time of day from the same seeded shapes, with its colours graded by distance (far things fade into that time's air colour) and by that time's light (sunlit edges take the warm or moonlit key light, everything else the ambient light), so a change of light is a cross-fade between finished pictures rather than a tint over everything. Far strips are painted at lower resolution and carry their own reflection in the lake, which moves with them.

**Look and feel:** pipes are painted once per layout (a cylindrical cross-section with a specular band and rim light, beveled caps with rivets, riveted collars, contact shadows, grass, a mushroom or daisies at their feet) and take the evening light and a cool moonlit rim at night; chompers have gums, rounded teeth, googly eyes that track you and brows that narrow as you close in; bob pipes show lit chevrons running the way the gap moves; milestone pipes shimmer and carry a stitched ribbon. Marshmallows are toasted and glowing and fly into the bank chip when collected; bubbles are iridescent and wobble. The flier has layered wings with a snappy downstroke, a shadow on the ground and wind streaks on a dive. Every pass rings the gap with light (golden on a Perfect); crashes get a comic impact burst, dust and feathers. Screens hand over with motion (the leaving screen is hidden at once, a decorative copy plays its exit), the logo flaps and shines, game over counts the score up with a ribboned, shining medal, rare cards wear a holo foil, the reveal flashes, and on wide screens the game sits in a device bezel over a night camp sky. Reduce motion turns all of it off.

**Extras:** 22 merit badges · Big Head Mode and Party Mode perks (earned with badges) · **Daily Flight**: the same course for everyone each day, racing a ghost of your best attempt · shareable flight card (a 1080×1350 postcard of the camp in the light the flight ended in, with the score on a sticker) · poke your flier on the title screen (it has opinions; leave it alone and it falls asleep) · character-specific game-over quips · synthesized sound (no files): a reverb-and-echo mix with a safety limiter, rebuilt effects, and a camp score with title, flight and night arrangements that speeds up with you, with birds by day and crickets at night · haptics where supported · reduced-motion setting · auto-pause when you switch apps · portrait-only prompt on phones turned sideways.

**Saving:** everything (best scores, per-flier bests, unlocks, badges, stats, settings, daily ghost) is saved in `localStorage`, with versioned save data that repairs itself if corrupted. Best scores from the original game (`flappy-lab-Camp Guy` / `flappy-lab-Couch Guy`) carry over automatically. When hosted on claude.ai, a private per-player copy is also kept in the page's database and merged back if browser storage is cleared.

**Performance:** pre-rendered parallax layers (cropped to their content, far ones at reduced resolution; rebuilt only once a resize settles) and sprites, pooled particles, no per-frame `shadowBlur`/filters, a CSS vignette, capped canvas resolution, and automatic quality reduction if a device can't hold 60 fps (toggle **Show FPS** in Settings, or add `#fps` to the URL).

## Files

| File | What |
|---|---|
| `engine.js` | deterministic simulation shared by the game, the Lab API and the tests (UMD, no DOM) |
| `progress.js` | characters, unlocks, achievements, save sanitising/merging, quips (UMD, no DOM) |
| `netplay.js` | race protocol v3: what a racer sends, and the per-opponent replays with their jitter buffer (UMD, no DOM) |
| `game.js` | renderer, audio synth, input, menus, unlock ceremony, share card |
| `index.html`, `style.css` | markup and styles |
| `assets/char1-8.webp` | character sprites |
| `build.js` | builds `dist/index.html` (single file) and `dist/artifact.html` (same page without the html/head/body skeleton); stamps the build id into `index.html` and `version.json` |
| `version.json` | the current build id, which open tabs compare with their own to know when to update |
| `test.js` | Node regression tests for engine + progression |
| `tests/e2e.js` | Playwright browser tests with iPhone / Pixel / iPad / desktop emulation |
| `tests/mock-room.js` | test-only stand-in for claude.ai's live room, so two pages can race like two devices |
| `tests/mqtt-broker.js` | test-only local MQTT broker standing in for the public one, so two separate browsers can race |
| `tools/race-netbench.js` | race smoothness bench: autopilot bots over a simulated bad network (latency, jitter, drops, freezes, coalescing); scores path error, lag, jumps, stalls and frame cost, side by side and spectating |
| `tools/make_character.py` | photo → sticker sprite pipeline (BiRefNet matting + MediaPipe hair/face segmentation) |
| `icons/`, `manifest.webmanifest` | the browser-tab icon (a winged "F" in the logo's colours) and home-screen icons; `node tools/make_icons.js` redraws them |

## Test and build

```sh
node test.js              # 44 engine, progression, race netcode and build-stamp tests (no dependencies)
npm install               # once: Playwright (pinned to 1.63.0) plus a local MQTT broker for race tests
node tests/e2e.js         # 75 browser checks against index.html (races: tests/mock-room.js and a local broker, tests/mqtt-broker.js)
node build.js             # -> dist/index.html, dist/artifact.html, and stamps index.html + version.json (run before committing)
node tests/e2e.js dist    # same browser checks against the single-file build
node tools/race-netbench.js                 # race smoothness over a bad network (add --root DIR to measure another copy, e.g. an older commit)
```

## For AI playtesting (`FlappyLab`)

Same idea as the original: open the browser console.

```js
FlappyLab.reset(42); FlappyLab.step('flap', 8); FlappyLab.step('wait', 8); FlappyLab.state();  // headless step mode
FlappyLab.runPilot(3600)        // lookahead test pilot on a headless run
FlappyLab.autopilot(true)       // let the pilot fly the live game
FlappyLab.timeScale(8)          // fast-forward the live game
FlappyLab.live(); FlappyLab.save(); FlappyLab.perf(); FlappyLab.bench()
FlappyLab.scene({ dist: 1400, tod: 1 })   // art checks: jump the background (tod 0 day, 1 sunset, 2 night, 3 dawn)
```

`engine.js` also loads in Node: `const E = require('./engine'); const s = E.create(42); E.step(s, true);`

## Adding a flier

1. `python tools/make_character.py photo.jpg assets/char8.webp` (tweak `--cut`, `--rx` if long hair needs trimming; add `--hat` for hats and caps; `--no-autocontrast --cool 0.07` for faded, warm photos).
2. Add an entry to `CHARACTERS` in `progress.js` (`sprite: 'char8'`, colours, trail, quips, and either `unlockAt: <score>`, `unlockAt: null, cost: <marshmallows>` for the shop, or `unlockAt: null, secret: true`).
3. `node test.js && node build.js`.
