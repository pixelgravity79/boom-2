// The hero: a chicken whose head is a real person's head from a photo, rounded and sculpted in 3D.
// The face is moulded onto the front of a round head (src/render/head.js): it follows the head's curve and
// the photo's own depth. Their beanie or hair wraps the head as real 3D shapes, and the comb, beak and
// wattle sit on top. Each character (src/characters.js) picks the textures, a body (feathers, a tee, a
// puffer jacket), what covers the head (knit, hair, curls) and a topper (comb, cowlick, pom-pom).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { roundHead, capShell, cuffBand, capAngle } from './head.js';

const HEAD_A = 0.38, HEAD_B = 0.46, HEAD_C = 0.34;   // round head: half width, half height, half depth
const SCALE = 1.1;
export const RELIEF = 0.3;   // how far faces stand out from the round head: share of the measured depth
const BODY_W = 0.5, BODY_H = 0.4, BODY_D = 0.54;
const LEG_H = 0.15;
const YAW = { f: 0, b: Math.PI, l: -Math.PI / 2, r: Math.PI / 2 };

const lambert = (opts) => new THREE.MeshLambertMaterial(opts);
const boxMesh = (w, h, d, mat, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
const roundMesh = (w, h, d, r, mat, x, y, z) => {   // soft-cornered box, bottom-centre at (x, y, z)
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

function canvasTex(size, draw, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}

function pufferTexture(hex) {
  const base = '#' + new THREE.Color(hex).getHexString();
  return canvasTex(32, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 32, 32);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (let y = 0; y < 32; y += 8) g.fillRect(0, y + 1, 32, 3);   // puffy highlight on each baffle
    g.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 7; y < 32; y += 8) g.fillRect(0, y, 32, 1);       // stitch line
  });
}

let featherTex = null;
function featherTexture() {   // white with soft scalloped feather rows
  if (featherTex) return featherTex;
  featherTex = canvasTex(32, (g) => {
    g.fillStyle = '#f8f5ef'; g.fillRect(0, 0, 32, 32);
    g.strokeStyle = 'rgba(150,138,118,0.28)';
    g.lineWidth = 1;
    for (let y = 0; y < 40; y += 8) {
      for (let x = (y / 8) % 2 ? 4 : 0; x < 40; x += 8) { g.beginPath(); g.arc(x, y, 4, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    }
  }, 2);
  return featherTex;
}

/** The hat / hair pattern for the round head. A knit's photo strip also has the old cuff bands on its top
 *  and bottom, so only its speckled middle is used, with ribs that run from the cuff up to the crown. */
function capSource(img, knit) {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  if (knit) {
    g.drawImage(img, 0, img.height * 0.32, img.width, img.height * 0.36, 0, 0, S, S);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 0; x < S; x += 8) g.fillRect(x, 0, 2, S);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 4; x < S; x += 8) g.fillRect(x, 0, 2, S);
  } else g.drawImage(img, 0, 0, S, S);
  return cv;
}
const repeatTex = (cv, rx, ry) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
};

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();

