/**
 * EMEEM - the trees, verified in the real game.
 *
 * Whether a wood looks like a wood is for eyes. What can be counted is counted
 * here: that each thing that makes it look so is really there and can be seen,
 * that a tree changes level without a jump, that no two neighbours are the same,
 * that what you see is what you run into, what it costs, and what is left when a
 * file never comes.
 *
 * As in ground.mjs the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/trees.mjs [--url http://127.0.0.1:4199/] [--base url of an older build] [--only parts]
 *        parts: thirteen,sparkle,levels,alike,solid,cost,leak,poor
 * --base compares what is solid where with another build, box by box.
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const BASE = arg('--base');
const ONLY = arg('--only') ? arg('--only').split(',') : null;
const part = (n) => !ONLY || ONLY.includes(n);
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];
async function open(q, { block = null, post = 0, url = URL_, width = 844, height = 390 } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (!block && (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t)))) errors.push(t.slice(0, 300)); });
  await page.addInitScript(() => {
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
  });
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${url}${url.includes('?') ? '&' : '?'}q=${q}${post ? '' : '&post=0'}`, { waitUntil: 'load', timeout: 420000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 420000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, draw = E.engine.render, R = E.engine.renderer, gl = R.getContext();
    let now = performance.now() + 1e5;
    const W = E.world, trees = W.props.trees;
    const T = window.__T = {
      E, S, W, trees, R, gl,
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      him() { const p = S.player.pos; S.monster.pos.set(p.x, S.monster.pos.y, p.z + 45); S.monster.vel.set(0, 0, 0); },
      stand(x, z, weather = 'clear', time = 'day', steps = 45) {
        S.spawn.x = x; S.spawn.z = z; S.env.weather = weather; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
        for (let i = 0; i < steps; i++) { T.him(); T.step(); }
        for (let i = 0; i < 2; i++) { T.him(); T.step(1 / 30, true); }
      },
      /** The picture as it stands, without moving the clock. `shadows` draws the shadow map again first. */
      shot(shadows) {
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        if (shadows) R.shadowMap.needsUpdate = true;
        R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
      },
      meshes: (re) => { const a = []; W.props.group.traverse((o) => { if (o.isMesh && re.test(o.name)) a.push(o); }); return a; },
      /** Which pixels a set of meshes owns. */
      mask(re) {
        const a = T.shot(), on = T.meshes(re).filter((m) => m.visible); for (const m of on) m.visible = false;
        R.shadowMap.autoUpdate = false; const b = T.shot(); R.shadowMap.autoUpdate = true; for (const m of on) m.visible = true;   // what they shade is not them
        const k = new Uint8Array(a.length / 4); let n = 0;
        for (let i = 0; i < k.length; i++) if (Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]) > 12) { k[i] = 1; n++; }
        return { k, n, share: +(n / k.length * 100).toFixed(1) };
      },
      /** How much the picture changes there, on average, in steps of 255; and whether it gets lighter. */
      diff(a, b, m) { let s = 0, l = 0, n = 0; for (let i = 0; i < a.length / 4; i++) { if (m && !m.k[i]) continue; n++; for (let c = 0; c < 3; c++) { const d = a[i * 4 + c] - b[i * 4 + c]; s += Math.abs(d); l += d; } } return { by: +(s / n / 3).toFixed(2), lighter: +(l / n / 3).toFixed(2) }; },
      without(m, off, on, shadows) { const a = T.shot(shadows); off(); const b = T.shot(shadows); on(); if (shadows) T.shot(true); return T.diff(a, b, m); },
      flat(r, g, b, al = 255) { const t = new E.ctx.THREE.DataTexture(new Uint8Array([r, g, b, al]), 1, 1); t.needsUpdate = true; return t; },
      /** Takes a picture out of every material that has it, and puts it back. */
      swap(list, key, t) { const was = list.map((m) => m[key]); list.forEach((m) => { m[key] = t; }); return () => list.forEach((m, i) => { m[key] = was[i]; }); },
      all() { const out = []; for (const set of trees.logs) set.forEach((l, snag) => l.forEach((b) => { for (let i = 0; i < b.n; i++) out.push([...b.buf.array.slice(i * 16, i * 16 + 16), snag]); })); return out; },
    };
  });
  return page;
}
/** More of the wood and the mountain, for counting: only trees in front of the camera are in the lists. */
const MORE = [-120, -70, -20, 30, 80, 130].flatMap((x) => [['', x, -20], ['', x, -70], ['', x, -175]]);
const PLACES = [['the start', 0, 0], ['deep wood', -40, -80], ['the edge of it', 6, -136], ['mountain', -22, -165], ['lake shore', 6, -236], ['beach', 6, -640], ['far shore', 3, -1478], ['city', 6, -345]];

