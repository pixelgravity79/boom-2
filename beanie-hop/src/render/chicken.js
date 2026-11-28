// The hero: a blocky white chicken whose head is a real person's head from a photo, round and sculpted in 3D.
// The body is the classic voxel chicken (a tall white block, little wings, a tail, orange legs). On top sits a
// round head (src/render/head.js) in their skin colour, with ears and their face moulded onto its front; their
// real beanie or hair covers it, made from the same photo. The chicken's beak and wattle sit on the chin. Each
// character (src/characters.js) picks the face and how their hat or hair sits.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { roundHead, cover, ringlets } from './head.js';

const HEAD_A = 0.29, HEAD_B = 0.42, HEAD_C = 0.37;   // round head: half width, half height, half depth (a real head is deeper than wide)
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
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** sRGB [r, g, b] in 0..1 (from face_meta.json) -> THREE.Color / CSS colour. */
const srgb = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
const css = (c) => `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;

/** A few stray strands standing up from the crown, like the real cowlick in the photo. */
function cowlick(color, top) {
  const parts = [];
  for (const [x, z, h, lean, curl] of [[-0.05, -0.02, 0.2, -0.5, 0.6], [-0.01, -0.06, 0.24, -0.25, -0.5], [0.04, -0.03, 0.17, 0.35, 0.7],
    [0.0, 0.02, 0.14, 0.1, -0.8], [-0.08, -0.08, 0.13, -0.8, 0.4]]) {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3(x + Math.sin(lean) * h * t + curl * 0.05 * t * t, top - 0.03 + Math.cos(lean) * h * t - 0.05 * t * t, z - 0.06 * t + curl * 0.03 * t * t));
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.009, 4, false));
  }
  const m = new THREE.Mesh(mergeGeometries(parts), lambert({ color, emissive: color, emissiveIntensity: 0.2 }));
  m.castShadow = true;
  return m;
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
export class Chicken {
  /**
   * char: { id, tex: { cutout, knit (beanie) or hair } (THREE.Textures), meta (face_meta.json),
   *         look: { cover: 'knit' | 'hair', back / side (how far down the head it comes at the back / over the ears),
 *                 cuff (share of the beanie's yarn texture that is cuff), cuffAng (cuff height), slouch, thick, lift,
 *                 mess, flare, hang, curls (ringlets),
 *                 topper: 'pom' | 'cowlick', pomColors } }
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

    // head: round, in their own skin colour, with their face moulded onto its front
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const knit = look.cover === 'knit', hair = look.cover === 'hair';
    const skin = meta && meta.skin ? meta.skin : [0.82, 0.66, 0.58];
    const pal = meta && meta.palette ? meta.palette : [[0.2, 0.15, 0.1], [0.35, 0.25, 0.18], [0.55, 0.42, 0.3]];
    const A = HEAD_A, B = HEAD_B, Cc = HEAD_C;
    const lum = 0.3 * skin[0] + 0.59 * skin[1] + 0.11 * skin[2];
    const glow = 0.24 + 0.35 * Math.max(0, 0.55 - lum);   // darker photos get a little more light on the face
    let under = null;   // under the hair the scalp is hair-coloured, so gaps between strands don't show skin
    if (hair && typeof document !== 'undefined') {
      under = document.createElement('canvas');
      under.width = under.height = 4;
      const g = under.getContext('2d');
      g.fillStyle = css(pal[0]); g.fillRect(0, 0, 4, 4);
    }
    const backFrac = look.back || 0.56;
    const H = roundHead({ a: A, b: B, c: Cc, cutout: tex.cutout, depth: meta && meta.depth, relief: RELIEF, emissive: glow,
      featherColor: css(skin), baseEmissive: glow, capImg: under, capFrac: hair ? (look.side || backFrac) - 0.06 : 0 });
    this.head = new THREE.Group();
    this.head.position.set(0, HEAD_Y, HEAD_Z);
    H.group.position.y = B;
    this.head.add(H.group);
    this.faceMat = H.faceMat;
    this.face = H.face;
    // ears, halfway between the eyes and the nose (a beanie is pulled down over them; long hair hides them)
    if (!look.curls && !knit && meta && meta.eyeL) {
      const v = (meta.eyeL[1] + meta.nose[1]) / 2;
      const earMat = lambert({ color: srgb(skin).multiplyScalar(0.93), emissive: srgb(skin), emissiveIntensity: glow * 0.85 });
      for (const sgn of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), earMat);
        ear.scale.set(0.032, 0.08, 0.056);
        ear.position.set(sgn * (A - 0.006), B + (0.5 - v) * 2 * B, -0.03);
        ear.rotation.y = sgn * 0.35;
        this.head.add(ear);
      }
    }
    let top = 2 * B;
    const edge = meta && meta.cover && meta.cover.edge;
    if (knit || hair) {   // their real beanie or hair, made from the photo, meeting the forehead where the real one does
      const C = cover({ style: knit ? 'knit' : 'hair', a: A, b: B, c: Cc, edge, tex: knit ? tex.knit : tex.hair, cutout: tex.cutout, emissive: glow,
        cuff: look.cuff || 0.34, cuffAng: look.cuffAng || 0.48, backFrac, sideFrac: look.side || null, slouch: look.slouch || 0,
        thick: look.thick || (knit ? 0.014 : 0.02), lift: look.lift ?? 0.04, mess: look.mess || 0, flare: look.flare || 0, hang: look.hang || 0 });
      C.group.position.y = B;
      this.head.add(C.group);
      this.hat = C.mesh;
      top = B + C.crownY;
    }
    if (look.curls) {   // long curly hair: ringlets falling past the shoulders
      const r = ringlets({ a: A, b: B, c: Cc, colors: pal.map((c) => srgb(c)), standOff: (look.thick || 0.06) + (look.flare || 0) * 0.3, reach: (look.hang || 0.3) + 0.1, glow });
      r.position.y = B;
      this.head.add(r);
      this.curlsMesh = r;
    }
    if (look.topper === 'pom') {
      const pom = new THREE.Mesh(pomPom(0.12, look.pomColors || [0xd9303c, 0xf4f1ec]), vc);
      pom.position.set(0, top + 0.07, -0.03);
      pom.castShadow = true;
      this.head.add(pom);
    } else if (look.topper === 'cowlick') {
      this.head.add(cowlick(srgb(pal[1]), top));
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
