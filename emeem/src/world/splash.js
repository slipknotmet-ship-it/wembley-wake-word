import * as THREE from 'three';
import { FIELD, FIELD_PARS } from './ground.js';
import { LYING_PARS } from '../engine/field.js';
import { SEE } from '../engine/see.js';
import { PUDDLE_PARS, PUDDLES } from '../engine/mirror.js';
import { FACE, HASH3, LAYERS, STRAY } from './puddleFace.js';

/**
 * world/splash.js - WATER IN THE AIR: everything that is thrown up off a wet street.
 *
 * ONE POOL, ONE DRAW CALL. All of it is cards, made before the run starts, in two halves:
 *
 *   thrown   a ring of cards, each written once when it is thrown and then forgotten. Where
 *            it is now follows from where it was, how fast it went and how long ago that was.
 *   landing  where raindrops come down. Each owns a place in a box that goes with the camera,
 *            and a moment, and looks for itself (in the vertex shader) what it has hit: in a
 *            puddle it throws up a little crown, on asphalt two or three beads, and on a lake,
 *            on sand and on snow it is not there. Nothing is ever uploaded for these.
 *
 * WHAT IT IS MADE OF. Water has no colour. A drop shows the sky, small and upside down, with
 * a bright rim; a sheet of it is glass, and where it is thin it tears. So the picture of a
 * splash in here carries no light at all: which way the water faces, and how thick it is.
 * The light is the sky's, the sun's and the nearest lamps', worked out when it is drawn. And
 * as a splash gets older, whatever is thinner than so much is not there any more: the sheet
 * tears into threads, and the threads into beads, as they do.
 *
 * WHO DRAWS IT. Where the picture is put together from several frames (engine/upscale.js) a
 * drop is somewhere else on every one of them and would be painted out. So there it goes the
 * way of the rain: straight onto the finished picture, and looks up for itself what stands
 * before it. See post.js, over().
 */

export const BEADS = 0, SHEET = 1, MIST = 2, CROWN = 3, LOW = 4;
const RAIN = 10, ROOF = 11;
/** By quality: cards to throw, raindrops that land, and how many of those on the car. */
const THROWN = [200, 420, 760, 1400], LANDS = [0, 760, 1400, 2200], ON_CAR = [0, 40, 90, 160];
const STEP = 12;             // numbers to a card
/** Squares of rings, along one side, in which the crowns go up, for each size of ring. */
const RINGED = [14, 18, 24];
/** And where in the pool each size begins. The third comes after all that a small phone has, and so
 *  when the quality is turned down there are still drops for hard ground among what is left. */
const BEGINS = [0, 196, LANDS[1]];

/* ------------------------------------------------------------ the picture */

/** What is in which corner of the picture, four across and two up. */
const TILES = 4, ROWS = 2;
const T = { crownA: 0, crownB: 1, late: 2, beads: 3, sheetA: 4, sheetB: 5, low: 6, mist: 7 };

/**
 * Draws water, out of nothing but round dabs, each so wide and so strong. They flow into
 * each other, and what comes out is a height; its slope is the way the water faces.
 * Red and green: the slope. Blue: how long this bit lasts. Alpha: how thick it is.
 */
