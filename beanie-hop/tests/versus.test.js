// Competing on different devices: challenge codes and live races (with an in-memory room standing in for the
// artifact's room capability). Run: node tests/versus.test.js
import { challengeCode, parseChallenge, courseCode, newCourseSeed, raceCode, roomName, cleanNick, readPlayer, pickHost, standings, COURSE_BITS } from '../src/versus/codes.js';
import { LiveRace } from '../src/versus/live.js';
import { RaceServer } from '../src/versus/server.js';
import { createRequire } from 'node:module';
import { FakeHub, tick } from './fake-room.mjs';
import { Game } from '../src/sim/game.js';

let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); pass++; console.log('  ok   ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.message)); } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const CHARS = ['beanie', 'redtee', 'pompom', 'curls'];

console.log('challenge codes');
await test('every course has a 5-character code that reads back exactly, with or without a score', () => {
  for (let i = 0; i < 2000; i++) {
    const seed = newCourseSeed(), score = i % 3 ? i : 0;
    const p = parseChallenge(challengeCode(seed, score));
    assert(p && p.seed === seed && p.score === (score || null), `seed ${seed} score ${score}`);
    assert(courseCode(seed).length === 5, 'length');
  }
  for (const s of [0, 1, 2 ** COURSE_BITS - 1]) assert(parseChallenge(courseCode(s)).seed === s, 'edge ' + s);
});
await test('typing is forgiving (case, spaces, O for 0, I or L for 1) and junk is refused', () => {
  const c = challengeCode(12345678, 42);
  assert(parseChallenge(' ' + c.toLowerCase().replace('-', ' - ') + ' ').seed === 12345678, 'messy typing');
  assert(parseChallenge(courseCode(0).replace(/0/g, 'O')).seed === 0, 'O for 0');
  for (const bad of ['', 'ABCD', 'ABCDEF', 'AB-CD', 'ABCDE-', 'ABCDE-123456', '<img>', null, 42]) assert(parseChallenge(bad) === null, 'accepted ' + bad);
});
await test('everyone who plays a code gets exactly the same course', () => {
  const { seed } = parseChallenge(challengeCode(newCourseSeed(), 10));
  const a = new Game(seed), b = new Game(seed);
  for (let r = 0; r < 120; r++) assert(JSON.stringify(a.lane(r)) === JSON.stringify(b.lane(r)), 'lane ' + r + ' differs');
});
await test('race codes name a room the platform accepts', () => {
  for (let i = 0; i < 200; i++) assert(/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(roomName(raceCode())), 'bad room name');
});

console.log('reading other players (untrusted)');
await test('nicknames are plain, short text', () => {
  assert(cleanNick('  Bob‮\u0000  the  great chicken king ') === 'Bob the great', 'cleaned: ' + cleanNick('  Bob‮\u0000  the  great chicken king '));
  assert(cleanNick(42) === '' && cleanNick('​') === '', 'junk');
});
await test('odd or hostile presence is ignored or clamped, never trusted', () => {
  const peer = (presence) => ({ peer: 'x', isMe: false, sameTab: false, presence });
  assert(readPlayer(peer({}), CHARS) === null && readPlayer(peer({ v: 2 }), CHARS) === null, 'not a player');
  const p = readPlayer(peer({ v: 1, nick: '<b>hi</b>', char: 'dragon', seed: -5, go: 1.5, race: { id: 3, score: 1e9, x: 99, r: 'far', out: 'yes', f: 'up' } }), CHARS);
  assert(p.nick === '<b>hi</b>' && p.char === 'beanie' && p.seed === null && p.go === 0, 'fields');
  assert(p.race.score === 0 && p.race.x === 0 && p.race.r === 0 && p.race.out === false && p.race.f === 'f', 'race fields');
});
await test('the host is whoever made the room; if they leave, whoever came first', () => {
  const ps = [{ peer: 'a', joined: 5, host: false }, { peer: 'b', joined: 9, host: true }, { peer: 'c', joined: 1, host: false }];
  assert(pickHost(ps).peer === 'b', 'creator');
  assert(pickHost(ps.filter((p) => p.peer !== 'b')).peer === 'c', 'earliest');
});
await test('standings: best score first, ties share a rank', () => {
  const mk = (peer, score, r) => ({ peer, race: { id: 2, score, r, out: false } });
  const b = standings([mk('a', 5, 5), mk('b', 9, 9), mk('c', 5, 7), { peer: 'd', race: { id: 1, score: 99 } }, { peer: 'e', race: null }], 2);
  assert(b.map((p) => p.peer).join() === 'b,c,a', b.map((p) => p.peer).join());
  assert(b.map((p) => p.rank).join() === '1,2,2', 'ranks ' + b.map((p) => p.rank).join());
});

console.log('live races (in-memory room)');
function device(hub, name) {
  const d = { name, starts: [], views: [], errors: [] };
  d.race = new LiveRace(hub.api(name), {
    characters: CHARS,
    onStart: (seed, id) => d.starts.push({ seed, id }),
    onChange: (v) => d.views.push(v),
    onError: (c) => d.errors.push(c),
    setTimer: (fn, ms) => { d.timers = d.timers || []; d.timers.push({ fn, ms }); },
  });
  d.view = () => d.race.view();
  return d;
}
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

await test('friends join by code, see each other, and the maker is the host', async () => {
  const hub = new FakeHub(), a = device(hub, 'A'), b = device(hub, 'B');
  await a.race.enter('K7Q2M', { nick: 'Ann', char: 'beanie', host: true });
  await b.race.enter('K7Q2M', { nick: 'Ben', char: 'curls' });
  await settle();
  for (const d of [a, b]) assert(d.view().players.map((p) => p.nick).join() === 'Ann,Ben', d.name + ': ' + d.view().players.map((p) => p.nick).join());
  assert(a.view().isHost && !b.view().isHost, 'host');
  assert(b.view().players.find((p) => p.nick === 'Ben').me && !b.view().players.find((p) => p.nick === 'Ann').me, 'me flag');
});
await test('the host starts: everyone in the room runs the same course; only the host can start', async () => {
  const hub = new FakeHub(), a = device(hub, 'A'), b = device(hub, 'B'), c = device(hub, 'C');
  await a.race.enter('ROOM1', { nick: 'Ann', char: 'beanie', host: true });
  await b.race.enter('ROOM1', { nick: 'Ben', char: 'redtee' });
  await c.race.enter('ROOM1', { nick: 'Cat', char: 'pompom' });
  await settle();
  assert(b.race.startRace(123) === 0, 'a guest started a race');
  const id = a.race.startRace(4242);
  await settle();
  for (const d of [a, b, c]) assert(d.starts.length === 1 && d.starts[0].seed === 4242 && d.starts[0].id === id, d.name + ' starts ' + JSON.stringify(d.starts));
});
await test('live positions and scores reach everyone; the board ranks them; the race ends when all are out', async () => {
  const hub = new FakeHub(), a = device(hub, 'A'), b = device(hub, 'B');
  await a.race.enter('ROOM2', { nick: 'Ann', char: 'beanie', host: true });
  await b.race.enter('ROOM2', { nick: 'Ben', char: 'redtee' });
  await settle();
  a.race.startRace(77); await settle();
  a.race.report({ score: 12, r: 12, x: 1.25, f: 'f' });
  b.race.report({ score: 30, r: 31, x: -2, f: 'l' });
  await settle();
  const board = a.view().board;
  assert(board.map((p) => p.nick + ':' + p.race.score).join() === 'Ben:30,Ann:12', JSON.stringify(board.map((p) => p.nick + ':' + p.race.score)));
  assert(board[0].race.x === -2 && board[0].race.f === 'l', 'position');
  assert(!a.view().finished, 'finished too early');
  a.race.report({ score: 12, r: 12, x: 1.25, out: true }); b.race.report({ score: 31, r: 32, x: -2, out: true });
  await settle();
  assert(b.view().finished && b.view().board[0].nick === 'Ben', 'not finished');
});
await test('someone who joins mid-race waits for the next one instead of being thrown in', async () => {
  const hub = new FakeHub(), a = device(hub, 'A'), b = device(hub, 'B');
  await a.race.enter('ROOM3', { nick: 'Ann', char: 'beanie', host: true });
  a.race.startRace(5); await settle();
  for (const t of a.timers) t.fn();   // the start window closes
  await settle();
  await b.race.enter('ROOM3', { nick: 'Late', char: 'curls' });
  await settle();
  assert(b.starts.length === 0 && b.view().waiting, 'late joiner was thrown into a race in progress');
  a.race.startRace(6); await settle();
  assert(b.starts.length === 1 && b.starts[0].seed === 6 && !b.view().waiting, 'late joiner missed the next race');
});
await test('if the host leaves, the next player takes over and race numbers keep counting up', async () => {
  const hub = new FakeHub(), a = device(hub, 'A'), b = device(hub, 'B');
  await a.race.enter('ROOM4', { nick: 'Ann', char: 'beanie', host: true });
  await b.race.enter('ROOM4', { nick: 'Ben', char: 'redtee' });
  await settle();
  const first = a.race.startRace(1); await settle();
  await a.race.leave(); await settle();
  assert(b.view().isHost, 'no new host');
  const second = b.race.startRace(2); await settle();
  assert(second > first && b.starts.at(-1).seed === 2, `numbers ${first} -> ${second}`);
});
await test('a forged start from someone who is not the host is ignored', async () => {
  const hub = new FakeHub(), a = device(hub, 'A'), b = device(hub, 'B');
  await a.race.enter('ROOM5', { nick: 'Ann', char: 'beanie', host: true });
  await b.race.enter('ROOM5', { nick: 'Ben', char: 'redtee' });
  await settle();
  b.race.room._forge({ go: 50, seed: 999, open: 1 });   // Ben pretends to start a race
  await settle();
  assert(a.starts.length === 0 && b.starts.length === 0, 'forged start was obeyed');
});
await test('a room the platform refuses is reported, not crashed on', async () => {
  const d = new LiveRace({ join: () => Promise.reject({ code: 'not_permitted' }) }, { characters: CHARS });
  let code = null;
  try { await d.enter('ABCDE', { nick: 'x', char: 'beanie' }); } catch (e) { code = e.code; }
  assert(code === 'not_permitted' && !d.inRoom, 'refusal');
});

console.log('the online race server (a stand-in that speaks its protocol)');
const { createRaceServer } = createRequire(import.meta.url)('./race-server-mock.cjs');
/** A clock the test moves by hand, shared by the clients and the stand-in server. */
function manualClock() {
  let t = 1_000_000;
  const q = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { at: t + (ms || 0), fn }; q.push(h); return h; },
    clearTimer: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        q.sort((x, y) => x.at - y.at);
        if (!q.length || q[0].at > end) break;
        const h = q.shift();
        t = Math.max(t, h.at);
        h.fn();
        for (let i = 0; i < 4; i++) await tick();
      }
      t = end;
    },
  };
}
function onlinePlayer(handle, clock, name, { fail = () => null } = {}) {
  const d = { name, starts: [], errors: [], calls: [] };
  const request = async (body) => {
    d.calls.push(body.action + (body.run ? '+run' : ''));
    const f = fail(body);
    if (f) throw Object.assign(new Error('no'), { code: f });
    const [status, reply] = handle(body);
    if (status >= 400 || reply.error) throw Object.assign(new Error('no'), { code: reply.error || 'offline' });
    return JSON.parse(JSON.stringify(reply));
  };
  d.race = new RaceServer({ characters: CHARS, request, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    onStart: (seed, id, deadline) => d.starts.push({ seed, id, deadline }), onChange: (v) => { d.view = v; }, onError: (c) => d.errors.push(c) });
  return d;
}
await test('Quick Race: two players searching are matched, and both count down to the same moment on the same course', async () => {
  const clock = manualClock(), handle = createRaceServer({ now: clock.now });
  const a = onlinePlayer(handle, clock, 'A'), b = onlinePlayer(handle, clock, 'B');
  await a.race.enter('', { nick: 'Ann', char: 'beanie', quick: true });
  assert(a.view.quick && a.starts.length === 0 && a.view.players.length === 1, 'should be searching alone');
  await b.race.enter('', { nick: 'Ben', char: 'curls', quick: true });
  await clock.advance(1500);
  for (const d of [a, b]) assert(d.starts.length === 1, d.name + ' never started: ' + JSON.stringify(d.starts));
  assert(a.starts[0].seed === b.starts[0].seed && a.starts[0].id === b.starts[0].id, 'different races');
  assert(Math.abs(a.starts[0].deadline - b.starts[0].deadline) < 1, 'different start times');
  assert(b.starts[0].deadline - clock.now() > 1500, 'the countdown should still be running');
});
await test('rooms: make one, join by code, the host starts, runs and results reach everyone, leaving hands the room on', async () => {
  const clock = manualClock(), handle = createRaceServer({ now: clock.now });
  const a = onlinePlayer(handle, clock, 'A'), b = onlinePlayer(handle, clock, 'B');
  await a.race.enter('', { nick: 'Ann', char: 'beanie', host: true });
  const code = a.view.code;
  assert(/^[0-9A-Z]{5}$/.test(code) && a.view.isHost, 'room ' + code);
  await b.race.enter(code, { nick: 'Ben', char: 'redtee' });
  await clock.advance(1000);
  assert(a.view.players.length === 2 && !b.view.isHost, 'both in the room');
  b.race.startRace();   // not the host: nothing happens
  await clock.advance(1000);
  assert(!a.starts.length, 'a guest started the race');
  a.race.startRace();
  await clock.advance(1000);
  assert(a.starts.length === 1 && b.starts.length === 1 && a.starts[0].seed === b.starts[0].seed, 'the race did not start for both');
  a.race.report({ score: 7, r: 7, x: 1, f: 'f' });
  b.race.report({ score: 3, r: 3, x: -1, f: 'l' });
  await clock.advance(1000);
  assert(a.view.board.map((p) => p.nick + p.race.score).join() === 'Ann7,Ben3', 'board ' + a.view.board.map((p) => p.nick + p.race.score).join());
  b.race.report({ score: 3, r: 3, x: -1, out: true });
  a.race.report({ score: 9, r: 9, x: 0, out: true });
  await clock.advance(1000);
  assert(a.view.finished && b.view.finished && b.view.board[0].nick === 'Ann', 'results');
  await a.race.leave();
  await clock.advance(1500);
  assert(b.view.isHost && b.view.players.length === 1, 'the room should pass to Ben');
});
await test('a wrong room code is refused with a reason the menu can show', async () => {
  const clock = manualClock(), handle = createRaceServer({ now: clock.now });
  const a = onlinePlayer(handle, clock, 'A');
  let code = null;
  try { await a.race.enter('ZZZZZ', { nick: 'Ann', char: 'beanie' }); } catch (e) { code = e.code; }
  assert(code === 'bad_code', 'got ' + code);
});
await test('a dropped connection: keeps trying with back-off, shows it, and gives up after five failures', async () => {
  const clock = manualClock(), handle = createRaceServer({ now: clock.now });
  let down = false;
  const a = onlinePlayer(handle, clock, 'A', { fail: (b) => (down && b.action !== 'leave' ? 'offline' : null) });
  await a.race.enter('', { nick: 'Ann', char: 'beanie', host: true });
  down = true;
  await clock.advance(1500);
  assert(a.view.connected === false && !a.errors.length, 'should show reconnecting first');
  down = false;
  await clock.advance(5000);
  assert(a.view.connected === true && !a.errors.length, 'should be back');
  down = true;
  await clock.advance(30000);
  assert(a.errors.length === 1, 'should give up once: ' + a.errors.join());
});
await test('an expired seat ends it at once; runs are only sent when they change, and nothing after being out', async () => {
  const clock = manualClock(), handle = createRaceServer({ now: clock.now });
  const a = onlinePlayer(handle, clock, 'A'), b = onlinePlayer(handle, clock, 'B');
  await a.race.enter('', { nick: 'Ann', char: 'beanie', quick: true });
  await b.race.enter('', { nick: 'Ben', char: 'beanie', quick: true });
  await clock.advance(1000);
  a.calls.length = 0;
  for (let i = 0; i < 3; i++) a.race.report({ score: 1, r: 1, x: 0, f: 'f' });
  await clock.advance(2000);
  assert(a.calls.filter((c) => c === 'sync+run').length === 1, 'sent the same run more than once: ' + a.calls.join());
  a.race.report({ score: 2, r: 2, x: 0, out: true });
  a.race.report({ score: 5, r: 5, x: 0, out: false });
  await clock.advance(2000);
  const mine = a.view.board.find((p) => p.me);
  assert(mine.race.out && mine.race.score === 2, 'kept reporting after being out');
  const c = onlinePlayer(() => [410, { error: 'expired' }], clock, 'C');
  c.race.token = 'x'; c.race.round = 0; c.race.current = { latest: 0 };
  await c.race.poll();
  assert(c.errors.join() === 'expired', 'expired should end the race: ' + c.errors.join());
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
