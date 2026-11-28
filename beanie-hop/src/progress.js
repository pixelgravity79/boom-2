// Shop, achievements and save data. Pure logic (no DOM), so it runs in Node tests too.

export const CHARACTERS = [
  { id: 'beanie', name: 'Beanie', price: 0, blurb: 'The original. Never takes the hat off.' },
  { id: 'redtee', name: 'Red Tee', price: 50, blurb: 'Fresh out of bed, hair still has opinions.' },
  { id: 'pompom', name: 'Pom-Pom', price: 100, blurb: 'Puffer jacket, bobble hat, big grin.' },
  { id: 'curls', name: 'Curls', price: null, secret: true, blurb: 'The secret character. Pulls faces at traffic.' },
];
const SHOP = CHARACTERS.filter((c) => !c.secret);   // the ones corn can buy
const IDS = new Set(CHARACTERS.map((c) => c.id));
export const characterInfo = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];

// test(save, run) decides; progress(save, run) -> [have, need] for the progress bar (optional)
const A = (id, name, desc, reward, test, progress = null) => ({ id, name, desc, reward, test, progress });
const lifeCorn = (s, r) => s.totalCorn + (r && !r.banked ? r.corn : 0);
const best = (s, r) => Math.max(s.best, r ? r.score : 0);

export const ACHIEVEMENTS = [
  A('row10', 'Why Did He Cross?', 'Reach row 10', 5, (s, r) => best(s, r) >= 10, (s, r) => [best(s, r), 10]),
  A('row25', 'Road Warrior', 'Reach row 25', 10, (s, r) => best(s, r) >= 25, (s, r) => [best(s, r), 25]),
  A('row50', 'Half Century', 'Reach row 50', 15, (s, r) => best(s, r) >= 50, (s, r) => [best(s, r), 50]),
  A('row100', 'Century Chicken', 'Reach row 100', 25, (s, r) => best(s, r) >= 100, (s, r) => [best(s, r), 100]),
  A('row200', 'Unstoppable', 'Reach row 200', 50, (s, r) => best(s, r) >= 200, (s, r) => [best(s, r), 200]),
  A('corn1', 'First Kernel', 'Pick up your first corn', 2, (s, r) => lifeCorn(s, r) >= 1),
  A('corn5run', 'Corn Run', 'Pick up 5 corn in one run', 10, (s, r) => !!r && r.corn >= 5),
  A('corn100', 'Corn Baron', 'Pick up 100 corn in total', 20, (s, r) => lifeCorn(s, r) >= 100, (s, r) => [lifeCorn(s, r), 100]),
  A('logs10', 'Lumberjack', 'Land on 10 logs in one run', 10, (s, r) => !!r && r.logs >= 10),
  A('pads5', 'Lily Hopper', 'Land on 5 lily pads in one run', 10, (s, r) => !!r && r.pads >= 5),
  A('rails10', 'Train Spotter', 'Cross 10 railway tracks in one run', 10, (s, r) => !!r && r.rails >= 10),
  A('speed30', 'In a Hurry', 'Reach row 30 within 20 seconds', 15, (s, r) => !!r && r.fast30),
  A('die_car', 'Pancake', 'Get flattened by a car', 3, (s, r) => !!r && r.death === 'car'),
  A('die_train', 'Wrong Platform', 'Get hit by a train', 3, (s, r) => !!r && r.death === 'train'),
  A('die_water', "Can't Swim", 'End up in the river', 3, (s, r) => !!r && (r.death === 'splash' || r.death === 'swept')),
  A('dog_escape', 'Not Today!', 'Get away from the dog', 10, (s, r) => !!r && r.escapes >= 1),
  A('die_eagle', 'Dog Pile', 'Get pounced on by the dog', 3, (s, r) => !!r && r.death === 'eagle'),   // id kept from the eagle days so saves stay valid
  A('games10', 'Regular', 'Play 10 games', 10, (s) => s.games >= 10, (s) => [s.games, 10]),
  A('games50', 'Hooked', 'Play 50 games', 25, (s) => s.games >= 50, (s) => [s.games, 50]),
  A('shopper', 'New Look', 'Unlock a new character', 5, (s) => s.owned.length >= 2),
  A('flock', 'Full Flock', 'Unlock every shop character', 30, (s) => SHOP.every((c) => s.owned.includes(c.id)), (s) => [SHOP.filter((c) => s.owned.includes(c.id)).length, SHOP.length]),
];
const ACH_IDS = new Set(ACHIEVEMENTS.map((a) => a.id));

