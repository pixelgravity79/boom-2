// Shop, achievements and save-data tests.  Run: node tests/progress.test.js
import { CHARACTERS, ACHIEVEMENTS, DEFAULT_SAVE, newRun, checkAchievements, finishRun, shopState, buy, select, sanitize, unlockSecrets } from '../src/progress.js';

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok   ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

console.log('catalogue');
test('four characters (one secret), the original is free, ids and achievement ids are unique', () => {
  assert(CHARACTERS.length === 4 && CHARACTERS[0].id === 'beanie' && CHARACTERS[0].price === 0 && CHARACTERS.filter((c) => c.secret).length === 1);
  assert(new Set(CHARACTERS.map((c) => c.id)).size === CHARACTERS.length);
  assert(new Set(ACHIEVEMENTS.map((a) => a.id)).size === ACHIEVEMENTS.length && ACHIEVEMENTS.length >= 18);
  for (const a of ACHIEVEMENTS) assert(a.name && a.desc && a.reward > 0, a.id);
});

console.log('shop');
test('cannot buy without enough corn, and nothing changes', () => {
  const s = DEFAULT_SAVE(); s.corn = 49;
  const st = shopState(s, 'redtee');
  assert(st.state === 'short' && st.short === 1, JSON.stringify(st));
  assert(!buy(s, 'redtee') && s.corn === 49 && s.owned.length === 1 && s.selected === 'beanie');
});
test('buying spends the price, owns and wears the character', () => {
  const s = DEFAULT_SAVE(); s.corn = 120;
  assert(buy(s, 'redtee') && s.corn === 70 && s.owned.includes('redtee') && s.selected === 'redtee');
  assert(shopState(s, 'redtee').state === 'selected');
});
test('cannot buy twice, buy unknown ids or buy the free original', () => {
  const s = DEFAULT_SAVE(); s.corn = 500;
  assert(buy(s, 'pompom') && !buy(s, 'pompom') && s.corn === 400);
  assert(!buy(s, 'nobody') && !buy(s, 'beanie') && s.corn === 400);
});
test('you can only wear characters you own', () => {
  const s = DEFAULT_SAVE();
  assert(!select(s, 'pompom') && s.selected === 'beanie');
  s.corn = 100; buy(s, 'pompom');
  assert(select(s, 'beanie') && s.selected === 'beanie' && select(s, 'pompom') && s.selected === 'pompom');
});

console.log('achievements');
test('distance achievements unlock during a run and pay their reward once', () => {
  const s = DEFAULT_SAVE(), r = newRun();
  r.score = 26;
  const got = checkAchievements(s, r).map((a) => a.id);
  assert(got.includes('row10') && got.includes('row25') && !got.includes('row50'), got.join());
  assert(s.corn === 15, 'corn ' + s.corn);
  assert(checkAchievements(s, r).length === 0 && s.corn === 15, 'paid twice');
});
test('each way to die has its own achievement', () => {
  for (const [kind, id] of [['car', 'die_car'], ['train', 'die_train'], ['splash', 'die_water'], ['swept', 'die_water'], ['eagle', 'die_eagle']]) {
    const s = DEFAULT_SAVE(), r = newRun(); r.death = kind;
    assert(checkAchievements(s, r).some((a) => a.id === id), kind);
  }
});
test('per-run counters: logs, lily pads, railways, corn, speed', () => {
  const s = DEFAULT_SAVE(), r = newRun();
  Object.assign(r, { logs: 10, pads: 5, rails: 10, corn: 5, fast30: true });
  const got = checkAchievements(s, r).map((a) => a.id);
  for (const id of ['logs10', 'pads5', 'rails10', 'corn5run', 'corn1', 'speed30']) assert(got.includes(id), id + ' missing: ' + got.join());
});
test('lifetime corn counts banked runs plus the current one, never twice', () => {
  const s = DEFAULT_SAVE(), r = newRun();
  s.totalCorn = 95; r.corn = 5;
  assert(checkAchievements(s, r).some((a) => a.id === 'corn100'), 'corn100 during run');
  const s2 = DEFAULT_SAVE(), r2 = newRun();
  s2.totalCorn = 90; r2.corn = 5;
  finishRun(s2, r2);
  assert(s2.totalCorn === 95 && !checkAchievements(s2, r2).some((a) => a.id === 'corn100'), 'banked corn counted twice');
});
test('finishing a run banks corn, best and games exactly once', () => {
  const s = DEFAULT_SAVE(), r = newRun();
  r.score = 12; r.corn = 3;
  finishRun(s, r); finishRun(s, r);
  assert(s.games === 1 && s.best === 12 && s.corn === 3 && s.totalCorn === 3, JSON.stringify(s));
});
test('shop achievements: first purchase, then the whole flock', () => {
  const s = DEFAULT_SAVE(); s.corn = 150;
  buy(s, 'redtee');
  assert(checkAchievements(s).map((a) => a.id).includes('shopper'));
  buy(s, 'pompom');
  assert(checkAchievements(s).map((a) => a.id).includes('flock'));
});
test('progress bars report have/need', () => {
  const s = DEFAULT_SAVE(); s.games = 4;
  const g = ACHIEVEMENTS.find((a) => a.id === 'games10');
  assert(JSON.stringify(g.progress(s, null)) === '[4,10]');
});

