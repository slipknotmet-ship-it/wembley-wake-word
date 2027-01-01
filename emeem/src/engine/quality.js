/**
 * engine/quality.js
 *
 * Starts from a guess about the phone and then believes the stopwatch.
 *
 * A device cannot be asked how fast it is, so the guess only has to be sane:
 * the frame timer steps quality down when the game is genuinely slow. It never
 * steps back up mid-run, because a game that keeps changing its mind flickers.
 *
 * In the address, for looking at one thing at a time:
 *   ?q=0..4      pins a level and switches the timer off (4 is a computer's: a phone gets 3)
 *   ?post=0/1    lens effects off or on, whatever the device
 *   ?up=0/1      drawing small and rebuilding sharp, off or on
 *
 * WHAT A LEVEL COSTS. `dpr` is the picture on screen without the upscaler. With
 * it, `up.dpr` is the picture on screen and `up.phone` / `up.pc` how much of each
 * side is really drawn: the first number is where it starts, the rest are the
 * steps the governor may take before it gives up a whole level. `taps` and
 * `steps` are the samples spent on contact shade and on the air, phone then
 * computer; the upscaler averages them over frames, so they look like many more.
 *
 * THE FIFTH ROW, studio, is for a computer with one of Apple's big chips. It has
 * numbers the others leave out. `box` is half the width, in metres, of the square
 * the sun throws shadows in and `ahead` how far in front of you its middle lies.
 * `strewn` is how much lies on the ground and how far that goes, where 1 is what
 * any good computer gets (world/litter.js).
 * `up.px` is how many pixels it may draw: a share of the screen means four times
 * the work on a 5K screen that it means on a small one, a number of pixels costs
 * the same on both, and the upscaler makes a full screen of them either way.
 */
export const TIERS = [
  { name: 'low', dpr: 1.0, shadow: 512, grass: 1100, maxTexture: 512, maxProp: 256, near: 11, water: 0, post: 0, taps: [0, 0], steps: [0, 0], up: { dpr: 1.0, phone: [0.66, 0.55], pc: [0.72, 0.56] } },
  { name: 'medium', dpr: 1.25, shadow: 1024, grass: 2600, maxTexture: 1024, maxProp: 512, near: 15, water: 1, post: 1, taps: [0, 6], steps: [0, 0], up: { dpr: 1.25, phone: [0.62, 0.54], pc: [0.72, 0.58] } },
  { name: 'high', dpr: 1.6, shadow: 1024, grass: 4600, maxTexture: 2048, maxProp: 1024, near: 19, water: 1, post: 2, taps: [6, 10], steps: [8, 14], up: { dpr: 1.6, phone: [0.62, 0.56, 0.50], pc: [0.77, 0.67, 0.58] } },
  { name: 'ultra', dpr: 2.0, shadow: 2048, grass: 6500, maxTexture: 2048, maxProp: 1024, near: 24, water: 1, post: 3, taps: [8, 12], steps: [9, 20], up: { dpr: 2.0, phone: [0.62, 0.56, 0.50], pc: [0.87, 0.77, 0.67, 0.58] } },
  { name: 'studio', dpr: 2.0, shadow: 4096, box: 48, ahead: 42, strewn: 1.8, grass: 6500, maxTexture: 2048, maxProp: 1024, near: 44, water: 1, post: 3, taps: [8, 16], steps: [9, 32], up: { dpr: 2.0, phone: [0.62, 0.56, 0.50], pc: [1, 0.87, 0.77, 0.67], px: 7.5e6 } },
];
export const STUDIO = 4;

/**
 * The level as the rest of the game counts it. Everything that keeps a list with
 * one entry for each level has four of them, and the fifth level is the fourth
 * with more of a few things: whoever needs to know asks engine.studio.
 */
export const grade = (level) => Math.min(3, level);

/**
 * How much of each side of the picture is drawn, step by step, on a page that
 * began at studio: no more pixels than it may have. The levels below go by the
 * same number there, or stepping down on a large screen would draw more.
 */
