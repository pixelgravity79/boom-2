// Versus in a real browser: challenge codes, and a live race between two tabs acting as two devices (through a
// stand-in for the claude.ai room capability, tests/fake-room-browser.js). Run: node build.js && node tests/e2e-versus.cjs
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const check = async (name, fn) => { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message).split('\n')[0]); } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const shots = process.env.SHOTS;

(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dist', 'index.html'));
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); }).listen(0);
  const url = `http://127.0.0.1:${server.address().port}/?low`;   // lowest quality: two game tabs share one software GPU here
  const [vw, vh] = (process.env.VIEW || '390x720').split('x').map(Number);   // VIEW=375x667 for a small phone
  const phone = { viewport: { width: vw, height: vh }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-room-browser.js'), 'utf8');
  const errors = [];
  const open = async (ctx, withRoom) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    if (withRoom) await page.addInitScript(fake);
    await page.goto(url);
    await page.waitForFunction(() => window.BeanieHop && BeanieHop.mode === 'title', null, { timeout: 30000 });
    return page;
  };
  const die = async (page) => {   // hop once (the dog only chases after your first hop), then stand still at speed
    await page.evaluate(() => { BeanieHop.autopilot(false); BeanieHop.move('f'); });
    await page.waitForTimeout(400);
    await page.evaluate(() => { BeanieHop.autopilot(false); BeanieHop.timeScale(5); });
    await page.waitForFunction(() => BeanieHop.mode === 'over', null, { timeout: 30000 });
    await page.evaluate(() => BeanieHop.timeScale(1));
  };

  console.log('challenge codes (no live races here)');
  const solo = await browser.newContext(phone);
  const p1 = await open(solo, false);
  let shared = null, seed1 = null;
  await check('VERSUS explains live races need claude.ai and offers challenge codes', async () => {
    await p1.click('#versus-btn');
    await p1.waitForSelector('#versus:not(.hidden)');
    await p1.waitForFunction(() => !document.getElementById('vs-live-msg').classList.contains('hidden'));
    assert(await p1.isDisabled('#vs-create'), 'live race button should be off');
    assert(/claude\.ai/.test(await p1.textContent('#vs-live-msg')), 'no explanation');
  });
  await check('a wrong code is caught; typing in the name box does not move the chicken', async () => {
    await p1.fill('#vs-nick', 'Sam Wasd');
    await p1.fill('#vs-code', 'nope!');
    await p1.click('#vs-play');
    assert(await p1.isVisible('#vs-code-msg'), 'no error for a bad code');
    assert((await p1.evaluate(() => BeanieHop.mode)) === 'versus', 'left the menu');
  });
  await check('NEW COURSE plays a course; the game-over card gives a code with your score to send', async () => {
    await p1.click('#vs-new');
    await p1.waitForFunction(() => BeanieHop.mode === 'play');
    seed1 = await p1.evaluate(() => BeanieHop.game.seed);
    assert(/^COURSE [0-9A-Z]{5}$/.test(await p1.textContent('#vs-chip')), 'chip: ' + await p1.textContent('#vs-chip'));
    await p1.evaluate(() => BeanieHop.autopilot(true));
    await p1.waitForTimeout(2500);
    await die(p1);
    await p1.waitForSelector('#over-vs:not(.hidden)');
    shared = await p1.inputValue('#share-code');
    const score = await p1.evaluate(() => BeanieHop.game.score);
    assert(new RegExp('^[0-9A-Z]{5}' + (score ? '-' + score : '') + '$').test(shared), `share code ${shared} for score ${score}`);
    assert((await p1.textContent('#again-btn')) === 'TRY AGAIN', 'again button');
    if (shots) await p1.screenshot({ path: shots + '/vs-challenge-over.png' });
  });
  await check('TRY AGAIN replays the same course', async () => {
    await p1.click('#again-btn');
    await p1.waitForFunction(() => BeanieHop.mode === 'play');
    assert((await p1.evaluate(() => BeanieHop.game.seed)) === seed1, 'different course');
  });
  await check("a friend's device plays the code: same course, and the card says who won", async () => {
    await p1.close();
    const friend = await open(await browser.newContext(phone), false);
    await friend.click('#versus-btn');
    await friend.fill('#vs-code', ' ' + shared.toLowerCase() + ' ');
    await friend.click('#vs-play');
    await friend.waitForFunction(() => BeanieHop.mode === 'play');
    assert((await friend.evaluate(() => BeanieHop.game.seed)) === seed1, 'not the same course');
    await die(friend);
    await friend.waitForSelector('#over-vs:not(.hidden)');
    const head = await friend.textContent('#over-vs .vs-head');
    assert(/YOU WIN!|SO CLOSE!|TIE/.test(head), 'result: ' + head);
    await friend.close();
  });

  console.log('live race: two devices');
  const ctx = await browser.newContext(phone);
  const a = await open(ctx, true), b = await open(ctx, true);
  let code = null;
  await check('Ann starts a race and gets a code; Ben joins with it; both see both', async () => {
    await a.click('#versus-btn');
    await a.waitForFunction(() => !document.getElementById('vs-create').disabled);
    await a.fill('#vs-nick', 'Ann');
    await a.click('#vs-create');
    await a.waitForSelector('#lobby:not(.hidden)');
    code = (await a.textContent('#lobby-code')).trim();
    assert(/^[0-9A-Z]{5}$/.test(code), 'code ' + code);
    await b.click('#versus-btn');
    await b.waitForFunction(() => !document.getElementById('vs-create').disabled);
    await b.fill('#vs-nick', 'Ben');
    await b.fill('#vs-join-code', code.toLowerCase());
    await b.click('#vs-join');
    await b.waitForSelector('#lobby:not(.hidden)');
    for (const p of [a, b]) await p.waitForFunction(() => document.querySelectorAll('#lobby-list .row-item').length === 2, null, { timeout: 5000 });
    assert(await a.isVisible('#lobby-start') && !(await b.isVisible('#lobby-start')), 'only the host can start');
    assert(/Waiting for Ann/.test(await b.textContent('#lobby-status')), 'guest status: ' + await b.textContent('#lobby-status'));
    if (shots) await a.screenshot({ path: shots + '/vs-lobby.png' });
  });
  await check('the host starts: both count down and run the same course', async () => {
    await a.click('#lobby-start');
    for (const p of [a, b]) await p.waitForFunction(() => BeanieHop.mode === 'countdown', null, { timeout: 8000 });
    if (shots) await b.screenshot({ path: shots + '/vs-countdown.png' });
    for (const p of [a, b]) await p.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 20000 });
    const [sa, sb] = [await a.evaluate(() => BeanieHop.game.seed), await b.evaluate(() => BeanieHop.game.seed)];
    assert(sa === sb, `different courses ${sa} ${sb}`);
  });
  await check('each sees the other as a ghost chicken with a name tag, and the live board', async () => {
    for (const p of [a, b]) await p.evaluate(() => BeanieHop.autopilot(true));
    await a.waitForFunction(() => BeanieHop.renderer.ghosts && BeanieHop.renderer.ghosts.list.size === 1, null, { timeout: 5000 });
    await b.waitForFunction(() => BeanieHop.renderer.ghosts && BeanieHop.renderer.ghosts.list.size === 1, null, { timeout: 5000 });
    await a.waitForFunction(() => document.querySelectorAll('#raceboard div').length === 2, null, { timeout: 5000 });
    assert((await a.textContent('#ghost-tags')).includes('Ben') && (await b.textContent('#ghost-tags')).includes('Ann'), 'name tags');
    await a.waitForTimeout(2500);
    if (shots) await a.screenshot({ path: shots + '/vs-race.png' });
  });
  await check('when one is out the other keeps going; when both are out the winner is shown', async () => {
    await die(b);
    await b.waitForSelector('#over-vs:not(.hidden)');
    const st = await a.evaluate(() => ({ mode: BeanieHop.mode, score: BeanieHop.game.score }));
    assert(st.mode === 'play', 'Ann was stopped too: ' + JSON.stringify(st));
    assert(/STILL GOING/.test(await b.textContent('#over-vs .vs-head')), 'b: ' + await b.textContent('#over-vs .vs-head'));
    await die(a);
    await a.waitForSelector('#over-vs:not(.hidden)');
    for (const p of [a, b]) await p.waitForFunction(() => /WIN|TIE/.test(document.querySelector('#over-vs .vs-head').textContent), null, { timeout: 5000 });
    const [ha, hb] = [await a.textContent('#over-vs .vs-head'), await b.textContent('#over-vs .vs-head')];
    assert((ha === 'YOU WIN!') !== (hb === 'YOU WIN!') || /TIE/.test(ha), `winner shown on both: "${ha}" / "${hb}"`);
    assert(!(await a.isDisabled('#again-btn')) && (await a.textContent('#again-btn')) === 'NEXT RACE', 'host next race');
    assert(!(await b.isVisible('#again-btn')), 'guest cannot start');
    if (shots) await a.screenshot({ path: shots + '/vs-results.png' });
  });
  await check('NEXT RACE starts everyone on a new course; leaving takes you home and off the board', async () => {
    const before = await a.evaluate(() => BeanieHop.game.seed);
    await a.click('#again-btn');
    for (const p of [a, b]) await p.waitForFunction(() => BeanieHop.mode === 'countdown' || BeanieHop.mode === 'play', null, { timeout: 5000 });
    assert((await b.evaluate(() => BeanieHop.game.seed)) !== before, 'same course again');
    await b.evaluate(() => BeanieHop.autopilot(false));
    await b.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 20000 });
    await die(b);
    await b.click('#home-btn');
    await b.waitForFunction(() => BeanieHop.mode === 'title');
    await a.waitForFunction(() => !BeanieHop.renderer.ghosts || BeanieHop.renderer.ghosts.list.size === 0, null, { timeout: 5000 });
  });
  await check('no page errors', async () => { assert(!errors.length, errors.join(' | ')); });

  await browser.close();
  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
