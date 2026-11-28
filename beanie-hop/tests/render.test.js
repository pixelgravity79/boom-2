// Render-side unit tests that don't need WebGL. Run: node tests/render.test.js
import { springStep } from '../src/render/spring.js';
import { decodeDepth, sampleDepth } from '../src/render/relief.js';
import { roundHead, capShell, beanie, frontZ, capAngle } from '../src/render/head.js';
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
test('hair covers the top and back but leaves the face open', () => {
  const angleFromFront = (x, z) => Math.abs(Math.atan2(x, z));
  for (const gap of [1.75, 1.9]) {
    const shell = capShell(0.38, 0.46, 0.34, 0.5, new THREE.MeshBasicMaterial(), { gap }).geometry.attributes.position;
    let back = false;
    for (let i = 0; i < shell.count; i++) {
      const x = shell.getX(i), z = shell.getZ(i);
      if (Math.hypot(x, z) > 1e-6) assert(angleFromFront(x, z) >= gap / 2 - 1e-6, `gap ${gap}: vertex ${i} covers the face`);
      if (z < -0.3) back = true;
    }
    assert(back, 'the shell should wrap round the back of the head');
  }
});
const knitMetas = metas.filter(([, m]) => m.hat);
test('both beanie characters know where their real hat meets the forehead', () => {
  assert(knitMetas.length === 2, 'expected the Beanie and Pom-Pom photos to carry a brim line');
  for (const [f, m] of knitMetas) {
    const e = m.hat.edge, eyes = Math.min(m.eyeL[1], m.eyeR[1]);
    assert(e.length === 33 && e.every((v) => v > 0.1 && v < eyes), f + ': brim should run above the eyes all the way across');
    assert(e[16] < eyes - 0.08, f + ': the brim in the middle should sit well above the eyes');
  }
});
test('a beanie hugs the head, covers the crown and back, and stops at the real brim above the eyes', () => {
  const a = 0.36, b = 0.42, c = 0.33;
  for (const [f, m] of knitMetas) {
    for (const [cuff, slouch] of [[0.3, 0.05], [0.42, 0]]) {
      const hat = beanie({ a, b, c, edge: m.hat.edge, cuff, slouch, cutout: new THREE.Texture() });
      const P = hat.hat.geometry.attributes.position;
      const eyeY = (0.5 - Math.min(m.eyeL[1], m.eyeR[1])) * 2 * b;
      let back = false, maxOff = 0;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        const r = Math.sqrt((x / a) ** 2 + (y / b) ** 2 + (z / c) ** 2);
        assert(r > 0.97, `${f}: hat vertex ${i} sinks into the head`);
        maxOff = Math.max(maxOff, r);
        if (z > 0.15 && Math.abs(x) < 0.15) assert(y > eyeY + 0.03, `${f}: the hat comes down over the eyes (${y.toFixed(3)} vs eyes ${eyeY.toFixed(3)})`);
        if (z < -0.25 && y < 0) back = true;
      }
      assert(back, f + ': the hat should come down the back of the head');
      assert(maxOff < 1.4, f + ': the hat stands too far off the head');
      assert(hat.crownY > b + 0.02 && hat.crownY < b + 0.15, f + ': the crown should sit a little above the head: ' + hat.crownY.toFixed(3));
      const front = hat.group.children[1];
      assert(front && front.geometry.attributes.position.count > 100, f + ': the photo of the hat front should be on the knit');
      const A = front.geometry.attributes.color;
      for (let i = 0; i < A.count; i++) assert(A.getW(i) >= 0 && A.getW(i) <= 1, 'fade out of range');
    }
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