export function budgetSteps(up, shownPixels, out = []) {
  const k = Math.min(1, Math.sqrt(TIERS[STUDIO].up.px / Math.max(1, shownPixels)));
  out.length = up.pc.length;
  for (let i = 0; i < out.length; i++) out[i] = up.pc[i] * k;
  return out;
}

/** A mouse and no touch screen: a computer, with power to spare for the lens. */
export const isComputer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

const asked = (name) => {
  try { return new URLSearchParams(location.search).get(name); } catch { return null; }   // no address bar
};

/**
 * What the picture goes through on its way to the screen. Everything from the
 * third level up gets all of it, phones included: drawn small, the scene costs
 * so much less that the lens is paid for. A device that starts lower draws
 * straight to the screen, which is what it can do fastest.
 * @returns {{up:boolean, lens:boolean, forced:boolean}}
 */
export function pickLens(level) {
  const post = asked('post');
  const up = asked('up');
  const able = level >= 2 && post !== '0';
  return {
    lens: post !== null ? post === '1' : able,
    up: up !== null ? up === '1' : able || (post === '1' && level >= 2),
    /** Asked for by name, so it runs on levels that would not have it. */
    forced: post === '1',
  };
}

/**
 * The graphics chip, by the name it gives itself. It is the one thing that tells
 * this year's best phone from a cheap one: both have eight cores and eight
 * gigabytes as far as a page can see, and a Galaxy Ultra as it leaves the shop
 * draws a screen no wider than theirs.
 * @returns {number} 0 nothing known, 1 a top phone of the last years, 2 one of the newest
 */
export function topPhone(name = chip()) {
  if (/similar/i.test(name)) return 0;               // Firefox says what it is like, not what it is
  if (/Adreno \(TM\) 8[3-9]\d|Xclipse 9[5-9]\d|(Immortalis|Mali)-G(925|1\d{3}|9[3-9]\d)/.test(name)) return 2;
  if (/Adreno \(TM\) 7[45]\d|Xclipse 94\d|Immortalis-G7[2-9]\d/.test(name)) return 1;
  return 0;
}
let named = null;
/** What the graphics chip calls itself, or nothing. Asked once. */
export function chip() {
  if (named === null) named = askChip();
  return named;
}
function askChip() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ask = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ask ? ask.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();       // a page may only have so many
    return name;
  } catch { return ''; }
}

/**
 * A Max or an Ultra: the chips of a Mac Studio, several times what any other
 * computer we know by name has to spend. Chrome says "ANGLE (Apple, ANGLE Metal
 * Renderer: Apple M1 Max, Unspecified Version)". A browser that keeps it to
 * itself gets ultra like every other good computer, and ?q=4 is the way round.
 */
export const isStudio = (name = chip()) => /Apple M\d+ (Max|Ultra)\b/.test(name) && !/similar/i.test(name);

export function pickTier() {
  const top = topPhone();
  // Their screens show more than twice a page's own dots. The governor takes it
  // back in small steps if the chip gets hot.
  if (top === 2) { const u = TIERS[3].up; u.dpr = 2.6; u.phone = [0.62, 0.54, 0.47, 0.41]; }
  try {
    const q = new URLSearchParams(location.search).get('q');
    if (q !== null && TIERS[+q]) return { level: isComputer() ? +q : grade(+q), pinned: true };
  } catch { /* no address bar */ }
  if (isComputer() && isStudio()) return { level: STUDIO, pinned: false };
  const mem = navigator.deviceMemory || 0;           // Chrome only, tops out at 8
  const cores = navigator.hardwareConcurrency || 4;
  const px = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1);
  if ((mem && mem <= 2) || cores <= 2) return { level: 0, pinned: false };
  if ((mem && mem <= 4) || (cores <= 4 && !/iPhone|iPad|Mac/.test(navigator.userAgent))) return { level: 1, pinned: false };
  // An iPhone tells you nothing but its screen: the small ones are the old ones.
  if (/iPhone/.test(navigator.userAgent) && px < 2300) return { level: 1, pinned: false };
  if (top || (isComputer() && cores >= 8)) return { level: 3, pinned: false };
  if (mem >= 8 && cores >= 8 && px >= 2400) return { level: 3, pinned: false };
  return { level: 2, pinned: false };
}