export function paint(cell) {
  const W = cell * TILES, H = cell * ROWS;
  const high = new Float32Array(W * H), last = new Float32Array(W * H);
  let seed = 977;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  let ox = 0, oy = 0;
  const half = cell / 2, rim = 2;
  const dab = (x, y, r, thick, strong) => {
    const cx = (x + 1) * half, cy = (y + 1) * half, R = Math.max(r * half, 0.8);
    const x0 = Math.max(rim, Math.floor(cx - R)), x1 = Math.min(cell - 1 - rim, Math.ceil(cx + R));
    const y0 = Math.max(rim, Math.floor(cy - R)), y1 = Math.min(cell - 1 - rim, Math.ceil(cy + R));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const e = 1 - ((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2) / (R * R);
      if (e <= 0) continue;
      const k = (oy + j) * W + ox + i, z = Math.sqrt(e) * r * thick;
      if (z > high[k]) high[k] = z;
      const s = strong * Math.min(1, e * 2.2);
      if (s > last[k]) last[k] = s;
    }
  };
  const tile = (i) => { ox = (i % TILES) * cell; oy = Math.floor(i / TILES) * cell; };
  const mix = (a, b, t) => a + (b - a) * t;
  /** A thread of water from here, that way, bending as it goes, thinner and thinner. */
  const thread = (x, y, a, long, r0, r1, s0, s1, bend) => {
    const n = Math.max(3, Math.ceil(long / 0.022));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      dab(x, y, mix(r0, r1, t) * (0.85 + 0.3 * rnd()), 1, mix(s0, s1, t));
      a += bend / n;
      x += Math.cos(a) * long / n; y += Math.sin(a) * long / n;
    }
    return [x, y, a];
  };

  // THE CROWN, seen from a little above: a cup with a thin wall and a thick lip, and the lip
  // throws up points, and each point lets go of a bead. No two points alike, or it is a king's crown and not water.
  for (const which of [T.crownA, T.crownB]) {
    tile(which);
    const e = 0.30, wide = which === T.crownA ? 0.50 : 0.62, wave = rnd() * 6;
    const lip = (a) => (which === T.crownA ? 0.34 : 0.24) * (1 + 0.34 * Math.sin(a * 2 + wave) + 0.22 * Math.sin(a * 5 - wave));
    for (let i = 0; i < 110; i++) {
      const a = (i / 110) * Math.PI * 2, thin = 0.15 + 0.12 * Math.sin(a * 7 + wave) * Math.sin(a * 3) + 0.10 * rnd(), tall = lip(a);
      for (let v = 0; v <= 1; v += 0.07) {
        const r = mix(0.66, 1, v * v) * wide;
        dab(Math.cos(a) * r, -0.66 + v * tall + Math.sin(a) * r * e, 0.045, 0.35, (thin + 0.16 * v) * (0.3 + 0.7 * Math.min(1, v * 3)));
      }
      const r = wide * 1.02;
      dab(Math.cos(a) * r, -0.66 + tall + Math.sin(a) * r * e, 0.022 + 0.022 * rnd(), 1, 0.42 + 0.16 * Math.sin(a * 3 + wave * 2));
    }
    const n = which === T.crownA ? 9 : 12;
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd() * 1.3) / n) * Math.PI * 2, r = wide * 1.02, far = 0.06 + 0.52 * rnd() ** 1.6;
      const [x, y, b] = thread(Math.cos(a) * r, -0.66 + lip(a) + Math.sin(a) * r * e, Math.PI / 2 - Math.cos(a) * 0.72 + (rnd() - 0.5) * 0.7, far, 0.044, 0.015, 0.72, 0.56, Math.cos(a) * -0.3 + (rnd() - 0.5) * 0.5);
      dab(x, y, 0.024 + 0.034 * rnd(), 1, 1);
      if (rnd() < 0.6) dab(x + Math.cos(b) * 0.13, y + Math.sin(b) * 0.13, 0.020 + 0.016 * rnd(), 1, 0.95);
    }
  }

  // LATER the cup has fallen in, and out of the middle comes one thick finger with a bead on it.
  tile(T.late);
  for (let i = 0; i < 100; i++) { const a = (i / 100) * Math.PI * 2; dab(Math.cos(a) * 0.70, -0.66 + Math.sin(a) * 0.21, 0.045, 0.8, 0.42 + 0.1 * Math.sin(a * 5)); }
  thread(0.01, -0.68, Math.PI / 2, 0.66, 0.110, 0.040, 0.80, 0.70, 0.08);
  dab(0.0, 0.07, 0.085, 1, 1); dab(0.015, 0.34, 0.055, 1, 1);
  for (let i = 0; i < 9; i++) { const a = rnd() * 6.28, r = 0.45 + 0.45 * rnd(); dab(Math.cos(a) * r, -0.40 + rnd() * 0.55, 0.020 + 0.026 * rnd(), 1, 0.9 + 0.1 * rnd()); }

  // A HANDFUL OF BEADS, one or two large, the others small, and none of them quite round.
  tile(T.beads);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + rnd(), r = i ? 0.24 + 0.55 * rnd() : 0.06, s = i < 2 ? 0.15 + 0.05 * rnd() : 0.045 + 0.06 * rnd();
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    dab(x, y, s, 1, 1); dab(x + 0.01, y - s * 0.55, s * 0.72, 1, 0.9);
    if (i < 3) thread(x, y - s, -Math.PI / 2 + 0.2 * (rnd() - 0.5), s * 1.6, s * 0.5, 0.014, 0.66, 0.5, 0);
  }

  // A SHEET, torn off the ground by something that came down hard. It is not a fan of
  // threads. A film of water breaks by holes opening in it: what is left between them is a
  // net, the net pulls itself together where its strings meet, and those are the beads. So
  // it is drawn as cells, long ones the way the water flies: thin in the middle, stronger
  // along the edges, strongest at the corners. Around it, what has already let go.
  const dice = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) dice[i] = rnd();
  const h2 = (x, y) => dice[((x & 63) << 6) | (y & 63)];
  const soft = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const wavy = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = soft(0, 1, x - i), v = soft(0, 1, y - j);
    return mix(mix(h2(i, j), h2(i + 1, j), u), mix(h2(i, j + 1), h2(i + 1, j + 1), u), v);
  };
  const sheet = (i, foot, open, tall, across, seed2) => {
    tile(i);
    const under = foot / Math.tan(open);
    for (let py = rim; py < cell - rim; py++) for (let px = rim; px < cell - rim; px++) {
      const x = (px + 0.5) / half - 1, y = (py + 0.5) / half - 1;
      const a = Math.atan2(x, y + 0.90 + under), u = a / open;
      if (Math.abs(u) >= 1.25) continue;
      // Up from a foot that bows toward you in the middle, as the near side of a ring does.
      const up = y + 0.90 - 0.10 * u * u - 0.05 * wavy(u * 6 + seed2, 1);
      const top = tall * (0.34 + 0.50 * wavy(u * 2.1 + seed2, 7) + 0.40 * wavy(u * 7.5, seed2) ** 2 - 0.16 * wavy(u * 15, seed2 + 9)) * (1 - 0.40 * u * u);
      const t = up / top;
      if (!(t > 0 && t < 1)) continue;
      // Cells, and how far it is to the nearest two of them: even that is uneven.
      const wx = u * across + 1.7 * (wavy(x * 3 + seed2, y * 2.4) - 0.5) + 0.5 * (wavy(x * 9, y * 7 + seed2) - 0.5);
      const wy = Math.sqrt(up) * across * 0.66 + 1.7 * (wavy(x * 3, y * 2.4 + seed2) - 0.5) + 0.5 * (wavy(x * 9 + seed2, y * 7) - 0.5);
      const ci = Math.floor(wx), cj = Math.floor(wy);
      let d1 = 9, d2 = 9, d3 = 9;
      for (let n = -1; n <= 1; n++) for (let m = -1; m <= 1; m++) {
        const e = Math.hypot(ci + n + h2(ci + n + seed2, cj + m) - wx, cj + m + h2(ci + n, cj + m + seed2) - wy);
        if (e < d1) { d3 = d2; d2 = d1; d1 = e; } else if (e < d2) { d3 = d2; d2 = e; } else if (e < d3) d3 = e;
      }
      // Some of the strings are strong and some are hardly there.
      const string = (1 - soft(0, 0.30, d2 - d1)) * soft(0.12, 0.62, wavy(wx * 1.3 + 5, wy * 1.3)), knot = 1 - soft(0.02, 0.36, d3 - d1);
      const env = soft(0, 0.10, t) * (1 - 0.80 * soft(0.35, 1, t)) * (1 - soft(0.72, 1.2, Math.abs(u)));
      const film = 0.40 + 0.46 * wavy(u * 3.2 + seed2, up * 3.4) + 0.10 * (wavy(u * 11, up * 8 + seed2) - 0.5);
      const k = (oy + py) * W + ox + px;
      last[k] = Math.min(1, env * Math.max(film, film * 0.62 + 0.42 * string, knot * 1.05));
      high[k] = (0.020 + 0.014 * string + 0.040 * knot * knot + 0.085 * wavy(u * 4.5 + 1.5 * wavy(x * 4, y * 4), up * 2.6 + seed2) + 0.010 * wavy(u * 13, up * 7 + seed2)) * soft(0, 0.35, env);
    }
    // Five or six strings that got away from it, each with a bead on its end.
    for (let k = 0; k < 6; k++) {
      const u = (k + 0.5 + 0.8 * (rnd() - 0.5)) / 6 * 2 - 1, a = Math.PI / 2 - u * open, from = tall * (0.30 + 0.20 * rnd());
      const [x, y, b] = thread(u * foot + Math.cos(a) * from, -0.90 + Math.sin(a) * from, a + (rnd() - 0.5) * 0.3, tall * (0.14 + 0.36 * rnd()), 0.030, 0.013, 0.80, 0.55, -u * 0.5 + (rnd() - 0.5) * 0.6);
      dab(x, y, 0.024 + 0.026 * rnd(), 1, 1);
      if (rnd() < 0.5) dab(x + Math.cos(b) * 0.07, y + Math.sin(b) * 0.07, 0.016, 1, 0.95);
    }
    // And a few drops, close by. Every sheet brings its own, and a foot throws ten sheets: with
    // more of them than this the whole picture is full of drops, and the splash is lost in it.
    for (let k = 0; k < 20; k++) {
      const u = (rnd() + rnd() - 1) * 1.15, a = Math.PI / 2 - u * open, far = tall * (0.30 + 0.66 * Math.sqrt(rnd())) * (1 - 0.25 * u * u), r = 0.009 + 0.030 * rnd() ** 4;
      const x = u * foot + Math.cos(a) * far, y = Math.min(0.95, -0.90 + Math.sin(a) * far);
      dab(x, y, r, 1, 0.72 + 0.28 * rnd());
      if (rnd() < 0.3) dab(x - Math.cos(a) * r, y - Math.sin(a) * r, r * 0.75, 1, 0.8);
    }
  };
  sheet(T.sheetA, 0.30, 0.66, 1.70, 3.3, 3.1);
  sheet(T.sheetB, 0.42, 0.56, 1.45, 3.9, 17.7);
  sheet(T.low, 0.66, 0.46, 0.98, 5.2, 41.3);

  // AND MIST: no drops to be seen in it any more, only that it is thicker here than there.
  tile(T.mist);
  const cloud = new Float32Array(cell * cell);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 0.55, cx = (Math.cos(a) * r + 1) * half, cy = (Math.sin(a) * r + 1) * half, R = (0.16 + 0.26 * rnd()) * half;
    for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(cell, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(cell, cx + R); x++) {
      const e = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / (R * R);
      if (e > 0) cloud[y * cell + x] += e * e * 0.16;
    }
  }
  for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
    const r = Math.hypot(x / half - 1, y / half - 1), v = Math.min(1, cloud[y * cell + x]) * Math.max(0, 1 - r * r);
    const k = (oy + y) * W + ox + x;
    last[k] = v; high[k] = v * 0.12;
  }

  const d = new Uint8Array(W * H * 4);
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x, l = x ? k - 1 : k, r = x < W - 1 ? k + 1 : k, u = y ? k - W : k, o = y < H - 1 ? k + W : k;
    const dx = (high[l] - high[r]) * half * 0.5, dy = (high[u] - high[o]) * half * 0.5, n = 1 / Math.sqrt(1 + dx * dx + dy * dy);
    d[k * 4] = byte(0.5 + dx * n * 0.5); d[k * 4 + 1] = byte(0.5 + dy * n * 0.5); d[k * 4 + 2] = byte(last[k]); d[k * 4 + 3] = byte(high[k] * 6);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.name = 'splash';
  return t;
}

