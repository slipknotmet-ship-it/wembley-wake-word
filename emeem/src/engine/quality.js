/**
 * engine/quality.js
 *
 * Starts from a guess about the phone and then believes the stopwatch.
 *
 * A device cannot be asked how fast it is, so the guess only has to be sane:
 * the frame timer steps quality down when the game is genuinely slow. It never
 * steps back up mid-run, because a game that keeps changing its mind flickers.
 *
 * `?q=0..3` in the address pins a level and switches the timer off.
 */
export const TIERS = [
  { name: 'low', dpr: 1.0, shadow: 512, grass: 1100, maxTexture: 512, maxProp: 256, msaa: false, near: 11, water: 0, post: 0 },
  { name: 'medium', dpr: 1.25, shadow: 1024, grass: 2600, maxTexture: 1024, maxProp: 512, msaa: true, near: 15, water: 1, post: 0 },
  { name: 'high', dpr: 1.6, shadow: 1024, grass: 4600, maxTexture: 2048, maxProp: 1024, msaa: true, near: 19, water: 1, post: 2 },
  { name: 'ultra', dpr: 2.0, shadow: 2048, grass: 6500, maxTexture: 2048, maxProp: 1024, msaa: true, near: 24, water: 1, post: 3 },
];

/** A mouse and no touch screen: a computer, with power to spare for the lens. */
const isComputer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

export function wantsPost() {
  try {
    const p = new URLSearchParams(location.search).get('post');
    if (p !== null) return p === '1';
  } catch { /* no address bar */ }
  return isComputer();
}

export function pickTier() {
  try {
    const q = new URLSearchParams(location.search).get('q');
    if (q !== null && TIERS[+q]) return { level: +q, pinned: true };
  } catch { /* no address bar */ }
  const mem = navigator.deviceMemory || 0;           // Chrome only, tops out at 8
  const cores = navigator.hardwareConcurrency || 4;
  const px = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1);
  if ((mem && mem <= 2) || cores <= 2) return { level: 0, pinned: false };
  if ((mem && mem <= 4) || (cores <= 4 && !/iPhone|iPad|Mac/.test(navigator.userAgent))) return { level: 1, pinned: false };
  // An iPhone tells you nothing but its screen: the small ones are the old ones.
  if (/iPhone/.test(navigator.userAgent) && px < 2300) return { level: 1, pinned: false };
  if (isComputer() && cores >= 8) return { level: 3, pinned: false };
  if (mem >= 8 && cores >= 8 && px >= 2400) return { level: 3, pinned: false };
  return { level: 2, pinned: false };
}

/** Feed it real frame times; it calls `down(level)` with the level to draw at. */
export function createGovernor(start, down) {
  let level = start.level;
  let n = 0;
  let slow = 0;
  let rest = 90;                 // frames to ignore after start-up or a change
  let sum = 0;
  let before = 0;                // average frame time that caused the last step down
  let settled = false;
  return {
    get level() { return level; },
    sample(ms) {
      if (start.pinned || settled || ms > 250 || (level === 0 && !before)) return;
      if (rest > 0) { rest--; return; }
      n++;
      sum += ms;
      if (ms > 24) slow++;       // under about 42 fps
      if (n < 120) return;
      const mean = sum / n;
      if (before && mean > before * 0.93) {
        // Less to draw and no faster: something else sets the pace, such as an
        // iPhone saving its battery at 30 frames a second. Give the picture back.
        level++;
        settled = true;
        down(level);
      } else if (slow > 66 && level > 0) {
        before = mean;
        level--;
        rest = 90;
        down(level);
      } else before = 0;
      n = 0;
      slow = 0;
      sum = 0;
    },
  };
}
