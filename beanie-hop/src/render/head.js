// Round 3D heads, as real as we can make them from one photo. A smooth egg-shaped head in the person's own skin
// colour, with their face cut-out moulded onto its front: it follows the curve of the head plus the photo's own
// depth (nose, brow, cheeks), and fades out softly where the head turns away. Over it goes what covers their
// head in the photo: a knitted beanie (cover, style 'knit') or their hair (cover, style 'hair'; plus ringlets
// for curls), both made from the photo and meeting the forehead exactly where the real ones do.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { decodeDepth, sampleDepth } from './relief.js';

const lambert = (o) => new THREE.MeshLambertMaterial(o);

/** Polar angle (0 at the crown) of the line `frac` of the head's height down from the top. */
export const capAngle = (frac) => Math.acos(1 - 2 * Math.min(Math.max(frac, 0), 1));

/** Point on an ellipsoid's front surface (or 0 outside its outline). x, y relative to the head's centre. */
export function frontZ(a, b, c, x, y) {
  const r2 = (x / a) ** 2 + (y / b) ** 2;
  return r2 < 1 ? c * Math.sqrt(1 - r2) : 0;
}

/** Equirectangular wrap: the cap (hair colour / fur image) down to `capFrac`, their skin (or white) below. */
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
 *         depth (from *_face_meta.json), relief (share of measured depth), capImg, capFrac, emissive,
 *         featherColor (CSS colour of the rest of the head: their skin), baseEmissive }
 * Returns { group, face, surface(u, v) -> point on the moulded face in head coordinates }.
 * The group's origin is the centre of the head.
 */
