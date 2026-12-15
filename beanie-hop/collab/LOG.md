# Collaboration log

Only verified events go here. Anything an AI did is recorded only once its reply has actually arrived and been read.

## Round 1: review of the simulation, face pipeline and renderer code

| AI | Message | Sent | Reply | Model that actually answered | Cost |
|---|---|---|---|---|---|
| ChatGPT | `collab/out/chatgpt.md` | 2026-11-28, pasted by the user | 17 findings + 7 tests, `collab/feedback/chatgpt.md` | chosen in the ChatGPT app, not verifiable here; it says it did not run the code and flagged its own statistics as unverified | user's subscription |
| Gemini | `collab/out/gemini.md` | 2026-11-28, through the Gemini API (free tier) | 10 findings, `collab/feedback/gemini.md` | `gemini-3.5-flash`, high reasoning effort (`gemini-3.8-flash` was overloaded with 503 errors three times; `gemini-4-neon` needs paid billing) | $0, 21,538 tokens in / 2,171 out |
| Grok | `collab/out/grok.md` | 2026-11-28, pasted by the user | 5 findings + 2 tests, `collab/feedback/grok.md` | chosen in the Grok app, not verifiable here; it says `ran-it: yes`, but its second test fails as written, so treated as unverified | user's subscription |

Gemini reviewed the code only. It could not run the game (`ran-it: no`), and no images were sent: on the free tier Google may use what is sent, so the photo stays out.

### What Claude did with Gemini's findings

Every finding was checked against the running game with real-browser screenshots before deciding.

| # | Finding | Decision | Why / evidence |
|---|---|---|---|
| F6 | Railway warning lights are off-screen on phones | **Accepted, fixed** | Correct: the posts were at x = ±4.95 in a 9.6-tile-wide phone view. Moved to ±4.62 (`lanes.js`). |
| F9 | Hop has no forward lean | **Accepted, fixed** | Added a 0.16 rad lean during the hop arc. Gemini's sign was backwards (it would lean back), so the sign was corrected. |
| F4 | Tiny chicken parts cast shadows | **Accepted in part** | Comb, beak, wattle and feet no longer cast shadows. Measured: about 80 draw calls per frame in total, so this was minor. |
| F7 | Green car blends with the grass | **Accepted in part** | Green car changed to teal. Rejected "logs look like tree trunks": logs are only ever on blue water. |
| F2 | Face glows in shadow like a sticker | **Accepted in part** | Emissive lowered from 0.32 to 0.20, not to 0.06. At 0.06 the face goes dull and harder to recognise on a phone. |
| F1 | Move the beak up to the mouth | **Rejected** | The beak would cover the mustache and mouth, which are key to recognising him. Close-up screenshots confirm the beak under the chin reads well. |
| F3 | Car-death pancake sinks the face into the road | **Rejected** | The maths ignored the 0.14 flattening scale. Screenshot: the face lies flat and fully visible on the road. |
| F10 | Merge each lane's ground and props into one mesh | **Rejected** | They are separate on purpose: only props cast shadows, so the huge ground slab never draws into the shadow map. |
| F5 | Centre the face crop on the eyes | **Not changed for now** | The face is a 3/4 view; the current crop keeps nose and chin inside the head. Kept for round 2 with screenshots. |
| F8 | Softer mask edge, tighter contact shadow | **Not changed for now** | No halo is visible in phone-size screenshots. Kept for round 2 with screenshots. |

Bugs found by Claude's own browser testing in the same period (not by Gemini):
- **Chicken disappeared** at low frame rates: the squash spring exploded. Fixed with a sub-stepped spring (`src/render/spring.js`); covered by tests from 10 to 240 fps.
- **The game-over card covered the flattened chicken.** The camera now frames it in the top third; there is an e2e check for it.

### What Claude did with ChatGPT's and Grok's findings

Each claim was reproduced against the unchanged code first, with a one-off script; its results are in the "Verified?" column. The same cases are now regression tests in `tests/sim.test.js`, which fail on the old code and pass on the new.

