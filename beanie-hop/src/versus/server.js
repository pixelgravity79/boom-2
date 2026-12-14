// Live races through the game's own race server: POST /api/race on the site that serves the game (the live
// version, beanie-hop-live on chatgpt.site). No account and no invite: Quick Race matches you with the next player
// online, and rooms take a 5-character code. Players keep in touch by polling; the server decides the course and
// when each race starts, so every device counts down to the same moment.
// Same interface as LiveRace (live.js), so main.js treats both the same way:
//   enter(code, { nick, char, host, quick }), view(), isHost, startRace(), report(run), leave()
//   opts: { characters, onChange(view), onStart(seed, raceId, deadline), onError(code), request, now }
// Ported from the live version built with ChatGPT.
//
// The server's replies: { now, quick, code, host, round, latest, seed, starts, token?, players: [{ peer, me, nick,
// char, here, race: { id, score, r, x, f, out } | null }] } or { error: code }. `round` is the race this player is
// in, `latest` the room's newest race (a late joiner waits for the next), `starts` the server time it begins.
import { readPlayer, standings } from './codes.js';

const TIMEOUT_MS = 4800;

/** One call to the race server. Rejects with { code } on an error reply, a timeout or no connection. */
export async function raceRequest(body) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch('/api/race', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: abort.signal,
      keepalive: body.action === 'leave',   // still sent as the page closes
    });
    const data = await res.json();
    if (!res.ok || data.error) throw Object.assign(new Error('Race unavailable'), { code: data.error || 'offline' });
    return data;
  } catch (e) {
    throw e && e.code ? e : Object.assign(new Error('Race unavailable'), { code: 'offline' });
  } finally {
    clearTimeout(timer);
  }
}

export class RaceServer {
  constructor(opts) {
    this.opts = opts;
    this.request = opts.request || raceRequest;
    this.now = opts.now || (() => performance.now());
    this.setTimer = opts.setTimer || ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer || ((t) => clearTimeout(t));
    this.seq = 0;
    this.failures = 0;
    this.closed = false;
    this.round = 0;
    this.current = null;
  }

  get isHost() { return !!(this.current && this.current.isHost); }
  view() { return this.current; }

  async enter(code, { nick, char, host = false, quick = false }) {
    const body = { action: quick ? 'quick' : host ? 'create' : 'join', nick, char, code };
    const sent = this.now();
    let reply;
    try {
      reply = await this.request(body);
    } catch (e) {
      if (e.code !== 'collision') throw e;
      reply = await this.request(body);   // a new room's code was taken: the server picks another
    }
    this.token = reply.token;
    if (this.closed) return this.leave();
    this.accept(reply, sent);
    this.schedule();
  }

  accept(reply, sentAt) {
    if (this.closed) return;
    const players = reply.players.map((p) => ({
      ...readPlayer({ peer: p.peer, isMe: p.me, sameTab: true, presence: { ...p, v: 1 } }, this.opts.characters),
      here: p.here,
    }));
    const host = players.find((p) => p.peer === reply.host);
    const board = standings(players, reply.round);
    const started = this.starts !== reply.starts || this.round !== reply.round;
    this.quick = reply.quick;
    this.code = reply.code;
    this.round = reply.round;
    this.starts = reply.starts;
    this.current = {
      quick: reply.quick,
      code: reply.code,
      connected: true,
      players: players.filter((p) => p.here),
      host,
      isHost: !!(host && host.me),
      raceId: reply.round,
      latest: reply.latest,
      board,
      finished: board.length > 0 && board.every((p) => p.race.out),
      waiting: !reply.round && players.some((p) => p.race && !p.race.out),
    };
    if (started) {
      this.pending = this.sent = null;
      if (reply.round) {   // the server's start time on this device's clock, allowing for half the round trip
        const now = this.now();
        this.opts.onStart(reply.seed, reply.round, now + reply.starts - reply.now - Math.min(500, (now - sentAt) / 2));
      }
    }
    this.opts.onChange(this.current);
  }

  startRace() {
    if (!this.isHost || this.closed || this.starting) return;
    this.starting = true;
    this.schedule(0);
  }

  /** Share how this run is going: { score, r, x, out, f }. Only what changed is sent, and nothing after you're out. */
  report(run) {
    if (this.closed || !this.round || (this.pending && this.pending.out)) return;
    const next = { score: run.score, r: run.r, x: Math.round(run.x * 100) / 100, out: !!run.out, f: run.f || 'f' };
    const last = this.pending;
    if (last && Object.keys(next).every((k) => last[k] === next[k])) return;
    this.pending = next;
    if (next.out) this.schedule(0);   // tell everyone straight away
  }

  schedule(delay) {
    if (this.closed || this.busy || (this.quick && this.current && this.current.finished)) return;
    this.clearTimer(this.timer);
    const racing = this.round && !(this.pending && this.pending.out);
    const urgent = this.starting || (this.pending && this.pending.out && !(this.sent && this.sent.out));
    const wait = urgent ? 0 : racing ? (this.pending ? 155 : 350) : this.quick ? 720 : 850;
    this.timer = this.setTimer(() => this.poll(), delay ?? wait);
  }

  async poll() {
    if (this.closed || this.busy) return;
    this.busy = true;
    const sentAt = this.now();
    const starting = this.starting;
    const run = !starting && this.pending !== this.sent ? this.pending : null;
    const body = starting ? { action: 'start', round: this.current.latest }
      : { action: 'sync', quick: this.quick, round: this.round, run, seq: ++this.seq };
    let retry;
    try {
      const reply = await this.request({ ...body, token: this.token });
      if (this.closed) return;
      this.failures = 0;
      if (starting) this.starting = false;
      const mine = reply.players.find((p) => p.me);
      if (run && (!run.out || (mine && mine.race && mine.race.out))) this.sent = run;
      else if (run && run.out) retry = 300;   // being out didn't stick yet: say it again soon
      this.accept(reply, sentAt);
    } catch (e) {
      if (this.closed) return;
      if (e.code === 'expired' || e.code === 'invalid' || ++this.failures >= 5) {
        this.leave();
        this.opts.onError(e.code);
        return;
      }
      this.current = { ...this.current, connected: false };
      this.opts.onChange(this.current);
      retry = Math.min(2400, 300 * 2 ** this.failures);
    } finally {
      this.busy = false;
      this.schedule(retry);
    }
  }

  leave() {
    this.closed = true;
    this.clearTimer(this.timer);
    if (!this.token) return undefined;
    const token = this.token;
    this.token = null;
    return this.request({ action: 'leave', token }).catch(() => {});
  }
}
