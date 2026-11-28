// Saved progress in localStorage. Every access is guarded: private mode, blocked storage or a corrupted
// value must never stop the game from starting. Validation lives in progress.js (sanitize).
import { sanitize } from './progress.js';

const KEY = 'beanie-hop:v1';

export function load() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { raw = null; }
  return sanitize(raw);
}

export function save(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch { return false; }
}