/* ---------------------------------------------------------------- the pool */

const f = (v) => { const s = String(+(+v).toFixed(5)); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };

/**
 * @param {number} tier    0..3
 * @param {number} most    the highest it may ever be set to: there are never more cards than that
 * @param {Float32Array|null} body  points on top of a car, x y z after x y z, for the rain to hit
 */
export function createSplash(tier, most, body) {
  const M = THROWN[most], K = LANDS[most], C = ON_CAR[most];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  const data = new Float32Array((M + C + K) * STEP);
  const buf = new THREE.InstancedInterleavedBuffer(data, STEP);
  buf.setUsage(THREE.DynamicDrawUsage);
  ['aA', 'aB', 'aC'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  // (In an array and not by itself: so large a number would be put in a new box at every throw of the dice.)
  const seed = new Uint32Array(1).fill(31);
  const rnd = () => { seed[0] = (Math.imul(seed[0], 48271) >>> 0) % 2147483647; return seed[0] / 2147483647; };

  for (let i = 0; i < C + K; i++) {
    const o = (M + i) * STEP, car = i < C && !!body;
    if (car) { const j = Math.floor(rnd() * (body.length / 3)) * 3; data[o] = body[j]; data[o + 1] = body[j + 1]; data[o + 2] = body[j + 2]; } else { data[o] = rnd(); data[o + 1] = rnd(); data[o + 2] = rnd(); }
    data[o + 3] = ((i - C) * 0.6180339887 + 40) % 1;            // its number: it is there when it rains that hard
    // Half of them are close, where one can see what they are. The boxes go into each other.
    data[o + 4] = i % 9 < 5 ? 8 : 16;
    data[o + 5] = 1.9 + 0.9 * rnd();                            // landings a second
    data[o + 6] = rnd();
    data[o + 7] = car ? rnd() : 0;
    data[o + 8] = 0.75 + 0.6 * rnd() * rnd();
    data[o + 9] = car ? ROOF : RAIN;
    data[o + 10] = rnd();
    // Some of them belong to the rings in the puddles, one to each square: where such a ring
    // begins, its crown goes up. See LAYERS in puddleFace.js.
    for (let k = 0; k < 3; k++) {
      const n = RINGED[k], q = i - C - BEGINS[k];
      if (q < 0 || q >= n * n || BEGINS[k] + n * n > K) continue;
      data[o] = q % n; data[o + 1] = Math.floor(q / n); data[o + 4] = n; data[o + 7] = k + 1;
    }
  }
  // Nothing has been thrown yet.
  for (let i = 0; i < M; i++) data[i * STEP + 3] = -99;

  const uniforms = {
    ...FIELD,
    ...FACE,
    tDrops: { value: paint(tier < 2 ? 96 : tier < 3 ? 128 : 176) },
    uNow: { value: 0 },
    uRain: { value: 0 },
    uAt: { value: new THREE.Vector2() },                        // the middle of the boxes
    uCar: { value: new THREE.Vector4() },                       // x, z, how it is turned, and whether there is one
    uCarY: { value: 0 },
    uLow: { value: new THREE.Color() },                         // the sky low down, and high up, as light
    uHigh: { value: new THREE.Color() },
    uSunC: { value: new THREE.Color() },
    uSunD: { value: new THREE.Vector3(-0.5, 0.7, 0.5) },
    uLamps: { value: new Float32Array(16) },                    // x, y, z, how bright, four times
    uUp: { value: new THREE.Vector3(0, 1, 0) },                 // up, as the camera has it
    uReach: { value: new THREE.Vector2(20, 110) },              // where the haze begins and ends
    // Set by engine/post.js: see weather.js.
    tFar: { value: null },
    uFar: { value: new THREE.Vector3(1, 1, 0) },
    uSee: SEE,                                                  // who stands before the lens is opened up: see.js
    tNoise: { value: null },
  };
  const m = new THREE.ShaderMaterial({
    name: 'splash',
    uniforms,
    transparent: true, depthWrite: false, fog: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */`
      attribute vec4 aA, aB, aC;       // from where, when; how thrown, how long; how big, what, luck, where it ends
      uniform float uNow, uRain, uCarY;
      uniform vec2 uAt, uReach;
      uniform vec4 uCar;
      uniform vec4 uLamps[ 4 ];
      uniform vec3 uSunC, uSunD, uFar;
      uniform sampler2D tNoise;
      varying vec2 vUv, vTurn;
      varying vec4 vK;                 // how torn it is, how much of it there is, how solid it is, what it is
      varying vec4 vLamp;              // the light that is not the sky's, and where it comes from
      varying vec3 vLampD;
      varying vec2 vFoot;              // metres over the ground it stands on, and how deep it is itself
      uniform float uDrops;
      ${FIELD_PARS}
      ${HASH3}
      ${LYING_PARS}
      ${PUDDLE_PARS}
      const vec3 LAMP = vec3( 1.0, 0.80, 0.56 );
      const vec4 RING_A = vec4( ${LAYERS[0].slice(0, 3).map(f).join(', ')}, 0.0 ), RING_B = vec4( ${LAYERS[1].slice(0, 3).map(f).join(', ')}, 0.0 ), RING_C = vec4( ${LAYERS[2].slice(0, 3).map(f).join(', ')}, 0.0 );
      const vec2 TURN_A = vec2( ${LAYERS[0].slice(3).map(f).join(', ')} ), TURN_B = vec2( ${LAYERS[1].slice(3).map(f).join(', ')} ), TURN_C = vec2( ${LAYERS[2].slice(3).map(f).join(', ')} );
      void main() {
        gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
        vUv = vTurn = vec2( 0.0 ); vK = vLamp = vec4( 0.0 ); vLampD = vec3( 0.0 ); vFoot = vec2( 1.0 );
        vec3 w, go = vec3( 0.0, 1.0, 0.0 );
        vec2 size;
        float tile, torn, some = 1.0, solid = 1.0, what = aC.y, luck = aC.z, floor_ = aC.w, u, flip = luck > 0.5 ? - 1.0 : 1.0, lift = 1.0;
        if ( what > 9.5 ) {
          // A RAINDROP LANDS. Where, and on what?
          bool roof = what > 10.5, ring = ! roof && aB.w > 0.5, pool = false;
          if ( ! ring && aA.w > uRain ) return;
          float pace = aB.y, t = uNow * pace + aB.z * 7.0, n = floor( t );
          float life = 0.30;
          u = fract( t ) / ( life * pace );
          if ( ! ring && u >= 1.0 ) return;
          vec2 at;
          if ( ring ) {
            // The same sum as dropRings() in puddleFace.js.
            vec4 k = aB.w < 1.5 ? RING_A : aB.w < 2.5 ? RING_B : RING_C;
            vec2 turn = aB.w < 1.5 ? TURN_A : aB.w < 2.5 ? TURN_B : TURN_C;
            mat2 m = mat2( turn.x, turn.y, - turn.y, turn.x );
            vec2 c = aA.xy + aB.x * floor( ( m * uAt / k.x + k.z - aA.xy ) / aB.x + 0.5 );
            t = uTime * k.y + hash2( c + k.z ) * 13.0; n = floor( t );
            u = ( t - n ) / ( 0.42 * k.y );
            if ( u >= 1.0 ) return;
            vec3 r = hash3( c + mod( n, 89.0 ) * vec2( 3.71, 7.13 ) );
            if ( uDrops * 1.1 - r.z < 0.05 ) return;
            at = ( ( c + 0.5 + ( r.xy - 0.5 ) * ${f(STRAY)} - k.z ) * k.x ) * m;
            luck = fract( r.z * 13.7 );
            flip = luck > 0.5 ? - 1.0 : 1.0;
          } else if ( ! roof ) {
            at = fract( aA.xy + n * vec2( 0.7549, 0.5698 ) ) * aB.x;
            at = uAt + mod( at - uAt, aB.x ) - aB.x * 0.5;
          }
          if ( roof ) {
            if ( uCar.w < 0.5 ) return;
            float s = sin( uCar.z ), k = cos( uCar.z );
            // Not the same spot every time: from where it is on the metal, a hand this way or that.
            vec2 o = aA.xz + ( fract( vec2( luck, aB.w ) + n * vec2( 0.7549, 0.5698 ) ) - 0.5 ) * 0.10;
            w = vec3( uCar.x + k * o.x + s * o.y, uCarY + aA.y, uCar.y - s * o.x + k * o.y );
            floor_ = w.y - 0.02;
          } else {
            vec2 lies = lyingAt( at );
            if ( lies.x > 0.30 || lakeField( at ) > - 0.4 ) return;
            vec3 bf = biomeField( at );
            float street = ( bf.x > 2.5 ? 1.0 - bf.z : 0.0 ) + ( bf.y > 2.5 ? bf.z : 0.0 ), sand = ( abs( bf.x - 2.0 ) < 0.5 ? 1.0 - bf.z : 0.0 ) + ( abs( bf.y - 2.0 ) < 0.5 ? bf.z : 0.0 );
            if ( sand > 0.5 ) return;
            // The same sum as in ground.js, with a stone of middling height.
            float full = smoothstep( 0.3, 0.9, lies.y );
            pool = puddleAt( at, street < 0.3 ? ${f(PUDDLES.wild)} - 0.10 * ( 1.0 - full ) : mix( ${f(PUDDLES.dry)}, ${f(PUDDLES.wet)}, lies.y ) ).x > 0.5 && gStand > 0.015;
            if ( pool != ring ) return;
            // Leaves and moss swallow most of them.
            if ( ! pool && street < 0.3 && luck < 0.55 ) return;
            w = vec3( at.x, 0.0, at.y );
            floor_ = 0.0;
          }
          float big = aC.x * ( 0.8 + 0.5 * fract( luck * 7.7 + n * 0.37 ) );
          if ( pool ) {
            // A crown that opens, tears and falls back, and then the finger out of the middle of it.
            bool late = u > 0.52;
            float v = late ? ( u - 0.52 ) / 0.48 : u / 0.52;
            size = late ? vec2( 0.095, 0.125 * ( 0.35 + 2.6 * v * ( 1.0 - v ) ) ) : vec2( 0.050 + 0.060 * sqrt( v ), 0.045 + 0.092 * sin( v * 2.2 + 0.35 ) );
            // Hardly any of them is a whole crown. Most are lopsided, low, or torn from the start.
            float odd = fract( luck * 31.7 );
            tile = late ? 2.0 : odd < 0.12 ? 0.0 : odd < 0.30 ? 1.0 : 6.0;
            torn = late ? 0.25 + 0.60 * v * v : 0.10 + 0.22 * fract( luck * 57.3 ) + 0.55 * v * v;
            size *= 0.6 * big * vec2( 0.80 + 0.55 * fract( luck * 17.9 ), 0.62 + 0.55 * fract( luck * 41.3 ) );
            go.xz = ( vec2( fract( luck * 23.1 ), fract( luck * 67.9 ) ) - 0.5 ) * 0.7;
          } else {
            // Hard ground: it bursts, low and quick.
            u = u * 2.0; if ( u >= 1.0 ) return;
            size = ( roof ? vec2( 0.032, 0.040 ) : vec2( 0.046, 0.042 ) ) * big * ( 0.45 + 0.85 * sqrt( u ) );
            tile = luck < 0.5 ? 1.0 : 0.0;
            torn = 0.25 + 0.55 * u;
            some = 0.85;
          }
          w.y += size.y * 0.62;
          // So small a thing is all rim and glint.
          solid = 1.6;
          // Far off they are fewer, and smaller than a pixel in the end.
          some *= 1.0 - smoothstep( 0.55, 1.0, length( w.xz - uAt ) / ( ring ? 7.0 : aB.x * 0.5 ) ) * 0.9;
        } else {
          float age = uNow - aA.w;
          u = age / max( aB.w, 0.01 );
          if ( age < 0.0 || u >= 1.0 || aB.w <= 0.0 ) return;
          // Fine spray is stopped by the air almost at once and hangs; a sheet is slowed; a bead is not.
          float drag = what == 2.0 ? 3.4 : what == 0.0 ? 0.5 : 1.7, g = what == 2.0 ? 0.35 : 9.8;
          w = aA.xyz + aB.xyz * ( 1.0 - exp( - age * drag ) ) / drag;
          w.y -= 0.5 * g * age * age;
          vec3 v = aB.xyz * exp( - age * drag ); v.y -= g * age;
          if ( what == 2.0 ) {
            size = vec2( aC.x * ( 0.45 + 1.5 * sqrt( u ) ) );
            tile = 7.0; torn = 0.0; solid = 0.0;
            some = smoothstep( 0.0, 0.10, u ) * ( 1.0 - u ) * ( 1.0 - u );
            float a = luck * 6.28 + u * ( luck - 0.5 );
            go = vec3( 0.0 ); vTurn = vec2( sin( a ), cos( a ) );
          } else if ( what == 0.0 ) {
            if ( w.y < floor_ - 0.03 ) return;
            go = v;
            float fast = length( v );
            size = aC.x * vec2( 1.0, 1.0 + min( fast * 0.10, 0.9 ) );
            tile = 3.0; torn = 0.20 + 0.55 * u * u;
          } else {
            // A sheet stands on the ground, leans the way it is thrown, and grows till it tears.
            float grow = 1.0 - exp( - u * 3.2 );
            size = aC.x * ( what == 3.0 ? vec2( 0.62 + 0.55 * grow, 0.35 + 2.3 * u * ( 1.0 - u ) * 1.25 ) : vec2( 0.42 + 0.62 * grow, 0.34 + 0.86 * grow ) );
            tile = what == 3.0 ? ( luck < 0.5 ? 0.0 : 1.0 ) : what == 4.0 ? 6.0 : luck < 0.5 ? 4.0 : 5.0;
            torn = mix( 0.14, 0.92, pow( u, 0.85 ) );
            some = 1.0 - smoothstep( 0.55, 1.0, u );
            go = what == 3.0 ? vec3( 0.0, 1.0, 0.0 ) : vec3( aB.x, max( aB.y, 0.6 ) * 1.5, aB.z );
            lift = what == 3.0 ? 0.62 : 0.80;
            w.y = max( w.y, floor_ - size.y * ( 0.2 + 0.9 * u ) );
          }
        }
        // FACING YOU, and turned so that up on the card is the way it goes.
        vec4 mv = viewMatrix * vec4( w, 1.0 );
        vec2 up = ( viewMatrix * vec4( go, 0.0 ) ).xy;
        if ( tile < 6.5 ) { float l = length( up ); up = l > 0.001 ? up / l : vec2( 0.0, 1.0 ); } else up = vTurn;
        float dist = - mv.z;
        if ( dist < 0.25 ) return;
        // No smaller than a pixel can show: larger, and fainter by as much.
        float px = dist / max( projectionMatrix[ 1 ][ 1 ], 0.1 ) * ( uFar.z > 0.5 ? uFar.y : 0.0025 );
        float small = min( 1.0, min( size.x, size.y ) / ( px * 2.2 ) );
        some *= small * small;
        size /= max( small, 0.25 );
        if ( some < 0.03 ) return;
        vec2 q = position.xy * size;
        if ( what > 0.5 && what < 9.5 && what != 2.0 ) q.y += size.y * lift;
        mv.xy += vec2( up.y * q.x + up.x * q.y, - up.x * q.x + up.y * q.y );
        vTurn = up;
        vUv = ( vec2( mod( tile, 4.0 ), floor( tile / 4.0 ) ) + 0.5 + vec2( position.x * flip, position.y ) * 0.49 ) * vec2( 0.25, 0.5 );
        if ( flip < 0.0 ) vTurn.x += 4.0;          // and then the picture is the other way round: see below
        gl_Position = projectionMatrix * mv;
        // Right before the lens it would be a smear; in the haze it is gone.
        some *= smoothstep( 0.4, 1.6, dist ) * ( 1.0 - smoothstep( uReach.x * 0.8, uReach.x + ( uReach.y - uReach.x ) * 0.6, dist ) );
        vK = vec4( torn, some, solid, what == 2.0 ? 1.0 : 0.0 );
        vec3 corner = w + ( vec4( mv.xyz, 0.0 ) * viewMatrix ).xyz - ( vec4( ( viewMatrix * vec4( w, 1.0 ) ).xyz, 0.0 ) * viewMatrix ).xyz;
        vFoot = vec2( corner.y - floor_, max( 0.03, min( size.x, 0.35 ) ) );
        // THE LAMPS. Seen against one, water is full of its light; with it behind you there is little.
        vec3 look = normalize( w - cameraPosition ), from = vec3( 0.0 );
        vec3 sum = uSunC * ( 0.30 + 1.1 * pow( max( dot( look, uSunD ), 0.0 ), 4.0 ) );
        from = uSunD * dot( uSunC, vec3( 0.33 ) );
        for ( int i = 0; i < 4; i ++ ) {
          if ( uLamps[ i ].w <= 0.0 ) continue;
          vec3 l = uLamps[ i ].xyz - w;
          float d2 = dot( l, l );
          l /= sqrt( d2 );
          float e = uLamps[ i ].w * 24.0 / ( 9.0 + d2 );
          float through = max( dot( look, l ), 0.0 );
          sum += LAMP * e * ( 0.04 + 1.9 * through * through );
          from += l * e;
        }
        vLamp = vec4( sum, 1.0 );
        vLampD = ( viewMatrix * vec4( from + vec3( 0.0, 0.0001, 0.0 ), 0.0 ) ).xyz;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tDrops, tFar;
      uniform vec3 uFar, uLow, uHigh, uUp;
      uniform vec4 uSee;
      varying vec2 vUv, vTurn;
      varying vec4 vK, vLamp;
      varying vec3 vLampD;
      varying vec2 vFoot;
      void main() {
        float free = smoothstep( - 0.005, 0.02, vFoot.x );
        // What stands before it. And what it stands in: mist has no edge where it meets a wall.
        if ( uFar.z > 0.5 ) {
          // He is opened up with a pattern of holes when he stands before the lens, and the picture has made
          // glass of it since. Here only the holes are left: so ask round about, or the spray has them too.
          ivec2 top = textureSize( tFar, 0 ) - 1, at = ivec2( gl_FragCoord.xy * uFar.xy * vec2( top + 1 ) );
          int wide = uSee.w > 0.0 ? 1 : 0;
          float seen = 0.0;
          for ( int y = - wide; y <= wide; y ++ ) for ( int x = - wide; x <= wide; x ++ ) {
            float gap = texelFetch( tFar, clamp( at + ivec2( x, y ), ivec2( 0 ), top ), 0 ).a - 1.0 / gl_FragCoord.w;
            seen += mix( smoothstep( - 0.16, - 0.02, gap ), smoothstep( 0.0, 0.5, gap ), vK.w );
          }
          free *= wide > 0 ? seen / 9.0 : seen;
        }
        vec4 t = texture2D( tDrops, vUv );
        float a = vK.w > 0.5 ? t.b * 0.34 : smoothstep( vK.x, vK.x + 0.16 + 0.12 * vK.x, t.b );
        a *= vK.y * free;
        if ( a < 0.006 ) discard;
        vec2 n = t.rg * 2.0 - 1.0, up = vTurn;
        if ( up.x > 2.0 ) { up.x -= 4.0; n.x = - n.x; }
        n = vec2( up.y * n.x + up.x * n.y, - up.x * n.x + up.y * n.y );
        float nz = sqrt( max( 1.0 - dot( n, n ), 0.0 ) );
        vec3 N = vec3( n, nz ), R = vec3( 2.0 * nz * n, 2.0 * nz * nz - 1.0 );
        vec3 col, L = normalize( vLampD );
        if ( vK.w > 0.5 ) col = mix( uLow, uHigh, 0.75 ) * 1.05 + vLamp.rgb * 0.30;
        else {
          float rim = 1.0 - nz, F = 0.05 + 0.95 * rim * rim * rim;
          // What it mirrors, and what you see through it, which a drop shows upside down.
          vec3 off = mix( uLow * 0.55, uHigh, smoothstep( - 0.6, 0.9, dot( R, uUp ) ) );
          vec3 thru = mix( uHigh, uLow * 0.45, smoothstep( - 0.55, 0.45, dot( N, uUp ) ) );
          float shine = pow( max( dot( R, L ), 0.0 ), 14.0 ), glow = 0.25 + 0.75 * rim;
          col = off * F * 1.3 + thru * ( 1.0 - F ) * 0.60 + uHigh * 0.34 + vLamp.rgb * ( shine * 3.0 + glow * 0.45 ) + uHigh * pow( max( dot( R, uUp ), 0.0 ), 8.0 ) * 1.6;
          // Thin film is nearly nothing, a thread is glass, and a bead is all rim and glint.
          a *= mix( clamp( 0.15 + t.a * 0.62 + F, 0.0, 0.94 ), clamp( 0.45 + F, 0.0, 0.95 ), vK.z * 0.5 );
        }
        gl_FragColor = vec4( sqrt( min( col, 1.0 ) ) * a, a );
      }`,
  });
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'water-splash';           // "water", so that the mirror leaves it out: engine/mirror.js
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 59;
  mesh.visible = false;

  let now = 0, next = 0, lastTo = -99, level = tier, thrown = 0;
  let lo = M, hi = 0;
  const range = { start: 0, count: 0 };
  const FEW = [0.45, 0.7, 1, 1.35];
  /**
   * One card, thrown from (x, y, z). floor is where it ends, late how long until it goes.
   *
   * A heavy foot throws forty of these, and a number with a fraction that is handed from one
   * function to another is put in a box of its own each time. So whoever throws many writes
   * them into `card` and calls push(): x y z, how long until it goes, vx vy vz, life, size,
   * what, nothing, where it ends.
   */
  const card = new Float64Array(STEP);
  function push() {
    const i = next, o = i * STEP, end = now + card[3] + card[7];
    next = (next + 1) % THROWN[level];
    for (let k = 0; k < STEP; k++) data[o + k] = card[k];
    data[o + 3] = now + card[3]; data[o + 10] = rnd();
    if (i < lo) lo = i;
    if (i > hi) hi = i;
    thrown++;
    if (end > lastTo) lastTo = end;
  }
  function add(what, x, y, z, vx, vy, vz, life, size, floor = 0, late = 0) {
    card[0] = x; card[1] = y; card[2] = z; card[3] = late; card[4] = vx; card[5] = vy; card[6] = vz; card[7] = life; card[8] = size; card[9] = what; card[11] = floor;
    push();
  }

  return {
    mesh, uniforms, add, push, card, rnd,
    /** How much of everything this setting can have. */
    get few() { return FEW[level]; },
    get thrown() { return thrown; },
    size: { thrown: M, landing: C + K },
    cards: () => (mesh.visible ? geo.instanceCount : 0),
    setTier(t) {
      level = Math.max(0, Math.min(most, t | 0));
      next = 0;
      for (let i = 0; i < M; i++) { data[i * STEP + 3] = -99; data[i * STEP + 7] = 0; }
      lo = 0; hi = M - 1;
    },
    /** @param {number} rain how many drops land, 0..1 */
    update(dt, rain) {
      now += dt;
      const flying = now < lastTo;
      const lands = rain > 0.01 && LANDS[level] > 0;
      mesh.visible = flying || lands;
      uniforms.uNow.value = now;
      uniforms.uRain.value = lands ? rain : 0;
      // The ones that are thrown lie first in the pool, so that in the dry nothing else is looked at.
      geo.instanceCount = lands ? M + C + LANDS[level] : THROWN[level];
      if (hi >= lo) {
        // One range, always the same object: three lets go of it once it has been sent.
        range.start = lo * STEP; range.count = (hi - lo + 1) * STEP;
        if (buf.updateRanges.length === 0) buf.updateRanges.push(range); else { buf.updateRanges.length = 1; buf.updateRanges[0] = range; range.start = 0; range.count = M * STEP; }
        buf.needsUpdate = true;
        lo = M; hi = 0;
      }
      // Nobody has splashed for a while: start counting again, while the numbers are small.
      if (!flying && !lands && now > 120) { now = 0; lastTo = -99; for (let i = 0; i < M; i++) { data[i * STEP + 3] = -99; data[i * STEP + 7] = 0; } lo = 0; hi = M - 1; }
    },
    reset() {
      for (let i = 0; i < M; i++) { data[i * STEP + 3] = -99; data[i * STEP + 7] = 0; }
      next = 0; lastTo = -99; now = 0; lo = 0; hi = M - 1;
    },
    dispose() { geo.dispose(); m.dispose(); uniforms.tDrops.value.dispose(); },
  };
}