if (part('thirteen')) {
  console.log('\n== the thirteen, one by one ==');
  const p = await open(2);
  const r = await p.evaluate(() => {
    const T = window.__T, { E, trees, gl } = T, M = E.engine.matter, out = {};
    const bark = trees.logs[0][0][0].mesh.material;
    const near = trees.crowns.map((c) => c.near.mesh.material), mid = trees.crowns.map((c) => c.mid.mesh.material), far = trees.far.mesh.material;
    T.stand(0, 0);
    const wood = T.mask(/^trunk/), crown = T.mask(/^crown/);
    out.wood = wood.share; out.crown = crown.share;
    { // The same noise makes the clouds, whose shade falls on trunks as well: none of that, in either picture.
      const was = M.tNoise.value, g = T.flat(128, 128, 128, 128), c = M.uCloud.value.w, d = M.uMatter.value.y; M.uCloud.value.w = M.uMatter.value.y = 0;
      out.noise = T.without(wood, () => { M.tNoise.value = g; }, () => { M.tNoise.value = was; }).by; M.uCloud.value.w = c; M.uMatter.value.y = d; }
    { let back; const f = T.flat(128, 128, 205); out.relief = T.without(wood, () => { back = T.swap([bark], 'normalMap', f); }, () => back()).by; }
    { let back; const f = T.flat(128, 128, 160); out.leafRelief = T.without(crown, () => { back = T.swap([...near, ...mid, far], 'normalMap', f); }, () => back()).by; }
    { const a = T.flat(128, 128, 60), b = T.flat(128, 128, 255); let back = T.swap([bark], 'normalMap', a); const x = T.shot(); back(); back = T.swap([bark], 'normalMap', b); const y = T.shot(); back(); out.rough = T.diff(x, y, wood).by; }
    { const a = [...trees.crowns.flatMap((c) => [c.near, c.mid])]; const was = new Map(); out.inside = T.without(crown, () => { for (const b of a) { const l = b.g.attributes.leaf; if (was.has(l)) continue; was.set(l, l.array.slice()); for (let i = 0; i < l.array.length; i += 2) l.array[i] = 255; l.needsUpdate = true; } }, () => { for (const [l, v] of was) { l.array.set(v); l.needsUpdate = true; } }).lighter; }
    { // Rocks have such a shade too. Only the ground round the feet of trunks counts.
      const c = T.meshes(/^contact/).filter((m) => m.visible), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, feet = { k: new Uint8Array(W * H) }, v = new E.ctx.THREE.Vector3(), cam = E.engine.camera; let n = 0;
      for (const t of T.all()) { const d = Math.hypot(t[0] - cam.position.x, t[2] - cam.position.z); if (d > 30 || t[4] < 7) continue; v.set(t[0], 0, t[2]).project(cam); if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) continue; n++; const r = t[6] * 2.6 / d * H * 0.74, x0 = (v.x + 1) / 2 * W, y0 = (v.y + 1) / 2 * H; for (let y = Math.max(0, y0 - r * 0.5 | 0); y < Math.min(H, y0 + r * 0.3); y++) for (let x = Math.max(0, x0 - r | 0); x < Math.min(W, x0 + r); x++) feet.k[y * W + x] = 1; }
      for (let i = 0; i < wood.k.length; i++) if (wood.k[i]) feet.k[i] = 0;
      out.feet = n; out.foot = T.without(feet, () => c.forEach((m) => { m.visible = false; }), () => c.forEach((m) => { m.visible = true; })).lighter; }
    { const was = M.uSkyL.value.clone(); out.sky = T.without(wood, () => { M.uSkyL.value.set(0, 0, 0); }, () => { M.uSkyL.value.copy(was); }).by; }
    { const a = trees.crowns.map((c) => c.cast.mesh); const g = T.mask(/^trunk/); out.shadow = T.without(null, () => a.forEach((m) => { m.castShadow = false; }), () => a.forEach((m) => { m.castShadow = true; }), true).lighter; out.shadowOnTrunks = T.without(g, () => a.forEach((m) => { m.castShadow = false; }), () => a.forEach((m) => { m.castShadow = true; }), true).by; }
    { let back; const f = T.flat(128, 128, 0); out.through = T.without(crown, () => { back = T.swap([...near, ...mid, far], 'normalMap', f); }, () => back()); const g = T.flat(128, 128, 255); back = T.swap([...near, ...mid, far], 'normalMap', f); const dark = T.shot(); back(); back = T.swap([...near, ...mid, far], 'normalMap', g); const lit = T.shot(); back(); out.through = T.diff(lit, dark, crown).lighter; }
    { const a = T.meshes(/^needles/)[0]; let n = 0, seen = 0, light = 0; for (let i = 0; i < 26; i++) { for (let k = 0; k < 15; k++) { T.him(); T.step(); } const m = T.mask(/^needles/); n += m.n; if (m.n) { seen++; const d = T.without(m, () => { a.visible = false; }, () => { a.visible = true; }); light += d.lighter * m.n; } } out.needles = { there: !!a, seen, pixels: n, lighter: +(light / Math.max(1, n)).toFixed(1) }; }
    { // Rain: the same place, the same light, only wet.
      const w = trees.field.uWetK.value; T.stand(0, 0); const was = w.clone(), m = T.mask(/^trunk/); w.set(0, 0, 0, 0); const dry = T.shot(); w.set(1, 1, 1, 1); const wet = T.shot(); w.copy(was); out.rain = T.diff(wet, dry, m); }
    return out;
  });
  ok('the trees are there to be seen', r.wood > 4 && r.crown > 8, `trunks ${r.wood}% of the picture, crowns ${r.crown}%`);
  ok(' 1 noise: plates and lichen on the bark, never the same twice', r.noise > 1.5, `${r.noise} of 255 where trunks are`);
  ok(' 2 normal maps: the bark and the needles have relief', r.relief > 1.2 && r.leafRelief > 0.8, `bark ${r.relief}, needles ${r.leafRelief}`);
  ok(' 3 roughness: how rough the bark is changes how it shines', r.rough > 0.25 && r.rain.by > 1, `${r.rough} between smooth and rough; rain alone changes trunks by ${r.rain.by}`);
  ok(' 4 occlusion: crowns are dark inside, trunks sit in the ground', r.inside < -2 && r.foot < -2, `${r.inside} inside crowns, ${r.foot} on the ground round the feet of ${r.feet} trunks`);
  ok(' 5 the measured sky lights them', r.sky > 1, `${r.sky} without it`);
  ok(' 6 crowns throw their shadow on the ground and on trunks', r.shadow < -0.4 && r.shadowOnTrunks > 0.2, `${r.shadow} over the picture, ${r.shadowOnTrunks} on trunks`);
  ok(' 8 light comes through the needles', r.through > 1.5, `${r.through} lighter with it`);
  ok(' 9 needles fall, now and then, small, and none shines', r.needles.there && r.needles.seen >= 6 && r.needles.pixels / 26 < 90 && r.needles.lighter < 12, JSON.stringify(r.needles));
  const a = await p.evaluate(async () => {
    const T = window.__T;
    // 6 once more: do the shadows move with the crowns? Same place, same sun, two moments.
    T.stand(0, 0);
    // Only the shadow map is drawn with the wind shifted, and then held. The picture itself is not, or the grass would pass this alone.
    const G = T.mask(/^(crown|trunk|needles)/), k = { k: G.k.map((v) => 1 - v) };
    const F = T.E.engine.matter.uWind.value, casters = T.trees.crowns.map((c) => c.cast.mesh);
    const moved = (on) => { casters.forEach((m) => { m.castShadow = on; }); T.shot(true); const one = T.shot(), was = F.x; F.x += 0.6; T.shot(true); F.x = was; T.R.shadowMap.autoUpdate = false; const two = T.shot(); T.R.shadowMap.autoUpdate = true; casters.forEach((m) => { m.castShadow = true; }); return T.diff(one, two, k).by; };
    const withCrowns = moved(true), without = moved(false); T.shot(true);
    // 11: how light the needles and the bark really are, before any sun.
    const lum = async (f) => { const i = await createImageBitmap(await (await fetch(`assets/tree/${f}.webp`)).blob()); const c = new OffscreenCanvas(256, 256), x = c.getContext('2d'); x.drawImage(i, 0, 0, 256, 256); const d = x.getImageData(0, 0, 256, 256).data; let s = 0, n = 0; const lin = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4; for (let j = 0; j < d.length; j += 4) if (d[j + 3] > 200) { s += 0.21 * lin(d[j]) + 0.72 * lin(d[j + 1]) + 0.07 * lin(d[j + 2]); n++; } return +(s / n).toFixed(3); };
    return { withCrowns, without, leaf: await lum('leaves_d_s'), bark: await lum('bark_d_s') };
  });
  ok(' 6 and the shadows move as the wind moves the crowns', a.withCrowns > 0.02 && a.withCrowns > a.without * 3, `${a.withCrowns} on everything that is not a tree, ${a.without} when crowns throw none`);
  ok('11 colours are those of needles and bark', a.leaf > 0.015 && a.leaf < 0.12 && a.bark > 0.03 && a.bark < 0.25, `needles reflect ${a.leaf}, bark ${a.bark}`);
  await p.close();

  const l = await open(2, { post: 1 });
  const w = await l.evaluate(() => {
    const T = window.__T, { E, R } = T, out = {};
    // 7. The engine runs its mirror only where there is water to look at, and the first lake leaves the whole
    // world out of it because of what lies past the falls. So: the far lake, and the mirror's own picture.
    const mir = E.engine.mirror; let best = null;
    // (That lake lies in the city. At the first three a house may stand before the trees; the last looks at open shore.)
    for (const [x, z] of [[3, -1450], [25, -1455], [40, -1460], [-110, -1455]]) {
      T.stand(x, z); for (let i = 0; i < 4; i++) { T.him(); T.step(1 / 30, true); }
      if (!mir.on) { out[x] = 'no mirror'; continue; }
      const look = () => { E.engine.render(); const t = mir.target, px = new Uint8Array(t.width * t.height * 4); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, px); return px; };
      const a = look(), on = T.meshes(/^(trunk|crown)/).filter((m) => m.visible); on.forEach((m) => { m.visible = false; }); const b = look(); on.forEach((m) => { m.visible = true; });
      let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 3] - b[i + 3]) > 18) n++;
      out[x] = +(n / a.length * 400).toFixed(2); best = Math.max(best || 0, out[x]);
    }
    out.best = best;
    return out;
  });
  ok(' 7 they stand on their heads in the far lake', w.best > 0.5, `share of the mirror that is trees, by place: ${JSON.stringify(w)}`);
  const v = await l.evaluate(() => {
    const T = window.__T, { E, R } = T, out = {};
    T.stand(0, 0); for (let i = 0; i < 12; i++) { T.him(); T.step(1 / 60, true); }
    // 10: how much sunlit mist the engine finds along every line of sight, before it becomes a picture. Nothing
    // in that depends on a crown but the light it takes away. With, without, with again: drift goes out.
    const t10 = E.engine.lens.post.targets.airA, f10 = E.ctx.THREE.DataUtils.fromHalfFloat;
    const air = () => { const n = t10.width * t10.height, sum = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)], px = new Uint16Array(n * 4); for (let i = 0; i < 20; i++) { T.him(); T.step(1e-4, true); if (i < 4) continue; R.readRenderTargetPixels(t10, 0, 0, t10.width, t10.height, px); for (let k = 0; k < n * 4; k++) sum[k & 3][k >> 2] += f10(px[k]) / 16; } return sum; };
    const c = T.trees.crowns.map((k) => k.cast.mesh), a = air(); c.forEach((m) => { m.castShadow = false; }); const b = air(); c.forEach((m) => { m.castShadow = true; }); const a2 = air();
    out.air = [0, 1, 2, 3].map((ch) => { let is = 0, by = 0, drift = 0, less = 0; const n = a[ch].length; for (let k = 0; k < n; k++) { const m = (a[ch][k] + a2[ch][k]) / 2; is += m / n; by += Math.abs(b[ch][k] - m) / n; less += (m - b[ch][k]) / n; drift += Math.abs(a[ch][k] - a2[ch][k]) / 2 / n; } return { is: +is.toFixed(4), by: +by.toFixed(4), less: +less.toFixed(4), drift: +drift.toFixed(4) }; });
    // 13: the upscaler's own list of what moved, with the camera still and the wind blowing.
    const mo = E.engine.lens.post.upscaler.motion, sc = E.engine.scene.getObjectByName('props').userData.sway, t = mo.target;
    const read = () => { const px = new Uint16Array(t.width * t.height * 4); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, px); return px; };
    const f = E.ctx.THREE.DataUtils.fromHalfFloat;
    for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 60, true); }
    const list = mo.ready().children.filter((o) => o.material.name === 'motion of crowns' && o.visible), now = read();
    list.forEach((o) => { o.material.visible = false; }); T.him(); T.step(1 / 60, true); const bare = read(); list.forEach((o) => { o.material.visible = true; });
    let n = 0, n0 = 0, far = 0, most = 0; for (let i = 0; i < now.length; i += 4) { if (f(bare[i + 3]) > 0.5) n0++; if (f(now[i + 3]) < 0.5) continue; n++; if (f(bare[i + 3]) > 0.5) continue; const d = Math.hypot(f(now[i]) * t.width, f(now[i + 1]) * t.height); far += d; most = Math.max(most, d); }
    Object.assign(out, { sway: !!sc, doubles: list.length, near: T.trees.crowns.filter((c) => c.near.mesh.visible).length, told: +((n - n0) / now.length * 400).toFixed(2), mean: +(far / Math.max(1, n - n0)).toFixed(3), most: +most.toFixed(2) });
    return out;
  });
  const beam = v.air[1];   // see the end of makeAir in post.js: how much lit mist
  ok('10 beams fall between the crowns', beam.by > beam.drift * 3 && beam.less < 0, `sunlit mist ${beam.is}; crowns change it by ${beam.by} and take away ${-beam.less}, drift ${beam.drift}`);
  ok('13 the upscaler is told how each near crown moves', v.sway && v.doubles === v.near && v.told > 0.5 && v.mean > 0 && v.most < 12, `${v.doubles} of ${v.near} near crowns, ${v.told}% of the picture, moved ${v.mean} pixels on average and ${v.most} at most`);
  await l.close();

}