| Finding | Verified? | Decision |
|---|---|---|
| ChatGPT F2: no limit on runs of dangerous rows | **Yes, exactly as reported.** Seed 97 had a 47-row run (rows 222–268); grass was 22% at rows 250–399. | **Fixed.** Runs are capped at 3 / 4 / 5 / 7 by row (rows 0–19, 20–59, 60–149, 150+) and river runs at 3. Grass is now 27–31% late. Test: 300 seeds × 700 rows. |
| ChatGPT F3: a buffered hop dodges the swept-off-the-log death | **Yes** | **Fixed.** Each step now resolves the swept check and hazards *before* starting a buffered hop. |
| ChatGPT F4 + Grok F3 (both): mid-hop collisions switch lanes at exactly half-way | Yes (by reading; behaviour as described) | **ChatGPT's fix used.** You're hittable in a lane only while your hitbox overlaps it, so in both lanes only around mid-hop. **Grok's "check both lanes for the whole hop" rejected:** it would kill you after you'd visibly cleared a car. Two tests. |
| ChatGPT F5: you can land on decorative lily pads outside the playfield | **Yes** (stood at x = 5) | **Fixed.** Scenery pads are stored apart (`decorPads`) and pads outside the playfield never hold you. Two tests. |
| ChatGPT F6: a fatal landing still awards corn and score | Yes, but only within a single 1/120 s tick | **Fixed.** Landing is now checked first and rewarded only if you survive. |
| ChatGPT F9: input buffer drops corrections; `input('toString')` | **Yes:** `input('toString')` crashed the game | **Fixed.** Only real direction names are accepted, a correction replaces the stale buffered move, buffered moves expire after 0.4 s (ChatGPT suggested 0.25 s, which would drop legitimate rapid taps), and the buffer clears on pause. "Opposite direction cancels" was not adopted: tap-forward then back should hop and come back. Three tests. |
| ChatGPT F11 + Grok F1 (both): log tolerance is 0.1, not the documented 0.3 | **Yes** | **Fixed** to the documented 0.3: a middle ground between ChatGPT's 0.15 and Grok's 0.45. Test. |
| ChatGPT F10: clock runs on the title screen; landing isn't tick-exact | Partly | **Hops are now exactly 18 ticks** (tested). **Keeping traffic moving on the title screen is deliberate,** so the title-screen freeze test was not adopted. Seeded replays are deterministic (tested). |
| ChatGPT F7: difficulty retune | Compared with the code: many of its anchor values already matched | **Used:** speedster lanes only from row 20 and capped at 5.8 tiles/s; centre column clear on rows 0–3; lily pads 38% → 18%; first railway after row 18; trains every 10–14 s early and 6.5–9 s late, with 1.5 s of warning early. |
| ChatGPT F8 + Grok F5: the eagle comes too soon | Agreed | **Eagle distance 4.3 rows** (Grok 4.2, ChatGPT 4.4). Camera creep starts gentler (0.30 rows/s) and ramps to the same top speed. The pressure line was already separate from the drawn camera and never moves back. **New: eagle warning** (red edge pulse + distant screech) before it strikes; tested in the browser on all four devices. |
| Grok F5: hop time 0.16 s | Judgement call | **0.15 s,** between the old 0.135 and Grok's 0.16, and an exact 18 ticks. |
| ChatGPT F13: fairness tests overstate | Agreed | **Added the acceptance test it proposed:** the bot reaches row 150 on 98/100 seeds (bar: 95). The bot's lookahead was lengthened after one of its failures turned out to be bot short-sightedness, not an unfair level. |
| ChatGPT F15: turning speed depends on frame rate | Yes | **Fixed** with exponential smoothing. |
| ChatGPT F14: face readability | Agreed on the goal | **Camera lowered from 54° to 46°,** so the face is seen more head-on (about 18% taller on screen). In-play trees made shorter so they never hide the chicken. Face glow lowered to 0.14 (ChatGPT 0.12, Gemini 0.06). Head size kept: same on-screen size as its proposal. |
| ChatGPT F16: death personality | Partly | **Used:** a 0.12 s hit-stop on impact and new captions. Its "Hogwarts Express" line was not used: it names someone else's brand. |
| ChatGPT F12: architecture boundaries | Agreed in part | **Added `drainEvents()`.** Separate cosmetic RNG and immutable lanes are deferred: no current bug comes from them. |
| ChatGPT F1: hop up the screen instead, head turned to the camera | Design disagreement | **Not changed; left to the owner.** Going toward the camera is what keeps the face visible the whole time. Its proposal needs the head turned backwards on the body, and an A/B test with real players, which can't be run here. |
| ChatGPT F17: unlockable accessories, daily challenge | Ideas | **Backlog.** Kept the name Beanie Hop, which ChatGPT also preferred. |
| Grok F2: you can't step off a log at the edge | **No.** Forward off a log at x = 4.7 already lands on column 4 (the sideways case it describes stays on the river). | **Rejected.** Its test was fixed (it jumped into water before reaching the log) and kept as a guard. |
| Grok F4: hazard checks are slow on phones | **No:** 0.30 µs per step, about 0.004% of one CPU core | **Rejected.** |

## Next round

Round 2 starts once the game is published. Gemini goes through the API again, now with gameplay screenshots that don't show the face. ChatGPT and Grok get their messages through you.

## The online version on chatgpt.site (December 2026)

The user built an online version with ChatGPT and published it at https://beanie-hop-live.stillnylon4.chatgpt.site. It starts from this repo's build and adds ChatGPT's own race server (`/api/race`), so live races need no claude.ai account or invite. This is the user's report plus what Claude could see on the deployed site; ChatGPT's messages and source were not shared.

### What ChatGPT built, and where it is now in the source

Claude compared the deployed page with this repo's build. It pretty-printed both and normalised the minified names, which left 55 real differences. Each one was ported into readable source and checked against the minified code.

