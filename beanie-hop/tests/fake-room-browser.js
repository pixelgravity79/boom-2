// Injected into test pages: a stand-in for the claude.ai `room` capability that connects tabs of the same
// browser through BroadcastChannel, so two tabs act like two devices in one race room. Only the parts the game
// uses: claude.use('room') -> { join(name) -> { presence, peers, onPeers, onConnection, connected, leave } }.
(() => {
  const me = 'peer-' + Math.random().toString(36).slice(2, 10);
  function join(name) {
    const ch = new BroadcastChannel('fake-room:' + name);
    const others = new Map();   // peer -> presence
    let mine = {};
    const peerFns = new Set(), connFns = new Set();
    const snapshot = () => [{ peer: me, isMe: true, sameTab: true, kind: 'viewer', guest: false, by: null, presence: mine, updatedAt: Date.now() },
      ...[...others].map(([peer, presence]) => ({ peer, isMe: false, sameTab: false, kind: 'viewer', guest: false, by: null, presence, updatedAt: Date.now() }))];
    const notify = () => queueMicrotask(() => { const peers = snapshot(); for (const fn of peerFns) fn({ peers, joined: [], left: [], updated: [] }); });
    ch.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'state') { others.set(m.peer, Object.freeze(m.presence)); notify(); }
      else if (m.type === 'hello') ch.postMessage({ type: 'state', peer: me, presence: mine });
      else if (m.type === 'bye') { others.delete(m.peer); notify(); }
    };
    ch.postMessage({ type: 'hello' });
    window.addEventListener('pagehide', () => ch.postMessage({ type: 'bye', peer: me }));
    return Promise.resolve({
      name,
      presence: async (patch) => {
        const next = { ...mine };
        for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = JSON.parse(JSON.stringify(v)); }
        mine = Object.freeze(next);
        ch.postMessage({ type: 'state', peer: me, presence: mine });
        notify();
      },
      peers: snapshot,
      onPeers: (fn) => { peerFns.add(fn); notify(); return () => peerFns.delete(fn); },
      onConnection: (fn) => { connFns.add(fn); queueMicrotask(() => fn(true)); return () => connFns.delete(fn); },
      connected: () => true,
      leave: async () => { ch.postMessage({ type: 'bye', peer: me }); ch.close(); peerFns.clear(); },
    });
  }
  const room = Object.freeze({ join });
  window.claude = { use: async (n) => (n === 'room' ? room : null) };
})();
