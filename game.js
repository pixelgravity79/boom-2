/* Flappy Fellas — renderer, audio, UI and game flow.
 * Simulation lives in engine.js (deterministic, 60 Hz); progression in progress.js.
 * This file only draws, plays sounds, handles input and moves between screens.
 */
(() => {
  'use strict';
  const E = window.FlappyEngine, P = window.FlappyProgress, C = E.config;
  const $ = (id) => document.getElementById(id);
  const ASSETS = window.FLAPPY_ASSETS || {};
  const spriteURL = (name) => ASSETS[name] || 'assets/' + name + '.webp';
  const STEP_MS = 1000 / 60;
  const SPR = 78;            // sprite box in world units (face is about half of it)
  const INK = '#1d1442';
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (t) => t * t * (3 - 2 * t);
  const rand = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;
  const now = () => performance.now();
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ---------------------------------------------------------------- save
  const SAVE_KEY = 'flappy-fellas-save-v2';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function loadSave() {
    let raw = null;
    try { raw = JSON.parse(lsGet(SAVE_KEY) || 'null'); } catch (e) { raw = null; }
    return P.migrateLegacy(P.sanitize(raw), lsGet);
  }
  let save = loadSave();
  function persist() {
    save.updatedAt = Date.now();
    lsSet(SAVE_KEY, JSON.stringify(save));
    Cloud.queue();
  }

  // Cloud copy for claude.ai: a private per-viewer document. Absent anywhere else; the game never depends on it.
  const Cloud = {
    ref: null, busy: false, again: false, last: '', timer: 0,
    async init() {
      try {
        if (!window.claude || typeof window.claude.use !== 'function') return;
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        if (!db || !user) return;
        const id = await user.id();
        if (!id) return;
        this.ref = db.doc('data/users/' + id + '/save');
        const snap = await this.ref.get();
        if (snap.exists) {
          const merged = P.merge(save, snap.data());
          const changed = JSON.stringify(merged) !== JSON.stringify(save);
          save = merged;
          if (changed) { lsSet(SAVE_KEY, JSON.stringify(save)); onSaveReplaced(); }
          this.last = JSON.stringify(snap.data());
        }
        this.queue();
      } catch (e) { this.ref = null; }
    },
    queue() {
      if (!this.ref) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), 1500);
    },
    async flush() {
      if (!this.ref) return;
      if (this.busy) { this.again = true; return; }
      const body = JSON.stringify(save);
      if (body === this.last) return;
      this.busy = true;
      try { await this.ref.set(JSON.parse(body)); this.last = body; }
      catch (e) { if (e && (e.code === 'invalid_argument' || e.code === 'revoked' || e.code === 'not_granted')) this.ref = null; }
      this.busy = false;
      if (this.again) { this.again = false; this.flush(); }
    },
  };

  // ---------------------------------------------------------------- audio (all synthesised, no files)
  // Mix: sfx bus + music bus -> master bus compressor (gentle glue that also tames pile-ups) -> soft-clip ceiling that
  // never lets a sample past -1 dBFS. A shared stereo reverb (convolver fed by a generated impulse response) puts
  // everything in one space; the melody also feeds a tempo-synced ping-pong echo. Every voice is short-lived: it stops
  // itself and disconnects its nodes when it ends, and a voice cap plus per-sound rate limits keep node counts bounded.
  const Sound = (() => {
    let ac = null, sfxBus, sfxWet, noiseBuf, pinkBuf, live = 0, lvl = 1;
    const SEND = {}, last = {};
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    // per-sound levels, balanced offline (OfflineAudioContext renders: loudness, peaks, duration)
    const LV = { flap: 0.8, score: 1.5, perfect: 1.35, mallow: 1.75, shield: 1.65, shieldBreak: 2.7, hit: 1, whistle: 0.8, thud: 0.9, bonk: 1.35, whew: 2.1, click: 1.5, swoosh: 2, nope: 0.7, boing: 1.45, milestone: 1.48, badge: 1.15, newBest: 1.7, tick: 1.33, drumroll: 1.5, fanfare: 0.88, kaching: 1.54, pop: 1.5 };
    const MASTER = 0.8, MUSIC = 0.5, VERB = 1.1;
    let mus = null;
    function init() {
      if (ac) { if (ac.state !== 'running') ac.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ac = new AC({ latencyHint: 'interactive' }); } catch (e) { try { ac = new AC(); } catch (e2) { ac = null; return; } }
      try { build(); } catch (e) { try { ac.close(); } catch (e2) { /* ignore */ } ac = null; return; }
      const b = ac.createBuffer(1, 1, 22050), src = ac.createBufferSource();
      src.buffer = b; src.connect(ac.destination); src.start(0);
      if (ac.state !== 'running') ac.resume().catch(() => {});
      apply();
      try { Music.attach(ac, mus.dry, noiseBuf, mus); } catch (e) { /* sound effects still work without music */ }
    }
    function build() {
      const sr = ac.sampleRate, P = !!ac.createStereoPanner;
      const gain = (v, dest) => { const g = ac.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; };
      const pan = (v, dest) => { if (!P || !v) return dest; const p = ac.createStereoPanner(); p.pan.value = v; p.connect(dest); return p; };
      // master: glue compressor -> soft clip (0.5 pre-gain, so the curve covers +-6 dBFS of input)
      const mix = gain(MASTER), comp = ac.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 2.5; comp.attack.value = 0.006; comp.release.value = 0.22;
      const clip = ac.createWaveShaper(), n = 2049, c = new Float32Array(n), T = 0.6, C = 0.89;
      for (let i = 0; i < n; i++) { const v = (i / (n - 1)) * 4 - 2, a = Math.abs(v); c[i] = Math.sign(v) * (a <= T ? a : T + (C - T) * Math.tanh((a - T) / (C - T))); }
      clip.curve = c;
      mix.connect(comp); comp.connect(gain(0.5, clip)); clip.connect(ac.destination);
      // noise: white and pink (smoother, for air and whooshes)
      noiseBuf = ac.createBuffer(1, sr, sr); pinkBuf = ac.createBuffer(1, sr, sr);
      const w = noiseBuf.getChannelData(0), pk = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0;
      for (let i = 0; i < sr; i++) {
        const x = Math.random() * 2 - 1; w[i] = x;
        b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
        b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
        pk[i] = (b0 + b1 + b2 + b3 + b4 + b5 + x * 0.5362) * 0.11;
      }
      // shared reverb: stereo impulse response of decaying, darkening noise with a little pre-delay (L and R differ)
      const verbIn = gain(1);
      try {
        const len = Math.floor(sr * 1.6), ir = ac.createBuffer(2, len, sr);
        for (let ch = 0; ch < 2; ch++) {
          const d = ir.getChannelData(ch), pre = Math.floor(sr * (ch ? 0.019 : 0.013));
          const dec = Math.exp(-6.9 / 1.4 / sr);   // -60 dB after ~1.4 s
          let lp = 0, k = 0, e = 1;
          for (let i = pre; i < len; i++) {
            const t = (i - pre) / sr;
            if (!((i - pre) & 63)) k = Math.exp((-2 * Math.PI * 8500 * Math.pow(0.15, t / 1.45)) / sr);   // darker as it decays
            lp = (1 - k) * (Math.random() * 2 - 1) + k * lp;
            d[i] = lp * e * (t < 0.03 ? t / 0.03 : 1); e *= dec;
          }
          for (let r = 0; r < 6; r++) d[pre + Math.floor(sr * (0.003 + Math.random() * 0.045))] += (Math.random() < 0.5 ? -1 : 1) * (0.3 - r * 0.035);
        }
        const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 240; hp.Q.value = -3;
        const conv = ac.createConvolver(); conv.buffer = ir;
        verbIn.connect(hp); hp.connect(conv); conv.connect(gain(VERB, mix));
      } catch (e) { /* no reverb: everything still plays dry */ }
      // sfx: dry bus and a post-mute reverb bus with three send levels
      sfxBus = gain(1, mix); sfxWet = gain(1, verbIn);
      SEND.lo = gain(0.1, sfxWet); SEND.mid = gain(0.25, sfxWet); SEND.hi = gain(0.45, sfxWet);
      // music: dry -> on/off -> duck -> muffle -> master; wet -> on/off -> reverb; melody echo returns into dry
      const muffle = ac.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 18000; muffle.Q.value = -3; muffle.connect(mix);
      const duck = gain(1, muffle), gate = gain(0, duck), wgate = gain(0, verbIn);
      const dry = gain(1, gate), wet = gain(1, wgate);
      // ping-pong echo (dotted eighth, follows the tempo), darker on every repeat
      const echo = gain(1), hpE = ac.createBiquadFilter(), dL = ac.createDelay(1.5), dR = ac.createDelay(1.5), lpE = ac.createBiquadFilter(), fb = gain(0.34);
      hpE.type = 'highpass'; hpE.frequency.value = 450; hpE.Q.value = -3; lpE.type = 'lowpass'; lpE.frequency.value = 2600; lpE.Q.value = -3;
      dL.delayTime.value = dR.delayTime.value = 0.43;
      echo.connect(hpE); hpE.connect(dL); dL.connect(dR); dR.connect(lpE); lpE.connect(fb); fb.connect(dL);
      const eOut = gain(0.55, dry);
      dL.connect(pan(-0.65, eOut)); dR.connect(pan(0.65, eOut));
      mus = { dry, wet, echo, delays: [dL, dR], duck, muffle, gate, wgate };
    }
    function apply() {
      if (!ac) return;
      const t = ac.currentTime, s = save.settings.sfx ? 1 : 0, m = save.settings.music ? MUSIC : 0;
      sfxBus.gain.setTargetAtTime(s, t, 0.02); sfxWet.gain.setTargetAtTime(s, t, 0.02);
      mus.gate.gain.setTargetAtTime(m, t, 0.2); mus.wgate.gain.setTargetAtTime(m, t, 0.2);
    }
    // gate for every sound: audio up, sfx on, under the voice cap, and not re-triggered faster than `gap` ms
    function begin(k, gap) {
      if (!ac || !save.settings.sfx || live > 90) return false;
      const t = ac.currentTime;
      if (gap && last[k] !== undefined && t - last[k] < gap / 1000) return false;
      last[k] = t; lvl = LV[k] || 1;
      return true;
    }
    function done(src, nodes) { live++; src.onended = () => { live--; for (const x of nodes) x.disconnect(); }; }
    // a voice ends up on the sfx bus (optionally panned, optionally sweeping) and an optional reverb send
    function route(g, o, nodes, t, d) {
      let x = g;
      if ((o.pan || o.pan2 !== undefined) && ac.createStereoPanner) {
        const p = ac.createStereoPanner(); p.pan.setValueAtTime(o.pan || 0, t);
        if (o.pan2 !== undefined) p.pan.linearRampToValueAtTime(o.pan2, t + d);
        g.connect(p); nodes.push(p); x = p;
      }
      x.connect(sfxBus);
      if (o.verb) x.connect(SEND[o.verb]);
    }
    // linear attack, optional hold, exponential fall reaching -60 dB after d (or a swell up to the peak at the end)
    function shape(p, o, t, a, d) {
      const pk = o.vol * lvl, hold = o.hold || 0;
      if (o.swell) { p.setValueAtTime(0.0001, t); p.exponentialRampToValueAtTime(pk, t + d); p.setTargetAtTime(0, t + d, 0.02); return t + d + 0.12; }
      p.setValueAtTime(0, t);
      if (o.flut) { // wing flutter: a few quick, fading pulses
        const [cnt, gap] = o.flut;
        for (let i = 0; i < cnt; i++) { const tp = t + i * gap, k = pk * Math.pow(0.6, i); p.linearRampToValueAtTime(k, tp + a); if (i < cnt - 1) p.linearRampToValueAtTime(k * 0.25, tp + gap); }
        const t1 = t + (cnt - 1) * gap + a; p.setTargetAtTime(0, t1, d / 6.9); return t1 + d;
      }
      p.linearRampToValueAtTime(pk, t + a); p.setTargetAtTime(0, t + a + hold, d / 6.9);
      return t + a + hold + d;
    }
    function tone(o) {
      const t = ac.currentTime + 0.004 + (o.delay || 0), a = o.a || 0.004, d = o.dur;
      const osc = ac.createOscillator(), g = ac.createGain(), nodes = [osc, g];
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f, t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || d));
      if (o.det) osc.detune.value = o.det;
      let head = osc, lfo = null;
      if (o.lp) {
        const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q || 0;
        f.frequency.setValueAtTime(o.lp, t); if (o.lp2) f.frequency.setTargetAtTime(o.lp2, t + a, o.lpT || 0.06);
        osc.connect(f); head = f; nodes.push(f);
      }
      if (o.vib) { // [rate Hz, depth cents at start, depth cents later, ramp time]
        lfo = ac.createOscillator(); const lg = ac.createGain(); lfo.frequency.value = o.vib[0];
        lg.gain.setValueAtTime(o.vib[1], t); lg.gain.linearRampToValueAtTime(o.vib[2], t + o.vib[3]);
        lfo.connect(lg); lg.connect(osc.detune); nodes.push(lfo, lg);
      }
      head.connect(g);
      const end = shape(g.gain, o, t, a, d);
      route(g, o, nodes, t, end - t);
      osc.start(t); osc.stop(end + 0.03);
      if (lfo) { lfo.start(t); lfo.stop(end + 0.03); }
      done(osc, nodes);
      return { g, src: osc, lfo };
    }
    function noise(o) {
      const t = ac.currentTime + 0.004 + (o.delay || 0), a = o.a || 0.003, d = o.dur;
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), nodes = [src, f, g];
      src.buffer = o.pink ? pinkBuf : noiseBuf; src.loop = true;
      f.type = o.type || 'bandpass'; f.Q.value = o.q === undefined ? 1 : o.q;
      f.frequency.setValueAtTime(o.f, t);
      if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || d));
      src.connect(f); f.connect(g);
      const end = shape(g.gain, o, t, a, d);
      if (o.f3) f.frequency.exponentialRampToValueAtTime(o.f3, end);
      route(g, o, nodes, t, end - t);
      src.start(t, Math.random() * 0.7); src.stop(end + 0.03);
      done(src, nodes);
      return { g, src };
    }
    // little instruments shared by the effects
    const bell = (m, dt, vol, dur, pan, verb) => { const f = mtof(m); tone({ f, dur, vol, delay: dt, a: 0.002, pan, verb: verb || 'mid' }); tone({ f: f * 2.76, dur: dur * 0.3, vol: vol * 0.2, delay: dt, a: 0.001, pan }); };
    const pluck = (m, dt, vol, dur, pan, verb) => { const f = mtof(m); tone({ type: 'square', f, dur, vol, delay: dt, a: 0.003, lp: f * 4, lp2: f * 1.3, lpT: 0.05, q: 4, pan, verb: verb || 'mid' }); };
    const brass = (m, dt, len, vol, pan) => {
      const f = mtof(m), o = { type: 'sawtooth', f: f * 0.97, f2: f, glide: 0.035, dur: 0.22, hold: len, a: 0.025, vol, lp: f * 6, lp2: f * 2.6, lpT: 0.09, q: 1, delay: dt, pan, verb: 'hi' };
      if (len > 0.4) o.vib = [5.5, 0, 16, 0.45];
      tone(o); tone(Object.assign({}, o, { det: 10, pan: -pan }));
    };
    const PENT = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93];
    const S = {
      init, apply, get ready() { return !!ac && ac.state === 'running'; }, ctx: () => ac,
      flap(ch) {
        if (!begin('flap', 45)) return;
        const p = ch && ch.pitch ? ch.pitch : 1, id = ch && ch.id;
        // a soft push of air with a feathery flutter, then the flier's own signature on top
        noise({ pink: true, f: 1150 * p, f2: 420 * p, glide: 0.1, dur: 0.08, vol: 1.9, q: 1.2, flut: [3, 0.024], pan: -0.12, verb: 'lo' });
        tone({ f: 150 * p, f2: 80 * p, dur: 0.07, vol: 0.09, a: 0.003 });
        if (id === 'roadtrip') { // meep-meep
          [[0, 1], [0.09, 0.84]].forEach(([dt, k]) => { tone({ type: 'square', f: 560 * k, dur: 0.05, hold: 0.025, vol: 0.026, lp: 2200, delay: dt, a: 0.006, pan: -0.12 }); tone({ type: 'sawtooth', f: 563 * k, dur: 0.05, hold: 0.025, vol: 0.02, lp: 1700, delay: dt, a: 0.006, pan: -0.12 }); });
        } else if (id === 'pompom') { // sleigh bells
          [2349, 2794, 2637].forEach((f, i) => tone({ f: f * (0.99 + Math.random() * 0.02), dur: 0.1, vol: 0.048, delay: i * 0.027, a: 0.001, pan: -0.35 + i * 0.3, verb: 'lo' }));
          noise({ f: 6800, q: 2.5, dur: 0.05, vol: 0.18, flut: [3, 0.027], pan: 0.1 });
        } else if (id === 'director') { // coach whistle: two quick tweets with the pea trill
          [0, 0.08].forEach((dt) => tone({ f: 2150, dur: 0.04, hold: 0.03, vol: 0.036, delay: dt, a: 0.008, vib: [27, 80, 80, 0.01], pan: -0.12, verb: 'lo' }));
          noise({ f: 2150, q: 5, dur: 0.05, hold: 0.07, vol: 0.13, a: 0.008, pan: -0.12 });
        } else if (id === 'fairway') { // golf tink
          tone({ f: 2050, dur: 0.14, vol: 0.1, a: 0.001, pan: -0.12, verb: 'lo' }); tone({ f: 5330, dur: 0.04, vol: 0.024, a: 0.001 });
          noise({ f: 3800, q: 1.5, dur: 0.015, vol: 0.18, a: 0.001 });
        } else if (id === 'legend') { // harp
          [84, 88, 91].forEach((m, i) => tone({ type: 'triangle', f: mtof(m), dur: 0.34, vol: 0.048, delay: i * 0.022, a: 0.002, lp: 5000, lp2: 1900, lpT: 0.08, pan: -0.35 + i * 0.3, verb: 'mid' }));
        } else tone({ type: 'triangle', f: 520 * p, f2: 860 * p, dur: 0.07, vol: 0.1, lp: 2600, pan: -0.12 });
      },
      score(streak) {
        if (!begin('score', 30)) return;
        // two-note glockenspiel "ding-ding", stepping up the scale with a streak
        const b = 84 + [0, 2, 4, 5, 7][Math.min(4, streak || 0)];
        bell(b, 0, 0.1, 0.25, 0.1); bell(b + 7, 0.07, 0.11, 0.45, 0.1);
      },
      perfect(streak) {
        if (!begin('perfect', 30)) return;
        // a pentatonic sparkle run that starts higher with every perfect in a row, thrown left and right
        const s = Math.max(0, Math.min((streak || 1) - 1, 5));
        for (let i = 0; i < 4; i++) bell(PENT[s + i] + 12, i * 0.045, 0.06 + i * 0.012, 0.55, i & 1 ? 0.35 : -0.35, 'hi');
        noise({ type: 'highpass', f: 7000, q: 0, dur: 0.25, a: 0.05, vol: 0.05, delay: 0.08, pan: 0.2, verb: 'hi' });
      },
      mallow() {
        if (!begin('mallow', 30)) return;
        // squishy marshmallow bloop, then a sweet ding
        tone({ f: 330, f2: 990, glide: 0.07, dur: 0.12, vol: 0.14, a: 0.005, lp: 2400 });
        tone({ type: 'triangle', f: 660, f2: 1320, glide: 0.06, dur: 0.08, vol: 0.035 });
        bell(88, 0.06, 0.08, 0.45, 0.25, 'hi'); bell(95, 0.11, 0.05, 0.4, -0.25, 'hi');
      },
      shield() {
        if (!begin('shield', 60)) return;
        // a bubble forming: wobbly rising bloop, then a shimmering chord that swells and fades
        tone({ f: 260, f2: 780, glide: 0.18, dur: 0.22, vol: 0.12, vib: [18, 70, 0, 0.2], lp: 1800 });
        [76, 79, 83, 86].forEach((m, i) => tone({ f: mtof(m), dur: 0.6, a: 0.05 + i * 0.02, vol: 0.032, delay: 0.06 + i * 0.03, pan: -0.45 + i * 0.3, det: i & 1 ? 6 : -6, verb: 'hi' }));
      },
      shieldBreak() {
        if (!begin('shieldBreak', 60)) return;
        // the bubble pops, then glassy tinkles scatter across the stereo field
        noise({ type: 'lowpass', f: 2400, f2: 600, q: 0, dur: 0.07, vol: 0.3, a: 0.002 });
        tone({ f: 420, f2: 180, dur: 0.08, vol: 0.12, a: 0.001 });
        noise({ f: 4200, q: 0.9, dur: 0.22, vol: 0.1, a: 0.004, verb: 'mid' });
        for (let i = 0; i < 7; i++) tone({ f: 2200 + Math.random() * 2600, dur: 0.05 + Math.random() * 0.12, vol: 0.028, delay: 0.015 + Math.random() * 0.22, a: 0.001, pan: Math.random() * 1.4 - 0.7, verb: 'hi' });
      },
      hit() {
        if (!begin('hit', 60)) return;
        // punchy thud (with harmonics small speakers can play), a smack, a cartoon bonk and dizzy stars
        tone({ f: 170, f2: 48, glide: 0.16, dur: 0.3, vol: 0.42, a: 0.002 });
        tone({ type: 'triangle', f: 340, f2: 110, glide: 0.08, dur: 0.12, vol: 0.33, a: 0.002 });
        noise({ type: 'lowpass', f: 1800, f2: 300, q: 0, dur: 0.14, vol: 0.6, a: 0.001 });
        noise({ f: 1300, q: 1.2, dur: 0.04, vol: 0.9, a: 0.001 });
        tone({ f: 620, f2: 470, dur: 0.16, vol: 0.36, a: 0.002, delay: 0.01, verb: 'mid' });
        tone({ f: 1430, f2: 1080, dur: 0.1, vol: 0.1, a: 0.002, delay: 0.01 });
        [96, 91, 88].forEach((m, i) => tone({ f: mtof(m), dur: 0.2, vol: 0.04, delay: 0.16 + i * 0.07, a: 0.002, pan: 0.5 - i * 0.5, verb: 'hi' }));
      },
      whistle() {
        if (!begin('whistle', 200)) return;
        // slide whistle falling, with breath and a little wobble
        tone({ f: 1500, f2: 300, glide: 0.8, dur: 0.12, hold: 0.7, a: 0.03, vol: 0.055, vib: [6, 0, 30, 0.25], verb: 'mid' });
        noise({ f: 1500, f2: 300, glide: 0.8, q: 6, dur: 0.12, hold: 0.7, a: 0.04, vol: 0.07 });
      },
      thud() {
        if (!begin('thud', 60)) return;
        tone({ f: 120, f2: 45, glide: 0.12, dur: 0.22, vol: 0.34, a: 0.002 });
        tone({ type: 'triangle', f: 240, f2: 90, glide: 0.06, dur: 0.08, vol: 0.35, a: 0.002 });
        noise({ type: 'lowpass', f: 900, f2: 200, q: 0, dur: 0.12, vol: 0.8, a: 0.002 });
        noise({ f: 2600, q: 0.8, dur: 0.05, vol: 0.12, delay: 0.005 });
      },
      bonk() {
        if (!begin('bonk', 80)) return;
        // hollow wooden tok on the head
        tone({ f: 470, f2: 330, glide: 0.08, dur: 0.12, vol: 0.13, a: 0.002 });
        tone({ f: 1080, f2: 820, glide: 0.06, dur: 0.06, vol: 0.045, a: 0.001 });
        noise({ f: 2000, q: 1.5, dur: 0.012, vol: 0.1, a: 0.001 });
      },
      whew() {
        if (!begin('whew', 100)) return;
        // air rushing past, sweeping right to left like the pipe edge
        noise({ pink: true, f: 600, f2: 2100, f3: 900, glide: 0.1, q: 1.6, dur: 0.12, hold: 0.06, a: 0.06, vol: 0.5, pan: 0.6, pan2: -0.6, verb: 'lo' });
      },
      click() {
        if (!begin('click', 25)) return;
        // soft wooden pop
        tone({ f: 900, f2: 560, glide: 0.03, dur: 0.045, vol: 0.1, a: 0.001 });
        noise({ f: 2800, q: 1.2, dur: 0.01, vol: 0.05, a: 0.0005 });
      },
      swoosh() {
        if (!begin('swoosh', 60)) return;
        noise({ pink: true, f: 350, f2: 2000, q: 1.2, dur: 0.16, hold: 0.04, a: 0.07, vol: 0.4, pan: -0.4, pan2: 0.4, verb: 'lo' });
      },
      nope() {
        if (!begin('nope', 60)) return;
        // muted "uh-uh": two low notes, a wobble on the second
        tone({ type: 'triangle', f: mtof(55), dur: 0.09, hold: 0.03, vol: 0.12, lp: 900 });
        tone({ type: 'triangle', f: mtof(52), f2: mtof(51), dur: 0.14, hold: 0.04, vol: 0.12, lp: 800, delay: 0.13, vib: [9, 0, 40, 0.06] });
      },
      boing() {
        if (!begin('boing', 50)) return;
        // jaw-harp spring: an up-glide with a wobble that dies away
        tone({ type: 'triangle', f: 170, f2: 430, glide: 0.06, dur: 0.38, vol: 0.13, lp: 2200, vib: [13, 320, 0, 0.35] });
      },
      milestone() {
        if (!begin('milestone', 60)) return;
        // cheerful pluck run up to the octave, with a sparkle on top
        [84, 88, 91, 96].forEach((m, i) => pluck(m, i * 0.065, 0.07, 0.3, -0.3 + i * 0.2));
        bell(103, 0.27, 0.035, 0.6, 0.3, 'hi');
      },
      badge() {
        if (!begin('badge', 100)) return;
        // warm achievement chime: two bell tones over a soft low note
        bell(79, 0, 0.1, 1.3, -0.2, 'hi'); bell(84, 0.13, 0.09, 1.5, 0.2, 'hi');
        tone({ type: 'triangle', f: mtof(60), dur: 1, a: 0.04, vol: 0.06, lp: 1200, verb: 'hi' });
      },
      newBest() {
        if (!begin('newBest', 100)) return;
        // "da-da-da DAAA": a bright motif in thirds, landing on a ringing chord with a sparkle
        [[76, 72, 0], [79, 76, 0.09], [84, 79, 0.18]].forEach(([m, h, d]) => { pluck(m, d, 0.07, 0.2, -0.2); pluck(h, d, 0.035, 0.2, 0.2); });
        [84, 88, 91].forEach((m, i) => tone({ type: 'triangle', f: mtof(m), dur: 0.9, a: 0.01, vol: 0.055, delay: 0.29, pan: (i - 1) * 0.4, vib: [5.5, 0, 12, 0.3], verb: 'hi' }));
        bell(96, 0.29, 0.045, 0.7, 0, 'hi');
        noise({ type: 'highpass', f: 6500, q: 0, dur: 0.5, a: 0.05, vol: 0.035, delay: 0.29, verb: 'hi' });
      },
      tick(go) {
        if (!begin('tick', 40)) return;
        if (go) { bell(84, 0, 0.065, 0.5, 0, 'mid'); bell(91, 0, 0.045, 0.6, 0, 'mid'); tone({ type: 'triangle', f: mtof(72), dur: 0.35, vol: 0.042 }); }
        else { tone({ f: 1250, f2: 1050, glide: 0.02, dur: 0.06, vol: 0.11, a: 0.001 }); noise({ f: 3000, q: 2, dur: 0.01, vol: 0.05, a: 0.0005 }); }
      },
      drumroll(sec) {
        if (!begin('drumroll')) return;
        // snare strokes from an inverted-saw LFO (instant attack, quick decay) that speed up in a crescendo,
        // over a soft timpani rumble and a rising tension tone; lasts exactly `sec`
        const t = ac.currentTime + 0.004, end = t + sec;
        const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), strokes = ac.createGain(), lfo = ac.createOscillator(), depth = ac.createGain(), g = ac.createGain();
        src.buffer = noiseBuf; src.loop = true;
        bp.type = 'bandpass'; bp.Q.value = 1; bp.frequency.setValueAtTime(1100, t); bp.frequency.exponentialRampToValueAtTime(2000, end);
        lfo.type = 'sawtooth'; lfo.frequency.setValueAtTime(15, t); lfo.frequency.linearRampToValueAtTime(27, end);
        strokes.gain.value = 0.55; depth.gain.value = -0.45;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * lvl, end); g.gain.setTargetAtTime(0, end, 0.02);
        lfo.connect(depth); depth.connect(strokes.gain); src.connect(bp); bp.connect(strokes); strokes.connect(g);
        const nodes = [src, bp, strokes, lfo, depth, g];
        route(g, { verb: 'mid' }, nodes, t, sec);
        src.start(t, Math.random() * 0.5); lfo.start(t); src.stop(end + 0.12); lfo.stop(end + 0.12);
        done(src, nodes);
        const roll = [{ g, src, lfo }];
        roll.push(noise({ type: 'lowpass', f: 170, q: 0, dur: sec, vol: 0.4, swell: true }));
        roll.push(tone({ type: 'triangle', f: 196, f2: 784, glide: sec, dur: sec, vol: 0.03, swell: true, lp: 1500 }));
        S._roll = roll;
      },
      stopRoll() {
        const r = S._roll; S._roll = null;
        if (!r || !ac) return;
        const t = ac.currentTime;
        for (const v of r) {
          if (!v) continue;
          try { v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.setTargetAtTime(0, t, 0.012); v.src.stop(t + 0.08); if (v.lfo) v.lfo.stop(t + 0.08); } catch (e) { /* already stopped */ }
        }
      },
      fanfare(big) {
        if (!begin('fanfare', 100)) return;
        // brass: detuned saw pairs with a pitch scoop and a filter that blats open, vibrato on the held chord,
        // timpani and a soft cymbal swell under it (big: a longer run, a third voice and a sparkle glissando)
        const seq = big ? [[67, 0, 0.1], [72, 0.11, 0.1], [76, 0.22, 0.1], [79, 0.34, 0.95], [84, 0.34, 0.95], [88, 0.34, 0.95]] : [[67, 0, 0.08], [72, 0.09, 0.08], [76, 0.18, 0.08], [79, 0.28, 0.7], [84, 0.28, 0.7]];
        seq.forEach(([m, d, len], i) => brass(m, d, len, 0.045, i % 2 ? 0.3 : -0.3));
        const hit = seq[seq.length - 1][1];
        tone({ f: mtof(43), f2: mtof(41), glide: 0.6, dur: 0.9, vol: big ? 0.38 : 0.3, a: 0.003, delay: hit });
        noise({ type: 'lowpass', f: 320, q: 0, dur: 0.45, vol: 0.2, a: 0.002, delay: hit });
        noise({ type: 'highpass', f: 6000, q: 0, dur: big ? 1.3 : 0.9, a: 0.12, vol: 0.05, delay: hit, pan: 0.15, verb: 'hi' });
        if (big) [84, 88, 91, 96, 100].forEach((m, i) => bell(m, hit + 0.12 + i * 0.04, 0.03, 0.5, -0.4 + i * 0.2, 'hi'));
      },
      kaching() {
        if (!begin('kaching', 100)) return;
        // register drawer "ka" (clunk and click), then the bell "ching" and a few coins
        noise({ f: 1400, q: 1.5, dur: 0.05, vol: 0.22, a: 0.001 });
        tone({ f: 180, f2: 90, dur: 0.08, vol: 0.18, a: 0.002 });
        bell(91, 0.07, 0.09, 0.8, 0.15, 'hi'); bell(98, 0.07, 0.05, 0.6, -0.15, 'hi');
        for (let i = 0; i < 4; i++) tone({ f: 3200 + Math.random() * 1600, dur: 0.06, vol: 0.018, delay: 0.1 + i * 0.05 + Math.random() * 0.02, a: 0.001, pan: Math.random() - 0.5 });
      },
      pop() {
        if (!begin('pop', 20)) return;
        tone({ f: 1100, f2: 280, glide: 0.035, dur: 0.05, vol: 0.12, a: 0.001 });
        noise({ f: 2500, q: 1, dur: 0.012, vol: 0.05, a: 0.0005 });
      },
    };
    // audio must never break the game: a browser quirk in here only costs that one sound
    for (const k of Object.keys(S)) {
      const f = Object.getOwnPropertyDescriptor(S, k).value;
      if (typeof f === 'function') S[k] = function () { try { return f.apply(S, arguments); } catch (e) { return undefined; } };
    }
    return S;
  })();

  // Procedural camp music: warm pad, plucky arpeggio, round bass, soft drums with a little swing, a melody with echo.
  // Title = pad + light pluck (+ a music-box bell and birds or crickets), flight = the full band, night = softer with
  // fewer drums and a lullaby line. Layer levels and tempo glide toward each state, so nothing ever jumps.
  const Music = (() => {
    let ac = null, B = null, nbuf = null, timer = 0, step = 0, next = 0, playing = false, primed = false, loops = 0;
    let bpm = 100, bpmT = 100, intensity = 0, night = false, nightProg = false, echoBpm = 0;
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const PAD = { C: [60, 64, 67, 71], G: [59, 62, 67, 69], Am: [60, 64, 67, 69], F: [60, 64, 65, 69], Em: [59, 62, 64, 67] };
    const ROOT = { C: 36, G: 43, Am: 45, F: 41, Em: 40 };
    const DAY = ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'];
    const NIGHT = ['Am', 'F', 'C', 'G', 'Am', 'F', 'Em', 'G'];
    const bars = (list) => list.map((bar) => { const a = new Array(16).fill(0), d = new Array(16).fill(0); bar.forEach(([s, m], i) => { a[s] = m; d[s] = Math.min(8, (i + 1 < bar.length ? bar[i + 1][0] : 16) - s) * 0.92; }); return [a, d]; });
    const MEL = bars([
      [[0, 76], [2, 79], [4, 81], [6, 79], [8, 76], [12, 74], [14, 72]],
      [[0, 74], [4, 67], [8, 74], [10, 76], [12, 74]],
      [[0, 72], [2, 76], [4, 81], [8, 79], [10, 76], [12, 72]],
      [[0, 69], [2, 72], [4, 74], [6, 72], [8, 69], [12, 67]],
      [[0, 76], [2, 79], [4, 84], [8, 81], [10, 79], [12, 76], [14, 79]],
      [[0, 74], [4, 71], [8, 74], [10, 79], [12, 74]],
      [[0, 72], [2, 69], [4, 72], [6, 77], [8, 76], [10, 74], [12, 72]],
      [[0, 74], [4, 76], [8, 79]],
    ]);
    const NMEL = bars([ // a sparse lullaby over the night chords
      [[0, 76], [8, 74], [12, 72]], [[0, 72], [8, 69]], [[0, 67], [4, 72], [8, 76]], [[0, 74], [12, 71]],
      [[0, 72], [4, 76], [8, 81]], [[0, 79], [4, 77], [8, 76]], [[0, 74], [4, 71], [8, 67]], [[0, 71], [8, 74]],
    ]);
    const SCALE = [0, 2, 4, 5, 7, 9, 11];
    const third = (m) => { const i = SCALE.indexOf(m % 12); return i < 0 ? 0 : m - ((m % 12) - SCALE[(i + 5) % 7] + 12) % 12; };
    const lv = { pad: 0, arp: 0, bass: 0, lead: 0, drums: 0, bell: 0, amb: 0, nf: 0 };
    function targets() {
      const f = intensity > 0, n = night ? 1 : 0;
      return {
        pad: f ? 0.62 + 0.35 * n : 1.35 - 0.1 * n, arp: f ? 0.8 - 0.25 * n : 0.85 - 0.15 * n, bass: f ? 1 - 0.15 * n : 0.65 - 0.1 * n,
        lead: f ? 1 - 0.35 * n : 0, drums: f ? 1 - 0.3 * n : 0, bell: f ? 0 : 1.25 - 0.3 * n, amb: f ? 0.7 * n : 1, nf: n,
      };
    }
    const end = (src, nodes, extra) => { src.onended = () => { for (const x of nodes) x.disconnect(); if (extra) extra(); }; };
    function env(p, t, a, vol, d) { p.setValueAtTime(0, t); p.linearRampToValueAtTime(vol, t + a); p.setTargetAtTime(0, t + a, d / 5); }
    function pad(notes, t, len, vol) {
      const cut = (1500 - 650 * lv.nf) * (0.75 + 0.35 * lv.drums), stop = t + len + 1.2;
      for (let side = 0; side < 2; side++) {
        const f = ac.createBiquadFilter(), g = ac.createGain(), nodes = [f, g];
        f.type = 'lowpass'; f.Q.value = 0; f.frequency.setValueAtTime(cut * 0.55, t); f.frequency.linearRampToValueAtTime(cut, t + 0.7);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.45); g.gain.setValueAtTime(vol, t + len); g.gain.setTargetAtTime(0, t + len, 0.27);
        f.connect(g); g.connect(side ? B.padR : B.padL);
        let o;
        for (const m of notes) { o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = side ? 8 : -8; o.connect(f); o.start(t); o.stop(stop); nodes.push(o); }
        end(o, nodes);
      }
    }
    function pluck(m, t, vol, dur, bright) {
      const f = mtof(m), o = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain();
      o.type = bright > 0.5 ? 'square' : 'triangle'; o.frequency.value = f;
      lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.setValueAtTime(Math.min(15000, f * (2 + 4 * bright)), t); lp.frequency.setTargetAtTime(f * 1.15, t, 0.07);
      env(g.gain, t, 0.003, vol, dur);
      o.connect(lp); lp.connect(g); g.connect(B.arp); o.start(t); o.stop(t + dur + 0.05);
      end(o, [o, lp, g]);
    }
    function lead(m, t, dur, vol, dark) {
      const f = mtof(m), o1 = ac.createOscillator(), o2 = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain(), vg = ac.createGain();
      o1.type = 'square'; o2.type = 'sawtooth'; o1.frequency.value = o2.frequency.value = f; o2.detune.value = 6;
      const c = f * (dark ? 1.8 : 3); lp.type = 'lowpass'; lp.Q.value = 2; lp.frequency.setValueAtTime(c * 2.3, t); lp.frequency.setTargetAtTime(c, t, 0.06);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.setTargetAtTime(vol * 0.6, t + 0.006, 0.09); g.gain.setTargetAtTime(0, t + dur, 0.07);
      vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(dark ? 16 : 11, t + 0.2);
      B.vib.connect(vg); vg.connect(o1.detune); vg.connect(o2.detune);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(B.lead);
      const stop = t + dur + 0.5; o1.start(t); o2.start(t); o1.stop(stop); o2.stop(stop);
      end(o1, [o1, o2, lp, g, vg], () => { try { B.vib.disconnect(vg); } catch (e) { /* gone */ } });
    }
    function bassNote(m, t, dur, vol, a) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.setPeriodicWave(B.bassWave); o.frequency.value = mtof(m);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + (a || 0.008)); g.gain.setTargetAtTime(vol * 0.7, t + (a || 0.008), 0.15); g.gain.setTargetAtTime(0, t + dur, 0.05);
      o.connect(g); g.connect(B.bass); o.start(t); o.stop(t + dur + 0.3);
      end(o, [o, g]);
    }
    function kick(t, vol) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.08);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.002); g.gain.setTargetAtTime(0, t + 0.012, 0.07);
      o.connect(g); g.connect(B.kick); o.start(t); o.stop(t + 0.45);
      end(o, [o, g]);
    }
    function nhit(dest, t, vol, a, d) { // noise through one of the shared drum filters
      const s = ac.createBufferSource(), g = ac.createGain();
      s.buffer = nbuf; s.loop = true; env(g.gain, t, a, vol, d);
      s.connect(g); g.connect(dest); s.start(t, Math.random() * 0.8); s.stop(t + a + d + 0.03);
      end(s, [s, g]);
    }
    function snare(t, vol) { // brushy: soft-attack noise with a little body
      nhit(B.snrF, t, vol, 0.006, 0.2);
      const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle';
      o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.05); env(g.gain, t, 0.003, vol * 0.5, 0.06);
      o.connect(g); g.connect(B.snr); o.start(t); o.stop(t + 0.1); end(o, [o, g]);
    }
    function tom(f, t, vol, right) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.2); env(g.gain, t, 0.003, vol, 0.24);
      o.connect(g); g.connect(right ? B.tomR : B.tomL); o.start(t); o.stop(t + 0.3); end(o, [o, g]);
    }
    function bellNote(m, t, vol) {
      for (const [k, v, d] of [[1, 1, 1.6], [2.76, 0.15, 0.4]]) {
        const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = mtof(m) * k; env(g.gain, t, 0.002, vol * v, d);
        o.connect(g); g.connect(B.bell); o.start(t); o.stop(t + d + 0.05); end(o, [o, g]);
      }
    }
    function critter(t, vol, cricket) { // ambience: a bird chirp (fast up-down sweep) or a cricket (three pulses)
      const o = ac.createOscillator(), g = ac.createGain(), nodes = [o, g];
      let x = g;
      if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.random() * 1.4 - 0.7; g.connect(p); nodes.push(p); x = p; }
      x.connect(B.amb);
      if (cricket) {
        o.frequency.value = 4400 + Math.random() * 300; g.gain.setValueAtTime(0, t);
        for (let i = 0; i < 3; i++) { const tp = t + i * 0.034; g.gain.linearRampToValueAtTime(vol, tp + 0.004); g.gain.linearRampToValueAtTime(vol * 0.7, tp + 0.016); g.gain.linearRampToValueAtTime(0, tp + 0.022); }
        o.start(t); o.stop(t + 0.12);
      } else {
        const f = 2600 + Math.random() * 1500;
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.35, t + 0.035); o.frequency.exponentialRampToValueAtTime(f * 0.88, t + 0.08);
        env(g.gain, t, 0.01, vol, 0.08); o.start(t); o.stop(t + 0.12);
      }
      end(o, nodes);
    }
    function fill(bar, s, t, dv, nf) {
      if (nf > 0.5) { if (bar === 7 && (s === 12 || s === 14)) tom(s === 12 ? 196 : 147, t, 0.22 * dv, s === 12); return; }
      if (bar === 3) { if (s >= 12 && s !== 13) snare(t, 0.13 * dv * (s === 15 ? 1.2 : 0.8)); if (s === 12) kick(t, 0.28 * dv); return; }
      const T = loops & 1 ? { 8: 220, 10: 196, 12: 165, 13: 147, 14: 131, 15: 110 } : { 8: 196, 9: 196, 11: 165, 12: 147, 14: 131, 15: 110 };
      if (T[s]) tom(T[s], t, 0.32 * dv, T[s] > 160);
      if (s === 8) kick(t, 0.32 * dv);
      if (s === 15 || (loops & 1 && s === 14)) snare(t, 0.16 * dv);
    }
    function play(st, t) {
      const bar = (st >> 4) & 7, s = st & 15, beat = 60 / bpm, sd = beat / 4;
      if (s === 0 && !(bar & 3)) nightProg = night;           // the progression only switches on a 4-bar boundary
      const prog = nightProg ? NIGHT : DAY, ch = prog[bar], P = PAD[ch];
      const T = targets();
      for (const k in T) lv[k] += (T[k] - lv[k]) * (T[k] > lv[k] ? 0.09 : 0.06);
      const fly = lv.drums, nf = lv.nf, ts = t + (s & 1 ? sd * 0.16 : 0), hum = () => 0.88 + Math.random() * 0.24;
      if (B.delays && Math.abs(bpm - echoBpm) > 0.5) { echoBpm = bpm; for (const d of B.delays) d.delayTime.setTargetAtTime(45 / bpm, t, 0.4); }
      if (s === 0 && B.lead.echo) B.lead.echo.gain.setTargetAtTime(0.28 + 0.3 * nf, t, 0.5);
      if (s === 0 && lv.pad > 0.02) pad(P, t, beat * 4, 0.045 * lv.pad);
      if (lv.bass > 0.02) {
        const r = ROOT[ch];
        if (fly > 0.35) {
          const nr = ROOT[prog[(bar + 1) & 7]], ap = nr === r ? r + 7 : nr > r ? nr - 1 : nr + 1;
          if (s === 0) bassNote(r, t, beat * 1.4, 0.18 * lv.bass);
          else if (s === 6) bassNote(r + 12, ts, beat * 0.35, 0.09 * lv.bass);
          else if (s === 8) bassNote(r + 7, t, beat * 1.2, 0.15 * lv.bass);
          else if (s === 12) bassNote(r, t, beat * 0.45, 0.12 * lv.bass);
          else if (s === 14 && bar & 1) bassNote(ap, t, beat * 0.4, 0.11 * lv.bass);
        } else if (s === 0) bassNote(r, t, beat * 3.6, 0.15 * lv.bass, 0.06);
      }
      if (lv.arp > 0.02) {
        if (fly > 0.5) { if (!(s & 1)) pluck(P[[0, 1, 2, 3, 2, 1, 2, 3][s >> 1]] + 12, t, 0.065 * lv.arp * hum(), beat * 0.5, 0.55 + 0.45 * (1 - nf)); }
        else { const k = [0, 3, 6, 8, 11, 14].indexOf(s); if (k >= 0) pluck(P[[0, 2, 1, 3, 2, 1][k]] + 12, ts, 0.06 * lv.arp * hum(), beat * 0.9, 0.25); }
      }
      if (lv.lead > 0.02) {
        const day = !nightProg, [mel, dur] = (day ? MEL : NMEL)[bar], m = mel[s];
        if (m) {
          lead(m, t, dur[s] * sd, 0.07 * lv.lead * (day ? 1 : 0.75), !day);
          if (day && loops & 1 && bar >= 4) { const h = third(m); if (h) lead(h, t, dur[s] * sd, 0.028 * lv.lead, true); }
        }
      }
      if (fly > 0.02) {
        const isFill = (bar === 7 && s >= 8) || (bar === 3 && s >= 12);
        if (s === 0 || (!isFill && nf < 0.5 && (s === 8 || (s === 10 && bar & 1)))) kick(t, 0.32 * fly * (s === 0 ? 1 : 0.85) * (1 - 0.35 * nf));
        if ((s === 4 || s === 12) && !isFill && nf < 0.95) snare(t, 0.18 * fly * (1 - nf) * hum());
        if ((s & 3) === 2 && nf < 0.95) nhit(B.hatF, t, 0.05 * fly * (1 - nf) * hum(), 0.001, s === 14 && bar & 1 ? 0.15 : 0.035);
        nhit(B.shkF, ts, 0.035 * fly * (0.6 + 0.5 * nf) * [0.55, 0.3, 1, 0.4][s & 3] * hum(), 0.007, 0.05);
        if (isFill) fill(bar, s, t, fly, nf);
        if (s === 0 && bar === 0 && loops > 0 && fly > 0.6 && nf < 0.5) nhit(B.cymF, t, 0.06 * fly, 0.003, 1.3);
      }
      if (lv.bell > 0.02 && ((s === 0 && !(bar & 1)) || (s === 8 && (bar & 3) === 3))) bellNote(P[s ? 3 : 2] + 12, t, (s ? 0.03 : 0.04) * lv.bell);
      if (lv.amb > 0.02) {
        if (nf > 0.5) { if (!(s & 7) && Math.random() < 0.6) critter(t + Math.random() * sd, 0.006 * lv.amb * nf, true); }
        else if (s === 0 && Math.random() < 0.3) { const n = 2 + ((Math.random() * 3) | 0), t0 = t + Math.random() * beat * 2; for (let i = 0; i < n; i++) critter(t0 + i * (0.09 + Math.random() * 0.05), 0.007 * lv.amb * (1 - nf)); }
      }
    }
    function sched() {
      if (!ac || !playing) return;
      const now = ac.currentTime;
      if (next < now - 0.1) next = now + 0.02;                 // the main thread stalled: skip ahead instead of bursting
      while (next < now + 0.14) {
        try { play(step, next); } catch (e) { /* skip this step */ }
        bpm += (bpmT - bpm) * 0.06;
        next += 60 / bpm / 4; step = (step + 1) & 127; if (!step) loops++;
      }
    }
    function attach(a, out, n, x) {
      ac = a; nbuf = n;
      const P = !!ac.createStereoPanner, wet = x && x.wet, echo = x && x.echo;
      const bus = (pan, send, ec) => {
        const g = ac.createGain(); let o = g;
        if (pan && P) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); o = p; }
        o.connect(out);
        if (wet && send) { const sg = ac.createGain(); sg.gain.value = send; o.connect(sg); sg.connect(wet); }
        if (echo && ec) { g.echo = ac.createGain(); g.echo.gain.value = ec; o.connect(g.echo); g.echo.connect(echo); }
        return g;
      };
      const filt = (type, f, q, dest) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; };
      B = {
        padL: bus(-0.6, 0.45), padR: bus(0.6, 0.45), arp: bus(-0.3, 0.28, 0.12), lead: bus(0.12, 0.22, 0.28), bass: bus(0, 0),
        kick: bus(0, 0.03), snr: bus(0.06, 0.25), hat: bus(0.38, 0.08), shk: bus(-0.34, 0.08), tomL: bus(-0.3, 0.2), tomR: bus(0.3, 0.2),
        bell: bus(0, 0.55, 0.35), amb: bus(0, 0.35), delays: x && x.delays, duck: x && x.duck, muffle: x && x.muffle,
      };
      B.hatF = filt('highpass', 7600, 0, B.hat); B.shkF = filt('bandpass', 5800, 1.4, B.shk);
      B.snrF = filt('bandpass', 2300, 0.55, B.snr); B.cymF = filt('highpass', 5200, 0, B.hat);
      B.vib = ac.createOscillator(); B.vib.frequency.value = 5.4; B.vib.start();
      // round bass: a sine with a few soft harmonics, so it still reads on phone speakers
      B.bassWave = ac.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.3, 0.12, 0.05]));
      if (playing) M.start();
    }
    const M = {
      attach,
      start() { playing = true; if (!ac) return; if (!primed) { primed = true; bpm = bpmT; Object.assign(lv, targets()); } if (!timer) { next = Math.max(next, ac.currentTime + 0.06); timer = setInterval(sched, 25); sched(); } },
      stop() { playing = false; clearInterval(timer); timer = 0; },
      set(o) { if (o.bpm) bpmT = o.bpm; if (o.intensity !== undefined) intensity = o.intensity; if (o.night !== undefined) night = !!o.night; if (!primed) bpm = bpmT; },
      duck(ms) {
        if (!ac || !B || !B.duck) return;
        const t = ac.currentTime, back = t + ms / 1000, g = B.duck.gain, f = B.muffle.frequency;
        g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(0.25, t, 0.015); g.setTargetAtTime(1, back, 0.5);
        f.cancelScheduledValues(t); f.setValueAtTime(f.value, t); f.setTargetAtTime(500, t, 0.04); f.setTargetAtTime(18000, back, 0.6);
      },
    };
    for (const k of Object.keys(M)) { const f = M[k]; M[k] = function () { try { return f.apply(M, arguments); } catch (e) { return undefined; } }; }
    return M;
  })();

  function haptic(pattern) {
    if (!save.settings.haptics) return;
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
      else if (isIOS && inGesture) $('hapticSwitch').click();
    } catch (e) { /* unsupported */ }
  }
  let inGesture = false;

  // ---------------------------------------------------------------- canvases and layout
  const stage = $('stage'), cv = $('game'), ctx = cv.getContext('2d', { alpha: false });
  const fxc = $('fx'), fx = fxc.getContext('2d');
  const view = { W: 420, H: 680, k: 1, dpr: 1, Hv: 680, top: 20, bottom: 660, maxDpr: 2 };
  const quality = { level: 2, slowFrames: 0, frames: 0 };

  function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }

  function layout() {
    const r = stage.getBoundingClientRect();
    view.W = Math.max(200, r.width); view.H = Math.max(300, r.height);
    view.dpr = Math.min(window.devicePixelRatio || 1, view.maxDpr, Math.sqrt(2.2e6 / (view.W * view.H)));
    view.k = view.W / C.width;
    view.Hv = view.H / view.k;
    const extra = Math.max(0, view.Hv - C.height);
    view.top = extra * 0.5;                 // world units of sky above y=0
    view.bottom = C.height + extra * 0.5;   // world y at the bottom edge
    cv.width = Math.round(view.W * view.dpr); cv.height = Math.round(view.H * view.dpr);
    fxc.width = cv.width; fxc.height = cv.height;
    buildLayers();
    buildSprites();
    buildFxArt();
    updateTitleAnchor();
    skyCache.key = '';
    if (rotateMQ.matches && mode === 'play') pause();
  }
  const rotateMQ = window.matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');

  // world y on screen = (y + view.top) * k
  const toScreenY = (y) => (y + view.top) * view.k;
  const toWorldY = (py) => py / view.k - view.top;

  // ---------------------------------------------------------------- pre-rendered layers
  const L = {};
  function layerCanvas(wWorld, hWorld) {
    const s = view.k * view.dpr, c = mk(wWorld * s, hWorld * s), g = c.getContext('2d');
    g.scale(s, s); return [c, g];
  }
  function rr(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  // ---------------------------------------------------------------- the world: graded parallax strips
  // Every background strip is painted once per time of day (day, sunset, night, dawn) from the same seeded shapes,
  // with colours graded by distance (far = hazier, toward that time's air colour) and by that time's light. A change
  // of light is a cross-fade between two finished pictures, not a flat tint over everything. Far strips are painted
  // at lower resolution (they're soft anyway, and it saves memory) and carry their own reflection in the lake, which
  // moves with them, so the water mirrors the mountains at the right depth.
  const WATER = 456;                 // world y of the lake surface (the far shoreline)
  const STRIPS = {                   // world y of the top, height, tile width, parallax, resolution factor
    far: { y: 218, h: 330, w: 840, par: 0.05, q: 0.5 },     // (each strip starts just above its tallest shape:
    near: { y: 282, h: 266, w: 840, par: 0.11, q: 0.62 },   //  every pixel of a strip is blended, empty or not)
    hills: { y: 368, h: 180, w: 840, par: 0.19, q: 0.8 },
    camp: { y: 418, h: 182, w: 840, par: 0.3, q: 1 },
    bush: { y: 550, h: 50, w: 600, par: 0.55, q: 1 },
  };
  const GROUND_W = 192, GROUND_LIP = 10;   // ground tile width; grass tufts poke this far above the floor line
  // per time of day: the air colour far things fade into (and how much), light (multiply) and lift (add) for the
  // rest, saturation, and the colour of deep water
  const GRADES = [
    { haze: '#bcd9f2', k: 0.8, light: [1, 1, 1], lit: [1.03, 1.01, 0.95], lift: [0, 0, 0], sat: 1.03, water: '#3d97dc' },
    { haze: '#a07ab6', k: 0.8, kp: 0.8, light: [0.8, 0.66, 0.9], near: [0.94, 0.78, 0.84], lit: [1.14, 0.84, 0.6], lift: [0.05, 0.01, 0.06], sat: 1.16, water: '#6a4d92' },
    { haze: '#25336c', k: 0.74, light: [0.3, 0.36, 0.6], near: [0.36, 0.45, 0.82], lit: [0.46, 0.57, 0.92], lift: [0.015, 0.03, 0.09], sat: 0.84, water: '#0d1642' },
    { haze: '#d2a6c8', k: 0.8, kp: 0.82, light: [0.84, 0.68, 1.0], near: [0.97, 0.86, 0.93], lit: [1.07, 0.9, 0.85], lift: [0.05, 0.02, 0.05], sat: 1.18, water: '#8c78be' },
  ];
  const CAMP = { base: 556, cabin: 528, flag: 604, fire: 640, tentA: 456, tentB: 688, canoe: 404 };
  const WORLD = { v: [], sun: [], glow: [], moon: null, stars: null, twinkles: [], sparkle: null, puff: null, fire: null, balloon: null, built: '' };
  function seeded(seed) { let s = seed % 2147483647 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
  function gradeRGB(h, depth, i, emissive, lit) {
    const G = GRADES[i], c = hex(h), z = hex(G.haze);
    let r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
    if (!emissive) {
      // sunlit surfaces take the warm (or moonlit) key light; everything else the ambient light, brighter up close
      // (directional light fades with distance: far away everything sits in the same hazy ambient light)
      const n = G.near && !lit ? clamp(1 - depth / 0.25, 0, 1) : 0, ls = lit ? clamp(1.2 - depth * 1.6, 0, 1) : 0;
      const K = ls ? [lerp(G.light[0], G.lit[0], ls), lerp(G.light[1], G.lit[1], ls), lerp(G.light[2], G.lit[2], ls)] : G.light;
      const Lr = lerp(K[0], n ? G.near[0] : 0, n), Lg = lerp(K[1], n ? G.near[1] : 0, n), Lb = lerp(K[2], n ? G.near[2] : 0, n);
      r = r * Lr + G.lift[0]; g = g * Lg + G.lift[1]; b = b * Lb + G.lift[2];
    }
    const a = emissive ? 0 : G.k * Math.pow(clamp(depth, 0, 1), G.kp || 1.15);
    r = lerp(r, z[0] / 255, a); g = lerp(g, z[1] / 255, a); b = lerp(b, z[2] / 255, a);
    const l = 0.3 * r + 0.59 * g + 0.11 * b, sa = emissive ? 1 : G.sat;
    r = l + (r - l) * sa; g = l + (g - l) * sa; b = l + (b - l) * sa;
    return [Math.round(clamp(r, 0, 1) * 255), Math.round(clamp(g, 0, 1) * 255), Math.round(clamp(b, 0, 1) * 255)];
  }
  const rgba = (c, a) => (a === undefined || a >= 1 ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')' : 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')');
  function stripCanvas(key, sc, wWorld) {
    const st = STRIPS[key], s = sc || view.k * view.dpr * st.q, c = mk((wWorld || st.w) * s, st.h * s), g = c.getContext('2d');
    g.scale(c.width / (wWorld || st.w), c.height / st.h); g.translate(0, -st.y);   // paint in world coordinates
    return [c, g];
  }
  // shapes that cross a tile edge are drawn at both ends, so strips repeat without a seam
  function wrapX(x, m, W, fn) { fn(x); if (x < m) fn(x + W); if (x > W - m) fn(x - W); }

  // a mountain range: sharp peaks over rolling shoulders, shaded faces on the side away from the sun, snowcaps
  function ridge(o) {
    return (x) => { const u = x / 840; return o.base - o.amp * (o.sharp * Math.pow(1 - Math.abs(Math.sin(Math.PI * o.f[0] * u + o.ph)), 1.6) + (1 - o.sharp) * (0.62 * (0.5 + 0.5 * Math.sin(TAU * o.f[1] * u + o.ph * 1.7)) + 0.38 * (0.5 + 0.5 * Math.sin(TAU * o.f[2] * u + o.ph * 2.9)))); };
  }
  function paintRange(g, P, o) {
    const Y = ridge(o), pts = [], bottom = WATER + 1, d = o.d;
    for (let x = -12; x <= 852; x += 3) pts.push([x, Y(x)]);
    const body = () => { g.beginPath(); g.moveTo(-12, bottom); for (const p of pts) g.lineTo(p[0], p[1]); g.lineTo(852, bottom); g.closePath(); };
    body(); g.fillStyle = P.c(o.col, d); g.fill();
    const win = Math.round(o.win / 3), peaks = [];
    for (let i = 0; i < pts.length; i++) {
      let ok = true;
      for (let j = Math.max(0, i - win); j <= Math.min(pts.length - 1, i + win) && ok; j++) if (pts[j][1] < pts[i][1] - 1e-6) ok = false;
      if (ok && (!peaks.length || i - peaks[peaks.length - 1] > win)) peaks.push(i);
    }
    g.save(); body(); g.clip();
    for (let n = 0; n < peaks.length; n++) {
      const pi = peaks[n], prev = n ? peaks[n - 1] : 0, next = n < peaks.length - 1 ? peaks[n + 1] : pts.length - 1;
      let vi = prev; for (let k = prev; k < pi; k++) if (pts[k][1] > pts[vi][1]) vi = k;
      let wi = next; for (let k = next; k > pi; k--) if (pts[k][1] > pts[wi][1]) wi = k;
      const [px, py] = pts[pi], h = bottom - py;
      // the face turned away from the sun: left of a rocky crease that runs down from the peak
      const crease = [[px, py], [px + h * 0.05, py + h * 0.17], [px - h * 0.03, py + h * 0.34], [px + h * 0.07, py + h * 0.55], [px + h * 0.01, py + h * 0.76], [px + h * 0.09, bottom + 2]];
      const face = () => { g.beginPath(); g.moveTo(pts[vi][0], bottom + 2); g.lineTo(pts[vi][0], py - 60); g.lineTo(px, py - 60); for (const c of crease) g.lineTo(c[0], c[1]); g.closePath(); };
      face(); g.fillStyle = P.c(o.shade, d); g.fill();
      if (o.snow && h > o.snowMin) {
        const capY = py + Math.min(h * 0.32, o.cap);
        const cap = () => {
          g.beginPath(); g.moveTo(pts[vi][0], py - 60); g.lineTo(pts[wi][0], py - 60); g.lineTo(pts[wi][0], capY);
          const n2 = Math.max(3, Math.round((pts[wi][0] - pts[vi][0]) / 7));
          for (let k = 1; k < n2; k++) g.lineTo(lerp(pts[wi][0], pts[vi][0], k / n2), capY + (k % 2 ? 6 + ((k * 7) % 5) : -2));
          g.lineTo(pts[vi][0], capY); g.closePath();
        };
        cap(); g.fillStyle = P.c(o.snow, d); g.fill();
        g.save(); face(); g.clip(); cap(); g.fillStyle = P.c(o.snowShade, d); g.fill(); g.restore();
      }
    }
    g.restore();
    // the sun catches the ridges that face it
    g.strokeStyle = P.night ? 'rgba(150,170,240,' + Math.max(0.06, 0.62 - d * 0.56).toFixed(2) + ')' : P.l(o.rim, d); g.lineWidth = o.rimW || 1.4; g.lineCap = 'round';
    g.beginPath();
    for (let i = 1; i < pts.length; i++) if (pts[i][1] > pts[i - 1][1] + 0.4) { g.moveTo(pts[i - 1][0], pts[i - 1][1] + 0.6); g.lineTo(pts[i][0], pts[i][1] + 0.6); }
    g.stroke();
    return Y;
  }
  // rows of tiny pines covering the lower slopes of a range
  function forestBand(g, P, Y, o) {
    const R = seeded(o.seed), trees = [];
    for (let x = 0; x < 840; x += 3 + R() * 3) {
      const line = Y(x) + o.below + 9 * Math.sin(x * 0.029 + o.seed) + 7 * Math.sin(x * 0.103);
      for (let y = Math.max(line, WATER - o.reach); y < WATER + 4; y += 4.5 + R() * 3.5) trees.push([x + R() * 2, y, o.h * (0.7 + R() * 0.55)]);
    }
    trees.sort((a, b) => a[1] - b[1]);
    const c1 = P.c(o.c1, o.d), c2 = P.l(o.c2, o.d);
    for (const [x, y, h] of trees) wrapX(x, 8, 840, (xx) => {
      const w = h * 0.34;
      g.fillStyle = c1; g.beginPath(); g.moveTo(xx, y - h); g.lineTo(xx + w, y); g.lineTo(xx - w, y); g.closePath(); g.fill();
      g.fillStyle = c2; g.beginPath(); g.moveTo(xx, y - h); g.lineTo(xx + w, y); g.lineTo(xx + w * 0.2, y); g.closePath(); g.fill();
    });
  }
  function paintFar(g, P) {
    paintRange(g, P, { base: WATER, amp: 236, sharp: 0.7, f: [3, 2, 7], ph: 0.9, win: 70, d: 0.98, col: '#a3bfe0', shade: '#8ea8d2', rim: '#dce9fb', snow: '#f6f9ff', snowShade: '#ccd8f0', snowMin: 120, cap: 40 });
    paintRange(g, P, { base: WATER, amp: 170, sharp: 0.62, f: [4, 3, 9], ph: 2.4, win: 54, d: 0.9, col: '#8eaedb', shade: '#7898ca', rim: '#cddff7', snow: '#eef4ff', snowShade: '#bccbe8', snowMin: 118, cap: 30 });
  }
  function paintNear(g, P) {
    const Y = paintRange(g, P, { base: WATER, amp: 172, sharp: 0.55, f: [5, 2, 6], ph: 4.1, win: 48, d: 0.72, col: '#6f93c7', shade: '#5b7db4', rim: '#a9c4ea', snow: '#eef4ff', snowShade: '#b5c6e6', snowMin: 132, cap: 26, rimW: 1.6 });
    forestBand(g, P, Y, { seed: 5, below: 54, reach: 120, h: 13, d: 0.64, c1: '#3f6f8f', c2: '#557f9b' });
  }
  function paintHills(g, P) {
    const R = seeded(77), d = 0.42;
    const Y = (x) => WATER - 32 - 13 * Math.sin(TAU * 2 * x / 840 + 0.6) - 8 * Math.sin(TAU * 5 * x / 840 + 2.1) - 3 * Math.sin(TAU * 13 * x / 840);
    const bumps = []; for (let x = 0; x < 840; x += 6 + R() * 6) bumps.push([x, Y(x) + 6, 7 + R() * 6]);
    const spikes = []; for (let x = 0; x < 840; x += 16 + R() * 34) spikes.push([x, Y(x) + 6, 18 + R() * 16]);
    g.fillStyle = P.c('#3c7a58', d);
    g.beginPath(); g.moveTo(-10, WATER + 1); for (let x = -10; x <= 850; x += 5) g.lineTo(x, Y(x) + 8); g.lineTo(850, WATER + 1); g.closePath(); g.fill();
    for (const [x, y, h] of spikes) wrapX(x, 12, 840, (xx) => { g.beginPath(); g.moveTo(xx, y - h); g.lineTo(xx + h * 0.3, y + 4); g.lineTo(xx - h * 0.3, y + 4); g.closePath(); g.fill(); });
    g.beginPath(); for (const [x, y, r] of bumps) wrapX(x, r, 840, (xx) => { g.moveTo(xx + r, y); g.arc(xx, y, r, 0, TAU); }); g.fill();
    // sunlit crowns, upper right
    g.fillStyle = P.l('#5f9f6c', d);
    g.beginPath(); for (const [x, y, r] of bumps) wrapX(x, r, 840, (xx) => { g.moveTo(xx + r * 0.88, y - r * 0.3); g.arc(xx + r * 0.3, y - r * 0.3, r * 0.58, 0, TAU); }); g.fill();
    for (const [x, y, h] of spikes) wrapX(x, 12, 840, (xx) => { g.beginPath(); g.moveTo(xx, y - h); g.lineTo(xx + h * 0.3, y + 4); g.lineTo(xx + h * 0.06, y + 4); g.closePath(); g.fill(); });
    // the slopes deepen toward the water
    g.save(); g.globalCompositeOperation = 'source-atop';
    const deep = gradeRGB('#28543f', d, P.i), gr = g.createLinearGradient(0, WATER - 46, 0, WATER);
    gr.addColorStop(0, rgba(deep, 0)); gr.addColorStop(1, rgba(deep, 0.8));
    g.fillStyle = gr; g.fillRect(-10, WATER - 46, 860, 48); g.restore();
  }
  // mirror everything above the waterline into the lake, squashed, tinted toward deep water, with ripple lines
  function bakeReflection(c, key, P, squash) {
    const st = STRIPS[key], s = c.height / st.h, above = Math.round((WATER - st.y) * s), below = c.height - above;
    if (below <= 2) return;
    const tmp = mk(c.width, below), tg = tmp.getContext('2d');
    tg.setTransform(1, 0, 0, -squash, 0, squash * above);
    tg.drawImage(c, 0, 0, c.width, above, 0, 0, c.width, above);
    tg.setTransform(1, 0, 0, 1, 0, 0);
    tg.globalCompositeOperation = 'source-atop';
    const water = hex(GRADES[P.i].water), gr = tg.createLinearGradient(0, 0, 0, below);
    gr.addColorStop(0, rgba(water, 0.28)); gr.addColorStop(1, rgba(water, 0.88));
    tg.fillStyle = gr; tg.fillRect(0, 0, c.width, below);
    tg.fillStyle = rgba(water, 0.55);
    for (let y = 3 * s; y < below; y += (3.2 + (y / s) * 0.1) * s) tg.fillRect(0, y, c.width, Math.max(1, 0.9 * s));
    const cg = c.getContext('2d'); cg.save(); cg.setTransform(1, 0, 0, 1, 0, 0); cg.drawImage(tmp, 0, above); cg.restore();
  }
  // ---- the camp on the near shore: pines, birches, cabin, tents, flagpole, fire pit and a canoe on the water
  function pineTree(g, P, x, base, h, d) {
    const tiers = 4, w = h * 0.34, sag = h * 0.035;
    const dark = P.c('#1f5638', d), mid = P.c('#2c7146', d), lit = P.l('#4d9b5a', d);
    g.fillStyle = P.c('#5e3c25', d); g.fillRect(x - h * 0.03, base - h * 0.16, h * 0.06, h * 0.18);
    for (let i = 0; i < tiers; i++) {
      const k = (i + 1) / tiers, ty = base - h + i * h * 0.16, by = base - h * 0.1 - (tiers - 1 - i) * h * 0.155, ww = w * (0.38 + 0.62 * k);
      g.fillStyle = mid; g.beginPath(); g.moveTo(x, ty); g.lineTo(x + ww, by); g.quadraticCurveTo(x, by + sag * 1.5, x - ww, by); g.closePath(); g.fill();
      g.fillStyle = dark; g.beginPath(); g.moveTo(x, ty); g.lineTo(x - ww, by); g.quadraticCurveTo(x - ww * 0.5, by + sag * 1.2, x - ww * 0.04, by + sag * 1.1); g.closePath(); g.fill();
      g.fillStyle = lit; g.beginPath(); g.moveTo(x + ww * 0.04, ty + (by - ty) * 0.12); g.lineTo(x + ww, by); g.lineTo(x + ww * 0.55, by + sag * 0.5); g.lineTo(x + ww * 0.22, ty + (by - ty) * 0.55); g.closePath(); g.fill();
    }
  }
  function birch(g, P, x, base, h, d, R) {
    g.fillStyle = P.c('#efeadf', d); g.fillRect(x - 2.2, base - h * 0.78, 4.4, h * 0.8);
    g.fillStyle = P.c('#cfc6b8', d); g.fillRect(x - 2.2, base - h * 0.78, 1.6, h * 0.8);
    g.fillStyle = P.c('#34313b', d);
    for (let y = base - h * 0.72; y < base - 4; y += 7 + R() * 6) g.fillRect(x - 2.2 + R() * 1.5, y, 2.4 + R() * 1.8, 1.2);
    const blobs = [[-12, -0.78, 11], [9, -0.82, 12], [-3, -0.98, 13], [-15, -0.62, 8], [13, -0.64, 9], [1, -0.7, 10]];
    g.fillStyle = P.c('#4e9a4a', d); for (const [dx, dy, r] of blobs) { g.beginPath(); g.arc(x + dx, base + dy * h, r, 0, TAU); g.fill(); }
    g.fillStyle = P.l('#7cc35c', d); for (const [dx, dy, r] of blobs) { g.beginPath(); g.arc(x + dx + r * 0.28, base + dy * h - r * 0.3, r * 0.6, 0, TAU); g.fill(); }
  }
  function tent(g, P, x, base, col, dark, d) {
    const w = 50, h = 34;
    g.fillStyle = P.c('#24452f', d); g.beginPath(); g.ellipse(x + 3, base + 1, w * 0.58, 3.2, 0, 0, TAU); g.fill();
    g.fillStyle = P.c(dark, d); g.beginPath(); g.moveTo(x - w / 2, base); g.lineTo(x, base - h); g.lineTo(x + w / 2, base); g.closePath(); g.fill();
    g.fillStyle = P.l(col, d); g.beginPath(); g.moveTo(x - w * 0.06, base - h * 0.92); g.lineTo(x, base - h); g.lineTo(x + w / 2, base); g.lineTo(x + w * 0.04, base); g.closePath(); g.fill();
    g.fillStyle = P.c('#2a1d2c', d); g.beginPath(); g.moveTo(x - 8, base); g.lineTo(x, base - h * 0.62); g.lineTo(x + 8, base); g.closePath(); g.fill();
    g.fillStyle = P.c(col, d); g.beginPath(); g.moveTo(x, base - h * 0.62); g.lineTo(x + 8, base); g.lineTo(x + 13, base); g.closePath(); g.fill();
    g.strokeStyle = P.c('#efe6cf', d); g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(x, base - h); g.lineTo(x - w * 0.82, base); g.moveTo(x, base - h); g.lineTo(x + w * 0.82, base); g.stroke();
    g.fillStyle = P.c('#3a2a20', d); g.fillRect(x - 1, base - h - 4, 2, 5);
  }
  function cabin(g, P, cx, base, d) {
    const w = 78, wallH = 36, top = base - wallH;
    g.fillStyle = P.c('#7b6a66', d); g.fillRect(cx + 15, top - 34, 11, 26);
    g.fillStyle = P.c('#968480', d); g.fillRect(cx + 15, top - 34, 11, 3);
    g.fillStyle = P.c('#9a6038', d); g.fillRect(cx - w / 2, top, w, wallH);
    g.fillStyle = P.c('#7a4727', d); for (let i = 0; i < 5; i++) g.fillRect(cx - w / 2, top + 4 + i * 7, w, 2);
    g.fillStyle = P.c('#b57a4b', d); for (let i = 0; i < 5; i++) for (const ex of [cx - w / 2 - 1, cx + w / 2 + 1]) { g.beginPath(); g.arc(ex, top + 4 + i * 7, 3, 0, TAU); g.fill(); }
    g.fillStyle = P.c('#b8402f', d); g.beginPath(); g.moveTo(cx - w / 2 - 11, top + 3); g.lineTo(cx, top - 31); g.lineTo(cx + w / 2 + 11, top + 3); g.closePath(); g.fill();
    g.fillStyle = P.c('#8f2c25', d); g.beginPath(); g.moveTo(cx - w / 2 - 11, top + 3); g.lineTo(cx, top - 31); g.lineTo(cx - 4, top - 24); g.lineTo(cx - w / 2 - 3, top + 3); g.closePath(); g.fill();
    g.strokeStyle = P.l('#e86b52', d); g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx + 1, top - 30); g.lineTo(cx + w / 2 + 10, top + 2); g.stroke();
    g.fillStyle = P.c('#6e1f1c', d); g.fillRect(cx - w / 2 - 6, top + 2, w + 12, 3);
    g.fillStyle = P.c('#3e2416', d); rr(g, cx - 8, base - 23, 16, 23, 3); g.fill();
    g.fillStyle = P.c('#d9a23a', d); g.beginPath(); g.arc(cx + 4.5, base - 11, 1.3, 0, TAU); g.fill();
    const lit = P.night || P.dusk, glass = lit ? P.c('#ffd36b', 0, P.night) : P.c('#a9dcff', d);
    for (const wx of [cx - 31, cx + 17]) {
      g.fillStyle = P.c('#5a321d', d); g.fillRect(wx - 1.5, base - 28.5, 17, 14);
      g.fillStyle = glass; g.fillRect(wx, base - 27, 14, 11);
      g.fillStyle = P.c('#5a321d', d); g.fillRect(wx + 6.3, base - 27, 1.4, 11); g.fillRect(wx, base - 22.2, 14, 1.4);
      if (!lit) { g.fillStyle = P.c('#e6f6ff', d); g.fillRect(wx + 1.5, base - 25.5, 3, 2); }
    }
    g.fillStyle = P.c('#8a6a4a', d); g.fillRect(cx - 14, base - 2, 28, 3);
  }
  function flagpole(g, P, x, base, d) {
    g.fillStyle = P.c('#e4e1ea', d); g.fillRect(x - 1.2, base - 104, 2.4, 104);
    g.fillStyle = P.c('#b9b4c8', d); g.fillRect(x - 1.2, base - 104, 1, 104);
    g.fillStyle = P.c('#ffd23f', d); g.beginPath(); g.arc(x, base - 106, 2.8, 0, TAU); g.fill();
    g.fillStyle = P.c('#8d8798', d); g.fillRect(x - 4, base - 3, 8, 3);
  }
  function firePit(g, P, x, base, d) {
    g.fillStyle = P.c('#5c3a22', d); g.save(); g.translate(x, base - 3); g.rotate(-0.35); g.fillRect(-10, -2, 20, 4); g.rotate(0.7); g.fillRect(-10, -2, 20, 4); g.restore();
    for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6) * Math.PI; g.fillStyle = P.c(i % 2 ? '#8f8a99' : '#a8a3b2', d); g.beginPath(); g.ellipse(x + Math.cos(a) * 13, base - 1 + Math.sin(a) * -2, 3.6, 2.6, 0, 0, TAU); g.fill(); }
    for (const sx of [x - 26, x + 22]) { g.fillStyle = P.c('#7a4d2c', d); rr(g, sx - 7, base - 6, 14, 6, 3); g.fill(); g.fillStyle = P.c('#c8925e', d); g.beginPath(); g.ellipse(sx + 7, base - 3, 1.6, 3, 0, 0, TAU); g.fill(); }
  }
  function canoe(g, P, x, y, d) {
    const water = hex(GRADES[P.i].water);
    g.fillStyle = rgba(water, 0.55); g.beginPath(); g.ellipse(x, y + 5, 30, 3.5, 0, 0, TAU); g.fill();
    g.fillStyle = P.c('#a8342c', d); g.beginPath(); g.moveTo(x - 29, y - 5); g.quadraticCurveTo(x - 26, y + 6, x, y + 6); g.quadraticCurveTo(x + 26, y + 6, x + 29, y - 5); g.closePath(); g.fill();
    g.fillStyle = P.c('#d4513f', d); g.beginPath(); g.moveTo(x - 27, y - 3); g.quadraticCurveTo(x - 22, y + 3, x, y + 3); g.quadraticCurveTo(x + 22, y + 3, x + 27, y - 3); g.lineTo(x + 27, y - 1); g.quadraticCurveTo(x, y + 0.5, x - 27, y - 1); g.closePath(); g.fill();
    g.fillStyle = P.c('#f3d9a8', d); g.beginPath(); g.moveTo(x - 30, y - 5.5); g.quadraticCurveTo(x, y - 1.5, x + 30, y - 5.5); g.lineTo(x + 30, y - 4); g.quadraticCurveTo(x, y, x - 30, y - 4); g.closePath(); g.fill();
    g.fillStyle = P.c('#8a5a34', d); g.fillRect(x - 10, y - 4, 2.4, 4); g.fillRect(x + 8, y - 4, 2.4, 4);
  }
  function paintCamp(g, P) {
    const R = seeded(321), d = 0.16, base = CAMP.base;
    const bank = (x) => base - 1 + 3 * Math.sin(TAU * 3 * x / 840 + 1) + 2 * Math.sin(TAU * 7 * x / 840);
    canoe(g, P, CAMP.canoe, 525, d + 0.06);
    const trees = [];
    for (const [cx, spread, n] of [[24, 74, 8], [170, 62, 7], [292, 42, 4], [772, 66, 7]]) for (let i = 0; i < n; i++) {
      const back = R() < 0.42; trees.push({ x: cx + (R() - 0.5) * 2 * spread, h: back ? 50 + R() * 42 : 66 + R() * 64, back });
    }
    trees.sort((a, b) => (a.back === b.back ? a.h - b.h : a.back ? -1 : 1));
    for (const t of trees) wrapX(t.x, 40, 840, (xx) => pineTree(g, P, xx, bank(xx) + (t.back ? -5 : 2), t.h, t.back ? d + 0.12 : d));
    for (const [x, h] of [[110, 62], [236, 54], [736, 66]]) { const Rb = seeded(x); wrapX(x, 30, 840, (xx) => birch(g, P, xx, bank(xx) + 1, h, d + 0.02, Rb)); }
    // the bank, with a sandy beach in the camp clearing
    g.fillStyle = P.c('#4b9746', d);
    g.beginPath(); g.moveTo(-10, 604); for (let x = -10; x <= 850; x += 6) g.lineTo(x, bank(x)); g.lineTo(850, 604); g.closePath(); g.fill();
    g.fillStyle = P.c('#e2cf96', d);
    g.beginPath(); g.moveTo(366, bank(366) + 2); g.quadraticCurveTo(400, bank(400) - 4, 438, bank(438) - 1); g.quadraticCurveTo(470, bank(470) + 3, 486, bank(486) + 6); g.lineTo(366, bank(366) + 8); g.closePath(); g.fill();
    g.strokeStyle = P.l('#7cc45e', d); g.lineWidth = 2; g.beginPath(); for (let x = -10; x <= 850; x += 6) { if (x > 364 && x < 486) { g.moveTo(x + 6, bank(x + 6) + 1); continue; } g.lineTo(x, bank(x) + 1); } g.stroke();
    tent(g, P, CAMP.tentA, bank(CAMP.tentA) + 2, '#ff8a3d', '#c9572a', d);
    cabin(g, P, CAMP.cabin, bank(CAMP.cabin) + 2, d);
    flagpole(g, P, CAMP.flag, bank(CAMP.flag) + 2, d);
    firePit(g, P, CAMP.fire, bank(CAMP.fire) + 3, d);
    tent(g, P, CAMP.tentB, bank(CAMP.tentB) + 2, '#2ec4b6', '#1d8c84', d);
    // a little camp sign by the beach
    g.fillStyle = P.c('#6b4329', d); g.fillRect(372, bank(372) - 20, 2.4, 22); g.fillRect(397, bank(397) - 20, 2.4, 22);
    g.fillStyle = P.c('#a8703f', d); rr(g, 366, bank(372) - 28, 38, 12, 2.5); g.fill();
    g.fillStyle = P.c('#f6e7c8', d); g.font = '7.5px "Lilita One","Arial Rounded MT Bold",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CAMP', 385, bank(372) - 21.6);
  }
  // ---- foreground bushes, flowers and a bit of fence
  function paintBushes(g, P) {
    const R = seeded(99), d = 0.04, W = 600, clumps = [];
    for (let x = 0; x < W; x += 28 + R() * 34) {
      const r = 11 + R() * 11, puffs = [];
      for (let k = 0, n = 3 + (R() * 3 | 0); k < n; k++) puffs.push([(k - (n - 1) / 2) * r * 0.78 + (R() - 0.5) * 6, -r * (0.35 + R() * 0.45), r * (0.7 + R() * 0.45)]);
      const fl = []; for (let k = 0; k < 3; k++) if (R() < 0.55) fl.push([(R() - 0.5) * r * 2, -r * (0.2 + R() * 0.6), ['#ffffff', '#ffd23f', '#ff8fb1', '#c9a7ff'][(R() * 4) | 0]]);
      clumps.push({ x, back: R() < 0.4, puffs, fl, r });
    }
    const drawClump = (c, xx) => {
      const dd = c.back ? d + 0.05 : d, y0 = 597;
      g.fillStyle = P.c(c.back ? '#2f7a3d' : '#3b9346', dd);
      g.beginPath(); for (const [dx, dy, r] of c.puffs) { g.moveTo(xx + dx + r, y0 + dy); g.arc(xx + dx, y0 + dy, r, 0, TAU); } g.fill();
      g.fillStyle = P.l(c.back ? '#4c9a4c' : '#62b85a', dd);
      g.beginPath(); for (const [dx, dy, r] of c.puffs) { g.moveTo(xx + dx + r * 0.88, y0 + dy - r * 0.3); g.arc(xx + dx + r * 0.3, y0 + dy - r * 0.3, r * 0.58, 0, TAU); } g.fill();
      if (!c.back) for (const [fx, fy, col] of c.fl) { g.fillStyle = P.c(col, dd); for (let a = 0; a < 5; a++) { g.beginPath(); g.arc(xx + fx + Math.cos(a * 1.257) * 1.6, y0 + fy + Math.sin(a * 1.257) * 1.6, 1.3, 0, TAU); g.fill(); } g.fillStyle = P.c('#ffb31f', dd); g.beginPath(); g.arc(xx + fx, y0 + fy, 1, 0, TAU); g.fill(); }
    };
    for (const c of clumps) if (c.back) wrapX(c.x, 46, W, (xx) => drawClump(c, xx));
    // a short run of split-rail fence
    const fx = 262;
    g.fillStyle = P.c('#8a5a34', d); for (const px of [fx, fx + 34, fx + 68]) g.fillRect(px, 566, 4, 30);
    g.fillStyle = P.c('#a8723f', d); g.fillRect(fx - 4, 572, 80, 3.5); g.fillRect(fx - 4, 583, 80, 3.5);
    g.fillStyle = P.c('#c98f55', d); g.fillRect(fx - 4, 572, 80, 1.2); g.fillRect(fx - 4, 583, 80, 1.2);
    for (const c of clumps) if (!c.back) wrapX(c.x, 46, W, (xx) => drawClump(c, xx));
    // grass tufts and a toadstool
    g.fillStyle = P.c('#4ea64a', d);
    for (let i = 0; i < 26; i++) { const x = R() * W, h = 5 + R() * 6; wrapX(x, 8, W, (xx) => { g.beginPath(); g.moveTo(xx - 3, 598); g.lineTo(xx - 1.5, 598 - h); g.lineTo(xx, 598); g.lineTo(xx + 1.2, 598 - h * 0.8); g.lineTo(xx + 3, 598); g.closePath(); g.fill(); }); }
    g.fillStyle = P.c('#f1e6d2', d); g.fillRect(478, 586, 3, 9);
    g.fillStyle = P.c('#e0483e', d); g.beginPath(); g.ellipse(479.5, 586, 7, 4.5, 0, Math.PI, 0); g.fill();
    g.fillStyle = P.c('#ffffff', d); for (const [dx, dy] of [[-3, -2], [2, -3], [4.5, -1]]) { g.beginPath(); g.arc(479.5 + dx, 586 + dy, 0.9, 0, TAU); g.fill(); }
  }
  // ---- the ground: tufted grass lip, turf, layered dirt with pebbles and roots (scrolls with the pipes)
  function paintGround(P, depth, sc) {
    const W = GROUND_W, L0 = GROUND_LIP, H = depth + L0, s = sc || view.k * view.dpr, c = mk(W * s, H * s), g = c.getContext('2d');
    g.scale(c.width / W, c.height / H);
    const R = seeded(3), cc = (h) => P.c(h, 0);
    const dg = g.createLinearGradient(0, L0 + 20, 0, L0 + Math.max(60, depth));
    dg.addColorStop(0, cc('#d99a5b')); dg.addColorStop(0.5, cc('#c27f48')); dg.addColorStop(1, cc('#9a6038'));
    g.fillStyle = dg; g.fillRect(0, L0, W, H);
    for (const [yy, col, amp] of [[46, '#c88a50', 3], [86, '#b67645', 4], [132, '#a96a3c', 4], [190, '#955c34', 5]]) {
      if (yy > depth) continue;
      g.fillStyle = cc(col); g.beginPath(); g.moveTo(0, L0 + yy);
      for (let x = 0; x <= W; x += 8) g.lineTo(x, L0 + yy + amp * Math.sin(TAU * 2 * x / W + yy));
      for (let x = W; x >= 0; x -= 8) g.lineTo(x, L0 + yy + 5 + amp * Math.sin(TAU * 2 * x / W + yy + 1.3));
      g.closePath(); g.fill();
    }
    for (let i = 0; i < Math.ceil(depth / 9); i++) {
      const x = R() * W, y = L0 + 30 + R() * Math.max(10, depth - 36), rx = 2.2 + R() * 3.2, ry = 1.6 + R() * 2;
      wrapX(x, 8, W, (xx) => {
        g.fillStyle = cc('#8d5a35'); g.beginPath(); g.ellipse(xx + 0.6, y + 0.8, rx, ry, 0, 0, TAU); g.fill();
        g.fillStyle = cc(i % 3 ? '#e8b27a' : '#cfc4b8'); g.beginPath(); g.ellipse(xx, y, rx, ry, 0, 0, TAU); g.fill();
        g.fillStyle = cc('#fff1d6'); g.beginPath(); g.ellipse(xx - rx * 0.3, y - ry * 0.35, rx * 0.35, ry * 0.3, 0, 0, TAU); g.fill();
      });
    }
    for (let i = 0; i < Math.ceil(depth * 1.4); i++) { const x = R() * W, y = L0 + 26 + R() * Math.max(10, depth - 28); g.fillStyle = cc(R() < 0.5 ? '#b57140' : '#e3ad74'); g.globalAlpha = 0.55; g.fillRect(x, y, 1.6, 1.2); }
    g.globalAlpha = 1;
    // turf, mow stripes, the lit top edge and the ink floor line
    g.fillStyle = cc('#74d055'); g.fillRect(0, L0, W, 18);
    g.fillStyle = cc('#67c24b'); for (let x = -18; x < W; x += 24) { g.beginPath(); g.moveTo(x, L0); g.lineTo(x + 12, L0); g.lineTo(x + 24, L0 + 18); g.lineTo(x + 12, L0 + 18); g.closePath(); g.fill(); }
    g.fillStyle = cc('#4a9632'); g.fillRect(0, L0 + 18, W, 4);
    g.beginPath(); for (let x = 0; x < W; x += 8) { g.moveTo(x, L0 + 21); g.lineTo(x + 4, L0 + 26 + (x % 24 === 0 ? 3 : 0)); g.lineTo(x + 8, L0 + 21); } g.fill();
    g.fillStyle = P.l('#b9f294', 0); g.fillRect(0, L0 + 2.2, W, 2.2);
    g.fillStyle = INK; g.fillRect(0, L0 - 1, W, 3);
    const blade = cc('#5fbf45'), bladeLit = P.l('#9fe57a', 0);
    for (let i = 0; i < 9; i++) {
      const x = 8 + i * 21 + R() * 10, n = 2 + (R() * 3 | 0);
      for (let k = 0; k < n; k++) {
        const bx = x + k * 3.2, h = 4 + R() * 5, lean = (R() - 0.4) * 3;
        g.fillStyle = k % 2 ? bladeLit : blade; g.beginPath(); g.moveTo(bx - 1.6, L0 + 1.5); g.quadraticCurveTo(bx + lean * 0.3, L0 - h * 0.5, bx + lean, L0 + 1 - h); g.quadraticCurveTo(bx + 0.6, L0 - h * 0.4, bx + 1.6, L0 + 1.5); g.closePath(); g.fill();
      }
    }
    return c;
  }
  // ---- sky pieces: clouds, sun, moon, stars, glows
  const CLOUD_PAL = [
    { base: '#ffffff', rim: '#ffffff', shade: '#cfe0f6' },
    { base: '#ffc0a6', rim: '#ffe6c4', shade: '#b8709a' },
    { base: '#2b3870', rim: '#53639f', shade: '#1b2452' },
    { base: '#ffdade', rim: '#fff3e8', shade: '#c7a0c8' },
  ];
  function paintCloud(n, pal, sc) {
    const R = seeded(40 + n * 13), w = 120 + n * 30, h = 56 + n * 8, puffs = [], base = h * 0.7;
    const k = sc || view.k * view.dpr, c = mk(w * k, h * k), g = c.getContext('2d'); g.scale(c.width / w, c.height / h);
    for (let j = 0; j < 5; j++) { const r = h * (0.2 + 0.14 * Math.sin(((j + 0.5) / 5) * Math.PI) + R() * 0.05); puffs.push([r + 3 + (j / 4) * (w - 2 * r - 6), base - r * 0.55 - Math.sin((j / 4) * Math.PI) * h * 0.18, r]); }
    const blob = (dx, dy, col) => { g.fillStyle = col; g.beginPath(); for (const [x, y, r] of puffs) { g.moveTo(x + dx + r, y + dy); g.arc(x + dx, y + dy, Math.min(r, base + dy - y + r * 0.2), 0, TAU); } g.fill(); rr(g, puffs[0][0] + dx, base - h * 0.22 + dy, puffs[4][0] - puffs[0][0], h * 0.22, h * 0.11); g.fill(); };
    blob(0, 4.5, pal.shade); blob(1.4, -1.2, pal.rim); blob(-0.8, 1.2, pal.base);
    return { c, w, h };
  }
  const SUN_PAL = [
    { core: '#fffef2', disc: '#ffe370', halo: '#fff3b8', r: 27, haloA: 0.55, rays: 0.07 },
    { core: '#fff0c4', disc: '#ff9b40', halo: '#ff8d4f', r: 36, haloA: 0.72, rays: 0 },
    { core: '#fffef2', disc: '#ffe370', halo: '#fff3b8', r: 27, haloA: 0.5, rays: 0 },
    { core: '#fff6ec', disc: '#ffb88f', halo: '#ffaaa8', r: 33, haloA: 0.62, rays: 0.035 },
  ];
  function paintSun(p, scale) {
    const S = 240, m = S / 2, sc = scale || view.k * view.dpr * 0.6, c = mk(S * sc, S * sc), g = c.getContext('2d');   // soft: 0.6x resolution is plenty
    g.scale(c.width / S, c.height / S);
    if (p.rays) { g.save(); g.translate(m, m); for (let i = 0; i < 16; i++) { g.rotate(TAU / 16); const gr = g.createLinearGradient(0, 0, 0, -m); gr.addColorStop(0, rgba(hex(p.halo), p.rays * 2)); gr.addColorStop(1, rgba(hex(p.halo), 0)); g.fillStyle = gr; g.beginPath(); g.moveTo(-4, 0); g.lineTo(-16, -m); g.lineTo(16, -m); g.lineTo(4, 0); g.closePath(); g.fill(); } g.restore(); }
    const gr = g.createRadialGradient(m, m, p.r * 0.6, m, m, m);
    gr.addColorStop(0, rgba(hex(p.halo), p.haloA)); gr.addColorStop(0.35, rgba(hex(p.halo), p.haloA * 0.32)); gr.addColorStop(1, rgba(hex(p.halo), 0));
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    const dg = g.createRadialGradient(m - p.r * 0.35, m - p.r * 0.35, 1, m, m, p.r);
    dg.addColorStop(0, p.core); dg.addColorStop(0.55, p.disc); dg.addColorStop(1, p.disc);
    g.fillStyle = dg; g.beginPath(); g.arc(m, m, p.r, 0, TAU); g.fill();
    return c;
  }
  function paintGlow(col, a) {   // a wide soft glow along the horizon; tiny canvas, it's all gradient
    const c = mk(96, 40), g = c.getContext('2d'), gr = g.createRadialGradient(48, 40, 2, 48, 40, 48);
    gr.addColorStop(0, rgba(hex(col), a)); gr.addColorStop(0.45, rgba(hex(col), a * 0.4)); gr.addColorStop(1, rgba(hex(col), 0));
    g.fillStyle = gr; g.fillRect(0, 0, 96, 40); return c;
  }
  function paintMoon(scale) {
    const S = 170, m = S / 2, sc = scale || view.k * view.dpr, c = mk(S * sc, S * sc), g = c.getContext('2d'); g.scale(c.width / S, c.height / S);
    const gr = g.createRadialGradient(m, m, 18, m, m, m); gr.addColorStop(0, 'rgba(214,224,255,0.42)'); gr.addColorStop(0.4, 'rgba(214,224,255,0.12)'); gr.addColorStop(1, 'rgba(214,224,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = '#f5f2ff'; g.beginPath(); g.arc(m, m, 22, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.arc(m, m, 22, 0, TAU); g.clip();
    g.fillStyle = '#d7d1f1'; [[m - 8, m - 7, 5], [m + 9, m + 6, 4], [m - 3, m + 11, 3], [m + 6, m - 10, 2.5]].forEach(([x, y, r]) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); });
    g.fillStyle = 'rgba(120,120,190,0.22)'; g.beginPath(); g.arc(m - 9, m + 4, 22, 0, TAU); g.fill();
    g.restore();
    return c;
  }
  function paintStars() {
    const top = -view.top, h = WATER - top, [c, g] = layerCanvas(C.width, h), R = seeded(11);
    g.translate(0, -top);
    g.save(); g.translate(230, 70); g.rotate(-0.42);
    for (let i = 0; i < 16; i++) { const x = (R() - 0.5) * 620, y = (R() - 0.5) * 46, r = 34 + R() * 46, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(176,186,255,0.09)'); gr.addColorStop(1, 'rgba(176,186,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    for (let i = 0; i < 380; i++) { const x = (R() - 0.5) * 640, y = (R() + R() + R() - 1.5) * 30, r = 0.25 + R() * 0.55; g.fillStyle = 'rgba(255,255,255,' + (0.2 + R() * 0.5).toFixed(2) + ')'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    g.restore();
    for (let i = 0; i < 150; i++) { const x = R() * C.width, y = top + R() * (h - 50), big = R() < 0.12, r = big ? 1.4 : 0.55 + R() * 0.55, col = R(); g.fillStyle = col < 0.18 ? '#ffe9a8' : col < 0.32 ? '#cfe0ff' : '#ffffff'; g.globalAlpha = 0.45 + R() * 0.55; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    g.globalAlpha = 1;
    WORLD.twinkles = []; for (let i = 0; i < 14; i++) WORLD.twinkles.push({ x: 14 + R() * 392, y: top + 12 + R() * Math.max(40, Math.min(360, h - 90)), r: 3.5 + R() * 4, p: 420 + R() * 900, o: R() * TAU });
    return c;
  }
  function paintBalloon() {
    const [c, g] = layerCanvas(50, 76), cx = 25;
    const env = () => { g.beginPath(); g.moveTo(cx, 2); g.bezierCurveTo(cx + 28, 2, cx + 27, 34, cx + 9, 47); g.lineTo(cx - 9, 47); g.bezierCurveTo(cx - 27, 34, cx - 28, 2, cx, 2); g.closePath(); };
    g.save(); env(); g.clip();
    g.fillStyle = '#ff5d73'; g.fillRect(0, 0, 50, 50);
    g.fillStyle = '#ffd23f'; for (const k of [-1, 1]) { g.beginPath(); g.ellipse(cx + k * 13, 24, 5.5, 26, k * 0.08, 0, TAU); g.fill(); }
    g.fillStyle = '#fff8ec'; g.beginPath(); g.ellipse(cx, 24, 5, 26, 0, 0, TAU); g.fill();
    const sh = g.createLinearGradient(0, 0, 50, 0); sh.addColorStop(0, 'rgba(29,20,66,0.35)'); sh.addColorStop(0.5, 'rgba(29,20,66,0)'); sh.addColorStop(1, 'rgba(255,255,255,0.18)');
    g.fillStyle = sh; g.fillRect(0, 0, 50, 50); g.restore();
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.ellipse(cx + 9, 14, 3, 7, 0.4, 0, TAU); g.fill();
    g.strokeStyle = '#5b3a24'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(cx - 8, 47); g.lineTo(cx - 5, 60); g.moveTo(cx + 8, 47); g.lineTo(cx + 5, 60); g.stroke();
    g.fillStyle = '#8a5a35'; rr(g, cx - 6.5, 59, 13, 10, 2); g.fill();
    g.fillStyle = '#a8743f'; g.fillRect(cx - 6.5, 61, 13, 1.4); g.fillRect(cx - 6.5, 65, 13, 1.4);
    return c;
  }
  // The pictures depend only on the view's scale and height. The first build happens at once; later ones (window
  // resizes, rotation) wait until the size settles: meanwhile the old pictures still fit, as they're drawn in world units.
  let worldTimer = 0;
  const worldKey = () => [view.k, view.dpr, view.top, view.bottom].map((v) => v.toFixed(4)).join(',');
  function buildWorld() {
    if (WORLD.built === worldKey() && WORLD.v.length) return;
    if (!WORLD.v.length) { paintWorld(); return; }
    clearTimeout(worldTimer);
    worldTimer = setTimeout(() => { worldTimer = 0; if (WORLD.built !== worldKey()) paintWorld(); }, 220);
  }
  function paintWorld() {
    WORLD.built = worldKey();
    WORLD.v = GRADES.map((G, i) => {
      const P = { i, night: i === 2, dusk: i === 1 || i === 3, c: (h, d, em) => rgba(gradeRGB(h, d, i, em)), l: (h, d) => rgba(gradeRGB(h, d, i, false, true)) };
      const v = {};
      { const [c, g] = stripCanvas('far'); paintFar(g, P); bakeReflection(c, 'far', P, 0.42); v.far = c; }
      { const [c, g] = stripCanvas('near'); paintNear(g, P); bakeReflection(c, 'near', P, 0.5); v.near = c; }
      { const [c, g] = stripCanvas('hills'); paintHills(g, P); bakeReflection(c, 'hills', P, 0.62); v.hills = c; }
      { const [c, g] = stripCanvas('camp'); paintCamp(g, P); v.camp = c; }
      { const [c, g] = stripCanvas('bush'); paintBushes(g, P); v.bush = c; }
      v.ground = paintGround(P, Math.max(60, view.bottom - C.floor + 6));
      v.clouds = [0, 1, 2].map((n) => paintCloud(n, CLOUD_PAL[i]));
      v.props = { flag: gradeRGB('#ffd23f', 0.16, i), flag2: gradeRGB('#f0a020', 0.16, i), bird: gradeRGB('#2c2163', 0.35, i), smoke: gradeRGB('#eeeaf6', 0.18, i), mote: gradeRGB('#fffbe6', 0.1, i), window: gradeRGB('#ffd36b', 0, i, true),
        duck: gradeRGB('#8f6a4c', 0.3, i), duckHead: gradeRGB('#2f7f56', 0.3, i), duckling: gradeRGB('#ffd45e', 0.3, i), beak: gradeRGB('#ff9a2e', 0.3, i), fish: gradeRGB('#ff8a4a', 0.3, i), wake: gradeRGB('#ffffff', 0.3, i) };
      return v;
    });
    WORLD.sun = SUN_PAL.map(paintSun);
    WORLD.glow = [['#fff7d6', 0.3], ['#ff8a4a', 0.75], ['#5a6fd6', 0.22], ['#ffb3a6', 0.62]].map(([col, a]) => paintGlow(col, a));
    WORLD.moon = paintMoon();
    WORLD.stars = paintStars();
    { const [c, g] = layerCanvas(16, 16), gr = g.createRadialGradient(8, 8, 0, 8, 8, 8); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.3, 'rgba(206,222,255,0.35)'); gr.addColorStop(1, 'rgba(206,222,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 16, 16); g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(8, 0.5); g.lineTo(8.8, 7.2); g.lineTo(15.5, 8); g.lineTo(8.8, 8.8); g.lineTo(8, 15.5); g.lineTo(7.2, 8.8); g.lineTo(0.5, 8); g.lineTo(7.2, 7.2); g.closePath(); g.fill(); WORLD.sparkle = c; }
    { const [c, g] = layerCanvas(24, 24), gr = g.createRadialGradient(12, 12, 0, 12, 12, 12); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 24, 24); WORLD.puff = c; }
    { const [c, g] = layerCanvas(64, 64), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,190,90,0.85)'); gr.addColorStop(0.35, 'rgba(255,140,60,0.32)'); gr.addColorStop(1, 'rgba(255,120,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); WORLD.fire = c; }
    WORLD.balloon = paintBalloon();
    L.clouds = WORLD.v[0].clouds;   // the share card borrows the daytime clouds
  }
  function buildLayers() {
    buildWorld();
    {
      const [c, g] = layerCanvas(40, 40);
      const gr = g.createRadialGradient(20, 20, 0, 20, 20, 20); gr.addColorStop(0, '#fffbd0'); gr.addColorStop(0.25, '#e8ff7a99'); gr.addColorStop(1, '#e8ff7a00');
      g.fillStyle = gr; g.fillRect(0, 0, 40, 40); L.glow = c;
    }
  }

  // ---------------------------------------------------------------- character sprites
  const IMG = {};
  const SPR_CACHE = {};
  let spritesReady = false;
  function loadImages() {
    const names = P.CHARACTERS.map((c) => c.sprite);
    return Promise.all(names.map((n) => new Promise((res) => {
      const im = new Image(); im.decoding = 'async';
      im.onload = () => { IMG[n] = im; res(); };
      im.onerror = () => res();
      im.src = spriteURL(n);
    })));
  }
  /** The flier's wing in a 40 x 30 box: shoulder at the left (the pivot is near (2, 21.6)), tip at the upper right.
   *  Lavender-shaded primaries behind white coverts, one ink outline around the whole wing. Paints at any scale. */
  function paintWing(g) {
    const PRIM = [[39.2, 5.4, 17, 11, 4.4], [37.6, 12.6, 14.5, 14.5, 4.3], [33.2, 18.8, 11.5, 17.5, 4.1], [26.4, 23.8, 8.5, 20, 3.8]];
    const feather = ([tx, ty, bx, by, w]) => {
      const dx = tx - bx, dy = ty - by, l = Math.hypot(dx, dy), nx = (-dy / l) * w, ny = (dx / l) * w;
      g.moveTo(bx, by);
      g.bezierCurveTo(bx + nx + dx * 0.35, by + ny + dy * 0.35, tx + nx * 0.75 - dx * 0.12, ty + ny * 0.75 - dy * 0.12, tx, ty);
      g.bezierCurveTo(tx - nx * 0.75 - dx * 0.12, ty - ny * 0.75 - dy * 0.12, bx - nx + dx * 0.35, by - ny + dy * 0.35, bx, by);
      g.closePath();
    };
    const scallops = () => {
      g.bezierCurveTo(31.4, 7.4, 28.2, 10.4, 24.6, 10.8);
      g.bezierCurveTo(25.2, 14.6, 21.4, 16.4, 18.2, 15.8);
      g.bezierCurveTo(18.4, 19.4, 14.2, 21.4, 11, 20.4);
      g.bezierCurveTo(10, 24, 5.4, 25.8, 2.2, 23);
    };
    const covert = () => { g.moveTo(2.2, 23); g.bezierCurveTo(3.2, 10.2, 14.5, 2.4, 29.6, 3.3); scallops(); g.closePath(); };
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); PRIM.forEach(feather); covert();
    g.lineWidth = 5; g.strokeStyle = INK; g.stroke(); g.fillStyle = INK; g.fill();
    const pg = g.createLinearGradient(0, 4, 0, 27); pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.45, '#ece6ff'); pg.addColorStop(1, '#bfb1ee');
    g.fillStyle = pg; g.beginPath(); PRIM.forEach(feather); g.fill();
    g.strokeStyle = '#a495dd'; g.lineWidth = 0.9; g.beginPath();
    for (const [tx, ty, bx, by] of PRIM) { g.moveTo(bx + (tx - bx) * 0.5, by + (ty - by) * 0.5); g.lineTo(bx + (tx - bx) * 0.88, by + (ty - by) * 0.88); }
    g.stroke();
    const cg = g.createLinearGradient(0, 3, 0, 24); cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.5, '#f3f0ff'); cg.addColorStop(1, '#d6ccf8');
    g.fillStyle = cg; g.beginPath(); covert(); g.fill();
    g.strokeStyle = '#ab9ee6'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(29.6, 3.3); scallops(); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(6.2, 15); g.bezierCurveTo(8.8, 8.6, 16.4, 5.1, 26.4, 5.7); g.stroke();
  }
  /** The legendary flier's crown in a 40 x 28 box. Paints at any scale. */
  function paintCrown(g) {
    const shape = () => { g.beginPath(); g.moveTo(5.2, 25.2); g.lineTo(3.4, 8.4); g.lineTo(12.2, 15); g.lineTo(20, 3.6); g.lineTo(27.8, 15); g.lineTo(36.6, 8.4); g.lineTo(34.8, 25.2); g.closePath(); };
    g.lineJoin = 'round';
    shape(); g.lineWidth = 4.8; g.strokeStyle = INK; g.stroke();
    const body = g.createLinearGradient(0, 3, 0, 26); body.addColorStop(0, '#fff8c9'); body.addColorStop(0.42, '#ffd84a'); body.addColorStop(1, '#dc8f04');
    g.fillStyle = body; g.fill();
    g.save(); g.clip();
    const sh = g.createLinearGradient(3, 0, 37, 0);
    sh.addColorStop(0, 'rgba(140,70,0,0.4)'); sh.addColorStop(0.3, 'rgba(140,70,0,0)'); sh.addColorStop(0.6, 'rgba(255,255,255,0)'); sh.addColorStop(0.67, 'rgba(255,255,255,0.8)');
    sh.addColorStop(0.73, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(140,70,0,0.32)');
    g.fillStyle = sh; g.fillRect(0, 0, 40, 28);
    g.fillStyle = 'rgba(150,72,0,0.3)'; g.fillRect(0, 19.4, 40, 7);
    g.fillStyle = 'rgba(255,252,220,0.95)'; g.fillRect(0, 18.5, 40, 1.3);
    g.restore();
    const ball = (x, y, r, c0, c1, c2, lw) => {
      const gr = g.createRadialGradient(x + r * 0.3, y - r * 0.35, r * 0.05, x, y, r); gr.addColorStop(0, c0); gr.addColorStop(0.3, c1); gr.addColorStop(1, c2);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.lineWidth = lw; g.strokeStyle = INK; g.stroke();
    };
    ball(20, 22.3, 3.2, '#ffffff', '#ff5a7d', '#a80f38', 1.3); ball(11.2, 22.5, 2.4, '#ffffff', '#5cc4ff', '#145fae', 1.2); ball(28.8, 22.5, 2.4, '#ffffff', '#43e0b0', '#0f7a58', 1.2);
    for (const [x, y] of [[3.4, 8.4], [20, 3.6], [36.6, 8.4]]) ball(x, y, 2.3, '#ffffff', '#fffaf0', '#e8cf8a', 1.2);
  }
  function bigHead() { return save.settings.bigHead && P.perkUnlocked(save, 'bigHead'); }
  function buildSprites() {
    const scale = bigHead() ? 1.55 : 1;
    const px = Math.ceil(SPR * scale * view.k * view.dpr);
    for (const ch of P.CHARACTERS) {
      const im = IMG[ch.sprite]; if (!im) continue;
      // two-step downscale keeps the photo crisp instead of aliased
      let src = im;
      if (im.width > px * 2) { const mid = mk(px * 2, px * 2); const g = mid.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, mid.width, mid.height); src = mid; }
      const c = mk(px, px), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, px, px);
      SPR_CACHE[ch.id] = c;
    }
    // wing and crown, painted in their unit boxes by paintWing / paintCrown; sharper copies for the big title / game-over flier
    {
      const s = view.k * view.dpr * scale;
      const box = (w, h, k, paint) => { const c = mk(w * s * k, h * s * k), g = c.getContext('2d'); g.scale(c.width / w, c.height / h); paint(g); return c; };
      SPR_CACHE.wing = box(40, 30, 1, paintWing); SPR_CACHE.wingHi = box(40, 30, 1.8, paintWing); SPR_CACHE.wingW = 40 * scale; SPR_CACHE.wingH = 30 * scale;
      SPR_CACHE.crown = box(40, 28, 1, paintCrown); SPR_CACHE.crownHi = box(40, 28, 1.8, paintCrown); SPR_CACHE.crownW = 40 * scale; SPR_CACHE.crownH = 28 * scale;
    }
    spritesReady = true;
  }

  // ---------------------------------------------------------------- gameplay art: pipes, pickups, effect sprites
  // Painted once per layout() into offscreen canvases at screen resolution, then stamped with drawImage every frame
  // (no gradients, shadows or long paths per frame). The paint helpers work in local world units.
  const FX = { pipe: {}, pops: new Map(), tags: new Map(), ribbons: new Map(), tuftKey: '', tuftLit: [] };
  const fxTone = (h, k) => { const n = parseInt(h.slice(1, 7), 16), t = k < 0 ? 0 : 255, a = Math.abs(k), c = (v) => Math.round(v + (t - v) * a); return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255) + ')'; };
  const fxQ = () => (quality.level >= 2 ? 1 : quality.level === 1 ? 0.6 : 0.35);
  let fontsOk = false;
  const fontReady = () => fontsOk || (fontsOk = !document.fonts || document.fonts.check('20px "Lilita One"'));
  const measureCtx = () => FX.m || (FX.m = mk(1, 1).getContext('2d'));
  /** An offscreen sprite for a w x h world-unit box at screen resolution (x `over` for sprites drawn larger or rotated). */
  function bake(w, h, paint, over) {
    const s = view.k * view.dpr * (over || 1), c = mk(w * s, h * s), g = c.getContext('2d');
    g.scale(c.width / w, c.height / h); g.lineJoin = 'round'; g.lineCap = 'round';
    paint(g); c.uw = w; c.uh = h; return c;
  }

  // pipe palettes: edge, core shadow, shade, base, light, bright, specular, rim light (key light from the upper right)
  const PIPE_PAL = {
    static: ['#123d1e', '#1c5a2b', '#28773a', '#3b9a45', '#5dbd52', '#93e070', '#effee0', '#b9f597'],
    bob: ['#08323f', '#0f5267', '#167391', '#2196b9', '#3dbbdc', '#88e1f4', '#f1fdff', '#b1f2fd'],
    chomp: ['#290b40', '#441765', '#5f268c', '#7a3bac', '#9b58cd', '#c995f1', '#fcf2ff', '#e4c2fd'],
    gold: ['#6b3d00', '#975900', '#bf7d00', '#e3a20e', '#f8c52d', '#ffe07a', '#fffdf2', '#fff2ad'],
  };
  // across the pipe, left to right: reflected light, core shadow, halftone, base, light, (specular), light, rim light
  const CYL = [[0, 2], [0.045, 3], [0.1, 1], [0.22, 1], [0.36, 2], [0.5, 3], [0.6, 4], [0.67, 5], [0.76, 5], [0.84, 4], [0.92, 3], [0.955, 4], [0.975, 7], [1, 7]];
  function cyl(g, pal, x0, w) { const gr = g.createLinearGradient(x0, 0, x0 + w, 0); for (const [o, i] of CYL) gr.addColorStop(o, pal[i]); return gr; }
  function pipeShine(g, pal, x0, w, h) { // soft secondary highlight, then a crisp narrow specular band
    const soft = g.createLinearGradient(x0 + 0.46 * w, 0, x0 + 0.68 * w, 0);
    soft.addColorStop(0, 'rgba(255,255,255,0)'); soft.addColorStop(0.7, 'rgba(255,255,255,0.24)'); soft.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = soft; g.fillRect(x0 + 0.46 * w, 0, 0.22 * w, h);
    g.fillStyle = pal[6]; g.fillRect(x0 + 0.68 * w, 0, 0.045 * w, h);
    g.globalAlpha = 0.5; g.fillRect(x0 + 0.752 * w, 0, 0.014 * w, h); g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x0 + 0.04 * w, 0, 0.022 * w, h);
  }
  function rivet(g, x, y, r, pal) {
    g.fillStyle = 'rgba(12,6,34,0.38)'; g.beginPath(); g.arc(x - r * 0.25, y + r * 0.35, r * 1.1, 0, TAU); g.fill();
    g.fillStyle = pal[4]; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(x + r * 0.3, y - r * 0.35, r * 0.42, 0, TAU); g.fill();
  }
  /** Pipe body cross-section, x 0..70 (uniform along y, so it stretches to any length), ink edges included. */
  function paintPipeBody(g, pal, h) {
    const W = C.pipeWidth;
    g.fillStyle = cyl(g, pal, 0, W); g.fillRect(0, 0, W, h);
    pipeShine(g, pal, 0, W, h);
    g.fillStyle = INK; g.fillRect(-1.5, 0, 3, h); g.fillRect(W - 1.5, 0, 3, h);
  }
  /** Pipe cap: x -6..76, y 0..26. down = the top pipe's cap (mouth facing down). gums: the chomper's jaw. */
  function paintPipeCap(g, pal, down, gums) {
    const X = -6, CW = C.pipeWidth + 12, CH = 26;
    rr(g, X, 0, CW, CH, 6); g.fillStyle = cyl(g, pal, X, CW); g.fill();
    g.save(); g.clip();
    pipeShine(g, pal, X, CW, CH);
    const v = g.createLinearGradient(0, 0, 0, CH);
    if (down) { // lit rim on top; the mouth below sits in shade with a thin lit lip
      v.addColorStop(0, 'rgba(255,255,255,0.42)'); v.addColorStop(0.1, 'rgba(255,255,255,0)'); v.addColorStop(0.55, 'rgba(12,6,34,0)'); v.addColorStop(0.77, 'rgba(12,6,34,0.15)');
      v.addColorStop(0.79, 'rgba(255,255,255,0.26)'); v.addColorStop(0.85, 'rgba(12,6,34,0.1)'); v.addColorStop(1, 'rgba(12,6,34,0.36)');
    } else { // the lip's top face catches the light, a bevel line, a shaded underside
      v.addColorStop(0, 'rgba(255,255,255,0.62)'); v.addColorStop(0.17, 'rgba(255,255,255,0.2)'); v.addColorStop(0.195, 'rgba(12,6,34,0.2)'); v.addColorStop(0.3, 'rgba(12,6,34,0)');
      v.addColorStop(0.66, 'rgba(12,6,34,0)'); v.addColorStop(1, 'rgba(12,6,34,0.32)');
    }
    g.fillStyle = v; g.fillRect(X, 0, CW, CH);
    if (!down) { g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(X + 5, 1.7, CW - 10, 1.3); }
    if (gums) { // pink gums along the mouth edge, scalloped where they meet the jaw
      const gy = down ? CH - 7 : 0, gg = g.createLinearGradient(0, gy, 0, gy + 7);
      gg.addColorStop(0, '#ff9ac2'); gg.addColorStop(1, '#d93f7c');
      g.fillStyle = gg; g.beginPath();
      if (down) { g.moveTo(X, CH); g.lineTo(X, gy); for (let i = 0; i < 6; i++) g.quadraticCurveTo(X + (i + 0.5) * CW / 6, gy - 3, X + (i + 1) * CW / 6, gy); g.lineTo(X + CW, CH); }
      else { g.moveTo(X, 0); g.lineTo(X, 7); for (let i = 0; i < 6; i++) g.quadraticCurveTo(X + (i + 0.5) * CW / 6, 10, X + (i + 1) * CW / 6, 7); g.lineTo(X + CW, 0); }
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(29,20,66,0.6)'; g.lineWidth = 1.3; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(X + 4, down ? gy + 1.2 : 1.6, CW - 8, 1.1);
    } else for (const rx of [X + 7, X + CW - 7]) rivet(g, rx, down ? 11 : 15, 1.9, pal);
    g.restore();
    rr(g, X, 0, CW, CH, 6); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
  }
  /** What the cap does to the body next to it: contact shadow, and an optional riveted collar ring. y 0 = the cap edge. */
  function paintCollar(g, pal, below, ring) {
    const W = C.pipeWidth, sh = g.createLinearGradient(0, 0, 0, below ? 12 : -8);
    sh.addColorStop(0, below ? 'rgba(12,6,34,0.46)' : 'rgba(12,6,34,0.3)'); sh.addColorStop(1, 'rgba(12,6,34,0)');
    g.fillStyle = sh; g.fillRect(1.5, below ? 0 : -8, W - 3, below ? 12 : 8);
    if (!ring) return;
    const y0 = below ? 15 : -22, h = 7, dark = [pal[0], pal[0], pal[1], pal[2], pal[3], pal[4], pal[5], pal[4]];
    g.fillStyle = 'rgba(12,6,34,0.22)'; g.fillRect(1.5, y0 + h, W - 3, 2.2);
    g.fillStyle = cyl(g, dark, 0, W); g.fillRect(1.5, y0, W - 3, h);
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(1.5, y0, W - 3, 1.2);
    g.fillStyle = 'rgba(12,6,34,0.5)'; g.fillRect(1.5, y0 + h - 1.1, W - 3, 1.1);
    for (const rx of [10, 35, 60]) rivet(g, rx, y0 + h / 2, 1.5, pal);
  }
  /** Grass where a bottom pipe meets the ground: pipe-local x (0..70 is the pipe), y 0 = the ground line. */
  function paintTuft(g, v) {
    const blade = (x, h, lean, w, c) => { g.beginPath(); g.moveTo(x - w, 3); g.quadraticCurveTo(x - w * 0.3 + lean * 0.3, -h * 0.55, x + lean, -h); g.quadraticCurveTo(x + w * 0.4 + lean * 0.35, -h * 0.45, x + w, 3); g.closePath(); g.fillStyle = c; g.fill(); g.stroke(); };
    g.lineWidth = 1.3; g.strokeStyle = '#1d4a24';
    const back = '#4e9a33', mid = '#6cc443', front = '#8be060';
    if (v === 1) { // a little camp mushroom
      g.fillStyle = '#fff4dc'; g.strokeStyle = INK; g.lineWidth = 1.4; rr(g, -9.5, -6, 4, 9, 1.6); g.fill(); g.stroke();
      g.fillStyle = '#ff5d73'; g.beginPath(); g.moveTo(-14, -5.2); g.quadraticCurveTo(-7.5, -15.5, -1, -5.2); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#ffffff'; for (const [dx, dy, r] of [[-10, -8.6, 1.2], [-6, -9.6, 1], [-4, -6.8, 0.8]]) { g.beginPath(); g.arc(dx, dy, r, 0, TAU); g.fill(); }
      g.lineWidth = 1.3; g.strokeStyle = '#1d4a24';
    }
    for (const [x, h, l, w] of [[-3, 9, -3, 2.4], [4, 12, -1.5, 2.6], [11, 8, 1.5, 2.2], [59, 8, -1.5, 2.2], [66, 12, 1.5, 2.6], [73, 9, 3, 2.4]]) blade(x, h, l, w, back);
    for (const [x, h, l, w] of [[0, 7, -2, 2.4], [7, 9.5, 1, 2.4], [16, 5.5, 2, 2], [34, 4.5, -1, 2], [54, 6, -2, 2.2], [63, 9.5, -1, 2.4], [70, 7, 2, 2.4]]) blade(x, h, l, w, mid);
    for (const [x, h, l, w] of [[2.5, 5, 1, 2.2], [10, 6, -1, 2], [24, 3.5, 1, 1.8], [46, 3.8, -1, 1.8], [60, 6, 1, 2], [68, 5, -1, 2.2]]) blade(x, h, l, w, front);
    if (v === 2) { // daisies and a pebble
      g.fillStyle = '#c9b8a0'; g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath(); g.ellipse(78, 0.5, 4.2, 2.8, 0, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
      for (const [x, y] of [[-6, -9], [74, -11]]) {
        g.strokeStyle = '#2f7a35'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.6, 2); g.stroke();
        g.fillStyle = '#ffffff'; for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.beginPath(); g.ellipse(x + Math.cos(a) * 2.2, y + Math.sin(a) * 2.2, 1.6, 1, a, 0, TAU); g.fill(); }
        g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(x, y, 1.3, 0, TAU); g.fill();
      }
    }
  }
  /** Golden marshmallow in a 30 x 28 box: plump, toasted golden top with a caramel edge, glossy highlight. */
  function paintMallow(g) {
    g.translate(15, 14.2);
    const body = () => rr(g, -11.6, -10.4, 23.2, 21, 8.2);
    body(); g.lineWidth = 5.2; g.strokeStyle = INK; g.stroke();
    const sg = g.createLinearGradient(-12, 0, 12, 0); sg.addColorStop(0, '#f0bd6c'); sg.addColorStop(0.32, '#fff0c6'); sg.addColorStop(0.68, '#fff9e8'); sg.addColorStop(1, '#f7d28e');
    body(); g.fillStyle = sg; g.fill();
    g.save(); body(); g.clip();
    const bg = g.createLinearGradient(0, 2, 0, 11); bg.addColorStop(0, 'rgba(214,132,40,0)'); bg.addColorStop(1, 'rgba(214,132,40,0.42)'); g.fillStyle = bg; g.fillRect(-12, 2, 24, 9);
    g.beginPath(); g.ellipse(0, -5, 12.6, 6.6, 0, 0, TAU);
    const tg = g.createRadialGradient(2.5, -7.5, 0.5, 0, -5, 13); tg.addColorStop(0, '#ffe78f'); tg.addColorStop(0.45, '#ffc23c'); tg.addColorStop(0.8, '#e88b1d'); tg.addColorStop(1, '#b4600e');
    g.fillStyle = tg; g.fill(); g.strokeStyle = 'rgba(140,68,8,0.65)'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.ellipse(4.6, -7.6, 3.8, 1.35, -0.18, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)'; rr(g, 7, 0.5, 2.3, 6.4, 1.15); g.fill();
    g.restore();
    body(); g.lineWidth = 2.6; g.strokeStyle = INK; g.stroke();
  }
  /** Soap bubble centred on (0,0): faint body, iridescent rim, then an ink or white outline. */
  function paintBubble(g, r, rimW, ink) {
    const fill = g.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.1, 0, 0, r);
    fill.addColorStop(0, 'rgba(255,255,255,0.04)'); fill.addColorStop(0.68, 'rgba(170,230,255,0.1)'); fill.addColorStop(0.9, 'rgba(214,180,255,0.3)'); fill.addColorStop(1, 'rgba(255,255,255,0.5)');
    g.fillStyle = fill; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    const stops = [[0, '#ff8fd0'], [0.18, '#ffe27a'], [0.36, '#8ff5c4'], [0.55, '#7fd4ff'], [0.76, '#b99bff'], [1, '#ff8fd0']];
    let rim;
    if (g.createConicGradient) rim = g.createConicGradient(-0.6, 0, 0); else rim = g.createLinearGradient(-r, -r, r, r);
    stops.forEach(([o, c]) => rim.addColorStop(o, c));
    g.strokeStyle = rim; g.lineWidth = rimW; g.globalAlpha = 0.9; g.beginPath(); g.arc(0, 0, r - rimW * 0.5, 0, TAU); g.stroke(); g.globalAlpha = 1;
    if (ink) { g.strokeStyle = INK; g.lineWidth = ink; g.beginPath(); g.arc(0, 0, r + ink * 0.5, 0, TAU); g.stroke(); }
    else { g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.8; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
  }
  function paintShine(g, r) { // swirl highlight (upper left), a dot, a faint reflection (lower right)
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath(); g.arc(0, 0, r * 0.76, Math.PI * 1.04, Math.PI * 1.44); g.arc(0, 0, r * 0.6, Math.PI * 1.38, Math.PI * 1.1, true); g.closePath(); g.fill();
    g.beginPath(); g.arc(r * 0.02, -r * 0.66, r * 0.075, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = r * 0.07; g.beginPath(); g.arc(0, 0, r * 0.74, 0.25, 0.95); g.stroke();
  }
  function softPuff(g, c0, c1) { // a soft-edged cloud puff in a 32 x 32 box
    g.beginPath();
    for (const [x, y, r] of [[16, 17.5, 10.5], [9.5, 19.5, 7.5], [22.5, 19.5, 8], [13.5, 12, 7.5], [20.5, 12.5, 7]]) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); }
    const gr = g.createLinearGradient(0, 5, 0, 28); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fill();
    g.globalCompositeOperation = 'destination-in';
    const m = g.createRadialGradient(16, 16, 4, 16, 16, 16); m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.62, 'rgba(0,0,0,0.85)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = m; g.fillRect(0, 0, 32, 32); g.globalCompositeOperation = 'source-over';
  }

  function buildFxArt() {
    for (const kind of Object.keys(PIPE_PAL)) {
      const pal = PIPE_PAL[kind], chomp = kind === 'chomp';
      FX.pipe[kind] = {
        body: bake(74, 4, (g) => { g.translate(2, 0); paintPipeBody(g, pal, 4); }),
        capT: bake(86, 30, (g) => { g.translate(8, 2); paintPipeCap(g, pal, true, chomp); }),
        capB: bake(86, 30, (g) => { g.translate(8, 2); paintPipeCap(g, pal, false, chomp); }),
        colT: bake(74, 26, (g) => { g.translate(2, 26); paintCollar(g, pal, false, kind === 'static' || kind === 'gold'); }),
        colB: bake(74, 26, (g) => { g.translate(2, 0); paintCollar(g, pal, true, kind !== 'bob'); }),
        key: '', lit: {},
      };
    }
    FX.tufts = [0, 1, 2].map((v) => bake(100, 22, (g) => { g.translate(15, 16); paintTuft(g, v); }));
    FX.tuftKey = '';
    const chev = (up, lit) => bake(26, 16, (g) => {
      g.translate(13, 8); if (!up) g.scale(1, -1);
      const path = () => { g.beginPath(); g.moveTo(-8.5, 3.6); g.lineTo(0, -3.6); g.lineTo(8.5, 3.6); };
      if (lit) { g.strokeStyle = 'rgba(200,250,255,0.5)'; g.lineWidth = 11.5; path(); g.stroke(); }
      g.strokeStyle = INK; g.lineWidth = 7; path(); g.stroke();
      g.strokeStyle = lit ? '#ffffff' : '#9fdcef'; g.lineWidth = 3.4; path(); g.stroke();
    }, 1.5);
    FX.chevU = chev(true, false); FX.chevUL = chev(true, true); FX.chevD = chev(false, false); FX.chevDL = chev(false, true);
    const teeth = (down) => bake(76, 11, (g) => { // rounded teeth, at most ~7 units into the gap
      g.translate(3, down ? 1 : 10); if (!down) g.scale(1, -1);
      const xs = down ? [7.5, 26.5, 45.5, 64.5] : [17, 35, 53];
      const tooth = (cx) => { const hw = 5.4; g.moveTo(cx - hw, -2); g.lineTo(cx - hw, 0.8); g.bezierCurveTo(cx - hw, 4.8, cx - 2.6, 6.2, cx, 6.2); g.bezierCurveTo(cx + 2.6, 6.2, cx + hw, 4.8, cx + hw, 0.8); g.lineTo(cx + hw, -2); g.closePath(); };
      g.beginPath(); xs.forEach(tooth); g.lineWidth = 2.2; g.strokeStyle = INK; g.stroke();
      const tg = g.createLinearGradient(0, 0, 0, 6.2); tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, '#e2daf7'); g.fillStyle = tg; g.fill();
      g.fillStyle = 'rgba(255,255,255,0.95)'; for (const cx of xs) { g.beginPath(); g.ellipse(cx + 2.4, 1.6, 0.9, 1.8, 0, 0, TAU); g.fill(); }
    }, 2);
    FX.teethT = teeth(true); FX.teethB = teeth(false);
    FX.eye = bake(24, 24, (g) => {
      g.translate(12, 12); g.beginPath(); g.arc(0, 0, 9.3, 0, TAU);
      const gr = g.createRadialGradient(1.5, -2.5, 1, 0, 0, 9.5); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.7, '#f6f3ff'); gr.addColorStop(1, '#d9d0f5');
      g.fillStyle = gr; g.fill(); g.lineWidth = 2.5; g.strokeStyle = INK; g.stroke();
    }, 2);
    FX.pupil = bake(12, 12, (g) => { g.translate(6, 6); g.fillStyle = INK; g.beginPath(); g.arc(0, 0, 4.3, 0, TAU); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(1.4, -1.5, 1.3, 0, TAU); g.fill(); }, 2);
    FX.glint = bake(80, 110, (g) => {
      g.translate(40, 55); g.rotate(-0.62);
      const gr = g.createLinearGradient(0, -15, 0, 15); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.42, 'rgba(255,253,225,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      gr.addColorStop(0.58, 'rgba(255,253,225,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(-90, -15, 180, 30);
    }, 0.75);
    FX.sparkle = bake(24, 24, (g) => {
      g.translate(12, 12);
      const gl = g.createRadialGradient(0, 0, 0, 0, 0, 12); gl.addColorStop(0, 'rgba(255,247,200,0.75)'); gl.addColorStop(1, 'rgba(255,226,110,0)'); g.fillStyle = gl; g.fillRect(-12, -12, 24, 24);
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -11); g.quadraticCurveTo(1.2, -1.2, 11, 0); g.quadraticCurveTo(1.2, 1.2, 0, 11); g.quadraticCurveTo(-1.2, 1.2, -11, 0); g.quadraticCurveTo(-1.2, -1.2, 0, -11); g.fill();
    }, 1.5);
    FX.spark = bake(16, 16, (g) => { const gr = g.createRadialGradient(8, 8, 0, 8, 8, 8); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,246,176,0.9)'); gr.addColorStop(1, 'rgba(255,220,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, 16, 16); });
    const starSpr = (c1, c2) => bake(26, 26, (g) => {
      star5(g, 13, 14, 10.5, 0); g.lineWidth = 3.4; g.strokeStyle = INK; g.stroke();
      const gr = g.createLinearGradient(0, 3, 0, 24); gr.addColorStop(0, c1); gr.addColorStop(1, c2); g.fillStyle = gr; g.fill();
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.ellipse(15.6, 10.6, 1.5, 2.6, 0.6, 0, TAU); g.fill();
    }, 1.5);
    FX.star = starSpr('#fff7c2', '#ffbe1a'); FX.starPink = starSpr('#ffe3f2', '#ff6db2');
    FX.puff = bake(32, 32, (g) => softPuff(g, '#ffffff', '#e4e0f4'));
    FX.dust = bake(32, 32, (g) => softPuff(g, '#fbe9cc', '#d8b182'));
    FX.feather = bake(26, 12, (g) => {
      g.translate(13, 6);
      g.beginPath(); g.moveTo(-11.5, 0.5); g.bezierCurveTo(-6, -5.4, 6, -5.6, 11.5, -0.4); g.bezierCurveTo(6, 4.8, -6, 5, -11.5, 0.5); g.closePath();
      g.lineWidth = 2.2; g.strokeStyle = INK; g.stroke();
      const gr = g.createLinearGradient(0, -5, 0, 5); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#f1ecff'); gr.addColorStop(1, '#c6b9f1'); g.fillStyle = gr; g.fill();
      g.strokeStyle = '#a394dc'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(-12.5, 0.6); g.quadraticCurveTo(0, -0.6, 10.5, -0.3); g.stroke();
    }, 1.5);
    FX.shards = [['#ffd6f2', '#8fdcff'], ['#fff4b8', '#a0ffd4'], ['#e6d4ff', '#8fd8ff']].map(([a, b], i) => bake(16, 16, (g) => {
      g.translate(8, 8); g.beginPath();
      [[[0, -6.5], [5, 4.5], [-4.5, 3.5]], [[-1, -6], [5.5, -1], [1, 6], [-5, 1.5]], [[0, -6], [4.5, 5.5], [-1, 3], [-5, 4.5]]][i].forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath(); const gr = g.createLinearGradient(-5, -6, 5, 6); gr.addColorStop(0, a); gr.addColorStop(1, b);
      g.globalAlpha = 0.9; g.fillStyle = gr; g.fill(); g.globalAlpha = 1; g.strokeStyle = '#ffffff'; g.lineWidth = 1.3; g.stroke();
    }, 1.5));
    FX.impact = bake(80, 80, (g) => { // comic crash burst
      g.translate(40, 40);
      const burstPath = (R, r) => { g.beginPath(); for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU - Math.PI / 2, rad = i % 2 ? r : R * (0.74 + 0.26 * (((i * 7) % 11) / 10)); g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); } g.closePath(); };
      burstPath(37, 21); g.fillStyle = '#ffffff'; g.fill(); g.lineWidth = 3.2; g.strokeStyle = INK; g.stroke();
      burstPath(23, 13); g.fillStyle = '#fff1a1'; g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.fill();
    });
    FX.streak = bake(6, 44, (g) => { const gr = g.createLinearGradient(0, 0, 0, 44); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.72, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(3, 0); g.lineTo(4.3, 34); g.lineTo(3, 44); g.lineTo(1.7, 34); g.closePath(); g.fill(); });
    const swoosh = (flip) => bake(48, 18, (g) => {
      g.translate(24, 9); if (flip) g.scale(1, -1);
      g.beginPath(); g.moveTo(-22, 5); g.quadraticCurveTo(0, -9, 22, -3); g.quadraticCurveTo(0, -2.5, -22, 5); g.closePath();
      g.lineWidth = 2.4; g.strokeStyle = 'rgba(29,20,66,0.75)'; g.stroke(); g.fillStyle = '#ffffff'; g.fill();
    }, 1.25);
    FX.swooshU = swoosh(false); FX.swooshD = swoosh(true);
    FX.bub = bake(16, 16, (g) => {
      g.translate(8, 8); g.fillStyle = 'rgba(200,240,255,0.16)'; g.beginPath(); g.arc(0, 0, 6.2, 0, TAU); g.fill();
      g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.stroke();
      g.strokeStyle = 'rgba(255,150,215,0.8)'; g.lineWidth = 1.1; g.beginPath(); g.arc(0, 0, 5, 0.2, 1.4); g.stroke();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-2.3, -2.6, 1.5, 0, TAU); g.fill();
    }, 1.5);
    FX.note = bake(18, 22, (g) => {
      g.translate(5.5, 16.5);
      const shape = () => { g.beginPath(); g.ellipse(0, 0, 4.4, 3.2, -0.4, 0, TAU); g.rect(2.6, -14, 1.9, 13.4); g.moveTo(4.5, -14); g.quadraticCurveTo(10.5, -11.5, 9, -5.5); g.quadraticCurveTo(8.6, -9.4, 4.5, -10); g.closePath(); };
      shape(); g.lineWidth = 2.6; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#2ea37a'; g.fill();
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(-1.2, -1, 1.4, 0.8, -0.4, 0, TAU); g.fill();
    }, 1.5);
    FX.flake = bake(16, 16, (g) => {
      g.translate(8, 8);
      const arms = (w, c, br) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, cx = Math.cos(a), sy = Math.sin(a); g.moveTo(0, 0); g.lineTo(cx * 6.5, sy * 6.5); if (br) { const bx = cx * 4, by = sy * 4; g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + 0.8) * 2, by + Math.sin(a + 0.8) * 2); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a - 0.8) * 2, by + Math.sin(a - 0.8) * 2); } } g.stroke(); };
      arms(3.2, 'rgba(140,200,255,0.45)', false); arms(1.3, '#ffffff', true);
    }, 1.5);
    FX.leaves = ['#e8743b', '#f2b134', '#c0392b', '#7fae3e'].map((c) => bake(16, 10, (g) => {
      g.translate(8, 5); g.beginPath(); g.moveTo(-7, 0); g.quadraticCurveTo(0, -5.6, 7, 0); g.quadraticCurveTo(0, 5.6, -7, 0); g.closePath();
      g.lineWidth = 1.6; g.strokeStyle = INK; g.stroke(); g.fillStyle = c; g.fill();
      g.strokeStyle = fxTone(c, -0.35); g.lineWidth = 0.8; g.beginPath(); g.moveTo(-6, 0); g.lineTo(6, 0); g.stroke();
    }, 1.5));
    FX.golf = bake(12, 12, (g) => {
      g.translate(6, 6); const gr = g.createRadialGradient(1.2, -1.4, 0.5, 0, 0, 4.8); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#d9e0ef');
      g.beginPath(); g.arc(0, 0, 4.6, 0, TAU); g.fillStyle = gr; g.fill(); g.lineWidth = 1.4; g.strokeStyle = INK; g.stroke();
      g.fillStyle = '#b4bdd6'; for (const [dx, dy] of [[-1.6, -1], [1.3, -0.3], [-0.2, 1.7], [-2, 1.4], [2, 1.9]]) { g.beginPath(); g.arc(dx, dy, 0.6, 0, TAU); g.fill(); }
    }, 2);
    FX.shadow = bake(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(29,20,66,0.9)'); gr.addColorStop(0.45, 'rgba(29,20,66,0.55)'); gr.addColorStop(1, 'rgba(29,20,66,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }, 0.5);
    FX.rainbow = bake(6, 26, (g) => { ['#ff5d73', '#ff9f1c', '#ffd23f', '#2ed3a0', '#3fb4ff', '#7a5cff'].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, 1 + i * 4, 6, 4); }); });
    FX.glowWarm = bake(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,228,125,0.9)'); gr.addColorStop(0.35, 'rgba(255,202,72,0.42)'); gr.addColorStop(1, 'rgba(255,170,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }, 0.6);
    FX.mallow = bake(30, 28, paintMallow, 2);
    FX.bubble = bake(36, 36, (g) => { g.translate(18, 18); paintBubble(g, 14, 2.6, 2.2); }, 2);
    FX.bubbleShine = bake(36, 36, (g) => { g.translate(18, 18); paintShine(g, 14); }, 2);
    for (const [n, r] of [['shield', 40], ['shieldL', 54]]) {
      FX[n] = bake(2 * r + 6, 2 * r + 6, (g) => { g.translate(r + 3, r + 3); paintBubble(g, r, 3.2, 0); });
      FX[n + 'Shine'] = bake(2 * r + 6, 2 * r + 6, (g) => { g.translate(r + 3, r + 3); paintShine(g, r); });
    }
    FX.pops.clear(); FX.tags.clear(); FX.ribbons.clear();
  }

  // gameplay objects under the current light: the evening tint, and a cool moonlight rim on the right edge at night
  function fxLight() {
    const tint = todS.tintA > 0.01 && skyCache.tint2 ? skyCache.tint2 : '';
    const rim = Math.round(clamp((todS.stars - 0.15) / 0.6, 0, 1) * 10) / 10;
    return { key: tint + '|' + rim, tint, rim };
  }
  function relight(src, dst, lt, rimX) {
    const c = dst || mk(src.width, src.height); c.uw = src.uw; c.uh = src.uh;
    const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'copy'; g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-atop';
    if (lt.tint) { g.fillStyle = lt.tint; g.fillRect(0, 0, c.width, c.height); }
    if (lt.rim && rimX) {
      const k = c.width / src.uw, gr = g.createLinearGradient(rimX[0] * k, 0, rimX[1] * k, 0);
      gr.addColorStop(0, 'rgba(150,200,255,0)'); gr.addColorStop(1, 'rgba(178,220,255,' + (0.62 * lt.rim) + ')');
      g.fillStyle = gr; g.fillRect(rimX[0] * k, 0, (rimX[1] - rimX[0]) * k, c.height);
    }
    g.globalCompositeOperation = 'source-over';
    return c;
  }
  function pipeArt(kind) {
    const A = FX.pipe[kind], lt = fxLight();
    if (!lt.tint && !lt.rim) return A;
    if (A.key !== lt.key) {
      A.key = lt.key;
      for (const n of ['body', 'capT', 'capB', 'colT', 'colB']) A.lit[n] = relight(A[n], A.lit[n], lt, n === 'capT' || n === 'capB' ? [76, 82.5] : [64, 70.5]);
    }
    return A.lit;
  }
  function tuftArt(i) {
    const lt = fxLight();
    if (!lt.tint) return FX.tufts[i];
    if (FX.tuftKey !== lt.tint) { FX.tuftKey = lt.tint; FX.tufts.forEach((c, j) => (FX.tuftLit[j] = relight(c, FX.tuftLit[j], { tint: lt.tint, rim: 0 }, null))); }
    return FX.tuftLit[i];
  }
  /** Milestone ribbon with its number, stitched like a camp patch (made once per number). */
  function ribbonSprite(n) {
    const key = (fontReady() ? 'F' : 'f') + n;
    let c = FX.ribbons.get(key); if (c) return c;
    c = bake(96, 40, (g) => {
      g.translate(13, 7);
      const tail = () => { g.beginPath(); g.moveTo(1, 5); g.lineTo(-10, 8); g.lineTo(-6.5, 15.5); g.lineTo(-11, 24); g.lineTo(2, 21); g.closePath(); };
      for (const side of [0, 1]) {
        g.save(); if (side) { g.translate(70, 0); g.scale(-1, 1); }
        tail(); g.fillStyle = '#c42a43'; g.fill(); g.lineWidth = 2.6; g.strokeStyle = INK; g.stroke();
        g.restore();
      }
      const band = () => { g.beginPath(); g.moveTo(-3, 1); g.quadraticCurveTo(35, 6.5, 73, 1); g.lineTo(73, 23); g.quadraticCurveTo(35, 28.5, -3, 23); g.closePath(); };
      band(); const gr = g.createLinearGradient(0, 2, 0, 27); gr.addColorStop(0, '#ff8396'); gr.addColorStop(0.45, '#ff4d66'); gr.addColorStop(1, '#c2223c');
      g.fillStyle = gr; g.fill(); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
      g.save(); band(); g.clip();
      g.setLineDash([2.4, 2.2]); g.strokeStyle = 'rgba(255,240,240,0.85)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(-3, 4); g.quadraticCurveTo(35, 9.5, 73, 4); g.moveTo(-3, 20); g.quadraticCurveTo(35, 25.5, 73, 20); g.stroke(); g.setLineDash([]);
      g.restore();
      g.font = '19px "Lilita One","Arial Rounded MT Bold",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 4; g.strokeStyle = INK; g.strokeText(String(n), 35, 13.6); g.fillStyle = '#ffffff'; g.fillText(String(n), 35, 13.6);
    });
    FX.ribbons.set(key, c); return c;
  }
  /** Score popup text as a sprite: soft ink drop shadow, ink outline, gradient fill. Drawn up to 1.15x (the pop). */
  function popSprite(text, color, size) {
    const key = (fontReady() ? 'F' : 'f') + text + '|' + color + '|' + size;
    let c = FX.pops.get(key); if (c) return c;
    const OV = 1.15, fs = size * OV, lw = Math.max(4, size * 0.24) * OV, dy = Math.max(2, size * 0.09) * OV;
    const font = fs + 'px "Lilita One","Arial Rounded MT Bold",sans-serif', m = measureCtx(); m.font = font;
    const w = m.measureText(text).width + lw + 8, h = fs * 1.25 + lw + dy;
    c = bake(w, h, (g) => {
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      const cx = w / 2, cy = (h - dy) / 2;
      g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = lw;
      g.globalAlpha = 0.5; g.strokeText(text, cx, cy + dy); g.fillText(text, cx, cy + dy); g.globalAlpha = 1;
      g.strokeText(text, cx, cy);
      const gr = g.createLinearGradient(0, cy - fs * 0.42, 0, cy + fs * 0.42);
      gr.addColorStop(0, fxTone(color, 0.6)); gr.addColorStop(0.55, color); gr.addColorStop(1, fxTone(color, -0.1));
      g.fillStyle = gr; g.fillText(text, cx, cy);
    });
    c.ov = OV;
    if (FX.pops.size > 60) FX.pops.clear();
    FX.pops.set(key, c); return c;
  }
  /** Name-tag pill for race opponents and the Daily ghost. kind: 'me' (gold), 'ghost' (lavender), else ink. */
  function tagSprite(text, kind) {
    const key = (fontReady() ? 'F' : 'f') + kind + '|' + text;
    let c = FX.tags.get(key); if (c) return c;
    const font = '13px "Lilita One","Arial Rounded MT Bold",sans-serif', m = measureCtx(); m.font = font;
    const w = Math.ceil(m.measureText(text).width + 18), h = 19;
    c = bake(w + 4, h + 6, (g) => {
      g.translate(2, 2);
      g.fillStyle = 'rgba(29,20,66,0.3)'; rr(g, 0, 2.5, w, h, h / 2); g.fill();
      g.fillStyle = kind === 'me' ? '#ffd23f' : kind === 'ghost' ? 'rgba(122,92,255,0.88)' : 'rgba(29,20,66,0.84)'; rr(g, 0, 0, w, h, h / 2); g.fill();
      g.strokeStyle = kind === 'me' ? INK : 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5; g.stroke();
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = kind === 'me' ? INK : '#ffffff'; g.fillText(text, w / 2, h / 2 + 1);
    }, 1.5);
    if (FX.tags.size > 40) FX.tags.clear();
    FX.tags.set(key, c); return c;
  }
  function drawTag(text, x, y, kind, alpha) {
    if (!save.settings.popText) return;
    const c = tagSprite(text, kind), hw = c.uw / 2;
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.drawImage(c, clamp(x, hw + 4, C.width - hw - 4) - hw, y - c.uh / 2, c.uw, c.uh);
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- particles
  // Pooled; most are pre-rendered sprites (FX) stamped with one transform each. layer 1 = under the fliers.
  const parts = [], pool = [];
  let maxParts = 320;
  function part(type, x, y, o) {
    if (parts.length >= maxParts) return null;
    const p = pool.pop() || {};
    p.type = type; p.x = x; p.y = y; p.vx = o.vx || 0; p.vy = o.vy || 0; p.g = o.g || 0; p.drag = o.drag || 1;
    p.life = p.max = o.life || 40; p.size = o.size || 4; p.grow = o.grow || 0; p.color = o.color || '#fff';
    p.rot = o.rot || 0; p.vr = o.vr || 0; p.scroll = o.scroll || 0; p.alpha = o.alpha === undefined ? 1 : o.alpha;
    p.img = o.img || null; p.asp = o.asp || 0; p.layer = o.layer || 0; p.sway = o.sway || 0; p.c2 = o.c2 || ''; p.lw = o.lw || 0;
    parts.push(p); return p;
  }
  const CONF = ['#ff5d73', '#ffd23f', '#2ed3a0', '#3fb4ff', '#7a5cff', '#ff8a1f', '#ffffff'];
  const CONF_BACK = ['#c93a50', '#d9a714', '#1c9c76', '#2486c6', '#5838d6', '#c9620e', '#d6d0f0'];
  function burst(x, y, n, kind, spread) {
    const sp = spread || 4;
    n = Math.max(1, Math.round(n * fxQ()));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = rand(0.4, 1) * sp;
      if (kind === 'confetti') part('confetti', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, g: 0.12, drag: 0.98, life: rand(50, 90), size: rand(4, 7), color: CONF[i % CONF.length], c2: CONF_BACK[i % CONF.length], rot: rand(0, TAU), vr: rand(-0.3, 0.3) });
      else if (kind === 'spark') part('spark', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.92, life: rand(18, 30), size: rand(2, 4) });
      else if (kind === 'sparkle') part('sparkle', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.9, life: rand(20, 34), size: rand(9, 15), rot: rand(-0.3, 0.3) });
      else if (kind === 'star') part('star', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.93, life: rand(25, 40), size: rand(5, 9), rot: rand(0, TAU), vr: rand(-0.2, 0.2) });
      else if (kind === 'feather') part('img', x, y, { img: FX.feather, asp: 0.46, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, g: 0.05, drag: 0.96, life: rand(60, 100), size: rand(6, 9), rot: rand(0, TAU), vr: rand(-0.2, 0.2), sway: 0.06 });
      else if (kind === 'shard') part('img', x, y, { img: FX.shards[i % 3], vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.15, drag: 0.97, life: rand(30, 50), size: rand(4, 7), rot: rand(0, TAU), vr: rand(-0.4, 0.4) });
      else part('puff', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.9, life: rand(20, 32), size: rand(5, 9), grow: 0.4, alpha: 0.8 });
    }
  }
  /** Dust kicked up along the ground. */
  function dust(x, y, n, power) {
    n = Math.max(2, Math.round(n * fxQ()));
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1;
      part('dust', x + dir * rand(2, 14), y - rand(0, 5), { vx: dir * rand(0.6, 3) * power, vy: -rand(0.2, 1.4) * power, drag: 0.9, life: rand(26, 42), size: rand(4, 7) * power, grow: 0.22, alpha: 0.95 });
    }
  }
  /** A ring of light at the gap you just flew through (golden and bigger on a Perfect). */
  function passRing(pp, perfect) {
    if (!pp || quality.level === 0) return;
    const cx = pp.x + C.pipeWidth / 2, h = pp.g * 0.5;
    const r = part('ring', cx, pp.gy, { life: perfect ? 22 : 15, size: pp.g * (perfect ? 0.24 : 0.2), grow: perfect ? 3.2 : 2.4, color: perfect ? '#ffd23f' : '#ffffff', alpha: perfect ? 1 : 0.7, scroll: 1, layer: 1, asp: 0.72, lw: perfect ? 3.4 : 2.4 });
    for (const ly of [pp.gy - h + 5, pp.gy + h - 5]) part('sparkle', cx + rand(-8, 8), ly, { life: 16, size: perfect ? 17 : 12, scroll: 1, rot: rand(-0.3, 0.3) });
    if (r && perfect) {
      part('glow', cx, pp.gy, { life: 16, size: 70, alpha: 0.8, scroll: 1, layer: 1 });
      for (let i = 0; i < 8 * fxQ(); i++) { const a = (i / 8) * TAU; part('sparkle', cx + Math.cos(a) * h * 0.18, pp.gy + Math.sin(a) * h * 0.6, { vx: Math.cos(a) * 2.2 - 1, vy: Math.sin(a) * 2.6, drag: 0.9, life: rand(20, 30), size: rand(10, 15) }); }
    }
  }
  /** Comic crash burst (drawn behind the flier). */
  function impactAt(x, y, big) { part('impact', x, y, { life: 20, size: big ? 92 : 86, rot: rand(0, TAU), layer: 1 }); }
  // bubble shield wobble (a damped spring kicked by flaps)
  const SHW = { a: 0, v: 0 };

  function updateParts(f, scroll) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vx *= Math.pow(p.drag, f); p.vy *= Math.pow(p.drag, f); p.vy += p.g * f;
      p.x += (p.vx - p.scroll * scroll) * f; p.y += p.vy * f; p.rot += p.vr * f; p.size += p.grow * f;
      if (p.type === 'confetti') p.vx += Math.sin(p.life * 0.2) * 0.05 * f;
      else if (p.sway) p.vx += Math.sin(p.life * 0.13 + p.size) * p.sway * f;
      p.life -= f;
      if (p.life <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); p.img = null; pool.push(p); }
    }
  }
  function star5(g, x, y, r, rot) {
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = rot + (i * Math.PI) / 5 - Math.PI / 2, rr2 = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
    g.closePath();
  }
  function drawParts(layer = 0) {
    if (!parts.length) return;
    const m = ctx.getTransform(), K = m.a, OX = m.e, OY = m.f;
    let tf = false;
    const base = () => { if (tf) { ctx.setTransform(K, 0, 0, K, OX, OY); tf = false; } };
    const turn = (img, x, y, w, h, r) => { const c = Math.cos(r) * K, sn = Math.sin(r) * K; ctx.setTransform(c, sn, -sn, c, OX + x * K, OY + y * K); tf = true; ctx.drawImage(img, -w / 2, -h / 2, w, h); };
    for (const p of parts) {
      if (p.layer !== layer) continue;
      const t = p.life / p.max;
      ctx.globalAlpha = p.alpha * Math.min(1, t * 2.2);
      switch (p.type) {
        case 'confetti': { const c = Math.cos(p.rot) * K, sn = Math.sin(p.rot) * K, fl = Math.cos(p.life * 0.3 + p.size * 3); ctx.setTransform(c, sn, -sn * fl, c * fl, OX + p.x * K, OY + p.y * K); tf = true; ctx.fillStyle = fl >= 0 ? p.color : p.c2 || p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); break; }
        case 'spark': { base(); const d = (p.size * t + 0.8) * 2.8; ctx.drawImage(FX.spark, p.x - d / 2, p.y - d / 2, d, d); break; }
        case 'sparkle': { const k = Math.sin(Math.min(1, (1 - t) * 1.5 + 0.12) * Math.PI), d = p.size * (0.35 + 0.75 * k); ctx.globalAlpha = p.alpha * Math.min(1, t * 3); turn(FX.sparkle, p.x, p.y, d, d, p.rot); break; }
        case 'star': { const d = p.size * (0.5 + t * 0.5) * 2.5; turn(p.img || FX.star, p.x, p.y, d, d, p.rot); break; }
        case 'img': { const w = p.size * 2; turn(p.img, p.x, p.y, w, p.asp ? w * p.asp : w, p.rot); break; }
        case 'puff': case 'dust': { base(); const d = p.size * 2.4; ctx.drawImage(p.type === 'dust' ? FX.dust : FX.puff, p.x - d / 2, p.y - d / 2, d, d); break; }
        case 'glow': { base(); ctx.globalAlpha = p.alpha * t; const d = p.size * (1.3 - 0.3 * t); ctx.drawImage(FX.glowWarm, p.x - d / 2, p.y - d / 2, d, d); break; }
        case 'ring': {
          base(); const a = p.alpha * t;
          ctx.strokeStyle = p.color; ctx.beginPath(); ctx.ellipse(p.x, p.y, Math.max(1, p.size * p.asp), Math.max(1, p.size), 0, 0, TAU);
          ctx.globalAlpha = a * 0.3; ctx.lineWidth = p.lw * 2.8; ctx.stroke();
          ctx.globalAlpha = a; ctx.lineWidth = p.lw * (0.5 + 0.5 * t); ctx.stroke(); break;
        }
        case 'impact': { const age = p.max - p.life, d = p.size * (age < 2 ? 0.9 + age * 0.1 : 1.1 + (age - 2) * 0.01); ctx.globalAlpha = Math.min(1, t * 2.5); turn(FX.impact, p.x, p.y, d, d, p.rot); break; }
        case 'streak': ctx.globalAlpha = p.alpha * t; turn(FX.streak, p.x, p.y, 4, p.size, p.rot); break;
        case 'swoosh': { base(); ctx.globalAlpha = p.alpha * Math.min(1, t * 1.8); const w = 44 * (1.15 - 0.3 * t); ctx.drawImage(p.img, p.x - w / 2, p.y - 8, w, 16.5); break; }
        case 'zzz': base(); ctx.font = `${Math.round(p.size)}px "Lilita One", sans-serif`; ctx.fillStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.strokeText('z', p.x, p.y); ctx.fillText('z', p.x, p.y); break;
        case 'firefly': base(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= 0.5 + 0.5 * Math.sin(p.life * 0.15 + p.rot); ctx.drawImage(L.glow, p.x - 10, p.y - 10, 20, 20); ctx.globalCompositeOperation = 'source-over'; break;
        default: base(); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
      }
    }
    if (tf) ctx.setTransform(K, 0, 0, K, OX, OY);
    ctx.globalAlpha = 1;
  }

  // floating text popups in world space (pre-rendered text sprites)
  const pops = [];
  function popup(text, x, y, o = {}) {
    if (!save.settings.popText) return; // "Text while flying" switched off (pause menu or Settings)
    if (o.key) for (let i = pops.length - 1; i >= 0; i--) if (pops[i].key === o.key) pops.splice(i, 1);
    if (pops.length > 6) pops.shift();
    pops.push({ key: o.key, text, x, y, life: o.life || 55, max: o.life || 55, size: o.size || 26, color: o.color || '#fff', vy: o.vy === undefined ? -0.9 : o.vy });
  }
  function drawPops(f) {
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i]; p.life -= f; p.y += p.vy * f;
      if (p.life <= 0) { pops.splice(i, 1); continue; }
      const t = 1 - p.life / p.max, sc = t < 0.15 ? 0.6 + (t / 0.15) * 0.55 : t < 0.25 ? 1.15 - ((t - 0.15) / 0.1) * 0.15 : 1;
      const c = popSprite(p.text, p.color, p.size), w = (c.uw / c.ov) * sc, h = (c.uh / c.ov) * sc;
      ctx.globalAlpha = Math.min(1, p.life / 14);
      ctx.drawImage(c, p.x - w / 2, p.y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
    drawMallowFlights(f);
  }

  // a collected marshmallow flies along a curve into the bank chip in the HUD, which then counts it
  const mallowFlights = [];
  function flyMallow(x, y) {
    if (save.settings.reducedMotion || screens.hud.hidden) return false;
    const icon = hud.mallowChip.querySelector('.mi') || hud.mallowChip, r = icon.getBoundingClientRect();
    if (!r.width) return false;
    const sr = stage.getBoundingClientRect();
    mallowFlights.push({ run: s, x0: x, y0: y, tx: (r.left + r.width / 2 - sr.left) / view.k, ty: toWorldY(r.top + r.height / 2 - sr.top), t: 0, dur: 36 });
    return true;
  }
  function drawMallowFlights(f) {
    for (let i = mallowFlights.length - 1; i >= 0; i--) {
      const m = mallowFlights[i];
      if (m.run !== s) { mallowFlights.splice(i, 1); continue; }
      m.t += f;
      const k = Math.min(1, m.t / m.dur), e = k * k * (2 - k) * 0.35 + k * k * 0.65, u = 1 - e;
      const cx = m.x0 + 46, cy = Math.min(m.y0, m.ty) - 40;
      const x = u * u * m.x0 + 2 * u * e * cx + e * e * m.tx, y = u * u * m.y0 + 2 * u * e * cy + e * e * m.ty;
      const sc = k < 0.12 ? 1 + (k / 0.12) * 0.3 : 1.3 - ((k - 0.12) / 0.88) * 0.78;
      if (quality.level > 0 && k < 0.92 && Math.random() < 0.45 * f) part('sparkle', x + rand(-5, 5), y + rand(-5, 5), { life: rand(14, 22), size: rand(7, 11), drag: 0.9 });
      ctx.save(); ctx.translate(x, y); ctx.rotate(k * 5.5); ctx.drawImage(FX.mallow, -13 * sc, -12 * sc, 26 * sc, 24 * sc); ctx.restore();
      if (k >= 1) {
        mallowFlights.splice(i, 1);
        if (hudMallows >= 0) { hudMallows = s.mallows - 1; hudUpdate(); }
        for (let j = 0; j < 6 * fxQ(); j++) { const a = (j / 6) * TAU; part('sparkle', m.tx + Math.cos(a) * 10, m.ty + Math.sin(a) * 8, { vx: Math.cos(a) * 1.8, vy: Math.sin(a) * 1.8, drag: 0.88, life: rand(14, 22), size: rand(8, 12) }); }
      }
    }
  }

  // overlay confetti (above the UI, screen pixels): two-tone paper that flips as it tumbles, plus dots and streamers
  const fxParts = [];
  let fxDirty = false;
  function fxPiece(x, y, vx, vy, i, life) {
    const sh = i % 6 === 0 ? 1 : i % 9 === 4 ? 2 : 0;
    return { x, y, vx, vy, rot: rand(0, TAU), vr: rand(-0.3, 0.3), w: sh === 2 ? rand(3, 4) : rand(6, 11), h: sh === 2 ? rand(13, 18) : sh === 1 ? 0 : rand(3, 6), r: rand(2.6, 4), sh, c: CONF[i % CONF.length], c2: CONF_BACK[i % CONF.length], life, wob: rand(0, TAU) };
  }
  function fxConfetti(n, x, y, power) {
    const W = view.W, H = view.H;
    x = x === undefined ? W / 2 : x; y = y === undefined ? H * 0.42 : y;
    const pw = power || 1;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + rand(-1.25, 1.25), v = rand(5, 15) * pw;
      fxParts.push(fxPiece(x, y, Math.cos(a) * v, Math.sin(a) * v, i, rand(90, 150)));
    }
  }
  function fxRain(n) { for (let i = 0; i < n; i++) fxParts.push(fxPiece(rand(0, view.W), rand(-view.H * 0.5, -10), rand(-1, 1), rand(2, 5), i, rand(140, 220))); }
  function drawFx(f) {
    if (!fxParts.length) { if (fxDirty) { fx.setTransform(1, 0, 0, 1, 0, 0); fx.clearRect(0, 0, fxc.width, fxc.height); fxDirty = false; fxc.hidden = true; } return; }
    if (fxc.hidden) fxc.hidden = false;
    const d = view.dpr;
    fx.setTransform(d, 0, 0, d, 0, 0);
    fx.clearRect(0, 0, view.W, view.H);
    for (let i = fxParts.length - 1; i >= 0; i--) {
      const p = fxParts[i];
      p.vx *= Math.pow(0.985, f); p.vy = p.vy * Math.pow(0.985, f) + 0.22 * f; p.x += (p.vx + Math.sin((p.wob += 0.1 * f)) * 0.8) * f; p.y += p.vy * f; p.rot += p.vr * f; p.life -= f;
      if (p.life <= 0 || p.y > view.H + 20) { fxParts.splice(i, 1); continue; }
      const fl = Math.cos(p.wob * 1.3), c = Math.cos(p.rot) * d, sn = Math.sin(p.rot) * d;
      fx.globalAlpha = Math.min(1, p.life / 30); fx.fillStyle = fl >= 0 ? p.c : p.c2;
      if (p.sh === 1) { fx.setTransform(d, 0, 0, d, p.x * d, p.y * d); fx.beginPath(); fx.arc(0, 0, p.r * (0.55 + 0.45 * Math.abs(fl)), 0, TAU); fx.fill(); }
      else { fx.setTransform(c, sn, -sn * fl, c * fl, p.x * d, p.y * d); fx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
    }
    fx.globalAlpha = 1;
    fxDirty = true;
  }

  // ---------------------------------------------------------------- world look: time of day
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const TOD = [
    { zen: '#2a84f4', mid: '#60b9ff', hor: '#cdeeff', lake: '#a8ddff', lake2: '#3d97dc', shine: '#ffffff', tint: '#000000', tintA: 0, sun: 1, stars: 0 },
    { zen: '#2e2b7c', mid: '#b5598c', hor: '#ffb067', lake: '#f4a892', lake2: '#6a4d92', shine: '#ffe0b0', tint: '#ff6a3d', tintA: 0.2, sun: 1, stars: 0.1 },
    { zen: '#040620', mid: '#0f1850', hor: '#283a7c', lake: '#25376f', lake2: '#0d1642', shine: '#c9d4ff', tint: '#0b1446', tintA: 0.5, sun: 0, stars: 1 },
    { zen: '#4b5dc1', mid: '#b98ad0', hor: '#ffcfb4', lake: '#f5c6d3', lake2: '#8c78be', shine: '#fff2ee', tint: '#ff7fa0', tintA: 0.14, sun: 0.95, stars: 0.3 },
  ].map((k, i) => Object.assign({ i }, k, { _zen: hex(k.zen), _mid: hex(k.mid), _hor: hex(k.hor), _tint: hex(k.tint), _lake: hex(k.lake), _lake2: hex(k.lake2), _shine: hex(k.shine) }));
  const mixc = (a, b, t, al) => `rgba(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))},${al === undefined ? 1 : al})`;
  function todState(tod) {
    const i = Math.floor(tod) % 4, j = (i + 1) % 4, fr = tod - Math.floor(tod), t = smooth(clamp((fr - 0.62) / 0.38, 0, 1));
    const a = TOD[i], b = TOD[j];
    return { t, a, b, sun: lerp(a.sun, b.sun, t), stars: lerp(a.stars, b.stars, t), tintA: lerp(a.tintA, b.tintA, t), night: lerp(a.stars, b.stars, t) > 0.6, phase: t > 0.5 ? j : i };
  }
  function clockTod() {
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
    if (h >= 6.5 && h < 17.5) return 0.1;
    if (h >= 17.5 && h < 19.75) return 1.1;
    if (h >= 19.75 || h < 5.25) return 2.1;
    return 3.1;
  }

  // ---------------------------------------------------------------- game state
  let mode = 'boot';             // boot | title | ready | play | dying | over | paused | countdown
  let s = E.create(1);           // current simulation
  let runMode = 'classic', runDate = '', ghost = null, ghostTicks = [], ghostK = 0, ghostDeadAt = -1;
  let char = P.CHAR_BY_ID[save.selected] || P.CHARACTERS[0];
  let acc = 0, last = 0, timeScale = 1, autopilot = false, pending = false;
  // The world steps 60 times a second; frames land in between (90/120 Hz screens, uneven timing). Everything that
  // scrolls is drawn the same fraction of a step behind the newest state, so pipes, ground and background glide together.
  let viewShift = 0, bgView = 0, frameF = 1;
  const ease = (k) => 1 - Math.pow(1 - k, frameF); // a per-60Hz-frame smoothing factor, the same at any frame rate
  let bgDist = 0, baseTod = clockTod(), tod = baseTod, todS = todState(tod);
  let runInfo = null, lastRun = null, shieldSaves = 0, beatGhost = false, bestToastDone = false, prevScore = 0, lastMilestone = 0;
  let overAt = 0, stateAt = 0, idleSince = now(), pokeCount = 0, hitStop = 0;
  const fxState = { shake: 0, flash: 0, flashColor: '#fff', zoom: 0 };
  const P1 = { x: 210, y: 300, dispX: 210, dispY: 300, scale: 1.6, rot: 0, sx: 1, sy: 1, wing: 0, wingV: 0, blink: 0, bob: 0, react: null, speech: null };
  const death = { y: 0, vy: 0, rot: 0, vr: 0, landed: false, t: 0, whistled: false, boinged: false };
  const overAnchor = { y: 160, scale: 1.3 };
  const backOut = (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
  const trail = [];
  const bgEvents = [];
  let bgTimer = 300, fireflies = [];
  let titleAnchorY = 330;
  const sessionNew = { chars: new Set(), badges: 0 };
  const recentScores = [];

  function char0() { return P.CHAR_BY_ID[save.selected] || P.CHARACTERS[0]; }

  // ---------------------------------------------------------------- HUD (DOM, touched only on change)
  const hud = { score: $('score'), pill: $('pill'), pillImg: $('pillImg'), pillLabel: $('pillLabel'), pillBar: $('pillBar'), pillNum: $('pillNum'), streak: $('streak'), shield: $('shieldChip'), mode: $('modeChip'), mallows: $('hudMallows'), mallowChip: $('mallowChip'), race: $('raceBoard') };
  let hudScore = -1, hudStreak = -1, hudShield = null, hudMallows = -1, hudHigh = false;
  function hudTarget() {
    const nxt = P.nextUnlock(save);
    if (nxt) return { label: 'Unlock ' + nxt.name, goal: nxt.unlockAt, img: spriteURL(nxt.sprite), lock: true };
    return { label: runMode === 'daily' ? 'Daily best' : 'Personal best', goal: Math.max(1, runMode === 'daily' && save.daily.date === runDate ? save.daily.best : save.best), img: spriteURL(char.sprite), lock: false };
  }
  let hudGoal = null;
  function hudReset() {
    hudScore = -1; hudStreak = -1; hudShield = null; hudMallows = -1;
    hudGoal = hudTarget();
    hud.pillImg.src = hudGoal.img;
    hud.pillImg.style.filter = hudGoal.lock ? '' : 'none';
    hud.pillLabel.textContent = hudGoal.label;
    hud.mode.hidden = runMode === 'classic';
    hud.mode.textContent = runMode === 'race' ? 'Race' : 'Daily';
    hud.mode.classList.toggle('chip-race', runMode === 'race');
    hud.score.classList.remove('gold');
    hudUpdate(true);
  }
  function hudUpdate(force) {
    if (s.score !== hudScore || force) {
      const up = s.score > hudScore && hudScore >= 0;
      hudScore = s.score;
      hud.score.textContent = String(s.score);
      if (up) { hud.score.classList.remove('pop'); void hud.score.offsetWidth; hud.score.classList.add('pop'); }
      const g = hudGoal || hudTarget();
      hud.pillNum.textContent = s.score + '/' + g.goal;
      hud.pillBar.style.transform = 'translateX(' + (Math.min(100, (s.score / g.goal) * 100) - 100) + '%)'; // slides (compositor), never re-lays out
    }
    if (s.perfectStreak !== hudStreak) {
      hudStreak = s.perfectStreak;
      if (hudStreak >= 2) { hud.streak.hidden = false; hud.streak.textContent = 'Perfect ×' + hudStreak; hud.streak.style.animation = 'none'; void hud.streak.offsetWidth; hud.streak.style.animation = ''; }
      else hud.streak.hidden = true;
    }
    if (s.shield !== hudShield) { hudShield = s.shield; hud.shield.hidden = !s.shield; }
    const high = s.y < 90; // fade the unlock pill so it never hides you near the top
    if (high !== hudHigh) { hudHigh = high; hud.pill.classList.toggle('faded', high); }
    if (s.mallows !== hudMallows) {
      const up = hudMallows >= 0; hudMallows = s.mallows;
      hud.mallows.textContent = P.wallet(save) + s.mallows;
      if (up) { hud.mallowChip.classList.remove('pop'); void hud.mallowChip.offsetWidth; hud.mallowChip.classList.add('pop'); }
    }
  }

  // ---------------------------------------------------------------- screen transitions (visual only)
  // A screen that leaves is hidden at once, so game state, input and tests see the next screen straight away.
  // A decorative copy of it (no ids, inert, ignores every tap) plays the exit animation on top, then removes itself.
  const calmMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const calm = () => !!(save.settings.reducedMotion || (calmMQ && calmMQ.matches));
  function outro(el, kind, ms) {
    if (!el || el.hidden || calm()) return null;
    const g = el.cloneNode(true);
    g.removeAttribute('id');
    for (const n of g.querySelectorAll('[id]')) n.removeAttribute('id');
    g.classList.add('ghost', 'ghost-' + kind);
    g.setAttribute('aria-hidden', 'true'); g.inert = true;
    // whatever was mid-wobble or mid-spin starts its exit exactly where it was
    const from = el.querySelectorAll('.logo-a,.logo-b,.rays'), to = g.querySelectorAll('.logo-a,.logo-b,.rays');
    for (let i = 0; i < from.length; i++) to[i].style.transform = getComputedStyle(from[i]).transform;
    el.after(g);
    const sb = el.querySelector('.sheet-body');
    if (sb && sb.scrollTop) g.querySelector('.sheet-body').scrollTop = sb.scrollTop;
    setTimeout(() => g.remove(), ms || 650);
    return g;
  }
  const logoDefs = document.querySelector('.defs');

  // ---------------------------------------------------------------- screens
  const screens = { title: $('title'), ready: $('ready'), over: $('over'), pause: $('pause'), hud: $('hud'), countdown: $('countdown'), watch: $('watch') };
  function show(name) {
    const hudOn = name === 'play' || name === 'ready' || name === 'pause' || name === 'countdown' || name === 'dying' || name === 'watch';
    for (const k of ['title', 'ready', 'over', 'pause', 'watch']) if (k !== name) outro(screens[k], k === 'pause' ? 'dim' : k);
    if (!hudOn) outro(screens.hud, 'hud', 400);
    for (const k of ['title', 'ready', 'over', 'pause', 'watch']) screens[k].hidden = k !== name;
    screens.hud.hidden = !hudOn;
    // the logo's light sweep only runs while the title is showing
    if (logoDefs && logoDefs.pauseAnimations) { if (name === 'title') logoDefs.unpauseAnimations(); else logoDefs.pauseAnimations(); }
    screens.hud.classList.toggle('watching', name === 'watch'); // spectating: no unlock pill, bank or shield of your own
    if (name === 'ready') { screens.hud.hidden = false; }
    // the corner button pauses in flight, goes back to the menu before takeoff, and hides during countdowns
    const pb = $('pauseBtn');
    pb.hidden = !(name === 'play' || name === 'ready');
    pb.classList.toggle('back', name === 'ready');
    pb.setAttribute('aria-label', name === 'ready' ? 'Back to menu' : 'Pause');
  }
  function setMode(m) {
    mode = m; stateAt = now();
    if (m === 'title') { show('title'); refreshTitle(); Music.set({ intensity: 0, bpm: 96 }); }
    else if (m === 'ready') { show('ready'); }
    else if (m === 'play') { show('play'); }
    else if (m === 'dying') { show('dying'); }
    else if (m === 'over') { show('over'); }
    else if (m === 'paused') { show('pause'); }
    else if (m === 'countdown') { show('countdown'); }
    else if (m === 'watch') { show('watch'); }
  }

  const QMARK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><text x="20" y="31" font-size="30" text-anchor="middle" font-family="Arial Black,sans-serif" font-weight="900" fill="#ffffff">?</text></svg>');
  function refreshTitle() {
    char = char0();
    $('titleBest').textContent = save.best;
    $('titleMallows').textContent = P.wallet(save);
    $('titleFlights').textContent = save.stats.runs;
    const nxt = P.nextUnlock(save), shopNext = P.SHOP_CHARS.find((c) => !save.unlocked.includes(c.id)), secretNext = P.SECRET_CHARS.find((c) => !save.unlocked.includes(c.id));
    const teaser = $('teaser'), face = teaser.querySelector('.teaser-face');
    let look = 'done', pct = 100; // how the teaser dresses: a locked ink silhouette, a shop flier, the secret, or all done
    if (nxt) {
      $('teaserImg').src = spriteURL(nxt.sprite); face.classList.remove('open');
      $('teaserName').textContent = 'Next: ' + (save.best >= nxt.unlockAt - 10 ? nxt.name : '???');
      $('teaserReq').textContent = 'Score ' + nxt.unlockAt + ' in one flight';
      look = 'locked'; pct = (save.best / nxt.unlockAt) * 100;
    } else if (shopNext) {
      $('teaserImg').src = spriteURL(shopNext.sprite); face.classList.add('open');
      $('teaserName').textContent = 'Shop: ' + shopNext.name;
      $('teaserReq').textContent = P.wallet(save) >= shopNext.cost ? 'You can buy this now!' : 'Costs ' + shopNext.cost + ' marshmallows';
      look = 'shop'; pct = (P.wallet(save) / shopNext.cost) * 100;
    } else if (secretNext) {
      $('teaserImg').src = QMARK; face.classList.remove('open');
      $('teaserName').textContent = 'Secret flier: ???';
      $('teaserReq').textContent = 'Earn every badge (' + P.earnedCount(save) + '/' + P.ACHIEVEMENTS.length + ')';
      look = 'secret locked'; pct = (P.earnedCount(save) / P.ACHIEVEMENTS.length) * 100;
    } else {
      $('teaserImg').src = spriteURL('char5'); face.classList.add('open');
      $('teaserName').textContent = 'All fliers unlocked!';
      $('teaserReq').textContent = 'Legend status: confirmed';
    }
    teaser.className = 'teaser ' + look;
    $('teaserBar').style.transform = 'translateX(' + (clamp(pct, 0, 100) - 100) + '%)';
    $('charsDot').hidden = sessionNew.chars.size === 0;
    $('badgesDot').hidden = sessionNew.badges === 0;
    $('playBtn').classList.toggle('breathe', !save.settings.reducedMotion);
  }
  function updateTitleAnchor() {
    const z = $('pokeZone'), sr = stage.getBoundingClientRect(), r = z.getBoundingClientRect();
    if (r.height > 10) titleAnchorY = toWorldY(r.top - sr.top + r.height * 0.5);
    else titleAnchorY = 300;
  }

  // ---------------------------------------------------------------- run lifecycle
  function newRun(daily, race) {
    runMode = race ? 'race' : daily ? 'daily' : 'classic';
    runDate = P.today();
    const seed = race ? race.seed : daily ? E.seedFrom('flappy-fellas-daily-' + runDate) : ((Math.random() * 4294967296) >>> 0) ^ (Date.now() & 0xffff);
    s = E.create(seed);
    s.y = s.py = 300;
    char = char0();
    ghost = null; ghostTicks = []; ghostK = 0; ghostDeadAt = -1; beatGhost = false;
    if (runMode === 'daily' && save.daily.date === runDate && save.daily.ghost.length) {
      ghost = E.create(seed); ghost.events = null; ghost.y = ghost.py = 300;
      ghostTicks = save.daily.ghost; ghost.char = P.CHAR_BY_ID[save.daily.character] || char;
    }
    shieldSaves = 0; bestToastDone = false; prevScore = 0; lastMilestone = 0; pending = false; acc = 0;
    trail.length = 0; pops.length = 0;
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].type !== 'firefly') { pool.push(parts[i]); parts.splice(i, 1); }
    death.landed = false; death.whistled = false; death.boinged = false;
    baseTod = clockTod();
    hudReset();
  }
  function goReady(daily) {
    newRun(daily);
    $('ready').querySelector('.tips').hidden = save.stats.runs >= 3;
    setMode('ready');
    Music.set({ intensity: 0, bpm: 100 });
    Sound.swoosh();
  }
  function startPlay(withFlap) {
    s.y = s.py = P1.dispY;
    if (ghost) { ghost.y = ghost.py = P1.dispY; }
    setMode('play');
    Music.set({ intensity: 1, bpm: 104 });
    if (withFlap) pending = true;
  }
  function restart() {
    if (mode === 'over' && now() - overAt < 380) return;
    closeSheet();
    newRun(runMode === 'daily');
    P1.dispY = 300; P1.dispX = C.x; P1.rot = 0;
    startPlay(true);
  }

  // ---------------------------------------------------------------- per-step game logic (events from the engine)
  function onEvents() {
    const evs = s.events;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      switch (e.type) {
        case 'flap':
          Sound.flap(char);
          P1.wingV = -1; P1.sx = 1.14; P1.sy = 0.86;
          if (s.shield) SHW.v -= 0.05;
          if (char.trail === 'puffs') for (let j = 0; j < 2; j++) part('puff', C.x - 22, s.y + 14, { vx: rand(-2.5, -1), vy: rand(0.5, 1.5), life: 26, size: 5, grow: 0.35, alpha: 0.85, drag: 0.94 });
          break;
        case 'score': {
          passRing(s.pipes.find((q) => q.id === e.pipe), e.perfect);
          if (e.perfect) {
            Sound.perfect(e.streak);
            popup(e.streak > 1 ? 'Perfect ×' + e.streak : 'Perfect!', C.x + 10, s.y - 46, { size: 24, color: '#ffe066' });
            burst(C.x, s.y, 8, 'sparkle', 4);
          } else Sound.score(0);
          if (e.milestone) { burst(C.x + 40, s.y, 22, 'confetti', 6); }
          break;
        }
        case 'mallow':
          Sound.mallow();
          popup('+1', e.x, e.y - 20, { color: '#ffd23f', size: 26 });
          burst(e.x, e.y, 9, 'sparkle', 4); part('glow', e.x, e.y, { life: 14, size: 64, alpha: 0.9, scroll: 1, layer: 1 });
          if (!e.spare && flyMallow(e.x, e.y)) hudMallows = s.mallows; // the bank chip counts it when it lands
          break;
        case 'shield':
          Sound.shield(); popup('Bubble!', C.x, s.y - 50, { color: '#bff4ff', size: 24 }); burst(C.x, s.y, 10, 'sparkle', 4);
          SHW.a = -0.18; SHW.v = 0;
          break;
        case 'shieldBreak':
          Sound.shieldBreak(); shieldSaves++; burst(C.x, s.y, 16, 'shard', 6); popup('Saved!', C.x + 20, s.y - 44, { color: '#bff4ff', size: 26 });
          part('ring', C.x, s.y, { life: 22, size: bigHead() ? 54 : 40, grow: 2.6, color: '#e6fbff', alpha: 0.95, lw: 3, asp: 1, layer: 1 });
          if (e.ground) dust(C.x, C.floor, 8, 1);
          shake(7); haptic(30);
          break;
        case 'nearMiss': {
          Sound.whew(); popup(['Whew!', 'Close!', 'Yikes!', 'Phew!'][Math.floor(Math.random() * 4)], C.x + 30, s.y - 30, { color: '#ff9bb0', size: 22 });
          let pp = null; for (const q of s.pipes) if (q.nearChecked) pp = q; // swoosh lines on the side that nearly touched
          const above = pp ? s.y < pp.gy : true;
          for (let j = 0; j < 2; j++) part('swoosh', C.x - 8 - j * 14, s.y + (above ? -1 : 1) * (25 + j * 9), { img: above ? FX.swooshU : FX.swooshD, vx: -2.2 - j, life: 18, alpha: 0.9 });
          break;
        }
        case 'ceiling':
          Sound.bonk(); shake(2.5); P1.sy = 0.8; P1.sx = 1.18;
          popup(['Bonk!', 'Ow!', 'Bonk!', 'Ceiling!'][s.ceilingTouches % 4], C.x + 52, s.y + 46, { size: 21, color: '#ffffff', vy: 0.5, life: 40, key: 'bonk' });
          burst(C.x, s.y - 20, 5, 'star', 3);
          break;
        case 'hit':
          die(e.cause, e.pipe);
          break;
      }
    }
    evs.length = 0;
    if (s.score !== prevScore) onScoreChange(); else hudUpdate();
  }

  function onScoreChange() {
    const sc = s.score;
    prevScore = sc;
    // live unlocks: saved immediately so a crash a frame later can't lose them
    const fresh = P.liveUnlock(save, sc);
    if (fresh.length) {
      persist();
      for (const c of fresh) {
        sessionNew.chars.add(c.id);
        toast('New flier unlocked!', c.name, '\u{1F513}', 'unlock');
        Sound.fanfare(false); haptic([20, 40, 20]);
        fxConfetti(60, view.W / 2, view.H * 0.18, 0.9);
      }
      hudGoal = hudTarget(); hud.pillImg.src = hudGoal.img; hud.pillLabel.textContent = hudGoal.label; hud.pillImg.style.filter = hudGoal.lock ? '' : 'none';
    }
    const m = Math.floor(sc / 10) * 10;
    if (m > lastMilestone && m > 0) {
      lastMilestone = m;
      const big = m % 50 === 0;
      Sound.milestone();
      popup(String(m) + '!', C.width / 2 + 20, 200, { size: big ? 64 : 46, color: big ? '#ffd23f' : '#ffffff', vy: -0.4, life: 70 });
      burst(C.x + 20, s.y, big ? 36 : 16, 'confetti', big ? 8 : 6);
      if (big) { flash(0.25, '#fff6c8'); fxConfetti(40, view.W / 2, view.H * 0.2, 0.8); }
    }
    if (save.settings.party && P.perkUnlocked(save, 'party')) burst(C.x, s.y, 14, 'confetti', 6);
    const best = runMode === 'daily' ? (save.daily.date === runDate ? save.daily.best : 0) : save.best;
    if (!bestToastDone && best >= 5 && sc > best) {
      bestToastDone = true; Sound.newBest(); hud.score.classList.add('gold');
      toast(runMode === 'daily' ? 'New daily best!' : 'New personal best!', 'Keep going!', '\u{1F3C6}');
    }
    if (ghost && !beatGhost && sc > save.daily.best && save.daily.best > 0) { beatGhost = true; toast('Ghost busted!', 'You passed your best run', '\u{1F47B}'); }
    hudUpdate();
  }

  function die(cause, pipeId) {
    setMode('dying');
    hitStop = save.settings.reducedMotion ? 0 : 90;
    death.y = s.y; death.vy = cause === 'ground' ? -4.5 : cause === 'pipe-top' ? 1 : -3; death.rot = P1.rot; death.vr = (Math.random() < 0.5 ? -1 : 1) * 0.22; death.landed = false; death.t = 0; death.whistled = false;
    Sound.hit(); Music.duck(1600);
    shake(cause === 'ground' ? 9 : 12); flash(0.4, '#ffffff'); haptic([40, 30, 60]);
    // a comic crash burst where you met the pipe (or the ground), then feathers and stars
    let ix = C.x, iy = cause === 'ground' ? C.floor - 6 : s.y;
    const pp = cause === 'ground' ? null : s.pipes.find((q) => q.id === pipeId);
    if (pp) { const top = pp.gy - pp.g / 2, bot = pp.gy + pp.g / 2; ix = clamp(C.x, pp.x, pp.x + C.pipeWidth); iy = cause === 'pipe-top' ? Math.min(s.y, top) : Math.max(s.y, bot); }
    { const dx = ix - C.x, dy = iy - s.y, d = Math.hypot(dx, dy); if (d > 1) { ix += (dx / d) * 8; iy += (dy / d) * 8; } }
    impactAt(ix, iy, cause === 'ground');
    burst(C.x, s.y, 8, 'feather', 5); burst(ix, iy, 9, 'star', 5);
    if (cause === 'ground') dust(C.x, C.floor, 12, 1.3);
    // record the run right away (never lose progress to a closed tab)
    const rec = recordFlight(cause);
    if (rec) { runInfo = rec.info; lastRun = rec.run; }
    Race.out();
  }

  /** Save a finished flight (a crash or a quit) into the progress. Never records the same flight twice. */
  function recordFlight(cause) {
    if (s.recorded) return null;
    s.recorded = true;
    const run = {
      score: s.score, passed: s.passed, mallows: s.mallows, perfects: s.perfects, bestPerfectStreak: s.bestPerfectStreak,
      nearMisses: s.nearMisses, flaps: P.playerFlaps(s.flapTicks), ceilingTouches: s.ceilingTouches, deathCause: cause, ticks: s.tick,
      character: char.id, mode: runMode, date: runDate, flapTicks: s.flapTicks.slice(), shieldSaves, beatGhost,
    };
    const prevDaily = save.daily.date === runDate ? save.daily.best : 0, bankBefore = P.wallet(save);
    const info = P.applyRun(save, run);
    info.bankBefore = bankBefore;
    info.prevDaily = prevDaily;
    persist();
    recentScores.push(run.score); if (recentScores.length > 6) recentScores.shift();
    if (info.achievements.length) sessionNew.badges += info.achievements.length;
    for (const id of info.unlocked) sessionNew.chars.add(id);
    return { run, info };
  }

  /** Pause -> Restart / Home, or closing the page mid-flight: the flight still counts. No game-over screen, so news arrives as toasts. */
  function quitFlight(quiet) {
    if (!(mode === 'play' || mode === 'paused' || mode === 'countdown') || s.tick === 0) return;
    const rec = recordFlight('quit');
    Race.out();
    if (!rec || quiet) return;
    const { run, info } = rec, daily = run.mode === 'daily';
    if (!bestToastDone && run.score > 0 && (daily ? run.score > info.prevDaily : info.newBest)) toast(daily ? 'New daily best!' : 'New personal best!', run.score + ' points', '\u{1F3C6}');
    for (const a of info.achievements) toast('Badge earned', a.title, a.icon);
    for (const p of info.perks) toast('Perk unlocked', p.title + ' (Settings)', '\u2728');
    announceShop(info);
  }
  function announceShop(info) {
    const bank = P.wallet(save);
    for (const c of P.SHOP_CHARS) if (!save.unlocked.includes(c.id) && info.bankBefore < c.cost && bank >= c.cost) { toast('Enough marshmallows!', 'Buy ' + c.name + ' in Fliers', '\u{1F6CD}\uFE0F'); sessionNew.chars.add(c.id); }
  }

  function showOver() {
    setMode('over'); overAt = now();
    const run = lastRun, info = runInfo;
    $('overScore').textContent = run.score;
    const daily = run.mode === 'daily';
    $('overBestLabel').textContent = daily ? 'Daily best' : 'Best';
    $('overBest').textContent = daily ? save.daily.best : save.best;
    const isNew = daily ? run.score > info.prevDaily && run.score > 0 : info.newBest && run.score > 0;
    $('newBest').hidden = !isNew;
    if (isNew) { fxConfetti(80, view.W / 2, view.H * 0.55, 1); Sound.newBest(); }
    const medal = $('medal'), tiers = [[200, 'm-legend', 'Legend'], [100, 'm-plat', 'Platinum'], [50, 'm-gold', 'Gold'], [25, 'm-silver', 'Silver'], [10, 'm-bronze', 'Bronze']];
    const tier = tiers.find(([n]) => run.score >= n);
    medal.className = 'medal' + (tier ? ' ' + tier[1] : '');
    medal.querySelector('.medal-label').textContent = tier ? tier[2] : 'No medal yet';
    countUp(run.score, isNew);
    const secs = Math.round(run.ticks / 60), mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, '0');
    const stats = ['<i class="si si-time"></i>' + mm + ':' + ss + ' airtime'];
    if (run.perfects) stats.push('<i class="si si-target"></i>' + run.perfects + ' perfect');
    const bank = P.wallet(save), forSale = P.SHOP_CHARS.filter((c) => !save.unlocked.includes(c.id));
    if (run.mallows || forSale.length) stats.push('<i class="mi"></i>' + (run.mallows ? '+' + run.mallows + ' \u00b7 ' : '') + bank + ' banked');
    if (run.nearMisses) stats.push('<i class="si si-wind"></i>' + run.nearMisses + (run.nearMisses === 1 ? ' close shave' : ' close shaves'));
    if (run.shieldSaves) stats.push('<i class="si si-bubble"></i>saved by a bubble');
    $('overStats').innerHTML = stats.map((t) => '<span>' + t + '</span>').join('');
    const ob = $('overBadges');
    ob.hidden = !info.achievements.length;
    ob.innerHTML = info.achievements.map((a) => '<span><i>' + a.icon + '</i>' + a.title + '</span>').join('');
    const nxt = P.nextUnlock(save);
    const cheapest = forSale.length ? forSale.reduce((a, b) => (b.cost < a.cost ? b : a)) : null;
    $('overNext').innerHTML = nxt ? 'Next flier at <b>' + nxt.unlockAt + '</b> · ' + Math.max(0, nxt.unlockAt - save.best) + ' to go'
      : cheapest ? (bank >= cheapest.cost ? '<b>Enough marshmallows for ' + cheapest.name + '!</b>' : cheapest.name + ' costs ' + cheapest.cost + ' marshmallows')
      : daily ? 'Daily Flight resets at midnight. Same course for everyone.' : 'Every flier unlocked. <b>Legend.</b>';
    announceShop(info);
    $('againBtn').querySelector('span').textContent = run.mode === 'race' ? (Race.othersFlying() ? 'Watch the race' : 'Race room') : 'Play again';
    if (run.mode === 'race') {
      $('overNext').innerHTML = Race.overLine();
      // crashed out while others fly on: a look at your score, then the camera moves to the leader (results if nobody's left)
      const idle = () => mode === 'over' && runMode === 'race' && $('sheet').hidden && $('reveal').hidden && $('share').hidden;
      setTimeout(() => { if (idle() && !Race.othersFlying()) openSheet('race'); }, 1600);
      setTimeout(() => { if (idle() && Race.othersFlying()) Race.watch(); }, 2600);
    }
    // quip, with a pep talk if the last few runs were rough
    let q = P.quip(run, save, info);
    if (recentScores.length >= 5 && recentScores.slice(-5).every((v) => v < 3)) q = ['Deep breaths. Pipes can smell fear.', 'Tiny taps. Trust the flap.', 'Try tapping a little later. Gravity is your friend.'][Math.floor(Math.random() * 3)];
    $('quip').textContent = q;
    $('overTip').textContent = run.mode === 'race' ? (Race.othersFlying() ? 'Tap up here to watch the race' : 'Tap up here to open the race room') : 'Tap anywhere up here to fly again';
    if (info.achievements.length) setTimeout(() => Sound.badge(), 500);
    info.perks.forEach((p) => toast('Perk unlocked', p.title + ' (Settings)', '✨'));
    // the flier springs back up, dizzy, and "says" the quip from the space above the bubble
    requestAnimationFrame(() => {
      // offsetTop ignores the slide-in transform, so this is where the bubble comes to rest
      const b = document.querySelector('.bubble-quip'), tip = $('overTip');
      const botY = toWorldY(b.offsetTop) - 2;
      // sit just above the speech bubble, as big as the free space allows. At scale 1 the flier needs about
      // 88 units: 78 of sprite, plus its dizzy stars above and a gentle bob. Too little room on a short screen:
      // the tip makes way for the flier (Play again is right there anyway)
      tip.style.visibility = '';
      let room = (botY - toWorldY(tip.offsetTop + tip.offsetHeight) - 8) / 88;
      if (room < 0.62) { tip.style.visibility = 'hidden'; room = (botY - toWorldY(tip.offsetTop) - 8) / 88; }
      overAnchor.scale = clamp(room, 0.5, 1.45);
      overAnchor.y = botY - 39 * overAnchor.scale;
    });
    if (save.pendingReveal.length) setTimeout(() => { if (mode === 'over') runReveals(); }, 700);
  }
  // The game-over score counts up from 0 while the panel springs in. #overScore / #overBest already hold the real
  // numbers (read by screen readers and tests); the counting digits beside them are decoration.
  let countRAF = 0;
  function countUp(to, isNew) {
    const box = $('over'), sEl = box.querySelector('.os-score .os-n'), bEl = box.querySelector('.os-best .os-n'), best = $('overBest').textContent, nb = $('newBest');
    cancelAnimationFrame(countRAF);
    sEl.parentNode.classList.remove('hot'); sEl.classList.remove('tick'); nb.classList.remove('go');
    const land = () => { sEl.textContent = to; bEl.textContent = best; sEl.parentNode.classList.toggle('hot', isNew); nb.classList.add('go'); if (to > 0) sEl.classList.add('tick'); };
    if (calm() || to <= 1) { land(); return; }
    sEl.textContent = '0'; bEl.textContent = isNew ? '0' : best;
    const t0 = now() + 260, dur = Math.min(720, 320 + to * 7);
    const step = () => {
      if (mode !== 'over') { land(); return; }
      const k = clamp((now() - t0) / dur, 0, 1), v = String(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (sEl.textContent !== v) { sEl.textContent = v; if (isNew) bEl.textContent = v; }
      if (k < 1) countRAF = requestAnimationFrame(step); else land();
    };
    countRAF = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- update + render
  function shake(n) { if (!save.settings.reducedMotion) fxState.shake = Math.max(fxState.shake, n); }
  function flash(a, color) { if (!save.settings.reducedMotion) { fxState.flash = Math.max(fxState.flash, a); fxState.flashColor = color || '#fff'; } }

  function simStep() {
    if (mode !== 'play') return;
    let flap = pending; pending = false;
    if (autopilot) flap = E.policy(s);
    E.step(s, flap);
    bgDist += s.speed;
    if (ghost && !ghost.dead) {
      const f = ghostK < ghostTicks.length && ghostTicks[ghostK] === ghost.tick;
      if (f) ghostK++;
      E.step(ghost, f);
      if (ghost.dead) { ghostDeadAt = now(); burst(C.x, ghost.y, 8, 'puff', 3); }
    }
    // trail particles
    const tr = char.trail;
    if (s.tick % 5 === 0) {
      if (tr === 'bubbles') part('img', C.x - 20, s.y + rand(-6, 10), { img: FX.bub, vx: -s.speed * 0.6, vy: rand(-0.8, -0.3), life: 40, size: rand(3, 6), alpha: 0.9, sway: 0.03 });
      else if (tr === 'stars') part('star', C.x - 20, s.y + rand(-10, 10), { img: FX.starPink, vx: -s.speed * 0.7, vy: rand(-0.4, 0.4), life: 30, size: rand(3, 5), vr: 0.1 });
      else if (tr === 'notes' && s.tick % 15 === 0) part('img', C.x - 24, s.y + rand(-8, 6), { img: FX.note, asp: 1.22, vx: -s.speed * 0.6, vy: -0.6, life: 50, size: 6, rot: rand(-0.3, 0.3), vr: rand(-0.02, 0.02), sway: 0.04 });
      else if (tr === 'snow') part('img', C.x - 20, s.y + rand(-16, 6), { img: FX.flake, vx: -s.speed * 0.5, vy: rand(0.3, 0.9), life: 55, size: rand(2.2, 4), alpha: 0.95, vr: rand(-0.06, 0.06), sway: 0.03 });
      else if (tr === 'leaves' && s.tick % 9 === 0) part('img', C.x - 20, s.y + rand(-12, 8), { img: FX.leaves[(s.tick / 9) % 4 | 0], asp: 0.62, vx: -s.speed * 0.5, vy: rand(0.2, 0.7), life: 70, size: rand(4, 6), vr: rand(-0.15, 0.15), sway: 0.05 });
      else if (tr === 'golf' && s.tick % 20 === 0) part('img', C.x - 22, s.y + 10, { img: FX.golf, vx: -s.speed * 0.4 - 1.5, vy: rand(-2.6, -1.2), g: 0.16, life: 50, size: 4.6, vr: -0.2 });
      else if (tr === 'puffs' && s.tick % 10 === 0) part('puff', C.x - 26, s.y + 16, { vx: -s.speed * 0.8, vy: 0.2, life: 30, size: 4, grow: 0.25, alpha: 0.6 });
    }
    // wind streaks on a fast dive
    if (s.vy > 7 && s.tick % 3 === 0 && quality.level > 0) part('streak', C.x + rand(-16, 16), s.y - rand(26, 42), { vx: -s.speed * 0.2, vy: -s.vy * 0.15, life: 12, size: rand(18, 30), rot: Math.atan2(-s.speed, s.vy), alpha: 0.55, layer: 1 });
    if (tr === 'rainbow') { trail.push({ x: C.x - 14, y: s.y }); if (trail.length > 26) trail.shift(); for (const t of trail) t.x -= s.speed; }
    onEvents();
    if (mode === 'play') Race.tick();
  }

  function updateCosmetics(f, dtMs) {
    const t = now();
    // fireflies at night
    if (todS.stars > 0.6 && quality.level > 0 && fireflies.length < 12 && Math.random() < 0.05 * f) {
      fireflies.push(part('firefly', rand(0, C.width), rand(440, 580), { vx: rand(-0.3, 0.3), vy: rand(-0.2, 0.2), life: rand(200, 400), size: 1, rot: rand(0, TAU), scroll: 0.3 }));
    }
    { let n = 0; for (const p of fireflies) if (p && p.life > 0 && p.type === 'firefly') fireflies[n++] = p; fireflies.length = n; }
    // background events
    bgTimer -= f;
    if (bgTimer <= 0 && quality.level > 0) {
      bgTimer = rand(420, 900);
      const night = todS.stars > 0.6;
      const kind = night ? (Math.random() < 0.25 ? 'ufo' : 'shoot') : Math.random() < 0.5 ? 'balloon' : 'geese';
      bgEvents.push({ kind, x: kind === 'shoot' ? rand(120, 420) : C.width + 80, y: kind === 'balloon' ? rand(60, 200) : kind === 'geese' ? rand(40, 180) : kind === 'ufo' ? rand(90, 180) : rand(-40, 120), t: 0 });
    }
    if (todS.stars > 0.6 && Math.random() < 0.004 * f) bgEvents.push({ kind: 'shoot', x: rand(150, 440), y: rand(-60, 140), t: 0 });
    for (let i = bgEvents.length - 1; i >= 0; i--) {
      const ev = bgEvents[i]; ev.t += f;
      if (ev.kind === 'balloon') ev.x -= 0.25 * f; else if (ev.kind === 'geese') ev.x -= 0.9 * f; else if (ev.kind === 'ufo') ev.x -= 0.7 * f; else { ev.x -= 7 * f; ev.y += 3 * f; }
      if (ev.x < -160 || ev.t > 1400 || (ev.kind === 'shoot' && ev.t > 40)) bgEvents.splice(i, 1);
    }
    // player cosmetics
    const p = P1;
    p.sx = lerp(p.sx, 1, 1 - Math.pow(0.78, f)); p.sy = lerp(p.sy, 1, 1 - Math.pow(0.78, f));
    p.wingV = lerp(p.wingV, 0, 1 - Math.pow(0.82, f));
    p.wing += f * (mode === 'play' || mode === 'watch' ? 0.55 : 0.28);
    if (mode !== 'over') p.scale = lerp(p.scale, mode === 'title' ? 1.7 : 1, 1 - Math.pow(0.86, f));
    if (mode === 'title') {
      const idle = t - idleSince;
      const asleep = idle > 25000 && !p.react;
      p.dispX = lerp(p.dispX, C.width / 2, 1 - Math.pow(0.9, f));
      const ty = titleAnchorY + Math.sin(t / 520) * 9 + (asleep ? 18 : 0);
      p.dispY = lerp(p.dispY, ty, 1 - Math.pow(0.88, f));
      let r = Math.sin(t / 900) * 0.06 + (asleep ? 0.25 : 0);
      if (asleep && Math.random() < 0.02 * f) part('zzz', p.dispX + 30, p.dispY - 30, { vx: 0.4, vy: -0.6, life: 70, size: rand(16, 24) });
      if (p.react) {
        const k = (t - p.react.t) / p.react.dur;
        if (k >= 1) p.react = null;
        else if (p.react.kind === 'spin') r += k * TAU;
        else if (p.react.kind === 'shake') r += Math.sin(k * 40) * 0.25 * (1 - k);
        else if (p.react.kind === 'hop') p.dispY -= Math.sin(k * Math.PI) * 50;
        else if (p.react.kind === 'flip') p.sx = Math.cos(k * TAU);
      }
      p.rot = r;
    } else if (mode === 'ready') {
      p.dispX = lerp(p.dispX, C.x, 1 - Math.pow(0.86, f));
      p.dispY = lerp(p.dispY, 300 + Math.sin(t / 300) * 7, 1 - Math.pow(0.85, f));
      p.rot = lerp(p.rot, 0, 0.2);
      bgDist += C.speed0 * 0.8 * f;
    } else if (mode === 'play' || mode === 'paused' || mode === 'countdown') {
      p.dispX = lerp(p.dispX, C.x, 1 - Math.pow(0.8, f));
    } else if (mode === 'dying' || mode === 'over') {
      if (hitStop > 0) { hitStop -= dtMs; return; }
      if (!death.landed) {
        death.vy = Math.min(death.vy + 0.5 * f, 12); death.y += death.vy * f; death.rot += death.vr * f;
        if (!death.whistled && death.vy > 6 && C.floor - death.y > 120) { death.whistled = true; Sound.whistle(); }
        const floorY = C.floor - C.radius * 0.6;
        if (death.y >= floorY) {
          death.y = floorY;
          if (death.vy > 3) { death.vy *= -0.32; death.vr *= 0.5; Sound.thud(); shake(4); dust(C.x, C.floor, 10, 1); part('ring', C.x, C.floor + 1, { life: 16, size: 3, grow: 0.5, color: '#fff8ec', alpha: 0.7, lw: 2, asp: 4.5, layer: 1 }); p.sx = 1.3; p.sy = 0.7; }
          else { death.landed = true; death.t = t; }
        }
      }
      if (mode === 'dying' && (death.landed || t - stateAt > 1300)) showOver();
    }
    if (mode === 'title' || mode === 'over' || mode === 'dying') bgDist += (mode === 'title' ? 0.6 : 0) * f;
    // shake/flash decay
    fxState.shake *= Math.pow(0.86, f); if (fxState.shake < 0.2) fxState.shake = 0;
    fxState.flash *= Math.pow(0.88, f); if (fxState.flash < 0.01) fxState.flash = 0;
    updateParts(f, mode === 'play' || mode === 'watch' ? s.speed : mode === 'ready' ? C.speed0 * 0.8 : mode === 'title' ? 0.6 : 0);
  }

  const skyCache = { key: '' };
  const SUN_AT = [[332, 92], [318, 334], [318, 560], [300, 326]];   // where the sun sits at each time of day
  function sunPos(st) { const p = SUN_AT[st.a.i], q = SUN_AT[st.b.i]; return [lerp(p[0], q[0], st.t), lerp(p[1], q[1], st.t)]; }
  function drawSky() {
    const st = todS, a = st.a, b = st.b, t = st.t, top = -view.top;
    const key = Math.floor(tod * 150) * 4096 + Math.round(view.top);
    if (skyCache.key !== key) {
      const gr = ctx.createLinearGradient(0, top, 0, WATER);
      gr.addColorStop(0, mixc(a._zen, b._zen, t)); gr.addColorStop(clamp((150 - top) / (WATER - top), 0.25, 0.8), mixc(a._mid, b._mid, t)); gr.addColorStop(1, mixc(a._hor, b._hor, t));
      const lg = ctx.createLinearGradient(0, WATER, 0, WATER + 76); lg.addColorStop(0, mixc(a._lake, b._lake, t)); lg.addColorStop(1, mixc(a._lake2, b._lake2, t));
      skyCache.key = key; skyCache.sky = gr; skyCache.lake = lg; skyCache.shine = mixc(a._shine, b._shine, t);
      skyCache.tint = mixc(a._tint, b._tint, t, st.tintA); skyCache.tint2 = mixc(a._tint, b._tint, t, st.tintA * 0.45);
    }
    ctx.fillStyle = skyCache.sky; ctx.fillRect(0, top, C.width, WATER + 1 - top);
    if (st.stars > 0.02) {
      ctx.globalAlpha = st.stars; ctx.drawImage(WORLD.stars, 0, top, C.width, WATER - top);
      if (quality.level > 0) {
        const tt = now();
        for (const w of WORLD.twinkles) { const k = Math.sin(tt / w.p + w.o); if (k < 0.1) continue; ctx.globalAlpha = st.stars * k; ctx.drawImage(WORLD.sparkle, w.x - w.r, w.y - w.r, w.r * 2, w.r * 2); }
      }
      ctx.globalAlpha = 1;
    }
    const [sx, sy] = sunPos(st);
    // a wide glow along the horizon under the sun (strongest at sunset and dawn)
    if (a.i) { ctx.globalAlpha = 1 - t; ctx.drawImage(WORLD.glow[a.i], sx - 380, WATER - 210, 760, 230); }
    if (b.i && t > 0.004) { ctx.globalAlpha = t; ctx.drawImage(WORLD.glow[b.i], sx - 380, WATER - 210, 760, 230); }
    ctx.globalAlpha = 1;
    if (st.sun > 0.02 && sy < WATER + 40) {
      ctx.globalAlpha = Math.min(1, st.sun * 1.4); ctx.drawImage(WORLD.sun[a.i], sx - 120, sy - 120, 240, 240);
      if (t > 0.004) { ctx.globalAlpha = Math.min(1, st.sun * 1.4) * t; ctx.drawImage(WORLD.sun[b.i], sx - 120, sy - 120, 240, 240); }
      ctx.globalAlpha = 1;
    }
    if (st.stars > 0.3) { ctx.globalAlpha = clamp((st.stars - 0.3) / 0.5, 0, 1); ctx.drawImage(WORLD.moon, 72 - 85, 84 - 85, 170, 170); ctx.globalAlpha = 1; }
  }
  // one parallax strip, tiled, cross-faded into the next time of day's picture while the light changes
  function drawStrip(key) {
    const sp = STRIPS[key], st = todS, off = -((((bgView * sp.par) % sp.w) + sp.w) % sp.w);
    const blend = st.t > 0.004 && quality.level > 0, A = WORLD.v[!blend && st.t >= 0.5 ? st.b.i : st.a.i][key];
    for (let x = off; x < C.width; x += sp.w) ctx.drawImage(A, x, sp.y, sp.w, sp.h);
    if (!blend) return;
    const B = WORLD.v[st.b.i][key];
    ctx.globalAlpha = st.t; for (let x = off; x < C.width; x += sp.w) ctx.drawImage(B, x, sp.y, sp.w, sp.h); ctx.globalAlpha = 1;
  }
  const mixRGB = (p, q, t) => 'rgb(' + Math.round(lerp(p[0], q[0], t)) + ',' + Math.round(lerp(p[1], q[1], t)) + ',' + Math.round(lerp(p[2], q[2], t)) + ')';
  function drawBackground() {
    drawSky();
    const st = todS, night = st.stars;
    if (quality.level > 0) {
      const A = WORLD.v[st.a.i].clouds, B = st.t > 0.004 ? WORLD.v[st.b.i].clouds : null;
      for (let i = 0; i < 5; i++) {
        const k = i % 3, c = A[k], span = C.width + c.w + 60;
        const x = ((((i * 173 - bgView * (0.05 + i * 0.016)) % span) + span) % span) - c.w, y = 24 + ((i * 67) % 170);
        ctx.globalAlpha = 1 - night * 0.18; ctx.drawImage(c.c, x, y, c.w, c.h);
        if (B) { ctx.globalAlpha = st.t * (1 - night * 0.18); ctx.drawImage(B[k].c, x, y, c.w, c.h); }
      }
      ctx.globalAlpha = 1;
    }
    for (const ev of bgEvents) drawBgEvent(ev);
    // the lake reflects the sky first; each strip then lays its own reflection over it
    ctx.fillStyle = skyCache.lake; ctx.fillRect(0, WATER, C.width, 600 - WATER);
    if (quality.level > 0) drawStrip('far');
    drawStrip('near');
    drawStrip('hills');
    drawLakeLights(st);
    drawStrip('camp');
    drawCampLife(st);
    drawStrip('bush');
    drawMotes(st);
  }
  // shimmer on the water, and the sun's (or moon's) glittering path across it
  function drawLakeLights(st) {
    const t = now();
    ctx.fillStyle = skyCache.shine;
    for (let i = 0; i < 12; i++) {
      const x = ((((i * 97 - bgView * 0.24) % 480) + 480) % 480) - 30, y = WATER + 5 + ((i * 37) % 9) * 9.5, w = 9 + (i % 4) * 7;
      ctx.globalAlpha = 0.16 + 0.2 * Math.sin(t / 420 + i * 1.3); ctx.fillRect(x, y, w, 1.4);
    }
    const [sx, sy] = sunPos(st), sunA = st.sun * clamp((WATER + 10 - sy) / 70, 0, 1) * clamp((sy - 190) / 120, 0, 1) * 0.85;
    const moonA = clamp((st.stars - 0.4) / 0.4, 0, 1) * 0.75;
    for (const [x, a] of [[sx, sunA], [72, moonA]]) {
      if (a < 0.03) continue;
      // glints spread out as they come closer (perspective), each one breathing at its own pace
      for (let i = 0; i < 9; i++) {
        const w = (5 + i * 3.2) * (0.35 + 0.65 * Math.abs(Math.sin(t / (230 + i * 37) + i * 2.1)));
        ctx.globalAlpha = a * (1 - i / 11); ctx.fillRect(x - w / 2 + Math.sin(t / 520 + i * 1.7) * (2 + i * 0.6), WATER + 3 + i * 4.5 + i * i * 0.55, w, 1.3 + i * 0.08);
      }
    }
    ctx.globalAlpha = 1;
    if (quality.level > 0) drawLakeLife(st);
  }
  // a duck family paddling along the far shore by day, and now and then a fish jumps
  const lake = { duckX: 300, fishT: 600, fish: null };
  function drawLakeLife(st) {
    const A = WORLD.v[st.a.i].props, B = WORLD.v[st.b.i].props, k = st.t, t = now(), f = frameF;
    const shift = (mode === 'play' || mode === 'watch' ? s.speed : mode === 'ready' ? C.speed0 * 0.8 : mode === 'title' ? 0.6 : 0) * 0.22;
    lake.duckX -= (shift + 0.07) * f;
    if (lake.duckX < -120) lake.duckX = 470 + rand(0, 500);
    const awake = 1 - clamp((st.stars - 0.5) / 0.3, 0, 1);
    if (awake > 0.02 && lake.duckX < 440) {
      ctx.globalAlpha = awake;
      const wake = mixRGB(A.wake, B.wake, k), body = mixRGB(A.duck, B.duck, k), head = mixRGB(A.duckHead, B.duckHead, k), chick = mixRGB(A.duckling, B.duckling, k), beak = mixRGB(A.beak, B.beak, k);
      for (let i = 0; i < 4; i++) {
        const big = i === 0, sc = big ? 1 : 0.62, x = lake.duckX + i * 15, y = WATER + 9 + Math.sin(t / 380 + i) * 0.6;
        ctx.fillStyle = wake; ctx.globalAlpha = awake * 0.35; ctx.fillRect(x - 2, y + 3 * sc, 13 * sc + 6, 1);
        ctx.globalAlpha = awake;
        ctx.fillStyle = big ? body : chick; ctx.beginPath(); ctx.ellipse(x + 4 * sc, y, 6.5 * sc, 3.6 * sc, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = big ? head : chick; ctx.beginPath(); ctx.arc(x - 1.5 * sc, y - 4.2 * sc, 2.8 * sc, 0, TAU); ctx.fill();
        ctx.fillStyle = beak; ctx.beginPath(); ctx.moveTo(x - 4 * sc, y - 4.6 * sc); ctx.lineTo(x - 7.2 * sc, y - 3.8 * sc); ctx.lineTo(x - 4 * sc, y - 3.2 * sc); ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // fish: a quick arc out of the water, then rings
    lake.fishT -= f;
    if (lake.fishT <= 0 && !lake.fish) { lake.fish = { x: rand(40, 380), y: WATER + rand(14, 40), t: 0 }; lake.fishT = rand(500, 1300); }
    const fs = lake.fish;
    if (fs) {
      fs.t += f; fs.x -= shift * f;
      const k2 = fs.t / 42;
      ctx.strokeStyle = mixRGB(A.wake, B.wake, k); ctx.lineWidth = 1;
      if (k2 < 1) {
        const fx = fs.x + k2 * 22, fy = fs.y - Math.sin(k2 * Math.PI) * 18, ang = Math.cos(k2 * Math.PI) * -0.9;
        ctx.save(); ctx.translate(fx, fy); ctx.rotate(ang); ctx.fillStyle = mixRGB(A.fish, B.fish, k);
        ctx.beginPath(); ctx.ellipse(0, 0, 4.6, 2, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.moveTo(-3.5, 0); ctx.lineTo(-7.5, -2.6); ctx.lineTo(-7.5, 2.6); ctx.closePath(); ctx.fill(); ctx.restore();
      }
      for (const [x0, t0] of [[fs.x, 0], [fs.x + 22, 40]]) {
        const r = (fs.t - t0) / 50; if (r <= 0 || r >= 1) continue;
        ctx.globalAlpha = (1 - r) * 0.7; ctx.beginPath(); ctx.ellipse(x0, fs.y + 1, 3 + r * 12, 1 + r * 3, 0, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (fs.t > 95) lake.fish = null;
    }
  }
  // the camp is alive: the flag waves, the chimney smokes, the campfire flickers and glows after dark
  function drawCampLife(st) {
    const sp = STRIPS.camp, off = -((((bgView * sp.par) % sp.w) + sp.w) % sp.w), t = now();
    const A = WORLD.v[st.a.i].props, B = WORLD.v[st.b.i].props, k = st.t;
    const dark = clamp(st.stars * 1.1 + 0.35 * ((st.a.i === 1 ? 1 - k : 0) + (st.b.i === 1 ? k : 0)), 0, 1), base = CAMP.base + 1;
    const calm = save.settings.reducedMotion;
    for (let x0 = off; x0 < C.width + 40; x0 += sp.w) {
      const fx = x0 + CAMP.flag + 1.2;
      if (fx > -50 && fx < C.width + 4) {
        const top = base - 102;
        ctx.fillStyle = mixRGB(A.flag, B.flag, k);
        ctx.beginPath(); ctx.moveTo(fx, top);
        for (let i = 1; i <= 4; i++) ctx.lineTo(fx + i * 7.5, top + i * 1.6 + (calm ? 0 : Math.sin(t / 170 - i * 0.9) * i * 0.9));
        for (let i = 4; i >= 0; i--) ctx.lineTo(fx + i * 7.5, top + 18 - i * 1.6 + (calm ? 0 : Math.sin(t / 170 - i * 0.9) * i * 0.9));
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = mixRGB(A.flag2, B.flag2, k);
        ctx.beginPath(); ctx.arc(fx + 10, top + 9 + (calm ? 0 : Math.sin(t / 170 - 1.2) * 1.2), 3.2, 0, TAU); ctx.fill();
      }
      const cx = x0 + CAMP.cabin + 20.5, cy = base - 36 - 35;
      if (cx > -40 && cx < C.width + 40 && quality.level > 0) {
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 5; i++) {
          const p = (t / 3200 + i / 5) % 1, r = 4 + p * 9;
          ctx.globalAlpha = (1 - p) * (0.42 - dark * 0.22) * Math.min(1, p * 6);
          ctx.drawImage(WORLD.puff, cx + p * 16 + Math.sin(t / 700 + i * 2) * 2.5 - r, cy - p * 46 - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
      }
      const ex = x0 + CAMP.fire;
      if (ex > -60 && ex < C.width + 60) {
        const fl = calm ? 0.8 : 0.75 + 0.25 * Math.sin(t / 70) * Math.sin(t / 113 + 1);
        if (dark > 0.05) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = dark * 0.85 * fl; ctx.drawImage(WORLD.fire, ex - 40, base - 44, 80, 80); ctx.globalCompositeOperation = 'source-over'; }
        ctx.globalAlpha = 1;
        const fy = base - 2;
        ctx.fillStyle = '#ff7a2b'; ctx.beginPath(); ctx.moveTo(ex - 7, fy); ctx.quadraticCurveTo(ex - 6, fy - 9 * fl, ex - 1, fy - 15 * fl); ctx.quadraticCurveTo(ex + 1, fy - 8, ex + 3, fy - 12 * fl); ctx.quadraticCurveTo(ex + 7, fy - 6, ex + 7, fy); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(ex - 3.5, fy); ctx.quadraticCurveTo(ex - 2, fy - 6 * fl, ex + 0.5, fy - 9 * fl); ctx.quadraticCurveTo(ex + 3.5, fy - 4, ex + 3.5, fy); ctx.closePath(); ctx.fill();
        if (dark > 0.05) {
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = dark * 0.55;
          for (const wx of [CAMP.cabin - 24, CAMP.cabin + 24]) ctx.drawImage(WORLD.fire, x0 + wx - 16, base - 39, 32, 32);
          ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
        }
      }
    }
  }
  // pollen drifting in the daylight (fireflies take over at night)
  const motes = [];
  function drawMotes(st) {
    const day = 1 - st.stars;
    if (day < 0.05 || quality.level === 0) return;
    if (!motes.length) for (let i = 0; i < 12; i++) motes.push({ x: rand(0, 420), y: rand(330, 580), p: rand(0, TAU), z: rand(0.4, 1) });
    const t = now(), drift = (mode === 'play' || mode === 'watch' ? s.speed : mode === 'ready' ? C.speed0 * 0.8 : 0.6) * 0.4;
    ctx.fillStyle = mixRGB(WORLD.v[st.a.i].props.mote, WORLD.v[st.b.i].props.mote, st.t);
    for (const m of motes) {
      m.x -= (0.18 + drift * m.z) * frameF; m.y += Math.sin(t / 900 + m.p) * 0.12 * frameF;
      if (m.x < -6) { m.x = 426; m.y = rand(330, 580); }
      ctx.globalAlpha = day * (0.3 + 0.3 * Math.sin(t / 380 + m.p)); ctx.beginPath(); ctx.arc(m.x, m.y, 0.8 + m.z, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawBgEvent(ev) {
    const x = ev.x, y = ev.y;
    if (ev.kind === 'balloon') {
      ctx.globalAlpha = 1 - todS.stars * 0.5;
      ctx.drawImage(WORLD.balloon, x - 25, y - 30 + Math.sin(ev.t / 50) * 4, 50, 76);
      ctx.globalAlpha = 1;
    } else if (ev.kind === 'geese') {
      ctx.strokeStyle = mixRGB(WORLD.v[todS.a.i].props.bird, WORLD.v[todS.b.i].props.bird, todS.t); ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 0; i < 5; i++) {
        const gx = x + Math.abs(i - 2) * 16, gy = y + (i - 2) * 9, w = Math.sin(ev.t / 6 + i) * 4;
        ctx.beginPath(); ctx.moveTo(gx - 7, gy - w); ctx.quadraticCurveTo(gx - 3, gy - w * 0.2 - 1, gx, gy); ctx.quadraticCurveTo(gx + 3, gy - w * 0.2 - 1, gx + 7, gy - w); ctx.stroke();
      }
    } else if (ev.kind === 'ufo') {
      ctx.save(); ctx.translate(x, y + Math.sin(ev.t / 30) * 5);
      if (ev.t % 260 < 120) { const bg = ctx.createLinearGradient(0, 0, 0, 300); bg.addColorStop(0, '#b8ff9c80'); bg.addColorStop(1, '#b8ff9c00'); ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(-12, 6); ctx.lineTo(12, 6); ctx.lineTo(40, 300); ctx.lineTo(-40, 300); ctx.closePath(); ctx.fill();
        const my = 240 - ((ev.t % 260) / 120) * 220; ctx.fillStyle = '#fff1c4'; rr(ctx, -6, my, 12, 9, 3); ctx.fill(); }
      ctx.fillStyle = '#a7f3ff'; ctx.beginPath(); ctx.ellipse(0, -6, 11, 9, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#c3c9e0'; ctx.beginPath(); ctx.ellipse(0, 0, 28, 8, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd23f'; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.arc(i * 10, 1, 2, 0, TAU); ctx.fill(); }
      ctx.restore();
    } else if (ev.kind === 'shoot') {
      const k = ev.t / 40;
      ctx.globalAlpha = Math.sin(k * Math.PI);
      const g = ctx.createLinearGradient(x, y, x + 70, y - 30); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#ffffff00');
      ctx.strokeStyle = g; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 70, y - 30); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  function drawPipe(p, al) {
    const x = lerp(p.px, p.x, al), gy = lerp(p.pgy, p.gy, al), g = lerp(p.pg, p.g, al);
    if (x > C.width + 16 || x + C.pipeWidth < -16) return;
    const top = gy - g / 2, bot = gy + g / 2, W = C.pipeWidth, CAP = 26, vt = -view.top - 4, t = now();
    const kind = p.milestone ? 'gold' : FX.pipe[p.kind] ? p.kind : 'static', A = pipeArt(kind), B = A.body;
    // bodies: one stretched cross-section strip each, then what the caps do to them, then the caps
    if (top - CAP > vt) ctx.drawImage(B, 0, 1, B.width, 1, x - 2, vt, 74, top - CAP + 1 - vt);
    ctx.drawImage(B, 0, 1, B.width, 1, x - 2, bot + CAP - 1, 74, C.floor + 12 - bot - CAP);
    ctx.drawImage(A.colT, x - 2, top - CAP - 26, 74, 26);
    ctx.drawImage(A.colB, x - 2, bot + CAP, 74, 26);
    ctx.drawImage(A.capT, x - 8, top - CAP - 2, 86, 30);
    ctx.drawImage(A.capB, x - 8, bot - 2, 86, 30);
    ctx.drawImage(tuftArt(p.id % 3), x - 15, C.floor - 16, 100, 22);
    if (p.kind === 'chomp') drawChomper(p, x, top, bot, W, CAP, al);
    else if (p.kind === 'bob') {
      // painted chevrons point the way the gap is moving; a light runs along them in that direction
      const v = (p.gy - p.pgy) / ((p.amp * p.w) || 1), a = smooth(clamp((Math.abs(v) - 0.12) / 0.4, 0, 1));
      if (a > 0.02) {
        const up = v < 0, ph = (t / 150) % 3.6, dim = up ? FX.chevU : FX.chevD, lit = up ? FX.chevUL : FX.chevDL;
        for (let i = 0; i < 3; i++) for (const below of [false, true]) {
          const y = below ? bot + CAP + 13 + i * 11 : top - CAP - 13 - i * 11;
          const order = below === up ? 2 - i : i, glow = Math.max(0, 1 - Math.abs(ph - order - 0.3) * 1.1);
          ctx.globalAlpha = a; ctx.drawImage(dim, x + W / 2 - 11, y - 6.75, 22, 13.5);
          if (glow > 0.02) { ctx.globalAlpha = a * glow; ctx.drawImage(lit, x + W / 2 - 11, y - 6.75, 22, 13.5); }
        }
        ctx.globalAlpha = 1;
      }
    }
    if (p.milestone) {
      // shimmering gold: a glint sweeps down the pipe, sparkles twinkle, and a stitched ribbon carries the number
      if (quality.level > 0) {
        ctx.save(); ctx.beginPath();
        if (top - CAP > vt) ctx.rect(x + 1.5, vt, W - 3, top - CAP - vt);
        ctx.rect(x - 3, top - CAP + 3, W + 6, CAP - 6); ctx.rect(x - 3, bot + 3, W + 6, CAP - 6); ctx.rect(x + 1.5, bot + CAP, W - 3, C.floor - bot - CAP);
        ctx.clip();
        const span = C.floor - vt + 240, sy = vt - 120 + ((t * 0.2) % span);
        ctx.globalAlpha = 0.75; ctx.drawImage(FX.glint, x - 5, sy - 55, 80, 110); ctx.globalAlpha = 1;
        ctx.restore();
        for (let i = 0; i < 4; i++) {
          const k = Math.sin(t / 260 + i * 1.9 + p.id); if (k < 0.35) continue;
          const d = 15 * (k - 0.35) / 0.65, sx = x + [10, 58, 16, 52][i], sy2 = [top - CAP + 6, top - CAP - 40, bot + 18, bot + CAP + 46][i];
          ctx.drawImage(FX.sparkle, sx - d / 2, sy2 - d / 2, d, d);
        }
      }
      ctx.drawImage(ribbonSprite(p.id + 1), x - 13, top - CAP - 64, 96, 40);
    }
  }
  function drawChomper(p, x, top, bot, W, CAP, al) {
    // a friendly-menacing jaw: rounded teeth, googly eyes that follow you, brows that narrow as you get close
    ctx.drawImage(FX.teethT, x - 3, top - 1, 76, 11);
    ctx.drawImage(FX.teethB, x - 3, bot - 10, 76, 11);
    const fy = mode === 'play' ? lerp(s.py, s.y, al) : P1.dispY, t = now();
    const g = lerp(p.pg, p.g, al), open = p.amp ? clamp((g - (p.gap - p.amp)) / (2 * p.amp), 0, 1) : 1;
    const near = clamp(1 - (x + W / 2 - C.x - 20) / 230, 0, 1), squint = 1 - 0.34 * smooth(clamp((0.35 - open) / 0.35, 0, 1));
    const ey = top - CAP - 13;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      const ex = x + W / 2 + side * 14, dx = C.x - ex, dy = fy - ey, d = Math.hypot(dx, dy) || 1;
      ctx.drawImage(FX.eye, ex - 12, ey - 12 * squint, 24, 24 * squint);
      const jig = Math.sin(t / 70 + p.id + side) * 0.35;
      ctx.drawImage(FX.pupil, ex + (dx / d) * 3.6 + jig - 6, ey + (dy / d) * 3.6 * squint - 6, 12, 12);
      const by = ey - 12.5 * squint + near * 2.5, inner = lerp(-1.5, 4.5, near), outer = lerp(0.5, -2.5, near);
      ctx.moveTo(ex + side * 8.5, by + outer); ctx.lineTo(ex - side * 7.5, by + inner);
    }
    ctx.lineWidth = 4.2; ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.stroke();
  }
  function drawItems(al) {
    const t = now(), q = quality.level;
    for (const it of s.items) {
      if (it.taken) continue;
      const x = lerp(it.px, it.x, al), y = it.y + Math.sin(t / 260 + it.id) * 4;
      if (x < -40 || x > C.width + 40) continue;
      if (it.kind === 'mallow') {
        if (q > 0) { ctx.globalAlpha = 0.5 + 0.15 * Math.sin(t / 220 + it.id); ctx.drawImage(FX.glowWarm, x - 30, y - 30, 60, 60); }
        const r = Math.sin(t / 400 + it.id) * 0.2, sq = 1 + Math.sin(t / 170 + it.id) * 0.035;
        ctx.globalAlpha = 1; ctx.save(); ctx.translate(x, y); ctx.rotate(r); ctx.drawImage(FX.mallow, -15 * sq, -14 / sq, 30 * sq, 28 / sq); ctx.restore();
        if (q > 0) for (let i = 0; i < 2; i++) {
          const k = Math.sin(t / 230 + i * 2.4 + it.id); if (k < 0.2) continue;
          const a = t / 700 + it.id * 1.3 + i * Math.PI, d = 13 * (k - 0.2) / 0.8;
          ctx.drawImage(FX.sparkle, x + Math.cos(a) * 17 - d / 2, y + Math.sin(a) * 13 - d / 2, d, d);
        }
      } else {
        const w = 1 + Math.sin(t / 170 + it.id) * 0.05;
        ctx.save(); ctx.translate(x, y); ctx.scale(w, 1 / w);
        ctx.save(); ctx.rotate(t / 900); ctx.drawImage(FX.bubble, -18, -18, 36, 36); ctx.restore();
        ctx.drawImage(FX.bubbleShine, -18, -18, 36, 36); ctx.restore();
      }
    }
    drawParts(1); // pass rings, crash burst, wind streaks: over the world, under the fliers
  }

  /** wing pose after a flap: u is 1 at the flap and eases to 0 (0.82 per 60 Hz frame) */
  function wingPose(u, phase, still) {
    let ang = -0.35 + (still ? 0 : Math.sin(phase) * 0.28), str = 1;
    if (u > 0.01 && !still) {
      const n = Math.log(u) / Math.log(0.82); // frames since the flap
      const fa = n < 2 ? lerp(-0.55, 0.9, smooth(n / 2)) : n < 9 ? lerp(0.9, -0.62, smooth((n - 2) / 7)) : lerp(-0.62, -0.35, smooth(Math.min(1, (n - 9) / 8)));
      const w = n < 12 ? 1 : 1 - smooth(Math.min(1, (n - 12) / 9));
      ang = lerp(ang, fa, w); str = 1 + 0.16 * w * Math.max(0, Math.sin(Math.min(1, n / 5) * Math.PI));
    }
    return [ang, str];
  }
  function drawFlier(ch, x, y, rot, sx, sy, alpha, o = {}) {
    const spr = SPR_CACHE[ch.id]; if (!spr) return;
    const scale = bigHead() ? 1.55 : 1, size = SPR * scale, hi = (o.scale || 1) > 1.15;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = alpha;
    if (o.scale && o.scale !== 1) ctx.scale(o.scale, o.scale);
    if (o.glow && quality.level > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * 0.35; ctx.drawImage(L.glow, -size * 0.8, -size * 0.8, size * 1.6, size * 1.6); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha; }
    // layered wings behind the head: a snappy downstroke on a flap, an overshoot on the way back up, flutter otherwise
    const [ang, str] = wingPose(o.flap !== undefined ? o.flap : -P1.wingV, o.wing !== undefined ? o.wing : P1.wing, o.still);
    const ww = SPR_CACHE.wingW, wh = SPR_CACHE.wingH, wimg = (hi && SPR_CACHE.wingHi) || SPR_CACHE.wing;
    for (const side of [-1, 1]) {
      ctx.save(); ctx.scale(side, 1); ctx.translate(size * 0.3, size * 0.02); ctx.rotate(ang); if (str !== 1) ctx.scale(str, 2 - str);
      ctx.drawImage(wimg, -2, -wh * 0.72, ww, wh);
      ctx.restore();
    }
    ctx.scale(sx, sy);
    ctx.drawImage(spr, -size / 2, -size / 2, size, size);
    if (ch.legendary) {
      const cw = SPR_CACHE.crownW, chh = SPR_CACHE.crownH, cy = -size * 0.5 - chh * 0.55;
      ctx.drawImage((hi && SPR_CACHE.crownHi) || SPR_CACHE.crown, -cw / 2, cy, cw, chh);
      const ph = (now() % 2400) / 2400; // now and then a glint runs over the crown
      if (ph < 0.2 && FX.sparkle) { const k = Math.sin((ph / 0.2) * Math.PI), d = 17 * k * scale; ctx.globalAlpha = alpha * k; ctx.drawImage(FX.sparkle, cw * (0.3 - ph * 1.6) - d / 2, cy + chh * 0.32 - d / 2, d, d); }
    }
    ctx.restore();
  }
  /** soft contact shadow on the ground: bigger and darker the lower the flier is */
  function drawShadow(x, y, sc) {
    const h = C.floor - y; if (h < -12 || !FX.shadow) return;
    const k = clamp(1 - h / 460, 0, 1), w = (30 + 36 * k) * sc * (bigHead() ? 1.3 : 1);
    ctx.globalAlpha = (0.07 + 0.36 * k * k) * (1 - 0.45 * todS.stars);
    ctx.drawImage(FX.shadow, x - w / 2 - h * 0.04, C.floor + 2 - w * 0.13, w, w * 0.26);
    ctx.globalAlpha = 1;
  }
  /** the iridescent bubble shield: drifting colours, a wobble kicked by flaps */
  function drawShield(x, y) {
    const n = Math.max(1, Math.ceil(frameF)), dt = frameF / n;
    for (let i = 0; i < n; i++) { SHW.v += (-0.22 * SHW.a - 0.16 * SHW.v) * dt; SHW.a += SHW.v * dt; }
    const t = now(), big = bigHead(), img = big ? FX.shieldL : FX.shield, shine = big ? FX.shieldLShine : FX.shieldShine;
    const wob = clamp(SHW.a, -0.2, 0.2) + Math.sin(t / 240) * 0.02;
    ctx.save(); ctx.translate(x, y); ctx.scale(1 + wob, 1 - wob);
    ctx.save(); ctx.rotate(t / 1300); ctx.drawImage(img, -img.uw / 2, -img.uh / 2, img.uw, img.uh); ctx.restore();
    ctx.drawImage(shine, -img.uw / 2, -img.uh / 2, img.uw, img.uh);
    ctx.restore();
  }
  function dizzyStars(x, y, t, front) {
    const sc = (mode === 'over' ? P1.scale : 1) * (bigHead() ? 1.35 : 1);
    for (let i = 0; i < 3; i++) {
      const a = t / 300 + (i * TAU) / 3, dp = Math.sin(a);
      if ((dp >= 0) !== front) continue;
      const d = 15 * sc * (0.8 + 0.2 * dp), sx = x + Math.cos(a) * 26 * sc, sy = y - 36 * sc + dp * 7 * sc;
      ctx.globalAlpha = 0.7 + 0.3 * dp;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(a); ctx.drawImage(FX.star, -d / 2, -d / 2, d, d); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer(al) {
    if (mode === 'watch') return; // spectating: Race.draw shows the fliers
    const t = now();
    let x = P1.dispX, y = P1.dispY, rot = P1.rot;
    if (mode === 'play' || mode === 'paused' || mode === 'countdown') {
      y = lerp(s.py, s.y, mode === 'play' ? al : 1); P1.dispY = y;
      const target = clamp(s.vy * 0.075, -0.42, 0.95);
      P1.rot = lerp(P1.rot, target, ease(s.vy < 0 ? 0.35 : 0.12)); rot = P1.rot;
      if (s.vy > 7) { P1.sy = Math.max(P1.sy, 1.05); }
    } else if (mode === 'dying' || mode === 'over') {
      x = C.x; y = death.y; rot = death.rot;
      if (mode === 'over') {
        const k = clamp((t - overAt - 160) / 560, 0, 1);
        if (k > 0) {
          if (!death.boinged) { death.boinged = true; Sound.boing(); death.rot = Math.atan2(Math.sin(death.rot), Math.cos(death.rot)); }
          const e = backOut(k);
          x = lerp(C.x, C.width / 2, e); y = lerp(death.y, overAnchor.y + Math.sin(t / 480) * 6, e);
          rot = lerp(death.rot, Math.sin(t / 360) * 0.16, e); P1.scale = lerp(1, overAnchor.scale, e);
        }
      }
    }
    drawShadow(x, y, P1.scale);
    // rainbow trail for the legend: a ribbon of stamped bands that tapers and fades toward the tail
    if (char.trail === 'rainbow' && trail.length > 2 && (mode === 'play' || mode === 'paused')) {
      const n = trail.length, m = ctx.getTransform(), K = m.a, wy = (j) => trail[j].y + Math.sin((j + s.tick) * 0.5) * 1.5;
      for (let j = 0; j < n - 1; j++) {
        const a = trail[j], b = trail[j + 1], k = (j + 1) / n, hh = 24 * (0.4 + 0.6 * k), ya = wy(j), dx = b.x - a.x, dy = wy(j + 1) - ya;
        const ang = Math.atan2(dy, dx), c = Math.cos(ang) * K, sn = Math.sin(ang) * K;
        ctx.globalAlpha = k < 0.35 ? (k / 0.35) * 0.9 : 0.9;
        ctx.setTransform(c, sn, -sn, c, m.e + (a.x + viewShift) * K, m.f + ya * K);
        ctx.drawImage(FX.rainbow, -0.7, -hh / 2, Math.hypot(dx, dy) + 1.4, hh);
      }
      ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f); ctx.globalAlpha = 1;
    }
    let alpha = 1;
    if (mode === 'play' && s.invuln > 0) alpha = 0.45 + 0.4 * Math.abs(Math.sin(t / 50));
    const dizzy = (mode === 'dying' || mode === 'over') && death.landed;
    if (dizzy) dizzyStars(x, y, t, false);
    drawFlier(char, x, y, rot, P1.sx, P1.sy, alpha, { glow: todS.stars > 0.5 || char.legendary, still: mode === 'dying' || mode === 'over', scale: P1.scale });
    if ((mode === 'play' || mode === 'paused' || mode === 'countdown') && s.shield) drawShield(x, y);
    if (dizzy) dizzyStars(x, y, t, true);
    if (mode === 'title' && P1.speech && t < P1.speech.until) drawSpeech(P1.speech.text, x, y - SPR * P1.scale * (bigHead() ? 0.85 : 0.6));
  }
  function drawSpeech(text, x, y) {
    ctx.font = '800 15px Nunito, system-ui, sans-serif';
    const w = Math.min(260, ctx.measureText(text).width + 26), h = 34, bx = clamp(x - w / 2, 8, C.width - w - 8), by = y - h - 10;
    const tail = (d) => { ctx.beginPath(); ctx.moveTo(x - 7, y - 11 + d); ctx.lineTo(x + 1, y + d); ctx.lineTo(x + 7, y - 11 + d); };
    ctx.fillStyle = INK; rr(ctx, bx, by + 3.5, w, h, 15); ctx.fill(); tail(3.5); ctx.fill(); // sticker depth
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    rr(ctx, bx, by, w, h, 15); ctx.fill(); ctx.stroke();
    tail(0); ctx.fill(); ctx.stroke();
    ctx.fillRect(x - 6, y - 14, 12, 5);
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, bx + w / 2, by + h / 2);
  }
  function drawGhost(al) {
    if (!ghost || !(mode === 'play' || mode === 'paused' || mode === 'countdown' || mode === 'dying')) return;
    const gc = ghost.char || char;
    if (ghost.dead) {
      if (ghostDeadAt > 0 && now() - ghostDeadAt < 600) { ctx.globalAlpha = 1 - (now() - ghostDeadAt) / 600; drawFlier(gc, C.x, ghost.y, 0.6, 1, 1, ctx.globalAlpha * 0.5, { still: true }); ctx.globalAlpha = 1; }
      return;
    }
    const gy = mode === 'play' ? lerp(ghost.py, ghost.y, al) : ghost.y, ft = ghost.flapTicks, lf = ft.length ? ft[ft.length - 1] : -99;
    drawFlier(gc, C.x, gy, clamp(ghost.vy * 0.075, -0.42, 0.95), 1, 1, 0.36, { flap: Math.pow(0.82, Math.max(0, ghost.tick - 1 - lf + (mode === 'play' ? al : 1))), wing: P1.wing + 1.7 });
    drawTag('Ghost', C.x, gy - 48, 'ghost', 0.85);
  }

  const lastFrame = { bg: 0, pipe: null, id: -1, al: 1 };
  function render(al, f) {
    const k = view.k * view.dpr;
    viewShift = (mode === 'play' || mode === 'watch') ? (1 - al) * s.speed : 0;
    bgView = bgDist - viewShift;
    { const p0 = s.pipes[0]; lastFrame.bg = bgView; lastFrame.pipe = p0 ? lerp(p0.px, p0.x, (mode === 'play' || mode === 'watch') ? al : 1) : null; lastFrame.id = p0 ? p0.id : -1; lastFrame.al = al; }
    let sx = 0, sy = 0;
    if (fxState.shake > 0) { sx = rand(-1, 1) * fxState.shake; sy = rand(-1, 1) * fxState.shake; }
    ctx.setTransform(k, 0, 0, k, sx * k, (view.top + sy) * k);
    drawBackground();
    const moving = mode === 'play' || mode === 'watch';
    if (mode !== 'title') for (const p of s.pipes) drawPipe(p, moving ? al : 1);
    // ground (scrolls with the pipes); its grass tufts poke a little above the floor line, in front of the pipe bases
    {
      const gw = GROUND_W, off = -((((bgView) % gw) + gw) % gw), gy = C.floor - GROUND_LIP, gh = view.bottom - C.floor + 6 + GROUND_LIP;
      const blend = todS.t > 0.004 && quality.level > 0, A = WORLD.v[!blend && todS.t >= 0.5 ? todS.b.i : todS.a.i].ground;
      for (let x = off; x < C.width; x += gw) ctx.drawImage(A, x, gy, gw, gh);
      if (blend) { const B = WORLD.v[todS.b.i].ground; ctx.globalAlpha = todS.t; for (let x = off; x < C.width; x += gw) ctx.drawImage(B, x, gy, gw, gh); ctx.globalAlpha = 1; }
    }
    if (mode !== 'title') drawItems(moving ? al : 1);
    drawGhost(al);
    Race.draw();
    if (spritesReady) drawPlayer(al);
    drawParts();
    drawPops(f);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    vignetteEl.classList.toggle('night', todS.stars > 0.5);
    if (fxState.flash > 0) { ctx.globalAlpha = fxState.flash; ctx.fillStyle = fxState.flashColor; ctx.fillRect(0, 0, C.width, view.Hv); ctx.globalAlpha = 1; }
  }

  // ---------------------------------------------------------------- main loop
  const fpsEl = $('fps'), vignetteEl = $('vignette');
  let fpsShow = /fps/.test(location.hash), fpsAcc = 0, fpsN = 0, fpsVal = 60, lastFpsAt = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    if (!last) last = t;
    let dt = t - last; last = t;
    if (dt > 250) dt = STEP_MS;   // tab was asleep: don't fast-forward
    const f = Math.min(4, dt / STEP_MS);
    frameF = f;
    if (mode === 'play') {
      acc += dt * timeScale;
      let n = 0;
      const maxSteps = timeScale > 1 ? Math.ceil(timeScale) + 2 : 3; // never jump more than 3 steps after a hitch
      while (acc >= STEP_MS && n < maxSteps) { simStep(); acc -= STEP_MS; n++; if (mode !== 'play') break; }
      if (n >= maxSteps) acc = 0;
      if (mode === 'play') {
        tod = (baseTod + s.dist / (C.spacing * 15)) % 4;
        if (s.tick % 30 === 0) Music.set({ bpm: 104 + 18 * E.difficulty(s.crossed).t, night: todState(tod).stars > 0.6 });
      }
    } else if (mode === 'title' || mode === 'ready') tod = baseTod;
    let wal = 1;
    if (mode === 'watch') { wal = Race.watchFrame(); if (mode === 'watch') { tod = (baseTod + s.dist / (C.spacing * 15)) % 4; if (s.tick % 30 === 0) Music.set({ bpm: 104 + 18 * E.difficulty(s.crossed).t, night: todState(tod).stars > 0.6 }); } }
    todS = todState(tod);
    updateCosmetics(f, dt);
    const al = mode === 'play' ? clamp(acc / STEP_MS, 0, 1) : mode === 'watch' ? wal : 1;
    render(al, f);
    Race.board();
    drawFx(f);
    // perf: adaptive resolution if the device can't hold 60
    fpsAcc += dt; fpsN++;
    if (t - lastFpsAt > 500) {
      fpsVal = Math.round((fpsN * 1000) / fpsAcc); fpsAcc = 0; fpsN = 0; lastFpsAt = t;
      if (fpsShow) { fpsEl.hidden = false; fpsEl.textContent = fpsVal + ' fps · ' + view.dpr.toFixed(2) + 'x · q' + quality.level; }
      if ((mode === 'play' || mode === 'watch') && document.visibilityState === 'visible') {
        if (fpsVal < 50) quality.slowFrames++; else quality.slowFrames = Math.max(0, quality.slowFrames - 1);
        if (quality.slowFrames >= 4) {
          quality.slowFrames = 0;
          if (view.maxDpr > 1.25) { view.maxDpr = Math.max(1.25, view.maxDpr - 0.5); layout(); }
          else if (quality.level > 0) { quality.level--; maxParts = 140; }
        }
      }
    }
  }

  // ---------------------------------------------------------------- input
  function primary() {
    idleSince = now();
    if (mode === 'ready') { startPlay(true); return; }
    if (mode === 'play') { pending = true; return; }
    if (mode === 'over') { if (runMode === 'race') { if (now() - overAt > 380) Race.watchOrRoom(); return; } restart(); return; }
  }
  const UI_SEL = 'button,.panel,.sheet-card,.reveal,.toast,label,input,a,.teaser';
  stage.addEventListener('pointerdown', (e) => {
    inGesture = true; setTimeout(() => (inGesture = false), 0);
    Sound.init();
    if (e.button !== undefined && e.button > 0) return;
    if (e.target.closest && e.target.closest(UI_SEL)) return;
    if (!$('sheet').hidden || !$('reveal').hidden) return;
    e.preventDefault();
    primary();
  }, { passive: false });
  // stop iOS long-press magnifier / double-tap zoom on the play surface
  cv.addEventListener('touchstart', (e) => { if (e.touches.length) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (!e.target.closest('#shareImg')) e.preventDefault(); });
  document.addEventListener('keydown', (e) => {
    Sound.init();
    if (e.repeat && (e.code === 'Space' || e.code === 'ArrowUp')) return;
    const typing = e.target && e.target.matches && e.target.matches('input,textarea,select');
    if (typing) return;
    if (!$('reveal').hidden) { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); Reveal.skipOrUse(); } if (e.code === 'Escape') Reveal.later(); return; }
    if (!$('sheet').hidden) { if (e.code === 'Escape') closeSheet(); return; }
    if (!$('share').hidden) { if (e.code === 'Escape') $('share').hidden = true; return; }
    if (mode === 'watch') { // spectating: arrows pick a flier, Esc goes back to the race room
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); Race.watchSwitch(e.code === 'ArrowLeft' ? -1 : 1); }
      else if (e.code === 'Escape') Race.stopWatch(true);
      return;
    }
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      if (mode === 'title') { $('playBtn').click(); return; }
      if (e.target && e.target.tagName === 'BUTTON' && mode !== 'play') return;
      primary();
    } else if (e.code === 'Enter' && mode === 'over' && !(e.target && e.target.tagName === 'BUTTON')) restart();
    else if (e.code === 'KeyP' || e.code === 'Escape') { if (mode === 'play') pause(); else if (mode === 'paused') resume(); else if (mode === 'ready' && e.code === 'Escape') goTitle(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (mode === 'play') pause(); Music.stop(); }
    else if (save.settings.music) Music.start();
  });
  window.addEventListener('blur', () => { if (mode === 'play') pause(); });

  function pause() {
    if (mode !== 'play') return;
    setMode('paused');
    $('restartBtn').textContent = runMode === 'race' ? 'Race room' : 'Restart';
    $('pSfx').checked = save.settings.sfx; $('pMusic').checked = save.settings.music; $('pText').checked = save.settings.popText;
    syncTogs($('pause'));
  }
  function resume() {
    if (mode !== 'paused') return;
    countdown(() => setMode('play'));
  }
  function countdown(then) {
    setMode('countdown');
    let n = 3;
    const el = screens.countdown; el.hidden = false;
    const tick = () => {
      if (mode !== 'countdown') { el.hidden = true; return; }
      if (n === 0) { el.textContent = 'Go!'; el.dataset.n = 0; outro(el, 'go', 600); el.hidden = true; Sound.tick(true); acc = 0; then(); return; }
      el.textContent = n; el.dataset.n = n; el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); Sound.tick(false);
      n--; setTimeout(tick, 560);
    };
    tick();
  }
  $('pauseBtn').addEventListener('click', () => { Sound.click(); if (mode === 'ready') goTitle(); else pause(); });
  $('resumeBtn').addEventListener('click', () => { Sound.click(); resume(); });
  $('restartBtn').addEventListener('click', () => {
    Sound.click(); quitFlight();
    if (runMode === 'race') { goTitle(); openSheet('race'); return; }
    newRun(runMode === 'daily'); P1.dispY = 300; setMode('ready'); $('ready').querySelector('.tips').hidden = true;
    if (save.pendingReveal.length) setTimeout(runReveals, 500);
  });
  $('homeBtn').addEventListener('click', () => { Sound.click(); quitFlight(); goTitle(); if (save.pendingReveal.length) setTimeout(runReveals, 700); });
  // closing the tab or app mid-flight counts too (saved synchronously); a page restored from the back/forward cache goes home
  window.addEventListener('pagehide', () => quitFlight(true));
  window.addEventListener('pageshow', (e) => { if (e.persisted && s.recorded && (mode === 'play' || mode === 'paused' || mode === 'countdown')) goTitle(); });
  for (const [id, key] of [['pSfx', 'sfx'], ['pMusic', 'music'], ['pText', 'popText']]) $(id).addEventListener('change', (e) => { save.settings[key] = e.target.checked; applySettings(); persist(); syncTogs($('pause')); });

  function goTitle() {
    closeSheet();
    s = E.create(1); ghost = null;
    setMode('title');
    idleSince = now();
    updateTitleAnchor();
  }

  // title buttons
  $('playBtn').addEventListener('click', () => { Sound.init(); Sound.click(); goReady(false); });
  $('dailyBtn').addEventListener('click', () => { Sound.init(); Sound.click(); goReady(true); toast('Daily Flight', save.daily.date === P.today() && save.daily.best ? 'Beat your ghost: ' + save.daily.best : 'Same course for everyone today', '\u{1F4C5}'); });
  $('charsBtn').addEventListener('click', () => { Sound.click(); openSheet('chars'); });
  $('raceBtn').addEventListener('click', () => { Sound.init(); Sound.click(); openSheet('race'); });
  $('teaser').addEventListener('click', () => { Sound.click(); openSheet('chars'); });
  $('badgesBtn').addEventListener('click', () => { Sound.click(); openSheet('badges'); });
  $('settingsBtn').addEventListener('click', () => { Sound.click(); openSheet('settings'); });
  $('againBtn').addEventListener('click', () => { Sound.click(); if (runMode === 'race') { Race.watchOrRoom(); return; } overAt = 0; restart(); });
  $('watchPrev').addEventListener('click', () => { Sound.click(); Race.watchSwitch(-1); });
  $('watchNext').addEventListener('click', () => { Sound.click(); Race.watchSwitch(1); });
  $('watchExit').addEventListener('click', () => { Sound.click(); Race.stopWatch(true); });
  $('overHome').addEventListener('click', () => { Sound.click(); goTitle(); });
  $('overChars').addEventListener('click', () => { Sound.click(); openSheet('chars'); });
  $('shareBtn').addEventListener('click', () => { Sound.click(); openShare(); });

  // poke the flier on the title screen
  const POKES = ['Hey!', 'Rude.', 'I’m hovering here!', 'Personal space!', 'That tickles!', 'Poke me again. I dare you.', 'I’m telling the camp counselor.', 'Boop received.', 'Okay, okay, I’m awake!'];
  $('pokeZone').addEventListener('pointerdown', (e) => {
    e.preventDefault(); Sound.init();
    const was = now() - idleSince > 25000;
    idleSince = now();
    if (P1.react) return;
    pokeCount++; save.stats.pokes++;
    const kinds = ['hop', 'spin', 'shake', 'flip'];
    P1.react = { kind: kinds[pokeCount % kinds.length], t: now(), dur: 650 };
    P1.speech = { text: was ? 'Okay, okay, I’m awake!' : pokeCount % 4 === 0 ? char.quips[(pokeCount / 4) % char.quips.length | 0] : POKES[(pokeCount - 1) % (POKES.length - 1)], until: now() + 1500 };
    Sound.boing(); burst(P1.dispX, P1.dispY, 8, 'star', 4);
    if (save.stats.pokes >= 10) { const a = P.grant(save, 'poke'); if (a) { toast('Badge earned', a.title, a.icon); sessionNew.badges++; if (save.pendingReveal.length) setTimeout(runReveals, 1400); } }
    persist();
  });

  // ---------------------------------------------------------------- toasts
  const toastQ = [];
  let toastBusy = false;
  function toast(small, big, icon, cls) { if (!save.settings.popText && (mode === 'play' || mode === 'countdown' || mode === 'dying' || mode === 'watch')) return; toastQ.push({ small, big, icon, cls }); if (!toastBusy) nextToast(); }
  function nextToast() {
    if (!$('reveal').hidden) { toastBusy = true; setTimeout(nextToast, 500); return; }
    const t = toastQ.shift(); if (!t) { toastBusy = false; return; }
    toastBusy = true;
    $('toasts').classList.toggle('bottom', mode === 'play' || mode === 'dying' || mode === 'countdown');
    $('toasts').classList.toggle('mid', mode === 'ready' || mode === 'watch');
    const el = document.createElement('div'); el.className = 'toast' + (t.cls ? ' ' + t.cls : '') + (t.small === 'Badge earned' || t.small === 'Perk unlocked' ? ' badge' : '');
    const i = document.createElement('i'); i.textContent = t.icon || '⭐';
    const sp = document.createElement('span'); const sm = document.createElement('small'); sm.textContent = t.small; const b = document.createElement('b'); b.textContent = t.big;
    sp.append(sm, b); el.append(i, sp); $('toasts').append(el);
    if (t.small === 'Badge earned') Sound.badge();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 360); nextToast(); }, 2100);
  }

  // ---------------------------------------------------------------- unlock ceremony
  function cardHTML(ch, o = {}) {
    const n = P.CHARACTERS.indexOf(ch) + 1, r = ch.rarity || 1, stars = '<b>' + '★'.repeat(r) + '</b>' + '☆'.repeat(5 - r), tot = String(P.CHARACTERS.length).padStart(2, '0');
    const lock = '<span class="tc-lock"><svg viewBox="0 0 24 24"><path d="M7 10V8a5 5 0 0 1 10 0v2h1.5v11h-13V10H7zm2.5 0h5V8a2.5 2.5 0 0 0-5 0v2z"/></svg></span>';
    const hide = o.locked && ch.secret, legend = ch.legendary || (ch.secret && !o.locked), holo = !legend && r >= 3 && !o.locked && !o.mystery; // rare cards get a holo foil
    return '<div class="tcard' + (o.locked ? ' locked' : '') + (hide ? ' secret' : '') + (legend ? ' legend' : '') + (holo ? ' holo' : '') + (o.mystery ? ' mystery' : '') + (o.selected ? ' selected' : '') + '" style="--cc:' + ch.color + '">' +
      '<span class="tc-stars">' + stars + '</span><span class="tc-no">' + String(n).padStart(2, '0') + '/' + tot + '</span>' +
      (hide ? '<span class="tc-q">?</span>' : '<img src="' + spriteURL(ch.sprite) + '" alt="">') + (o.locked && !hide ? lock : '') + (o.selected ? '<span class="tc-sel">Flying</span>' : '') +
      (o.price ? '<span class="tc-price"><i class="mi"></i>' + ch.cost + '</span>' : '') +
      '<span class="tc-name">' + (o.locked ? '? ? ?' : ch.name) + '</span></div>';
  }
  const Reveal = (() => {
    let cur = null, timer = 0, phase = 'idle', queue = [], back = null;
    const el = $('reveal');
    function open(ids, onClose) {
      queue = ids.slice(); back = onClose || null;
      next();
    }
    function next() {
      const id = queue.shift();
      if (!id) { close(); return; }
      cur = P.CHAR_BY_ID[id];
      el.hidden = false; el.classList.remove('lit');
      $('revealKicker').textContent = cur.secret ? 'Secret flier unlocked!' : cur.legendary ? 'Legendary flier unlocked!' : P.isShop(cur) ? 'Flier purchased!' : 'New flier unlocked!';
      $('revealKicker').style.animation = 'none'; void el.offsetWidth; $('revealKicker').style.animation = '';
      const wrap = $('revealCard');
      wrap.innerHTML = cardHTML(cur, { mystery: true });
      wrap.className = 'tcard-wrap charge';
      $('revealText').innerHTML = '';
      $('revealBtns').hidden = true; $('revealSkip').hidden = false;
      $('revealUse').querySelector('span').textContent = 'Fly as ' + cur.name;
      phase = 'charge';
      Sound.init(); Sound.drumroll(1.6);
      clearTimeout(timer); timer = setTimeout(burstNow, save.settings.reducedMotion ? 200 : 1650);
    }
    function burstNow() {
      if (phase !== 'charge') return;
      phase = 'shown'; clearTimeout(timer); Sound.stopRoll();
      const wrap = $('revealCard');
      // the card flips over in a flash of light: a white burst, a ring, a glint across the face, then sparkles that stay
      wrap.innerHTML = cardHTML(cur, {}) + (calm() ? '' : '<i class="rv-flash"></i><i class="rv-ring"></i><i class="rv-glint"></i>' + '<b class="rv-sp"></b>'.repeat(6));
      wrap.className = 'tcard-wrap burst';
      el.classList.add('lit');
      Sound.fanfare(true); haptic([30, 50, 30, 50, 80]);
      const r = wrap.getBoundingClientRect(), sr = stage.getBoundingClientRect();
      fxConfetti(cur.legendary ? 220 : 140, r.left - sr.left + r.width / 2, r.top - sr.top + r.height / 2, 1.1);
      if (cur.legendary || cur.secret) fxRain(120);
      const t = $('revealText');
      t.innerHTML = '';
      const h = document.createElement('h3'); h.textContent = cur.name;
      const p = document.createElement('p'); p.textContent = cur.bio;
      const q = document.createElement('span'); q.className = 'req'; q.textContent = cur.secret ? 'Unlocked by earning all ' + P.ACHIEVEMENTS.length + ' badges' : P.isShop(cur) ? 'Bought for ' + cur.cost + ' marshmallows' : cur.unlockAt ? 'Unlocked at ' + cur.unlockAt + ' points' : 'Starter';
      t.append(h, p, q);
      $('revealBtns').hidden = false; $('revealSkip').hidden = true;
      if (!save.seen.includes(cur.id)) save.seen.push(cur.id);
      save.pendingReveal = save.pendingReveal.filter((x) => x !== cur.id);
      persist();
    }
    function close() {
      outro(el, 'reveal', 450);
      el.hidden = true; phase = 'idle'; Sound.stopRoll();
      const cb = back; back = null; if (cb) cb();
    }
    el.addEventListener('pointerdown', (e) => { if (phase === 'charge' && !e.target.closest('button')) { e.preventDefault(); burstNow(); } });
    $('revealUse').addEventListener('click', () => {
      Sound.click(); save.selected = cur.id; char = cur; persist(); buildSprites();
      queue.length ? next() : (back = null, close(), afterUse());
    });
    $('revealLater').addEventListener('click', () => { Sound.click(); queue.length ? next() : close(); });
    function afterUse() {
      closeSheet();
      if (mode === 'over' || mode === 'dying' || mode === 'ready') { newRun(runMode === 'daily'); P1.dispY = 300; P1.dispX = C.x; setMode('ready'); $('ready').querySelector('.tips').hidden = true; }
      else refreshTitle();
    }
    return { open, skipOrUse() { if (phase === 'charge') burstNow(); else if (phase === 'shown') $('revealUse').click(); }, later() { if (phase === 'shown') $('revealLater').click(); }, get open_() { return !el.hidden; } };
  })();
  function runReveals() {
    if (!save.pendingReveal.length || !$('reveal').hidden) return;
    Reveal.open(save.pendingReveal.slice(), () => { if (mode === 'title') refreshTitle(); });
  }

  // ---------------------------------------------------------------- sheets
  let sheetKind = null, sheetOpening = 0;
  function openSheet(kind) {
    sheetKind = kind;
    const body = $('sheetBody'), sh = $('sheet');
    $('sheet').classList.toggle('tall', kind !== 'chars');
    sh.dataset.kind = kind; // header icon
    if (sh.hidden) { sh.classList.add('opening'); clearTimeout(sheetOpening); sheetOpening = setTimeout(() => sh.classList.remove('opening'), 1000); } // contents rise in once, on the way up
    if (kind === 'chars') { $('sheetTitle').textContent = 'Fliers'; body.innerHTML = charsHTML(); sessionNew.chars.clear(); }
    else if (kind === 'race') { $('sheetTitle').textContent = 'Race friends'; body.innerHTML = Race.html(); }
    else if (kind === 'badges') { $('sheetTitle').textContent = 'Merit badges'; body.innerHTML = badgesHTML(); sessionNew.badges = 0; }
    else { $('sheetTitle').textContent = 'Settings'; body.innerHTML = settingsHTML(); }
    syncTogs(body);
    $('sheet').hidden = false; body.scrollTop = 0;
    if (kind === 'race') { Race.render(); Updates.check(15000); }
    if (mode === 'title') refreshTitle();
  }
  function closeSheet() { outro($('sheet'), 'sheet', 450); $('sheet').hidden = true; $('sheet').classList.remove('opening'); sheetKind = null; if (mode === 'title') refreshTitle(); }
  $('sheetClose').addEventListener('click', () => { Sound.click(); closeSheet(); });
  $('sheet').addEventListener('pointerdown', (e) => { if (e.target === $('sheet')) closeSheet(); });
  $('sheet').addEventListener('pointerdown', () => $('sheet').classList.remove('opening'), true); // touching it settles the intro

  function slotHTML(ch) {
    const owned = save.unlocked.includes(ch.id), isSel = ch.id === save.selected, shop = P.isShop(ch);
    const locked = !owned && !shop; // shop fliers are shown in full: you get to see what you're buying
    let h = '<div class="cslot' + (ch.legendary || ch.secret ? ' wide' : '') + '" style="position:relative">';
    if (sessionNew.chars.has(ch.id)) h += '<span class="new-tag">New!</span>';
    const label = owned ? ch.name : shop ? ch.name + ', costs ' + ch.cost + ' marshmallows' : ch.secret ? 'Secret flier, earn every badge' : 'Locked flier, score ' + ch.unlockAt;
    h += '<button class="tcard-btn" data-char="' + ch.id + '" style="all:unset;display:block;cursor:pointer" aria-label="' + label + '">' + cardHTML(ch, { locked, selected: isSel, price: shop && !owned }) + '</button>';
    if (owned) {
      h += '<div class="cinfo">' + ch.tagline + '<br>Best: <b>' + (save.bestByChar[ch.id] || 0) + '</b></div>';
      h += '<button class="btn' + (isSel ? ' on' : '') + '" data-pick="' + ch.id + '">' + (isSel ? 'Flying' : 'Fly') + '</button>';
    } else if (shop) {
      const bank = P.wallet(save), pct = Math.min(100, (bank / ch.cost) * 100);
      h += '<div class="cinfo">' + ch.tagline + '<div class="cbar"><i style="width:' + pct + '%"></i></div></div>';
      h += bank >= ch.cost ? '<button class="btn buy" data-buy="' + ch.id + '">Buy \u00b7 <i class="mi"></i>' + ch.cost + '</button>' : '<button class="btn buy" disabled>Need ' + (ch.cost - bank) + ' more</button>';
    } else if (ch.secret) {
      const n = P.earnedCount(save), tot = P.ACHIEVEMENTS.length;
      h += '<div class="cinfo">Earn every badge: <b>' + n + '/' + tot + '</b><div class="cbar"><i style="width:' + Math.min(100, (n / tot) * 100) + '%"></i></div></div>';
    } else {
      const pct = Math.min(100, (save.best / ch.unlockAt) * 100);
      h += '<div class="cinfo">Score <b>' + ch.unlockAt + '</b> in one flight<div class="cbar"><i style="width:' + pct + '%"></i></div></div>';
    }
    return h + '</div>';
  }
  function charsHTML() {
    let h = '<p class="sheet-sub">A new flier unlocks every 50 points in a single flight. Your best: <b>' + save.best + '</b></p>';
    h += '<div class="cards">' + P.SCORE_CHARS.map(slotHTML).join('') + '</div>';
    h += '<div class="shop-head"><h3>Marshmallow shop</h3><span class="chip chip-mallow"><i class="mi"></i><b>' + P.wallet(save) + '</b></span></div>';
    h += '<p class="sheet-sub">Every golden marshmallow you grab goes in the bank. Spend them here.</p>';
    h += '<div class="cards">' + P.SHOP_CHARS.map(slotHTML).join('') + '</div>';
    const secretOwned = P.SECRET_CHARS.every((c) => save.unlocked.includes(c.id));
    h += '<div class="shop-head"><h3>Secret flier</h3></div><p class="sheet-sub">' + (secretOwned ? 'You earned every badge. Respect.' : 'Earn every merit badge to find out who this is.') + '</p>';
    return h + '<div class="cards">' + P.SECRET_CHARS.map(slotHTML).join('') + '</div>';
  }
  function badgesHTML() {
    const n = P.earnedCount(save), tot = P.ACHIEVEMENTS.length;
    const hues = ['#ff5d73', '#ff9f1c', '#2ed3a0', '#3fb4ff', '#7a5cff', '#ff6fb5', '#21b6a8'];
    const sec = P.SECRET_CHARS[0], secOwned = sec && save.unlocked.includes(sec.id);
    let h = '<div class="badge-sum"><b>' + n + '/' + tot + '</b><div class="cbar"><i style="width:' + (n / tot) * 100 + '%"></i></div></div>';
    h += '<p class="sheet-sub">' + (secOwned ? 'Every badge earned: the ' + sec.name + ' has joined your fliers!' : 'Earn every badge to unlock a secret flier.') + '</p><div class="badges">';
    P.ACHIEVEMENTS.forEach((a, i) => {
      const got = !!save.achievements[a.id];
      h += '<div class="bdg' + (got ? '' : ' locked') + '"><span class="patch" style="--pc:' + hues[i % hues.length] + '">' + a.icon + '</span><b>' + a.title + '</b><small>' + a.desc + '</small></div>';
    });
    h += '</div><div class="perks"><h3>Perks</h3><p class="sheet-sub">Earn badges to unlock silly extras.</p><div class="set-box">';
    for (const p of P.PERKS) {
      const ok = P.perkUnlocked(save, p.id);
      h += '<label class="tog' + (ok ? '' : ' locked') + '"><input type="checkbox" data-set="' + p.id + '"' + (save.settings[p.id] && ok ? ' checked' : '') + (ok ? '' : ' disabled') + '><span>' + p.title + '<small>' + (ok ? p.desc : 'Earn ' + p.needs + ' badges to unlock') + '</small></span></label>';
    }
    return h + '</div></div>';
  }
  function settingsHTML() {
    const row = (key, title, sub) => '<label class="tog"><input type="checkbox" data-set="' + key + '"' + (save.settings[key] ? ' checked' : '') + '><span>' + title + '<small>' + sub + '</small></span></label>';
    let h = '<div class="set-box">' + row('sfx', 'Sound effects', 'Flaps, dings and bonks') + row('music', 'Music', 'Camp tunes that speed up with you') + row('haptics', 'Vibration', 'Buzz on crashes and unlocks (where supported)') + row('reducedMotion', 'Reduce motion', 'No screen shake or flashes') + row('popText', 'Text while flying', 'Pop-up words, banners, name tags and the unlock bar. Your score stays.') + '</div>';
    h += '<div class="set-box">';
    for (const p of P.PERKS) { const ok = P.perkUnlocked(save, p.id); h += '<label class="tog' + (ok ? '' : ' locked') + '"><input type="checkbox" data-set="' + p.id + '"' + (save.settings[p.id] && ok ? ' checked' : '') + (ok ? '' : ' disabled') + '><span>' + p.title + '<small>' + (ok ? p.desc : 'Earn ' + p.needs + ' badges to unlock') + '</small></span></label>'; }
    h += '<label class="tog"><input type="checkbox" data-fps' + (fpsShow ? ' checked' : '') + '><span>Show FPS<small>Frame-rate meter for the curious</small></span></label></div>';
    h += '<h3 class="set-h">How to play</h3><p class="about">Tap, click or press <b>Space</b> to flap. Fly through the gaps. <b>Only your face counts</b> for crashes; the hair is decorative. Golden marshmallows are <b>+1</b> and go in your bank to buy shop fliers, bubbles save you from one crash, bobbing teal pipes move, and purple chompers bite. A new flier unlocks every <b>50 points</b>. <b>Daily Flight</b> is the same course for everyone each day, with a ghost of your best try. <b>Race</b> lets friends fly the same course at the same time on their own phones.</p>';
    const n = (v) => v.toLocaleString(), mins = Math.floor(save.stats.ticks / 3600), air = mins >= 60 ? Math.floor(mins / 60) + ' h ' + (mins % 60) + ' min' : mins > 0 ? mins + ' min' : 'under a minute';
    h += '<h3 class="set-h">Your progress</h3><p class="about">' + n(save.stats.runs) + (save.stats.runs === 1 ? ' flight' : ' flights') + ' · ' + n(save.stats.totalScore) + ' total points · ' + n(save.stats.mallows) + ' marshmallows collected · ' + air + ' in the air. Every flight counts, even ones you quit. Saved on this device' + (Cloud.ref ? ' and to your Claude account' : '') + '.</p>';
    h += '<div class="danger-row"><button class="btn btn-danger" id="resetBtn">Reset progress</button></div>';
    return h;
  }
  function syncTogs(root) { root.querySelectorAll('.tog').forEach((l) => { const i = l.querySelector('input'); l.classList.toggle('on', !!(i && i.checked)); }); }
  function applySettings() {
    Sound.apply();
    document.body.classList.toggle('rm', save.settings.reducedMotion); document.body.classList.toggle('notext', !save.settings.popText);
    if (!save.settings.popText) pops.length = 0; // words already floating vanish too
    if (save.settings.music) Music.start(); else Music.stop();
  }
  $('sheetBody').addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'raceNick') { Race.setNick(t.value); return; }
    if (t.dataset.fps !== undefined) { fpsShow = t.checked; fpsEl.hidden = !fpsShow; syncTogs($('sheetBody')); return; }
    const key = t.dataset.set; if (!key) return;
    save.settings[key] = t.checked; persist(); applySettings();
    if (key === 'bigHead') buildSprites();
    Sound.click(); syncTogs($('sheetBody'));
  });
  $('sheetBody').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'raceCode') { e.preventDefault(); $('raceJoin').click(); }
    else if (e.target.id === 'raceNick') { e.preventDefault(); e.target.blur(); }
  });
  $('sheetBody').addEventListener('click', (e) => {
    if (sheetKind === 'race' && Race.onClick(e)) return;
    const pick = e.target.closest('[data-pick]'), card = e.target.closest('[data-char]');
    if (e.target.id === 'resetBtn') {
      const b = e.target;
      if (b.dataset.armed) {
        try { for (const k of [SAVE_KEY, 'flappy-lab-Camp Guy', 'flappy-lab-Couch Guy']) localStorage.removeItem(k); } catch (err) { /* storage blocked */ }
        save = P.sanitize(null); persist(); onSaveReplaced(); closeSheet(); toast('Progress reset', 'Fresh start!', '\u{1F9F9}');
      }
      else { b.dataset.armed = '1'; b.textContent = 'Tap again to erase everything'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Reset progress'; } }, 3500); }
      return;
    }
    const buyBtn = e.target.closest('[data-buy]');
    if (buyBtn) {
      if (!buyBtn.dataset.armed) {
        buyBtn.dataset.armed = '1'; buyBtn.textContent = 'Tap again to buy'; Sound.click();
        setTimeout(() => { if (buyBtn.isConnected && buyBtn.dataset.armed) $('sheetBody').innerHTML = charsHTML(); }, 3500);
        return;
      }
      const bid = buyBtn.dataset.buy, res = P.buy(save, bid);
      if (!res.ok) { Sound.nope(); $('sheetBody').innerHTML = charsHTML(); return; }
      persist(); Sound.kaching(); haptic([15, 30, 15]);
      if (res.achievement) { sessionNew.badges++; setTimeout(() => toast('Badge earned', res.achievement.title, res.achievement.icon), 300); }
      closeSheet();
      Reveal.open(save.pendingReveal.slice(), () => { if (mode === 'title') refreshTitle(); }); // the purchase, plus the secret if that was the last badge
      return;
    }
    const id = (pick && pick.dataset.pick) || (card && card.dataset.char);
    if (!id) return;
    const ch = P.CHAR_BY_ID[id];
    if (!save.unlocked.includes(id)) { Sound.nope(); const c = card && card.querySelector('.tcard'); if (c) { c.classList.remove('wiggle'); void c.offsetWidth; c.classList.add('wiggle'); } return; }
    save.selected = id; char = ch; persist();
    Sound.boing(); haptic(15);
    $('sheetBody').innerHTML = charsHTML();
    P1.react = { kind: 'hop', t: now(), dur: 600 };
    if (mode === 'title') { P1.speech = { text: ch.quips[0], until: now() + 1600 }; refreshTitle(); }
  });

  // ---------------------------------------------------------------- share card
  // A 1080x1350 postcard of the flight: the same camp world, painted at print resolution in the light the flight
  // ended in, the flier flying over it with crisp wings, and the score on a sticker.
  async function makeCard() {
    const run = lastRun; if (!run) return null;
    const W = 1080, H = 1350, c = mk(W, H), g = c.getContext('2d');
    const ch = P.CHAR_BY_ID[run.character] || char;
    const ti = todS.t < 0.5 ? todS.a.i : todS.b.i, T = TOD[ti], night = ti === 2;
    const K = 2.7, Y0 = 640 - H / K;                          // world units -> card pixels; the card shows world y Y0..640
    const cy = (y) => (y - Y0) * K;
    const PP = { i: ti, night, dusk: ti === 1 || ti === 3, c: (h, d, em) => rgba(gradeRGB(h, d, ti, em)), l: (h, d) => rgba(gradeRGB(h, d, ti, false, true)) };
    // sky, stars or sun, glow and clouds
    const sky = g.createLinearGradient(0, 0, 0, cy(WATER));
    sky.addColorStop(0, T.zen); sky.addColorStop(0.42, T.mid); sky.addColorStop(1, T.hor);
    g.fillStyle = sky; g.fillRect(0, 0, W, cy(WATER) + 2);
    if (night) {
      const R = seeded(7);
      for (let i = 0; i < 190; i++) { g.globalAlpha = 0.35 + R() * 0.65; g.fillStyle = R() < 0.2 ? '#ffe9a8' : '#ffffff'; g.beginPath(); g.arc(R() * W, R() * cy(380), R() < 0.12 ? 3 : 1.2 + R() * 1.3, 0, TAU); g.fill(); }
      g.globalAlpha = 1;
      const moon = paintMoon(K); g.drawImage(moon, 150 - moon.width / 2, 330 - moon.height / 2);
    }
    const sunAt = [null, [1005, cy(304)], null, [1000, cy(308)]][ti];   // a low sun peeking in from the right (midday: the rays do the job)
    g.drawImage(WORLD.glow[ti], (sunAt ? sunAt[0] - 200 : 540) - 1000, cy(WATER) - 560, 2000, 600);
    if (sunAt) { const sun = paintSun(SUN_PAL[ti], K * 0.8); g.drawImage(sun, sunAt[0] - sun.width / 2, sunAt[1] - sun.height / 2); }
    for (const [n, x, y, sc] of [[2, -60, 520, 1], [1, 760, 640, 0.85], [0, 300, 980, 0.7]]) {
      const cl = paintCloud(n, CLOUD_PAL[ti], K * sc).c; g.globalAlpha = night ? 0.85 : 1; g.drawImage(cl, x, y - cl.height); g.globalAlpha = 1;
    }
    // the world, at print resolution: the camp window is chosen so the cabin sits in the middle
    g.fillStyle = (() => { const lg = g.createLinearGradient(0, cy(WATER), 0, cy(WATER + 76)); lg.addColorStop(0, T.lake); lg.addColorStop(1, T.lake2); return lg; })();
    g.fillRect(0, cy(WATER), W, H - cy(WATER));
    const span = 400;
    for (const [key, off, squash, paint] of [['far', 120, 0.42, paintFar], ['near', 230, 0.5, paintNear], ['hills', 300, 0.62, paintHills], ['camp', 330, 0, paintCamp], ['bush', 60, 0, paintBushes]]) {
      const [sc2, sg] = stripCanvas(key, K, span); sg.translate(-off, 0); paint(sg, PP);
      if (squash) bakeReflection(sc2, key, PP, squash);
      g.drawImage(sc2, 0, cy(STRIPS[key].y));
      if (key === 'hills') {   // the sun's glitter path on the water
        if (sunAt && ti !== 0) { g.fillStyle = T.shine; for (let i = 0; i < 9; i++) { const w = (14 + i * 9) * (0.6 + 0.4 * Math.abs(Math.sin(i * 2.3))); g.globalAlpha = 0.8 * (1 - i / 11); g.fillRect(sunAt[0] - w / 2 + Math.sin(i * 1.7) * 6, cy(WATER + 3 + i * 4.5 + i * i * 0.55), w, 4); } g.globalAlpha = 1; }
      }
      if (key === 'camp') {    // flag, fire and smoke, frozen mid-flutter
        const x = (wx) => (wx - off) * K, base = CAMP.base + 1, top = cy(base - 102), fx = x(CAMP.flag + 1.2);
        g.fillStyle = rgba(gradeRGB('#ffd23f', 0.16, ti)); g.beginPath(); g.moveTo(fx, top);
        for (let i = 1; i <= 4; i++) g.lineTo(fx + i * 7.5 * K, top + (i * 1.6 + Math.sin(-i * 0.9) * i * 0.9) * K);
        for (let i = 4; i >= 0; i--) g.lineTo(fx + i * 7.5 * K, top + (18 - i * 1.6 + Math.sin(-i * 0.9) * i * 0.9) * K);
        g.closePath(); g.fill();
        const ex = x(CAMP.fire), ey = cy(base - 2);
        if (night || PP.dusk) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = night ? 0.85 : 0.4; g.drawImage(WORLD.fire, ex - 40 * K, ey - 42 * K, 80 * K, 80 * K); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
        g.fillStyle = '#ff7a2b'; g.beginPath(); g.moveTo(ex - 7 * K, ey); g.quadraticCurveTo(ex - 6 * K, ey - 9 * K, ex - K, ey - 15 * K); g.quadraticCurveTo(ex + K, ey - 8 * K, ex + 3 * K, ey - 12 * K); g.quadraticCurveTo(ex + 7 * K, ey - 6 * K, ex + 7 * K, ey); g.closePath(); g.fill();
        g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(ex - 3.5 * K, ey); g.quadraticCurveTo(ex - 2 * K, ey - 6 * K, ex + 0.5 * K, ey - 9 * K); g.quadraticCurveTo(ex + 3.5 * K, ey - 4 * K, ex + 3.5 * K, ey); g.closePath(); g.fill();
        for (let i = 0; i < 4; i++) { const p = (i + 0.5) / 4, r = (4 + p * 9) * K; g.globalAlpha = (1 - p) * (night ? 0.2 : 0.4); g.drawImage(WORLD.puff, x(CAMP.cabin + 20.5) + p * 16 * K - r, cy(base - 71) - p * 46 * K - r, r * 2, r * 2); }
        g.globalAlpha = 1;
      }
    }
    const ground = paintGround(PP, 60, K);
    for (let x = -40; x < W; x += ground.width) g.drawImage(ground, x, cy(C.floor - GROUND_LIP));
    // sunburst behind the flier
    const fx0 = W / 2, fy0 = 790;
    g.save(); g.translate(fx0, fy0);
    const rays = g.createRadialGradient(0, 0, 60, 0, 0, 560), rc = night ? '200,210,255' : '255,255,255';
    rays.addColorStop(0, 'rgba(' + rc + ',' + (night ? 0.12 : 0.22) + ')'); rays.addColorStop(1, 'rgba(' + rc + ',0)');
    g.fillStyle = rays;
    for (let i = 0; i < 18; i++) { g.rotate(TAU / 18); g.beginPath(); g.moveTo(0, 0); g.lineTo(-60, -620); g.lineTo(60, -620); g.closePath(); g.fill(); }
    g.restore();
    // the flier, wings out
    const im = IMG[ch.sprite], size = 400, k = size / SPR;
    if (im) {
      g.save(); g.translate(fx0, fy0); g.rotate(-0.06); g.scale(k, k);
      g.fillStyle = 'rgba(29,20,66,0.18)'; g.beginPath(); g.ellipse(4, SPR * 0.62, SPR * 0.34, SPR * 0.07, 0, 0, TAU); g.fill();
      for (const side of [-1, 1]) { g.save(); g.scale(side, 1); g.translate(SPR * 0.3, SPR * 0.02); g.rotate(-0.5); g.translate(-2, -30 * 0.72); paintWing(g); g.restore(); }
      g.imageSmoothingQuality = 'high'; g.drawImage(im, -SPR / 2, -SPR / 2, SPR, SPR);
      if (ch.legendary) { g.save(); g.translate(-20, -SPR * 0.5 - 28 * 0.55); paintCrown(g); g.restore(); }
      g.restore();
    }
    const label = (txt, x, y, size, fill, lw, maxW) => { g.font = size + 'px "Lilita One","Arial Rounded MT Bold",sans-serif'; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = lw || size * 0.2; g.strokeStyle = INK; g.strokeText(txt, x, y, maxW); g.fillStyle = fill; g.fillText(txt, x, y, maxW); };
    // logo
    g.save(); g.translate(W / 2, 140); g.rotate(-0.025);
    g.font = '128px "Lilita One","Arial Rounded MT Bold",sans-serif'; g.textAlign = 'center'; g.lineJoin = 'round';
    g.lineWidth = 30; g.strokeStyle = INK; g.strokeText('Flappy Fellas', 0, 10); g.fillStyle = INK; g.fillText('Flappy Fellas', 0, 10);
    const lgr = g.createLinearGradient(0, -100, 0, 0); lgr.addColorStop(0, '#fff27a'); lgr.addColorStop(0.55, '#ffc21f'); lgr.addColorStop(1, '#ff8a1f');
    g.lineWidth = 22; g.strokeText('Flappy Fellas', 0, 0); g.fillStyle = lgr; g.fillText('Flappy Fellas', 0, 0);
    g.restore();
    // score sticker
    const px = 130, py = 196, pw = W - 260, ph = 268, best = runInfo && run.mode !== 'daily' && runInfo.newBest && run.score > 0;
    g.fillStyle = INK; rr(g, px, py + 16, pw, ph, 46); g.fill();
    g.fillStyle = '#fff8ec'; g.strokeStyle = INK; g.lineWidth = 8; rr(g, px, py, pw, ph, 46); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(29,20,66,0.13)'; g.lineWidth = 4; g.setLineDash([16, 14]); rr(g, px + 18, py + 18, pw - 36, ph - 36, 32); g.stroke(); g.setLineDash([]);
    label(String(run.score), W / 2, py + 158, 158, best ? '#ffd23f' : '#ffffff', 24);
    g.font = '900 36px Nunito, system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#5b5480';
    g.fillText(ch.name + (run.mode === 'daily' ? '  ·  Daily ' + run.date : '') + (best ? '  ·  New best!' : ''), W / 2, py + 204, pw - 80);
    g.font = '800 33px Nunito, system-ui, sans-serif'; g.fillStyle = INK;
    g.fillText('“' + $('quip').textContent + '”', W / 2, py + 244, pw - 80);
    const tiers = [[200, 'LEGEND', '#ff5d73'], [100, 'PLATINUM', '#6fb7ff'], [50, 'GOLD', '#ffcd2e'], [25, 'SILVER', '#c3ccd8'], [10, 'BRONZE', '#d9822b']];
    const tier = tiers.find(([n]) => run.score >= n);
    if (tier) { g.save(); g.translate(px + pw - 30, py + 8); g.rotate(0.12); g.fillStyle = INK; rr(g, -152, -30, 194, 68, 34); g.fill(); g.fillStyle = tier[2]; g.strokeStyle = INK; g.lineWidth = 6; rr(g, -152, -36, 194, 68, 34); g.fill(); g.stroke(); g.fillStyle = INK; g.font = '36px "Lilita One",sans-serif'; g.textAlign = 'center'; g.fillText(tier[1], -55, 11); g.restore(); }
    // stats and the camp name on the ground
    const secs = Math.round(run.ticks / 60), stats = [Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') + ' in the air'];
    if (run.perfects) stats.push(run.perfects + ' perfect');
    if (run.mallows) stats.push(run.mallows + (run.mallows === 1 ? ' marshmallow' : ' marshmallows'));
    g.textAlign = 'center'; g.lineJoin = 'round';
    g.font = '900 34px Nunito, system-ui, sans-serif'; g.lineWidth = 9; g.strokeStyle = 'rgba(29,20,66,0.55)'; g.strokeText(stats.join('  ·  '), W / 2, H - 70); g.fillStyle = '#ffffff'; g.fillText(stats.join('  ·  '), W / 2, H - 70);
    g.font = '900 28px Nunito, system-ui, sans-serif'; g.strokeText('Camp Anawanna Arcade', W / 2, H - 26); g.fillStyle = '#fff3c4'; g.fillText('Camp Anawanna Arcade', W / 2, H - 26);
    return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
  }
  let shareBlob = null, shareURL = '';
  async function openShare() {
    const blob = await makeCard(); if (!blob) return;
    shareBlob = blob; if (shareURL) URL.revokeObjectURL(shareURL);
    shareURL = URL.createObjectURL(blob);
    $('shareImg').src = shareURL;
    $('share').hidden = false;
    const btn = $('shareSave'); btn.hidden = true;
    let dl = null;
    try { if (window.claude && window.claude.use) dl = await window.claude.use('downloads'); } catch (e) { dl = null; }
    const canShare = !window.claude && navigator.canShare && navigator.canShare({ files: [new File([blob], 'flight.png', { type: 'image/png' })] });
    if (dl || canShare || !window.claude) {
      btn.hidden = false;
      btn.querySelector('span').textContent = canShare ? 'Share' : 'Save image';
      btn.onclick = async () => {
        const name = 'flappy-fellas-' + lastRun.score + '.png';
        try {
          if (dl) { await dl.save({ filename: name, data: shareBlob }); $('shareHint').textContent = 'Saved!'; }
          else if (canShare) await navigator.share({ files: [new File([shareBlob], name, { type: 'image/png' })], title: 'Flappy Fellas' });
          else { const a = document.createElement('a'); a.href = shareURL; a.download = name; document.body.append(a); a.click(); a.remove(); }
        } catch (e) { $('shareHint').textContent = 'Long-press (or right-click) the card to save it.'; }
      };
    }
  }
  $('shareClose').addEventListener('click', () => { Sound.click(); outro($('share'), 'dim'); $('share').hidden = true; });

  function onSaveReplaced() {
    char = char0(); buildSprites();
    if (mode === 'title') refreshTitle();
    if (sheetKind) openSheet(sheetKind);
    applySettings();
  }

  // ---------------------------------------------------------------- updates (public site)
  // Browsers may keep GitHub Pages files for ~10 minutes, and a tab left open keeps running whatever it loaded.
  // Races need everyone on the same version, so the game asks the site which version is current (version.json,
  // written by build.js next to the id stamped into index.html) and swaps itself for the new one: by itself
  // right after opening, when there's nothing to lose, or with one tap later on.
  const BUILD = (document.querySelector('meta[name="ff-build"]') || {}).content || '';
  const Updates = (() => {
    const can = !!BUILD && !window.claude && /^https?:$/.test(location.protocol);
    const bootAt = now();
    let latest = '', checkedAt = -1e9;
    const stale = () => !!latest && latest !== BUILD;
    // a new address skips every cache on the way (browser and CDN); the page tidies it away after loading
    function apply() {
      if (!can) { location.reload(); return; }
      try { sessionStorage.setItem('ff-update', latest); } catch (e) { /* storage off */ }
      location.replace(location.pathname + '?v=' + encodeURIComponent(latest || 'new') + location.hash);
    }
    async function check(maxAge) {
      if (!can) return false;
      if (now() - checkedAt < (maxAge == null ? 60000 : maxAge)) return stale();
      checkedAt = now();
      try {
        const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if (j && typeof j.build === 'string' && /^[0-9a-f]{6,40}$/.test(j.build)) latest = j.build;
      } catch (e) { /* offline, or no version file: just keep playing */ }
      if (stale()) {
        let tried = ''; try { tried = sessionStorage.getItem('ff-update') || ''; } catch (e) { /* storage off */ }
        // just opened and nothing going on yet: switch straight away (once per version, so it can never loop)
        const idle = mode === 'title' && $('reveal').hidden && $('share').hidden && ($('sheet').hidden || sheetKind === 'race') && !Race.inRoom();
        if (tried !== latest && now() - bootAt < 8000 && idle) { apply(); return true; }
      }
      $('updateBtn').hidden = !stale();
      if (sheetKind === 'race') Race.render();
      return stale();
    }
    function init() {
      if (/[?&]v=/.test(location.search)) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* fine */ } }
      if (!can) return;
      $('updateBtn').addEventListener('click', () => { Sound.click(); apply(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
      check(0);
    }
    return { init, check, apply, stale, get latest() { return latest; } };
  })();

  const PUBLIC_SITE = 'https://pixelgravity79.github.io/boom-2/';
  /*PUBLIC-RELAY-START*/
  // ---------------------------------------------------------------- public race transport (outside claude.ai)
  // No accounts and no sign-in: race status goes through a free public MQTT broker (a tiny message relay).
  // It offers the same small API the Race code uses from claude.ai's room: presence, peers, onPeers, join, leave.
  // Only nicknames, character ids, positions (with flap timings) and scores are sent.
  const MQTT_LIB = 'https://cdn.jsdelivr.net/npm/mqtt@5.16.1/dist/mqtt.min.js';
  const MQTT_NS = 'flappyfellas-q7x2/v1/';
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (window.mqtt) { res(); return; }
      const sc = document.createElement('script'); sc.src = src; sc.async = true;
      sc.onload = () => (window.mqtt ? res() : rej(new Error('no mqtt'))); sc.onerror = () => rej(new Error('load failed'));
      document.head.append(sc);
    });
  }
  function tryBroker(url) {
    return new Promise((res, rej) => {
      const c = window.mqtt.connect(url, { clientId: 'ff_' + Math.random().toString(36).slice(2, 12), clean: true, keepalive: 30, connectTimeout: 7000, reconnectPeriod: 0 });
      const t = setTimeout(() => { c.end(true); rej(new Error('timeout')); }, 8000);
      c.once('connect', () => { clearTimeout(t); c.options.reconnectPeriod = 2500; res(c); });
      c.once('error', (e) => { clearTimeout(t); c.end(true); rej(e); });
    });
  }
  // Connect to every broker at once and use all that answer: two players meet as long as they share at least
  // one broker (with a first-come pick, a phone whose network blocks broker A ends up alone on broker B).
  async function connectPublicRoom() {
    await loadScript(MQTT_LIB);
    const brokers = Array.isArray(window.FLAPPY_MQTT_URLS) ? window.FLAPPY_MQTT_URLS : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
    return new Promise((resolve, reject) => {
      let room = null, left = brokers.length;
      for (const url of brokers) {
        tryBroker(url).then((c) => { if (!room) { room = publicRoom(); resolve(room); } room.addClient(c); })
          .catch(() => {})
          .finally(() => { if (--left === 0 && !room) reject(new Error('no broker reachable')); });
      }
    });
  }
  function publicRoom() {
    const me = 'p' + Math.random().toString(36).slice(2, 12), rooms = new Map(), clients = [];
    const freezeObj = (o) => Object.freeze(Object.assign({}, o));
    const publish = (topic, body) => { for (const c of clients) if (c.connected) c.publish(topic, body); };
    function onMessage(topic, buf) {
      const st = rooms.get(topic.slice(MQTT_NS.length)); if (!st) return;
      let m; try { m = JSON.parse(String(buf)); } catch (e) { return; }
      if (!m || typeof m.p !== 'string' || m.p.length > 24 || m.p === me) return;
      if (m.t === 'bye') { if (st.others.delete(m.p)) st.fire(); return; }
      const presence = m.s && typeof m.s === 'object' && !Array.isArray(m.s) ? m.s : {};
      st.others.set(m.p, { presence, at: Date.now() }); st.fire();
      if (m.t === 'hello') st.soon(); // answer newcomers (once, even when the hello arrives through two brokers)
    }
    function addClient(c) {
      clients.push(c);
      c.on('message', onMessage);
      // after a dropped connection the broker forgets subscriptions (clean session): re-subscribe and say hello
      c.on('connect', () => { for (const st of rooms.values()) c.subscribe(MQTT_NS + st.name, () => st.hello()); });
      for (const st of rooms.values()) c.subscribe(MQTT_NS + st.name, () => st.hello());
    }
    setInterval(() => {
      const t = Date.now();
      for (const st of rooms.values()) {
        let gone = false;
        for (const [p, v] of st.others) if (t - v.at > 9000) { st.others.delete(p); gone = true; }
        if (gone) st.fire();
        if (t - st.sentAt > 2500) st.send('pres'); // heartbeat
      }
    }, 1000);
    window.addEventListener('pagehide', () => { for (const st of rooms.values()) st.send('bye'); });
    function open(name) {
      const st = { name, mine: {}, mineAt: Date.now(), others: new Map(), handlers: new Set(), snapshot: Object.freeze([]), sentAt: 0, pend: 0, fireT: 0 };
      st.send = (kind) => { st.sentAt = Date.now(); publish(MQTT_NS + name, JSON.stringify(kind === 'bye' ? { p: me, t: 'bye' } : { p: me, t: kind, s: st.mine })); };
      st.soon = () => { const wait = 33 - (Date.now() - st.sentAt); if (wait <= 0) st.send('pres'); else if (!st.pend) st.pend = setTimeout(() => { st.pend = 0; st.send('pres'); }, wait); };
      st.hello = () => { st.sentAt = Date.now(); publish(MQTT_NS + name, JSON.stringify({ p: me, t: 'hello', s: st.mine })); };
      st.snap = () => {
        const arr = [Object.freeze({ peer: me, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: freezeObj(st.mine), updatedAt: st.mineAt })];
        for (const [peer, v] of st.others) arr.push(Object.freeze({ peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: freezeObj(v.presence), updatedAt: v.at }));
        return (st.snapshot = Object.freeze(arr));
      };
      st.fire = () => { if (st.fireT) return; st.fireT = setTimeout(() => { st.fireT = 0; const peers = st.snap(); for (const h of st.handlers) h({ peers, joined: [], left: [], updated: [] }); }, 15); };
      st.api = {
        name,
        presence(patch) {
          for (const k of Object.keys(patch)) { if (patch[k] === null) delete st.mine[k]; else st.mine[k] = patch[k]; }
          st.mineAt = Date.now();
          st.soon(); // at most ~30 updates a second per room
          st.fire();
          return Promise.resolve();
        },
        peers: () => st.snapshot,
        onPeers(h) { st.handlers.add(h); setTimeout(() => h({ peers: st.snap(), joined: [], left: [], updated: [] }), 0); return () => st.handlers.delete(h); },
        connected: () => clients.some((c) => c.connected),
        leave() { st.send('bye'); for (const c of clients) c.unsubscribe(MQTT_NS + name); rooms.delete(name); st.handlers.clear(); return Promise.resolve(); },
      };
      rooms.set(name, st);
      for (const c of clients) c.subscribe(MQTT_NS + name, () => st.hello());
      return st;
    }
    const lobby = open('lobby');
    return Object.assign({}, lobby.api, { isPublic: true, addClient, join: async (name) => (rooms.get(name) || open(name)).api });
  }

  /*PUBLIC-RELAY-END*/
  // ---------------------------------------------------------------- live races between devices (claude.ai `room` capability, or the public relay above)
  // Everything travels in presence (no event topics), so every viewer the platform admits can race.
  // Presence in a race room: { ff:1, v, nick, ch, j (join time), st: wait|fly|out, rid, d (distance), y, sc, sh, race? (host only: {id, seed}) }
  // plus, from protocol v3 (netplay.js): k (sim tick), y0 (start height), fb + f (flap ticks of the last 3 s), vy, iv.
  // v3 opponents are replayed through their own engine (exact heights and flap timing); v2 ones are drawn from their positions.
  const NET = window.FlappyNet;
  const Race = (() => {
    const R = { avail: null, why: '', room: null, rm: null, code: '', nick: '', j: 0, joinT: 0, players: [], open: [], lastRace: null, rid: null, seed: 0, smooth: new Map(), lastBoard: 0, myOut: false, pending: null, invite: '', trail: new Map(), watch: null, watchRid: null,
      reps: new Map(), repList: [], advT: -1e9, snd: NET.sender(), lobbyKey: null };
    const NICK_KEY = 'flappy-fellas-nick';
    const RACE_V = 3; // race protocol version, sent in presence so a newer game can spot an older one in the room (v3 games still read v2 peers)
    const SITE = PUBLIC_SITE.replace(/^https:\/\//, '').replace(/\/$/, '');
    const clean = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff<>]/g, '').trim().slice(0, n || 16);
    const fin = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : d);
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    // where each opponent is drawn this frame (kind 0 side by side, 1 spectating others, 2 the watched flier; at = the
    // course distance at the screen's flier column). Only tools/race-netbench.js listens: off unless it sets window.__raceProbe
    const probe = (kind, peer, x, y, at) => { const f = window.__raceProbe; if (f) f(kind, peer, x, y, at); };
    function view(p) {
      const pr = p.presence || {};
      if (pr.ff !== 1) return null;
      const race = pr.race && typeof pr.race === 'object' && typeof pr.race.id === 'string' ? { id: pr.race.id.slice(0, 24), seed: fin(pr.race.seed, 0, 4294967295, 1) >>> 0 } : null;
      return {
        peer: p.peer, me: !!(p.isMe && p.sameTab), nick: clean(pr.nick) || 'Player', ch: P.CHAR_BY_ID[pr.ch] ? pr.ch : 'razz',
        j: fin(pr.j, 0, 1e15, 0), st: ['wait', 'fly', 'out'].includes(pr.st) ? pr.st : 'wait', rid: typeof pr.rid === 'string' ? pr.rid.slice(0, 24) : null,
        d: fin(pr.d, 0, 1e9, 0), y: fin(pr.y, -200, 900, 300), sc: fin(pr.sc, 0, 1e6, 0) | 0, race, at: p.updatedAt || Date.now(),
        v: fin(pr.v, 1, 999, 1) | 0, // games from before versions were sent count as 1
        sh: pr.sh === 1, // wearing a bubble shield
        n3: NET.read(pr), // the v3 flight record (tick, start height, recent flaps), or null
        offL: '◀ ' + (clean(pr.nick) || 'Player'), offR: (clean(pr.nick) || 'Player') + ' ▶', // name tags for fliers off the screen
      };
    }
    const hostOf = (ps) => ps.slice().sort((a, b) => a.j - b.j || (a.peer < b.peer ? -1 : 1))[0] || null;
    const amHost = () => { const h = hostOf(R.players); return !!h && h.me; };
    const shownRid = () => R.rid || R.watchRid; // the race you're in, or the one you're watching
    const racers = () => { const id = shownRid(); return id ? R.players.filter((p) => p.rid === id) : []; };
    function standings() {
      return racers().sort((a, b) => b.sc - a.sc || b.d - a.d);
    }
    const finished = () => { const rs = racers(); return rs.length > 0 && rs.every((p) => p.st === 'out'); };
    function setNick(v) { R.nick = clean(v) || R.nick; lsSet(NICK_KEY, R.nick); if (R.rm) R.rm.presence({ nick: R.nick }).catch(() => {}); }

    async function init() {
      R.nick = clean(lsGet(NICK_KEY)) || '';
      // outside claude.ai: race through the public relay, connecting only when someone opens the Race screen
      if (!window.claude || typeof window.claude.use !== 'function') {
        R.pub = true; R.avail = null;
        // an invite link (…/boom-2/#race=camp-48213) opens the Race screen with the room ready to join
        const inv = /^#race=([a-z0-9-]{3,30})$/i.exec(location.hash);
        if (inv && /^[a-z0-9][a-z0-9-]{2,23}$/.test(normCode(inv[1]))) {
          R.invite = normCode(inv[1]);
          if (R.nick) R.pending = { code: R.invite, creating: false };
          else { msg = 'You’re invited to race in ' + R.invite + '! Type your name, then tap Join.'; msgOk = true; }
          openSheet('race');
        }
        return;
      }
      try { R.room = await window.claude.use('room'); } catch (e) { R.room = null; }
      if (!R.room) { R.avail = false; R.why = 'room'; R.pending = null; render(); return; }
      R.avail = true;
      if (!R.nick) { try { const u = await window.claude.use('user'); const me = u && (await u.me()); if (me && me.name) R.nick = clean(me.name.split(/\s+/)[0]); } catch (e) { /* no name */ } }
      attachLobby();
      render();
      runPending();
    }
    function runPending() { const p = R.pending; R.pending = null; if (p && R.room && !R.rm) join(p.code, p.creating); }
    async function connectPublic() {
      if (R.connecting || R.room) return;
      R.connecting = true; R.avail = null; R.why = ''; render();
      try { R.room = await connectPublicRoom(); R.avail = true; attachLobby(); }
      catch (e) { R.room = null; R.avail = false; R.why = 'server'; R.pending = null; }
      R.connecting = false; render();
      runPending(); // Join or Start tapped while still connecting
    }
    function attachLobby() {
      R.room.onPeers((ch) => {
        R.open = [];
        for (const p of ch.peers) {
          const pr = p.presence || {};
          if (p.isMe || typeof pr.ffh !== 'string' || !pr.open) continue;
          const code = clean(pr.ffh, 24).toLowerCase();
          if (/^[a-z0-9][a-z0-9-]{2,23}$/.test(code)) R.open.push({ code, nick: clean(pr.nick) || 'Someone', n: fin(pr.n, 1, 99, 1) | 0 });
        }
        render();
      }, (e) => { R.avail = false; R.why = e && e.code; render(); });
    }

    // "48213", "camp 48213", "Camp48213" and "#camp-48213" all mean camp-48213
    function normCode(code) {
      code = clean(code, 30).toLowerCase().replace(/^#/, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
      if (/^\d{3,6}$/.test(code)) code = 'camp-' + code;
      return code.replace(/^camp(\d)/, 'camp-$1');
    }
    async function join(code, creating) {
      code = normCode(code);
      if (!/^[a-z0-9][a-z0-9-]{2,23}$/.test(code)) { note('Room codes look like camp-48213 (you can type just the number).'); return; }
      // claude.ai makes 4-digit codes and the public site 5-digit ones, and the two can't see each other's rooms
      const digits = ((/^camp-(\d+)$/.exec(code) || [])[1] || '').length;
      if (!creating && R.pub && digits === 4) { note(code + ' was made in the claude.ai copy of the game (its codes have 4 digits, codes here have 5). The two can’t see each other: ask your friend to open ' + SITE + ', tap Race and start a new room there.'); return; }
      if (!creating && !R.pub && digits === 5) { note(code + ' is a room on the public version of the game (its codes have 5 digits). Open ' + SITE + ' to join it, no sign-in needed.'); return; }
      if (!R.room) { // still connecting: join the moment the server answers instead of ignoring the tap
        R.pending = { code, creating: !!creating }; msg = ''; render();
        if (R.pub && !R.connecting && R.avail !== false) connectPublic();
        return;
      }
      R.pending = null;
      if (R.rm) await leave();
      try { R.rm = await R.room.join('race-' + code); }
      catch (e) { R.rm = null; note(e && e.code === 'not_permitted' ? 'This game’s sharing settings don’t allow races for you.' : 'Couldn’t join that room. Try again.'); return; }
      R.code = code; R.j = Date.now(); R.joinT = now(); R.lastRace = null; R.rid = null; R.players = [];
      R.joining = !creating; // joining someone else's room: say so until they show up
      if (R.joining) setTimeout(render, 5200);
      if (code === R.invite) { R.invite = ''; if (/^#race=/i.test(location.hash)) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* fine */ } } }
      if (!R.nick) R.nick = 'Player ' + (1 + Math.floor(Math.random() * 99));
      R.rm.presence({ ff: 1, v: RACE_V, nick: R.nick, ch: char0().id, j: R.j, st: 'wait', rid: null, d: 0, y: 300, sc: 0, race: null }).catch(() => {});
      R.rm.onPeers(onRoom, () => { R.rm = null; R.players = []; if (R.watch) { R.watch = null; if (mode === 'watch') { goTitle(); openSheet('race'); } } note('Lost the race room.'); render(); });
      Sound.swoosh(); render();
    }
    async function leave() {
      const rm = R.rm; R.rm = null; R.code = ''; R.players = []; R.rid = null; R.lastRace = null; R.watchRid = null; R.trail.clear(); R.reps.clear(); R.repList = []; R.lobbyKey = null;
      if (R.watch) { R.watch = null; if (mode === 'watch') goTitle(); }
      if (R.room) R.room.presence({ ffh: null, open: null }).catch(() => {});
      if (rm) { try { await rm.leave(); } catch (e) { /* gone */ } }
      hud.race.hidden = true; render();
    }
    function onRoom(ch) {
      R.players = ch.peers.map(view).filter(Boolean);
      const t = now();
      for (const p of R.players) {
        if (p.me) continue;
        let tr = R.trail.get(p.peer);
        if (!tr) R.trail.set(p.peer, (tr = []));
        const last = tr[tr.length - 1];
        if (last && last.d === p.d && last.y === p.y && last.st === p.st && last.rid === p.rid && last.sc === p.sc && last.sh === p.sh) continue;
        if (last && last.rid !== p.rid) tr.length = 0;
        tr.push({ t, d: p.d, y: p.y, sc: p.sc, st: p.st, rid: p.rid, sh: p.sh });
        if (tr.length > 48) tr.splice(0, tr.length - 48);
      }
      for (const k of [...R.trail.keys()]) if (!R.players.some((p) => p.peer === k)) R.trail.delete(k);
      feedReplays(t);
      if (R.players.length > 1) R.joining = false;
      const h = hostOf(R.players);
      // a race the host started before we arrived is joinable but doesn't yank us in
      if (h && h.race && h.race.id !== R.lastRace) {
        const settled = now() - R.joinT > 1500;
        R.lastRace = h.race.id;
        if (settled && $('reveal').hidden && (mode === 'title' || mode === 'over' || mode === 'ready' || mode === 'watch')) begin(h.race);
      }
      if (R.room && !R.pub) { // the public relay never advertises rooms: you need the code
        const hosting = h && h.me, open = hosting && !(h.race && R.players.some((p) => p.rid === h.race.id && p.st === 'fly'));
        const key = hosting ? R.code + '|' + !!open + '|' + R.players.length + '|' + R.nick : '';
        if (key !== R.lobbyKey) { // only when it changes (race updates arrive 30 times a second per player)
          R.lobbyKey = key;
          R.room.presence(hosting ? { ffh: R.code, open: !!open, n: R.players.length, nick: R.nick } : { ffh: null, open: null }).catch(() => {});
        }
      }
      render();
    }
    function start() {
      if (!R.rm || !amHost()) return;
      const race = { id: 'r' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), seed: (Math.random() * 4294967296) >>> 0 };
      R.rm.presence({ race }).catch(() => {});
      // our own echo arrives through onPeers like everyone else's
    }
    function begin(race) {
      R.rid = race.id; R.seed = race.seed; R.myOut = false; R.smooth.clear(); R.watch = null; R.watchRid = null;
      closeSheet(); $('share').hidden = true;
      newRun(false, race);
      P1.dispY = 300; P1.dispX = C.x; P1.rot = 0;
      setMode('ready'); $('ready').querySelector('.tips').hidden = true;
      if (R.rm) R.rm.presence(Object.assign({ st: 'fly', rid: race.id, d: 0, y: 300, sc: 0, ch: char.id }, R.snd.reset())).catch(() => {});
      countdown(() => { startPlay(true); R.snd.start(s.y); });
      toast('Race!', 'Same course for everyone', '\u{1F3C1}');
    }
    // after every sim step: every 2nd tick and right after a flap, the flight so far (old fields for v2 games, plus the v3 record)
    function tick() {
      if (!R.rm || runMode !== 'race') return;
      const patch = R.snd.patch(s);
      if (patch) R.rm.presence(patch).catch(() => {});
    }
    function out() {
      if (!R.rm || runMode !== 'race' || R.myOut) return;
      R.myOut = true;
      R.rm.presence(R.snd.final(s)).catch(() => {});
    }
    // ----- replays of v3 opponents (netplay.js): one engine each, fed from presence, moved on once a frame
    function seedFor(rid) {
      if (!rid) return null;
      if (rid === R.rid) return R.seed;
      if (R.watch && R.watch.race.id === rid) return R.watch.race.seed;
      const h = hostOf(R.players);
      return h && h.race && h.race.id === rid ? h.race.seed : null;
    }
    function feedReplays(t) {
      let changed = false;
      for (const p of R.players) {
        if (p.me || !p.n3) continue;
        const seed = seedFor(p.rid);
        if (seed === null) continue;
        let rp = R.reps.get(p.peer);
        if (!rp && R.reps.size >= 12) continue; // at most 12 replays (presence is open to anyone): more racers are drawn the v2 way
        if (!rp || rp.rid !== p.rid) { rp = NET.replay(seed); rp.rid = p.rid; rp.rot = 0; R.reps.set(p.peer, rp); changed = true; }
        rp.ingest(p.n3, t);
      }
      for (const k of R.reps.keys()) if (!R.players.some((p) => p.peer === k)) { R.reps.delete(k); changed = true; }
      if (changed) R.repList = [...R.reps.values()];
    }
    function advanceAll() {
      const t = now();
      if (t - R.advT < 4) return; // once a frame
      R.advT = t;
      for (let i = 0; i < R.repList.length; i++) R.repList[i].advance(t);
    }
    const repOf = (p) => { const rp = R.reps.get(p.peer); return rp && rp.rid === p.rid && rp.live ? rp : null; };
    function playerOf(peer) { for (let i = 0; i < R.players.length; i++) if (R.players[i].peer === peer) return R.players[i]; return null; }
    const FO = { still: false, flap: 0, wing: 0 }; // drawFlier options, reused: nothing allocated per frame
    // a replayed opponent, drawn where they are on the course relative to `vd` (the course distance at the flier column)
    function drawReplay(p, rp, vd, kind) {
      const ds = rp.disp;
      if (ds.out && now() - ds.outAt > 1200) return;
      let x = C.x + (ds.d - vd);
      const off = x < -30 ? -1 : x > C.width + 30 ? 1 : 0;
      if (off) { x = clamp(x, 18, C.width - 18); drawTag(off < 0 ? p.offL : p.offR, x + off * -14, ds.y, 'racer', 0.9); return; }
      if (!ds.out) rp.rot = lerp(rp.rot, clamp(ds.vy * 0.075, -0.42, 0.95), ease(ds.vy < 0 ? 0.35 : 0.12));
      FO.still = ds.out; FO.flap = ds.out ? 0 : ds.flap; FO.wing = P1.wing * 0.85 + ds.d * 0.01;
      drawFlier(P.CHAR_BY_ID[p.ch], x, ds.y, rp.rot, 1, 1, ds.out ? 0.28 : 0.5, FO);
      drawTag(p.nick, x, ds.y - 48, 'racer', ds.out ? 0.45 : 0.92);
      if (!ds.out) probe(kind, p.peer, x, ds.y, vd);
    }
    // opponents fly beside you, placed by how far along the course they are
    function draw() {
      if (mode === 'watch') { drawWatch(); return; }
      if (runMode !== 'race' || !R.rid || !(mode === 'play' || mode === 'paused' || mode === 'countdown' || mode === 'dying' || mode === 'over')) return;
      advanceAll();
      const vd = s.dist - viewShift;
      for (let i = 0; i < R.players.length; i++) {
        const p = R.players[i];
        if (p.me || p.rid !== R.rid) continue;
        const rp = repOf(p);
        if (rp) { drawReplay(p, rp, vd, 0); continue; }
        // an older game (v2): ease toward its latest reported position, guessing how far it got since
        let sm = R.smooth.get(p.peer);
        if (!sm) { sm = { y: p.y, d: p.d }; R.smooth.set(p.peer, sm); }
        const ahead = p.st === 'fly' ? Math.min(30, (Date.now() - p.at) / STEP_MS) * s.speed : 0;
        sm.y = lerp(sm.y, p.y, ease(0.3)); sm.d = lerp(sm.d, p.d + ahead, ease(0.3));
        if (p.st === 'out' && Date.now() - p.at > 1200) continue;
        let x = C.x + (sm.d - (s.dist - viewShift));
        const off = x < -30 ? -1 : x > C.width + 30 ? 1 : 0;
        x = clamp(x, 18, C.width - 18);
        const ch = P.CHAR_BY_ID[p.ch];
        if (off) { drawTag(off < 0 ? p.offL : p.offR, x + off * -14, sm.y, 'racer', 0.9); continue; }
        FO.still = p.st === 'out'; FO.flap = 0; FO.wing = P1.wing * 0.85 + sm.d * 0.01;
        drawFlier(ch, x, sm.y, 0, 1, 1, p.st === 'out' ? 0.28 : 0.5, FO);
        if (p.st === 'fly') probe(0, p.peer, x, sm.y, vd);
        drawTag(p.nick, x, sm.y - 48, 'racer', p.st === 'out' ? 0.45 : 0.92);
      }
    }
    // small live scoreboard in the HUD
    function board() {
      if (R.repList.length) advanceAll(); // replays keep up even when nobody is drawn (the race room, game over)
      if (runMode !== 'race' || !shownRid()) { if (!hud.race.hidden) hud.race.hidden = true; return; }
      const t = now(); if (t - R.lastBoard < 250) return; R.lastBoard = t;
      const rows = standings().slice(0, 4), flying = mode === 'play' || mode === 'paused' || mode === 'countdown';
      hud.race.hidden = rows.length < 2;
      if (mode === 'over') {
        $('overNext').innerHTML = overLine();
        const watchable = othersFlying();
        $('againBtn').querySelector('span').textContent = watchable ? 'Watch the race' : 'Race room';
        $('overTip').textContent = watchable ? 'Tap up here to watch the race' : 'Tap up here to open the race room';
      }
      hud.race.innerHTML = rows.map((p, i) => '<div class="rb' + (p.me ? ' me' : '') + (p.st === 'out' ? ' out' : '') + '"><b>' + (i + 1) + '</b><span>' + esc(p.me ? 'You' : p.nick) + '</span><i>' + (p.me && flying ? s.score : p.sc) + '</i></div>').join('');
    }
    function overLine() {
      const rs = standings(), place = rs.findIndex((p) => p.me) + 1, flying = rs.filter((p) => p.st === 'fly' && !p.me);
      if (finished() && rs.length) { const w = rs[0]; return w.me ? '<b>You won the race!</b> \u{1F3C6}' : '<b>' + esc(w.nick) + '</b> won with ' + w.sc + '. You came ' + ord(place) + '.'; }
      return flying.length ? 'Race: ' + flying.length + ' still flying… you’re ' + ord(place || rs.length) + ' so far' : 'Race results coming in…';
    }
    const ord = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');


    // ----- spectating: watch a race you crashed out of, or one that started before you arrived.
    // A v3 flier is shown straight from their replay: its engine is their own course (pipes, pickups, shield), stepped
    // with their flaps a moment behind them, so the view is a smooth 60 Hz copy of their flight. For a v2 flier the
    // watcher runs its own copy of the course and keeps it level with the reported distance, replaying positions
    // about 0.2 s late so the flier glides between updates.
    const WATCH_DELAY = 180;
    function sampleAt(peer, T) {
      const tr = R.trail.get(peer);
      if (!tr || !tr.length) return null;
      if (T <= tr[0].t) return Object.assign({}, tr[0], { vy: 0, at: tr[0].t });
      for (let i = tr.length - 1; i >= 0; i--) {
        const a = tr[i];
        if (a.t > T) continue;
        const b = tr[i + 1];
        if (!b) { // no newer news yet: carry on along the course at the usual pace, holding the height
          const ahead = a.st === 'fly' ? Math.min(20, (T - a.t) / STEP_MS) * (R.watch ? R.watch.course.speed : C.speed0) : 0;
          return Object.assign({}, a, { d: a.d + ahead, vy: 0, at: a.t });
        }
        const k = (T - a.t) / Math.max(1, b.t - a.t);
        return { d: lerp(a.d, b.d, k), y: lerp(a.y, b.y, k), sc: a.sc, st: a.st, rid: a.rid, sh: a.sh, vy: (b.y - a.y) / Math.max(1, (b.t - a.t) / STEP_MS), at: a.t };
      }
      return null;
    }
    const flyingIn = (id) => R.players.filter((p) => !p.me && p.rid === id && p.st === 'fly');
    const liveRace = () => { const h = hostOf(R.players); return h && h.race ? h.race : null; };
    // is there anyone left to watch in the race you just crashed out of?
    function othersFlying() { return !!R.rm && !!R.rid && flyingIn(R.rid).length > 0; }
    const newCourse = (seed) => { const c = E.create(seed); c.events = null; c.invuln = Infinity; c.y = c.py = C.ceiling; return c; };
    // the course's own flier is parked against the ceiling, invulnerable, so it never takes a pickup or ends the course
    const stepCourse = (c) => { c.y = C.ceiling; c.vy = -1; E.step(c, false); };
    function watch(race) {
      if (!R.rm || !(mode === 'title' || mode === 'over' || mode === 'ready')) return false;
      const live = liveRace();
      race = race || (R.rid ? (live && live.id === R.rid ? live : { id: R.rid, seed: R.seed }) : live);
      if (!race) return false;
      const fliers = flyingIn(race.id);
      if (!fliers.length) return false;
      const lead = fliers.slice().sort((a, b) => b.d - a.d)[0];
      R.watch = { race, follow: lead.peer, course: newCourse(race.seed), outAt: 0, outY: 0, lastSc: -1, rot: 0, vy: 0, al: 1, view: 0, cur: null, uiAt: 0,
        rep: null, rc: { d: 0, y: 300, vy: 0, sc: 0, st: 'fly', sh: false, flap: 0, at: 0 }, eng: null, lastD: 0, mal: 0, shd: false };
      if (R.rid !== race.id) R.watchRid = race.id;
      runMode = 'race';
      closeSheet(); $('share').hidden = true;
      s = R.watch.course; ghost = null;
      hudReset(); hud.race.hidden = true; R.lastBoard = 0;
      setMode('watch');
      Music.set({ intensity: 1, bpm: 104 });
      Sound.swoosh();
      watchUI();
      return true;
    }
    function watchOrRoom() { if (!watch()) openSheet('race'); }
    function stopWatch(toRoom) {
      const was = !!R.watch;
      R.watch = null;
      if (mode === 'watch') goTitle();
      if (was && toRoom && R.rm) openSheet('race');
    }
    function setFollow(peer) { const w = R.watch; w.follow = peer; w.outAt = 0; w.lastSc = -1; w.rot = 0; watchUI(); }
    // arrows: the next flier in joining order; after a crash: whoever is in the lead
    function watchSwitch(dir, auto) {
      const w = R.watch; if (!w) return false;
      const list = flyingIn(w.race.id);
      if (auto) { const lead = list.filter((p) => p.peer !== w.follow).sort((a, b) => b.d - a.d)[0]; if (!lead) return false; setFollow(lead.peer); return true; }
      list.sort((a, b) => a.j - b.j || (a.peer < b.peer ? -1 : 1));
      if (!list.length) return false;
      const i = list.findIndex((p) => p.peer === w.follow);
      const next = list[i < 0 ? 0 : (i + dir + list.length) % list.length];
      if (next.peer !== w.follow) { setFollow(next.peer); Sound.swoosh(); }
      return true;
    }
    function watchUI() {
      const w = R.watch; if (!w) return;
      w.uiAt = now();
      const f = R.players.find((p) => p.peer === w.follow), list = flyingIn(w.race.id), n = list.length;
      $('watchName').textContent = f ? f.nick : '…';
      $('watchInfo').textContent = w.cur && w.cur.st === 'out' ? 'Crashed with ' + w.cur.sc + (w.cur.sc === 1 ? ' point' : ' points') : n > 1 ? n + ' still flying' : 'Last one flying!';
      const others = list.some((p) => p.peer !== w.follow);
      $('watchPrev').disabled = $('watchNext').disabled = !others;
    }
    // the watched flier now: from their replay (v3) or their trail of positions (v2)
    function curOf(w, T) {
      const p = playerOf(w.follow), rp = p && p.rid === w.race.id ? repOf(p) : null;
      w.rep = rp;
      if (!rp) return sampleAt(w.follow, T);
      const d = rp.disp, c = w.rc;
      c.d = d.d; c.y = d.y; c.vy = d.vy; c.sc = d.score; c.st = d.out ? 'out' : 'fly'; c.sh = d.shield; c.flap = d.flap;
      return c;
    }
    // once a frame, before drawing: move the course along with the watched flier; returns the in-between-steps blend
    function watchFrame() {
      const w = R.watch;
      if (!w) { goTitle(); return 1; }
      advanceAll();
      const T = now() - WATCH_DELAY;
      let cur = curOf(w, T);
      const fp = playerOf(w.follow);
      if (!cur || !fp || fp.rid !== w.race.id) { // they left the room
        if (!watchSwitch(1, true)) { stopWatch(true); return 1; }
        cur = curOf(w, T); if (!cur) return w.al;
      }
      if (cur.st === 'out') {
        if (!w.outAt) {
          w.outAt = now(); w.outY = cur.y;
          Sound.thud(); burst(C.x, cur.y, 8, 'feather', 5); burst(C.x, cur.y, 6, 'star', 4); shake(4);
          popup('Out!', C.x + 40, cur.y - 30, { size: 44, color: '#ff5d73', vy: -0.5, life: 80 });
          w.cur = cur; watchUI();
        }
        if (now() - w.outAt > 1600) { // on to whoever is still flying, or the results
          if (!watchSwitch(1, true)) { stopWatch(true); return 1; }
          cur = curOf(w, T); if (!cur) return w.al;
        }
      }
      const rp = w.rep;
      if (rp) {
        // their replay's engine is the course: it scrolls, takes pickups and wears the shield exactly as they did
        // (while updates are late the course comes from the replay's guess, which runs the same course a little further)
        const c = rp.eng, ds = rp.disp;
        if (w.eng !== rp) { w.eng = rp; w.lastD = ds.dRaw; w.mal = c.mallows; w.shd = c.shield; } // someone new: count from here
        s = rp.view;
        bgDist += clamp(ds.dRaw - w.lastD, 0, 60); w.lastD = ds.dRaw;
        if (cur.st === 'fly' && (c.mallows > w.mal || (c.shield && !w.shd))) { burst(C.x + 26, cur.y, 8, 'spark', 3); if (c.mallows > w.mal) Sound.mallow(); else Sound.shield(); }
        w.mal = c.mallows; w.shd = c.shield;
        w.al = ds.al; w.view = ds.dRaw;
      } else {
        // the course only runs forward: if the watched flier is behind it, start over and catch up
        if (s !== w.course) { s = w.course; w.eng = null; }
        if (w.course.dist > cur.d + w.course.speed * 2) { w.course = newCourse(w.race.seed); s = w.course; }
        const c = w.course, before = c.dist, far = cur.d - c.dist > 400;
        for (let n = 0; c.dist < cur.d && n < (far ? 40000 : 8); n++) stepCourse(c);
        bgDist += Math.min(60, Math.max(0, c.dist - before));
        if (cur.st === 'fly') for (const it of c.items) {
          if (it.taken) continue;
          const dx = it.x - C.x, dy = it.y - cur.y, rr = C.radius + C.itemRadius + 3;
          if (dx * dx + dy * dy < rr * rr) { it.taken = true; burst(it.x, it.y, 8, 'spark', 3); if (it.kind === 'mallow') Sound.mallow(); else Sound.shield(); }
        }
        w.al = clamp((cur.d - (c.dist - c.speed)) / c.speed, 0, 1);
        w.view = c.dist - (1 - w.al) * c.speed;
      }
      // tilt with the climb, beat the wings on a flap (a replay knows its exact flap ticks: drawWatch passes them on)
      if (cur.st === 'fly') {
        if (!rp && cur.vy < -2.5 && w.vy >= -1) P1.wingV = -1;
        w.vy = cur.vy;
        w.rot = lerp(w.rot, clamp(cur.vy * 0.075, -0.42, 0.95), ease(cur.vy < 0 ? 0.35 : 0.12));
      }
      P1.dispX = C.x; P1.dispY = cur.st === 'out' ? w.outY : cur.y; // chompers keep an eye on them
      w.cur = cur;
      if (cur.sc !== w.lastSc) {
        const up = w.lastSc >= 0 && cur.sc > w.lastSc;
        w.lastSc = cur.sc; hud.score.textContent = String(cur.sc);
        if (up) { hud.score.classList.remove('pop'); void hud.score.offsetWidth; hud.score.classList.add('pop'); Sound.score(0); }
      }
      if (now() - w.uiAt > 300) watchUI();
      return w.al;
    }
    function drawWatch() {
      const w = R.watch; if (!w || !w.cur) return;
      const T = now() - WATCH_DELAY;
      // everyone else in the race, see-through, where they really are on the course
      for (let i = 0; i < R.players.length; i++) {
        const p = R.players[i];
        if (p.me || p.rid !== w.race.id || p.peer === w.follow) continue;
        const rp = repOf(p);
        if (rp) { drawReplay(p, rp, w.view, 1); continue; }
        const sp = sampleAt(p.peer, T); if (!sp) continue;
        if (sp.st === 'out' && T - sp.at > 1200) continue;
        let x = C.x + (sp.d - w.view);
        const off = x < -30 ? -1 : x > C.width + 30 ? 1 : 0;
        if (off) { x = clamp(x, 18, C.width - 18); drawTag(off < 0 ? p.offL : p.offR, x + off * -14, sp.y, 'racer', 0.9); continue; }
        FO.still = sp.st === 'out'; FO.flap = 0; FO.wing = P1.wing * 0.85 + sp.d * 0.01;
        drawFlier(P.CHAR_BY_ID[p.ch], x, sp.y, clamp(sp.vy * 0.075, -0.42, 0.95), 1, 1, sp.st === 'out' ? 0.28 : 0.5, FO);
        if (sp.st === 'fly') probe(1, p.peer, x, sp.y, w.view);
        drawTag(p.nick, x, sp.y - 48, 'racer', 0.92);
      }
      // the one being watched, solid, with a gold name; after a crash they tumble out of view
      const f = playerOf(w.follow); if (!f) return;
      const cur = w.cur, out = cur.st === 'out', since = out ? (now() - w.outAt) / 1000 : 0;
      const alpha = out ? clamp(1 - since / 1.3, 0, 1) : 1;
      if (alpha <= 0) return;
      const x = C.x + (cur.d - w.view), y = out ? w.outY + since * since * 520 - since * 120 : cur.y;
      FO.still = out; FO.flap = w.rep && !out ? cur.flap : undefined; FO.wing = undefined;
      drawFlier(P.CHAR_BY_ID[f.ch], x, y, out ? w.rot + since * 7 : w.rot, 1, 1, alpha, FO);
      if (!out) probe(2, f.peer, x, y, w.view);
      if (cur.sh && !out) drawShield(x, y);
      drawTag(f.nick, x, y - 50, 'me', alpha);
    }

    // ----- sheet UI
    let msg = '', msgOk = false;
    function note(t, good) { msg = t; msgOk = !!good; render(); }
    function html() {
      return '<div class="race">' +
        '<div id="raceUpd" class="race-upd" hidden><span>A newer version of the game is out. Update first so your race matches your friends’.</span><button id="raceUpdate" class="btn btn-alt">Update</button></div>' +
        '<div id="raceNote" class="race-note" hidden></div>' +
        '<p id="racePublic" class="about" hidden>No sign-in needed on the public version: <a href="' + PUBLIC_SITE + '" target="_blank" rel="noopener">' + PUBLIC_SITE.replace(/^https:\/\//, '').replace(/\/$/, '') + '</a></p>' +
        '<button id="raceRetry" class="btn btn-alt" hidden>Try again</button>' +
        '<section id="raceOut">' +
          '<p class="sheet-sub">Race friends on their own phones: everyone flies the same course at the same time, and you can see each other.</p>' +
          '<p id="raceSite" class="race-site" hidden>Rooms made here only work for people invited to this game on claude.ai. To race anyone with just a link, use <a href="' + PUBLIC_SITE + '" target="_blank" rel="noopener">' + SITE + '</a>.</p>' +
          '<label class="race-field"><span>Your name</span><input id="raceNick" maxlength="16" autocomplete="nickname" placeholder="Your name"></label>' +
          '<button class="btn btn-play" id="raceCreate"><span>Start a race room</span></button>' +
          '<div class="race-join"><input id="raceCode" placeholder="' + (R.pub ? 'Code, like 48213' : 'Code, like 4821') + '" aria-label="Room code" inputmode="text" autocapitalize="off" autocomplete="off" spellcheck="false"><button class="btn btn-alt" id="raceJoin">Join</button></div>' +
          '<div id="raceOpenWrap"><h3 class="set-h">Open races</h3><div id="raceOpen" class="race-list"></div></div>' +
          '<p id="raceAbout" class="about"></p>' +
        '</section>' +
        '<section id="raceIn" hidden>' +
          '<div class="race-code"><small>Room code</small><b id="raceCodeShow"></b></div>' +
          '<p id="raceHow" class="race-how"></p>' +
          '<button id="raceInvite" class="race-invite" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg><span>Copy invite link</span></button>' +
          '<div id="raceStatus" class="race-status"></div>' +
          '<div id="racePlayers" class="race-list"></div>' +
          '<div class="race-actions"><button id="raceStart" class="btn btn-play"><span>Start race</span></button><button id="raceJoinNow" class="btn btn-play" hidden><span>Join this race</span></button><button id="raceWatch" class="btn btn-alt" hidden>Watch the race</button><button id="raceLeave" class="btn btn-alt">Leave room</button></div>' +
        '</section></div>';
    }
    function render() {
      if (sheetKind !== 'race') return;
      const body = $('sheetBody'); if (!body.querySelector('.race')) return;
      if (R.pub && R.avail === null && !R.connecting && !R.room) { connectPublic(); return; }
      const noteEl = $('raceNote');
      $('racePublic').hidden = true; $('raceRetry').hidden = true;
      $('raceUpd').hidden = !(Updates.stale() || R.players.some((p) => p.v > RACE_V));
      if (R.avail === false) {
        noteEl.hidden = false; noteEl.classList.remove('ok');
        if (R.why === 'server') { noteEl.textContent = 'Couldn’t reach the race server (it’s a free public one). Check your internet, then try again.'; $('raceRetry').hidden = false; }
        else { noteEl.textContent = 'Races on claude.ai need you to be signed in and invited to this game (Share → add people by email).'; $('racePublic').hidden = false; }
        $('raceOut').hidden = true; $('raceIn').hidden = true; return;
      }
      noteEl.hidden = !msg; noteEl.textContent = msg; noteEl.classList.toggle('ok', msgOk && !!msg);
      $('raceOpenWrap').hidden = !!R.pub; // on the public relay, rooms are private: you need the code
      $('raceAbout').textContent = R.pub ? 'Anyone with this game’s link can race, no sign-in. Tell friends your room code: anyone who knows it can join. Names, positions and scores go through a free public server.' : 'To invite friends here: Share → add them by email. They need to be signed in to claude.ai.';
      if (R.avail === null) {
        const pd = R.pending;
        noteEl.hidden = false; noteEl.classList.add('ok');
        noteEl.textContent = 'Connecting to the race server…' + (!pd ? '' : pd.creating ? ' your room opens in a moment.' : ' you’ll join ' + pd.code + ' in a moment.');
      }
      $('raceSite').hidden = !!R.pub;
      const inRoom = !!R.rm;
      $('raceOut').hidden = inRoom; $('raceIn').hidden = !inRoom;
      if (!inRoom) {
        const nick = $('raceNick'); if (document.activeElement !== nick) nick.value = R.nick;
        const codeIn = $('raceCode'); if (R.invite && !codeIn.value) codeIn.value = R.invite;
        const list = $('raceOpen');
        list.innerHTML = R.avail === null ? '<p class="about">Connecting…</p>' : R.open.length ? R.open.map((o) => '<button class="race-row" data-room="' + esc(o.code) + '"><b>' + esc(o.nick) + '’s race</b><span>' + o.n + (o.n === 1 ? ' player' : ' players') + ' · ' + esc(o.code) + '</span><i>Join</i></button>').join('') : '<p class="about">No open races right now. Start one and tell a friend the code.</p>';
        return;
      }
      $('raceCodeShow').textContent = R.code;
      $('raceHow').textContent = R.pub ? 'Friends open ' + SITE + ', tap Race and type ' + (/^camp-\d+$/.test(R.code) ? R.code.slice(5) : R.code) + '.' : 'Only people signed in to claude.ai and invited to this game can join. Anyone can race at ' + SITE + '.';
      $('raceInvite').hidden = !R.pub;
      const h = hostOf(R.players), host = !!h && h.me;
      const live = h && h.race ? h.race : null, liveRacers = live ? R.players.filter((p) => p.rid === live.id) : [];
      const running = liveRacers.some((p) => p.st === 'fly');
      const inThis = live && R.rid === live.id, shown = live && shownRid() === live.id; // racing in it / racing or watching it
      const sid = shownRid() || (live ? live.id : null); // late arrivals see the race in progress too
      const rows = sid ? R.players.filter((p) => p.rid === sid).sort((a, b) => b.sc - a.sc || b.d - a.d).concat(R.players.filter((p) => p.rid !== sid).sort((a, b) => a.j - b.j)) : R.players.slice().sort((a, b) => a.j - b.j);
      $('racePlayers').innerHTML = rows.map((p, i) => {
        const c = P.CHAR_BY_ID[p.ch], inRace = sid && p.rid === sid;
        const status = inRace ? (p.st === 'fly' ? 'flying · ' + p.sc : 'out · ' + p.sc) : p.v < RACE_V && !p.me ? 'old version: reload' : 'waiting';
        return '<div class="race-row' + (p.me ? ' me' : '') + '">' + (inRace ? '<em>' + (i + 1) + '</em>' : '') + '<img src="' + spriteURL(c.sprite) + '" alt=""><b>' + esc(p.nick) + (p.me ? ' (you)' : '') + (h && p.peer === h.peer ? ' \u{1F451}' : '') + '</b><span>' + status + '</span></div>';
      }).join('');
      const st = $('raceStatus');
      if (shown && finished()) { const w = standings()[0]; st.textContent = w.me ? 'You won! \u{1F3C6}' : w.nick + ' wins with ' + w.sc + '!'; }
      else if (inThis) st.textContent = 'Race on… ' + liveRacers.filter((p) => p.st === 'fly').length + ' still flying';
      else if (running) st.textContent = 'A race is in progress. Watch it, or jump in on the same course.';
      else if (R.joining && R.players.length < 2) st.textContent = now() - R.joinT < 5000 ? 'Looking for room ' + R.code + '…' : 'Nobody is in ' + R.code + ' yet. Check the code with your friend' + (R.pub ? ', and make sure you both use ' + PUBLIC_SITE.replace(/^https:\/\//, '').replace(/\/$/, '') + '.' : ', and make sure you both opened the same link.');
      else st.textContent = R.players.length < 2 ? 'Waiting for friends to join… tell them the code.' : host ? R.players.length + ' players here. Ready when you are!' : 'Waiting for ' + (h ? h.nick : 'the host') + ' to start…';
      const startBtn = $('raceStart');
      startBtn.hidden = !host || (inThis && !finished()) || running;
      startBtn.disabled = R.players.length < 2;
      startBtn.querySelector('span').textContent = R.rid && finished() ? 'Rematch' : 'Start race';
      $('raceJoinNow').hidden = !(live && !inThis && running);
      $('raceWatch').hidden = !(live && flyingIn(live.id).length && !(inThis && !R.myOut));
    }
    function onClick(e) {
      const id = e.target.closest('button') && e.target.closest('button').id, row = e.target.closest('[data-room]');
      if (row) { Sound.click(); setNick($('raceNick').value); join(row.dataset.room); return true; }
      if (id === 'raceCreate') { Sound.click(); setNick($('raceNick').value); msg = ''; join('camp-' + (R.pub ? 10000 + Math.floor(Math.random() * 90000) : 1000 + Math.floor(Math.random() * 9000)), true); return true; }
      if (id === 'raceRetry') { Sound.click(); R.avail = null; R.why = ''; connectPublic(); return true; }
      if (id === 'raceJoin') { Sound.click(); setNick($('raceNick').value); msg = ''; join($('raceCode').value); return true; }
      if (id === 'raceStart') { Sound.click(); start(); return true; }
      if (id === 'raceJoinNow') { Sound.click(); const h = hostOf(R.players); if (h && h.race) begin(h.race); return true; }
      if (id === 'raceWatch') { Sound.click(); watch(liveRace()); return true; }
      if (id === 'raceLeave') { Sound.click(); leave(); return true; }
      if (id === 'raceUpdate') { Sound.click(); Updates.apply(); return true; }
      if (id === 'raceInvite') { Sound.click(); invite(); return true; }
      return false;
    }
    // replay health, for tests and tools/race-netbench.js
    function netStats() {
      const o = { v: RACE_V, replays: R.repList.length, reseeds: 0, corrections: 0, extrapFrames: 0, holdFrames: 0, snaps: 0, frames: 0, updates: 0, stale: 0, delayMs: 0 };
      for (const rp of R.repList) { for (const k in rp.stats) o[k] += rp.stats[k]; o.delayMs += rp.disp.delay / R.repList.length; }
      o.delayMs = Math.round(o.delayMs);
      return o;
    }
    // a link that opens the game straight into this room: no code to type, and always the right site
    async function invite() {
      if (!R.rm) return;
      const link = (/^https?:$/.test(location.protocol) ? location.origin + location.pathname : PUBLIC_SITE) + '#race=' + R.code;
      const label = $('raceInvite').querySelector('span'), done = (t) => { label.textContent = t; setTimeout(() => { if (label.isConnected) label.textContent = 'Copy invite link'; }, 2200); };
      const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
      if (touch && navigator.share) { try { await navigator.share({ title: 'Flappy Fellas race', text: 'Race me in Flappy Fellas! Room ' + R.code, url: link }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(link); done('Link copied!'); }
      catch (e) { note('Send your friend this link: ' + link, true); }
    }
    return {
      init, html, render, onClick, tick, out, draw, board, overLine, setNick, watch, watchOrRoom, stopWatch, watchSwitch, watchFrame, othersFlying,
      get active() { return runMode === 'race' && !!R.rid; },
      inRoom: () => !!R.rm,
      debug: () => ({ avail: R.avail, code: R.code, rid: R.rid, host: amHost(), players: R.players.map((p) => ({ nick: p.nick, st: p.st, sc: p.sc, rid: p.rid, me: p.me, v: p.v })), open: R.open.slice(), finished: finished(), pending: R.pending && Object.assign({}, R.pending), invite: R.invite,
        watching: R.watch ? { follow: (R.players.find((p) => p.peer === R.watch.follow) || {}).nick || null, tick: (R.watch.rep ? R.watch.rep.eng : R.watch.course).tick, seed: R.watch.race.seed, score: R.watch.lastSc, replay: !!R.watch.rep } : null,
        net: netStats() }),
    };
  })();

  // ---------------------------------------------------------------- Lab API (kept from the original for AI playtesting)
  let lab = null;
  window.FlappyLab = {
    config: Object.assign({}, C),
    reset(seed = 42) { lab = E.create(seed); lab.events = null; return E.observe(lab); },
    step(action = 'wait', frames = 8) { if (!lab) this.reset(); E.step(lab, action === 'flap', frames); return E.observe(lab); },
    state() { return E.observe(lab || E.create(42)); },
    runPilot(frames = 3600, seed = 42) { const t = E.create(seed); t.events = null; for (let i = 0; i < Math.min(frames, 30000) && !t.dead; i++) E.step(t, E.policy(t)); lab = t; return E.observe(t); },
    live() { return Object.assign(E.observe(s), { mode, character: char.id }); },
    mode: () => mode,
    autopilot(on = true) { autopilot = !!on; return autopilot; },
    timeScale(n = 1) { timeScale = clamp(+n || 1, 0.1, 16); return timeScale; },
    save: () => JSON.parse(JSON.stringify(save)),
    pops: () => pops.length, // floating words on screen (tests)
    perf: () => ({ fps: fpsVal, dpr: view.dpr, quality: quality.level, particles: parts.length }),
    lastFrame: () => Object.assign({}, lastFrame),
    // art checks: jump the background to a distance and/or a time of day (0 day, 1 sunset, 2 night, 3 dawn; fractions blend)
    scene(o = {}) { if (o.dist !== undefined) bgDist = +o.dist; if (o.tod !== undefined) { baseTod = tod = ((+o.tod % 4) + 4) % 4; todS = todState(tod); } return { dist: bgDist, tod }; },
    flap: () => primary(),
    race: () => Race.debug(),
    // where the flier floats on the game-over screen, in page pixels from the top of the stage (layout checks)
    overFlier: () => ({ top: (overAnchor.y - 49 * overAnchor.scale - 6 + view.top) * view.k, bottom: (overAnchor.y + 39 * overAnchor.scale + 6 + view.top) * view.k, scale: overAnchor.scale }),
    bench(n = 120) { const t0 = performance.now(); for (let i = 0; i < n; i++) { updateCosmetics(1, STEP_MS); render(1, 1); } return +((performance.now() - t0) / n).toFixed(3); },
  };

  window.__fxdbg = { s: () => s, FX, SPR_CACHE, quality, todS: () => todS }; // TEMP-DEBUG
  // ---------------------------------------------------------------- boot
  function start() {
    applySettings();
    document.body.classList.toggle('rm', save.settings.reducedMotion); document.body.classList.toggle('notext', !save.settings.popText);
    layout();
    char = char0();
    P1.dispX = C.width / 2; P1.dispY = titleAnchorY;
    setMode('title');
    requestAnimationFrame(frame);
    loadImages().then(() => { buildSprites(); refreshTitle(); });
    if (document.fonts && document.fonts.load) document.fonts.load('40px "Lilita One"').then(() => { updateTitleAnchor(); }).catch(() => {});
    let rz = 0;
    const onResize = () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => layout()); };
    window.addEventListener('resize', onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(stage);
    // first sound needs a gesture; music starts with it
    const unlock = () => { Sound.init(); if (save.settings.music) Music.start(); };
    ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));
    if (save.pendingReveal.length) setTimeout(runReveals, 900);
    Updates.init();
    Race.init();
    Cloud.init().then(() => { if (save.pendingReveal.length && mode === 'title') setTimeout(runReveals, 300); });
    if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ selected: save.selected }));
  }
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start();
})();
