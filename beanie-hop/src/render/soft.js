// A software fallback for devices without WebGL2 (three.js r170 needs WebGL2). It draws the blocky world with a
// small z-buffered rasteriser into a plain 2D canvas: every box face and plane is a quad (a parallelogram on screen
// under the orthographic camera), shaded flat from the sun, darker off the playfield, with a simple ground shadow
// under raised faces. Photo heads are drawn on top as images. It implements just the parts of WebGLRenderer that
// src/render/scene.js uses: setClearColor, setPixelRatio, setSize, render, domElement and shadowMap.
// Ported from the live version of the game built with ChatGPT (beanie-hop-live on chatgpt.site).
import * as THREE from 'three';

const shade = new THREE.Color();
const normal = new THREE.Vector3();
const SUN = new THREE.Vector3(-6, 14, 7).normalize();   // the sun's direction in src/render/scene.js
const toScreen = new THREE.Matrix4();                   // world -> canvas pixels (x right, y down), z toward the camera
const screenOf = new THREE.Matrix4();
const instanceWorld = new THREE.Matrix4();
const instanceMatrix = new THREE.Matrix4();
const instanceColor = new THREE.Color();
const PLAYFIELD = 4.55;                                 // |x| beyond this is off the playfield: drawn darker
const OPAQUE = 0xff000000;
/** 0xRRGGBB scaled by k/256. */
const scaleRgb = (c, k) => ((((c & 0xff00ff) * k) >> 8) & 0xff00ff) | ((((c & 0x00ff00) * k) >> 8) & 0x00ff00);
/** 0xRRGGBB -> a pixel of ImageData's little-endian RGBA words, opaque. */
const pixelOf = (c) => OPAQUE | ((c & 0xff) << 16) | (c & 0xff00) | (c >> 16);

export class SoftRenderer {
  constructor(canvas) {
    this.domElement = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.shadowMap = {};   // scene.js sets .enabled / .type on it, as on WebGLRenderer
    this.faces = [];       // photo planes, drawn as images after the world
    this.dpr = 1;
    this.clear = OPAQUE;
  }

  setClearColor(hex) { this.clear = pixelOf(hex); }
  setPixelRatio(dpr) { this.dpr = dpr; }

  setSize(w, h) {
    const k = Math.min(this.dpr, Math.sqrt(1e6 / (w * h)));   // at most about a million pixels to fill per frame
    this.w = this.domElement.width = Math.round(w * k);
    this.h = this.domElement.height = Math.round(h * k);
    this.image = this.ctx.createImageData(this.w, this.h);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.depth = new Float32Array(this.w * this.h);
    this.ground = new Uint8Array(this.w * this.h);
    this.shadow = new Uint8Array(this.w * this.h);
  }

