/**
 * tools/bake-sky.mjs - the town beyond the town, first half: pictures of it.
 *
 *   npx vite build --outDir DIST && npx vite preview --port PORT --outDir DIST &
 *   node tools/bake-sky.mjs http://127.0.0.1:PORT OUT
 *   python3 tools/bake-sky.py OUT SKIES      (second half: haze, clouds, webp)
 *
 * What stands behind the last house you can walk to has to be the same town. So
 * it is built out of the same houses (world/buildings.js) a few hundred metres
 * off, in four sheets one behind the other, and photographed all round without
 * sky, once by day and once at dusk: OUT/<time>_<sheet>_<view>.png, 32
 * degrees wide and high, every 30 degrees, looking 11.25 degrees up.
 *
 * The Studio level has a sky half again as sharp. For that the same with SIZE=1500 in
 * the environment; only the seven views that the sharp front of it looks at are taken, and what is
 * there already is left alone: on a slow machine it takes more than one go.
 */
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [,, url, out, only] = process.argv;
const SIZE = +(process.env.SIZE || 900), LARGE = SIZE > 900;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'] });
const late = setTimeout(() => { console.log('TIMEOUT'); browser.close(); process.exit(2); }, (+process.env.MAX || 540) * 1000);

/** The four sheets. Runs in the page. */
function town(H) {
  const sheets = { roofs: [], hill: [], town: [], towers: [] };
  let n = 7;
  const put = (sheet, x, z, yaw, p, y = 0) => H.put(sheets[sheet], x, z, yaw, p, y);
  const one = (sheet, kind, az, r, y = 0, yaw = 0, o = {}) => {
    const a = (az * Math.PI) / 180, p = H.plan((n = n * 31 + 17) % 99991, { kind, serial: n % 300, ...o });
    put(sheet, Math.sin(a) * r, -Math.cos(a) * r, yaw, p, y);
    return p;
  };
  /** One side of a square of streets round you: 0 ahead, 1 right, 2 behind, 3 left. `gap`: no house nearer than this to the middle. */
  const side = (sheet, s, dist, from, to, y, kinds, gap = 0) => {
    for (let t = from; t < to;) {
      const len = Math.min(to - t, 30 + ((n = n * 29 + 11) % 97) * 0.35);
      if (len < 14) break;
      const mid = t + len / 2, h = typeof y === 'function' ? y(mid) : y;
      if (!gap || Math.abs(mid) > gap + len / 2) {
        for (const p of H.row(n % 99991, len, { kinds, mix: 0.35, ends: ['party', 'windows'] })) {
          const d = dist + p.d / 2;
          if (s === 0) put(sheet, t + p.at, -d, 0, p, h);
          if (s === 2) put(sheet, t + len - p.at, d, Math.PI, p, h);
          if (s === 3) put(sheet, -d, -t - p.at, Math.PI / 2, p, h);
          if (s === 1) put(sheet, d, -t - len + p.at, -Math.PI / 2, p, h);
        }
      }
      t += len + 7;
    }
  };
  const backbay = ['brownstone', 'bowfront'], hillside = ['federal', 'bowfront'], north = ['tenement', 'shophouse', 'federal'], south = ['bowfront', 'brownstone', 'tenement'], wood = ['decker'];
  // The nearest roofs, just where the last real street has gone into the haze.
  side('roofs', 0, 176, -190, -12, 0, hillside); side('roofs', 0, 180, 12, 190, 0, north);
  side('roofs', 3, 172, -190, 190, 0, backbay); side('roofs', 1, 176, -190, 190, 0, north); side('roofs', 2, 176, -190, 190, 0, south);
  side('roofs', 0, 204, -220, -12, 3, hillside); side('roofs', 0, 208, 12, 230, 1, north);
  side('roofs', 3, 200, -210, 210, 2, backbay); side('roofs', 1, 204, -210, 210, 1, north); side('roofs', 2, 204, -210, 210, 1, wood);
  // Ahead on the left the hill with the dome on it, street above street.
  const up = (top, at, wide) => (x) => top * Math.exp(-(((x - at) / wide) ** 2));
  side('hill', 0, 262, -330, -14, up(17, -150, 110), hillside); side('hill', 0, 300, -340, -14, up(27, -160, 110), hillside); side('hill', 0, 345, -360, -14, up(36, -165, 110), hillside);
  one('hill', 'statehouse', -25.5, 322, 38, 0);
  one('hill', 'church', 1.1, 268, 0, 0);
  side('hill', 3, 262, -280, 300, up(12, 180, 120), backbay); side('hill', 3, 310, -300, 300, up(16, 180, 120), backbay);
  // Ahead on the right downtown: taller, flatter, and the clock.
  for (const [k, az, r, y] of [['warehouse', 6, 262, 0], ['market', 11, 262, 0], ['warehouse', 15.5, 285, 2], ['clocktower', 20.5, 214, 7], ['romanesque', 26.5, 262, 2], ['downtown', 30.5, 330, 4], ['warehouse', 36, 262, 0], ['romanesque', 41, 285, 3], ['downtown', 45.5, 335, 2], ['warehouse', 50, 280, 0], ['market', 56, 262, 0]]) one('town', k, az, r, y, az > 34 ? -Math.PI / 2 : 0);
  side('town', 0, 320, 12, 330, 5, north); side('town', 1, 262, -280, 280, 2, north); side('town', 1, 305, -280, 280, 4, south);
  side('town', 2, 262, -280, 280, 3, south); side('town', 2, 305, -280, 280, 5, wood);
  one('town', 'church', 118, 250); one('town', 'church', -140, 262, 2, Math.PI); one('town', 'church', -72, 262, 10, Math.PI / 2); one('town', 'romanesque', 160, 250, 0, Math.PI); one('town', 'clocktower', -100, 300, 4, Math.PI / 2);
  // Far behind all that the few tall ones: they stand nearer than they look.
  for (const [k, az, r, y, yaw] of [['tower', -58, 250, 4, 0], ['tower', -52.5, 330, 2, 0], ['downtown', -47.5, 225, 2, 0], ['tower', 33.5, 262, 2, 0], ['downtown', 38, 205, 4, 0], ['tower', 42.5, 345, 0, 0], ['tower', 100, 260, 0, Math.PI / 2], ['downtown', 93, 230, 0, Math.PI / 2], ['tower', -165, 270, 0, Math.PI]]) one('towers', k, az, r, y, yaw);
  return sheets;
}

