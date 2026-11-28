// Render-side unit tests that don't need WebGL. Run: node tests/render.test.js
import { springStep } from '../src/render/spring.js';
import * as THREE from 'three';
import fs from 'node:fs';
let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); pass++; console.log('  ok   ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m); };
console.log('spring');
await test('stays stable and settles at any frame rate (10-240 fps), even with big kicks', () => {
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
await test('a long stall (tab switch) cannot blow it up', () => {
  const s = { v: 1.3, vel: 40 };
  springStep(s, 1, 380, 18, 5, 0.55, 1.45);        // only 0.1 s is simulated, and the clamp holds
  assert(Number.isFinite(s.v) && s.v >= 0.55 && s.v <= 1.45, 'v=' + s.v);
  const t = { v: NaN, vel: 1 };
  springStep(t, 1, 380, 18, 1 / 60);
  assert(t.v === 1 && t.vel === 0, 'NaN not recovered');
});
console.log('photo heads');
const chars = ['', 'redtee_', 'pompom_', 'curls_'];
const metas = chars.map((p) => [p || 'beanie_', JSON.parse(fs.readFileSync(new URL(`../assets/${p}face_meta.json`, import.meta.url)))]);
/** Width, height and whether it has an alpha channel, from a .webp file's header. */
function webpInfo(file) {
  const b = fs.readFileSync(new URL('../assets/' + file, import.meta.url));
  assert(b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP', file + ': not a webp');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3), alpha: !!(b[20] & 0x10) };
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff), alpha: !!((v >> 28) & 1) }; }
  return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, alpha: false };
}
await test('every head is a sharp, transparent cut-out of the real photo', () => {
  for (const f of [...chars.map((p) => p + 'head_photo.webp'), 'dog_head_photo.webp']) {
    const { w, h, alpha } = webpInfo(f);
    assert(alpha, f + ': needs transparency around the head');
    assert(h >= 500 && h <= 768 && w >= 300, `${f}: ${w}x${h} is not sharp enough (or too big)`);
  }
});
await test('each head is straight (forehead right above the chin) and mapped: eyes above the nose, mouth and chin', () => {
  for (const [f, m] of metas) {
    for (const k of ['forehead', 'eyeL', 'eyeR', 'nose', 'mouth', 'chin']) assert(m[k].every((v) => v >= 0 && v <= 1), `${f}: ${k} off the picture`);
    const lean = Math.atan2((m.chin[0] - m.forehead[0]) * m.aspect, m.chin[1] - m.forehead[1]) * 180 / Math.PI;
    assert(Math.abs(lean) < 1, `${f}: the head leans ${lean.toFixed(1)} degrees`);
    assert(m.eyeL[1] < m.nose[1] && m.nose[1] < m.mouth[1] && m.mouth[1] < m.chin[1], f + ': face upside down?');
    assert(m.eyeD > 0.12 && m.eyeD < 0.35 && m.aspect > 0.4 && m.aspect < 1.4, f + ': odd proportions');
  }
});
await test('the photo head always faces the camera, stays put as the chicken turns, and lies face-up when run over; the dog shows the back of its head running away', async () => {
  const { Chicken } = await import('../src/render/chicken.js');
  const ch = new Chicken({ id: 'beanie', tex: { photo: new THREE.Texture() }, meta: metas[0][1] });
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 200);
  camera.position.set(-3, 12, 14); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const camDir = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  const normal = () => new THREE.Vector3(0, 0, 1).applyQuaternion(ch.photo.getWorldQuaternion(new THREE.Quaternion()));
  for (const [yaw, tilt, lean] of [[0, 0, 0], [Math.PI / 2, 0.05, 0.16], [Math.PI, -0.05, 0.25], [-Math.PI / 2, 0, -0.3]]) {
    ch.root.rotation.y = yaw; ch.head.rotation.z = tilt; ch.pose.rotation.x = lean; ch.root.updateMatrixWorld(true);
    ch.faceCamera(camera);
    assert(normal().dot(camDir) > 0.99, `facing ${yaw.toFixed(2)}: the photo turned away from the camera (${normal().dot(camDir).toFixed(3)})`);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(ch.photo.getWorldQuaternion(new THREE.Quaternion()));
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    assert(up.dot(camUp) > 0.9995, `facing ${yaw.toFixed(2)}: the head should stay straight on screen`);
  }
  // turning doesn't move the head: it sits on the axis the chicken turns round
  ch.pose.rotation.x = 0; ch.head.rotation.z = 0;
  const spots = [0, 0.8, Math.PI / 2, 2.4, Math.PI].map((yaw) => {
    ch.root.rotation.y = yaw; ch.root.updateMatrixWorld(true); ch.faceCamera(camera);
    return ch.photo.getWorldPosition(new THREE.Vector3()).project(camera);
  });
  for (const p of spots) assert(p.distanceTo(spots[0]) < 0.002, 'the head swings round when the chicken turns');
  ch.reset();
  ch.updateDeath({ kind: 'car' }, 1, 1 / 60, 0);
  ch.faceCamera(camera); ch.root.updateMatrixWorld(true);
  assert(normal().y > 0.99, 'flattened by a car, the photo should lie face up');
  ch.reset();
  ch.faceCamera(camera);
  assert(normal().dot(camDir) > 0.99, 'after a restart it should face the camera again');
  // the dog shows its face coming at you, and the back of its head (its photo in fur colour) running away
  const { Dog } = await import('../src/render/dog.js');
  const dog = new Dog({ photo: new THREE.Texture() });
  dog.root.position.set(0, 0, 0); dog.root.rotation.y = 0; dog.root.updateMatrixWorld(true); dog.faceCamera(camera);
  assert(dog.photo.material.color.getHex() === 0xffffff, 'coming at you, the dog should show its face');
  dog.root.rotation.y = Math.PI; dog.root.updateMatrixWorld(true); dog.faceCamera(camera);
  assert(dog.photo.material.color.r < 0.1, 'running away, it should show the back of its head');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
