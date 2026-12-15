// Browser tests against the built game (dist/index.html), on phone and desktop emulation.
// Run: node build.js && node tests/e2e.cjs            (uses the Playwright + Chromium installed on the machine)
const { chromium, devices } = require('playwright');
const path = require('path');

const fs = require('fs');
const os = require('os');
// `node tests/e2e.cjs artifact` tests dist/artifact.html wrapped the way claude.ai wraps a published page
let URL = 'file://' + path.resolve(__dirname, '../dist/index.html');
if (process.argv.includes('artifact')) {
  const inner = fs.readFileSync(path.resolve(__dirname, '../dist/artifact.html'), 'utf8');
  const wrapped = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
    '<style>:root{color-scheme:light;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>' +
    '</head><body>' + inner + '</body></html>';
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'beanie-art-')), 'index.html');
  fs.writeFileSync(f, wrapped);
  URL = 'file://' + f;
  console.log('testing the artifact variant (host-style wrapper)');
}
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let pass = 0, fail = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

async function check(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e.message).split('\n')[0]); }
}

const chickenOnScreen = (page) => page.evaluate(() => {
  const r = BeanieHop.renderer, v = r.chicken.root.position.clone();
  v.y += 0.6; v.project(r.camera);
  return { inside: Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95, x: v.x, y: v.y, visible: r.chicken.root.visible, sq: r.chicken.sq.v };
});