try {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.addInitScript(() => { window.__held = null; window.requestAnimationFrame = (f) => { window.__held = f; return 0; }; });
  await page.goto(`${url}/?q=2&post=0`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 260000, polling: 100 });
  await page.evaluate(`window.town = ${town}`);
  await page.evaluate((SIZE) => {
    const E = window.__EMEEM__, S = E.state, { THREE, scene } = E.ctx, R = E.engine.renderer || E.ctx.renderer, H = E.world.props.buildings;
    const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType }), cam = new THREE.PerspectiveCamera(32, 1, 5, 2000);
    const sheets = window.town(H), canvas = document.createElement('canvas'), half = THREE.DataUtils.fromHalfFloat;
    canvas.width = canvas.height = SIZE;
    const lut = new Float32Array(65536); for (let i = 0; i < 65536; i++) lut[i] = half(i);
    // The film the game itself is shot on (three's ACES at 1.05), since the sky is drawn without it.
    const film = (r, g, b) => {
      r *= 1.05 / 0.6; g *= 1.05 / 0.6; b *= 1.05 / 0.6;
      const f = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
      const a = f(0.59719 * r + 0.35458 * g + 0.04823 * b), c = f(0.07600 * r + 0.90834 * g + 0.01566 * b), d = f(0.02840 * r + 0.13383 * g + 0.83777 * b);
      return [1.60475 * a - 0.53108 * c - 0.07367 * d, -0.10208 * a + 1.10813 * c - 0.00605 * d, -0.00327 * a - 0.07276 * c + 1.07602 * d].map((v) => { v = Math.max(0, Math.min(1, v)); return 255 * (v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); });
    };
    let now = performance.now() + 1e5;
    window.light = (time) => {
      S.env.weather = 'clear'; S.env.time = time; S.spawn.x = 0; S.spawn.z = -352; E.startRun(); S.spawn.z = 0;
      const draw = E.engine.render; E.engine.render = () => {};
      for (let i = 0; i < 80; i++) { S.monster.pos.set(0, S.monster.pos.y, -300); now += 33; window.__held(now); }
      E.engine.render = draw; draw.call(E.engine);
    };
    window.view = (sheet, az) => {
      const a = (az * Math.PI) / 180, hidden = [], fog = [scene.fog.near, scene.fog.far], back = scene.background;
      cam.position.set(0, 2.9, 0); cam.rotation.set((11.25 * Math.PI) / 180, -a, 0, 'YXZ'); cam.updateMatrixWorld(true);
      H.begin(0, -5.4, { free: true, near: 190, far: 2000, tan: 1 });
      for (const it of sheets[sheet]) if (it.k.house) H.draw(it, 0);
      H.end();
      const keep = new Set(); for (let o = H.mesh; o; o = o.parent) keep.add(o);
      scene.traverse((o) => { if (!keep.has(o) && !o.isLight && (o.isMesh || o.isPoints || o.isSprite || o.isLine) && o.visible) { o.visible = false; hidden.push(o); } });
      scene.fog.near = 1e6; scene.fog.far = 2e6; scene.background = null;
      const clear = R.getClearColor(new THREE.Color()), alpha = R.getClearAlpha(), auto = R.shadowMap.autoUpdate;
      R.shadowMap.autoUpdate = false; R.setClearColor(0, 0); R.setRenderTarget(rt); R.clear(); R.render(scene, cam);
      const px = new Uint16Array(SIZE * SIZE * 4); R.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, px);
      R.setRenderTarget(null); R.setClearColor(clear, alpha); R.shadowMap.autoUpdate = auto;
      for (const o of hidden) o.visible = true;
      [scene.fog.near, scene.fog.far] = fog; scene.background = back;
      const x = canvas.getContext('2d'), im = x.createImageData(SIZE, SIZE); let seen = 0;
      for (let i = 0; i < SIZE * SIZE; i++) {
        const j = (SIZE - 1 - Math.floor(i / SIZE)) * SIZE + (i % SIZE), k = i * 4, c = film(lut[px[k]], lut[px[k + 1]], lut[px[k + 2]]);
        im.data[j * 4] = c[0]; im.data[j * 4 + 1] = c[1]; im.data[j * 4 + 2] = c[2];
        const on = lut[px[k + 3]] > 0.5 ? 255 : 0; im.data[j * 4 + 3] = on; seen += on / 255;
      }
      x.putImageData(im, 0, 0);
      return { png: canvas.toDataURL('image/png').split(',')[1], seen: seen / SIZE / SIZE, tris: H.mesh.main.corners / 3 };
    };
  }, SIZE);
  for (const time of ['day', 'dusk']) {
    await page.evaluate((t) => window.light(t), time);
    for (const sheet of ['roofs', 'hill', 'town', 'towers']) for (let az = 0; az < 360; az += 30) {
      if ((only && !only.split(',').includes(`${time}_${sheet}_${az}`)) || (LARGE && ((az > 90 && az < 270) || existsSync(`${out}/${time}_${sheet}_${az}.png`)))) continue;
      const r = await page.evaluate(([s, a]) => window.view(s, a), [sheet, az]);
      writeFileSync(`${out}/${time}_${sheet}_${az}.png`, Buffer.from(r.png, 'base64'));
      if (only || LARGE || az === 0) console.log(time, sheet, az, r.seen.toFixed(3), Math.round(r.tris));
    }
  }
} catch (e) { console.log('FAIL', e.message); }
clearTimeout(late); await browser.close(); process.exit(0);
