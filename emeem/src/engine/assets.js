import * as THREE from 'three';
import { loadCity } from '../world/buildingSkin.js';
import { fresh } from './fresh.js';

/**
 * engine/assets.js
 *
 * Loads the photo-scanned world: skies, ground, bark, foliage and props. All of
 * it is CC0 from Poly Haven (see public/assets/CREDITS.md), baked down to about
 * 11 MB by an offline pipeline.
 *
 * URLs are relative to the page: the game is served from a sub-folder on
 * GitHub Pages and from the file system inside the Android wrapper.
 */
import { isComputer } from './quality.js';
const BASE = 'assets/';
export const SKY_NAMES = ['forest', 'mountain', 'beach', 'city', 'dusk', 'grey'];
// In the order of GROUNDS in world/ground.js. The smallest phones stop after the fifth.
const GROUND = ['forest', 'mountain', 'beach', 'city', 'moss', 'mud', 'scree', 'shingle', 'setts', 'brick', 'herring', 'cobble'];

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** With no signal at all there is nothing to try; wait for it, up to a minute. */
function online() {
  if (navigator.onLine !== false) return null;
  return Promise.race([wait(60000), new Promise((r) => { window.addEventListener('online', r, { once: true }); })]);
}

/** Four tries over eight seconds: long enough to ride out a tunnel or a change of network. */
export async function retry(fn) {
  let err;
  for (const pause of [0, 500, 2000, 5000]) {
    if (pause) { await wait(pause); await online(); }
    try { return await fn(); } catch (e) { err = e; }
  }
  throw err;
}

/** A connection can also just stop, with no error, for as long as you care to wait. */
const STALLED = 45000;

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const t = setTimeout(() => { img.onload = img.onerror = null; img.src = ''; reject(new Error(`stalled ${url}`)); }, STALLED);
    img.decoding = 'async';
    img.onload = () => { clearTimeout(t); resolve(img); };
    img.onerror = () => { clearTimeout(t); reject(new Error(`could not load ${url}`)); };
    img.src = fresh(url);
  });
}

export async function load(path, as) {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), STALLED);
  try {
    const r = await fetch(fresh(BASE + path), { signal: stop.signal });
    if (!r.ok && r.status !== 0) throw new Error(`${path}: ${r.status}`);
    return await r[as]();
  } finally { clearTimeout(t); }
}

function solid(r, g, b, a = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = 4;
  const x = c.getContext('2d');
  x.fillStyle = `rgba(${r},${g},${b},${a})`;
  x.fillRect(0, 0, 4, 4);
  return c;
}

/** Halves an image until it fits, for phones with little memory. */
function fit(img, max) {
  const w = img.width;
  const h = img.height;
  const k = Math.min(1, max / Math.max(w, h));
  if (k >= 1) return img;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function decodeProps(meta, bin) {
  const out = {};
  for (const [key, m] of Object.entries(meta)) {
    const lods = m.lods.map((l) => {
      const p = new Int16Array(bin, l.p, l.v * 4);
      const u = new Uint16Array(bin, l.u, l.v * 2);
      const pos = new Float32Array(l.v * 3);
      const uv = new Float32Array(l.v * 2);
      const k = l.ext / 32767;
      for (let i = 0; i < l.v; i++) {
        pos[i * 3] = p[i * 4] * k;
        pos[i * 3 + 1] = p[i * 4 + 1] * k;
        pos[i * 3 + 2] = p[i * 4 + 2] * k;
        uv[i * 2] = l.uv0[0] + (u[i * 2] / 65535) * (l.uv1[0] - l.uv0[0]);
        uv[i * 2 + 1] = l.uv0[1] + (u[i * 2 + 1] / 65535) * (l.uv1[1] - l.uv0[1]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, l.n, l.v * 4), 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, l.x, l.i), 1));
      return g;
    });
    out[key] = { key, tex: m.tex, mode: m.mode, size: m.size, top: m.top || 1, low: m.low || 1, lods };
  }
  return out;
}

const LEAFY = new Set(['fern', 'weed', 'shrub', 'bush', 'flower']);

/**
 * @param {{renderer:THREE.WebGLRenderer, maxProp?:number, maxTexture?:number, studio?:boolean, onProgress?:Function, extra?:Array<Promise>}} o
 *   studio - the ground stays sharp into the distance instead of turning to soup
 */
