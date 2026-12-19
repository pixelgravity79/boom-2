/* Build Flappy Fellas into single self-contained files (no external files except the optional web font).
 *   dist/index.html     full document: works on any static host or opened straight from disk
 *   dist/artifact.html  page content without the html/head/body skeleton (for hosts that add their own, e.g. claude.ai)
 * It also stamps the source page for the public site (GitHub Pages serves the repo root as-is):
 *   index.html          gets ?v=<build> on its own css/js links and a <meta name="ff-build"> with the same id
 *   version.json        {"build": "<build>"}: the game compares it with the id it was loaded with, so a tab
 *                       still running an old copy (browsers keep Pages files ~10 minutes) can update itself
 * Run: node build.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = __dirname;
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const scriptSafe = (js) => js.replace(/<\/script/gi, '<\\/script');
const OWN = ['style.css', 'engine.js', 'progress.js', 'netplay.js', 'game.js'];

// the page with its stamps taken out, so stamping never changes the id
const unstamp = (html) => html.replace(/((?:href|src)="(?:style\.css|engine\.js|progress\.js|netplay\.js|game\.js))\?v=[0-9a-f]*"/g, '$1"').replace(/<meta name="ff-build" content="[^"]*">/, '<meta name="ff-build" content="">');
function buildId() {
  const h = crypto.createHash('sha256');
  h.update(unstamp(read('index.html')));
  for (const f of OWN) h.update('\0' + f + '\0' + read(f));
  for (const f of fs.readdirSync(path.join(root, 'assets')).sort()) h.update(fs.readFileSync(path.join(root, 'assets', f)));
  return h.digest('hex').slice(0, 10);
}
function stamp(html, id) {
  const out = unstamp(html).replace(/((?:href|src)="(?:style\.css|engine\.js|progress\.js|netplay\.js|game\.js))"/g, '$1?v=' + id + '"').replace('<meta name="ff-build" content="">', '<meta name="ff-build" content="' + id + '">');
  if (!out.includes('<meta name="ff-build" content="' + id + '">')) throw new Error('index.html needs <meta name="ff-build" content="">');
  if ((out.match(/\?v=/g) || []).length !== OWN.length) throw new Error('expected a ?v= stamp on each of ' + OWN.join(', '));
  return out;
}

function build() {
  const id = buildId();
  const page = stamp(read('index.html'), id);
  if (page !== read('index.html')) fs.writeFileSync(path.join(root, 'index.html'), page);
  fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ build: id }) + '\n');

  let html = page.replace(/<!--INLINE:([\w.]+)-->[\s\S]*?<!--\/INLINE-->/g, (_, file) => {
    const src = read(file);
    return file.endsWith('.css') ? '<style>\n' + src + '</style>' : '<script>\n' + scriptSafe(src) + '</script>';
  });
  const assets = {};
  for (const f of fs.readdirSync(path.join(root, 'assets'))) {
    if (!/\.webp$/.test(f)) continue;
    assets[f.replace(/\.webp$/, '')] = 'data:image/webp;base64,' + fs.readFileSync(path.join(root, 'assets', f)).toString('base64');
  }
  html = html.replace(/<!--ASSETS-->[\s\S]*?<!--\/ASSETS-->/, '<script>window.FLAPPY_ASSETS=' + JSON.stringify(assets) + ';</script>');
  // the single file carries its tab icon inline; home-screen icons and the manifest stay with the hosted copy
  html = html.replace(/<link rel="icon" href="icons\/icon\.ico"([^>]*)>/, (_, rest) => '<link rel="icon" href="data:image/x-icon;base64,' + fs.readFileSync(path.join(root, 'icons/icon.ico')).toString('base64') + '"' + rest + '>')
    .replace(/<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*href="(?:icons\/|manifest)[^>]*>\n/g, '');
  if (/<!--INLINE|src="(engine|progress|netplay|game)\.js[?"]|href="style\.css[?"]|href="(icons\/|manifest)/.test(html)) throw new Error('something was not inlined');

  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist/index.html'), html);
  fs.writeFileSync(path.join(root, 'dist/version.json'), JSON.stringify({ build: id }) + '\n');

  // content-only variant: keep title, meta tags the host understands, font links and everything in <body>
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
  const keepHead = head.split('\n').filter((l) => /<title>|claude:viewport|claude:search|fonts\.g|<link rel="preconnect"|<style>/.test(l) || false);
  const style = head.match(/<style>[\s\S]*?<\/style>/)[0];
  const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
  let artifact = keepHead.filter((l) => !/<style>/.test(l)).join('\n') + '\n' + style + '\n' + body.trim() + '\n';
  // The claude.ai copy always races through claude.ai's own live room, so it ships without the public relay
  // (no third-party servers or scripts at all); it points people who can't race there to the public version.
  const relay = /\/\*PUBLIC-RELAY-START\*\/[\s\S]*?\/\*PUBLIC-RELAY-END\*\//;
  if (!relay.test(artifact)) throw new Error('public relay markers not found');
  artifact = artifact.replace(relay, "function connectPublicRoom() { return Promise.reject(new Error('the public relay is not part of the claude.ai build')); }");
  if (/mqtt|broker\.|jsdelivr/i.test(artifact)) throw new Error('relay code left in the claude.ai build');
  fs.writeFileSync(path.join(root, 'dist/artifact.html'), artifact);

  const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + ' KB';
  console.log('build ' + id);
  console.log('dist/index.html    ' + kb(html));
  console.log('dist/artifact.html ' + kb(artifact));
}

module.exports = { buildId, unstamp, stamp };
if (require.main === module) build();