export function roundHead({ a, b, c, cutout, depth, relief = 0.3, capImg, capFrac = 0, emissive = 0.14, featherColor, baseEmissive = 0 }) {
  const group = new THREE.Group();
  const skull = new THREE.SphereGeometry(1, 48, 32);
  skull.scale(a, b, c);
  const wrap = wrapTexture(capImg, capFrac, featherColor);
  const base = new THREE.Mesh(skull, lambert({ map: wrap, emissive: baseEmissive ? 0xffffff : 0, emissiveMap: baseEmissive ? wrap : null, emissiveIntensity: baseEmissive }));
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
 * What covers the head, shaped round it (the head's centre is the origin). style 'knit', a real beanie:
 *  - a soft dome a little taller than the head, slouching back if asked;
 *  - pulled down the way people really wear one: to the brow in front, over the ears (bulging a little where
 *    they are) and down to the nape at the back, hugging the head;
 *  - a folded cuff of even height all the way round (cuffAng, as an angle down the head), with a ledge where it
 *    turns up and a rounded lower edge resting on the head; cuff: the share of the yarn texture that is cuff;
 *  - knit stitch bumps.
 * style 'hair': a layer of hair with some volume (mess: clumps; flare: fuller toward the ends at the sides and
 * back) whose lower edge is cut into strand tips by its texture's alpha, and which can be cut higher over the
 * ears (sideFrac), or fall past the head round the sides and back as long hair (hang: how far). Either way its lower edge follows where the real hat / hair meets the forehead across the
 * face (edge: v down the face texture at evenly spaced u, from tools/make_face.py), and sits backFrac of the
 * head's height down round the back. tex: the photo's yarn (crown to brim) or hair. The front also shows the
 * photo's own hat / hair (cutout), fading into the 3D one toward the sides, so a logo, a pattern or a fringe
 * stays exactly where it really is.
 * Returns { group, mesh, crownY, edgeTheta(phi) }.
 */
export function cover({ style = 'knit', a, b, c, edge = null, backFrac = 0.56, sideFrac = null, cuff = 0.34, cuffAng = 0.48,
  thick = 0.014, cuffThick = 0.044, earBulge = 0.014, lift = 0.05, slouch = 0, mess = 0, flare = 0, hang = 0, tex = null,
  cutout = null, emissive = 0.24 }) {
  const hair = style === 'hair';
  if (hair) cuff = 0;
  const thetaBack = (phi) => {
    if (sideFrac === null) return capAngle(backFrac);
    const w = Math.exp(-(((Math.abs(phi) - 1.66) / 0.5) ** 2));    // cut up over and round the ears
    return capAngle(backFrac + (sideFrac - backFrac) * w);
  };
  const E = (u) => {   // the photo's hairline / brim at u (a little low, so none of the photo's hat peeks out under the 3D one)
    const t = Math.min(0.85, Math.max(0.15, u)) * (edge.length - 1), i = Math.min(edge.length - 2, Math.floor(t));
    return edge[i] + (edge[i + 1] - edge[i]) * (t - i) + 0.008;
  };
  const edgeTheta = (phi) => {
    if (!edge) return thetaBack(phi);
    let lo = 0.3, hi = 2.3;
    for (let k = 0; k < 32; k++) {
      const th = (lo + hi) / 2;
      if (0.5 - 0.5 * Math.cos(th) < E(0.5 + 0.5 * Math.sin(th) * Math.sin(phi))) lo = th; else hi = th;
    }
    const w = 1 - smooth(0.6, 1.25, Math.abs(phi));
    return thetaBack(phi) + ((lo + hi) / 2 - thetaBack(phi)) * w;
  };
  const T = (s, phi, round = 1, sc = 1 - cuff) => {   // how far the knit / hair stands off the head
    let t;
    if (hair) {
      const end = Math.min(1, (1 - s) / 0.08), sides = 1 - Math.max(0, Math.cos(phi));
      t = (thick + flare * s * s * sides) * (1 - round + round * Math.sqrt(1 - (1 - end) ** 2));
      t += mess * (0.6 * Math.sin(7 * phi + 4 * s) + 0.4 * Math.sin(13 * phi - 7 * s + 1)) * smooth(0, 0.3, s) * (0.5 + 0.5 * end);
    } else if (s < sc - 0.004) t = thick;
    else if (s < sc + 0.02) t = thick + (cuffThick * 0.82 - thick) * Math.sin(((s - sc + 0.004) / 0.024) * Math.PI / 2);   // the fold
    else {
      const w = (s - sc) / (1 - sc), end = Math.min(1, (1 - s) / 0.05);
      t = cuffThick * (0.9 + 0.1 * Math.sin(Math.PI * w)) * Math.sqrt(1 - (1 - end) ** 2);
    }
    if (!hair) t += earBulge * Math.exp(-(((Math.abs(phi) - 1.62) / 0.3) ** 2)) * smooth(sc - 0.15, sc + 0.05, s) * smooth(1, 0.9, s);
    t += lift * Math.max(0, 1 - s / 0.45) ** 2;                              // a little room at the crown
    t += 0.005 * Math.sin(6 * phi + 9 * s) * Math.sin(Math.PI * s);          // soft fabric unevenness
    return Math.max(0.006, t);
  };
  // rows from the crown (r = 0) to the brim / the ends of the hair (r = 1), packed tighter at the fold and the
  // rounded lower edge. Long hair: the first rH of the rows cover the head (s = r / rH), the rest hang below it.
  // A beanie's rows: the first rF of them run from the crown to the fold, the rest down the cuff, so the yarn
  // texture's cuff lands on the cuff whatever its height down the head at that point.
  const rH = hang > 0 ? 0.72 : 1, rF = 1 - cuff;
  const S = new Set();
  for (let i = 0; i <= 40; i++) S.add(+(i / 40).toFixed(4));
  for (const x of hair ? [0.95, 0.97, 0.985, 0.995] : [rF - 0.004, rF + 0.002, rF + 0.008, rF + 0.014, rF + 0.02, 0.97, 0.985, 0.995]) S.add(+(x * rH).toFixed(4));
  S.add(rH);
  if (hang > 0) for (let i = 1; i <= 14; i++) S.add(+(rH + (1 - rH) * (i / 14)).toFixed(4));
  const rows = [...S].sort((p, q) => p - q);
  const NP = 96;
  const pos = [], uv = [], photoUv = [], alpha = [], idx = [];
  const n = new THREE.Vector3(), out = new THREE.Vector3();
  const headPoint = (s, phi, te, round, target, sc) => {
    const th = Math.max(1e-3, s * te);
    const x0 = a * Math.sin(th) * Math.sin(phi), y0 = b * Math.cos(th), z0 = c * Math.sin(th) * Math.cos(phi);
    n.set(x0 / (a * a), y0 / (b * b), z0 / (c * c)).normalize();
    const k = Math.max(0, 1 - s / 0.6) ** 2, t = T(Math.min(1, s), phi, round, sc);
    target.set(x0 + n.x * t, y0 + n.y * t - slouch * 0.3 * k, z0 + n.z * t - slouch * k);
    return target;
  };
  const p = new THREE.Vector3();
  for (let j = 0; j <= NP; j++) {
    const phi = -Math.PI + (j / NP) * Math.PI * 2;
    const te = edgeTheta(phi);
    const h = hang * smooth(0.5, 1.45, Math.abs(phi));      // long hair falls at the sides and back, not over the face
    const round = 1 - smooth(0.02, 0.12, h);                // where it falls, it doesn't tuck in at the head's edge
    const sc = hair ? 1 : Math.min(0.85, Math.max(0.3, 1 - cuffAng / te));   // where this column's cuff turns up
    let endPoint = null;
    for (const r of rows) {
      if (r <= rH + 1e-6) {
        const u = r / rH, s = hair ? u : u < rF ? (u / rF) * sc : sc + ((u - rF) / cuff) * (1 - sc);
        headPoint(s, phi, te, round, p, sc);
        if (r >= rH - 1e-6) endPoint = p.clone();
      } else {
        const q = (r - rH) / (1 - rH);
        out.set(Math.sin(phi), 0, Math.cos(phi));
        p.copy(endPoint).add(new THREE.Vector3(0, -h * q, 0)).addScaledVector(out, (flare * 0.5 * q
          + mess * 0.8 * (0.5 + 0.5 * Math.sin(9 * phi + 6 * q)) * q) * smooth(0.02, 0.12, h));
      }
      pos.push(p.x, p.y, p.z);
      if (hair) {   // hair seen from above: no pinch at the crown, where a wrap round the head would bunch up
        const w = 1 - smooth(0.1, 0.3, r / rH);
        uv.push((j / NP) * (1 - w) + (0.5 + p.x / (2.6 * a)) * w, (1 - r) * (1 - w) + (0.62 - p.z / (2.6 * c) * 0.5) * w);
      } else uv.push(j / NP, 1 - r);
      photoUv.push(0.5 + p.x / (2 * a), 0.5 + p.y / (2 * b));
      alpha.push((1 - smooth(0.45, 0.95, Math.abs(phi))) * smooth(hair ? 0.4 : 0.2, hair ? 0.75 : 0.55, r <= rH ? n.z : 0));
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
  if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; }
  const mesh = new THREE.Mesh(geo, lambert({
    map: tex, bumpMap: hair ? null : stitchTexture(), bumpScale: 2.2, alphaTest: hair ? 0.5 : 0,
    emissive: tex ? 0xffffff : 0, emissiveMap: tex, emissiveIntensity: emissive * (hair ? 0.9 : 0.7),
  }));
  mesh.castShadow = true;
  group.add(mesh);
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
  return { group, mesh, crownY, edgeTheta };
}

/**
 * Long curly hair: spiral ringlets hanging from the hair round the sides and back of the head, falling past the
 * shoulders, plus a few framing the face. colors: hair colours (darkest first). Returns one merged mesh.
 */
export function ringlets({ a, b, c, colors, standOff = 0.07, count = 34, seed = 11, reach = 0.45, glow = 0.24 }) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const parts = [];
  const n = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), side = new THREE.Vector3(), out = new THREE.Vector3();
  for (let k = 0; k < count; k++) {
    const framing = k < 6;   // the first few hang beside the face
    const sgn = k % 2 ? 1 : -1;
    const phi = framing ? sgn * (1.0 + rnd() * 0.25) : sgn * (1.2 + rnd() * (Math.PI - 1.2));
    const th = framing ? 1.15 + rnd() * 0.3 : 1.35 + rnd() * 0.75;
    const p0 = new THREE.Vector3(a * Math.sin(th) * Math.sin(phi), b * Math.cos(th), c * Math.sin(th) * Math.cos(phi));
    n.set(p0.x / (a * a), 0, p0.z / (c * c)).normalize();   // outward, level
    p0.addScaledVector(n, standOff * (0.6 + 0.4 * rnd()));
    out.copy(n); side.crossVectors(down, out).normalize();
    const L = (framing ? 0.55 : 0.7 + rnd() * 0.35) * reach + (Math.abs(phi) > 2.2 ? 0.05 : 0);
    const turns = L / (0.065 + rnd() * 0.03), rh = 0.02 + rnd() * 0.012, ph0 = rnd() * 6.28, wob = rnd() * 6.28;
    const pts = [];
    for (let i = 0; i <= 40; i++) {   // loose, uneven spirals that open up toward the ends
      const t = i / 40, ang = ph0 + t * turns * Math.PI * 2 + 0.6 * Math.sin(t * 9 + wob), r = rh * (0.7 + 0.6 * t);
      pts.push(p0.clone().addScaledVector(down, L * t).addScaledVector(out, 0.01 + 0.06 * t * t)
        .addScaledVector(side, Math.cos(ang) * r + 0.02 * Math.sin(t * 5 + wob)).addScaledVector(out, Math.sin(ang) * r));
    }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 72, 0.024 + rnd() * 0.008, 6, false);
    const c0 = new THREE.Color(colors[1]).lerp(new THREE.Color(colors[2] || colors[1]), rnd() * 0.5).multiplyScalar(0.9 + rnd() * 0.2);
    const dark = new THREE.Color(colors[0]);
    const col = new Float32Array(g.attributes.position.count * 3), P = g.attributes.position, tmp = new THREE.Color();
    for (let v = 0; v < P.count; v++) {
      const ring = Math.floor(v / 7) / 72;                                  // 0 at the root, 1 at the tip
      tmp.copy(dark).lerp(c0, Math.min(1, 0.45 + ring * 1.4));
      col[v * 3] = tmp.r; col[v * 3 + 1] = tmp.g; col[v * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  const mesh = new THREE.Mesh(geo, lambert({ vertexColors: true, emissive: new THREE.Color(colors[1]), emissiveIntensity: glow }));
  mesh.castShadow = true;
  return mesh;
}
