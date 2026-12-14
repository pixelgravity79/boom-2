// A stand-in for the online version's race server (POST /api/race), for tests. It follows the protocol the real
// server speaks (see src/versus/server.js): create / join / quick / sync / start / leave, replies of
// { now, quick, code, host, round, latest, seed, starts, token?, players: [{ peer, me, nick, char, here, race }] }
// and { error } on failure. It also serves a page at / (dist/live.html by default).
//   const { startMockServer } = require('./race-server-mock.cjs');
//   const srv = await startMockServer({ html });  srv.url ... srv.close()
const http = require('http');
const crypto = require('crypto');

const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const START_MS = 3600;     // a race starts this long after it's called
const GONE_MS = 10000;     // a player who stops checking in is gone after this long
const ROOM_MAX = 8;

function createRaceServer({ now = () => Date.now() } = {}) {
  const rooms = new Map();     // code -> room
  const tokens = new Map();    // token -> { room, peer }
  const code5 = () => Array.from({ length: 5 }, () => ALPHA[crypto.randomInt(32)]).join('');
  const racing = (room) => room.latest > 0 && [...room.players.values()].some((p) => p.here && p.race && p.race.id === room.latest && !p.race.out);

  function newRoom(quick) {
    let code = quick ? 'Q' + crypto.randomUUID().slice(0, 8) : code5();
    while (rooms.has(code)) code = code5();
    const room = { code, quick, host: null, players: new Map(), latest: 0, seed: 0, starts: 0 };
    rooms.set(code, room);
    return room;
  }
  function addPlayer(room, nick, char) {
    const peer = crypto.randomUUID(), token = crypto.randomUUID();
    room.players.set(peer, { peer, token, nick: String(nick || 'Player').slice(0, 14), char: String(char || 'beanie'), here: true, race: null, seen: now(), joined: now() });
    tokens.set(token, { room, peer });
    if (!room.host && !room.quick) room.host = peer;
    return token;
  }
  function startRace(room) {
    room.latest += 1;
    room.seed = crypto.randomInt(2 ** 25);
    room.starts = now() + START_MS;
    for (const p of room.players.values()) if (p.here) p.race = { id: room.latest, score: 0, r: 0, x: 0, f: 'f', out: false };
  }
  function tidy(room) {   // drop players who stopped checking in; hand the room on if the host left
    for (const p of room.players.values()) {
      if (p.here && now() - p.seen > GONE_MS) { p.here = false; if (p.race && !p.race.out) p.race.out = true; }
    }
    const here = [...room.players.values()].filter((p) => p.here).sort((a, b) => a.joined - b.joined);
    if (!room.quick && (!room.host || !room.players.get(room.host) || !room.players.get(room.host).here)) room.host = here.length ? here[0].peer : null;
    if (!here.length) rooms.delete(room.code);
  }
  function state(room, peer, withToken) {
    tidy(room);
    const me = room.players.get(peer);
    const round = me && me.race && me.race.id === room.latest ? room.latest : (me && me.race ? me.race.id : 0);
    const reply = {
      now: now(), quick: room.quick, code: room.quick ? '' : room.code, host: room.host,
      players: [...room.players.values()].filter((p) => p.here || (p.race && p.race.id === round && round))
        .map((p) => ({ peer: p.peer, me: p.peer === peer, nick: p.nick, char: p.char, here: p.here, race: p.race ? { ...p.race } : null })),
      round, latest: room.latest, seed: round ? room.seed : 0, starts: round ? room.starts : 0,
    };
    if (withToken) reply.token = me.token;
    return reply;
  }

  return function handle(body) {
    const a = body && body.action;
    if (a === 'create') {
      const room = newRoom(false);
      const token = addPlayer(room, body.nick, body.char);
      return [200, state(room, tokens.get(token).peer, true)];
    }
    if (a === 'join') {
      const room = rooms.get(String(body.code || '').toUpperCase());
      if (!room || room.quick || [...room.players.values()].filter((p) => p.here).length >= ROOM_MAX) return [404, { error: 'bad_code' }];
      const token = addPlayer(room, body.nick, body.char);
      return [200, state(room, tokens.get(token).peer, true)];
    }
    if (a === 'quick') {
      let room = [...rooms.values()].find((r) => r.quick && !racing(r) && r.latest === 0 && [...r.players.values()].filter((p) => p.here).length === 1);
      if (!room) room = newRoom(true);
      const token = addPlayer(room, body.nick, body.char);
      if ([...room.players.values()].filter((p) => p.here).length === 2) startRace(room);   // matched: off they go
      return [200, state(room, tokens.get(token).peer, true)];
    }
    const t = tokens.get(body && body.token);
    if (!t || !rooms.has(t.room.code) || !t.room.players.get(t.peer) || !t.room.players.get(t.peer).here) return [410, { error: 'expired' }];
    const { room, peer } = t;
    const me = room.players.get(peer);
    me.seen = now();
    if (a === 'leave') {
      me.here = false;
      if (me.race && !me.race.out) me.race.out = true;
      tokens.delete(body.token);
      tidy(room);
      return [200, { left: true }];
    }
    if (a === 'sync') {
      const run = body.run;
      if (run && me.race && me.race.id === body.round && !me.race.out) {
        me.race = { id: me.race.id, score: Math.max(0, run.score | 0), r: run.r | 0, x: +run.x || 0, f: run.f || 'f', out: !!run.out };
      }
      return [200, state(room, peer, false)];
    }
    if (a === 'start') {
      const others = [...room.players.values()].filter((p) => p.here && p.peer !== peer).length;
      if (room.host === peer && others > 0 && !racing(room)) startRace(room);
      return [200, state(room, peer, false)];
    }
    return [400, { error: 'invalid' }];
  };
}

/** An HTTP server: GET / -> the page, POST /api/race -> the race server. Resolves { url, close, handle, block(on) }. */
function startMockServer({ html, port = 0 } = {}) {
  const handle = createRaceServer();
  let blocked = false;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/api/race')) {
      let data = '';
      req.on('data', (c) => { data += c; });
      req.on('end', () => {
        if (blocked) { res.destroy(); return; }
        let body = null;
        try { body = JSON.parse(data); } catch { /* bad json */ }
        const [status, reply] = handle(body);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply));
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((r) => server.close(r)),
    handle,
    block: (on) => { blocked = on; },
  })));
}

module.exports = { createRaceServer, startMockServer };
