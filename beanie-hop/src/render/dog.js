// The chaser: a shaggy voxel dog with the real dog's face on the front of its head.
// It replaces the eagle: fall behind and it chases you, catch it and it pounces.
// Local frame: faces +z (it runs toward the camera, after the chicken), feet at y = 0.
import * as THREE from 'three';
import { reliefGeometry } from './relief.js';

const LEG = 0.3;
const lambert = (o) => new THREE.MeshLambertMaterial(o);
const box = (w, h, d, mat, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};

export class Dog {
  /** tex: { face, fur } THREE.Textures; meta: { depth } from tools/make_dog.py (optional) */
  constructor(tex, meta) {
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const fur = lambert({ map: tex.fur });
    const furDark = lambert({ map: tex.fur, color: 0xb8b8b8 });
    const white = lambert({ color: 0xf1eee8 });
    const collar = lambert({ color: 0x1fa3d6 });
    this.root = new THREE.Group();
    this.body = new THREE.Group();          // bobs while running
    this.root.add(this.body);
    this.body.add(box(0.62, 0.48, 0.95, fur, 0, LEG - 0.02, 0));
    this.body.add(box(0.3, 0.24, 0.06, white, 0, LEG + 0.02, 0.47));          // white chest patch
    this.legs = [];
    for (const [x, z, phase] of [[-0.2, 0.33, 0], [0.2, 0.33, Math.PI], [-0.2, -0.33, Math.PI], [0.2, -0.33, 0]]) {
      const piv = new THREE.Group();
      piv.position.set(x, LEG, z);
      piv.add(box(0.17, LEG, 0.17, furDark, 0, -LEG, 0));
      this.body.add(piv);
      this.legs.push({ piv, phase });
    }
    this.tail = new THREE.Group();
    this.tail.position.set(0, LEG + 0.4, -0.46);
    const t = box(0.11, 0.11, 0.34, fur, 0, 0, -0.15);
    t.rotation.x = 0.7;
    this.tail.add(t);
    this.body.add(this.tail);
    this.head = new THREE.Group();
    this.head.position.set(0, LEG + 0.34, 0.42);
    const faceMat = lambert({ map: tex.face, emissive: 0xffffff, emissiveMap: tex.face, emissiveIntensity: 0.16 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.62, 0.5), [fur, fur, fur, fur, faceMat, fur]);
    head.position.set(0, 0.31, 0.16);
    head.castShadow = true;
    this.head.add(head);
    const snout = reliefGeometry(meta && meta.depth, 0.8, 0.62, 0.55);   // the snout and brow stand out
    if (snout) {
      const m = new THREE.Mesh(snout, faceMat);
      m.position.set(0, 0.31, 0.16 + 0.25 + 0.003);
      this.head.add(m);
    }
    this.ears = [-1, 1].map((s) => {
      const piv = new THREE.Group();
      piv.position.set(s * 0.42, 0.56, 0.12);
      piv.add(box(0.12, 0.4, 0.28, furDark, 0, -0.4, 0));
      this.head.add(piv);
      return { piv, s };
    });
    this.head.add(box(0.66, 0.08, 0.46, collar, 0, -0.06, 0.06));
    this.tongue = box(0.12, 0.03, 0.12, lambert({ color: 0xf2778f }), 0.02, 0.03, 0.43);
    this.tongue.visible = false;
    this.head.add(this.tongue);
    this.body.add(this.head);
    this.root.scale.setScalar(1.05);
    this.root.visible = false;
    this.x = 0; this.z = 0;
  }

  /** run: 0..1 gallop strength; t: seconds; pitch: lean (leap); happy: tail wag + tongue */
  pose(t, { run = 0, pitch = 0, happy = false } = {}) {
    const w = t * 19;   // quick little legs
    for (const L of this.legs) L.piv.rotation.x = Math.sin(w + L.phase) * 0.85 * run;
    this.body.position.y = Math.abs(Math.sin(w)) * 0.07 * run;
    this.body.rotation.x = pitch + Math.sin(w * 2) * 0.04 * run;
    this.head.rotation.x = -pitch * 0.5 + Math.sin(w) * 0.05 * run;
    this.head.rotation.z = happy ? Math.sin(t * 6) * 0.12 : 0;
    for (const e of this.ears) e.piv.rotation.z = e.s * (0.12 + Math.abs(Math.sin(w)) * 0.35 * run + (happy ? 0.15 : 0));
    this.tail.rotation.y = Math.sin(t * (happy ? 26 : 14)) * (happy ? 0.9 : 0.4);
    this.tongue.visible = happy;
  }
}
