/**
 * EMEEM - what survives closing the tab.
 *
 * One JSON object under one key. Pure: it is handed its storage, so the node
 * test can hand it a broken one.
 *
 * THE RULE IS THAT LOADING NEVER THROWS AND NEVER RETURNS SOMETHING BROKEN.
 * localStorage can be missing (private mode), full, blocked by policy, edited by
 * hand, or half written by a browser that was killed mid-save. In every one of
 * those the game has to start, so `clean()` does not validate a save and reject
 * it - it builds a fresh one and copies across each field that makes sense. One
 * bad star count costs you that star count and nothing else.
 */

export const SAVE_KEY = 'emeem.save';
/** Where a save that would not parse is put aside, in case it matters to someone. */
export const BAD_KEY = 'emeem.save.bad';
/** The one number the game used to keep. Still written, so an older build of the
 *  game on the same site finds its best score where it left it. */
export const OLD_BEST_KEY = 'emeem.best';
export const SAVE_VERSION = 1;

export function freshSave() {
  return {
    v: SAVE_VERSION,
    best: 0,
    bank: 0,
    /** level id -> star bitmask: 1 main, 2 first bonus, 4 second. */
    stars: {},
    look: 'default',
    /** Whether the waterfall has been watched to the end, which is what lets it be skipped. */
    falls: false,
    /** Three missions on the go, and where in the list the next one comes from. */
    endless: { next: 0, slots: [] },
  };
}

/**
 * UPGRADES[n] turns a version n save into a version n + 1 one. There is nothing
 * in it yet but the shape of the thing: version 0 is "no version", which is what
 * a save written by hand or by a very early build looks like.
 */
const UPGRADES = [
  (d) => ({ ...d, v: 1 }),
];

const whole = (n, max) => (Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : 0);
const isRecord = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** Any value at all in, a complete and sane save out. */
export function clean(raw, oldBest) {
  const out = freshSave();
  out.best = whole(Number(oldBest), 1e9);
  if (!isRecord(raw)) return out;

  let d = raw;
  let v = whole(d.v, 1e6);
  // A save from a LATER version than this one is read as far as it is
  // understood rather than thrown away: the likeliest way to meet one is a
  // phone that cached yesterday's build.
  while (v < SAVE_VERSION) { d = UPGRADES[v](d); v++; }

  out.best = Math.max(out.best, whole(d.best, 1e9));
  out.bank = whole(d.bank, 1e9);
  if (isRecord(d.stars)) {
    for (const id of Object.keys(d.stars)) {
      const m = d.stars[id];
      // Never '__proto__' and friends, and never more than three bits.
      if (/^[a-z]+-\d+$/.test(id) && Number.isInteger(m) && m > 0 && m < 8) out.stars[id] = m;
    }
  }
  if (typeof d.look === 'string') out.look = d.look.slice(0, 24);
  out.falls = d.falls === true;
  if (isRecord(d.endless)) {
    out.endless.next = whole(d.endless.next, 1e6);
    if (Array.isArray(d.endless.slots)) {
      for (const s of d.endless.slots.slice(0, 3)) {
        if (isRecord(s) && typeof s.id === 'string') {
          out.endless.slots.push({ id: s.id, value: whole(s.value, 1e9), done: s.done === true });
        }
      }
    }
  }
  return out;
}

/** The browser's storage, or null. Even READING the property can throw. */
function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/** @param {{getItem:Function,setItem:Function}|null} [storage] */
export function createSave(storage = defaultStorage()) {
  const get = (k) => { try { return storage ? storage.getItem(k) : null; } catch { return null; } };
  const put = (k, v) => { try { if (storage) storage.setItem(k, v); return !!storage; } catch { return false; } };

  const text = get(SAVE_KEY);
  let raw = null;
  if (text) {
    try { raw = JSON.parse(text); } catch { put(BAD_KEY, text); }
  }
  const data = clean(raw, get(OLD_BEST_KEY));

  const api = {
    data,
    /** Writes it all. False if it could not be written, which is not an error:
     *  the run in memory carries on exactly the same. */
    flush() {
      put(OLD_BEST_KEY, String(data.best));
      return put(SAVE_KEY, JSON.stringify(data));
    },
    setBest(n) {
      const b = whole(n, 1e9);
      if (b > data.best) data.best = b;
      return api.flush();
    },
  };
  return api;
}
