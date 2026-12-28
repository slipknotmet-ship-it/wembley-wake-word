import * as THREE from 'three';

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
const BASE = 'assets/';
export const SKY_NAMES = ['forest', 'mountain', 'beach', 'city', 'dusk'];
const GROUND = ['forest', 'mountain', 'beach', 'city'];
const TREES = ['fir_a', 'fir_c', 'pine_a', 'pine_c'];

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Three tries: a phone on a train drops requests, and one lost file is not fatal. */
async function retry(fn) {
  let err;
  for (let i = 0; i < 3; i++) {
    try { return await fn(); } catch (e) { err = e; await wait(350 * (i + 1)); }
  }
  throw err;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });
}

function solid(r, g, b) {
  const c = document.createElement('canvas');
  c.width = c.height = 4;
  const x = c.getContext('2d');
  x.fillStyle = `rgb(${r},${g},${b})`;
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
 * @param {{renderer:THREE.WebGLRenderer, maxProp?:number, maxTexture?:number, onProgress?:Function, extra?:Array<Promise>}} o
 */
export async function loadAssets(o) {
  const { renderer } = o;
  const max = o.maxTexture || 2048;
  const maxProp = Math.min(max, o.maxProp || 1024);
  let done = 0;
  let total = 0;
  const tick = () => { done++; if (o.onProgress) o.onProgress(done / Math.max(1, total)); };
  const track = (p) => { total++; return p.then((v) => { tick(); return v; }); };
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  /** A texture that failed three times becomes a flat stand-in, never a crash. */
  const image = (path, fallback, cap = max) => track(
    retry(() => loadImage(BASE + path)).then((i) => fit(i, cap), (e) => {
      console.warn(String(e && e.message));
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
  const NORMAL = [128, 128, 255];

  const json = (path) => track(retry(async () => {
    const r = await fetch(BASE + path);
    if (!r.ok && r.status !== 0) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }));
  const binary = (path) => track(retry(async () => {
    const r = await fetch(BASE + path);
    if (!r.ok && r.status !== 0) throw new Error(`${path}: ${r.status}`);
    return r.arrayBuffer();
  }));

  const metaP = json('prop/props.json');
  const binP = binary('prop/props.bin');
  const skyP = json('sky/sky.json');

  const skies = {};
  const skyJobs = SKY_NAMES.map(async (n) => {
    const [front, pano, info] = await Promise.all([
      texture(`sky/${n}_front.webp`, { mips: false, fallback: [140, 150, 160] }),
      texture(`sky/${n}_pano.webp`, { fallback: [140, 150, 160], anisotropy: 1, keep: true }),
      skyP,
    ]);
    pano.wrapS = THREE.RepeatWrapping;
    pano.needsUpdate = true;
    skies[n] = { front, pano, ...info.skies[n] };
  });

  /** Four grounds in one array texture, so a boundary is a blend and not a second draw. */
  const groundArray = async (suffix, srgb) => {
    const size = Math.min(1024, max);
    const imgs = await Promise.all(GROUND.map((n) => image(`ground/${n}_${suffix}.webp`, srgb ? [110, 105, 90] : NORMAL)));
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d', { willReadFrequently: true });
    const data = new Uint8Array(size * size * 4 * imgs.length);
    imgs.forEach((img, i) => {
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
  const put = (k, p) => p.then((t) => { tex[k] = t; });
  const jobs = [
    ...skyJobs,
    put('groundD', groundArray('diff', true)),
    put('groundN', groundArray('nor', false)),
    ...TREES.map((n) => put(`tree_${n}`, texture(`tree/${n}.webp`, { srgb: true, fallback: [70, 90, 50] }))),
    ...['bark_fir', 'bark_pine'].flatMap((n) => [
      put(`${n}_d`, texture(`tree/${n}_d.webp`, { srgb: true, repeat: true })),
      put(`${n}_n`, texture(`tree/${n}_n.webp`, { repeat: true, fallback: NORMAL })),
    ]),
    put('grass', texture('prop/grass.webp', { srgb: true, fallback: [80, 110, 50] })),
    put('hullD', texture('prop/hull_d.webp', { srgb: true, repeat: true, cap: maxProp, fallback: [150, 40, 30] })),
    put('woodD', texture('prop/wood_d.webp', { repeat: true, cap: maxProp })),
    put('waterN', texture('prop/water_n.webp', { repeat: true, fallback: NORMAL })),
    ...['fac0', 'fac1', 'concrete', 'cliff'].flatMap((n) => [
      put(`${n}_d`, texture(`prop/${n}_d.webp`, { srgb: true, repeat: true })),
      put(`${n}_n`, texture(`prop/${n}_n.webp`, { repeat: true, fallback: NORMAL })),
    ]),
  ];

  const [meta, bin] = await Promise.all([metaP, binP]);
  // glTF textures are authored with V pointing down, so these are not flipped.
  for (const k of new Set(Object.values(meta).map((m) => m.tex))) {
    jobs.push(put(`${k}_d`, texture(`prop/${k}_d.webp`, { srgb: true, flipY: false, repeat: true, cap: maxProp })));
    // Leaves are lit as soft masses, not as surfaces: they have no use for one.
    if (!LEAFY.has(k)) jobs.push(put(`${k}_n`, texture(`prop/${k}_n.webp`, { flipY: false, repeat: true, fallback: NORMAL, cap: maxProp })));
  }
  const extra = (o.extra || []).map((p) => track(Promise.resolve(p)));
  await Promise.all(jobs);
  const extras = await Promise.all(extra);

  return { skies, skyInfo: await skyP, tex, props: decodeProps(meta, bin), extras };
}
