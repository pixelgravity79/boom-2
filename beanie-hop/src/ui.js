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
  car: { title: 'SPLAT!', quips: ['Should have looked both ways.', 'Bro did NOT look both ways.', 'Flat as a pancake. A very handsome pancake.', 'That car did not brake for poultry.', 'Squashed. The beanie survived, at least.', 'Certified poultry moment.'] },
  train: { title: 'TOOT TOOT!', quips: ['That train had places to be.', 'The bells were ringing for a reason.', 'Next stop: the great coop in the sky.', 'He really thought he had that.'] },
  splash: { title: 'SPLASH!', quips: ["Can't swim. Never could.", 'Chickens and rivers: not friends.', 'The beanie is not waterproof.', 'One more hop, he said.'] },
  swept: { title: 'SWEPT AWAY!', quips: ['Rode that log a bit too long.', 'Off to see the ocean, apparently.', 'He has left the premises.'] },
  eagle: { title: 'POUNCED!', quips: ['The dog wanted to play.', 'Caught by the fluffiest predator.', 'Good dog. Bad timing.', 'Should have kept hopping.', 'Pinned. Licked. Defeated.'] },   // the chaser is a dog
};

export class UI {
  constructor(h) {
    this.h = h;
    this.el = {};
    for (const id of ['hud', 'score', 'hud-best', 'corn', 'title', 'title-best', 'title-corn', 'pause', 'over', 'over-title', 'quip', 'over-score', 'over-best', 'over-corn', 'new-best', 'portrait', 'toast', 'fps', 'loading', 'shop', 'trophies', 'shop-list', 'shop-corn', 'ach-list', 'ach-count', 'trophy-count', 'over-unlocked', 'banner']) this.el[id] = $(id);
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
    this.bannerQueue = [];
    this.bannerBusy = false;
    this.toastTimer = 0;
    this.lastScore = -1;
  }

  setPortrait(url) { this.portraitUrl = url; this.el.portrait.src = url; }
  setDogPortrait(url) { this.dogPortraitUrl = url; }
  loaded() { this.el.loading.classList.add('gone'); setTimeout(() => this.el.loading.remove(), 400); }

  setToggles(sfx, music) {
    for (const id of ['sfx-btn', 'sfx-btn-2']) { const b = $(id); b.innerHTML = sfx ? ICONS.sfx : ICONS.sfxOff; b.classList.toggle('off', !sfx); b.setAttribute('aria-pressed', String(sfx)); }
    for (const id of ['music-btn', 'music-btn-2']) { const b = $(id); b.innerHTML = music ? ICONS.music : ICONS.musicOff; b.classList.toggle('off', !music); b.setAttribute('aria-pressed', String(music)); }
  }

  show(screen) { // 'title' | 'play' | 'pause' | 'over' | 'shop' | 'trophies'
    this.el.title.classList.toggle('hidden', screen !== 'title');
    this.el.hud.classList.toggle('hidden', screen === 'title' || screen === 'shop' || screen === 'trophies');
    this.el.shop.classList.toggle('hidden', screen !== 'shop');
    this.el.trophies.classList.toggle('hidden', screen !== 'trophies');
    this.el.pause.classList.toggle('hidden', screen !== 'pause');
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
  banner(title, sub) {
    this.bannerQueue.push([title, sub]);
    if (!this.bannerBusy) this.nextBanner();
  }
  nextBanner() {
    const item = this.bannerQueue.shift();
    if (!item) { this.bannerBusy = false; return; }
    this.bannerBusy = true;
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
    this.el.quip.textContent = d.quips[Math.floor(Math.random() * d.quips.length)];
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
    this.show('over');
  }

  danger(on) { document.getElementById('vignette').classList.toggle('danger', on); }

  fps(text) { this.el.fps.classList.remove('hidden'); this.el.fps.textContent = text; }
}
