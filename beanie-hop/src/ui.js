// DOM overlay: title, HUD, pause and game-over card.
import { CHARACTERS, shopState } from './progress.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

const ICONS = {
  sfx: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a4.5 4.5 0 0 1 0 7" stroke="#2a2230" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  sfxOff: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9l5 6M21 9l-5 6" stroke="#2a2230" stroke-width="2" stroke-linecap="round"/></svg>',
  music: '<svg viewBox="0 0 24 24"><path d="M9 17V6l10-2v11" stroke="#2a2230" stroke-width="2" fill="none"/><circle cx="7" cy="17" r="2.6"/><circle cx="17" cy="15" r="2.6"/></svg>',
  musicOff: '<svg viewBox="0 0 24 24"><path d="M9 17V6l10-2v11" stroke="#2a2230" stroke-width="2" fill="none"/><circle cx="7" cy="17" r="2.6"/><circle cx="17" cy="15" r="2.6"/><path d="M3 3l18 18" stroke="#2a2230" stroke-width="2.2" stroke-linecap="round"/></svg>',
};

const DEATHS = {
  car: { title: 'SPLAT!', quips: ['Should have looked both ways.', 'Bro did NOT look both ways.', 'Flat as a pancake. A very handsome pancake.', 'That car did not brake for poultry.', { t: 'Squashed. The beanie survived, at least.', hat: true }, 'Certified poultry moment.'] },
  train: { title: 'TOOT TOOT!', quips: ['That train had places to be.', 'The bells were ringing for a reason.', 'Next stop: the great coop in the sky.', 'Really thought they had that one.'] },
  splash: { title: 'SPLASH!', quips: ["Can't swim. Never could.", 'Chickens and rivers: not friends.', { t: 'The beanie is not waterproof.', hat: true }, '"One more hop," they said.'] },
  swept: { title: 'SWEPT AWAY!', quips: ['Rode that log a bit too long.', 'Off to see the ocean, apparently.', 'Has left the premises.'] },
  eagle: { title: 'POUNCED!', quips: ['The dog wanted to play.', 'Caught by the fluffiest predator.', 'Good dog. Bad timing.', 'Should have kept hopping.', 'Pinned. Licked. Defeated.'] },   // the chaser is a dog
};