export async function loadAssets(o) {
  const { renderer } = o;
  const max = o.maxTexture || 2048;
  const maxProp = Math.min(max, o.maxProp || 1024);
  let done = 0;
  let total = 0;
  let shown = 0;
  let lost = 0;
  // The list grows while it is being worked through; the bar only goes forward.
  const tick = () => { done++; shown = Math.max(shown, done / Math.max(1, total)); if (o.onProgress) o.onProgress(shown); };
  const track = (p) => { total++; return p.then((v) => { tick(); return v; }); };
  const aniso = Math.min(o.studio ? 16 : 4, renderer.capabilities.getMaxAnisotropy());

  /** A texture that never came becomes a flat stand-in, never a crash. */
  const image = (path, fallback, cap = max) => track(
    retry(() => loadImage(BASE + path)).then((i) => fit(i, cap), (e) => {
      console.warn(String(e && e.message));
      lost++;
      return solid(...fallback);
    }),
  );
  const texture = (path, { srgb = false, flipY = true, repeat = false, mips = true, fallback = [128, 128, 128], anisotropy = aniso, cap = max, keep = false } = {}) => image(path, fallback, cap).then((img) => {
    const t = new THREE.Texture(img);
    t.flipY = flipY;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.generateMipmaps = mips;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.anisotropy = mips ? anisotropy : 1;
    t.needsUpdate = true;
    renderer.initTexture(t);
    // The picture is on the graphics chip now. Holding on to the decoded copy as
    // well would double what the game weighs.
    if (!keep) t.source.data = { width: img.width, height: img.height };
    return t;
  });
  // Flat, fairly rough, and open to the sky: see matter.js for what the last two are.
  const NORMAL = [128, 128, 205, 1];

  const json = (path) => track(retry(() => load(path, 'json')));
  const binary = (path) => track(retry(() => load(path, 'arrayBuffer')));
  // A leaf that did not load is nothing at all. Opaque, it would be a green board.
  const NO_LEAF = [70, 90, 50, 0];

  const metaP = json('prop/props.json');
  const binP = binary('prop/props.bin');
  const skyP = json('sky/sky.json');

  const skies = {};
  const skyJobs = SKY_NAMES.map(async (n) => {
    const [front, pano, light, info] = await Promise.all([
      texture(`sky/${n}_front.webp`, { mips: false, fallback: [140, 150, 160] }),
      texture(`sky/${n}_pano.webp`, { fallback: [140, 150, 160], anisotropy: 1, keep: true }),
      texture(`sky/${n}_light.webp`, { mips: false, fallback: [118, 119, 120], keep: true }),
      skyP,
    ]);
    pano.wrapS = THREE.RepeatWrapping;
    pano.needsUpdate = true;
    skies[n] = { front, pano, light, ...info.skies[n] };
  });

  /** All the grounds in one array texture, so a boundary is a blend and not a second draw. */
  const groundArray = async (suffix, srgb) => {
    // Nine of these weigh twice what four did, and a phone closes a page that weighs
    // too much. Its lens sees about 130 dots to the metre close by, and the smaller
    // size still has more than 300: only a computer can show the difference.
    const size = max <= 1024 || !isComputer() ? Math.min(768, max) : 1024;
    const imgs = await Promise.all(GROUND.slice(0, max <= 512 ? 5 : GROUND.length).map((n) => image(`ground/${n}_${suffix}.webp`, srgb ? [110, 105, 90] : NORMAL)));
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d', { willReadFrequently: true });
    const data = new Uint8Array(size * size * 4 * imgs.length);
    imgs.forEach((img, i) => {
      // Not painted over the last one: these pictures keep something in their alpha.
      x.globalCompositeOperation = 'copy';
      x.drawImage(img, 0, 0, size, size);
      data.set(x.getImageData(0, 0, size, size).data, i * size * size * 4);
    });
    const t = new THREE.DataArrayTexture(data, size, size, imgs.length);
    t.format = THREE.RGBAFormat;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    renderer.initTexture(t);
    t.source.data.data = null;   // it lives on the GPU now; give the 16 MB back
    return t;
  };

  const tex = {};
  let litter = null;
  let trees = null;
  const small = max <= 512 ? '_s' : '';
  const less = max <= 1024 ? '_s' : '';
  const put = (k, p) => p.then((t) => { tex[k] = t; });
  const jobs = [
    ...skyJobs,
    put('groundD', groundArray('diff', true)),
    put('groundN', groundArray('nor', false)),
    // [trees] Each picture comes in two sizes, and a phone only asks for the one it can hold.
    put('leavesD', texture(`tree/leaves_d${less}.webp`, { srgb: true, flipY: false, cap: 4096, fallback: NO_LEAF })),
    put('leavesN', texture(`tree/leaves_n${less}.webp`, { flipY: false, cap: 4096, fallback: [128, 128, 160, 1] })),
    put('farD', texture(`tree/far_d${less}.webp`, { srgb: true, flipY: false, cap: 4096, fallback: NO_LEAF })),
    put('farN', texture(`tree/far_n${less}.webp`, { flipY: false, cap: 4096, fallback: [128, 150, 160, 1] })),
    put('barkD', texture(`tree/bark_d${small}.webp`, { srgb: true, flipY: false, repeat: true, cap: 4096, fallback: [86, 74, 62] })),
    put('barkN', texture(`tree/bark_n${less}.webp`, { flipY: false, repeat: true, cap: 4096, fallback: NORMAL })),
    Promise.all([json('tree/trees.json'), binary('tree/trees.bin')]).then(([j, b]) => { trees = { json: j, bin: b }; }, () => { lost++; }),
    // [litter] What lies on the ground: cut-out plants, hard things, and five scanned stones.
    put('leafD', texture('ground/leaf_d.webp', { srgb: true, cap: maxProp, fallback: NO_LEAF })),
    // [leaves] The ones that fall. A phone that holds no more than this has none, and does not ask.
    ...(max > 512 ? [
      put('fallD', texture('ground/fall_d.webp', { srgb: true, fallback: NO_LEAF })),
      put('fallN', texture('ground/fall_n.webp', { fallback: [128, 128, 150, 0.8] })),
    ] : []),
    put('litterD', texture('ground/litter_d.webp', { srgb: true, flipY: false, cap: maxProp })),
    put('litterN', texture('ground/litter_n.webp', { flipY: false, cap: maxProp, fallback: NORMAL })),
    Promise.all([json('ground/litter.json'), binary('ground/litter.bin')]).then(([j, b]) => { litter = { json: j, bin: b }; }, () => { lost++; }),
    put('hullD', texture('prop/hull_d.webp', { srgb: true, repeat: true, cap: maxProp, fallback: [150, 40, 30] })),
    put('woodD', texture('prop/wood_d.webp', { repeat: true, cap: maxProp })),
    // The cloud that hides what is behind the falls. Grey, and four pictures in one: entities/fallsClouds.js.
    put('cloudP', texture(`cloud${less}.webp`, { mips: false, cap: 4096, fallback: [0, 0, 0] })),
    put('waterN', texture('prop/water_n.webp', { repeat: true, fallback: NORMAL })),
    put('city', loadCity({ image, renderer, max, anisotropy: aniso })),
    ...['concrete', 'cliff'].flatMap((n) => [
      put(`${n}_d`, texture(`prop/${n}_d.webp`, { srgb: true, repeat: true })),
      put(`${n}_n`, texture(`prop/${n}_n.webp`, { repeat: true, fallback: NORMAL })),
    ]),
  ];

  // The small file names the pictures. Asking for them does not wait for the big one.
  const meta = await metaP;
  // glTF textures are authored with V pointing down, so these are not flipped.
  for (const k of new Set(Object.values(meta).map((m) => m.tex))) {
    jobs.push(put(`${k}_d`, texture(`prop/${k}_d.webp`, { srgb: true, flipY: false, repeat: true, cap: maxProp, fallback: LEAFY.has(k) ? NO_LEAF : undefined })));
    // Leaves are lit as soft masses, not as surfaces: they have no use for one.
    if (!LEAFY.has(k)) jobs.push(put(`${k}_n`, texture(`prop/${k}_n.webp`, { flipY: false, repeat: true, fallback: NORMAL, cap: maxProp })));
  }
  const extra = (o.extra || []).map((p) => track(Promise.resolve(p)));
  await Promise.all(jobs);
  const extras = await Promise.all(extra);
  // One missing picture is a plain rock. A dozen is not the game: say so instead.
  if (lost > 2) throw new Error(`${lost} pictures never arrived`);

  const all = { skies, skyInfo: await skyP, tex, litter, trees, props: decodeProps(meta, await binP), extras };
  // [studio] The large pictures, which take the place of these one by one while the game
  // runs. Never wait for them here: see there. ?pack=0 and ?pack=1 are for looking.
  const ask = new URLSearchParams(window.location.search).get('pack');
  if (ask ? ask !== '0' : o.studio) import('./studio/pack.js').then((m) => { all.pack = m.createPack({ renderer, tex, skies }); }).catch((e) => console.warn('studio pack:', e && e.message));
  return all;
}
