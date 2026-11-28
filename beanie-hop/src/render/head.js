// Round 3D heads. A smooth egg-shaped head wrapped in the character's hair / knit (on top) and white feathers
// or fur (below), with the face cut-out moulded onto its front: it follows the curve of the head plus the
// photo's own depth (nose, brow, cheeks), and fades out softly where the head turns away.
import * as THREE from 'three';
import { decodeDepth, sampleDepth } from './relief.js';

const lambert = (o) => new THREE.MeshLambertMaterial(o);

/** Polar angle (0 at the crown) of the line `frac` of the head's height down from the top. */
export const capAngle = (frac) => Math.acos(1 - 2 * Math.min(Math.max(frac, 0), 1));

/** Point on an ellipsoid's front surface (or 0 outside its outline). x, y relative to the head's centre. */
export function frontZ(a, b, c, x, y) {
  const r2 = (x / a) ** 2 + (y / b) ** 2;
  return r2 < 1 ? c * Math.sqrt(1 - r2) : 0;
}

/** Equirectangular wrap: the cap (hair / knit / fur image) down to `capFrac`, plain white feathers below. */
function wrapTexture(capImg, capFrac, featherColor = '#fbf9f4') {
  if (typeof document === 'undefined') return null;   // unit tests (no canvas): plain material
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = featherColor; g.fillRect(0, 0, W, H);
  if (capImg && capFrac > 0) {
    const edge = (capAngle(capFrac) / Math.PI) * H;
    g.save();
    g.beginPath(); g.moveTo(0, 0);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, edge + Math.sin(x * 0.09) * 4 + Math.sin(x * 0.023) * 3);
    g.lineTo(W, 0); g.closePath(); g.clip();
    for (let x = 0; x < W; x += 128) for (let y = 0; y < edge + 12; y += 128) g.drawImage(capImg, x, y, 128, 128);
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * opts: { a, b, c (semi-axes: half width, half height, half depth), cutout (face texture with alpha),
 *         depth (from *_face_meta.json), relief (share of measured depth), capImg, capFrac, emissive }
 * Returns { group, face, surface(u, v) -> point on the moulded face in head coordinates }.
 * The group's origin is the centre of the head.
 */
export function roundHead({ a, b, c, cutout, depth, relief = 0.3, capImg, capFrac = 0, emissive = 0.14, featherColor }) {
  const group = new THREE.Group();
  const skull = new THREE.SphereGeometry(1, 48, 32);
  skull.scale(a, b, c);
  const base = new THREE.Mesh(skull, lambert({ map: wrapTexture(capImg, capFrac, featherColor) }));
  base.castShadow = true;
  group.add(base);

  const D = depth && depth.data ? decodeDepth(depth) : null;
  const gw = D ? D.w : 40, gh = D ? D.h : 48;
  const plane = new THREE.PlaneGeometry(2 * a, 2 * b, gw - 1, gh - 1);   // rows from the top, like the depth map
  const pos = plane.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = frontZ(a, b, c, pos.getX(i), pos.getY(i));
    pos.setZ(i, z + (D ? D.a[i] * 2 * b * relief : 0) + 0.004);
  }
  plane.computeVertexNormals();
  const faceMat = lambert({
    map: cutout || null, transparent: true, alphaTest: 0.02, emissive: 0xffffff, emissiveMap: cutout || null, emissiveIntensity: emissive,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const face = new THREE.Mesh(plane, faceMat);
  face.renderOrder = 1;
  group.add(face);

  const surface = (u, v) => {
    const x = (u - 0.5) * 2 * a, y = (0.5 - v) * 2 * b;
    return new THREE.Vector3(x, y, frontZ(a, b, c, x, y) + (D ? sampleDepth(D, u, v) * 2 * b * relief : 0));
  };
  return { group, base, face, faceMat, surface };
}

/** A shell over the top of the head (hair volume, a beanie's dome), open at the front so the face shows. */
export function capShell(a, b, c, capFrac, material, { grow = 0.035, gap = 1.9, extra = 0.1 } = {}) {
  const g = new THREE.SphereGeometry(1, 40, 18, Math.PI / 2 + gap / 2, Math.PI * 2 - gap, 0, Math.min(Math.PI, capAngle(capFrac) + extra));
  g.scale(a + grow, b + grow * 0.8, c + grow);
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}

let stitchBump = null;
/** Knit stitch relief (columns of V-shaped stitches), 8 x 8 stitches per tile, for a bump map. */
function stitchTexture() {
  if (stitchBump || typeof document === 'undefined') return stitchBump;
  const N = 64, st = 8, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.abs((x % st + 0.5) / st - 0.5);              // 0 between a stitch's two legs, 0.5 between columns
      const gy = ((y + d * st) % st) / st;                        // legs lean in: a V
      const h = Math.sin(Math.PI * 2 * d) * (0.72 + 0.28 * Math.sin(Math.PI * gy));
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(40 + 215 * Math.max(0, h));
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  stitchBump = new THREE.CanvasTexture(cv);
  stitchBump.wrapS = stitchBump.wrapT = THREE.RepeatWrapping;
  stitchBump.repeat.set(8, 4);   // 64 x 32 stitches round the hat, matching the knit texture's stitch grid
  return stitchBump;
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/**
 * A real knitted beanie, shaped round the head (whose centre is the origin):
 *  - a soft dome a little taller than the head, slouching back if asked;
 *  - a thick folded cuff with a ledge where it turns up, and a rounded lower edge resting on the head;
 *  - a lower edge that follows the real hat's brim across the forehead (edge: v down the face texture at evenly
 *    spaced u, from tools/make_face.py) and sits level round the back (backFrac of the head's height down).
 * knit: the real hat's yarn unwrapped from crown (top) to brim (bottom). The front also shows the photo's own
 * hat (cutout), fading into the knit toward the sides, so a logo or a pattern stays where it really is.
 * Returns { group, crownY, edgeTheta(phi) }.
 */
export function beanie({ a, b, c, edge = null, backFrac = 0.56, cuff = 0.34, thick = 0.02, cuffThick = 0.05,
  lift = 0.05, slouch = 0, knit = null, cutout = null, emissive = 0.24 }) {
  const thetaBack = capAngle(backFrac);
  const E = (u) => {   // the photo's brim height at u (a little low, so no photo hat peeks out under the knit)
    const t = Math.min(0.85, Math.max(0.15, u)) * (edge.length - 1), i = Math.min(edge.length - 2, Math.floor(t));
    return edge[i] + (edge[i + 1] - edge[i]) * (t - i) + 0.008;
  };
  const edgeTheta = (phi) => {
    if (!edge) return thetaBack;
    let lo = 0.3, hi = 2.3;
    for (let k = 0; k < 32; k++) {
      const th = (lo + hi) / 2;
      if (0.5 - 0.5 * Math.cos(th) < E(0.5 + 0.5 * Math.sin(th) * Math.sin(phi))) lo = th; else hi = th;
    }
    const w = 1 - smooth(0.6, 1.25, Math.abs(phi));
    return thetaBack + ((lo + hi) / 2 - thetaBack) * w;
  };
  const sc = 1 - cuff;
  const T = (s, phi) => {   // how far the knit stands off the head
    let t;
    if (s < sc - 0.004) t = thick;
    else if (s < sc + 0.02) t = thick + (cuffThick * 0.82 - thick) * Math.sin(((s - sc + 0.004) / 0.024) * Math.PI / 2);   // the fold
    else {
      const w = (s - sc) / cuff, end = Math.min(1, (1 - s) / 0.05);
      t = cuffThick * (0.82 + 0.18 * Math.sin(Math.PI * w)) * Math.sqrt(1 - (1 - end) ** 2);
    }
    t += lift * Math.max(0, 1 - s / 0.45) ** 2;                              // a little room at the crown
    t += 0.005 * Math.sin(6 * phi + 9 * s) * Math.sin(Math.PI * s);          // soft fabric unevenness
    return Math.max(0.006, t);
  };
  // rows from the crown (s = 0) to the brim (s = 1), packed tighter at the fold and the rounded lower edge
  const S = new Set();
  for (let i = 0; i <= 40; i++) S.add(+(i / 40).toFixed(4));
  for (const x of [sc - 0.004, sc + 0.002, sc + 0.008, sc + 0.014, sc + 0.02, 0.97, 0.985, 0.995]) S.add(+x.toFixed(4));
  const rows = [...S].sort((p, q) => p - q);
  const NP = 96;
  const pos = [], uv = [], photoUv = [], alpha = [], idx = [];
  const n = new THREE.Vector3();
  for (let j = 0; j <= NP; j++) {
    const phi = -Math.PI + (j / NP) * Math.PI * 2;
    const te = edgeTheta(phi);
    for (const s of rows) {
      const th = Math.max(1e-3, s * te);
      const x0 = a * Math.sin(th) * Math.sin(phi), y0 = b * Math.cos(th), z0 = c * Math.sin(th) * Math.cos(phi);
      n.set(x0 / (a * a), y0 / (b * b), z0 / (c * c)).normalize();
      const k = Math.max(0, 1 - s / 0.6) ** 2, t = T(s, phi);
      pos.push(x0 + n.x * t, y0 + n.y * t - slouch * 0.3 * k, z0 + n.z * t - slouch * k);
      uv.push(j / NP, 1 - s);
      photoUv.push(0.5 + x0 / (2 * a), 0.5 + y0 / (2 * b));
      alpha.push((1 - smooth(0.45, 0.95, Math.abs(phi))) * smooth(0.2, 0.55, n.z));
    }
  }
  const R = rows.length;
  for (let j = 0; j < NP; j++) {
    for (let i = 0; i < R - 1; i++) {
      const p = j * R + i, q = (j + 1) * R + i;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nm = geo.attributes.normal;
  for (let i = 0; i < R; i++) {   // no visible seam down the back
    const p = i, q = NP * R + i;
    const x = nm.getX(p) + nm.getX(q), y = nm.getY(p) + nm.getY(q), z = nm.getZ(p) + nm.getZ(q), l = Math.hypot(x, y, z) || 1;
    nm.setXYZ(p, x / l, y / l, z / l); nm.setXYZ(q, x / l, y / l, z / l);
  }
  const group = new THREE.Group();
  const bump = stitchTexture();
  if (knit) { knit.colorSpace = THREE.SRGBColorSpace; knit.anisotropy = 4; }
  const hat = new THREE.Mesh(geo, lambert({
    map: knit, bumpMap: bump, bumpScale: 2.2, emissive: knit ? 0xffffff : 0, emissiveMap: knit, emissiveIntensity: emissive * 0.7,
  }));
  hat.castShadow = true;
  group.add(hat);
  if (cutout) {   // the real hat's front, from the photo, on the knit (only where the hat faces forward)
    const front = new THREE.BufferGeometry();
    const fp = [], fu = [], fc = [], fi = [], keep = new Map();
    const N = new THREE.Vector3();
    const nrm = geo.attributes.normal;
    for (let v = 0; v < pos.length / 3; v++) {
      if (alpha[v] <= 0.001) continue;
      N.fromBufferAttribute(nrm, v);
      keep.set(v, fp.length / 3);
      fp.push(pos[v * 3] + N.x * 0.003, pos[v * 3 + 1] + N.y * 0.003, pos[v * 3 + 2] + N.z * 0.003);
      fu.push(photoUv[v * 2], photoUv[v * 2 + 1]);
      fc.push(1, 1, 1, alpha[v]);
    }
    for (let t = 0; t < idx.length; t += 3) {
      const A = keep.get(idx[t]), B = keep.get(idx[t + 1]), C = keep.get(idx[t + 2]);
      if (A !== undefined && B !== undefined && C !== undefined) fi.push(A, B, C);
    }
    front.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    front.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
    front.setAttribute('color', new THREE.Float32BufferAttribute(fc, 4));
    front.setIndex(fi);
    front.computeVertexNormals();
    const decal = new THREE.Mesh(front, lambert({
      map: cutout, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.01,
      emissive: 0xffffff, emissiveMap: cutout, emissiveIntensity: emissive,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    decal.renderOrder = 2;
    group.add(decal);
  }
  let crownY = 0;
  for (let i = 1; i < pos.length; i += 3) crownY = Math.max(crownY, pos[i]);
  return { group, hat, crownY, edgeTheta };
}
