// The hero: a blocky white chicken whose head is a real person's head: a sharp cut-out of their photo (hair, hat
// and all) that always turns to face you, like a photo bobblehead (src/render/photo.js). The body is the classic
// voxel chicken (a tall white block, little wings, a tail, orange legs); its beak and wattle sit on their chin.
import * as THREE from 'three';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { photoPlane, faceCamera } from './photo.js';

const EYE_SPACING = 0.21;   // every head is drawn so the eyes are this far apart (world units): same size for all
const SCALE = 1.1;
export const RELIEF = 0.3;   // how far faces stand out from the round head: share of the measured depth
const BODY_W = 0.56, BODY_H = 0.6, BODY_D = 0.52, BODY_Z = -0.05;
const LEG_H = 0.15;
const HEAD_Y = LEG_H + BODY_H + 0.02;   // the chin, just above the top of the body
const HEAD_Z = 0;                        // on the axis the chicken turns round, so the head stays put as it turns
const FORWARD = 0.34;                    // the photo sits this far toward the camera, in front of the body at any angle
const WHITE = 0xfbf9f4, LEG = 0xe0632e, WATTLE = 0xd8452c;
const YAW = { f: 0, b: Math.PI, l: -Math.PI / 2, r: Math.PI / 2 };

const lambert = (opts) => new THREE.MeshLambertMaterial(opts);
const boxMesh = (w, h, d, mat, x, y, z) => {   // bottom-centre at (x, y, z)
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Chicken {
  /**
   * char: { id, tex: { photo } (THREE.Texture: their head cut out), meta (face_meta.json: where the eyes and chin are) }
   */
  constructor(char) {
    const { tex, meta } = char;
    this.charId = char.id;
    this.root = new THREE.Group();       // world position + facing
    this.pose = new THREE.Group();       // squash & stretch, death poses
    this.root.add(this.pose);

    const white = lambert({ color: WHITE });
    const orange = lambert({ color: PAL.orange });
    const red = lambert({ color: PAL.red });
    const legMat = lambert({ color: LEG });
    const vc = lambert({ vertexColors: true });   // merged detail meshes
    this.mats = { white, orange, red };

    // legs + flat three-toed feet
    this.legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.13, LEG_H, BODY_Z + 0.04);
      leg.add(boxMesh(0.07, LEG_H, 0.07, legMat, 0, -LEG_H, 0));
      const foot = new VoxelBuilder();
      foot.box(0.16, 0.04, 0.1, 0, 0, 0.06, LEG, NO_BOTTOM);
      for (const dx of [-0.05, 0.05]) foot.box(0.05, 0.04, 0.06, dx, 0, 0.14, LEG, NO_BOTTOM);
      foot.box(0.06, 0.035, 0.06, 0, 0, -0.04, LEG, NO_BOTTOM);
      const fm = new THREE.Mesh(foot.build(), vc);
      fm.position.y = -LEG_H;
      leg.add(fm);
      this.pose.add(leg);
      this.legs.push(leg);
    }
    // body: one tall white block
    this.body = boxMesh(BODY_W, BODY_H, BODY_D, white, 0, LEG_H, BODY_Z);
    this.pose.add(this.body);
    // tail: two stepped blocks at the back
    const back = BODY_Z - BODY_D / 2;
    this.pose.add(boxMesh(0.36, 0.2, 0.1, white, 0, LEG_H + BODY_H - 0.3, back - 0.04));
    this.pose.add(boxMesh(0.22, 0.14, 0.09, white, 0, LEG_H + BODY_H - 0.14, back - 0.08));
    // wings: small blocks on each side that flap on a hop
    this.wings = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (BODY_W / 2), LEG_H + BODY_H - 0.14, BODY_Z - 0.02);
      pivot.add(boxMesh(0.08, 0.22, 0.32, white, s * 0.04, -0.22, 0));
      this.pose.add(pivot);
      this.wings.push({ pivot, s });
    }

    // head: their real head, a sharp cut-out of the photo, on top of the body and always facing you; the body
    // turns underneath it
    const pm = meta || {};
    const ph = EYE_SPACING / (pm.eyeD || 0.21), pw = ph * (pm.aspect || 0.7), chin = pm.chin || [0.5, 0.82];
    this.head = new THREE.Group();          // bobs and tilts with the chicken
    this.head.position.set(0, HEAD_Y, HEAD_Z);
    this.photoPivot = new THREE.Group();    // turns to face the camera (faceCamera), round the chin
    this.head.add(this.photoPivot);
    this.photo = photoPlane(tex.photo, pw, ph);
    this.photo.position.set((0.5 - chin[0]) * pw, (chin[1] - 0.5) * ph, FORWARD);
    this.photoPivot.add(this.photo);
    // beak + wattle: orange and red blocks under their chin
    this.beak = boxMesh(0.15, 0.08, 0.13, orange, 0, -0.075, FORWARD + 0.07);
    this.photoPivot.add(this.beak);
    this.photoPivot.add(boxMesh(0.09, 0.11, 0.06, lambert({ color: WATTLE }), 0, -0.18, FORWARD + 0.05));
    this.pose.add(this.head);

    // only the big volumes cast shadows; small details are too small to matter (Gemini review F4)
    const major = new Set([this.body, this.photo, ...this.wings.map((w) => w.pivot.children[0]), ...this.legs.map((l) => l.children[0])]);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = major.has(o); o.receiveShadow = false; } });
    this.root.scale.setScalar(SCALE);

    this.yaw = 0;
    this.headYaw = 0;
    this.sq = { v: 1, vel: 0, target: 1 };   // squash spring on Y
    this.lastHopT = -9;
    this.deathT = -1;
    this.flight = null;
    this.flat = false;
  }

  reset() {
    this.yaw = 0; this.headYaw = 0;
    this.sq.v = 1; this.sq.vel = 0; this.sq.target = 1;
    this.deathT = -1; this.flight = null; this.flat = false;
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.pose.scale.set(1, 1, 1);
    this.pose.position.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
  }

  /** Turn their photo to face the camera (call every frame, after the camera moves). Lying flat when run over. */
  faceCamera(camera) {
    if (this.flat) this.photoPivot.quaternion.identity();
    else faceCamera(this.photoPivot, camera);   // always upright: heads stay straight
  }

  press() { this.sq.target = 0.82; }
  release() { this.sq.target = 1; }
  kick(v) { this.sq.vel += v; }

  /**
   * view: { x, y, z, hopK (0..1 or 1 when grounded), hopping, face, idleFor, bumpK, now, dt, title }
   */
  update(view) {
    const { dt } = view;
    // squash spring
    const s = this.sq;
    springStep(s, s.target, 380, 18, dt, 0.55, 1.45);

    this.root.position.set(view.x, view.y, view.z);

    // facing: turn toward the move; after a moment of standing still, turn back to look at the player
    let target = YAW[view.face] ?? 0;
    if (!view.hopping && view.idleFor > 0.55) target = 0;
    const turnRate = view.hopping ? 26 : 9;
    this.yaw += angleDiff(this.yaw, target) * (1 - Math.exp(-turnRate * dt));   // same feel at 30, 60 or 120 fps
    this.root.rotation.y = this.yaw;

    // the head leads the body when looking back at the camera
    const headTarget = !view.hopping && view.idleFor > 0.3 ? angleDiff(this.yaw, 0) : 0;
    this.headYaw += (headTarget - this.headYaw) * (1 - Math.exp(-14 * dt));
    this.head.rotation.y = this.headYaw;

    // squash & stretch + hop pose
    const sy = s.v * (view.hopping ? 1 + Math.sin(view.hopK * Math.PI) * 0.12 : 1);
    const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
    this.pose.scale.set(sxz, sy, sxz);
    const flap = view.hopping ? Math.sin(view.hopK * Math.PI) : 0;
    for (const w of this.wings) w.pivot.rotation.z = w.s * (0.1 + flap * 1.1 + (view.title ? Math.max(0, Math.sin(view.now * 9)) * 0.15 * (Math.sin(view.now * 0.7) > 0.6 ? 1 : 0) : 0));
    for (let i = 0; i < 2; i++) this.legs[i].rotation.x = view.hopping ? (i ? 1 : -1) * Math.sin(view.hopK * Math.PI) * 0.4 : 0;
    // idle life: a little head bob
    const idle = view.hopping ? 0 : 1;
    this.head.position.y = HEAD_Y + idle * Math.sin(view.now * 2.4) * 0.008;
    this.head.rotation.x = view.hopping ? -0.08 * flap : -0.04;
    // bump: lean into the obstacle and pop back
    this.pose.rotation.x = view.bumpK > 0 ? Math.sin(view.bumpK * Math.PI) * 0.25 : view.hopping ? Math.sin(view.hopK * Math.PI) * 0.16 : 0;
    this.pose.position.y = view.bumpK > 0 ? Math.sin(view.bumpK * Math.PI) * 0.12 : 0;
  }

  /** Death poses. kind: car | train | splash | swept | eagle; k = seconds since death */
  updateDeath(death, k, dt, baseY) {
    const p = this.pose;
    this.head.rotation.set(0, 0, 0);
    if (death.kind === 'car') {
      // pancake, face up, so you can still see who it was
      this.flat = true;
      this.root.rotation.y = 0;
      const e = Math.min(1, k / 0.08);
      p.rotation.x = -Math.PI / 2 * e;
      p.scale.set(1.25, 1.25, 1 - 0.86 * e);
      p.position.set(0, 0.03, 0.04 * e);
      this.root.position.y = baseY;
    } else if (death.kind === 'train') {
      if (!this.flight) this.flight = { vx: death.dir * 16, vy: 7, vz: -1.5, spin: 14 };
      const f = this.flight;
      f.vy -= 22 * dt;
      this.root.position.x += f.vx * dt;
      this.root.position.y += f.vy * dt;
      this.root.position.z += f.vz * dt;
      p.rotation.z += f.spin * dt * -death.dir;
      p.rotation.x += f.spin * 0.6 * dt;
      if (k > 2) this.root.visible = false;
    } else if (death.kind === 'splash' || death.kind === 'swept') {
      const e = Math.min(1, k / 0.6);
      this.root.position.y = baseY - 0.15 - e * e * 1.0;
      p.rotation.z = Math.sin(k * 18) * 0.25 * (1 - e);
      p.rotation.x = -0.4 * e;
      if (k > 0.9) this.root.visible = false;
    } else if (death.kind === 'eagle') {
      // pinned under the dog (the chaser): squashed, face still peeking out toward the camera
      const e = Math.min(1, k / 0.08);
      p.scale.set(1 + 0.12 * e, 1 - 0.3 * e, 1 + 0.12 * e);
      p.rotation.x = -0.32 * e;                 // knocked back: the face tips up toward the camera
      p.rotation.z = Math.sin(k * 14) * 0.06;
      this.root.rotation.y = 0;
    }
  }
}
