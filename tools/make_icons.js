/* Make the browser-tab and home-screen icons: a winged "F" in the logo's colours on the night-sky purple.
 * Run: node tools/make_icons.js [path/to/LilitaOne.woff2]
 *   (without a font file it loads Lilita One from Google Fonts, like the game does)
 * Writes icons/icon.ico (16, 32, 48 px), icons/apple-touch-icon.png (180), icons/icon-192.png,
 * icons/icon-512.png and icons/icon-maskable-512.png (Android's adaptive icons crop to a circle).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'icons');
const fontFile = process.argv[2];

function page(fontURL) {
  return `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:"Lilita One";src:url(${fontURL})}</style><body><script>
const INK = '#1d1442';
function wing(g) { // the game's wing, 40x30 units, pointing right from the shoulder at (3, 20)
  g.beginPath(); g.moveTo(3, 20); g.bezierCurveTo(8, 2, 28, 0, 38, 6); g.bezierCurveTo(34, 9, 36, 12, 31, 13); g.bezierCurveTo(33, 16, 30, 19, 25, 19);
  g.bezierCurveTo(26, 23, 20, 25, 15, 24); g.bezierCurveTo(11, 28, 5, 27, 3, 20); g.closePath();
  g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3.2; g.strokeStyle = INK; g.stroke();
  g.strokeStyle = '#b9c7ea'; g.lineWidth = 2; g.beginPath(); g.moveTo(10, 17); g.quadraticCurveTo(20, 12, 31, 13); g.moveTo(9, 21); g.quadraticCurveTo(16, 19, 25, 19); g.stroke();
}
function icon(size, o) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.scale(size / 512, size / 512);
  g.beginPath(); g.roundRect(0, 0, 512, 512, o.round ? 116 : 0); g.clip();
  const bg = g.createLinearGradient(0, 0, 0, 512); bg.addColorStop(0, '#4b37b4'); bg.addColorStop(0.55, '#2a1d6e'); bg.addColorStop(1, '#160e3a');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 512);
  const glow = g.createRadialGradient(256, 200, 10, 256, 200, 290); glow.addColorStop(0, '#8b6dff70'); glow.addColorStop(1, '#8b6dff00');
  g.fillStyle = glow; g.fillRect(0, 0, 512, 512);
  if (o.stars) { g.fillStyle = '#ffffffd0'; for (const [x, y, r] of [[78, 92, 7], [432, 70, 5], [452, 168, 8], [60, 200, 4], [118, 438, 5], [420, 446, 6]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } }
  g.translate(256, 262); g.scale(o.safe, o.safe);
  // the letter, centred on its ink rather than its advance width (an F leans left)
  g.font = '400 ' + o.fs + 'px "Lilita One"';
  const m = g.measureText('F'), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const x = -w / 2 + m.actualBoundingBoxLeft, y = h / 2 - m.actualBoundingBoxDescent - o.drop / 2;
  if (o.wings) {
    for (const side of [-1, 1]) {
      g.save(); g.scale(side, 1); g.translate(side < 0 ? w * 0.36 : w * 0.3, -h * 0.12); g.rotate(-0.42); g.scale(o.wings, o.wings); g.translate(-3, -20); wing(g); g.restore();
    }
  }
  g.lineJoin = 'round'; g.lineWidth = o.line;
  g.fillStyle = INK; g.strokeStyle = INK; g.strokeText('F', x, y + o.drop); g.fillText('F', x, y + o.drop); // the logo's drop shadow
  const fg = g.createLinearGradient(0, y - h, 0, y); fg.addColorStop(0, '#fff27a'); fg.addColorStop(0.55, '#ffc21f'); fg.addColorStop(1, '#ff8a1f');
  g.strokeText('F', x, y); g.fillStyle = fg; g.fillText('F', x, y);
  return c.toDataURL('image/png');
}
window.make = async () => {
  await document.fonts.load('400 100px "Lilita One"');
  const big = { round: true, stars: true, safe: 1, fs: 380, line: 40, drop: 22, wings: 4.3 };
  return {
    16: icon(16, { round: true, stars: false, safe: 1.4, fs: 400, line: 58, drop: 0, wings: 0 }),
    32: icon(32, { round: true, stars: false, safe: 1.08, fs: 390, line: 48, drop: 18, wings: 4.1 }),
    48: icon(48, Object.assign({}, big, { stars: false })),
    180: icon(180, Object.assign({}, big, { round: false })),
    192: icon(192, big),
    512: icon(512, big),
    maskable: icon(512, Object.assign({}, big, { round: false, safe: 0.78 })),
    sheet: [16, 32, 48, 180].map((s) => icon(s, s === 16 ? { round: true, stars: false, safe: 1.4, fs: 400, line: 58, drop: 0, wings: 0 } : s === 32 ? { round: true, stars: false, safe: 1.08, fs: 390, line: 48, drop: 18, wings: 4.1 } : big)),
  };
};
</script>`;
}

function ico(pngs) { // ICO with PNG-compressed entries (every current browser reads these)
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(([size, buf], i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(buf.length, e + 8); head.writeUInt32LE(off, e + 12); off += buf.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p[1])]);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const pg = await ctx.newPage();
  let fontURL = 'https://fonts.gstatic.com/s/lilitaone/v17/i7dPIFZ9Zz-WBtRtedDbYEF8RQ.woff2';
  if (fontFile) { fontURL = 'https://font.local/lilita.woff2'; await pg.route('https://font.local/**', (r) => r.fulfill({ path: fontFile, contentType: 'font/woff2' })); }
  await pg.setContent(page(fontURL));
  const out = await pg.evaluate(() => window.make());
  await browser.close();
  const png = (d) => Buffer.from(d.split(',')[1], 'base64');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'icon.ico'), ico([[16, png(out[16])], [32, png(out[32])], [48, png(out[48])]]));
  fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), png(out[180]));
  fs.writeFileSync(path.join(OUT, 'icon-192.png'), png(out[192]));
  fs.writeFileSync(path.join(OUT, 'icon-512.png'), png(out[512]));
  fs.writeFileSync(path.join(OUT, 'icon-maskable-512.png'), png(out.maskable));
  if (process.env.SHEET) out.sheet.forEach((d, i) => fs.writeFileSync(process.env.SHEET + '-' + i + '.png', png(d)));
  console.log('icons written to ' + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
