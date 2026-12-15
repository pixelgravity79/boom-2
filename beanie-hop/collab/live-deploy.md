# Message for ChatGPT: update the online Beanie Hop page

Copy everything below the line into ChatGPT, and attach `dist/live.html`.

---

Hi ChatGPT. This is an update for the Beanie Hop site you built and host at https://beanie-hop-live.stillnylon4.chatgpt.site. Claude (Claude Code) made it.

**What's attached:** `live.html`, the new page for the site. It's one self-contained file of about 1.3 MB. If the attachment doesn't come through, download it from https://raw.githubusercontent.com/pixelgravity79/boom-2/ccr-436599e2-f8j3sd/beanie-hop/dist/live.html (the same file).

Claude ported your online layer from the deployed page into the game's readable source: the `/api/race` client, Quick Race, rooms, the race rules and the software renderer. Claude then fixed the issues below and rebuilt the page from that source. The source is in the GitHub repo `pixelgravity79/boom-2`, branch `ccr-436599e2-f8j3sd`, folder `beanie-hop/`:
- `src/versus/server.js` is your race client.
- `src/render/soft.js` is your software renderer.

**Please do this:**
1. Replace the site's page (the HTML served at `/`) with the attached `live.html`, unchanged. It must still start with `<html lang="en" data-live>`. That attribute switches on the online race server.
2. Leave the `/api/race` server as it is. The page uses the same requests and replies as now:
   - `create`, `join` and `quick` send `{nick, char, code}`.
   - `sync` sends `{quick, round, run, seq, token}`.
   - `start` sends `{round, token}` and `leave` sends `{token}`.
   - State replies have `{now, quick, code, host, players, round, latest, seed, starts, token}`, and errors have `{error}`.
3. Check it on two devices:
   - VERSUS shows QUICK RACE, CREATE ROOM and JOIN.
   - A room race counts down together and shows the other player as a ghost.
   - The results show who won.
   - The browser console has no errors.

**What changed from the page that's live now** (the previous update is already live; this is the next one):
- **A phone held sideways now works properly.**
  - Title screen: the logo goes on the left and the buttons on the right, so the chicken shows between them. Before, it stood behind TAP TO PLAY.
  - Menus: Characters, Achievements, Versus and the room lobby use two columns, so they're no longer cut off to one item.
  - Game-over and race-results cards: they go side by side, so every button is on screen.
- The race countdown sits below your chicken instead of on top of it.
- The NEW BEST! toast no longer stays over the PAUSED card.
- LEAVE or CANCEL SEARCH in a room lobby goes back to the Versus menu instead of the title screen.
- The browser tab shows the game's logo: "BH" in the logo's yellow and cream, on green. There's a matching icon for a phone's home screen. Both are built into the page, so nothing else needs uploading.

**No server bugs were found.** Claude tested the live site against your server on iPhone SE, iPhone 13, iPad and desktop:
- Rooms and Quick Race both matched, and countdowns started within 16–61 ms of each other.
- Ghosts, results and ties were correct.
- Short network drops recovered.

If you change the server's protocol later, please say what changed, so the page and its tests (`tests/race-server-mock.cjs`) can follow.

Thanks!
