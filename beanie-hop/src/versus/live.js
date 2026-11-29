// Live races: friends in the same race room run the same course at the same time, each on their own device,
// and see each other as ghost chickens. Built on the artifact's `room` capability using presence only (each
// player's own shared state), which anyone the platform lets into the room may set, so no one needs a special
// role. Presence is never authority: everything other players share is read through readPlayer().
//
// Protocol (all in presence, version v: 1):
//   everyone   { v, nick, char, joined, seen, race: { id, score, r, x, out, f } }
//   the host   also { host: 1 (if they made the room), go, seed, open }
// The host starts race N by sharing go = N, the course seed and open = 1 for a few seconds. Every page that sees
// a new go while it's open counts down and runs that course. A page that only sees it after it closes (it joined
// mid-race) waits for the next one. `seen` carries the last race number so a new host keeps counting up.
import { readPlayer, pickHost, standings, roomName, cleanNick } from './codes.js';

export const OPEN_MS = 4000;

export class LiveRace {
  /**
   * api: the room capability's namespace (a stand-in in tests).
   * opts: { characters: valid character ids, onChange(view), onStart(seed, raceId), onError(code), now, setTimer }
   */
  constructor(api, opts) {
    this.api = api;
    this.characters = opts.characters;
    this.onChange = opts.onChange || (() => {});
    this.onStart = opts.onStart || (() => {});
    this.onError = opts.onError || (() => {});
    this.now = opts.now || (() => Date.now());
    this.setTimer = opts.setTimer || ((fn, ms) => setTimeout(fn, ms));
    this.room = null;
    this.players = [];
  }

  get inRoom() { return !!this.room; }

  /** Enter race room `code` (making it if `host`). Rejects if the room can't be joined (e.g. not_permitted). */
  async enter(code, { nick, char, host = false }) {
    if (this.room) await this.leave();
    const room = await this.api.join(roomName(code));
    this.room = room;
    this.code = code;
    this.handled = 0;       // the last race number this page started or skipped
    this.raceId = 0;        // the race this page is in (0: none yet)
    this.waiting = false;   // a race is on that this page joined too late for
    this.connected = room.connected();
    this.mine = { v: 1, nick: cleanNick(nick) || 'Player', char, joined: this.now(), host: host ? 1 : 0, seen: 0, go: 0, seed: null, open: 0, race: null };
    this.unsub = [
      room.onPeers(() => this.refresh(), (e) => this.fail(e)),
      room.onConnection((c) => { this.connected = c; this.changed(); }, (e) => this.fail(e)),
    ];
    await room.presence({ ...this.mine });
    this.refresh();
    return code;
  }

  refresh() {
    if (!this.room) return;
    this.players = this.room.peers().map((p) => readPlayer(p, this.characters)).filter(Boolean)
      .sort((a, b) => a.joined - b.joined || (a.peer < b.peer ? -1 : 1));
    this.host = pickHost(this.players);
    this.maxGo = this.players.reduce((m, p) => Math.max(m, p.go, p.seen), this.handled);
    const h = this.host;
    if (h && h.go > this.handled) {
      this.handled = h.go;
      this.waiting = !(h.open && h.seed !== null);   // started before we got here: wait for the next one
      if (this.waiting) this.send({ seen: h.go });
      else {                                          // a fresh start: run it
        this.raceId = h.go;
        this.send({ seen: h.go, race: null });
        this.onStart(h.seed, h.go);
      }
    }
    this.changed();
  }

  /** The host starts the next race on course `seed`. Returns the race number, or 0 if this page isn't the host. */
  startRace(seed) {
    if (!this.isHost) return 0;
    const go = this.maxGo + 1;
    this.send({ go, seed, open: 1 });
    this.setTimer(() => { if (this.room && this.mine.go === go) this.send({ open: 0 }); }, OPEN_MS);
    this.refresh();
    return go;
  }

  /** Share how this page's run is going: { score, r, x, out, f }. Sends only what changed. */
  report(run) {
    if (!this.room || !this.raceId) return;
    const race = { id: this.raceId, score: run.score | 0, r: run.r | 0, x: Math.round(run.x * 100) / 100, out: !!run.out, f: run.f || 'f' };
    const last = this.mine.race;
    if (last && last.id === race.id && last.score === race.score && last.r === race.r && last.x === race.x && last.out === race.out && last.f === race.f) return;
    this.send({ race });
  }

  setLook({ nick, char }) {
    if (!this.room) return;
    this.send({ nick: cleanNick(nick) || 'Player', char });
  }

  send(patch) {
    Object.assign(this.mine, patch);
    if (this.room) this.room.presence(patch).catch(() => { /* dropped: the next update carries the whole state */ });
  }

  get isHost() { return !!(this.host && this.host.me); }

  /** Everything the screens need. */
  view() {
    const board = standings(this.players, this.raceId);
    return {
      code: this.code, connected: this.connected, players: this.players, host: this.host, isHost: this.isHost,
      raceId: this.raceId, waiting: this.waiting, board,
      finished: board.length > 0 && board.every((p) => p.race.out),
    };
  }

  changed() { if (this.room) this.onChange(this.view()); }

  fail(e) {
    const code = (e && e.code) || 'upstream_error';
    this.dropRoom();
    this.onError(code);
  }

  dropRoom() {
    for (const u of this.unsub || []) { try { u(); } catch { /* already gone */ } }
    this.unsub = [];
    const room = this.room;
    this.room = null;
    this.players = [];
    return room;
  }

  async leave() {
    const room = this.dropRoom();
    if (room) { try { await room.leave(); } catch { /* gone already */ } }
  }
}
