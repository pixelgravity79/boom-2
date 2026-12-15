// Draw the game's tab icon: "BH" in the title logo's style (Lilita One; a yellow B and a cream H, tilted, with the ink
// outline) on grass green. Writes the PNGs that build.js puts in the page:
//   assets/icon-32.png    browser tab (rounded tile with an ink border, transparent corners)
//   assets/icon-180.png   phone home screen (full-bleed square: iOS rounds the corners itself)
// Run: node tools/make_icon.cjs   (needs Playwright and the Google Fonts site)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ink = '#2a2230';
const outline = (w) => [[0, w * 1.5], [w, 0], [-w, 0], [0, -w], [w, w], [-w, w], [w, -w], [-w, -w]].map(([x, y]) => `${x}px ${y}px 0 ${ink}`).join(',');
const page = (tile) => `<!doctype html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Lilita+One&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; width: 192px; height: 192px; background: transparent; }
  .tile { width: 192px; height: 192px; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
    font-family: 'Lilita One'; background: linear-gradient(#7fd06a, #4fae57); overflow: hidden; }
  .tab { border-radius: 42px; border: 10px solid ${ink}; }
  span { font-size: 124px; line-height: 1; display: inline-block; text-shadow: ${outline(7)}; }
  .b { color: #ffd23f; transform: rotate(-6deg) translateY(-4px); margin-right: -4px; }
  .h { color: #fffaf0; transform: rotate(5deg) translateY(6px); }
</style></head><body><div class="tile ${tile}"><span class="b">B</span><span class="h">H</span></div></body></html>`;

(async () => {
  const out = path.join(__dirname, '..', 'assets');
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: { width: 192, height: 192 }, deviceScaleFactor: 1 });
  const shot = async (p, tile, file, size) => {
    await p.setContent(page(tile));
    await p.evaluate(() => document.fonts.ready);
    if (!(await p.evaluate(() => document.fonts.check('124px "Lilita One"')))) throw new Error('the logo font did not load');
    const big = await p.screenshot({ omitBackground: tile === 'tab' });
    // smaller sizes: let the browser scale the 192 px picture down (smooth edges), then trim to size
    const small = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await small.setContent(`<html><body style="margin:0;background:transparent"><img style="width:${size}px;height:${size}px;display:block" src="data:image/png;base64,${big.toString('base64')}"></body></html>`);
    await small.waitForFunction(() => document.images[0].complete);
    fs.writeFileSync(path.join(out, file), await small.screenshot({ omitBackground: true }));
    await small.close();
  };
  await shot(tab, 'tab', 'icon-32.png', 32);
  await shot(tab, 'touch', 'icon-180.png', 180);
  await browser.close();
  for (const f of ['icon-32.png', 'icon-180.png']) console.log(`assets/${f}  ${fs.statSync(path.join(out, f)).size} bytes`);
})();
