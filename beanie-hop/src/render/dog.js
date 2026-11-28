// The chaser: a round, shaggy dog with the real dog's face moulded onto the front of its head.
// It replaces the eagle: fall behind and it chases you, catch it and it pounces.
// Local frame: faces +z (it runs toward the camera, after the chicken), feet at y = 0.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { roundHead } from './head.js';

const LEG = 0.3;
const lambert = (o) => new THREE.MeshLambertMaterial(o);
const soft = (w, h, d, r, mat, x, y, z) => {   // soft-cornered box, bottom-centre at (x, y, z)
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) - 1e-4), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
const ball = (r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
};

export class Dog {
  /** tex: { cutout, fur } THREE.Textures; meta: { depth } from tools/make_dog.py (optional) */
  constructor(tex, meta) {
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const furTex = tex.fur.clone();
    furTex.wrapS = furTex.wrapT = THREE.RepeatWrapping;
    furTex.repeat.set(2, 2);
    furTex.needsUpdate = true;
    const fur = lambert({ map: furTex });
    const furDark = lambert({ map: furTex, color: 0xb8b8b8 });
    const white = lambert({ color: 0xf1eee8 });
    const collar = lambert({ color: 0x1fa3d6 });
    this.root = new THREE.Group();
    this.body = new THREE.Group();          // bobs while running
    this.root.add(this.body);
    this.body.add(soft(0.62, 0.5, 0.95, 0.22, fur, 0, LEG - 0.03, 0));
    this.body.add(ball(0.17, white, 0, LEG + 0.2, 0.44, 1, 0.9, 0.4));           // white chest patch
    this.legs = [];
    for (const [x, z, phase] of [[-0.2, 0.33, 0], [0.2, 0.33, Math.PI], [-0.2, -0.33, Math.PI], [0.2, -0.33, 0]]) {
      const piv = new THREE.Group();
      piv.position.set(x, LEG, z);
      piv.add(soft(0.16, LEG, 0.16, 0.07, furDark, 0, -LEG, 0));
      piv.add(ball(0.09, furDark, 0, -LEG + 0.04, 0.03, 1, 0.6, 1.2));           // paw
      this.body.add(piv);
      this.legs.push({ piv, phase });
    }
    this.tail = new THREE.Group();
    this.tail.position.set(0, LEG + 0.4, -0.46);
    const t = soft(0.11, 0.11, 0.34, 0.05, fur, 0, 0, -0.15);
    t.rotation.x = 0.7;
    this.tail.add(t);
    this.body.add(this.tail);

    // head: round, the face moulded onto its front, fur all the way round
    const A = 0.4, B = 0.32, C = 0.3;
    const H = roundHead({ a: A, b: B, c: C, cutout: tex.cutout, depth: meta && meta.depth, relief: 0.5, capImg: tex.fur.image, capFrac: 1, emissive: 0.16 });
    this.head = new THREE.Group();
    this.head.position.set(0, LEG + 0.34, 0.42);
    H.group.position.set(0, B, 0.1);
    this.head.add(H.group);
    this.faceMat = H.faceMat;
    this.ears = [-1, 1].map((s) => {
      const piv = new THREE.Group();
      piv.position.set(s * 0.36, 0.5, 0.06);
      const ear = ball(0.13, furDark, 0, -0.17, 0, 0.45, 1.5, 0.9);
      ear.castShadow = true;
      piv.add(ear);
      this.head.add(piv);
      return { piv, s };
    });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.04, 8, 28), collar);
    band.rotation.x = Math.PI / 2;
    band.scale.set(1.15, 1, 1);
    band.position.set(0, 0.0, 0.06);
    this.head.add(band);
    const mouth = H.surface(0.5, 0.86);
    this.tongue = ball(0.06, lambert({ color: 0xf2778f }), mouth.x + 0.02, mouth.y + B - 0.04, mouth.z + 0.1, 1, 0.45, 1.3);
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