if (part('sparkle')) {
  // 12: the eye creeps forward a centimetre a frame, then five, and no needle may blink. The corner with the
  // Protector's portrait is left out: he pulls faces, and that alone was three quarters of all that blinked.
  for (const q of [0, 1, 2, 3]) {
    const blink = async (url, control) => {
      const n = await open(q, { post: 1, url });
      const s = await n.evaluate((control) => {
        const T = window.__T, { gl, S, E } = T, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
        if (E.world.leaves) { E.world.leaves.many = 0; if (E.world.leaves.mesh) E.world.leaves.mesh.visible = false; }      // needles only: a leaf on its way down blinks as it turns
        const grab = () => { const px = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
        const run = (go) => {
          T.stand(0, 0); for (let i = 0; i < 16; i++) { T.him(); T.step(1 / 60, true); }
          // A pixel that goes up and comes down again at once has blinked. One that changes and stays has not.
          let was = grab(); S.player.pos.z -= go; T.him(); T.step(1 / 60, true); let now = grab(), blinks = 0, n = 0;
          for (let k = 0; k < 8; k++) {
            S.player.pos.z -= go; T.him(); T.step(1 / 60, true); const next = grab();
            for (let y = H * 0.66 | 0; y < H * 0.97; y++) for (let x = 0; x < W * 0.86; x++) { const i = (y * W + x) * 4 + 1; n++; const a = now[i] - was[i], b = next[i] - now[i]; if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) > 26) blinks++; }
            was = now; now = next;
          }
          return +(blinks / n * 1000).toFixed(2);
        };
        const out = [run(0.01), run(0.05)];
        if (control) {
          // The needles without their smaller pictures must be caught, or this measures nothing.
          const maps = new Set(T.trees.crowns.flatMap((c) => [c.near, c.mid]).map((b) => b.mesh.material.map).concat(T.trees.far.mesh.material.map));
          // Told to the chip and not to three: a picture sent again after loading is sent empty, and no trees do not blink either.
          const before = T.mask(/^crown/).share;
          maps.forEach((t) => { gl.bindTexture(gl.TEXTURE_2D, T.R.properties.get(t).__webglTexture); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_ANISOTROPY_EXT || 0x84fe, 1); }); T.R.resetState();
          out.push(run(0.05), before, T.mask(/^crown/).share);
        }
        return out;
      }, control);
      await n.close(); return s;
    };
    const s = await blink(URL_, true), old = BASE ? await blink(BASE, false) : null;
    ok(`12 needles do not sparkle at ?q=${q}`, s[0] < 0.6 && s[1] < 1.5 && (!old || s[1] < Math.max(1, old[1] * 1.5)), `in a thousand pixels where the crowns are ${s[0]} blink creeping and ${s[1]} walking${old ? `; in the build before ${old[0]} and ${old[1]}` : ''}`);
    ok(`   and sparkling needles would have been noticed at ?q=${q}`, s[2] > s[1] * 1.3 && s[4] > s[3] * 0.5, `${s[2]} with the smaller pictures taken away; crowns cover ${s[4]}% then, ${s[3]}% before`);
  }
}