export class Chicken {
  /**
   * char: { id, tex: { cutout, top, ... } (THREE.Textures), meta (face_meta.json),
   *         look: { body: 'feathers' | 'tee' | 'puffer', bodyColor, cover: 'knit' | 'hair', cuffLine,
   *                 topper: 'comb' | 'tuft' | 'pom', hairColor, hairColor2, curls, pomColors } }
   */
  constructor(char) {
    const { tex, meta } = char;
    const look = char.look || {};
    this.charId = char.id;
    this.root = new THREE.Group();       // world position + facing
    this.pose = new THREE.Group();       // squash & stretch, death poses
    this.root.add(this.pose);

    const feathers = lambert({ map: featherTexture() });
    const orange = lambert({ color: PAL.orange });
    const red = lambert({ color: PAL.red });
    const bodyMat = look.body === 'tee' ? lambert({ color: look.bodyColor || 0xd8262e })
      : look.body === 'puffer' ? lambert({ map: pufferTexture(look.bodyColor || 0x8b9099) })
      : feathers;
    const wingMat = look.body === 'puffer' ? bodyMat : feathers;   // puffer sleeves; a tee leaves feathery wings out
    const vc = lambert({ vertexColors: true });                    // merged detail meshes
    this.mats = { feathers, orange, red, body: bodyMat };

    // legs + three-toed feet (one merged mesh per foot)
    this.legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.12, LEG_H, 0.02);
      leg.add(roundMesh(0.06, LEG_H, 0.06, 0.02, orange, 0, -LEG_H, 0));
      const foot = new VoxelBuilder();
      for (const dx of [-0.05, 0, 0.05]) foot.box(0.04, 0.035, 0.13, dx, 0, 0.06 + (dx ? -0.01 : 0), PAL.orange, NO_BOTTOM);
      foot.box(0.035, 0.03, 0.07, 0, 0, -0.04, shade(PAL.orange, 0.85), NO_BOTTOM);
      const fm = new THREE.Mesh(foot.build(), vc);
      fm.position.y = -LEG_H;
      leg.add(fm);
      this.pose.add(leg);
      this.legs.push(leg);
    }
    // body: soft-cornered, no hard edges
    this.body = roundMesh(BODY_W, BODY_H, BODY_D, 0.12, bodyMat, 0, LEG_H, -0.04);
    this.pose.add(this.body);
    const front = -0.04 + BODY_D / 2;
    if (look.body === 'tee') {
      const c = look.bodyColor || 0xd8262e;
      this.pose.add(roundMesh(BODY_W + 0.014, 0.06, BODY_D + 0.014, 0.03, lambert({ color: shade(c, 0.78) }), 0, LEG_H, -0.04));   // hem
    } else if (look.body === 'puffer') {
      this.pose.add(boxMesh(0.026, BODY_H - 0.1, 0.012, lambert({ color: 0x2b2d33 }), 0, LEG_H + 0.05, front + 0.004));         // zip
      this.pose.add(ball(0.03, lambert({ color: 0xb8bec6 }), 0, LEG_H + BODY_H - 0.11, front + 0.012, 1, 1, 0.5));            // zip pull
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 10, 24), lambert({ map: pufferTexture(shade(look.bodyColor || 0x8b9099, 0.8)) }));
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, LEG_H + BODY_H - 0.02, -0.02);
      this.pose.add(collar);                                                                                                  // stand collar
    } else {
      this.pose.add(ball(0.26, feathers, 0, LEG_H + BODY_H - 0.04, -0.02, 1, 0.35, 1));        // neck ruff
      this.pose.add(ball(0.17, lambert({ color: 0xfbf9f4 }), 0, LEG_H + 0.2, front - 0.02, 1, 0.9, 0.45)); // fluffy chest
    }
    // tail: three fanned, rounded feathers
    const tail = new THREE.Group();
    tail.position.set(0, LEG_H + 0.26, -0.3);
    for (const [rz, h] of [[-0.38, 0.22], [0, 0.27], [0.38, 0.22]]) {
      const f = roundMesh(0.09, h, 0.06, 0.03, feathers, Math.sin(rz) * 0.05, 0, 0);
      f.rotation.set(-0.5, 0, rz);
      tail.add(f);
    }
    this.pose.add(tail);
    // wings: a rounded main wing with a layer of longer flight feathers; tees add a sleeve on top
    this.wings = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (BODY_W / 2), LEG_H + BODY_H - 0.06, -0.06);
      pivot.add(roundMesh(0.07, 0.24, 0.3, 0.035, wingMat, s * 0.035, -0.24, 0.02));
      if (look.body !== 'puffer') pivot.add(roundMesh(0.06, 0.12, 0.2, 0.03, lambert({ map: featherTexture(), color: 0xe6e1d6 }), s * 0.04, -0.3, -0.1));
      if (look.body === 'tee') pivot.add(roundMesh(0.085, 0.1, 0.32, 0.04, lambert({ color: look.bodyColor || 0xd8262e }), s * 0.035, -0.09, 0.02));
      this.pose.add(pivot);
      this.wings.push({ pivot, s });
    }

    // head: round, with the face moulded onto its front
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const capFrac = look.cover === 'knit' ? (look.cuffLine || 0.4) + 0.06 : look.curls ? 0.5 : look.cover === 'hair' ? 0.5 : 0;
    const A = HEAD_A, B = HEAD_B, Cc = HEAD_C;
    const knit = look.cover === 'knit';
    const capCv = tex.top && tex.top.image ? capSource(tex.top.image, knit) : null;
    const H = roundHead({ a: A, b: B, c: Cc, cutout: tex.cutout, depth: meta && meta.depth, relief: RELIEF, capImg: capCv, capFrac, emissive: 0.24 });
    this.head = new THREE.Group();
    this.head.position.set(0, LEG_H + BODY_H - 0.06, 0.03);
    H.group.position.y = B;
    this.head.add(H.group);
    this.faceMat = H.faceMat;
    this.face = H.face;
    let top = 2 * B;
    if (knit && capCv) {   // a knitted dome hugging the head, with a rolled, ribbed cuff
      const dome = capShell(A, B, Cc, capFrac, lambert({ map: repeatTex(capCv, 5, 2) }), { grow: 0.025, gap: 1.6 });
      const cuff = cuffBand(A, B, Cc, capFrac, lambert({ map: repeatTex(capCv, 7, 0.5), color: 0xd8d8d8 }), { height: 0.12, out: 0.045, gap: 1.5 });
      dome.position.y = B;
      cuff.position.y += B;
      this.head.add(dome, cuff);
      top = 2 * B + 0.025;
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

    // topper: a rounded comb, a cowlick, or a pom-pom
    if (look.topper === 'pom') {
      const [pc, pc2] = look.pomColors || [0xe8424b, 0xffffff];
      const list = [[0, top + 0.1, -0.02, 0.13]];
      for (const [x, y, z] of [[-0.08, 0.16, 0.06], [0.07, 0.17, -0.08], [0.09, 0.14, 0.07], [-0.08, 0.13, -0.07], [0, 0.22, 0.02], [0.02, 0.1, 0.11]]) list.push([x, top + y, z, 0.045]);
      this.head.add(new THREE.Mesh(blobs(list, [pc, pc2]), vc));
    } else {
      const back = look.topper === 'tuft' ? -0.08 : 0;
      for (const [z, r, h] of [[0.1, 0.06, 0.9], [-0.02, 0.075, 1.15], [-0.14, 0.055, 0.85]]) this.head.add(ball(r, red, 0.02, top + r * h * 0.55, z + back, 0.65, h, 1));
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
    // beak (a rounded cone) + wattle, on the chin of the moulded face
    const chin = meta && meta.chin ? meta.chin : [0.55, 0.9];
    const at = H.surface(chin[0], Math.min(0.97, chin[1] + 0.03));
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.17, 10), orange);
    beak.rotation.x = Math.PI / 2 + 0.15;
    beak.position.set(at.x, at.y + B - 0.02, at.z + 0.07);
    beak.scale.set(1.15, 1, 0.8);
    this.beak = beak;
    this.head.add(beak);
    this.head.add(ball(0.04, red, at.x - 0.02, at.y + B - 0.1, at.z + 0.02, 1, 1.3, 0.8));
    this.head.add(ball(0.035, red, at.x + 0.025, at.y + B - 0.11, at.z + 0.015, 1, 1.25, 0.8));
    this.pose.add(this.head);

    // only the big volumes cast shadows; small details are too small to matter (Gemini review F4)
    const major = new Set([this.body, H.base, ...this.wings.map((w) => w.pivot.children[0]), ...this.legs.map((l) => l.children[0])]);
    if (this.curlsMesh) major.add(this.curlsMesh);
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
    this.head.position.y = LEG_H + BODY_H - 0.05 + idle * Math.sin(view.now * 2.4) * 0.008;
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