export class UI {
  constructor(h) {
    this.h = h;
    this.el = {};
    for (const id of ['hud', 'score', 'hud-best', 'corn', 'title', 'title-best', 'title-corn', 'pause', 'over', 'over-title', 'quip', 'over-score', 'over-best', 'over-corn', 'new-best', 'portrait', 'toast', 'fps', 'loading', 'shop', 'trophies', 'shop-list', 'shop-corn', 'ach-list', 'ach-count', 'trophy-count', 'over-unlocked', 'banner',
      'versus', 'lobby', 'countdown', 'vs-chip', 'raceboard', 'over-vs', 'vs-live-msg', 'vs-code-msg', 'lobby-list', 'lobby-status', 'lobby-start', 'again-btn', 'home-btn']) this.el[id] = $(id);
    const on = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); h.click(); fn(); });
    on('pause-btn', h.pause);
    on('resume-btn', h.resume);
    on('again-btn', h.restart);
    on('home-btn', h.home);
    on('home-btn-2', h.home);
    for (const id of ['sfx-btn', 'sfx-btn-2']) on(id, h.toggleSfx);
    for (const id of ['music-btn', 'music-btn-2']) on(id, h.toggleMusic);
    on('shop-btn', h.openShop);
    on('trophy-btn', h.openTrophies);
    on('shop-done', h.closeOverlay);
    on('ach-done', h.closeOverlay);
    on('versus-btn', h.openVersus);
    on('vs-done', h.closeOverlay);
    on('vs-create', () => h.createRace(this.nick()));
    on('vs-join', () => h.joinRace($('vs-join-code').value, this.nick()));
    on('vs-new', () => h.newCourse(this.nick()));
    on('vs-play', () => h.playCode($('vs-code').value, this.nick()));
    on('lobby-start', h.startRace);
    on('lobby-leave', h.leaveRace);
    on('vs-quick', () => h.quickRace(this.nick()));
    on('lobby-copy', async () => {
      const code = $('lobby-code').textContent;
      try { await navigator.clipboard.writeText(code); this.toast('CODE COPIED!'); } catch { this.toast('ROOM ' + code, 2200); }
    });
    for (const [input, btn] of [['vs-join-code', 'vs-join'], ['vs-code', 'vs-play']]) {
      $(input).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $(btn).click(); } });
    }
    this.bannerQueue = [];
    this.bannerBusy = false;
    this.toastTimer = 0;
    this.lastScore = -1;
  }

  setPortrait(url, hat = true) { this.portraitUrl = url; this.el.portrait.src = url; this.wearingHat = hat; }
  setDogPortrait(url) { this.dogPortraitUrl = url; }
  loaded() { this.el.loading.classList.add('gone'); setTimeout(() => this.el.loading.remove(), 400); }

  setToggles(sfx, music) {
    for (const id of ['sfx-btn', 'sfx-btn-2']) { const b = $(id); b.innerHTML = sfx ? ICONS.sfx : ICONS.sfxOff; b.classList.toggle('off', !sfx); b.setAttribute('aria-pressed', String(sfx)); }
    for (const id of ['music-btn', 'music-btn-2']) { const b = $(id); b.innerHTML = music ? ICONS.music : ICONS.musicOff; b.classList.toggle('off', !music); b.setAttribute('aria-pressed', String(music)); }
  }

  show(screen) { // 'title' | 'play' | 'pause' | 'over' | 'shop' | 'trophies' | 'versus' | 'lobby' | 'countdown'
    this.el.title.classList.toggle('hidden', screen !== 'title');
    this.el.hud.classList.toggle('hidden', ['title', 'shop', 'trophies', 'versus', 'lobby'].includes(screen));
    this.el.shop.classList.toggle('hidden', screen !== 'shop');
    this.el.trophies.classList.toggle('hidden', screen !== 'trophies');
    this.el.versus.classList.toggle('hidden', screen !== 'versus');
    this.el.lobby.classList.toggle('hidden', screen !== 'lobby');
    document.body.classList.toggle('in-play', screen === 'play' || screen === 'countdown' || screen === 'pause');   // banners drop to the bottom
    if (screen !== 'countdown') this.countdown(null);
    $('pause-btn').classList.toggle('hidden', screen !== 'play');
    this.el.pause.classList.toggle('hidden', screen !== 'pause');
    if (screen === 'pause' || screen === 'over') { clearTimeout(this.toastTimer); this.el.toast.classList.remove('show'); }   // e.g. NEW BEST! over the PAUSED card
    this.el.over.classList.toggle('hidden', screen !== 'over');
  }

  title(save, total) {
    this.el['title-best'].textContent = save.best;
    this.el['title-corn'].textContent = save.corn;
    this.el['trophy-count'].textContent = Object.keys(save.achievements).length + '/' + total;
    this.show('title');
  }

  /** Character shop. Buying takes two taps so a stray tap can't spend corn. */
  shop(save, chars) {
    this.el['shop-corn'].textContent = save.corn;
    const list = this.el['shop-list'];
    list.textContent = '';
    for (const c of CHARACTERS) {
      const st = shopState(save, c.id);
      const row = el('div', 'row-item' + (st.state === 'selected' ? ' current' : ''));
      const img = el('img', 'mini' + (st.state === 'secret' ? ' secret' : '')); img.src = chars[c.id].portrait; img.alt = '';
      const info = el('div', 'info');
      if (st.state === 'secret') {   // a silhouette until every achievement is earned
        info.append(el('div', 'name', '???'), el('div', 'desc', 'Secret character: earn every achievement to unlock.'));
        const bar = el('div', 'bar'), fill = el('i');
        fill.style.width = Math.min(100, (100 * st.have) / st.need).toFixed(0) + '%';
        bar.append(fill);
        info.append(bar, el('div', 'need', st.have + ' / ' + st.need + ' achievements'));
      } else info.append(el('div', 'name', c.name), el('div', 'desc', c.blurb));
      if (st.state === 'short') info.append(el('div', 'need', 'Need ' + st.short + ' more corn'));
      const btn = el('button', 'buy-btn ui');
      btn.id = 'shop-' + c.id;
      if (st.state === 'selected') { btn.textContent = 'WEARING'; btn.disabled = true; btn.classList.add('worn'); }
      else if (st.state === 'secret') { btn.textContent = 'SECRET'; btn.disabled = true; }
      else if (st.state === 'owned') { btn.textContent = 'WEAR'; btn.onclick = (e) => { e.stopPropagation(); this.h.click(); this.h.select(c.id); }; }
      else {
        btn.append(el('span', 'corn-icon'), document.createTextNode(' ' + st.price));
        if (st.state === 'short') btn.disabled = true;
        else btn.onclick = (e) => {
          e.stopPropagation(); this.h.click();
          if (btn.dataset.confirm) { this.h.buy(c.id); return; }
          btn.dataset.confirm = '1'; btn.textContent = 'TAP TO BUY'; btn.classList.add('confirm');
          setTimeout(() => { if (btn.isConnected && btn.dataset.confirm) { delete btn.dataset.confirm; btn.classList.remove('confirm'); btn.textContent = ''; btn.append(el('span', 'corn-icon'), document.createTextNode(' ' + st.price)); } }, 2500);
        };
      }
      row.append(img, info, btn);
      list.append(row);
    }
    this.show('shop');
  }

  trophies(save, all) {
    const done = Object.keys(save.achievements).length;
    this.el['ach-count'].textContent = done + '/' + all.length;
    const list = this.el['ach-list'];
    list.textContent = '';
    for (const a of all) {
      const got = !!save.achievements[a.id];
      const row = el('div', 'row-item ach' + (got ? ' done' : ''));
      const info = el('div', 'info');
      info.append(el('div', 'name', a.name), el('div', 'desc', a.desc));
      if (!got && a.progress) {
        const [have, need] = a.progress(save, null);
        const bar = el('div', 'bar'), fill = el('i');
        fill.style.width = Math.min(100, (100 * have) / need).toFixed(0) + '%';
        bar.append(fill);
        info.append(bar, el('div', 'need', Math.min(have, need) + ' / ' + need));
      }
      const reward = el('div', 'reward');
      reward.append(el('span', 'corn-icon'), document.createTextNode(' ' + a.reward));
      row.append(el('span', got ? 'medal' : 'medal locked'), info, reward);
      list.append(row);
    }
    this.show('trophies');
  }

  /** Small achievement banner during play; queued so several never overlap. */
  banner(title, sub, keep = false) {
    this.bannerQueue.push([title, sub, keep]);
    if (!this.bannerBusy) this.nextBanner();
  }
  nextBanner() {
    const item = this.bannerQueue.shift();
    if (!item) { this.bannerBusy = false; return; }
    this.bannerBusy = true;
    this.bannerKeep = item[2];
    const b = this.el.banner;
    b.textContent = '';
    b.append(el('span', 'trophy'), el('b', '', item[0]), el('small', '', item[1]));
    b.classList.add('show');
    setTimeout(() => { b.classList.remove('show'); setTimeout(() => this.nextBanner(), 250); }, 1700);
  }

  hud(score, best, corn) {
    if (score !== this.lastScore) {
      this.el.score.textContent = score;
      if (score > 0) { this.el.score.classList.remove('pop'); void this.el.score.offsetWidth; this.el.score.classList.add('pop'); }
      this.lastScore = score;
    }
    this.el['hud-best'].textContent = 'TOP ' + Math.max(best, score);
    this.el.corn.textContent = corn;
  }

  toast(text, ms = 1100) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  gameOver({ kind, score, best, newBest, corn, unlocked }) {
    const d = DEATHS[kind] || DEATHS.car;
    this.el.portrait.src = kind === 'eagle' && this.dogPortraitUrl ? this.dogPortraitUrl : this.portraitUrl;   // the dog gets its moment
    this.el['over-title'].textContent = d.title;
    const quips = d.quips.filter((q) => typeof q === 'string' || (q.hat && this.wearingHat));   // beanie jokes only for beanie wearers
    const q = quips[Math.floor(Math.random() * quips.length)];
    this.el.quip.textContent = typeof q === 'string' ? q : q.t;
    // the card lists what this run unlocked, so drop achievement banners still waiting (keep a secret-character one)
    this.bannerQueue = this.bannerQueue.filter((b) => b[2]);
    if (this.bannerBusy && !this.bannerKeep) this.el.banner.classList.remove('show');
    this.el['over-score'].textContent = score;
    this.el['over-best'].textContent = best;
    this.el['over-corn'].textContent = '+' + corn;
    this.el['new-best'].classList.toggle('hidden', !newBest);
    const un = this.el['over-unlocked'];
    un.textContent = '';
    un.classList.toggle('hidden', !unlocked || !unlocked.length);
    for (const a of unlocked || []) { const chip = el('span', 'ach-chip'); chip.append(el('span', 'trophy'), document.createTextNode(a.name + ' +' + a.reward)); un.append(chip); }
    const card = this.el.over.querySelector('.card');
    card.className = 'card over-card dead-' + (kind === 'swept' ? 'splash' : kind);
    this.raceBoard(null);
    this.show('over');
  }

  danger(on) { document.getElementById('vignette').classList.toggle('danger', on); }

  /** In a live race the pause button opens a race menu instead: the race keeps going while it's open. */
  liveControls(live) {
    $('pause-btn').setAttribute('aria-label', live ? 'Leave race menu' : 'Pause');
    $('pause').querySelector('h2').textContent = live ? 'LEAVE RACE?' : 'PAUSED';
    $('resume-btn').textContent = live ? 'KEEP PLAYING' : 'RESUME';
    $('home-btn-2').textContent = live ? 'LEAVE RACE' : 'MENU';
    $('race-running').classList.toggle('hidden', !live);
  }

  // ---- versus: live races and challenge codes -------------------------------------------------------------

  nick() { return $('vs-nick').value; }

  /**
   * The VERSUS menu. live: 'checking' | 'ready' | 'off' (rooms with friends); liveMsg: an error to show;
   * online: this is the online version, with its own race server (Quick Race); elsewhere a link goes there.
   */
  versus({ nick, live, liveMsg, online }) {
    if (document.activeElement !== $('vs-nick')) $('vs-nick').value = nick;
    $('vs-quick').classList.toggle('hidden', !online);
    $('vs-online').classList.toggle('hidden', !!online);
    $('vs-live').classList.toggle('hidden', live === 'off');
    $('vs-quick-hint').textContent = online ? 'Race the next player online. The countdown starts as soon as you match.'
      : 'Open the online game for Quick Race or a room with friends. No account needed.';
    this.joining(live === 'checking');
    this.liveMessage(liveMsg || '');
    this.el['vs-code-msg'].classList.add('hidden');
    this.show('versus');
    $('versus').querySelector('.vs-list').scrollTop = 0;
  }
  /** Everything in the menu waits while a race is connecting. */
  joining(busy) {
    for (const id of ['vs-quick', 'vs-create', 'vs-join', 'vs-join-code', 'vs-new', 'vs-play', 'vs-nick']) $(id).disabled = busy;
  }
  liveMessage(text) {
    this.el['vs-live-msg'].textContent = text || '';
    this.el['vs-live-msg'].classList.toggle('hidden', !text);
    if (text) $('versus').querySelector('.vs-list').scrollTop = 0;
  }
  codeError(show) { this.el['vs-code-msg'].classList.toggle('hidden', !show); }

  /** The race room before (and between) races, or the search for a Quick Race. v: a race's view(); chars: id -> { portrait } */
  lobby(v, chars) {
    $('lobby-title').textContent = v.quick ? 'QUICK RACE' : 'RACE ROOM';
    $('lobby-copy').classList.toggle('hidden', !!v.quick);
    $('lobby-code').textContent = v.code;
    $('lobby-note').textContent = v.quick ? 'The race starts automatically when another player joins. Hop the farthest to win.'
      : 'Tap the code to copy it. Friends can enter it in Versus.';
    $('lobby-leave').textContent = v.quick ? 'CANCEL SEARCH' : 'LEAVE';
    $('match-progress').classList.toggle('hidden', !v.quick);
    const list = this.el['lobby-list'];
    list.textContent = '';
    for (const p of v.players) {
      const row = el('div', 'row-item lobby-row' + (p.me ? ' current' : ''));
      const img = el('img', 'mini'); img.src = chars[p.char].portrait; img.alt = '';
      const info = el('div', 'info');
      const name = el('div', 'name', p.nick);
      if (v.host && p.peer === v.host.peer) name.append(el('span', 'badge', 'HOST'));
      if (p.me) name.append(el('span', 'badge you', 'YOU'));
      info.append(name);
      const raceNow = v.latest || v.raceId;
      const inRace = raceNow && p.race && p.race.id === raceNow;
      row.append(img, info, el('div', 'state', inRace ? (p.race.out ? p.race.score + ' (out)' : 'racing') : 'ready'));
      list.append(row);
    }
    const others = v.players.filter((p) => !p.me).length;
    const raceNow = v.latest || v.raceId;
    const busy = v.players.some((p) => raceNow && p.race && p.race.id === raceNow && !p.race.out);
    this.el['lobby-status'].textContent = !v.connected ? 'Reconnecting\u2026'
      : v.quick ? 'Looking for another player\u2026'
      : v.waiting ? "A race is on right now. You're in the next one."
      : v.isHost ? (others ? (busy ? 'Someone is still racing.' : 'Everyone in? Start when you like.') : 'Waiting for friends to join...')
      : 'Waiting for ' + (v.host ? v.host.nick : 'the host') + ' to start...';
    this.el['lobby-start'].classList.toggle('hidden', !v.isHost);
    this.el['lobby-start'].disabled = !v.connected || busy || !others;
    this.show('lobby');
  }

  countdown(text) {
    const c = this.el.countdown;
    if (text === null) { c.classList.add('hidden'); c.dataset.t = ''; return; }
    c.classList.remove('hidden');
    if (c.dataset.t === String(text)) return;
    c.dataset.t = String(text);
    c.textContent = text;
    c.classList.remove('tick'); void c.offsetWidth; c.classList.add('tick');
  }

  /** The challenge or race shown under your score while you play. */
  vsChip(text) {
    this.el['vs-chip'].textContent = text || '';
    this.el['vs-chip'].classList.toggle('hidden', !text);
  }

  /** Live standings during a race: the top 4, and you if you're further down. */
  raceBoard(board) {
    const b = this.el.raceboard;
    if (!board) { b.classList.add('hidden'); b.textContent = ''; return; }
    b.classList.remove('hidden');
    b.textContent = '';
    const mine = board.find((p) => p.me);
    const rows = board.slice(0, 4);
    if (mine && !rows.includes(mine)) rows.push(mine);
    for (const p of rows) {
      const line = el('div', (p.me ? 'me ' : '') + (p.race.out ? 'out' : ''));
      line.append(el('span', '', p.rank + '.'), el('span', 'n', p.me ? 'YOU' : p.nick), el('span', '', String(p.race.score)));
      b.append(line);
    }
  }

  /**
   * The versus part of the game-over card.
   *  { kind: 'challenge', course, score, target, share } or
   *  { kind: 'live', board, finished, isHost, canStart, hostNick }
   */
  overVersus(info) {
    const box = this.el['over-vs'], again = this.el['again-btn'], home = this.el['home-btn'];
    box.textContent = '';
    box.classList.toggle('hidden', !info);
    again.classList.remove('hidden'); again.disabled = false;
    again.textContent = 'PLAY AGAIN'; home.textContent = 'MENU';
    if (!info) return;
    if (info.kind === 'challenge') {
      const head = el('div', 'vs-head');
      if (info.target !== null) {
        const res = info.score > info.target ? 'win' : info.score < info.target ? 'lose' : 'tie';
        head.textContent = res === 'win' ? 'YOU WIN!' : res === 'lose' ? 'SO CLOSE!' : "IT'S A TIE!";
        head.classList.add(res === 'tie' ? 'win' : res);
        box.append(head, el('div', 'vs-sub', `You ${info.score}, them ${info.target}. Course ${info.course}.`));
      } else {
        head.textContent = 'COURSE ' + info.course;
        box.append(head, el('div', 'vs-sub', 'Send a friend this code. It has your best score on this course to beat.'));
      }
      const share = el('div', 'share');
      const input = el('input'); input.readOnly = true; input.value = info.share; input.id = 'share-code';
      input.addEventListener('focus', () => input.select());
      const copy = el('button', 'buy-btn ui', 'COPY');
      copy.onclick = (e) => {
        e.stopPropagation(); this.h.click();
        const done = () => this.toast('COPIED!');
        try { navigator.clipboard.writeText(info.share).then(done, () => { input.focus(); input.select(); }); } catch { input.focus(); input.select(); }
      };
      share.append(input, copy);
      box.append(share);
      again.textContent = 'TRY AGAIN';
      return;
    }
    // live race
    const mine = info.board.find((p) => p.me);
    const left = info.board.filter((p) => !p.race.out).length;
    const head = el('div', 'vs-head');
    if (info.finished && info.board.length) {
      const top = info.board[0];
      const iWon = mine && mine.rank === 1;
      head.textContent = iWon ? (info.board.filter((p) => p.rank === 1).length > 1 ? "IT'S A TIE!" : 'YOU WIN!') : top.nick.toUpperCase() + ' WINS!';
      head.classList.add(iWon ? 'win' : 'lose');
    } else head.textContent = left === 1 ? '1 PLAYER STILL GOING' : left + ' PLAYERS STILL GOING';
    const ol = el('ol');
    for (const p of info.board) {
      const li = el('li', (p.me ? 'me ' : '') + (p.race.out ? 'out' : ''));
      li.append(el('span', '', p.rank + '.'), el('span', 'n', p.me ? p.nick + ' (you)' : p.nick), el('span', 's', String(p.race.score)));
      ol.append(li);
    }
    box.append(head, ol);
    if (info.quick) again.textContent = 'FIND NEXT RACE';
    else if (info.isHost) {
      again.textContent = info.finished ? 'NEXT RACE' : 'START NEXT RACE';
      again.disabled = !info.canStart;
      if (!info.canStart) box.append(el('div', 'vs-sub', info.alone ? 'Waiting for another player to join your room.' : 'You can start the next race when everyone is out.'));
    } else {
      again.classList.add('hidden');
      box.append(el('div', 'vs-sub', 'Waiting for ' + (info.hostNick || 'the host') + ' to start the next race...'));
    }
    home.textContent = 'LEAVE RACE';
  }

  /** The race connection dropped after you were out: keep the results you saw, and offer a solo game or the menu. */
  raceLost() {
    const box = this.el['over-vs'];
    box.querySelectorAll('.vs-sub').forEach((n) => n.remove());
    box.append(el('div', 'vs-sub', 'Lost the race connection. Join again from Versus to race live.'));
    box.classList.remove('hidden');
    const again = this.el['again-btn'];
    again.classList.remove('hidden'); again.disabled = false; again.textContent = 'PLAY AGAIN';
    this.el['home-btn'].textContent = 'MENU';
  }

  fps(text) { this.el.fps.classList.remove('hidden'); this.el.fps.textContent = text; }
}