test('the secret character cannot be bought, whatever your corn', () => {
  const s = DEFAULT_SAVE(); s.corn = 99999;
  const st = shopState(s, 'curls');
  assert(st.state === 'secret' && st.need === ACHIEVEMENTS.length, JSON.stringify(st));
  assert(!buy(s, 'curls') && !select(s, 'curls') && s.corn === 99999);
});
test('earning every achievement unlocks the secret character, once', () => {
  const s = DEFAULT_SAVE();
  for (const a of ACHIEVEMENTS.slice(1)) s.achievements[a.id] = 1;
  assert(unlockSecrets(s).length === 0, 'unlocked one achievement early');
  s.achievements[ACHIEVEMENTS[0].id] = 1;
  assert(unlockSecrets(s).join() === 'curls' && s.owned.includes('curls'), 'not unlocked');
  assert(unlockSecrets(s).length === 0, 'unlocked twice');
  assert(select(s, 'curls') && s.selected === 'curls');
});
test('Full Flock needs only the shop characters (no circular unlock)', () => {
  const s = DEFAULT_SAVE(); s.corn = 150;
  buy(s, 'redtee'); buy(s, 'pompom');
  assert(checkAchievements(s).some((a) => a.id === 'flock'), 'flock should not need the secret character');
});

console.log('saves');
test('an old save keeps its best and corn, and gains the new fields', () => {
  const s = sanitize({ best: 41, corn: 17, games: 9, hops: 300, sfx: false, music: true, seenHelp: true });
  assert(s.best === 41 && s.corn === 17 && s.totalCorn === 17 && s.games === 9 && s.sfx === false);
  assert(s.owned.join() === 'beanie' && s.selected === 'beanie' && Object.keys(s.achievements).length === 0);
});
test('corrupted or hostile values are repaired', () => {
  const s = sanitize({ best: -5, corn: 'lots', owned: ['pompom', 'pompom', 'hacker', 7], selected: 'hacker', achievements: { row10: 123, fake: 1, row25: 'x' } });
  assert(s.best === 0 && s.corn === 0, 'numbers');
  assert(s.owned.join() === 'beanie,pompom' && s.selected === 'beanie', s.owned.join() + ' / ' + s.selected);
  assert(Object.keys(s.achievements).join() === 'row10', JSON.stringify(s.achievements));
  for (const bad of [null, 'x', 42, []]) assert(sanitize(bad).owned.join() === 'beanie');
});
test('a selected character that is owned survives a reload', () => {
  const s = sanitize(JSON.parse(JSON.stringify({ ...DEFAULT_SAVE(), owned: ['beanie', 'redtee'], selected: 'redtee' })));
  assert(s.selected === 'redtee');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