if (part('levels')) {
  console.log('\n== from one level to the next ==');
  for (const q of [0, 1, 2]) {
    const p = await open(q);
    const r = await p.evaluate(() => {
      const T = window.__T, { trees } = T; T.stand(-40, -80);
      const m = T.mask(/^crown/);
      // Everything stands still but the place the levels are measured from. Half a metre at a time.
      const u = trees.eye.value, z0 = u.y; const steps = []; let was = T.shot();
      for (let i = 1; i <= 5; i++) { u.y = z0 - i * 0.5; const now = T.shot(); steps.push(T.diff(was, now, m).by); was = now; }
      u.y = z0;
      // For comparison: what really running half a metre does to the same picture.
      const a = T.shot(); T.E.engine.camera.position.z -= 0.5; T.E.engine.camera.updateMatrixWorld(true); const b = T.shot(); T.E.engine.camera.position.z += 0.5; T.E.engine.camera.updateMatrixWorld(true);
      return { steps, running: T.diff(a, b, m).by };
    });
    ok(`?q=${q}: the change is far less than the running itself`, Math.max(...r.steps) < r.running * 0.45, `${r.steps.join(', ')} a half metre, against ${r.running}`);
    await p.close();
  }
}

if (part('alike') || part('solid')) {
  const p = await open(1);
  if (part('alike')) {
    console.log('\n== no two the same ==');
    const r = await p.evaluate((P) => {
      const T = window.__T; let pairs = 0, same = 0, n = 0; const kinds = new Set(), tall = [];
      for (const [, x, z] of P) {
        T.stand(x, z, 'clear', 'day', 4);
        const seen = T.all(); n += seen.length;
        const crownOf = new Map(); T.W.props.trees.crowns.forEach((c, k) => { for (const b of [c.near, c.mid]) for (let i = 0; i < b.n; i++) crownOf.set(b.buf.array[i * 16] + '/' + b.buf.array[i * 16 + 2], k); });
        const f = T.trees.far; for (let i = 0; i < f.n; i++) crownOf.set(f.buf.array[i * 16] + '/' + f.buf.array[i * 16 + 2], f.kind.array[i]);
        seen.forEach((a) => { const k = crownOf.get(a[0] + '/' + a[2]); if (k !== undefined) kinds.add(k); if (z > -100 && !a[16]) tall.push(a[4]); });
        for (let i = 0; i < seen.length; i++) for (let j = 0; j < i; j++) { const a = seen[i], b = seen[j]; if (Math.hypot(a[0] - b[0], a[2] - b[2]) > 12) continue; pairs++; if (crownOf.get(a[0] + '/' + a[2]) === crownOf.get(b[0] + '/' + b[2]) && Math.abs(Math.sin((a[3] - b[3]) / 2)) < 0.17 && Math.abs(a[4] / b[4] - 1) < 0.04) same++; }
      }
      tall.sort((a, b) => a - b);
      return { n, pairs, same, kinds: kinds.size, low: +tall[0].toFixed(1), high: +tall.at(-1).toFixed(1), middle: +tall[tall.length >> 1].toFixed(1) };
    }, [...PLACES.slice(0, 4), ...MORE]);
    ok('no two neighbours are the same tree, turned the same way, as tall', r.same === 0 && r.pairs > 100, `${r.pairs} pairs nearer than 12 m among ${r.n} trees`);
    ok('there are at least six shapes about', r.kinds >= 6, `${r.kinds}`);
    ok('big ones are 18 to 28 metres, and there are young ones', r.high > 22 && r.high < 31 && r.low < 15, `${r.low} to ${r.high} m, half of them over ${r.middle}`);
    const q = await p.evaluate(() => { const T = window.__T; T.stand(-40, -80, 'clear', 'day', 4); const a = JSON.stringify(T.all().map((v) => v.slice(0, 12).map((x) => x.toFixed(3))).sort()); T.stand(300, -60, 'clear', 'day', 4); T.stand(-40, -80, 'clear', 'day', 4); return a === JSON.stringify(T.all().map((v) => v.slice(0, 12).map((x) => x.toFixed(3))).sort()); });
    ok('a wood you come back to is the wood you left', q);
  }
  if (part('solid')) {
    console.log('\n== what you see is what you run into ==');
    const r = await p.evaluate((P) => {
      const T = window.__T; let n = 0, empty = 0, thin = 0, out = 0, low = 1e9; const worst = [];
      for (const [, x, z] of P) {
        T.stand(x, z, 'clear', 'day', 4);
        for (const a of T.all()) {
          if (Math.hypot(a[0] - x, a[2] - z) > 60) continue;
          n++;
          const box = T.W.queryAABB({ x: a[0] - 0.01, y: 0.5, z: a[2] - 0.01 }, { x: a[0] + 0.01, y: 1.5, z: a[2] + 0.01 }, [])[0];
          if (!box) { empty++; continue; }
          const half = (box.max.x - box.min.x) / 2;
          // The trunk at the height of a hand, with how far it has leaned by then, inside its box; and the box no wider than bark and a little air.
          const r1 = a[6] * 1.0 + Math.hypot(a[10], a[11]) * 1.2;
          if (r1 > half + 0.06) { out++; worst.push([+r1.toFixed(2), +half.toFixed(2)]); }
          if (half > a[6] * 1.75 + 0.1) thin++;
          if (!a[16]) low = Math.min(low, a[7]);
        }
      }
      return { n, empty, thin, out, low: +low.toFixed(2), worst: worst.slice(0, 3) };
    }, [...PLACES.slice(0, 6), ...MORE]);
    ok('every trunk has its box, and fits it', r.n > 150 && !r.empty && !r.out && !r.thin, JSON.stringify(r));
    ok('no crown hangs in front of the camera', r.low > 3.3, `the lowest begins ${r.low} m up, the camera is at 2.9`);
    if (BASE) {
      const list = (pg) => pg.evaluate((P) => { const E = window.__EMEEM__, S = E.state, out = []; for (const [, x, z] of P) { S.spawn.x = x; S.spawn.z = z; E.startRun(); S.spawn.x = S.spawn.z = 0; const b = E.world.queryAABB({ x: x - 50, y: -5, z: z - 50 }, { x: x + 50, y: 50, z: z + 50 }, []); out.push(b.map((c) => [c.min.x, c.min.z, c.max.x, c.max.y, c.max.z].map((v) => v.toFixed(3)).join(' ')).sort()); } return out; }, PLACES);
      const old = await open(1, { url: BASE }).catch((e) => String(e));
      const [a, b] = [await list(p), typeof old === 'string' ? null : await list(old)];
      ok('what is solid is what was solid before, box for box', !!b && JSON.stringify(a) === JSON.stringify(b), b ? a.map((v, i) => `${PLACES[i][0]} ${v.length}/${b[i].length}`).join(', ') : old);
      if (b) await old.close();
    }
  }
  await p.close();
}

