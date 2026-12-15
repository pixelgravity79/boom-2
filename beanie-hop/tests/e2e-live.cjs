// The online version (dist/live.html) in a real browser, against a stand-in for its race server
// (tests/race-server-mock.cjs): Quick Race and rooms between separate browser profiles acting as separate devices,
// race rules, a dropped connection, the #versus link and the no-WebGL2 renderer.
// Run: node build.js && node tests/e2e-live.cjs        (SHOTS=dir saves screenshots)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { startMockServer } = require('./race-server-mock.cjs');

let pass = 0, fail = 0;
const check = async (name, fn) => { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message).split('\n')[0]); } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const shots = process.env.SHOTS;

(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dist', 'live.html'), 'utf8');
  assert(html.includes('<html lang="en" data-live>'), 'dist/live.html is not the online version');
  const srv = await startMockServer({ html });
  const url = srv.url + '?low';   // lowest quality: two game tabs share one software GPU here
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const phone = { viewport: { width: 390, height: 720 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
  const errors = [];
  const open = async (name, opts = {}) => {
    const ctx = await browser.newContext(phone);   // a separate profile: a separate device
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    if (opts.noWebGL) {
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest); };
      });
    }
    await page.goto(opts.hash ? url + opts.hash : url);
    await page.waitForFunction(() => window.BeanieHop && (BeanieHop.mode === 'title' || BeanieHop.mode === 'versus'), null, { timeout: 30000 });
    return page;
  };
  const toVersus = async (p, nick) => { await p.click('#versus-btn'); await p.waitForSelector('#versus:not(.hidden)'); await p.fill('#vs-nick', nick); };
  const die = async (p) => { await p.evaluate(() => BeanieHop.die()); await p.waitForFunction(() => BeanieHop.mode === 'over', null, { timeout: 30000 }); };
  const mode = (p) => p.evaluate(() => BeanieHop.mode);

  console.log('menu');
  const a = await open('Ann'), b = await open('Ben');
  await check('Versus offers Quick Race and rooms (no PLAY LIVE ONLINE link here)', async () => {
    await toVersus(a, 'Ann');
    assert(await a.isVisible('#vs-quick') && !(await a.isVisible('#vs-online')) && await a.isVisible('#vs-create'), 'menu');
    if (shots) await a.screenshot({ path: shots + '/live-versus.png' });
  });

  console.log('quick race');
  await check('two players searching are matched and count down together on the same course', async () => {
    await a.click('#vs-quick');
    await a.waitForSelector('#lobby:not(.hidden)');
    assert((await a.textContent('#lobby-title')) === 'QUICK RACE' && await a.isVisible('#match-progress'), 'searching screen');
    assert(!(await a.isVisible('#lobby-copy')) && (await a.textContent('#lobby-leave')) === 'CANCEL SEARCH', 'search controls');
    if (shots) await a.screenshot({ path: shots + '/live-searching.png' });
    await toVersus(b, 'Ben');
    await b.click('#vs-quick');
    const [ta, tb] = await Promise.all([a, b].map((p) => p.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 30000 }).then(() => Date.now())));
    assert(Math.abs(ta - tb) < 1500, `GO was ${Math.abs(ta - tb)} ms apart`);
    assert((await a.evaluate(() => BeanieHop.game.seed)) === (await b.evaluate(() => BeanieHop.game.seed)), 'different courses');
    assert((await a.textContent('#vs-chip')) === 'QUICK RACE', 'chip');
  });
  await check('race rules: no fast-forward, no autopilot, the dog comes for anyone standing still', async () => {
    await a.evaluate(() => { BeanieHop.timeScale(8); BeanieHop.autopilot(true); });
    const t0 = await a.evaluate(() => BeanieHop.game.t);
    await a.waitForTimeout(1000);
    const t1 = await a.evaluate(() => BeanieHop.game.t);
    assert(t1 - t0 < 1.3, 'fast-forward worked in a race: ' + (t1 - t0).toFixed(2));
    assert((await a.evaluate(() => BeanieHop.game.p.r)) === 0, 'autopilot moved the chicken in a race');
    assert((await a.evaluate(() => BeanieHop.game.state)) === 'playing', 'the race clock should run from GO');
    await a.evaluate(() => { BeanieHop.timeScale(1); BeanieHop.autopilot(false); });
  });
  await check('each sees the other as a ghost with a name tag; the board lists both', async () => {
    await a.waitForFunction(() => BeanieHop.renderer.ghosts && BeanieHop.renderer.ghosts.list.size === 1, null, { timeout: 8000 });
    await b.waitForFunction(() => BeanieHop.renderer.ghosts && BeanieHop.renderer.ghosts.list.size === 1, null, { timeout: 8000 });
    assert((await a.textContent('#ghost-tags')).includes('Ben') && (await b.textContent('#ghost-tags')).includes('Ann'), 'tags');
    await a.waitForFunction(() => document.querySelectorAll('#raceboard div').length === 2, null, { timeout: 8000 });
    if (shots) await a.screenshot({ path: shots + '/live-race.png' });
  });
  await check('results for both, then FIND NEXT RACE searches again and CANCEL SEARCH goes back to Versus', async () => {
    await die(b);
    await b.waitForSelector('#over-vs:not(.hidden)');
    assert((await mode(a)) === 'play', 'Ann was stopped too');
    await die(a);
    for (const p of [a, b]) await p.waitForFunction(() => /WIN|TIE/.test(document.querySelector('#over-vs .vs-head').textContent), null, { timeout: 10000 });
    assert((await a.textContent('#again-btn')) === 'FIND NEXT RACE' && (await a.textContent('#home-btn')) === 'LEAVE RACE', 'buttons');
    if (shots) await a.screenshot({ path: shots + '/live-results.png' });
    await a.click('#again-btn');
    await a.waitForSelector('#lobby:not(.hidden)');
    assert((await a.textContent('#lobby-status')).startsWith('Looking'), 'not searching again');
    await a.click('#lobby-leave');   // back to Versus, where the search started
    await a.waitForFunction(() => BeanieHop.mode === 'versus');
    await a.click('#vs-done'); await a.waitForFunction(() => BeanieHop.mode === 'title');
    await b.click('#home-btn');
    await b.waitForFunction(() => BeanieHop.mode === 'title');
  });

  console.log('rooms');
  let code = null;
  await check('make a room (code to copy), a friend joins with it, only the host can start', async () => {
    await toVersus(a, 'Ann');
    await a.click('#vs-create');
    await a.waitForFunction(() => /^[0-9A-Z]{5}$/.test(document.getElementById('lobby-code').textContent));
    code = await a.textContent('#lobby-code');
    assert(await a.isVisible('#lobby-copy') && (await a.textContent('#lobby-title')) === 'RACE ROOM', 'room screen');
    assert(await a.isDisabled('#lobby-start'), 'START RACE should wait for a friend');
    await toVersus(b, 'Ben');
    await b.fill('#vs-join-code', code.toLowerCase());
    await b.click('#vs-join');
    await b.waitForSelector('#lobby:not(.hidden)');
    await a.waitForFunction(() => document.querySelectorAll('#lobby-list .row-item').length === 2 && !document.getElementById('lobby-start').disabled, null, { timeout: 10000 });
    assert(!(await b.isVisible('#lobby-start')), 'a guest can start');
  });
  await check('the host starts; pause is a race menu and the race keeps going; results; NEXT RACE', async () => {
    await a.click('#lobby-start');
    await Promise.all([a, b].map((p) => p.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 30000 })));
    const t0 = await a.evaluate(() => BeanieHop.game.t);
    await a.click('#pause-btn');
    await a.waitForSelector('#pause:not(.hidden)');
    assert((await a.textContent('#pause h2')) === 'LEAVE RACE?' && (await a.textContent('#resume-btn')) === 'KEEP PLAYING', 'race menu');
    if (shots) await a.screenshot({ path: shots + '/live-race-menu.png' });
    await a.waitForTimeout(1200);
    assert((await a.evaluate(() => BeanieHop.game.t)) > t0 + 0.2, 'the race stopped behind the menu');
    await a.click('#resume-btn');
    await die(a); await die(b);
    await a.waitForFunction(() => /WIN|TIE/.test(document.querySelector('#over-vs .vs-head').textContent), null, { timeout: 10000 });
    await a.waitForFunction(() => !document.getElementById('again-btn').disabled, null, { timeout: 10000 });
    assert((await a.textContent('#again-btn')) === 'NEXT RACE' && !(await b.isVisible('#again-btn')), 'next race controls');
    await a.click('#again-btn');
    await Promise.all([a, b].map((p) => p.waitForFunction(() => BeanieHop.mode === 'countdown' || BeanieHop.mode === 'play', null, { timeout: 15000 })));
  });
  await check('a dropped connection while racing: reconnecting, then a solo run when it stays down', async () => {
    await a.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 20000 });
    await b.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 20000 });
    srv.block(true);
    await a.waitForFunction(() => document.getElementById('toast').textContent.startsWith('RECONNECTING'), null, { timeout: 15000 });
    await a.waitForFunction(() => document.getElementById('toast').textContent.startsWith('OFFLINE'), null, { timeout: 45000 });
    assert((await mode(a)) === 'play' && (await a.textContent('#vs-chip')) === '', 'should carry on alone: ' + await mode(a));
    srv.block(false);
    await die(a);
    assert(!(await a.isVisible('#over-vs')), 'a solo run has no race results');
    await a.click('#home-btn'); await a.waitForFunction(() => BeanieHop.mode === 'title');
    await b.waitForFunction(() => BeanieHop.mode === 'play' || BeanieHop.mode === 'over' || BeanieHop.mode === 'versus', null, { timeout: 5000 });
    if ((await mode(b)) === 'play') await die(b);
    await b.click('#home-btn').catch(() => {});
  });
  await check('out already when the connection drops: your results stay, with PLAY AGAIN and MENU', async () => {
    await toVersus(a, 'Ann'); await a.click('#vs-create');
    await a.waitForFunction(() => /^[0-9A-Z]{5}$/.test(document.getElementById('lobby-code').textContent));
    const c2 = await a.textContent('#lobby-code');
    await toVersus(b, 'Ben'); await b.fill('#vs-join-code', c2); await b.click('#vs-join');
    await a.waitForFunction(() => !document.getElementById('lobby-start').disabled, null, { timeout: 10000 });
    await a.click('#lobby-start');
    await Promise.all([a, b].map((p) => p.waitForFunction(() => BeanieHop.mode === 'play', null, { timeout: 30000 })));
    await die(a);
    await a.waitForSelector('#over-vs:not(.hidden)');
    srv.block(true);
    await a.waitForFunction(() => /Lost the race connection/.test(document.getElementById('over-vs').textContent), null, { timeout: 45000 });
    srv.block(false);
    assert((await mode(a)) === 'over' && (await a.textContent('#again-btn')) === 'PLAY AGAIN' && (await a.textContent('#home-btn')) === 'MENU', 'buttons');
    if (shots) await a.screenshot({ path: shots + '/live-lost.png' });
    await a.click('#home-btn'); await a.waitForFunction(() => BeanieHop.mode === 'title');
    if ((await mode(b)) === 'play') await die(b);
  });

  console.log('links and old devices');
  await check('the PLAY LIVE ONLINE link (#versus) opens straight into Versus', async () => {
    const p = await open('Link', { hash: '#versus' });
    assert((await mode(p)) === 'versus', 'mode ' + await mode(p));
    await p.context().close();
  });
  await check('without WebGL2 the software renderer draws the game and it plays', async () => {
    const p = await open('Old phone', { noWebGL: true });
    assert(await p.evaluate(() => BeanieHop.renderer.software === true), 'should be using the software renderer');
    await p.evaluate(() => { BeanieHop.play(); BeanieHop.autopilot(true); });
    await p.waitForTimeout(2500);
    assert((await p.evaluate(() => BeanieHop.game.score)) > 0, 'no progress');
    const lit = await p.evaluate(() => { const c = document.getElementById('gl'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; });
    assert(lit > 100, 'the screen is blank');
    if (shots) await p.screenshot({ path: shots + '/live-software.png' });
    await p.context().close();
  });
  await check('no page errors', async () => { assert(!errors.length, errors.join(' | ')); });

  await browser.close();
  await srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