  render(scene, camera) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    toScreen.makeScale(this.w / (camera.right - camera.left), -this.h / (camera.top - camera.bottom), 1);
    toScreen.setPosition(this.w / 2, this.h / 2, 0);
    toScreen.multiply(camera.matrixWorldInverse);
    this.depth.fill(-Infinity);
    this.pixels.fill(this.clear);
    this.shadow.fill(0);
    this.ground.fill(0);
    this.faces.length = 0;
    scene.traverseVisible((o) => {
      if (!o.isMesh) return;
      if (!o.isInstancedMesh) { this.drawMesh(o, o.matrixWorld, o.material.color); return; }
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, instanceMatrix);
        const e = instanceMatrix.elements;
        if (!e[0] && !e[1] && !e[2]) continue;   // a hidden (zero-scale) instance
        o.getColorAt(i, instanceColor);
        this.drawMesh(o, instanceWorld.multiplyMatrices(o.matrixWorld, instanceMatrix), instanceColor);
      }
    });
    if (this.shadowMap.enabled) {
      for (let i = 0; i < this.shadow.length; i++) if (this.shadow[i] && this.ground[i]) this.pixels[i] = OPAQUE | scaleRgb(this.pixels[i], 196);
    }
    this.ctx.putImageData(this.image, 0, 0);
    // photo heads, furthest first
    for (const { image, m, w, h, opacity } of this.faces.sort((a, b) => a.m[14] - b.m[14])) {
      this.ctx.setTransform(m[0], m[1], -m[4], -m[5], m[12], m[13]);
      this.ctx.globalAlpha = opacity;
      this.ctx.drawImage(image, -w / 2, -h / 2, w, h);
    }
    this.ctx.resetTransform();
    this.ctx.globalAlpha = 1;
  }

  drawMesh(mesh, world, baseColor) {
    const s = screenOf.multiplyMatrices(toScreen, world).elements;
    const { geometry, material } = mesh;
    const canvasTexture = material.map && material.map.isCanvasTexture;   // the water
    if (material.map && !canvasTexture) {   // a photo: drawn as an image afterwards (a dark tint reads as see-through)
      this.faces.push({ image: material.map.image, m: s.slice(), w: geometry.parameters.width, h: geometry.parameters.height,
        opacity: material.opacity * (baseColor.r < 0.2 ? 0.55 : 1) });
      return;
    }
    const { position, color, normal: normals } = geometry.attributes;
    const p = position.array, idx = geometry.index.array, ts = toScreen.elements, g = world.elements;
    for (let q = 0; q < idx.length; q += 6) {   // two triangles per quad
      const a = idx[q] * 3, b = idx[q + 1] * 3, c = idx[q + 2] * 3;
      const x0 = p[a], y0 = p[a + 1], z0 = p[a + 2];
      const sx = s[0] * x0 + s[4] * y0 + s[8] * z0 + s[12], sy = s[1] * x0 + s[5] * y0 + s[9] * z0 + s[13];
      const ux = p[b] - x0, uy = p[b + 1] - y0, uz = p[b + 2] - z0;   // one edge of the quad
      const base = idx[q + 3] === idx[q] ? b : a;                     // the other edge, whichever way the quad is split
      const vx = p[c] - p[base], vy = p[c + 1] - p[base + 1], vz = p[c + 2] - p[base + 2];
      const usx = s[0] * ux + s[4] * uy + s[8] * uz, usy = s[1] * ux + s[5] * uy + s[9] * uz;
      const vsx = s[0] * vx + s[4] * vy + s[8] * vz, vsy = s[1] * vx + s[5] * vy + s[9] * vz;
      const det = usx * vsy - usy * vsx;
      if (det >= -0.001
        || sx + Math.max(0, usx) + Math.max(0, vsx) < 0 || sx + Math.min(0, usx) + Math.min(0, vsx) > this.w
        || sy + Math.max(0, usy) + Math.max(0, vsy) < 0 || sy + Math.min(0, usy) + Math.min(0, vsy) > this.h) continue;   // facing away, or off screen
      normal.fromBufferAttribute(normals, a / 3).transformDirection(world);
      if (canvasTexture) shade.set(0x56c3ee);
      else if (color) shade.fromBufferAttribute(color, a / 3);
      else shade.copy(baseColor);
      const lit = shade.multiplyScalar(0.49 + 0.67 * Math.max(0, normal.dot(SUN))).getHex();
      const z = s[2] * x0 + s[6] * y0 + s[10] * z0 + s[14], uzs = s[2] * ux + s[6] * uy + s[10] * uz, vzs = s[2] * vx + s[6] * vy + s[10] * vz;
      const wx = g[0] * x0 + g[4] * y0 + g[8] * z0 + g[12], wy = g[1] * x0 + g[5] * y0 + g[9] * z0 + g[13];
      const uwx = g[0] * ux + g[4] * uy + g[8] * uz, vwx = g[0] * vx + g[4] * vy + g[8] * vz;
      const onField = pixelOf(lit), offField = pixelOf(scaleRgb(lit, 188));
      const see = material.opacity >= 1 ? 0 : material.opacity < 0.3 ? 2 : 1;   // ghosts: half, or (faded) a quarter
      const isGround = wy < 0.09 && normal.y > 0.9;
      const castsShadow = this.shadowMap.enabled && mesh.castShadow && normal.y > 0.9 && wy > 0.1;
      const shx = Math.round((ts[0] * 0.43 - ts[4] - ts[8] * 0.5) * wy), shy = Math.round((ts[1] * 0.43 - ts[5] - ts[9] * 0.5) * wy);
      const top = Math.max(0, Math.ceil(sy + Math.min(0, usy) + Math.min(0, vsy) - 0.5));
      const bottom = Math.min(this.h, Math.ceil(sy + Math.max(0, usy) + Math.max(0, vsy) - 0.5));
      const du = vsy / det, dv = -usy / det;   // change in the two quad parameters per pixel along a row
      for (let row = top; row < bottom; row++) {
        const ry = row + 0.5 - sy;
        const u0 = (-vsx * ry) / det, v0 = (usx * ry) / det;   // parameters at x = sx on this row
        const uIn = du ? (du > 0 ? -u0 : 1 - u0) / du : -Infinity, uOut = du ? (du > 0 ? 1 - u0 : -u0) / du : Infinity;
        const vIn = dv ? (dv > 0 ? -v0 : 1 - v0) / dv : -Infinity, vOut = dv ? (dv > 0 ? 1 - v0 : -v0) / dv : Infinity;
        const from = Math.max(0, Math.ceil(sx + Math.max(uIn, vIn) - 0.5)), to = Math.min(this.w, Math.ceil(sx + Math.min(uOut, vOut) - 0.5));
        if (castsShadow && row + shy >= 0 && row + shy < this.h) {
          const line = (row + shy) * this.w;
          this.shadow.fill(1, line + Math.max(0, from + shx), line + Math.max(0, Math.min(this.w, to + shx)));
        }
        const k = from + 0.5 - sx;
        let depth = z + (u0 + du * k) * uzs + (v0 + dv * k) * vzs, worldX = wx + (u0 + du * k) * uwx + (v0 + dv * k) * vwx;
        const dDepth = du * uzs + dv * vzs, dWorldX = du * uwx + dv * vwx;
        for (let col = from, i = row * this.w + from; col < to; col++, i++, depth += dDepth, worldX += dWorldX) {
          if (depth < this.depth[i]) continue;
          let px = Math.abs(worldX) > PLAYFIELD ? offField : onField;
          if (see === 1) px = OPAQUE | (((px & 0xfefefe) + (this.pixels[i] & 0xfefefe)) >> 1);
          else if (see === 2) px = OPAQUE | (((px & 0xfcfcfc) >> 2) + ((this.pixels[i] & 0xfcfcfc) >> 2) * 3);
          this.depth[i] = depth;
          this.pixels[i] = px;
          this.ground[i] = +isGround;
        }
      }
    }
  }
}
