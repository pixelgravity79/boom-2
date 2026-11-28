// The hero: a blocky white chicken whose head is a real person's head from a photo, round and sculpted in 3D.
// The body is the classic voxel chicken (a tall white block, little wings, a tail, orange legs). On top sits a
// round head (src/render/head.js) with the person's face moulded onto its front; their beanie or hair wraps
// it as real 3D shapes, and the chicken's comb, beak and wattle sit on it. Each character (src/characters.js)
// picks the face, what covers the head (knit, hair, curls) and a topper (comb, cowlick, pom-pom).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { roundHead, capShell, beanie } from './head.js';

const HEAD_A = 0.36, HEAD_B = 0.42, HEAD_C = 0.33;   // round head: half width, half height, half depth
const SCALE = 1.1;
export const RELIEF = 0.3;   // how far faces stand out from the round head: share of the measured depth
const BODY_W = 0.56, BODY_H = 0.6, BODY_D = 0.52, BODY_Z = -0.05;
const LEG_H = 0.15;
const HEAD_Y = LEG_H + BODY_H - 0.1;   // the bottom of the round head, tucked into the body
const HEAD_Z = 0.04;
const WHITE = 0xfbf9f4, LEG = 0xe0632e, WATTLE = 0xd8452c;
const YAW = { f: 0, b: Math.PI, l: -Math.PI / 2, r: Math.PI / 2 };

const lambert = (opts) => new THREE.MeshLambertMaterial(opts);
const boxMesh = (w, h, d, mat, x, y, z) => {   // bottom-centre at (x, y, z)
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
/** Many small spheres in two colours merged into one mesh (curls, pom-poms). */
function blobs(list, colors) {
  const parts = list.map(([x, y, z, r], i) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    const col = new THREE.Color(colors[i % 3 ? 0 : 1]);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < arr.length; k += 3) { arr[k] = col.r; arr[k + 1] = col.g; arr[k + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  });
  return mergeGeometries(parts);
}
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** The hair pattern for the round head, as a small canvas. */
function capSource(img) {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  cv.getContext('2d').drawImage(img, 0, 0, S, S);
  return cv;
}

/** A yarn pom-pom: a dense ball of short strands in two colours, fluffed out in every direction. */
function pomPom(r, colors, seed = 3) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const parts = [], strand = new THREE.CylinderGeometry(0.012, 0.02, 1, 5, 1);
  strand.translate(0, 0.5, 0);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), q = new THREE.Quaternion();
  const n = 260;
  for (let i = 0; i < n; i++) {
    const yy = 1 - (2 * (i + 0.5)) / n, rr = Math.sqrt(1 - yy * yy), ph = i * 2.39996 + rnd() * 0.5;
    dir.set(Math.cos(ph) * rr + (rnd() - 0.5) * 0.25, yy + (rnd() - 0.5) * 0.25, Math.sin(ph) * rr + (rnd() - 0.5) * 0.25).normalize();
    const g = strand.clone();
    g.scale(1, r * (0.42 + rnd() * 0.3), 1);
    q.setFromUnitVectors(up, dir);
    g.applyQuaternion(q);
    g.translate(dir.x * r * 0.5, dir.y * r * 0.5, dir.z * r * 0.5);
    const col = new THREE.Color(colors[rnd() < 0.5 ? 0 : 1]).multiplyScalar(0.85 + rnd() * 0.15);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < arr.length; k += 3) { arr[k] = col.r; arr[k + 1] = col.g; arr[k + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    parts.push(g);
  }
  const core = new THREE.IcosahedronGeometry(r * 0.85, 2);
  const cc = new THREE.Color(colors[1]).multiplyScalar(0.75), ca = new Float32Array(core.attributes.position.count * 3);
  for (let k = 0; k < ca.length; k += 3) { ca[k] = cc.r; ca[k + 1] = cc.g; ca[k + 2] = cc.b; }
  core.setAttribute('color', new THREE.BufferAttribute(ca, 3));
  core.deleteAttribute('uv'); core.deleteAttribute('normal');
  parts.push(core);
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  geo.computeVertexNormals();
  return geo;
}
const repeatTex = (cv, rx, ry) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
};

