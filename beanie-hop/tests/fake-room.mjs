// An in-memory stand-in for the artifact `room` capability, shared by several "devices" in one test. Mirrors the
// parts LiveRace uses: join(name) -> { presence, peers, onPeers, onConnection, connected, leave }. Deliveries are
// asynchronous (a microtask), like the real thing.
export class FakeHub {
  constructor() { this.rooms = new Map(); this.n = 0; }
  /** One device's view of the capability. */
  api(device) {
    const hub = this;
    return { join: async (name) => hub.join(name, device) };
  }
  join(name, device) {
    if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) return Promise.reject({ code: 'invalid_argument' });
    if (!this.rooms.has(name)) this.rooms.set(name, new Set());
    const members = this.rooms.get(name);
    const hub = this;
    const me = { peer: 'p' + (++this.n), device, presence: {}, listeners: new Set(), gone: false };
    members.add(me);
    const deliver = () => queueMicrotask(() => { for (const m of members) for (const fn of m.listeners) fn({ peers: room.peers() }); });
    const room = {
      presence: async (patch) => {
        if (me.gone) throw { code: 'invalid_argument' };
        const next = { ...me.presence };
        for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = JSON.parse(JSON.stringify(v)); }
        if (JSON.stringify(next).length > 4096) throw { code: 'invalid_argument' };
        me.presence = Object.freeze(next);
        deliver();
      },
      peers: () => [...members].map((m) => ({ peer: m.peer, isMe: m.device === device, sameTab: m === me, kind: 'viewer', guest: false, by: null, presence: m.presence, updatedAt: 0 })),
      onPeers: (fn) => { me.listeners.add(fn); queueMicrotask(() => fn({ peers: room.peers() })); return () => me.listeners.delete(fn); },
      onConnection: (fn) => { queueMicrotask(() => fn(true)); return () => {}; },
      connected: () => true,
      leave: async () => { me.gone = true; members.delete(me); me.listeners.clear(); deliver(); },
      // test hook: write raw presence as if another page sent it
      _forge: (patch) => { me.presence = Object.freeze({ ...me.presence, ...patch }); deliver(); },
    };
    void hub;
    return Promise.resolve(room);
  }
}
export const tick = () => new Promise((r) => setTimeout(r, 0));
