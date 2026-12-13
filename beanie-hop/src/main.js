// Wires the simulation, renderer, input, sound and UI together and runs the frame loop.
import * as THREE from 'three';
import * as C from './sim/config.js';
import { Game } from './sim/game.js';
import { trainState } from './sim/world.js';
import { decide } from './sim/bot.js';
import { randomSeed } from './sim/rng.js';
import { Renderer } from './render/scene.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import * as store from './storage.js';
import { CHARACTERS, ACHIEVEMENTS, characterInfo, newRun, checkAchievements, finishRun, buy, select, sanitize, unlockSecrets } from './progress.js';
import { LOOKS } from './characters.js';
import { LiveRace } from './versus/live.js';
import { courseCode, challengeCode, parseChallenge, newCourseSeed, raceCode, cleanNick } from './versus/codes.js';
import { Ghosts } from './render/ghosts.js';
import dogPortrait from '../assets/dog_portrait.webp';
import dogPhoto from '../assets/dog_head_photo.webp';

const params = new URLSearchParams(location.search + '&' + location.hash.slice(1));

async function loadCharacters() {
  const loader = new THREE.TextureLoader();
  const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));
  const chars = {};
  for (const c of CHARACTERS) {
    const L = LOOKS[c.id], tex = {};
    await Promise.all(Object.entries(L.files).map(async ([k, url]) => { tex[k] = await load(url); }));
    chars[c.id] = { id: c.id, tex, meta: L.meta, portrait: L.portrait };
  }
  const dog = { photo: await load(dogPhoto) };
  return { chars, dog };
}

function mergeHot(save, hot) { // progress carried over a republish of the page
  if (!hot || !hot.save || typeof hot.save !== 'object') return;
  const h = sanitize(hot.save);
  for (const k of ['best', 'games', 'hops', 'totalCorn']) save[k] = Math.max(save[k], h[k]);
  for (const id of h.owned) if (!save.owned.includes(id)) save.owned.push(id);
  for (const [k, v] of Object.entries(h.achievements)) if (!save.achievements[k]) save.achievements[k] = v;
  if (h.games >= save.games) save.corn = h.corn;
}

