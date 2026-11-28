// 3D faces: the photo's depth map (from tools/make_face.py / make_dog.py) pushes the front of a head
// forward, so noses, brows, cheeks and snouts stand out and catch the light.
import * as THREE from 'three';

const fromBase64 = (s) => (typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'));

/** depth: { w, h, max, data (base64 bytes, rows from the top) } -> { w, h, a: Float32Array in head heights } */
export function decodeDepth(depth) {
  const raw = fromBase64(depth.data);
  const a = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) a[i] = (raw.charCodeAt(i) / 255) * depth.max;
  return { w: depth.w, h: depth.h, a };
}

/** Bilinear depth at u (0 left .. 1 right), v (0 top .. 1 bottom). */
export function sampleDepth(D, u, v) {
  const x = Math.min(Math.max(u, 0), 1) * (D.w - 1), y = Math.min(Math.max(v, 0), 1) * (D.h - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, D.w - 1), y1 = Math.min(y0 + 1, D.h - 1);
  const fx = x - x0, fy = y - y0, at = (i, j) => D.a[j * D.w + i];
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

/** A width x height surface (facing +z, UVs matching the face texture) raised by depth * height * scale. */
export function reliefGeometry(depth, width, height, scale) {
  if (!depth || !depth.data) return null;
  const D = decodeDepth(depth);
  const g = new THREE.PlaneGeometry(width, height, D.w - 1, D.h - 1);   // vertices run row by row from the top
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, D.a[i] * height * scale);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
