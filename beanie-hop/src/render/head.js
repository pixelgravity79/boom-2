// Round 3D heads. A smooth egg-shaped head wrapped in the character's hair / knit (on top) and feathers or
// fur (below), with the face cut-out moulded onto its front: it follows the curve of the head plus the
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

/** Equirectangular wrap: the cap (hair / knit / fur image) down to `capFrac`, feathers below. */
function wrapTexture(capImg, capFrac, featherColor = '#f8f5ef') {
  if (typeof document === 'undefined') return null;   // unit tests (no canvas): plain material
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = featherColor; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(150,138,118,0.28)'; g.lineWidth = 2;
  for (let y = 0; y < H + 16; y += 16) for (let x = (y / 16) % 2 ? 8 : 0; x < W + 16; x += 16) { g.beginPath(); g.arc(x, y, 8, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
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

/** A beanie's rolled cuff: a soft band around the head at the hat line, open at the front. */
export function cuffBand(a, b, c, capFrac, material, { height = 0.1, out = 0.045, gap = 1.7 } = {}) {
  const th = capAngle(capFrac);
  const y = b * Math.cos(th);
  const ring = new THREE.CylinderGeometry(1, 1, height, 40, 1, false, gap / 2, Math.PI * 2 - gap);
  ring.scale(a * Math.sin(th) + out, 1, c * Math.sin(th) + out);
  const m = new THREE.Mesh(ring, material);
  m.position.y = y - height * 0.35;
  m.castShadow = true;
  return m;
}
