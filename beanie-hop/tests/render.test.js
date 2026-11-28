// Render-side unit tests that don't need WebGL. Run: node tests/render.test.js
import { springStep } from '../src/render/spring.js';
import { decodeDepth, sampleDepth, reliefGeometry } from '../src/render/relief.js';
import fs from 'node:fs';
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok   ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m); };
console.log('spring');
test('stays stable and settles at any frame rate (10-240 fps), even with big kicks', () => {
  for (const fps of [10, 12, 17, 24, 30, 60, 120, 240]) {
    const s = { v: 1, vel: 0 };
    for (let f = 0; f < fps * 4; f++) {
      if (f % Math.max(1, Math.round(fps / 6)) === 0) s.vel += f % 2 ? 3.2 : -3.2; // hop/land kicks several times a second
      springStep(s, 1, 380, 18, 1 / fps, 0.55, 1.45);
      assert(Number.isFinite(s.v) && s.v >= 0.55 && s.v <= 1.45, `fps ${fps}: v=${s.v}`);
    }
    for (let f = 0; f < fps * 2; f++) springStep(s, 1, 380, 18, 1 / fps, 0.55, 1.45);
    assert(Math.abs(s.v - 1) < 0.01, `fps ${fps}: did not settle (${s.v})`);
  }
});
test('a long stall (tab switch) cannot blow it up', () => {
  const s = { v: 1.3, vel: 40 };
  springStep(s, 1, 380, 18, 5, 0.55, 1.45);        // only 0.1 s is simulated, and the clamp holds
  assert(Number.isFinite(s.v) && s.v >= 0.55 && s.v <= 1.45, 'v=' + s.v);
  const t = { v: NaN, vel: 1 };
  springStep(t, 1, 380, 18, 1 / 60);
  assert(t.v === 1 && t.vel === 0, 'NaN not recovered');
});
console.log('3D faces');
const metas = ['face_meta.json', 'redtee_face_meta.json', 'pompom_face_meta.json', 'curls_face_meta.json']
  .map((f) => [f, JSON.parse(fs.readFileSync(new URL('../assets/' + f, import.meta.url)))]);
test('every character has a depth map whose high ground is the nose, not the hair', () => {
  for (const [f, m] of metas) {
    assert(m.depth && m.depth.data, f + ': no depth');
    const D = decodeDepth(m.depth);
    const peak = Math.max(...D.a);
    const nose = sampleDepth(D, m.nose[0], m.nose[1]);
    assert(nose > 0.55 * peak, `${f}: nose ${nose.toFixed(3)} vs peak ${peak.toFixed(3)}`);
    assert(sampleDepth(D, 0.5, 0.03) < 0.05 * peak, f + ': the top of the head (hair/hat) should stay flat');
  }
});
test('faces meet the head flush at every edge', () => {
  for (const [f, m] of [...metas, ['dog_face_meta.json', JSON.parse(fs.readFileSync(new URL('../assets/dog_face_meta.json', import.meta.url)))]]) {
    const D = decodeDepth(m.depth);
    for (let x = 0; x < D.w; x++) assert(D.a[x] === 0 && D.a[(D.h - 1) * D.w + x] === 0, f + ': top/bottom edge not flush');
    for (let y = 0; y < D.h; y++) assert(D.a[y * D.w] === 0 && D.a[y * D.w + D.w - 1] === 0, f + ': side edge not flush');
  }
});
test('the relief surface follows the depth map (vertex for vertex)', () => {
  const [, m] = metas[0];
  const g = reliefGeometry(m.depth, 0.76, 0.925, 0.42), D = decodeDepth(m.depth), pos = g.attributes.position;
  assert(pos.count === D.w * D.h, 'vertex count');
  for (const i of [0, 7, Math.floor(pos.count / 2), pos.count - 1]) assert(Math.abs(pos.getZ(i) - D.a[i] * 0.925 * 0.42) < 1e-6, 'vertex ' + i);
  assert(reliefGeometry(null, 1, 1, 1) === null, 'missing depth should give no relief');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
