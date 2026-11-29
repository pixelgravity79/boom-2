// Competing on different devices. Two ways:
//  - challenge codes: a short code names a course (the seed of the world). Anyone who plays the code gets the
//    exact same roads, rivers and trains, on any device, with no account. A code can carry a score to beat.
//  - live races (live.js): friends in the same race room run the same course at the same time and see each
//    other. Everything a player shares there is read through readPlayer(), which trusts nothing.
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford base32: no I, L, O or U to misread
export const COURSE_BITS = 25;                       // 5 characters
const MAX_SCORE = 99999;

export function newCourseSeed(rand = Math.random) {
  return Math.floor(rand() * 2 ** COURSE_BITS) % 2 ** COURSE_BITS;
}

export function courseCode(seed) {
  let n = seed >>> 0, s = '';
  for (let i = 0; i < 5; i++) { s = ALPHA[n & 31] + s; n = Math.floor(n / 32); }
  return s;
}

/** "K7Q2M" (a course) or "K7Q2M-57" (a course and a score to beat). */
export function challengeCode(seed, score = 0) {
  const sc = Math.max(0, Math.min(MAX_SCORE, Math.floor(score) || 0));
  return courseCode(seed) + (sc > 0 ? '-' + sc : '');
}

/** Reads what someone typed or pasted. Forgiving: any case, spaces, O for 0, I or L for 1. null if it isn't a code. */
export function parseChallenge(text) {
  if (typeof text !== 'string') return null;
  const t = text.toUpperCase().replace(/\s+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const m = /^([0-9A-HJKMNP-TV-Z]{5})(?:-(\d{1,5}))?$/.exec(t);
  if (!m) return null;
  let seed = 0;
  for (const ch of m[1]) seed = seed * 32 + ALPHA.indexOf(ch);
  return { seed, score: m[2] ? +m[2] : null, code: m[1] };
}

/** A fresh race room code: same alphabet, so it reads and types the same way. */
export const raceCode = (rand = Math.random) => courseCode(newCourseSeed(rand));
/** The named room a race code lives in (the room capability's name grammar). */
export const roomName = (code) => 'race-' + code.toLowerCase();

/** A nickname someone else typed: plain printable text, at most 14 characters. */
export function cleanNick(s) {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁯﻿]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 14).trim();
}

const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/**
 * One room peer -> a player, or null if it isn't one (another page, or nonsense). Presence is untrusted: anyone
 * in the room writes their own, so every field is checked and anything odd is dropped.
 * peer: { peer, isMe, sameTab, presence }; characters: the ids that exist.
 */
export function readPlayer(peer, characters) {
  const p = peer && peer.presence;
  if (!p || p.v !== 1) return null;
  const raceIn = p.race && typeof p.race === 'object' ? p.race : null;
  const race = raceIn && int(raceIn.id, 1, 1e9) !== null ? {
    id: raceIn.id,
    score: int(raceIn.score, 0, MAX_SCORE) ?? 0,
    r: int(raceIn.r, -50, 1e6) ?? 0,
    x: num(raceIn.x, -8, 8) ?? 0,
    out: raceIn.out === true,
    f: ['f', 'b', 'l', 'r'].includes(raceIn.f) ? raceIn.f : 'f',
  } : null;
  return {
    peer: String(peer.peer),
    me: !!peer.isMe && !!peer.sameTab,
    nick: cleanNick(p.nick) || 'Player',
    char: characters.includes(p.char) ? p.char : characters[0],
    joined: num(p.joined, 0, 1e14) ?? 1e14,
    host: p.host === 1,
    seen: int(p.seen, 0, 1e9) ?? 0,
    go: int(p.go, 0, 1e9) ?? 0,
    seed: int(p.seed, 0, 2 ** COURSE_BITS - 1),
    open: p.open === 1,
    race,
  };
}

/** Who runs the room: whoever made it (earliest, if several claim it); if they've left, whoever came first. */
export function pickHost(players) {
  const order = (a, b) => a.joined - b.joined || (a.peer < b.peer ? -1 : 1);
  const claim = players.filter((p) => p.host).sort(order);
  return claim[0] || players.slice().sort(order)[0] || null;
}

/** Everyone in race `raceId`, best first (score, then furthest row), with ranks (ties share one). */
export function standings(players, raceId) {
  const list = players.filter((p) => p.race && p.race.id === raceId)
    .sort((a, b) => b.race.score - a.race.score || b.race.r - a.race.r || (a.peer < b.peer ? -1 : 1));
  let rank = 0, prev = null;
  return list.map((p, i) => {
    if (!prev || prev.race.score !== p.race.score) rank = i + 1;
    prev = p;
    return { ...p, rank };
  });
}