/** A fresh per-run tracker. */
export const newRun = () => ({ score: 0, corn: 0, logs: 0, pads: 0, rails: 0, escapes: 0, fast30: false, death: null, banked: false });

/** Unlock everything newly earned; pays each reward into the corn balance. Returns the newly unlocked achievements. */
export function checkAchievements(save, run = null, now = Date.now()) {
  const got = [];
  for (const a of ACHIEVEMENTS) {
    if (save.achievements[a.id]) continue;
    if (a.test(save, run)) {
      save.achievements[a.id] = now;
      save.corn += a.reward;
      got.push(a);
    }
  }
  return got;
}

/** Bank a finished run into the save (call once, at death). */
export function finishRun(save, run) {
  if (run.banked) return;
  save.games += 1;
  save.best = Math.max(save.best, run.score);
  save.corn += run.corn;
  save.totalCorn += run.corn;
  run.banked = true;
}

export function shopState(save, id) {
  const c = characterInfo(id);
  if (save.owned.includes(c.id)) return { state: save.selected === c.id ? 'selected' : 'owned', price: c.price };
  if (c.secret) return { state: 'secret', have: Object.keys(save.achievements).length, need: ACHIEVEMENTS.length };
  if (save.corn >= c.price) return { state: 'buyable', price: c.price };
  return { state: 'short', price: c.price, short: c.price - save.corn };
}

/** Buy and wear a character. Returns false (and changes nothing) if it can't be bought. */
export function buy(save, id) {
  if (!IDS.has(id) || shopState(save, id).state !== 'buyable') return false;
  save.corn -= characterInfo(id).price;
  save.owned.push(id);
  save.selected = id;
  return true;
}

/** Secret characters: every achievement earned unlocks them. Returns the ids newly unlocked. */
export function unlockSecrets(save) {
  const got = [];
  if (ACHIEVEMENTS.every((a) => save.achievements[a.id])) {
    for (const c of CHARACTERS) if (c.secret && !save.owned.includes(c.id)) { save.owned.push(c.id); got.push(c.id); }
  }
  return got;
}

export function select(save, id) {
  if (!save.owned.includes(id)) return false;
  save.selected = id;
  return true;
}

const num = (v) => (Number.isFinite(+v) && +v >= 0 ? Math.floor(+v) : 0);
export const DEFAULT_SAVE = () => ({
  best: 0, corn: 0, totalCorn: 0, games: 0, hops: 0, sfx: true, music: true, seenHelp: false,
  owned: ['beanie'], selected: 'beanie', achievements: {},
});

/** Repair anything stored (old versions, hand edits, corruption) into a valid save. */
export function sanitize(raw) {
  const d = DEFAULT_SAVE();
  if (!raw || typeof raw !== 'object') return d;
  for (const k of ['best', 'corn', 'games', 'hops']) d[k] = num(raw[k]);
  d.totalCorn = raw.totalCorn === undefined ? d.corn : Math.max(num(raw.totalCorn), 0); // older saves only had a balance
  for (const k of ['sfx', 'music', 'seenHelp']) if (typeof raw[k] === 'boolean') d[k] = raw[k];
  if (Array.isArray(raw.owned)) d.owned = ['beanie', ...new Set(raw.owned.filter((id) => IDS.has(id) && id !== 'beanie'))];
  d.selected = d.owned.includes(raw.selected) ? raw.selected : 'beanie';
  if (raw.achievements && typeof raw.achievements === 'object') {
    for (const [k, v] of Object.entries(raw.achievements)) if (ACH_IDS.has(k) && Number.isFinite(+v) && +v > 0) d.achievements[k] = +v;
  }
  return d;
}
