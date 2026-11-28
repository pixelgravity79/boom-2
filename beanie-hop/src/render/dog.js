// The chaser: a blocky dog (like the chickens) in the real dog's colours, whose head is the real dog's photo, ears
// and all, always turned to face you. It replaces the eagle: fall behind and it chases you, catch it and it pounces.
// Local frame: faces +z (it runs toward the camera, after the chicken), feet at y = 0.
import * as THREE from 'three';
import { photoPlane, faceCamera } from './photo.js';

const LEG = 0.26;
const FUR = 0x3a3733, FUR_DARK = 0x2c2a27, FUR_LIGHT = 0x5a554e, CHEST = 0xeeeae3;
const lambert = (o) => new THREE.MeshLambertMaterial(o);
const look = new THREE.Vector3(), fwd = new THREE.Vector3(), white = new THREE.Color(1, 1, 1), furTint = new THREE.Color(0x3a3733);
const box = (w, h, d, mat, x, y, z) => {   // bottom-centre at (x, y, z)
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};

export class Dog {
  /** tex: { photo } THREE.Texture (tools/make_dog.py) */
  constructor(tex) {
    const fur = lambert({ color: FUR }), dark = lambert({ color: FUR_DARK }), light = lambert({ color: FUR_LIGHT });
    this.root = new THREE.Group();
    this.body = new THREE.Group();          // bobs while running
    this.root.add(this.body);
    // body: a block of shaggy charcoal fur with a lighter back and the real dog's white chest
    const BW = 0.48, BH = 0.38, BD = 0.76, front = BD / 2 - 0.04;
    this.body.add(box(BW, BH, BD, fur, 0, LEG - 0.04, -0.04));
    this.body.add(box(BW - 0.08, 0.05, BD - 0.12, light, 0, LEG - 0.04 + BH, -0.06));
    this.body.add(box(0.24, 0.2, 0.04, lambert({ color: CHEST }), 0, LEG, front + 0.01));
    this.legs = [];
    for (const [x, z, phase] of [[-0.15, 0.24, 0], [0.15, 0.24, Math.PI], [-0.15, -0.3, Math.PI], [0.15, -0.3, 0]]) {
      const piv = new THREE.Group();
      piv.position.set(x, LEG, z);
      piv.add(box(0.13, LEG, 0.13, dark, 0, -LEG, 0));
      piv.add(box(0.15, 0.06, 0.18, light, 0, -LEG, 0.02));    // paw
      this.body.add(piv);
      this.legs.push({ piv, phase });
    }
    this.tail = new THREE.Group();
    this.tail.position.set(0, LEG + BH - 0.08, -0.04 - BD / 2);
    const t = box(0.1, 0.1, 0.26, fur, 0, 0, -0.11);
    t.rotation.x = 0.8;
    this.tail.add(t);
    const tip = box(0.12, 0.12, 0.1, light, 0, 0.12, -0.2);
    tip.rotation.x = 0.8;
    this.tail.add(tip);
    this.body.add(this.tail);

    // head: the real dog's head, a sharp cut-out of the photo, on the front of its body and turning to face you
    const pw = 0.82, ph = pw * (tex.photo && tex.photo.image ? tex.photo.image.height / tex.photo.image.width : 0.88);
    this.head = new THREE.Group();
    this.headY = LEG + BH - 0.02;
    this.head.position.set(0, this.headY, front - 0.02);
    this.photoPivot = new THREE.Group();
    this.head.add(this.photoPivot);
    this.photo = photoPlane(tex.photo, pw, ph);
    this.photo.position.set(0, ph / 2 - 0.19, 0.1);
    this.photoPivot.add(this.photo);
    this.body.add(this.head);
    this.root.scale.setScalar(1.05);
    this.root.visible = false;
    this.x = 0; this.z = 0;
  }

  /** Turn its photo to face the camera (call every frame, after the camera moves). A little wiggle when happy.
   *  Running away from you, you see the back of its head: the photo darkens to its fur colour. */
  faceCamera(camera) {
    faceCamera(this.photoPivot, camera, this.wiggle || 0);
    camera.getWorldDirection(look);
    this.root.getWorldDirection(fwd);   // the way the dog faces (+z)
    const away = Math.min(1, Math.max(0, (fwd.dot(look) + 0.1) / 0.5));   // 0 facing you .. 1 facing away
    this.photo.material.color.copy(white).lerp(furTint, away);
  }

  /** run: 0..1 gallop strength; t: seconds; pitch: lean (leap); happy: tail wag + a happy wiggle */
  pose(t, { run = 0, pitch = 0, happy = false } = {}) {
    const w = t * 19;   // quick little legs
    for (const L of this.legs) L.piv.rotation.x = Math.sin(w + L.phase) * 0.85 * run;
    this.body.position.y = Math.abs(Math.sin(w)) * 0.07 * run;
    this.body.rotation.x = pitch + Math.sin(w * 2) * 0.04 * run;
    this.head.position.y = this.headY + Math.sin(w) * 0.02 * run;
    this.wiggle = happy ? Math.sin(t * 6) * 0.1 : 0;
    this.tail.rotation.y = Math.sin(t * (happy ? 26 : 14)) * (happy ? 0.9 : 0.4);
  }
}
