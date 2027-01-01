import { DefaultLoadingManager } from 'three';

/**
 * engine/fresh.js  -  the right edition of a file, and not the one before it.
 *
 * A browser may keep a picture or a model for ten minutes without asking, and the
 * script that goes with it has a new name every time. After an update that is a
 * new script with last week's bodies in it. So every file is asked for by its
 * name AND a stamp of what is in it (vite.config.js works the stamps out): what
 * changed is fetched again, and what did not is not.
 */
/* global __STAMPS__ */
const STAMPS = typeof __STAMPS__ === 'undefined' ? {} : __STAMPS__;

export function fresh(url) {
  const at = url.lastIndexOf('assets/');
  const stamp = at < 0 || url.includes('?') ? '' : STAMPS[url.slice(at + 7)];
  return stamp ? `${url}?${stamp}` : url;
}

DefaultLoadingManager.setURLModifier(fresh);
