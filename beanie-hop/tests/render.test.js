// Render-side unit tests that don't need WebGL. Run: node tests/render.test.js
import { springStep } from '../src/render/spring.js';
import { decodeDepth, sampleDepth } from '../src/render/relief.js';
import { roundHead, cover, ringlets, frontZ, capAngle } from '../src/render/head.js';
import * as THREE from 'three';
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
console.log('round heads');
test('the head is an egg: deepest at the centre, meeting nothing at its outline', () => {
  assert(Math.abs(frontZ(0.38, 0.46, 0.34, 0, 0) - 0.34) < 1e-9, 'centre');
  assert(frontZ(0.38, 0.46, 0.34, 0.38, 0) === 0 && frontZ(0.38, 0.46, 0.34, 0, -0.5) === 0, 'outline / outside');
  assert(Math.abs(frontZ(0.38, 0.46, 0.34, 0.2, 0.1) - frontZ(0.38, 0.46, 0.34, -0.2, -0.1)) < 1e-12, 'symmetric');
  assert(capAngle(0) === 0 && Math.abs(capAngle(0.5) - Math.PI / 2) < 1e-12 && Math.abs(capAngle(1) - Math.PI) < 1e-12, 'cap angles');
});
test('every face is moulded onto the round head: never behind it, flush at the edges, surface() on the mesh', () => {
  for (const [f, m] of metas) {
    const a = 0.38, b = 0.46, c = 0.34, relief = 0.3;
    const H = roundHead({ a, b, c, depth: m.depth, relief });
    assert(roundHead({ a, b, c }).face.geometry.attributes.position.getZ(0) >= 0, 'a head without a depth map still works');
    const pos = H.face.geometry.attributes.position, D = decodeDepth(m.depth);
    assert(pos.count === D.w * D.h, f + ': one vertex per depth sample');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), on = frontZ(a, b, c, x, y);
      assert(z >= on && z <= on + D.a[i] * 2 * b * relief + 0.005, `${f}: vertex ${i} off the head`);
    }
    for (const [u, v] of [[0.5, 0.5], [m.nose[0], m.nose[1]], [0.3, 0.7]]) {
      const p = H.surface(u, v);
      const i = Math.round(v * (D.h - 1)) * D.w + Math.round(u * (D.w - 1));
      if (Math.abs(u * (D.w - 1) - Math.round(u * (D.w - 1))) < 1e-9 && Math.abs(v * (D.h - 1) - Math.round(v * (D.h - 1))) < 1e-9) {
        assert(Math.abs(p.z + 0.004 - pos.getZ(i)) < 1e-6, f + ': surface() disagrees with the mesh');
      }
      assert(p.z > 0.2, `${f}: the face at (${u}, ${v}) should stand on the front of the head`);
    }
    const nose = H.surface(m.nose[0], m.nose[1]);
    assert(nose.z > frontZ(a, b, c, nose.x, nose.y) + 0.02, f + ': the nose should stand out from the head');
  }
});
const byFile = Object.fromEntries(metas);
const knitMetas = [['face_meta.json', byFile['face_meta.json']], ['pompom_face_meta.json', byFile['pompom_face_meta.json']]];
const a = 0.29, b = 0.42, c = 0.37;   // the round head's size in chicken.js
const eyeLine = (m) => (0.5 - Math.min(m.eyeL[1], m.eyeR[1])) * 2 * b;
test('every character knows their skin colour and where their hat or hair meets the forehead', () => {
  for (const [f, m] of metas) {
    assert(m.skin && m.skin.length === 3 && m.skin.every((v) => v > 0.15 && v < 0.95), f + ': skin colour');
    const e = m.cover && m.cover.edge, eyes = Math.min(m.eyeL[1], m.eyeR[1]);
    assert(e && e.length === 33 && e.every((v) => v > 0.1 && v < eyes), f + ': the hairline / brim should run above the eyes all the way across');
    assert(e[16] < eyes - 0.08, f + ': in the middle it should sit well above the eyes');
  }
});
const checkCover = (f, m, mesh, { allowBelow = false } = {}) => {
  const P = mesh.geometry.attributes.position, eyeY = eyeLine(m);
  let back = false, below = false;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    assert(Number.isFinite(x + y + z), `${f}: bad vertex ${i}`);
    const r = Math.sqrt((x / a) ** 2 + (y / b) ** 2 + (z / c) ** 2);
    assert(r > 0.97, `${f}: vertex ${i} sinks into the head`);
    if (z > 0.15 && Math.abs(x) < 0.15) assert(y > eyeY + 0.03, `${f}: comes down over the eyes (${y.toFixed(3)} vs eyes ${eyeY.toFixed(3)})`);
    if (z < -0.25 && y < 0) back = true;
    if (y < -b) below = true;
  }
  assert(back, f + ': should come down the back of the head');
  assert(below === allowBelow, f + (allowBelow ? ': long hair should fall below the head' : ': should not hang below the head'));
};
test('a beanie is worn like a real one: hugging the head, down over the ears and to the nape, stopping at the real brim above the eyes', () => {
  for (const [f, m] of knitMetas) {
    for (const [cuff, slouch, lift] of [[0.3, 0.06, 0.035], [0.42, 0, 0.06]]) {
      const hat = cover({ style: 'knit', a, b, c, edge: m.cover.edge, cuff, cuffAng: 0.5, backFrac: 0.72, sideFrac: 0.66, slouch, lift, cutout: new THREE.Texture() });
      checkCover(f, m, hat.mesh);
      // worn the way people wear one: down over the ears at the sides (where the ears would be) and to the nape
      const P = hat.mesh.geometry.attributes.position, earY = (0.5 - (m.eyeL[1] + m.nose[1]) / 2) * 2 * b;
      let overEars = false, nape = false;
      for (let i = 0; i < P.count; i++) {
        if (Math.abs(P.getX(i)) > a * 0.9 && Math.abs(P.getZ(i)) < 0.08 && P.getY(i) < earY - 0.04) overEars = true;
        if (P.getZ(i) < -c * 0.8 && P.getY(i) < -0.12) nape = true;
      }
      assert(overEars, f + ': the beanie should come down over the ears');
      assert(nape, f + ': the beanie should come down to the nape');
      assert(hat.crownY > b + 0.02 && hat.crownY < b + 0.15, f + ': the crown should sit a little above the head: ' + hat.crownY.toFixed(3));
      const front = hat.group.children[1];
      assert(front && front.geometry.attributes.position.count > 100, f + ': the photo of the hat front should be on the knit');
      const A = front.geometry.attributes.color;
      for (let i = 0; i < A.count; i++) assert(A.getW(i) >= 0 && A.getW(i) <= 1, 'fade out of range');
    }
  }
});
test('short hair stays above the eyes and is cut above the ears; long curly hair falls past the head, not over the face', () => {
  const rt = byFile['redtee_face_meta.json'], cu = byFile['curls_face_meta.json'];
  const short = cover({ style: 'hair', a, b, c, edge: rt.cover.edge, backFrac: 0.76, sideFrac: 0.5, thick: 0.035, mess: 0.018 });
  checkCover('redtee', rt, short.mesh);
  const P = short.mesh.geometry.attributes.position, earY = (0.5 - (rt.eyeL[1] + rt.nose[1]) / 2) * 2 * b;
  for (let i = 0; i < P.count; i++) {
    if (Math.abs(P.getX(i)) > a * 0.95 && Math.abs(P.getZ(i) + 0.03) < 0.04) assert(P.getY(i) > earY, 'the hair covers the ear');   // the ear sits at z = -0.03 (chicken.js); sideburns in front of it are fine
  }
  const long = cover({ style: 'hair', a, b, c, edge: cu.cover.edge, backFrac: 0.8, thick: 0.065, mess: 0.04, flare: 0.12, hang: 0.38 });
  checkCover('curls', cu, long.mesh, { allowBelow: true });
  const R = ringlets({ a, b, c, colors: [0x40302a, 0x5a4535, 0x7a5f48], standOff: 0.1, reach: 0.48 });
  const Q = R.geometry.attributes.position, eyeY = eyeLine(cu);
  let low = Infinity;
  for (let i = 0; i < Q.count; i++) {
    const x = Q.getX(i), y = Q.getY(i), z = Q.getZ(i);
    assert(Number.isFinite(x + y + z), 'bad ringlet vertex');
    assert(!(z > 0.2 && Math.abs(x) < 0.22 && y < eyeY), 'a ringlet hangs in front of the face');
    low = Math.min(low, y);
  }
  assert(low < -b, 'ringlets should fall past the head');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