if (part('cost')) {
  console.log('\n== what it costs ==');
  for (const q of [0, 1, 2]) for (const [width, height] of [[844, 390], [1280, 720]]) {
    if (width > 1000 && q !== 2) continue;
    const p = await open(q, { post: 1, width, height });
    const r = await p.evaluate((P) => P.map(([n, x, z]) => { const T = window.__T; let c = 0, t = 0, full = 0; for (const w of ['clear', 'rain']) { T.stand(x, z, w, 'day', 20); c = Math.max(c, T.E.engine.gpu.calls); t = Math.max(t, T.E.engine.gpu.triangles); for (const b of T.trees.batches) full = Math.max(full, b.n / b.cap); } return [n, c, t, full]; }), [...PLACES, ...(q === 2 && width < 1000 ? MORE : [])]);
    const C = Math.max(...r.map((v) => v[1])), N = Math.max(...r.map((v) => v[2]));
    ok(`?q=${q} ${width}x${height}: under 320 calls and 400,000 triangles everywhere`, C < 320 && N < 400000, `at most ${C} and ${Math.round(N / 1000)}k; ` + r.filter((v) => v[0]).map((v) => `${v[0]} ${v[1]}/${Math.round(v[2] / 1000)}k`).join(', '));
    const full = +Math.max(...r.map((v) => v[3])).toFixed(2);   // wherever that was
    ok(`?q=${q}: no list of trees is full`, full < 1, `the fullest is at ${full}`);
    await p.close();
  }
}

