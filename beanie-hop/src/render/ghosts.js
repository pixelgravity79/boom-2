// Other racers in a live race, drawn in your world as see-through "ghost" chickens wearing their own photo head,
// with a name tag. They never collide with anything: everyone runs their own copy of the same course, and these
// only show where the others are. Positions arrive several times a second; ghosts glide between them and hop
// when the others hop.
import * as THREE from 'three';
import * as C from '../sim/config.js';
import { Chicken } from './chicken.js';
import { standY, TOP } from './lanes.js';

const SHOW_ROWS = 16;   // ghosts further than this from you aren't drawn (they're on the board)
const FADE_IN = 0.45, FADE_OUT = 1.15;   // tiles: a ghost on top of your chicken all but vanishes, so it never hides your head
const p = new THREE.Vector3();

export class Ghosts {
  /** scene: THREE.Scene; chars: { id -> character } (textures shared); tags: element for the name tags */
  constructor(scene, chars, tags) {
    this.scene = scene;
    this.chars = chars;
    this.tags = tags;
    this.list = new Map();   // peer -> ghost
  }

  /** others: [{ peer, char, nick, race: { r, x, out, f } }] */
  sync(others) {
    const seen = new Set();
    for (const o of others) {
      seen.add(o.peer);
      let g = this.list.get(o.peer);
      if (g && g.char !== o.char) { this.drop(o.peer); g = null; }
      if (!g) g = this.add(o);
      g.nick = o.nick;
      g.tag.firstChild.textContent = o.nick;
      g.out = o.race.out;
      if (o.race.r !== g.tr || Math.abs(o.race.x - g.tx) > 0.3) {   // a hop: glide there in a hop's time
        g.hop = { fx: g.x, fz: g.z, k: 0 };
        g.face = o.race.f;
      }
      g.tr = o.race.r; g.tx = o.race.x;
    }
    for (const peer of [...this.list.keys()]) if (!seen.has(peer)) this.drop(peer);
  }

  add(o) {
    const ch = new Chicken(this.chars[o.char]);
    const mats = [];   // [material, its full see-through opacity]
    ch.root.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = false;
      m.material = m.material.clone();
      m.material.transparent = true;
      m.material.opacity = m === ch.photo ? 0.8 : 0.45;
      m.material.depthWrite = false;
      mats.push([m.material, m.material.opacity]);
    });
    ch.root.renderOrder = 3;
    this.scene.add(ch.root);
    const tag = document.createElement('div');
    tag.className = 'ghost-tag';
    tag.append(document.createElement('b'));
    this.tags.append(tag);
    const g = { char: o.char, ch, tag, x: o.race.x, z: o.race.r, tx: o.race.x, tr: o.race.r, hop: null, face: 'f', out: false, mats, seen: 1 };
    this.list.set(o.peer, g);
    return g;
  }

  drop(peer) {
    const g = this.list.get(peer);
    if (!g) return;
    this.scene.remove(g.ch.root);
    g.ch.root.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
    g.tag.remove();
    this.list.delete(peer);
  }

  clear() { for (const peer of [...this.list.keys()]) this.drop(peer); }

  /** Move and draw them; place the name tags. me: where your chicken is drawn ({ x, r }); only nearby ghosts are drawn. */
  update(game, camera, canvas, me, dt, now) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const g of this.list.values()) {
      let hopK = 1, lift = 0;
      if (g.hop) {
        g.hop.k = Math.min(1, g.hop.k + dt / C.HOP_TIME);
        const e = g.hop.k;
        g.x = g.hop.fx + (g.tx - g.hop.fx) * e;
        g.z = g.hop.fz + (g.tr - g.hop.fz) * e;
        hopK = e; lift = Math.sin(Math.PI * e) * 0.42;
        if (e >= 1) g.hop = null;
      } else {
        g.x += (g.tx - g.x) * (1 - Math.exp(-10 * dt));   // drifting on a log
        g.z = g.tr;
      }
      const near = Math.abs(g.z - me.r) <= SHOW_ROWS && !g.out;
      g.ch.root.visible = near;
      g.tag.classList.toggle('hidden', !near);
      if (!near) continue;
      const d = Math.hypot(g.x - me.x, g.z - me.r);   // everyone starts on the same spot: fade out of your way
      const seen = 0.22 + 0.78 * Math.min(1, Math.max(0, (d - FADE_IN) / (FADE_OUT - FADE_IN)));
      if (Math.abs(seen - g.seen) > 0.01) {
        g.seen = seen;
        for (const [m, full] of g.mats) m.opacity = full * seen;
        g.tag.style.opacity = seen < 0.99 ? String(Math.max(0.35, seen)) : '';   // or its name reads as yours
      }
      const lane = game.lane(Math.round(g.z));
      const y = !lane ? 0 : lane.type === 'river' ? standY(lane, true, false) : TOP[lane.type];
      g.ch.update({ x: g.x, y: y + lift, z: g.z, hopK, hopping: !!g.hop, face: g.face, idleFor: g.hop ? 0 : 1, bumpK: 0, now, dt, title: false });
      g.ch.faceCamera(camera);
      p.set(g.x, y + 1.75, g.z).project(camera);
      g.tag.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -100%)`;
    }
  }
}