export class Chicken {
  /**
   * char: { id, tex: { cutout, top (hair), knit (beanie) } (THREE.Textures), meta (face_meta.json),
   *         look: { cover: 'knit' | 'hair', cuff (share of the hat that is folded cuff), slouch, topper: 'comb' | 'tuft' | 'pom',
 *                 hairColor, hairColor2, curls, pomColors } }
   */
  constructor(char) {
    const { tex, meta } = char;
    const look = char.look || {};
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

    // head: round, the person's face moulded onto its front
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const knit = look.cover === 'knit';
    const capFrac = look.curls ? 0.5 : look.cover === 'hair' ? 0.5 : 0;
    const A = HEAD_A, B = HEAD_B, Cc = HEAD_C;
    const capCv = !knit && tex.top && tex.top.image ? capSource(tex.top.image) : null;
    const H = roundHead({ a: A, b: B, c: Cc, cutout: tex.cutout, depth: meta && meta.depth, relief: RELIEF, capImg: capCv, capFrac, emissive: 0.24 });
    this.head = new THREE.Group();
    this.head.position.set(0, HEAD_Y, HEAD_Z);
    H.group.position.y = B;
    this.head.add(H.group);
    this.faceMat = H.faceMat;
    this.face = H.face;
    let top = 2 * B;
    if (knit) {   // their real beanie: knitted from the photo's own yarn, with a folded cuff and their hat's front
      const hat = beanie({ a: A, b: B, c: Cc, edge: meta && meta.hat && meta.hat.edge, cuff: look.cuff || 0.34,
        lift: look.slouch ? 0.07 : 0.045, slouch: look.slouch || 0, knit: tex.knit, cutout: tex.cutout, emissive: 0.24 });
      hat.group.position.y = B;
      this.head.add(hat.group);
      this.hat = hat.hat;
      top = B + hat.crownY;
    } else if (look.cover === 'hair' && capCv) {   // hair standing a little proud of the head
      const shell = capShell(A, B, Cc, capFrac, lambert({ map: repeatTex(capCv, 3, 1.5) }), { grow: 0.04, gap: look.curls ? 1.9 : 1.75 });
      shell.position.y = B;
      this.head.add(shell);
      top = 2 * B + 0.035;
    }
    if (look.curls) {                      // round curls framing the face and falling to the shoulders
      const list = [];
      for (const s of [-1, 1]) {
        for (const [y, z, r] of [[0.66, 0.06, 0.08], [0.62, -0.12, 0.09], [0.42, 0.08, 0.085], [0.38, -0.1, 0.1],
          [0.16, 0.04, 0.09], [0.13, -0.14, 0.095], [-0.06, 0.0, 0.085], [-0.1, -0.16, 0.09]]) {
          list.push([s * (A * Math.sqrt(Math.max(0.2, 1 - ((y * 2 * B - B) / B) ** 2)) + r * 0.3), y * 2 * B, z, r]);
        }
      }
      for (const [x, y] of [[-0.24, 0.66], [0, 0.72], [0.24, 0.66], [-0.22, 0.4], [0.03, 0.42], [0.25, 0.38], [-0.15, 0.14], [0.14, 0.12]]) {
        list.push([x, y * 2 * B, -(Cc * 0.85), 0.11]);
      }
      const curls = new THREE.Mesh(blobs(list, [look.hairColor || 0x6a4128, look.hairColor2 || 0x8e5a36]), vc);
      curls.castShadow = true;
      this.head.add(curls);
      this.curlsMesh = curls;
    }

    // topper: the chicken's red comb (a block, like any good voxel chicken), a cowlick, or a pom-pom
    if (look.topper === 'pom') {
      const pom = new THREE.Mesh(pomPom(0.12, look.pomColors || [0xd9303c, 0xf4f1ec]), vc);
      pom.position.set(0, top + 0.07, -0.03);
      pom.castShadow = true;
      this.head.add(pom);
    } else {
      const zc = look.topper === 'tuft' ? -0.1 : 0.02;
      this.head.add(boxMesh(0.13, 0.15, 0.26, red, 0, top - 0.05, zc));
    }
    if (look.topper === 'tuft') {
      const hair = lambert({ color: look.hairColor || 0x3a2a1c });
      for (const [x, h, rz, rx] of [[-0.06, 0.2, 0.35, 0.25], [-0.02, 0.26, 0.05, 0.3], [0.03, 0.18, -0.3, 0.2]]) {
        const strand = new THREE.Mesh(new THREE.ConeGeometry(0.03, h, 6), hair);
        strand.position.set(x, top + h * 0.4 - 0.04, 0.14);
        strand.rotation.set(rx, 0, rz);
        this.head.add(strand);
      }
    }
    // beak + wattle: orange and red blocks on the chin of the moulded face
    const chin = meta && meta.chin ? meta.chin : [0.55, 0.9];
    const at = H.surface(chin[0], Math.min(0.97, chin[1] + 0.03));
    this.beak = boxMesh(0.17, 0.09, 0.15, orange, at.x, at.y + B - 0.05, at.z + 0.03);
    this.head.add(this.beak);
    this.head.add(boxMesh(0.1, 0.13, 0.07, lambert({ color: WATTLE }), at.x, at.y + B - 0.17, at.z + 0.02));
    this.pose.add(this.head);

    // only the big volumes cast shadows; small details are too small to matter (Gemini review F4)
    const major = new Set([this.body, H.base, ...this.wings.map((w) => w.pivot.children[0]), ...this.legs.map((l) => l.children[0])]);
    if (this.curlsMesh) major.add(this.curlsMesh);
    if (this.hat) major.add(this.hat);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = major.has(o); o.receiveShadow = false; } });
    this.root.scale.setScalar(SCALE);

    this.yaw = 0;
    this.headYaw = 0;
    this.sq = { v: 1, vel: 0, target: 1 };   // squash spring on Y
    this.lastHopT = -9;
    this.deathT = -1;
    this.flight = null;
  }

  reset() {
    this.yaw = 0; this.headYaw = 0;
    this.sq.v = 1; this.sq.vel = 0; this.sq.target = 1;
    this.deathT = -1; this.flight = null;
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.pose.scale.set(1, 1, 1);
    this.pose.position.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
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
    // idle life: breathing, a little head bob and the odd curious tilt
    const idle = view.hopping ? 0 : 1;
    this.head.position.y = HEAD_Y + idle * Math.sin(view.now * 2.4) * 0.008;
    this.head.rotation.z = idle * Math.sin(view.now * 0.9) * 0.05 * (Math.sin(view.now * 0.31) > 0.4 ? 1 : 0.2);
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
