/* Test-only stand-in for claude.ai's `room` capability (presence + named rooms), so two browser pages
 * in one Playwright context can race each other like two devices. Mirrors the parts of the contract
 * the game uses: presence merge (null removes a field), frozen peer snapshots with isMe/sameTab,
 * onPeers deliveries with joined/left/updated, join(name)/leave(). Loaded with page.addInitScript.
 */
(() => {
  const bc = new BroadcastChannel('flappy-fellas-mock-room');
  const myPeer = 'p' + Math.random().toString(36).slice(2, 12);
  const rooms = new Map();
  const freeze = (o) => Object.freeze(JSON.parse(JSON.stringify(o)));

  function makeRoom(name) {
    const st = { name, mine: {}, mineAt: Date.now(), others: new Map(), handlers: new Set(), snapshot: Object.freeze([]) };
    st.snap = () => {
      const me = Object.freeze({ peer: myPeer, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: freeze(st.mine), updatedAt: st.mineAt });
      const arr = [me];
      for (const [peer, v] of st.others) arr.push(Object.freeze({ peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: freeze(v.presence), updatedAt: v.at }));
      st.snapshot = Object.freeze(arr);
      return st.snapshot;
    };
    st.fire = (joined, left, updated) => {
      const peers = st.snap();
      for (const h of st.handlers) queueMicrotask(() => h({ peers, joined: joined || [], left: left || [], updated: updated || [] }));
    };
    st.api = {
      name,
      presence(patch) {
        for (const k of Object.keys(patch)) { if (patch[k] === null) delete st.mine[k]; else st.mine[k] = JSON.parse(JSON.stringify(patch[k])); }
        st.mineAt = Date.now();
        bc.postMessage({ t: 'pres', room: name, peer: myPeer, presence: st.mine });
        st.fire();
        return Promise.resolve();
      },
      peers: () => st.snapshot,
      onPeers(h) { st.handlers.add(h); queueMicrotask(() => { const p = st.snap(); h({ peers: p, joined: p, left: [], updated: [] }); }); return () => st.handlers.delete(h); },
      connected: () => true,
      onConnection(h) { queueMicrotask(() => h(true)); return () => {}; },
      emit: () => Promise.resolve(),
      on: () => () => {},
      leave() { bc.postMessage({ t: 'bye', room: name, peer: myPeer }); rooms.delete(name); st.handlers.clear(); return Promise.resolve(); },
    };
    return st;
  }

  bc.onmessage = (e) => {
    const m = e.data, st = rooms.get(m.room);
    if (!st || m.peer === myPeer) return;
    if (m.t === 'hello') bc.postMessage({ t: 'pres', room: m.room, peer: myPeer, presence: st.mine });
    if (m.t === 'hello' || m.t === 'pres') { st.others.set(m.peer, { presence: m.presence || {}, at: Date.now() }); st.fire(); }
    if (m.t === 'bye') { st.others.delete(m.peer); st.fire(); }
  };

  const lobby = makeRoom('__lobby');
  rooms.set('__lobby', lobby);
  bc.postMessage({ t: 'hello', room: '__lobby', peer: myPeer, presence: {} });
  const room = Object.assign({}, lobby.api, {
    async join(name) {
      if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) throw { code: 'invalid_argument', message: 'room name' };
      if (rooms.has(name)) return rooms.get(name).api;
      const st = makeRoom(name);
      rooms.set(name, st);
      bc.postMessage({ t: 'hello', room: name, peer: myPeer, presence: st.mine });
      return st.api;
    },
  });
  window.addEventListener('pagehide', () => { for (const name of rooms.keys()) bc.postMessage({ t: 'bye', room: name, peer: myPeer }); });
  window.claude = { use: async (n) => (n === 'room' ? room : null) };
})();