async function start(hot = {}) {
  const canvas = document.getElementById('gl');
  const save = store.load();
  mergeHot(save, hot);
  if (checkAchievements(save).length + unlockSecrets(save).length) store.save(save);   // players from before get what they already earned
  const sound = new Sound();
  sound.sfxOn = save.sfx; sound.musicOn = save.music;

  let renderer, chars;
  try {
    const loaded = await loadCharacters();
    chars = loaded.chars;
    renderer = new Renderer(canvas, { character: chars[save.selected], dog: loaded.dog });
  } catch (err) {
    document.getElementById('loading').textContent = 'This browser could not start 3D graphics (WebGL).';
    throw err;
  }

  let game = null, mode = 'title', acc = 0, last = performance.now(), deathShownAt = 0, overTimer = 0;
  let newBestShown = false, runStartBest = save.best, autopilot = params.has('autopilot'), timeScale = 1;
  let run = newRun(), runStartT = 0, runUnlocked = [], lastBark = 0;
  const trainActive = new Map();

  // ---- versus: challenge codes (work anywhere) and live races (the artifact's room capability)
  let vs = null;            // null | { kind: 'challenge', seed, target, best } | { kind: 'live', seed, raceId, outAt }
  let live = null, liveView = null, roomApi = null, liveState = 'checking', countdown = 0, lastReport = 0;
  const NICK_KEY = 'beanie-hop:nick';
  let nick = '';
  try { nick = cleanNick(localStorage.getItem(NICK_KEY) || ''); } catch { /* storage blocked */ }
  const setNick = (n) => { nick = cleanNick(n); try { localStorage.setItem(NICK_KEY, nick); } catch { /* storage blocked */ } };
  const myNick = () => nick || characterInfo(save.selected).name;
  (async () => {   // live races need the room capability (on claude.ai); this never blocks the game
    try { roomApi = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('room') : null; } catch { roomApi = null; }
    liveState = roomApi ? 'ready' : 'off';
    if (mode === 'versus') openVersus();
  })();

  const ui = new UI({
    click: () => { sound.unlock(); sound.click(); },
    pause: () => pause(),
    resume: () => resume(),
    restart: () => {
      if (vs && vs.kind === 'live') { if (live && live.isHost) startNextRace(); return; }
      newGame(true, vs && vs.kind === 'challenge' ? vs.seed : undefined);
    },
    home: () => { if (vs && vs.kind === 'live') { leaveRace(); return; } vs = null; newGame(false); },
    toggleSfx: () => { save.sfx = !save.sfx; sound.setSfx(save.sfx); store.save(save); ui.setToggles(save.sfx, save.music); },
    toggleMusic: () => { save.music = !save.music; sound.setMusic(save.music); store.save(save); ui.setToggles(save.sfx, save.music); },
    openShop: () => { mode = 'shop'; ui.shop(save, chars); },
    openTrophies: () => { mode = 'trophies'; ui.trophies(save, ACHIEVEMENTS); },
    closeOverlay: () => { if (mode === 'versus') setNick(ui.nick()); mode = 'title'; ui.title(save, ACHIEVEMENTS.length); },
    openVersus: () => openVersus(),
    newCourse: (n) => { setNick(n); vs = { kind: 'challenge', seed: newCourseSeed(), target: null, best: 0 }; newGame(true, vs.seed); },
    playCode: (text, n) => {
      setNick(n);
      const c = parseChallenge(text);
      if (!c) { ui.codeError(true); return; }
      vs = { kind: 'challenge', seed: c.seed, target: c.score, best: 0 };
      newGame(true, c.seed);
    },
    createRace: (n) => { setNick(n); enterRace(raceCode(), true); },
    joinRace: (text, n) => {
      setNick(n);
      const c = parseChallenge(String(text).split('-')[0]);
      if (!c) { ui.liveMessage('Race codes are 5 letters and numbers, like K7Q2M.'); return; }
      enterRace(c.code, false);
    },
    startRace: () => startNextRace(),
    leaveRace: () => leaveRace(),
    buy: (id) => {
      if (!buy(save, id)) return;
      wear(id);
      sound.best();
      ui.toast(characterInfo(id).name.toUpperCase() + '!');
      announce(checkAchievements(save));
      store.save(save);
      ui.shop(save, chars);
    },
    select: (id) => { if (select(save, id)) { wear(id); store.save(save); ui.shop(save, chars); } },
  });
  ui.setToggles(save.sfx, save.music);
  ui.setDogPortrait(dogPortrait);
  // on the title screen, stand the chicken in the free space between the logo and the buttons
  const frameTitle = () => {
    const top = document.querySelector('#title .logo').getBoundingClientRect().bottom;
    const bottom = document.querySelector('#title .title-bottom').getBoundingClientRect().top;
    const h = window.innerHeight || 1;
    if (top > 0 && bottom > top) renderer.titleFocus = Math.min(0.75, Math.max(0.35, ((top + bottom) / 2 + 0.06 * h) / h));
  };
  window.addEventListener('resize', () => setTimeout(frameTitle, 50));
  requestAnimationFrame(frameTitle);
  setTimeout(frameTitle, 600);   // after the logo font loads

  function wear(id) {
    renderer.setCharacter(chars[id]);
    ui.setPortrait(chars[id].portrait, id === 'beanie' || id === 'pompom');
  }
  wear(save.selected);

  // achievements: small banner during play, listed again on the game-over card
  function announce(list) {
    for (const a of list) {
      runUnlocked.push(a);
      ui.banner(a.name, '+' + a.reward + ' corn');
      sound.coin();
    }
    for (const id of unlockSecrets(save)) {   // the last achievement unlocks the secret character
      ui.banner('Secret character!', characterInfo(id).name + ' is in Characters');
      sound.best();
    }
    if (list.length) store.save(save);
  }

  function newGame(play, seed) {
    game = new Game(seed !== undefined ? seed : params.has('seed') ? +params.get('seed') : randomSeed());
    renderer.reset(game);
    acc = 0; newBestShown = false; runStartBest = save.best; overTimer = 0;
    run = newRun(); runUnlocked = [];
    trainActive.clear();
    sound.setBell(false);
    ui.danger(false);
    if (renderer.ghosts) renderer.ghosts.clear();
    ui.raceBoard(null);
    ui.vsChip(!vs ? '' : vs.kind === 'challenge' ? 'COURSE ' + courseCode(vs.seed) + (vs.target !== null ? ' \u00b7 BEAT ' + vs.target : '') : 'RACE ' + (live ? live.code : ''));
    if (play === 'countdown') { mode = 'countdown'; countdown = 3; ui.show('countdown'); ui.hud(0, save.best, 0); }
    else if (play) beginPlay();
    else { mode = 'title'; ui.title(save, ACHIEVEMENTS.length); }
  }

  // ---- versus -------------------------------------------------------------------------------------------
  function openVersus(msg) {
    mode = 'versus';
    ui.versus({ nick: myNick(), live: liveState, liveMsg: msg || (liveState === 'off'
      ? "Live races work when this game is open on claude.ai and your friends have been invited to it (Share, then add them). Here, use a challenge code instead." : '') });
  }

  async function enterRace(code, host) {
    if (!roomApi) { openVersus(); return; }
    if (!renderer.ghosts) renderer.ghosts = new Ghosts(renderer.scene, chars, document.getElementById('ghost-tags'));
    if (!live) {
      live = new LiveRace(roomApi, {
        characters: CHARACTERS.map((c) => c.id),
        onChange: (v) => onLive(v),
        onStart: (seed, raceId) => startCountdown(seed, raceId),
        onError: () => { live = null; liveView = null; if (vs && vs.kind === 'live') vs = null; if (renderer.ghosts) renderer.ghosts.clear(); ui.raceBoard(null); if (mode === 'lobby') openVersus('The race connection closed. Try again in a moment.'); },
      });
    }
    ui.liveMessage('Connecting...');
    try {
      await live.enter(code, { nick: myNick(), char: save.selected, host });
      mode = 'lobby';
      onLive(live.view());
    } catch (e) {
      const c = e && e.code;
      ui.liveMessage(c === 'not_permitted' ? "You can't join live races from here. Ask whoever shared the game to invite you, or use a challenge code."
        : 'Could not reach that race. Check the code and try again.');
    }
  }

  function onLive(v) {
    liveView = v;
    if (mode === 'lobby') ui.lobby(v, chars);
    else if (vs && vs.kind === 'live' && vs.raceId === v.raceId) {
      if (mode === 'play' || mode === 'over-wait') ui.raceBoard(v.board);
      if (mode === 'over') showRaceResults();
    }
  }

  function startNextRace() {
    if (live && live.isHost) live.startRace(newCourseSeed());
  }

  function startCountdown(seed, raceId) {
    vs = { kind: 'live', seed, raceId, outAt: 0 };
    newGame('countdown', seed);
    lastReport = 0;
  }

  function leaveRace() {
    if (live) live.leave();
    vs = null; liveView = null;
    if (renderer.ghosts) renderer.ghosts.clear();
    newGame(false);
  }

  function showRaceResults() {
    const v = liveView || (live && live.view());
    if (!v) return;
    ui.overVersus({ kind: 'live', board: v.board, finished: v.finished, isHost: v.isHost,
      canStart: v.finished || (vs.outAt && performance.now() - vs.outAt > 20000), hostNick: v.host && v.host.nick });
  }

  function reportRace(out) {
    if (!live || !vs || vs.kind !== 'live') return;
    const pos = game.pos(game.t);
    live.report({ score: game.score, r: game.p.r, x: pos.x, out, f: game.p.face });
  }

  function beginPlay() {
    mode = 'play'; ui.show('play'); ui.hud(0, save.best, 0);
    runStartT = game.t;
    if (!save.seenHelp) { save.seenHelp = true; store.save(save); }
  }

  function pause() {
    if (mode !== 'play') return;
    mode = 'pause'; ui.show('pause'); sound.setBell(false); game.queue.length = 0;
  }
  function resume() {
    if (mode !== 'pause') return;
    mode = 'play'; ui.show('play'); last = performance.now(); sound.resume();
  }

  const input = new Input(document.getElementById('app'), {
    blocked: (el) => !!(el && el.closest && el.closest('.ui, .card')),
    press: () => { if (mode === 'play' || mode === 'title') renderer.chicken.press(); },
    release: () => renderer.chicken.release(),
    move: (dir) => {
      sound.unlock();
      if (mode === 'title') beginPlay();
      if (mode === 'play') game.input(dir);
      else if (mode === 'over' && performance.now() - deathShownAt > 700 && !(vs && vs.kind === 'live')) ui.h.restart();
    },
    key: (code) => {
      if (mode === 'shop' || mode === 'trophies' || mode === 'versus') { if (code === 'Escape') ui.h.closeOverlay(); return true; }
      if (mode === 'lobby' || mode === 'countdown') return code === 'Escape' || code === 'Space';
      if (code === 'Escape' || code === 'KeyP') { if (mode === 'play') pause(); else if (mode === 'pause') resume(); return true; }
      if ((code === 'Enter' || code === 'Space') && mode === 'over') { sound.unlock(); if (!(vs && vs.kind === 'live')) ui.h.restart(); return true; }
      if ((code === 'Enter' || code === 'Space') && mode === 'pause') { resume(); return true; }
      return false;
    },
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); sound.suspend(); } else if (mode !== 'pause') sound.resume();
  });
  window.addEventListener('resize', () => renderer.resize());
  window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));

  function handleEvents() {
    const events = game.drainEvents();
    let changed = false;
    for (const e of events) {
      if (mode !== 'play' && mode !== 'over' && mode !== 'over-wait') continue;
      if (e.type === 'hop') sound.hop();
      else if (e.type === 'land') {
        sound.land(e.lane);
        if (e.onLog) run.logs++;
        else if (e.pad) run.pads++;
        if (e.lane === 'rail') run.rails++;
        changed = true;
      } else if (e.type === 'bump') sound.bump();
      else if (e.type === 'coin') { sound.coin(); run.corn = game.corn; changed = true; }
      else if (e.type === 'score') {
        run.score = e.score;
        if (e.score >= 30 && game.t - runStartT <= 20) run.fast30 = true;
        if (!newBestShown && runStartBest > 0 && e.score > runStartBest) { newBestShown = true; ui.toast('NEW BEST!'); sound.best(); }
        changed = true;
      } else if (e.type === 'eagleWarn') { ui.danger(true); sound.barkWarn(); lastBark = performance.now(); }
      else if (e.type === 'eagleWarnEnd') {
        ui.danger(false);
        if (e.reason) { run.escapes++; ui.toast('GOT AWAY!'); changed = true; }
      }
      else if (e.type === 'death') { ui.danger(false); onDeath(e.kind); }
    }
    if (changed && mode === 'play') announce(checkAchievements(save, run));
    renderer.effects(game, events);
  }

  function onDeath(kind) {
    if (kind === 'car') sound.splat();
    else if (kind === 'train') sound.trainHit();
    else if (kind === 'eagle') sound.pounce();
    else sound.splash();
    if (navigator.vibrate) { try { navigator.vibrate(kind === 'train' ? [60, 40, 90] : 70); } catch { /* not allowed */ } }
    sound.setBell(false);
    const newBest = game.score > save.best;
    run.death = kind;
    run.score = game.score;
    run.corn = game.corn;
    finishRun(save, run);
    save.hops += game.hops;
    const late = checkAchievements(save, run);
    for (const a of late) runUnlocked.push(a);
    for (const id of unlockSecrets(save)) ui.banner('Secret character!', characterInfo(id).name + ' is in Characters', true);
    store.save(save);
    overTimer = kind === 'eagle' ? 1.35 : kind === 'train' ? 1.1 : 0.85;
    if (vs && vs.kind === 'live') { reportRace(true); vs.outAt = performance.now(); }
    if (vs && vs.kind === 'challenge') vs.best = Math.max(vs.best, game.score);
    mode = 'over-wait';
    ui.pendingOver = { kind, score: game.score, best: save.best, newBest: newBest && game.score > 0, corn: game.corn, unlocked: runUnlocked.slice(), bank: save.corn };
  }

  // background sounds tied to the world: crossing bells and passing trains near the chicken
  function worldSounds(t) {
    let bell = false;
    for (let r = game.p.r - 3; r <= game.p.r + 7; r++) {
      const lane = game.lane(r);
      if (!lane || lane.type !== 'rail') continue;
      const s = trainState(lane, t);
      if (s.warn && !s.active) bell = true;
      if (s.active && !trainActive.get(r) && Math.abs(r - game.p.r) < 7) sound.horn();
      trainActive.set(r, s.active);
    }
    sound.setBell(bell && mode === 'play');
  }

  // adaptive quality: drop resolution, then shadows, if the device can't hold ~50 fps
  const perf = { frames: 0, time: 0, slow: 0, level: 0, fps: 60 };
  const LEVELS = [
    {},
    { dpr: Math.min(window.devicePixelRatio || 1, 1.5) },
    { dpr: Math.min(window.devicePixelRatio || 1, 1.25), shadowSize: 1024 },
    { dpr: 1, shadowSize: 1024, particles: 0.6 },
    { dpr: 1, shadows: false, particles: 0.5 },
  ];
  if (params.has('low')) { perf.level = 4; renderer.setQuality(LEVELS[4]); }
  function trackPerf(dt) {
    perf.frames++; perf.time += dt;
    if (perf.time < 1.5) return;
    perf.fps = perf.frames / perf.time;
    if (params.has('fps')) ui.fps(`${perf.fps.toFixed(0)} fps  q${perf.level}  dpr ${renderer.quality.dpr}`);
    if (perf.fps < 48 && !document.hidden && mode === 'play') perf.slow++; else perf.slow = 0;
    if (perf.slow >= 2 && perf.level < LEVELS.length - 1) { perf.level++; renderer.setQuality(LEVELS[perf.level]); perf.slow = 0; }
    perf.frames = 0; perf.time = 0;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (mode === 'pause') return;
    dt *= timeScale;
    if (mode === 'countdown') {
      countdown -= dt;
      ui.countdown(countdown > 0 ? Math.ceil(countdown) : 'GO!');
      if (countdown <= -0.35) { ui.countdown(null); beginPlay(); }
      else if (countdown <= 0 && !vs.going) { vs.going = true; sound.best(); }
    }
    if (vs && vs.kind === 'live' && live && renderer.ghosts) {
      if (mode === 'play' && now - lastReport > 110) { lastReport = now; reportRace(false); }
      const v = liveView;
      renderer.ghosts.sync(v ? v.players.filter((p) => !p.me && p.race && p.race.id === vs.raceId) : []);
    }
    if (mode === 'countdown') { renderer.render(game, game.t, dt, 'play', now / 1000); trackPerf(dt / timeScale); return; }
    if (autopilot && mode === 'play' && !game.p.hop && !game.queue.length && game.t >= game.p.bumpUntil && game.state !== 'dead') {
      const a = decide(game, 3);
      if (a) game.input(a);
    }
    acc += dt;
    let n = 0;
    while (acc >= C.DT && n < 40) { game.step(C.DT); acc -= C.DT; n++; }
    if (n >= 40) acc = 0;
    const t = game.t + acc;
    handleEvents();
    if (mode === 'play') {
      ui.hud(game.score, save.best, game.corn);
      worldSounds(t);
      if (game.eagleWarn && now - lastBark > 750) { sound.barkWarn(); lastBark = now; }   // keeps barking while it chases you
    }
    if (mode === 'over-wait') {
      overTimer -= dt;
      if (overTimer <= 0) {
        mode = 'over'; deathShownAt = performance.now(); ui.gameOver(ui.pendingOver); sound.gameOver();
        if (vs && vs.kind === 'challenge') ui.overVersus({ kind: 'challenge', course: courseCode(vs.seed), score: game.score, target: vs.target, share: challengeCode(vs.seed, vs.best) });
        else if (vs && vs.kind === 'live') showRaceResults();
        else ui.overVersus(null);
      }
    }
    sound.tempo = 1 + Math.min(0.35, game.score / 400);
    const view = mode === 'play' ? 'play' : mode === 'over' || mode === 'over-wait' ? 'over' : 'title';
    renderer.render(game, t, dt, view, now / 1000);
    if (game.p.r % 25 === 0) game.prune();
    trackPerf(dt / timeScale);
  }

  newGame(false);
  ui.loaded();
  requestAnimationFrame((t) => { last = t; frame(t); });

  // console / test hooks
  window.BeanieHop = {
    get game() { return game; },
    get mode() { return mode; },
    get perf() { return { ...perf, quality: { ...renderer.quality } }; },
    renderer,
    play: () => { if (mode === 'title') input.h.move('f'); },
    move: (d) => input.h.move(d),
    autopilot: (on = true) => { autopilot = on; },
    timeScale: (s) => { timeScale = s; },
    restart: (seed) => { if (seed !== undefined) params.set('seed', seed); newGame(true); },
    save: () => JSON.parse(JSON.stringify(save)),
  };
  try { window.claude?.hot?.snapshot?.(() => ({ save: JSON.parse(JSON.stringify(save)) })); } catch { /* not hosted on claude.ai */ }
}

const boot = (data) => start(data || {});
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? {});
