/* Flappy Fellas — end-to-end browser tests (Playwright, phone emulation).
 * Run: node tests/e2e.js            (tests the source page, index.html)
 *      node tests/e2e.js dist       (tests the single-file build, dist/index.html)
 * Needs the `playwright` package and its Chromium.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PAGE = process.argv[2] === 'dist' ? '/dist/index.html' : '/index.html';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function serve() {
  const srv = http.createServer((req, res) => {
    const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

let pass = 0, fail = 0;
async function check(name, fn) {
  try { await fn(); pass++; console.log('  ✔ ' + name); }
  catch (e) { fail++; console.log('  ✖ ' + name + '\n      ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}
function ok(v, msg) { if (!v) throw new Error(msg || 'assertion failed'); }
const FlappyLab_cfg_ceiling = () => require('../engine').config.ceiling;

async function openGame(browser, url, device, init) {
  const ctx = await browser.newContext(device);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_FAILED|ERR_NAME|net::/.test(m.text())) errors.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort()); // offline-safe; game must not depend on web fonts
  if (init) await page.addInitScript(init);
  await page.goto(url);
  await page.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const tapStage = async (page) => { const b = await page.locator('#stage').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.4); };

(async () => {
  const srv = await serve();
  const url = 'http://127.0.0.1:' + srv.address().port + PAGE;
  const browser = await chromium.launch();
  console.log('Testing ' + PAGE);

  for (const [name, device] of [['iPhone 13', devices['iPhone 13']], ['Pixel 7', devices['Pixel 7']]]) {
    console.log('\n' + name);
    const { ctx, page, errors } = await openGame(browser, url, device);
    if (name === 'iPhone 13') await check('tab icon (and home-screen icons on the hosted page) are linked and load', async () => {
      const links = await page.evaluate(() => [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map((l) => ({ rel: l.rel, href: l.href })));
      ok(links.some((l) => l.rel === 'icon'), 'no tab icon');
      if (PAGE === '/index.html') ok(links.some((l) => l.rel === 'apple-touch-icon') && links.some((l) => l.rel === 'manifest'), 'home-screen icon links missing');
      for (const l of links) {
        const r = await page.evaluate(async (h) => { const res = await fetch(h); const buf = new Uint8Array(await res.arrayBuffer()); return { ok: res.ok, n: buf.length, head: Array.from(buf.slice(0, 4)) }; }, l.href);
        ok(r.ok && r.n > 100, l.href.slice(0, 60) + ' ' + JSON.stringify(r));
        if (l.rel === 'manifest') {
          const m = await page.evaluate(async (h) => (await fetch(h)).json(), l.href);
          for (const ic of m.icons) { const res = await page.evaluate(async (h) => (await fetch(h)).ok, new URL(ic.src, l.href).href); ok(res, 'manifest icon ' + ic.src); }
        }
      }
    });
    await check('title screen renders, no horizontal scroll, sprites loaded', async () => {
      ok(await page.isVisible('#playBtn'), 'play button');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(overflow <= 0, 'overflow ' + overflow);
      const loaded = await page.evaluate(() => [...document.querySelectorAll('#teaserImg')].every((i) => i.complete && i.naturalWidth > 0));
      ok(loaded, 'teaser sprite loaded');
    });
    await check('Get ready: the corner button goes back to the menu', async () => {
      await page.click('#playBtn', { force: true });
      ok((await page.getAttribute('#pauseBtn', 'aria-label')) === 'Back to menu', 'labelled as back');
      await page.click('#pauseBtn');
      ok((await page.evaluate(() => FlappyLab.mode())) === 'title', 'back on the title screen');
    });
    await check('Play -> get ready -> touch tap starts the flight', async () => {
      await page.click('#playBtn', { force: true });
      ok((await page.evaluate(() => FlappyLab.mode())) === 'ready', 'ready');
      const b = await page.locator('#stage').boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await page.waitForTimeout(50);
      ok((await page.evaluate(() => FlappyLab.mode())) === 'play', 'play');
      ok((await page.evaluate(() => FlappyLab.live().velocity)) < 0, 'first tap flapped');
    });
    await check('steady 60 fps frame pacing while flying', async () => {
      await page.evaluate(() => FlappyLab.autopilot(true));
      const ms = await page.evaluate(() => new Promise((res) => { const d = []; let p = performance.now(); const f = (t) => { d.push(t - p); p = t; if (d.length < 150) requestAnimationFrame(f); else res(d.slice(10)); }; requestAnimationFrame(f); }));
      const avg = ms.reduce((a, b) => a + b, 0) / ms.length, long = ms.filter((x) => x > 34).length;
      ok(avg < 17.6, 'avg frame ' + avg.toFixed(2) + 'ms');
      ok(long <= 2, long + ' long frames');
    });
    await check('score rises during autopilot play and HUD mirrors it', async () => {
      await page.waitForFunction(() => FlappyLab.live().score >= 3, null, { timeout: 20000 });
      const hud = await page.textContent('#score'), live = await page.evaluate(() => FlappyLab.live().score);
      ok(+hud === live, 'hud ' + hud + ' vs ' + live);
    });
    await check('crash -> game over panel with score, then a tap restarts almost instantly', async () => {
      await page.evaluate(() => FlappyLab.autopilot(false));
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      ok(await page.isVisible('#againBtn'), 'play again visible');
      await page.waitForTimeout(450);
      const t0 = Date.now();
      // aim for the open sky between the "tap up here" hint and the speech bubble (the panel itself doesn't restart)
      const pt = await page.evaluate(() => { const t = document.getElementById('overTip').getBoundingClientRect(), q = document.querySelector('.bubble-quip').getBoundingClientRect(); return { x: q.left + q.width / 2, y: (t.bottom + q.top) / 2 }; });
      const under = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? (el.id || el.className || el.tagName) : 'none'; }, [pt.x, pt.y]);
      await page.mouse.click(pt.x, pt.y);
      try { await page.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 2000 }); }
      catch (e) { throw new Error('tap did not restart: under finger ' + under + ', mode ' + (await page.evaluate(() => FlappyLab.mode()))); }
      ok(Date.now() - t0 < 500, 'restart took ' + (Date.now() - t0) + 'ms');
      await page.evaluate(() => FlappyLab.autopilot(false));
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
    });
    await check('pause and 3-2-1 resume', async () => {
      await page.click('#againBtn');
      await page.evaluate(() => FlappyLab.autopilot(true));
      await page.waitForTimeout(400);
      await page.click('#pauseBtn');
      ok((await page.evaluate(() => FlappyLab.mode())) === 'paused', 'paused');
      const tick = await page.evaluate(() => FlappyLab.live().tick);
      await page.waitForTimeout(300);
      ok((await page.evaluate(() => FlappyLab.live().tick)) === tick, 'time frozen while paused');
      await page.click('#resumeBtn');
      await page.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 4000 });
      await page.evaluate(() => FlappyLab.autopilot(false));
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
    });
    await check('pause menu: the Text while flying switch hides floating words and the unlock bar, and is saved', async () => {
      await page.click('#againBtn');
      await page.evaluate(() => FlappyLab.autopilot(true));
      await page.waitForTimeout(400);
      await page.click('#pauseBtn');
      ok(await page.isChecked('#pText'), 'on by default');
      await page.click('#pause label:has(#pText)');
      ok((await page.evaluate(() => FlappyLab.save().settings.popText)) === false, 'saved as off');
      await page.click('#resumeBtn');
      await page.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 4000 });
      let most = 0;
      for (let i = 0; i < 12; i++) { await page.waitForTimeout(250); most = Math.max(most, await page.evaluate(() => FlappyLab.pops())); }
      ok(most === 0, most + ' floating words with the switch off');
      ok(!(await page.isVisible('#pill')), 'unlock bar hidden');
      await page.click('#pauseBtn');
      await page.click('#pause label:has(#pText)');
      ok((await page.evaluate(() => FlappyLab.save().settings.popText)) === true, 'back on');
      await page.click('#resumeBtn');
      await page.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 4000 });
      await page.evaluate(() => FlappyLab.autopilot(false));
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  console.log('\nProgression + saving (iPhone 13)');
  {
    const { ctx, page, errors } = await openGame(browser, url, devices['iPhone 13']);
    await check('reaching 50 unlocks Couch Critic mid-flight and saves immediately', async () => {
      await page.click('#playBtn', { force: true });
      await tapStage(page);
      await page.evaluate(() => { FlappyLab.autopilot(true); FlappyLab.timeScale(10); });
      await page.waitForFunction(() => FlappyLab.live().score >= 50, null, { timeout: 120000 });
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('flappy-fellas-save-v2')).unlocked);
      ok(stored.includes('critic'), 'stored ' + stored);
      ok(await page.isVisible('.toast'), 'unlock toast');
    });
    await check('game over plays the reveal ceremony, and "Fly as" selects the new flier', async () => {
      await page.evaluate(() => { FlappyLab.timeScale(1); FlappyLab.autopilot(false); });
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 20000 });
      await page.waitForSelector('#reveal:not([hidden])', { timeout: 4000 });
      await page.locator('#reveal').click({ position: { x: 20, y: 20 } }); // tap skips the drumroll
      await page.waitForSelector('#revealBtns:not([hidden])', { timeout: 3000 });
      ok((await page.textContent('#revealText h3')) === 'Couch Critic', 'name shown');
      await page.click('#revealUse');
      ok((await page.evaluate(() => FlappyLab.save().selected)) === 'critic', 'selected');
      ok((await page.evaluate(() => FlappyLab.mode())) === 'ready', 'straight into a new flight');
    });
    await check('character select shows 2 unlocked and 3 locked cards with requirements', async () => {
      await page.click('#pauseBtn').catch(() => {});
      await page.evaluate(() => document.getElementById('homeBtn').click());
      await page.click('#charsBtn');
      const locked = await page.locator('#sheetBody .tcard.locked').count(), all = await page.locator('#sheetBody .tcard').count();
      ok(all === 8 && locked === 4, all + ' cards, ' + locked + ' locked');
      ok((await page.locator('#sheetBody .tcard.secret .tc-q').count()) === 1 && (await page.locator('#sheetBody .tcard.secret img').count()) === 0, 'secret card shows a ? and no photo');
      ok((await page.locator('#sheetBody .tc-price').count()) === 2, 'two shop fliers with price tags');
      ok((await page.textContent('#sheetBody')).includes('Score 100 in one flight'), 'requirement text');
      await page.click('#sheetClose');
    });
    await check('progress survives a reload', async () => {
      await page.reload();
      await page.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
      const s = await page.evaluate(() => FlappyLab.save());
      ok(s.best >= 50 && s.unlocked.includes('critic') && s.selected === 'critic' && s.stats.runs >= 1, JSON.stringify({ best: s.best, u: s.unlocked, sel: s.selected }));
      ok(+(await page.textContent('#titleBest')) === s.best, 'title shows best');
      ok(+(await page.textContent('#titleFlights')) === s.stats.runs, 'title shows flights ' + (await page.textContent('#titleFlights')) + ' vs ' + s.stats.runs);
      ok(s.pendingReveal.length === 0, 'reveal not repeated');
    });
    await check('badges sheet lists earned merit badges', async () => {
      await page.click('#badgesBtn');
      const earned = await page.locator('#sheetBody .bdg:not(.locked)').count();
      ok(earned >= 4, earned + ' earned');
      await page.click('#sheetClose');
    });
    await check('Speedrun to the Floor: take off, never tap again, earn the badge', async () => {
      await page.evaluate(() => document.getElementById('homeBtn').click());
      ok(!(await page.evaluate(() => FlappyLab.save().achievements.gravity)), 'not earned yet');
      await page.click('#playBtn', { force: true });
      await tapStage(page);
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 10000 });
      ok(await page.evaluate(() => !!FlappyLab.save().achievements.gravity), 'badge granted');
      ok((await page.textContent('#overBadges')).includes('Speedrun to the Floor'), 'listed on the game-over panel');
    });
    await check('Ceiling Inspector: tapping up to the sky bonks, and bonks are saved', async () => {
      await page.evaluate(() => document.getElementById('homeBtn').click());
      await page.click('#playBtn', { force: true });
      const before = await page.evaluate(() => FlappyLab.save().stats.bonks);
      // tap up to the sky; stop as soon as we bonk (more taps after a crash would start a new flight)
      let live = null;
      for (let i = 0; i < 24; i++) {
        await tapStage(page); await page.waitForTimeout(100);
        live = await page.evaluate(() => Object.assign(FlappyLab.live(), { m: FlappyLab.mode() }));
        if (live.m !== 'play' || live.ceiling >= 2) break;
      }
      ok(live.ceiling >= 1, 'bonks ' + live.ceiling + ' (mode ' + live.m + ')');
      ok(live.y >= FlappyLab_cfg_ceiling(), 'never above the ceiling');
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      const after = await page.evaluate(() => FlappyLab.save().stats.bonks);
      ok(after >= before + live.ceiling, before + ' -> ' + after);
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  console.log('\nMigration, daily ghost, layout');
  {
    const { ctx, page, errors } = await openGame(browser, url, devices['iPhone 13'], () => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.clear(); localStorage.setItem('flappy-lab-Couch Guy', '57'); } });
    await check('best score from the original game carries over and unlocks a flier', async () => {
      const s = await page.evaluate(() => FlappyLab.save());
      ok(s.best === 57 && s.unlocked.includes('critic'), JSON.stringify({ best: s.best, u: s.unlocked }));
      await page.waitForSelector('#reveal:not([hidden])', { timeout: 4000 });
      await page.locator('#reveal').click({ position: { x: 20, y: 20 } });
      await page.click('#revealLater');
    });
    await check('Daily Flight records a ghost and races it on the next try', async () => {
      await page.click('#dailyBtn', { force: true });
      await tapStage(page);
      await page.evaluate(() => { FlappyLab.autopilot(true); FlappyLab.timeScale(8); });
      await page.waitForFunction(() => FlappyLab.live().score >= 6, null, { timeout: 60000 });
      await page.evaluate(() => { FlappyLab.autopilot(false); FlappyLab.timeScale(1); });
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      const d = await page.evaluate(() => FlappyLab.save().daily);
      ok(d.best >= 6 && d.ghost.length > 0, JSON.stringify({ best: d.best, ghost: d.ghost.length }));
      await page.click('#againBtn');
      ok(await page.isVisible('#modeChip'), 'daily chip in HUD');
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }
  console.log('\nSo Close in a Daily Flight');
  {
    const seedSave = () => { if (sessionStorage.getItem('x')) return; sessionStorage.setItem('x', 1); const d = new Date(), p = (n) => String(n).padStart(2, '0'); const today = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      localStorage.setItem('flappy-fellas-save-v2', JSON.stringify({ best: 300, unlocked: ['razz', 'critic', 'roadtrip', 'chill', 'legend'], seen: ['razz', 'critic', 'roadtrip', 'chill', 'legend'], stats: { runs: 50 }, daily: { date: today, best: 4, ghost: [0, 20, 40], attempts: 1, character: 'razz' } })); };
    const { ctx, page, errors } = await openGame(browser, url, devices['iPhone 13'], seedSave);
    await check('daily best 4, crash on 3 (or tie on 4) -> So Close badge', async () => {
      ok(!(await page.evaluate(() => FlappyLab.save().achievements.soclose)), 'not earned yet');
      await page.click('#dailyBtn', { force: true });
      await tapStage(page);
      await page.evaluate(() => FlappyLab.autopilot(true));
      await page.waitForFunction(() => FlappyLab.live().score >= 3, null, { timeout: 30000, polling: 16 });
      await page.evaluate(() => FlappyLab.autopilot(false));
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      const score = +(await page.textContent('#overScore'));
      ok(score === 3 || score === 4, 'ended on ' + score);
      ok(await page.evaluate(() => !!FlappyLab.save().achievements.soclose), 'badge granted');
      ok((await page.textContent('#overBadges')).includes('So Close'), 'listed on the game-over panel');
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  console.log('\nQuitting counts as a flight');
  {
    const { ctx, page, errors } = await openGame(browser, url, devices['iPhone 13']);
    const flyTo = async (n) => {
      await page.click('#playBtn', { force: true }); await tapStage(page);
      await page.evaluate(() => { FlappyLab.autopilot(true); FlappyLab.timeScale(4); });
      await page.waitForFunction((k) => FlappyLab.live().score >= k, n, { timeout: 60000 });
      await page.evaluate(() => { FlappyLab.timeScale(1); });
      await page.click('#pauseBtn');
      await page.evaluate(() => FlappyLab.autopilot(false));
    };
    await check('Pause -> Home saves the flight: counted, best and marshmallows kept, toasts shown', async () => {
      await flyTo(4);
      const score = await page.evaluate(() => FlappyLab.live().score);
      await page.click('#homeBtn');
      const s = await page.evaluate(() => FlappyLab.save());
      ok(s.stats.runs === 1 && s.best === score, JSON.stringify({ runs: s.stats.runs, best: s.best, score }));
      ok(!!s.achievements.liftoff, 'first-flight badge');
      ok(+(await page.textContent('#titleBest')) === score, 'title shows the new best');
      ok((await page.textContent('#titleFlights')) === '1', 'flight counter shows the quit flight');
      await page.waitForSelector('.toast', { timeout: 3000 });
    });
    await check('Pause -> Restart counts too and starts a fresh flight', async () => {
      await flyTo(1);
      await page.click('#restartBtn');
      const s = await page.evaluate(() => FlappyLab.save());
      ok(s.stats.runs === 2, 'runs ' + s.stats.runs);
      ok((await page.evaluate(() => FlappyLab.mode())) === 'ready' && (await page.evaluate(() => FlappyLab.live().tick)) === 0, 'fresh flight waiting for takeoff');
    });
    await check('closing or leaving the page mid-flight still counts', async () => {
      await tapStage(page);
      await page.evaluate(() => FlappyLab.autopilot(true));
      await page.waitForTimeout(600);
      await page.goto('about:blank');
      await page.goto(url);
      await page.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
      ok((await page.evaluate(() => FlappyLab.save().stats.runs)) === 3, 'runs after leaving mid-flight');
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  console.log('\nRace mode (two devices, simulated)');
  {
    // outside claude.ai races use a public relay; if it can't be reached the sheet says so and offers a retry
    const solo = await openGame(browser, url, devices['iPhone 13']);
    await check('public race server unreachable: Race says so and offers Try again', async () => {
      await solo.ctx.route('**/npm/mqtt@*/dist/mqtt.min.js', (r) => r.abort());
      await solo.page.click('#raceBtn');
      await solo.page.waitForSelector('#raceRetry:not([hidden])', { timeout: 8000 });
      ok((await solo.page.textContent('#raceNote')).includes('race server'), await solo.page.textContent('#raceNote'));
    });
    await solo.ctx.close();
    const ctx = await browser.newContext(devices['iPhone 13']);
    await ctx.addInitScript({ path: path.join(__dirname, 'mock-room.js') });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    const errors = [];
    const openP = async (who) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(who + ': ' + e.message)); await p.goto(url); await p.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title'); return p; };
    const A = await openP('A'), B = await openP('B');
    await check('claude.ai copy: says where rooms work, and a public-site code (5 digits) points there', async () => {
      await B.click('#raceBtn');
      await B.waitForFunction(() => FlappyLab.race().avail === true, null, { timeout: 5000 });
      ok(await B.isVisible('#raceSite'), 'claude.ai lobby explains its rooms are claude.ai-only');
      await B.fill('#raceCode', '48213'); await B.click('#raceJoin');
      await B.waitForSelector('#raceNote:not([hidden])', { timeout: 3000 });
      const t = await B.textContent('#raceNote');
      ok(t.includes('camp-48213') && t.includes('public version'), t);
      ok(!(await B.evaluate(() => FlappyLab.race().code)), 'did not open an empty room');
      await B.fill('#raceCode', ''); await B.click('#sheetClose');
    });
    await check('host creates a room; the other device sees it in Open races and joins', async () => {
      await A.click('#raceBtn'); await A.fill('#raceNick', 'Alex'); await A.click('#raceCreate');
      await A.waitForFunction(() => FlappyLab.race().code, null, { timeout: 5000 });
      await B.click('#raceBtn'); await B.fill('#raceNick', 'Sam');
      await B.waitForSelector('[data-room]', { timeout: 5000 });
      ok((await B.textContent('#raceOpen')).includes('Alex'), 'open race listed');
      await B.click('[data-room]');
      await A.waitForFunction(() => FlappyLab.race().players.length === 2, null, { timeout: 5000 });
      ok((await A.textContent('#racePlayers')).includes('Sam') && (await B.textContent('#racePlayers')).includes('Alex'), 'both see both');
      ok(!(await B.isVisible('#raceStart')), 'only the host can start');
    });
    await check('host starts: both get a countdown, then fly the same course', async () => {
      await B.waitForTimeout(1700);
      await A.click('#raceStart');
      await A.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 6000 });
      await B.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 6000 });
      // the first pipe spawns on the first frame of flight: compare once both are a few frames in
      await A.waitForFunction(() => FlappyLab.live().tick >= 3); await B.waitForFunction(() => FlappyLab.live().tick >= 3);
      const pa = await A.evaluate(() => FlappyLab.live().nextPipe), pb = await B.evaluate(() => FlappyLab.live().nextPipe);
      ok(pa && pb && pa.gapTop === pb.gapTop && pa.gapBottom === pb.gapBottom, JSON.stringify({ pa, pb }));
      ok((await A.textContent('#modeChip')) === 'Race', 'race chip');
    });
    await check('live standings show both players while flying', async () => {
      await A.evaluate(() => FlappyLab.autopilot(true)); await B.evaluate(() => FlappyLab.autopilot(true));
      await A.waitForTimeout(2500);
      const board = await A.textContent('#raceBoard');
      ok(board.includes('You') && board.includes('Sam'), board);
    });
    let bScore = 0, C = null;
    await check('crash out early: you watch the leader live on the same course (spectator mode)', async () => {
      await B.evaluate(() => FlappyLab.autopilot(false));
      await B.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      bScore = await B.evaluate(() => FlappyLab.live().score);
      ok((await B.textContent('#againBtn')).includes('Watch the race'), await B.textContent('#againBtn'));
      await B.waitForFunction(() => FlappyLab.mode() === 'watch', null, { timeout: 6000 }); // by itself, after a look at the score
      await B.waitForTimeout(1200);
      const w = await B.evaluate(() => FlappyLab.race().watching), a = await A.evaluate(() => FlappyLab.live());
      ok(w && w.follow === 'Alex', JSON.stringify(w));
      ok(Math.abs(a.tick - w.tick) < 45, 'course out of step: Alex at tick ' + a.tick + ', watcher at ' + w.tick);
      ok(Math.abs(Number(await B.textContent('#score')) - a.score) <= 1, 'watched score ' + (await B.textContent('#score')) + ' vs ' + a.score);
      ok((await B.textContent('#watchName')) === 'Alex' && (await B.isVisible('#raceBoard')), 'watch bar and live board');
      ok((await B.evaluate(() => FlappyLab.save().stats.runs)) === 1, 'watching is not a flight');
      // back to the room, and in again
      await B.click('#watchExit');
      await B.waitForSelector('#raceWatch:not([hidden])', { timeout: 4000 });
      await B.click('#raceWatch');
      await B.waitForFunction(() => FlappyLab.mode() === 'watch', null, { timeout: 4000 });
    });
    await check('arriving late: the room shows the race in progress and offers to watch it', async () => {
      C = await openP('C');
      await C.click('#raceBtn'); await C.fill('#raceNick', 'Cal');
      await C.fill('#raceCode', await A.evaluate(() => FlappyLab.race().code)); await C.click('#raceJoin');
      await C.waitForSelector('#raceWatch:not([hidden])', { timeout: 6000 });
      ok((await C.textContent('#racePlayers')).includes('flying'), await C.textContent('#racePlayers'));
      ok(await C.isVisible('#raceJoinNow'), 'can still jump in');
      await C.click('#raceWatch');
      await C.waitForFunction(() => FlappyLab.mode() === 'watch' && FlappyLab.race().watching.follow === 'Alex', null, { timeout: 5000 });
      await C.waitForTimeout(1000);
      const w = await C.evaluate(() => FlappyLab.race().watching), at = await A.evaluate(() => FlappyLab.live().tick);
      ok(Math.abs(at - w.tick) < 45, 'late watcher out of step: ' + at + ' vs ' + w.tick);
    });
    await check('last flier out -> racers and watchers all see the same winner', async () => {
      await A.waitForFunction((k) => FlappyLab.live().score >= k + 1, bScore, { timeout: 60000 });
      await A.evaluate(() => FlappyLab.autopilot(false));
      await A.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      await A.waitForFunction(() => FlappyLab.race().finished, null, { timeout: 5000 });
      await B.waitForFunction(() => FlappyLab.race().finished, null, { timeout: 5000 });
      await A.waitForSelector('#raceStatus', { timeout: 4000 });
      ok((await A.textContent('#raceStatus')).includes('You won'), await A.textContent('#raceStatus'));
      for (const [who, pg] of [['B', B], ['C', C]]) {
        await pg.waitForFunction(() => FlappyLab.mode() !== 'watch' && !document.getElementById('sheet').hidden, null, { timeout: 8000 });
        ok((await pg.textContent('#raceStatus')).includes('Alex wins'), who + ': ' + (await pg.textContent('#raceStatus')));
      }
      ok(await A.isVisible('#raceStart') && (await A.textContent('#raceStart')).includes('Rematch'), 'host can rematch');
    });
    await check('race flights count as flights', async () => ok((await A.evaluate(() => FlappyLab.save().stats.runs)) >= 1));
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  console.log('\nRace without sign-in (public server, two separate browsers)');
  let broker = null;
  try { broker = await require('./mqtt-broker').startBroker(); } catch (e) { console.log('  (skipped: run npm install for the local test broker)'); }
  if (broker) {
    const errors = [];
    const device = async (who, dev, urls, o = {}) => {
      const ctx = await browser.newContext(dev);
      await ctx.addInitScript((u) => { window.FLAPPY_MQTT_URLS = u; }, urls || [broker.url]);
      if (o.nick) await ctx.addInitScript((n) => { localStorage.setItem('flappy-fellas-nick', n); }, o.nick);
      await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
      await ctx.route('**/npm/mqtt@*/dist/mqtt.min.js', async (r) => {
        if (o.slow) await new Promise((res) => setTimeout(res, o.slow)); // a slow network: the server takes a while to answer
        r.fulfill({ path: path.join(ROOT, 'node_modules/mqtt/dist/mqtt.min.js'), contentType: 'text/javascript' });
      });
      const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(who + ': ' + e.message));
      await p.goto(url + (o.hash || '')); await p.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
      return { ctx, p };
    };
    const a = await device('A', devices['iPhone 13']), b = await device('B', devices['Pixel 7']);
    const A = a.p, B = b.p;
    await check('no sign-in: connects, creates a room, a friend joins by code (rooms are not listed publicly)', async () => {
      await A.click('#raceBtn');
      await A.waitForFunction(() => FlappyLab.race().avail === true, null, { timeout: 10000 });
      await A.fill('#raceNick', 'Alex'); await A.click('#raceCreate');
      await A.waitForFunction(() => FlappyLab.race().code, null, { timeout: 5000 });
      const code = await A.evaluate(() => FlappyLab.race().code);
      ok(/^camp-\d{5}$/.test(code), code);
      await B.click('#raceBtn');
      await B.waitForFunction(() => FlappyLab.race().avail === true, null, { timeout: 10000 });
      ok(!(await B.isVisible('#raceOpenWrap')), 'no public open-races list');
      // typing just the number must find camp-NNNNN (it used to open a separate, empty room)
      await B.fill('#raceNick', 'Sam'); await B.fill('#raceCode', code.replace('camp-', '')); await B.click('#raceJoin');
      await A.waitForFunction(() => FlappyLab.race().players.length === 2, null, { timeout: 8000 });
      await B.waitForFunction(() => FlappyLab.race().players.length === 2, null, { timeout: 8000 });
    });
    await check('race: same course on both, live board, same winner, separate saves', async () => {
      await B.waitForTimeout(1700);
      await A.click('#raceStart');
      await A.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 8000 });
      await B.waitForFunction(() => FlappyLab.mode() === 'play', null, { timeout: 8000 });
      await A.waitForFunction(() => FlappyLab.live().tick >= 3); await B.waitForFunction(() => FlappyLab.live().tick >= 3);
      const ga = await A.evaluate(() => FlappyLab.live().nextPipe.gapTop), gb = await B.evaluate(() => FlappyLab.live().nextPipe.gapTop);
      ok(ga === gb, ga + ' vs ' + gb);
      await A.evaluate(() => FlappyLab.autopilot(true)); await B.evaluate(() => FlappyLab.autopilot(true));
      await A.waitForTimeout(2500);
      ok((await A.textContent('#raceBoard')).includes('Sam'), 'board shows the friend');
      await B.evaluate(() => FlappyLab.autopilot(false));
      await B.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      const bs = await B.evaluate(() => FlappyLab.live().score);
      await B.waitForFunction(() => FlappyLab.mode() === 'watch' && FlappyLab.race().watching.follow === 'Alex', null, { timeout: 6000 }); // spectating over the public relay too
      await A.waitForFunction((k) => FlappyLab.live().score >= k + 1, bs, { timeout: 60000 });
      await A.evaluate(() => FlappyLab.autopilot(false));
      await A.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      await A.waitForFunction(() => FlappyLab.race().finished, null, { timeout: 8000 });
      await B.waitForFunction(() => FlappyLab.race().finished, null, { timeout: 8000 });
      await A.waitForSelector('#raceStatus', { timeout: 4000 }); await B.waitForSelector('#raceStatus', { timeout: 4000 });
      ok((await A.textContent('#raceStatus')).includes('You won'), await A.textContent('#raceStatus'));
      ok((await B.textContent('#raceStatus')).includes('Alex wins'), await B.textContent('#raceStatus'));
      ok((await A.evaluate(() => FlappyLab.save().stats.runs)) === 1 && (await B.evaluate(() => FlappyLab.save().stats.runs)) === 1, 'each device saved its own flight');
    });
    await check('leaving the room tells the other player', async () => {
      await B.click('#raceLeave');
      await A.waitForFunction(() => FlappyLab.race().players.length === 1, null, { timeout: 8000 });
    });
    await check('joining a code nobody is in says so (instead of looking like a new race)', async () => {
      await B.fill('#raceCode', '99999'); await B.click('#raceJoin');
      await B.waitForFunction(() => document.getElementById('raceStatus').textContent.includes('Looking for room camp-99999'), null, { timeout: 3000 });
      await B.waitForFunction(() => document.getElementById('raceStatus').textContent.includes('Nobody is in camp-99999'), null, { timeout: 8000 });
      await B.click('#raceLeave');
    });
    await check('a 4-digit code (made in the claude.ai copy) explains itself instead of opening an empty room', async () => {
      await B.fill('#raceCode', 'camp-9857'); await B.click('#raceJoin');
      await B.waitForSelector('#raceNote:not([hidden])', { timeout: 3000 });
      const t = await B.textContent('#raceNote');
      ok(t.includes('camp-9857') && t.includes('claude.ai') && t.includes('pixelgravity79.github.io/boom-2'), t);
      ok(!(await B.evaluate(() => FlappyLab.race().code)), 'stayed in the lobby');
    });
    await check('the room shows where friends join, and Copy invite link copies a link into this room', async () => {
      const code = await A.evaluate(() => FlappyLab.race().code);
      ok(code, 'host still in the room');
      const how = await A.textContent('#raceHow');
      ok(how.includes('pixelgravity79.github.io/boom-2') && how.includes(code.slice(5)), how);
      await a.ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
      await A.evaluate(() => { try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) { /* fine */ } });
      await A.click('#raceInvite');
      await A.waitForFunction(() => document.querySelector('#raceInvite span').textContent === 'Link copied!', null, { timeout: 3000 });
      const link = await A.evaluate(() => navigator.clipboard.readText());
      ok(link === url + '#race=' + code, link);
    });
    await check('invite link with a saved name: opens straight into the room (no code to type)', async () => {
      const code = await A.evaluate(() => FlappyLab.race().code);
      const f = await device('F', devices['Pixel 7'], null, { hash: '#race=' + code, nick: 'Fin' });
      await f.p.waitForFunction((c) => FlappyLab.race().code === c && FlappyLab.race().players.length === 2, code, { timeout: 10000 });
      await A.waitForFunction(() => FlappyLab.race().players.some((p) => p.nick === 'Fin'), null, { timeout: 8000 });
      ok(!(await f.p.evaluate(() => location.hash)), 'invite removed from the address once joined');
      await f.p.click('#raceLeave'); await f.ctx.close();
      await A.waitForFunction(() => FlappyLab.race().players.length === 1, null, { timeout: 8000 });
    });
    await check('invite link without a name: Race opens with the code filled in, then name + Join', async () => {
      const code = await A.evaluate(() => FlappyLab.race().code);
      const g = await device('G', devices['iPhone 13'], null, { hash: '#race=' + code.slice(5) });
      await g.p.waitForSelector('#raceCode', { timeout: 5000 });
      ok((await g.p.inputValue('#raceCode')) === code, await g.p.inputValue('#raceCode'));
      await g.p.waitForFunction(() => document.getElementById('raceNote').textContent.includes('invited'), null, { timeout: 8000 });
      await g.p.fill('#raceNick', 'Gus'); await g.p.click('#raceJoin');
      await A.waitForFunction(() => FlappyLab.race().players.some((p) => p.nick === 'Gus'), null, { timeout: 8000 });
      await g.p.click('#raceLeave'); await g.ctx.close();
      await A.waitForFunction(() => FlappyLab.race().players.length === 1, null, { timeout: 8000 });
    });
    await check('Join tapped while the server is still connecting: waits, then joins (it used to do nothing)', async () => {
      const code = await A.evaluate(() => FlappyLab.race().code);
      const e = await device('E', devices['Pixel 7'], null, { slow: 2500 });
      await e.p.click('#raceBtn');
      await e.p.fill('#raceNick', 'Eve'); await e.p.fill('#raceCode', code); await e.p.click('#raceJoin');
      const t = await e.p.textContent('#raceNote');
      ok(t.includes('Connecting') && t.includes('join ' + code), t);
      await e.p.waitForFunction((c) => FlappyLab.race().code === c && FlappyLab.race().players.length === 2, code, { timeout: 15000 });
      await A.waitForFunction(() => FlappyLab.race().players.some((p) => p.nick === 'Eve' && p.v === 3), null, { timeout: 8000 });
      await e.p.click('#raceLeave'); await e.ctx.close();
    });
    await check('a player on an older version shows up as needing a reload', async () => {
      await A.evaluate(() => FlappyLab.race()); // host room still open
      const code = await A.evaluate(() => FlappyLab.race().code);
      const old = await device('O', devices['Pixel 7']);
      // pretend to be a pre-version game: same messages, no v field
      await old.p.evaluate(async (c) => {
        const m = window.mqtt || (await new Promise((r) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/mqtt@5.16.1/dist/mqtt.min.js'; sc.onload = () => r(window.mqtt); document.head.append(sc); }));
        const cl = m.connect(window.FLAPPY_MQTT_URLS[0]);
        await new Promise((r) => cl.on('connect', r));
        const msg = JSON.stringify({ p: 'oldie123', t: 'hello', s: { ff: 1, nick: 'Olly', ch: 'razz', j: Date.now() + 1e9, st: 'wait', rid: null, d: 0, y: 300, sc: 0, race: null } });
        cl.publish('flappyfellas-q7x2/v1/race-' + c, msg);
        window.__old = setInterval(() => cl.publish('flappyfellas-q7x2/v1/race-' + c, msg.replace('"hello"', '"pres"')), 2000);
      }, code);
      await A.waitForFunction(() => document.getElementById('racePlayers').textContent.includes('Olly'), null, { timeout: 8000 });
      ok((await A.textContent('#racePlayers')).includes('old version'), await A.textContent('#racePlayers'));
      ok(!(await A.isVisible('#raceUpd')), 'the newer game itself is not told to update');
      await old.ctx.close();
    });
    // one phone reaches both brokers, the other only the second: they must still meet
    const broker2 = await require('./mqtt-broker').startBroker();
    const c = await device('C', devices['iPhone 13'], [broker.url, broker2.url]), d = await device('D', devices['Pixel 7'], [broker2.url]);
    await check('players on different public servers still meet (shared second server)', async () => {
      await c.p.click('#raceBtn'); await c.p.waitForFunction(() => FlappyLab.race().avail === true, null, { timeout: 10000 });
      await c.p.fill('#raceNick', 'Cat'); await c.p.click('#raceCreate');
      await c.p.waitForFunction(() => FlappyLab.race().code, null, { timeout: 5000 });
      const code = await c.p.evaluate(() => FlappyLab.race().code);
      await d.p.click('#raceBtn'); await d.p.waitForFunction(() => FlappyLab.race().avail === true, null, { timeout: 10000 });
      await d.p.fill('#raceNick', 'Dee'); await d.p.fill('#raceCode', code); await d.p.click('#raceJoin');
      await c.p.waitForFunction(() => FlappyLab.race().players.length === 2, null, { timeout: 8000 });
      await d.p.waitForFunction(() => FlappyLab.race().players.length === 2, null, { timeout: 8000 });
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await a.ctx.close(); await b.ctx.close(); await c.ctx.close(); await d.ctx.close(); await broker.close(); await broker2.close();
  }

  console.log('\nUpdates (a tab still running an old copy)');
  {
    await check('up to date: no update prompt, and the address is left alone', async () => {
      const g = await openGame(browser, url, devices['iPhone 13']);
      await g.page.waitForTimeout(900);
      ok(!(await g.page.isVisible('#updateBtn')), 'no prompt');
      ok(g.page.url() === url, g.page.url());
      ok(g.errors.length === 0, g.errors.join(' | '));
      await g.ctx.close();
    });
    await check('old copy just opened: swaps itself for the new version once, then offers a button (never loops)', async () => {
      const ctx = await browser.newContext(devices['Pixel 7']);
      await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
      await ctx.route('**/npm/mqtt@*/dist/mqtt.min.js', (r) => r.abort());
      await ctx.route('**/version.json*', (r) => r.fulfill({ contentType: 'application/json', body: '{"build":"0123456789"}' }));
      const page = await ctx.newPage();
      const loads = []; // page requests (the game tidies ?v= from the address before 'load' fires)
      page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.push(r.url()); });
      await page.goto(url);
      // first check: reload to ?v=0123456789. The page served is still the old build here, so the second check offers a button
      await page.waitForSelector('#updateBtn:not([hidden])', { timeout: 10000 });
      ok(loads.length === 2 && loads[1].includes('?v=0123456789'), loads.join(' , '));
      ok(!page.url().includes('?v='), 'address tidied: ' + page.url());
      await page.waitForTimeout(1500);
      ok(loads.length === 2, 'reloaded again: ' + loads.join(' , '));
      await page.click('#raceBtn');
      await page.waitForSelector('#raceUpd:not([hidden])', { timeout: 5000 });
      await Promise.all([page.waitForEvent('load'), page.click('#raceUpdate')]);
      await page.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
      ok(loads.length === 3 && loads[2].includes('?v=0123456789'), 'Update button reloads: ' + loads.join(' , '));
      await ctx.close();
    });
  }

  console.log('\nSecret flier');
  {
    const seed = () => { if (sessionStorage.getItem('x')) return; sessionStorage.setItem('x', 1);
      const ach = {}; for (const id of ['liftoff', 'gravity', 'ten', 'twentyfive', 'night', 'fifty', 'hundred', 'legend', 'bullseye', 'shave', 'bubble', 'sweet', 'ceiling', 'marathon', 'soclose', 'persist', 'frequent', 'crew', 'daily', 'ghost', 'shopper']) ach[id] = 1;
      localStorage.setItem('flappy-fellas-save-v2', JSON.stringify({ best: 210, unlocked: ['razz', 'critic', 'roadtrip', 'chill', 'legend', 'pompom', 'fairway'], seen: ['razz', 'critic', 'roadtrip', 'chill', 'legend', 'pompom', 'fairway'], achievements: ach, stats: { runs: 120, pokes: 9 } })); };
    const { ctx, page, errors } = await openGame(browser, url, devices['iPhone 13'], seed);
    await check('21/22 badges: the title teases the secret flier', async () => {
      ok((await page.textContent('#teaserName')).includes('Secret'), await page.textContent('#teaserName'));
      ok((await page.textContent('#teaserReq')).includes('21/22'), await page.textContent('#teaserReq'));
    });
    await check('earning the last badge (a poke) reveals the Camp Director, who can fly', async () => {
      await page.locator('#pokeZone').dispatchEvent('pointerdown');
      await page.waitForSelector('#reveal:not([hidden])', { timeout: 5000 });
      ok((await page.textContent('#revealKicker')).includes('Secret'), await page.textContent('#revealKicker'));
      await page.locator('#reveal').click({ position: { x: 20, y: 20 } });
      await page.waitForSelector('#revealBtns:not([hidden])', { timeout: 3000 });
      ok((await page.textContent('#revealText h3')) === 'Camp Director', await page.textContent('#revealText h3'));
      await page.click('#revealUse');
      const s = await page.evaluate(() => FlappyLab.save());
      ok(s.selected === 'director' && s.unlocked.includes('director') && Object.keys(s.achievements).length === 22, JSON.stringify({ sel: s.selected }));
      await page.click('#playBtn', { force: true });
      await tapStage(page);
      ok((await page.evaluate(() => FlappyLab.live().character)) === 'director', 'flying as the director');
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  console.log('\nMarshmallow shop');
  {
    const { ctx, page, errors } = await openGame(browser, url, devices['Pixel 7'], () => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('flappy-fellas-save-v2', JSON.stringify({ best: 12, stats: { runs: 9, mallows: 41 } })); } });
    await check('bank shows on the title screen', async () => ok((await page.textContent('#titleMallows')) === '41', await page.textContent('#titleMallows')));
    await check('buy Pom-Pom Pilot (tap twice), reveal plays, bank drops to 11', async () => {
      await page.click('#charsBtn');
      await page.click('[data-buy="pompom"]');
      ok((await page.textContent('[data-buy="pompom"]')).includes('Tap again'), 'asks to confirm');
      await page.click('[data-buy="pompom"]');
      await page.waitForSelector('#reveal:not([hidden])', { timeout: 3000 });
      ok((await page.textContent('#revealKicker')).includes('purchased'), 'purchase kicker');
      await page.locator('#reveal').click({ position: { x: 20, y: 20 } });
      await page.waitForSelector('#revealBtns:not([hidden])', { timeout: 3000 });
      ok((await page.textContent('#revealText h3')) === 'Pom-Pom Pilot', 'name');
      await page.click('#revealUse');
      const s = await page.evaluate(() => FlappyLab.save());
      ok(s.selected === 'pompom' && s.unlocked.includes('pompom') && s.spent === 30 && !!s.achievements.shopper, JSON.stringify({ sel: s.selected, spent: s.spent }));
      ok((await page.textContent('#titleMallows')) === '11', 'bank ' + (await page.textContent('#titleMallows')));
    });
    await check('Fairway Flier is not affordable yet and says how many more', async () => {
      await page.click('#charsBtn');
      const t = await page.textContent('#sheetBody .btn.buy[disabled]');
      ok(/Need 19 more/.test(t), t);
      await page.click('#sheetClose');
    });
    await check('the purchase survives a reload and the new flier can fly', async () => {
      await page.reload();
      await page.waitForFunction(() => window.FlappyLab && FlappyLab.mode() === 'title');
      ok((await page.evaluate(() => FlappyLab.save().selected)) === 'pompom', 'still selected');
      await page.click('#playBtn', { force: true });
      await tapStage(page);
      ok((await page.evaluate(() => FlappyLab.live().character)) === 'pompom', 'flying as pompom');
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }
  for (const [name, device, expectRotate] of [['iPhone SE', devices['iPhone SE'], false], ['iPad Mini', devices['iPad Mini'], false], ['Phone landscape', devices['iPhone 13 landscape'], true], ['Desktop 1440x900', { viewport: { width: 1440, height: 900 } }, false]]) {
    const { ctx, page, errors } = await openGame(browser, url, device);
    await check(name + ': layout fits, ' + (expectRotate ? 'asks to rotate' : 'all controls on screen'), async () => {
      const vis = await page.evaluate(() => getComputedStyle(document.querySelector('.rotate')).display !== 'none');
      ok(vis === expectRotate, 'rotate overlay ' + vis);
      if (!expectRotate) {
        const st = await page.locator('#stage').boundingBox();
        for (const sel of ['#playBtn', '#settingsBtn', '#dailyBtn']) { const b = await page.locator(sel).boundingBox(); ok(b.y >= st.y - 1 && b.y + b.height <= st.y + st.height + 1, sel + ' off screen'); }
      }
      ok(errors.length === 0, errors.join(' | '));
    });
    await ctx.close();
  }

  console.log('\nSmoothness');
  {
    const { ctx, page, errors } = await openGame(browser, url, devices['Pixel 7']);
    await check('pipes, ground and background move together at any frame rate (no stutter between steps)', async () => {
      await page.click('#playBtn', { force: true }); await tapStage(page);
      await page.evaluate(() => FlappyLab.autopilot(true));
      await page.waitForFunction(() => FlappyLab.live().score >= 2, null, { timeout: 30000 });
      // timeScale < 1 puts frames between the 60 Hz steps, like a 120 Hz screen (0.5) or uneven timing (0.73)
      for (const ts of [0.5, 0.73, 1]) {
        const rows = await page.evaluate((k) => new Promise((res) => {
          FlappyLab.timeScale(k); const out = []; let n = 0;
          const f = () => { out.push(FlappyLab.lastFrame()); if (++n < 90) requestAnimationFrame(f); else { FlappyLab.timeScale(1); res(out); } };
          requestAnimationFrame(() => requestAnimationFrame(f));
        }), ts);
        let worst = 0, moved = 0;
        for (let i = 1; i < rows.length; i++) if (rows[i].id === rows[i - 1].id && rows[i].pipe !== null) { worst = Math.max(worst, Math.abs(rows[i].pipe + rows[i].bg - rows[i - 1].pipe - rows[i - 1].bg)); moved++; }
        ok(moved > 40 && worst < 0.01, 'timeScale ' + ts + ': ground and pipes drift apart by ' + worst.toFixed(3) + ' per frame');
      }
      ok(errors.length === 0, errors.join(' | '));
    });
    await ctx.close();
  }

  console.log('\nSmallest phone (320x568)');
  {
    const seed = () => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', 1);
      localStorage.setItem('flappy-fellas-save-v2', JSON.stringify({ best: 57, unlocked: ['razz', 'critic'], seen: ['razz'], pendingReveal: ['critic'], selected: 'razz', stats: { runs: 41, mallows: 26, totalScore: 900 }, bestByChar: { razz: 57 } })); };
    const { ctx, page, errors } = await openGame(browser, url, devices['iPhone SE'], seed);
    const vh = page.viewportSize().height;
    await check('unlock ceremony fits: both buttons on screen', async () => {
      await page.waitForSelector('#reveal:not([hidden])', { timeout: 5000 });
      await page.mouse.click(160, 300);
      await page.waitForSelector('#revealLater:visible', { timeout: 6000 });
      await page.waitForTimeout(600);
      for (const sel of ['#revealUse', '#revealLater']) { const b = await page.locator(sel).boundingBox(); ok(b && b.y >= 0 && b.y + b.height <= vh, sel + ' off screen: ' + JSON.stringify(b)); }
      await page.click('#revealLater');
      await page.waitForSelector('#reveal', { state: 'hidden', timeout: 5000 });
    });
    await check('race buttons and code box fit on one line', async () => {
      await ctx.route('**/npm/mqtt@*/dist/mqtt.min.js', (r) => r.abort());
      await page.click('#raceBtn');
      await page.waitForSelector('#raceRetry:not([hidden])', { timeout: 8000 }); // no server in this check: only the layout matters
      await page.evaluate(() => { document.getElementById('raceOut').hidden = false; });
      const h = (await page.locator('#raceCreate').boundingBox()).height;
      ok(h < 72, 'Start a race room wraps: ' + h + 'px tall');
      const fits = await page.evaluate(() => { const i = document.getElementById('raceCode'), c = document.createElement('canvas').getContext('2d'), cs = getComputedStyle(i);
        c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; return c.measureText(i.placeholder).width <= i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 1; });
      ok(fits, 'placeholder cut off');
      await page.click('#sheetClose');
    });
    await check('game over: the flier sits between the tip and the speech bubble, overlapping neither', async () => {
      await page.click('#playBtn', { force: true }); await tapStage(page);
      await page.waitForFunction(() => FlappyLab.mode() === 'over', null, { timeout: 15000 });
      await page.waitForTimeout(900);
      const r = await page.evaluate(() => { const st = document.getElementById('stage').getBoundingClientRect(), tip = document.getElementById('overTip'), q = document.querySelector('.bubble-quip');
        return { f: FlappyLab.overFlier(), tipBottom: tip.getBoundingClientRect().bottom - st.top, tipShown: getComputedStyle(tip).visibility !== 'hidden', bubbleTop: q.offsetTop }; });
      ok(!r.tipShown || r.tipBottom <= r.f.top + 1, 'tip overlaps the flier: ' + JSON.stringify(r));
      ok(r.f.bottom <= r.bubbleTop + 12, 'flier overlaps the bubble: ' + JSON.stringify(r));
      ok(r.f.scale >= 0.5, 'flier too small: ' + r.f.scale);
    });
    await check('no script errors', async () => ok(errors.length === 0, errors.join(' | ')));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