/**
 * Feed it real frame times.
 *
 * Slow frames first cost resolution, in small steps nobody notices while the
 * upscaler is running, and only when those are used up a whole level. A level
 * begins at the first of its steps that draws no more than was being drawn: its
 * top step is often more than the bottom one of the level above, and a phone that
 * asked for relief used to get a heavier picture instead.
 *
 * ONE KIND OF SLOW IS NOT OURS. A phone saving its battery shows thirty frames a
 * second however little there is to draw. It is known by its evenness, and by
 * staying exactly as it was when a good third of the work has gone; then the
 * picture is given back. Anything else that is slow is simply slow, and a phone
 * that was helped a little and not enough must never be sent back to the top.
 *
 * STUDIO AIMS HIGHER: sixty frames a second, and not "better than forty". A frame
 * that misses its turn on a screen of sixty is a thirtieth of a second and then
 * another, perfectly even, when the chip was only a few thousandths late. So an
 * even pace is no reason for strides there: one step may be all it takes. And it
 * counts from 21 and not from 17, or a screen that runs at fifty is never at rest.
 *
 * @param {(level:number) => void} down   draw at this level, from its first step
 * @param {{count:() => number, set:(i:number) => void, across:(i:number) => number}} [scale]
 *   the steps inside the present level, and how many pixels across each of them draws
 */
export function createGovernor(start, down, scale) {
  const studio = start.level === STUDIO;
  const LATE = studio ? 21 : 24;             // under about 48 or 42 frames a second
  const MANY = studio ? 30 : 66;             // of 120
  let level = start.level;
  let step = 0;
  let n = 0;
  let slow = 0;
  let even = 0;                  // frames that took as long as the one before
  let last = 0;
  let rest = 90;                 // frames to ignore after start-up or a change
  let sum = 0;
  /** Where we were, and how long a frame took, when this try at going down began. */
  const from = { level: 0, step: 0, mean: 0 };
  let trying = false;
  let settled = false;
  const steps = () => (scale ? scale.count() : 1);
  function to(l, s) {
    if (l !== level) {
      const was = l < level && scale ? scale.across(step) : Infinity;
      level = l;
      step = 0;
      rest = 90;
      down(level);
      if (scale) for (; s + 1 < steps() && scale.across(s) > was * 1.01; s++);
    }
    if (s !== step) { step = s; rest = Math.max(rest, 45); scale.set(step); }
  }
  return {
    get level() { return level; },
    get step() { return step; },
    sample(ms) {
      if (start.pinned || settled || ms > 250) return;
      if (rest > 0) { rest--; return; }
      n++;
      sum += ms;
      if (ms > LATE) slow++;
      if (Math.abs(ms - last) < 2.5) even++;
      last = ms;
      if (n < 120) return;
      const mean = sum / n;
      const paced = even > 100 && mean < 45;
      const helped = trying && mean < from.mean * 0.93;
      const bottom = step + 1 >= steps();
      if (slow <= MANY) trying = false;
      else if (trying && !helped && paced && bottom && (level < from.level || level === 0)) {
        to(from.level, from.step);
        settled = true;
      } else {
        if (!trying || helped) { from.level = level; from.step = step; from.mean = mean; trying = true; }
        // An even pace is probably somebody else's: find out in strides, not steps.
        if (!bottom) to(level, paced && level !== STUDIO ? steps() - 1 : step + 1);
        else if (level > 0) to(level - 1, 0);
        else settled = true;     // nothing left to give
      }
      n = 0;
      slow = 0;
      even = 0;
      sum = 0;
    },
  };
}