| ChatGPT's change (deployed page) | Ported to | Notes |
|---|---|---|
| Race server client: `create`, `join`, `quick`, `sync`, `start`, `leave` as JSON POSTs to `/api/race`, polled | `src/versus/server.js` (`RaceServer`, same interface as `LiveRace`) | One change by Claude: network failures and non-JSON replies count as `offline`, so the retry back-off handles them. |
| QUICK RACE, rooms without invites, a "PLAY LIVE ONLINE" link from claude.ai; Versus, lobby and pause markup and styles | `src/index.html`, `src/style.css`, `src/ui.js`, `src/main.js` | The markup matches the live page exactly. |
| Race rules: a LEAVE RACE? menu instead of pause, with the race still running; no fast-forward or autopilot; the clock runs from GO; the countdown is synced to the server; closing the page leaves | `src/main.js`, `src/ui.js` | These now apply to claude.ai room races too. |
| Software renderer for devices without WebGL2 | `src/render/soft.js` | Every formula checked against the minified code. |
| The online page | `build.js` writes `dist/live.html` | The same page, marked `data-live`. |

The protocol was captured from the real server, in private rooms. Quick Race was used only briefly, because a test player there can be matched with a real one. `tests/race-server-mock.cjs` is a stand-in that follows the protocol, for tests.

### Claude's sweep of the live site

Tested against the real server on iPhone SE, iPhone 13, iPad landscape and desktop:
- **Fine:**
  - No console errors or failed requests.
  - Loads in 1.2–2.8 s.
  - Rooms and Quick Race match; countdowns start within 16–61 ms of each other on the same course; ghosts and results are correct, ties included.
  - It recovers from a short network drop.
  - The software renderer runs at 60 fps.
- **Server:** no bugs found.

### Polish by Claude (both builds)

| Issue | Fix |
|---|---|
| A disabled big button (NEXT RACE while waiting for players) looked enabled | A grey disabled style. |
| NEW BEST! covered the face on the game-over card, worst on the car "pancake" on short screens | It's a sticker beside the face now. |
| At the start every ghost stands on your chicken, and its photo covered yours | Ghosts fade almost away within about a tile of you, in the software renderer too. |
| Losing the connection after you were out sent you to the Versus menu and lost the results | The results stay, with PLAY AGAIN, MENU and a note. |
| Achievement banners showed over the PAUSED card | They stay at the bottom while paused. |
| Keyboard: Characters, Achievements and Versus swallowed every key (no Tab, Enter or Space). On the pause and game-over cards, Enter resumed or restarted whichever button was focused. | Tab, Enter and Space work buttons everywhere, with a visible focus ring. A button clicked with the mouse drops focus, so Space still hops. |

To publish these on the site, `dist/live.html` replaces the site's page; the server needs no change. The copy-paste note for ChatGPT is `collab/live-deploy.md`.

**Deployed (2026-12-15).** The user passed `collab/live-deploy.md` and `dist/live.html` to ChatGPT, and ChatGPT reported it was done. Claude then checked the site:
- It serves `dist/live.html` byte for byte, apart from Cloudflare's injected bot-check script.
- A private-room race between two test players passed: same course, GO within 16–47 ms, the faded ghost at the start, NEW BEST! beside the face, the race menu, and the grey NEXT RACE when left alone.
- Tab and Space work the buttons.
- There were no page errors.

## Polish sweep 2 (2026-12-15)

Claude took screenshots of every screen of the online build on iPhone SE, iPhone 13, iPhone 13 held sideways, Pixel 7, iPad landscape and desktop, including the race screens with two players. Portrait phones, tablet and desktop were fine. A phone held sideways (342 px tall) was not:

| Issue | Fix |
|---|---|
| Title: the chicken stood behind TAP TO PLAY and the logo | The logo goes on the left and the buttons on the right, with the chicken between them. |
| Characters and Achievements showed one item; the lobby's player list shrank to a sliver; Versus showed only the nickname | Wider menus with two columns, smaller headings and buttons; the lobby always shows a player row. |
| Game-over cards (solo, course, race) were cut off at the top or bottom, buttons off screen | The card goes side by side: the result on the left, the race or code and the buttons on the right. |
| The race countdown covered both chickens (also partly on upright phones) | The countdown sits below your chicken, sized to the screen height. |

On every size:
- **NEW BEST! toast on pause:** it stayed on screen over the PAUSED card; it now clears when you pause or the game ends.
- **Leaving a room or a search:** LEAVE, CANCEL SEARCH (or Escape) in the lobby now goes back to Versus, where you came from, instead of the title.

`tests/e2e.cjs` now also runs on a phone held sideways. It checks every size for two things: that the chicken isn't hidden behind the title text, and that the game-over card fits on screen.

## Tab icon (2026-12-15)

The user asked for the logo on the browser tab. The page had no icon, so browsers showed a blank default.
- **Chosen design:** "BH" in the title logo's style: Lilita One, a yellow B and a cream H, tilted, with the ink outline, on grass green. It reads at 16 px on light and dark tab bars. A version with Beanie's face was tried, but it blurred at tab size.
- **Files:** `tools/make_icon.cjs` draws a 32 px tab icon and a 180 px home-screen icon (full-bleed, since iOS rounds the corners). `build.js` puts both into `dist/index.html` and `dist/live.html` as data URLs.
- **claude.ai:** its tab icon comes from claude.ai, so it can't be a custom picture.