if (part('leak')) {
  console.log('\n== twenty runs ==');
  // A shape goes to the graphics chip when it is first seen, so first everything is seen once.
  const runs = (pg) => pg.evaluate(() => { const T = window.__T, i = T.R.info, at = [[0, 0], [-22, -165], [6, -640], [-40, -80]]; const take = () => [i.memory.geometries, i.memory.textures, i.programs.length]; const go = (n) => { for (let k = 0; k < n; k++) T.stand(...at[k % 4], 'clear', 'day', 3); return take(); }; return [go(12), go(20), go(20)]; });
  let old = null; if (BASE) { const b = await open(1, { url: BASE }); old = await runs(b); await b.close(); }
  const p = await open(1);
  // The water of the falls is made ready a little at a time, while somebody is already playing. All of it first, or it is counted as left behind.
  await p.evaluate(async () => { const o = window.__T.E.falls.group.getObjectByName('falls-wet'), w = o && o.userData.water; for (let i = 0; w && i < 4000 && !(w.prepare(30) && w.debug().real); i++) await new Promise((r) => setTimeout(r, 4)); });
  const r = await runs(p);
  ok('nothing is left behind', r[1].every((v, k) => v <= r[0][k]) && r[2].every((v, k) => v <= r[1][k]), `geometries, textures, shaders ${r.join(' then ')}${old ? `; the build before ${old.join(' then ')}` : ''}`);
  const t = await p.evaluate(() => { const T = window.__T, g = T.trees; T.stand(0, 0, 'clear', 'day', 3); const v = { near: 15, far: 130, tan: 1.5, free: false, cutZ: -1e9 }; const was = g.batches.map((q) => q.buf.array); const t0 = performance.now(); let n = 0; while (performance.now() - t0 < 300) { g.begin(v, 0, 0); g.done(); n++; } return { same: g.batches.every((q, i) => q.buf.array === was[i]), n }; });
  ok('refilling the lists makes nothing new', t.same, `${t.n} times in a third of a second`);
  await p.close();
}

if (part('poor')) {
  console.log('\n== with files missing ==');
  for (const [what, block] of [['shapes', /tree\/trees\.(bin|json)/], ['boughs', /tree\/leaves_d/], ['far crowns', /tree\/far_/], ['bark', /tree\/bark_/]]) {
    const p = await open(0, { block }).catch((e) => ({ failed: String(e) }));
    if (p.failed) { ok(`without its ${what} there is still a game`, false, p.failed.slice(0, 160)); continue; }
    const r = await p.evaluate(() => { const T = window.__T; T.stand(0, 0); const m = T.mask(/^trunk/); return { trunks: m.share, phase: T.S.phase, n: T.all().length }; });
    ok(`without its ${what} there is still a game, and trunks where you run into them`, r.phase === 'playing' && r.trunks > 1.5 && r.n > 20, JSON.stringify(r));
    await p.close();
  }
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