(async () => {
  const browser = await chromium.launch({ args: ARGS });
  const targets = [
    ['iPhone 13', { ...devices['iPhone 13'], deviceScaleFactor: 1 }],
    ['Pixel 7', { ...devices['Pixel 7'], deviceScaleFactor: 1 }],
    ['iPad Mini landscape', { ...devices['iPad Mini landscape'], deviceScaleFactor: 1 }],
    ['iPhone 13 landscape', { ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 }],
    ['Desktop 1280x720', { viewport: { width: 1280, height: 720 } }],
  ];
  for (const [label, opts] of targets) {
    console.log(label);
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(URL + '?seed=21');
    await page.waitForFunction(() => window.BeanieHop && BeanieHop.mode === 'title', null, { timeout: 15000 });
    await page.waitForTimeout(800);

    await check('title screen shows the chicken', async () => {
      const c = await chickenOnScreen(page);
      assert(c.inside && c.visible, JSON.stringify(c));
      assert(await page.isVisible('#title') && !(await page.isVisible('#hud')), 'title/hud visibility');
      const vp = page.viewportSize(), px = { x: (c.x + 1) / 2 * vp.width, y: (1 - c.y) / 2 * vp.height };
      for (const sel of ['#title .logo', '#title .title-bottom']) {   // standing in the open, not behind the logo or the buttons
        const b = await page.locator(sel).boundingBox();
        assert(!(px.x > b.x && px.x < b.x + b.width && px.y > b.y && px.y < b.y + b.height), `chicken at ${px.x.toFixed(0)},${px.y.toFixed(0)} is behind ${sel}`);
      }
    });
    if (label === 'iPhone 13') await check('the tab icon is the logo (a 32 px picture), with a home-screen icon too', async () => {
      const icons = await page.evaluate(async () => {
        const size = (href) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im.naturalWidth); im.onerror = () => ok(0); im.src = href; });
        const tab = document.querySelector('link[rel="icon"]'), home = document.querySelector('link[rel="apple-touch-icon"]');
        return { tab: tab && await size(tab.href), home: home && await size(home.href) };
      });
      assert(icons.tab === 32 && icons.home === 180, JSON.stringify(icons));
    });
    await check('a tap starts the game and hops forward', async () => {
      const box = await page.locator('#gl').boundingBox();
      if (opts.hasTouch) await page.touchscreen.tap(box.width / 2, box.height * 0.6);
      else await page.mouse.click(box.width / 2, box.height * 0.6);
      await page.waitForTimeout(500);
      const s = await page.evaluate(() => ({ mode: BeanieHop.mode, r: BeanieHop.game.p.r }));
      assert(s.mode === 'play' && s.r === 1, JSON.stringify(s));
    });
    await check('keyboard: arrows steer, down/space hop forward', async () => {
      await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
      const a = await page.evaluate(() => BeanieHop.game.p.x);
      await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(250);
      await page.keyboard.press('Space'); await page.waitForTimeout(250);
      const s = await page.evaluate(() => ({ x: BeanieHop.game.p.x, r: BeanieHop.game.p.r, mode: BeanieHop.mode }));
      assert(s.mode !== 'play' || (a === 1 && s.x === 0 && s.r === 2), JSON.stringify({ a, ...s }));
    });
    await check('swipe gesture steers (pointer drag)', async () => {
      if ((await page.evaluate(() => BeanieHop.mode)) !== 'play') return;
      const x0 = await page.evaluate(() => BeanieHop.game.p.x);
      const box = await page.locator('#gl').boundingBox();
      await page.mouse.move(box.width / 2, box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.width / 2 - 60, box.height / 2 + 4, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      const s = await page.evaluate(() => ({ x: BeanieHop.game.p.x, mode: BeanieHop.mode }));
      assert(s.mode !== 'play' || s.x === x0 - 1 || x0 - 1 < -4, JSON.stringify({ x0, ...s }));
    });
    await check('pause and resume freeze the game', async () => {
      if ((await page.evaluate(() => BeanieHop.mode)) !== 'play') return;
      await page.click('#pause-btn');
      const t0 = await page.evaluate(() => BeanieHop.game.t);
      await page.waitForTimeout(500);
      const t1 = await page.evaluate(() => BeanieHop.game.t);
      assert(t0 === t1 && (await page.isVisible('#pause')), 'time moved while paused');
      await page.click('#resume-btn');
      await page.waitForTimeout(300);
      assert((await page.evaluate(() => BeanieHop.mode)) === 'play', 'not resumed');
    });
    await check('autopilot plays 6 s: chicken stays on screen and the score climbs', async () => {
      if ((await page.evaluate(() => BeanieHop.mode)) !== 'play') { await page.evaluate(() => BeanieHop.restart(21)); }
      await page.evaluate(() => BeanieHop.autopilot(true));
      let worst = null;
      for (let i = 0; i < 6; i++) {
        await page.waitForTimeout(1000);
        const c = await chickenOnScreen(page);
        if ((await page.evaluate(() => BeanieHop.mode)) === 'play' && (!c.inside || !c.visible || c.sq < 0.5 || c.sq > 1.5)) worst = c;
      }
      await page.evaluate(() => BeanieHop.autopilot(false));
      const score = await page.evaluate(() => BeanieHop.game.score);
      assert(!worst, 'chicken lost: ' + JSON.stringify(worst));
      assert(score >= 8, 'score only ' + score);
    });
    await check('dying shows the game-over card, saves the best score, and PLAY AGAIN restarts', async () => {
      for (let i = 0; i < 80 && (await page.evaluate(() => BeanieHop.mode)) === 'play'; i++) { await page.evaluate(() => BeanieHop.move('f')); await page.waitForTimeout(120); }
      await page.waitForFunction(() => BeanieHop.mode === 'over', null, { timeout: 8000 });
      await page.waitForTimeout(600);
      assert(await page.isVisible('#over .card'), 'card not visible');
      const c = await chickenOnScreen(page);
      const card = await page.locator('#over .card').boundingBox();
      const vp = page.viewportSize();
      const again = await page.locator('#again-btn').boundingBox(), home = await page.locator('#home-btn').boundingBox();
      assert(card.y - 40 >= 0 && home.y + home.height <= vp.height && again.y >= 0, `the card doesn't fit: ${JSON.stringify({ card, vp })}`);
      const chickenY = (1 - c.y) / 2 * vp.height;
      const death = await page.evaluate(() => BeanieHop.game.death.kind);
      assert(death === 'eagle' || death === 'train' || death === 'splash' || death === 'swept' || chickenY < card.y, `card covers the chicken (${chickenY.toFixed(0)} vs ${card.y.toFixed(0)})`);
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('beanie-hop:v1')));
      const score = await page.evaluate(() => BeanieHop.game.score);
      assert(stored && stored.best >= score && stored.games >= 1, JSON.stringify(stored));
      await page.click('#again-btn');
      await page.waitForTimeout(400);
      const s = await page.evaluate(() => ({ mode: BeanieHop.mode, r: BeanieHop.game.p.r, score: BeanieHop.game.score }));
      assert(s.mode === 'play' && s.r === 0 && s.score === 0, JSON.stringify(s));
    });
    await check('standing still: the dog chases from behind (warning), then pounces', async () => {
      await page.evaluate(() => { BeanieHop.restart(21); BeanieHop.move('f'); BeanieHop.timeScale(6); });
      await page.waitForFunction(() => { const on = document.getElementById('vignette').classList.contains('danger') || BeanieHop.mode !== 'play'; if (on) BeanieHop.timeScale(1); return on; }, null, { timeout: 15000, polling: 'raf' });
      await page.waitForTimeout(300);
      const s = await page.evaluate(() => { const r = BeanieHop.renderer; return { mode: BeanieHop.mode, danger: document.getElementById('vignette').classList.contains('danger'), dog: r.dog.root.visible, dogZ: r.dog.root.position.z, chickenZ: r.chicken.root.position.z }; });
      assert(s.mode === 'play' && s.danger, 'no warning before: ' + JSON.stringify(s));
      assert(s.dog && s.dogZ < s.chickenZ, 'the dog should be chasing from behind: ' + JSON.stringify(s));
      await page.waitForFunction(() => BeanieHop.game.death, null, { timeout: 15000 });
      const d = await page.evaluate(() => ({ kind: BeanieHop.game.death.kind, danger: document.getElementById('vignette').classList.contains('danger') }));
      await page.evaluate(() => BeanieHop.timeScale(1));
      assert(d.kind === 'eagle' && !d.danger, JSON.stringify(d));
      await page.waitForFunction(() => BeanieHop.mode === 'over', null, { timeout: 8000 });
      const end = await page.evaluate(() => ({ title: document.getElementById('over-title').textContent, dog: BeanieHop.renderer.dog.root.visible, dz: BeanieHop.renderer.dog.root.position.z, cz: BeanieHop.renderer.chicken.root.position.z }));
      assert(end.title === 'POUNCED!' && end.dog && Math.abs(end.dz - end.cz) < 1, 'dog did not land on the chicken: ' + JSON.stringify(end));
    });
    await check('achievements: reaching row 10 and dying unlock them, the game-over card lists them', async () => {
      const s = await page.evaluate(() => BeanieHop.save());
      assert(s.best < 10 || s.achievements.row10, 'row10 not unlocked with best ' + s.best);
      const deaths = ['die_car', 'die_train', 'die_water', 'die_eagle'].filter((k) => s.achievements[k]);
      assert(deaths.length >= 1, 'no death achievement: ' + JSON.stringify(s.achievements));
    });
    await check('shop: buying takes two taps, spends corn, swaps the chicken and survives a reload', async () => {
      await page.evaluate(() => localStorage.setItem('beanie-hop:v1', JSON.stringify({ best: 5, corn: 120, totalCorn: 500, games: 3, achievements: { corn1: 1, corn100: 1 } })));
      await page.reload();
      await page.waitForFunction(() => window.BeanieHop && BeanieHop.mode === 'title', null, { timeout: 15000 });
      await page.click('#shop-btn');
      assert(await page.isVisible('#shop') && (await page.textContent('#shop-corn')) === '120', 'shop not open with 120 corn');
      assert(await page.isDisabled('#shop-beanie'), 'original should be WEARING');
      await page.click('#shop-redtee');
      assert((await page.textContent('#shop-redtee')).includes('TAP TO BUY'), 'no confirm step');
      assert((await page.evaluate(() => BeanieHop.save().corn)) === 120, 'spent on the first tap');
      await page.click('#shop-redtee');
      await page.waitForTimeout(300);
      let st = await page.evaluate(() => ({ save: BeanieHop.save(), char: BeanieHop.renderer.chicken.charId }));
      assert(st.save.owned.includes('redtee') && st.save.selected === 'redtee' && st.char === 'redtee', JSON.stringify(st));
      assert(st.save.corn === 120 - 50 + 5 && st.save.achievements.shopper, 'corn ' + st.save.corn + ' (expected 75 incl. New Look +5)');
      assert((await page.textContent('#shop-corn')) === String(st.save.corn), 'shop balance not refreshed');
      assert(await page.isDisabled('#shop-pompom') && (await page.textContent('#shop-list')).includes('Need 25 more corn'), 'Pom-Pom (100) should be locked at 75 corn');
      await page.click('#shop-done');
      await page.reload();
      await page.waitForFunction(() => window.BeanieHop && BeanieHop.mode === 'title', null, { timeout: 15000 });
      st = await page.evaluate(() => ({ save: BeanieHop.save(), char: BeanieHop.renderer.chicken.charId }));
      assert(st.char === 'redtee' && st.save.selected === 'redtee', 'selection lost on reload: ' + JSON.stringify(st));
      await page.click('#shop-btn');
      await page.click('#shop-beanie');
      st = await page.evaluate(() => BeanieHop.renderer.chicken.charId);
      assert(st === 'beanie', 'could not switch back: ' + st);
      await page.click('#shop-done');
    });
    await check('the secret character: a silhouette until every achievement is earned, then wearable', async () => {
      await page.click('#shop-btn');
      assert(await page.isDisabled('#shop-curls') && (await page.textContent('#shop-curls')) === 'SECRET', 'should be locked');
      assert(await page.locator('#shop-list img.secret').count() === 1, 'no silhouette');
      await page.click('#shop-done');
      await page.evaluate(() => { const s = BeanieHop.save(); localStorage.setItem('beanie-hop:v1', JSON.stringify({ ...s, achievements: Object.fromEntries(['row10','row25','row50','row100','row200','corn1','corn5run','corn100','logs10','pads5','rails10','speed30','dog_escape','die_car','die_train','die_water','die_eagle','games10','games50','shopper','flock'].map((k) => [k, 1])) })); });
      await page.reload();
      await page.waitForFunction(() => window.BeanieHop && BeanieHop.mode === 'title', null, { timeout: 15000 });
      assert((await page.evaluate(() => BeanieHop.save().owned)).includes('curls'), 'not unlocked by all achievements');
      await page.click('#shop-btn');
      await page.click('#shop-curls');
      const ch = await page.evaluate(() => BeanieHop.renderer.chicken.charId);
      assert(ch === 'curls', 'could not wear her: ' + ch);
      await page.click('#shop-beanie');
      await page.click('#shop-done');
    });
    await check('achievements screen lists every achievement with progress', async () => {
      await page.click('#trophy-btn');
      assert(await page.isVisible('#trophies'), 'not open');
      const n = await page.locator('#ach-list .row-item').count();
      const done = await page.locator('#ach-list .row-item.done').count();
      assert(n >= 18 && done >= 1, `rows ${n}, unlocked ${done}`);
      await page.keyboard.press('Escape');
      assert(await page.isVisible('#title'), 'Escape did not close');
    });
    await check('draw calls stay modest', async () => {
      const calls = await page.evaluate(() => BeanieHop.renderer.gl.info.render.calls);
      assert(calls < 400, 'draw calls ' + calls);
      console.log('       draw calls per frame: ' + calls);
    });
    await check('no page errors', async () => { assert(!errors.length, errors.slice(0, 3).join(' | ')); });
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
