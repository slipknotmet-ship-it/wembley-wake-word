/**
 * EMEEM - the falling leaves, verified in the real game.
 *
 * Nothing in the game knows where a leaf is but the chip that draws it (world/leaves.js), so
 * this asks the chip: the same sum, written into a picture of numbers and read back.
 * From that: they come from up in the crowns, come down, lie still, and are gone without a
 * pop; there are none in deep snow, on the beach and in front of the lens. From the picture:
 * every part of how they look changes it when it is taken away, they leave no trail, and a
 * leaf that turns edge-on does not blink. And what they cost, at every level.
 *
 * The frame loop is held and handed its clock by this file, as in seasons.mjs.
 *
 * Usage: node tools/leaves.mjs [--url http://127.0.0.1:4199/] [--only parts]
 *        parts: fall,seen,where,lens,looks,still,cost,poor,studio
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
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

/** In the page: a held clock, and a way to ask where the leaves are. */
function helpers() {
  const E = window.__EMEEM__, S = E.state, en = E.engine, draw = en.render, R = en.renderer, gl = R.getContext(), sc = en.scene;
  let now = performance.now() + 1e5;
  const named = (n) => sc.getObjectByName(n);
  const T = window.__T = {
    named, mesh: named('leaves falling'), shade: named('leaves shade'), time: E.world.water.uniforms.uTime, is: E.world.leaves.uniforms && E.world.leaves.uniforms.uLeafIs.value,
    step(dt = 1 / 30, drawn = false) { en.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); en.render = draw; },
    him() { const p = S.player.pos; S.monster.pos.set(p.x, S.monster.pos.y, p.z + 45); S.monster.vel.set(0, 0, 0); },
    go(n, dt, drawn) { for (let i = 0; i < n; i++) { T.him(); T.step(dt, drawn); } },
    stand(x, z, weather = 'clear', time = 'day', steps = 24) {
      S.spawn.x = x; S.spawn.z = z; S.env.weather = weather; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
      T.go(steps); T.go(2, 1 / 30, true);
    },
    shot() { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4); R.setRenderTarget(null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); T.w = w; T.h = h; return px; },
    /** The same moment sixteen times over: as often as the upscaler nudges the camera before it begins again. */
    frames() { en.cut(); for (let i = 0; i < 16; i++) en.render(); return T.shot(); },
    /** Where on the screen, in pixels from the lower left, how far off, and how many pixels a metre is there. */
    see(l) {
      const c = en.camera, e = c.matrixWorldInverse.elements, p = c.projectionMatrix.elements;
      const X = e[0] * l.x + e[4] * l.y + e[8] * l.z + e[12], Y = e[1] * l.x + e[5] * l.y + e[9] * l.z + e[13], Z = -(e[2] * l.x + e[6] * l.y + e[10] * l.z + e[14]);
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      return { x: (X * p[0] / Z * 0.5 + 0.5) * w, y: (Y * p[5] / Z * 0.5 + 0.5) * h, z: Z, px: h * p[5] * 0.5 / Z, in: Z > 0.5 && Math.abs(X * p[0] / Z) < 0.96 && Math.abs(Y * p[5] / Z) < 0.96 };
    },
    /** What they add to a picture: with and without, five times over, and the middle one, since something else may come or go between the two. */
    cost() {
      const g = T.named('leaves'), calls = [], tris = []; let all = null;
      for (let i = 0; i < 5; i++) { en.render(); en.render(); all = [en.gpu.calls, en.gpu.triangles]; g.visible = false; en.render(); en.render(); calls.push(all[0] - en.gpu.calls); tris.push(all[1] - en.gpu.triangles); g.visible = true; }
      const mid = (a) => a.sort((p, q) => p - q)[2]; return { calls: mid(calls), triangles: mid(tris), all };
    },
    only() { const keep = new Set(['ground', 'sky', 'leaves falling', 'leaves shade']); T.hid = []; sc.traverse((c) => { if (c.isMesh && c.visible && !keep.has(c.name)) { c.visible = false; T.hid.push(c); } }); },
    back() { for (const c of T.hid || []) c.visible = true; T.hid = []; },
    /** The camera at `from` beyond the leaf, so that `tall` metres fill the picture. */
    at(p, from, tall) { E.world.leaves.uniforms.uSheet.value.x = E.world.leaves.uniforms.uSheet.value.y = 0; const d = Math.hypot(...from); en.setCinematic({ x: p.x + from[0], y: p.y + from[1], z: p.z + from[2] }, p, 2 * Math.atan(tall / 2 / d) * 180 / Math.PI); en.cut(); },
    /** Share of a leaf's own pixels that are not the same without it, in hundredths; its pixels are those it changes at all. */
    share(off, on, least = 6) {
      const a = T.frames(); T.mesh.visible = false; const none = T.frames(); T.mesh.visible = true; off(); const b = T.frames(); on();
      let n = 0, all = 0; for (let i = 0; i < a.length; i += 4) { const d = (p, q) => Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]); if (d(a, none) > 24) { all++; if (d(a, b) > least) n++; } }
      return { share: all ? +(n / all * 100).toFixed(1) : 0, of: all };
    },
  };
  if (!T.mesh) return false;
  const motes = named('motes'), N = T.mesh.geometry.attributes.aSeed.count, P = T.mesh.geometry.attributes.position;
  const g = new motes.geometry.constructor(); g.setAttribute('position', new P.constructor(new Float32Array(3), 3)); g.setAttribute('aSeed', T.mesh.geometry.attributes.aSeed); g.instanceCount = N;
  const m = new motes.material.constructor({
    uniforms: { ...E.world.water.uniforms, ...E.world.leaves.uniforms, uPart: { value: 0 } }, depthTest: false, depthWrite: false, blending: 0,
    vertexShader: `${named('leaves').userData.sum}
      uniform float uPart; flat varying vec4 vO;
      void main() { Leaf f; vec3 N; vec2 uv; leafAt( uTime, uWind.xy, f );
        vO = uPart < 0.5 ? vec4( f.at, f.show ) : uPart < 1.5 ? vec4( f.Z, f.left ) : uPart < 2.5 ? vec4( float( f.kind ), float( f.place ), f.size, f.high ) : vec4( leafPoint( f, uPart < 3.5 ? vec3( 0.0, 0.06, 0.0 ) : uPart < 4.5 ? vec3( 0.0, 1.0, 0.0 ) : uPart < 5.5 ? vec3( - 0.5, 0.5, 0.0 ) : vec3( 0.5, 0.5, 0.0 ), N, uv ), f.cold );
        gl_PointSize = 1.0; gl_Position = vec4( ( float( gl_InstanceID ) + 0.5 ) / ${N}.0 * 2.0 - 1.0, 0.0, 0.0, 1.0 ); }`,
    fragmentShader: 'flat varying vec4 vO; void main() { gl_FragColor = vO; }',
  });
  const dots = new motes.constructor(g, m); dots.isMesh = false; dots.isPoints = true; dots.frustumCulled = false;
  const room = new sc.constructor(); room.add(dots);
  const rt = new en.sun.shadow.map.constructor(N, 1, { type: 1015, minFilter: 1003, magFilter: 1003, depthBuffer: false });
  const d = new Float32Array(N * 4);
  /** What a player sees of those in the air, as on a screen 390 high: how long the blade is there, in its pixels, and where. */
  T.seen = () => T.ask(true).filter((l) => l.show > 0.3 && l.left > 0.05).map((l) => ({ ...l, s: T.see(l) })).filter((l) => l.s.in).map((l) => {
    const k = 390 / gl.drawingBufferHeight, p = l.blade.map((b) => T.see(b)); let px = 0; for (const a of p) for (const b of p) px = Math.max(px, Math.hypot(a.x - b.x, a.y - b.y) * k);
    return { kind: l.kind, px, x: l.s.x / gl.drawingBufferWidth, y: 1 - l.s.y / gl.drawingBufferHeight, off: l.s.z, sx: l.s.x * k, sy: l.s.y * k };
  });
  /** Every leaf on the sheet: where, how much of it there is, which way its face looks, seconds until it lies. */
  T.ask = (blade = false) => {
    const n = T.mesh.visible ? T.mesh.geometry.instanceCount : 0, out = Array.from({ length: n }, (_, i) => ({ i }));
    for (let k = 0; k < (blade ? 7 : 3); k++) {
      m.uniforms.uPart.value = k; const was = R.getRenderTarget(); R.setRenderTarget(rt); R.render(room, en.camera); R.readRenderTargetPixels(rt, 0, 0, N, 1, d); R.setRenderTarget(was);
      for (let i = 0; i < n; i++) { const o = out[i], j = i * 4; if (k === 0) { o.x = d[j]; o.y = d[j + 1]; o.z = d[j + 2]; o.show = d[j + 3]; } else if (k === 1) { o.up = [d[j], d[j + 1], d[j + 2]]; o.left = d[j + 3]; } else if (k > 2) (o.blade = o.blade || []).push({ x: d[j], y: d[j + 1], z: d[j + 2] }); else { o.kind = d[j]; o.place = d[j + 1]; o.size = d[j + 2]; o.high = d[j + 3]; } }
    }
    return out;
  };
  return true;
}
async function open(q, { width = 844, height = 390, search = '', pc = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: !pc, isMobile: !pc });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t))) errors.push(t.slice(0, 300)); });
  await page.addInitScript(() => {
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
  });
  await page.goto(`${URL_}?q=${q}${search}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 300000, polling: 100 });
  page.built = await page.evaluate(() => window.__EMEEM__.engine.renderer.info.programs.filter((p) => String(p.cacheKey).includes('emeem-falling-leaves')).length);
  page.leaves = await page.evaluate(helpers);
  return page;
}
/** What ONE leaf does and looks like is checked with the whole sheet of them in the air; how many there are, as in play. */
const crowd = (p, many = 16.7) => p.evaluate((v) => { window.__EMEEM__.world.leaves.many = v; }, many);
const page = ['fall', 'seen', 'where', 'lens', 'looks', 'still', 'cost'].some(part) ? await open(2, { width: 640, height: 296 }) : null;
if (page) ok('there are leaves, and their shaders were built behind the loading card', page.leaves && page.built > 0, `${page.built}`);

/* ------------------------------------------------------------ how they fall */
if (part('fall')) {
  console.log('\n== they fall, they lie, they are gone ==');
  await crowd(page);
  const r = await page.evaluate(() => {
    const T = window.__T; T.stand(0, 0);
    // Half a minute of it with the camera standing still, thirty times a second.
    const dt = 1 / 30, was = new Map(), c = window.__EMEEM__.engine.camera.position, out = { falls: 0, lies: [], top: [], pop: 0, close: 0, jump: 0, slid: 0, under: 0, fast: 0 };
    const on = new Map();
    for (let f = 0; f < 1020; f++) {
      T.him(); T.step(dt);
      for (const l of T.ask()) {
        const p = was.get(l.i); was.set(l.i, l);
        if (!p) continue;
        if (p.show > 0.02 || l.show > 0.02) {
          const w = Math.hypot(l.x - c.x, l.y - c.y, l.z - c.z) < 2.2 ? 'close' : 'pop'; out[w] = Math.max(out[w], Math.abs(l.show - p.show));
          const d = Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z); out.jump = Math.max(out.jump, d);
          if (l.left > 0 && l.y > 0.3) out.fast = Math.max(out.fast, (p.y - l.y) / dt);
          if (l.y < 0.0005) out.under++;
          if (l.left === 0 && p.left === 0) out.slid = Math.max(out.slid, Math.hypot(l.x - p.x, l.z - p.z));
        }
        // One whole fall, from the moment it lets go.
        if (l.left > p.left + 1 && l.show < 0.1) on.set(l.i, { top: l.high, seen: 0, lay: 0 });
        const o = on.get(l.i); if (!o) continue;
        o.seen = Math.max(o.seen, l.show);
        if (l.left === 0 && l.show > 0.98) o.lay += dt;
        if (o.lay > 0 && l.show < 0.01 && !o.done) { o.done = true; out.falls++; out.lies.push(o.lay); out.top.push(o.top); }
      }
    }
    return { ...out, lies: [Math.min(...out.lies), Math.max(...out.lies)], top: [Math.min(...out.top), Math.max(...out.top)] };
  });
  ok('whole falls were seen, from the crown to the last of them', r.falls > 20, `${r.falls}`);
  ok('they let go eight metres up or more', r.top[0] > 7.9, `${r.top.map((v) => v.toFixed(1)).join(' to ')} m`);
  ok('no faster than a leaf', r.fast > 0.8 && r.fast < 3.6, `${r.fast.toFixed(1)} m/s at most`);
  ok('lie there for some seconds', r.lies[0] > 3 && r.lies[1] < 9, `${r.lies.map((v) => v.toFixed(1)).join(' to ')} s`);
  ok('and are gone without a pop: never more than a tenth of one from one picture to the next', r.pop < 0.11 && r.close < 0.6, `${r.pop.toFixed(3)}; ${r.close.toFixed(3)} if the wind carries one right up to the lens`);
  ok('none of them jumps', r.jump < 0.2, `${(r.jump * 100).toFixed(1)} cm in a thirtieth of a second`);
  ok('once it lies it does not slide', r.slid < 1e-3, `${(r.slid * 1000).toFixed(2)} mm`);
  ok('none goes through the floor', r.under === 0, `${r.under}`);
  const g = await page.evaluate(() => {
    // The same moment with the gusts in 24 other places.
    const T = window.__T, E = window.__EMEEM__, w = E.engine.matter.uWind.value, x = w.x, many = []; for (let k = 0; k < 24; k++) { w.x = (x + k / 24) % 1; many.push(T.ask().filter((l) => l.show > 0.05 && l.left > 0.3 && l.y < 5 && Math.abs(l.x) < 4.5 && l.z < 4.5 && l.z > -0.5).length); } w.x = x;
    return { lo: Math.min(...many), hi: Math.max(...many) };
  });
  ok('a gust brings down more of them at once', g.hi > g.lo * 1.35, `${g.lo} to ${g.hi} before your eyes`);
}

/* ------------------------------------------------------- does anybody notice */
if (part('seen')) {
  console.log('\n== as you play you see a few of them, here and there, in the wood ==');
  await crowd(page, 1);
  for (const [name, x, z, weather, run] of [['wood', 0, 0, 'clear', 0], ['wood, running', 0, 0, 'clear', 1], ['autumn wood, running', 0, -2392, 'seasons', 1]]) {
    const r = await page.evaluate(({ x, z, weather, run }) => {
      const T = window.__T, E = window.__EMEEM__, S = E.state; T.stand(x, z, weather, 'day', 60); const n = [], air = [], near = [], upper = [], left = [], hand = []; let long = 0, on = 0, few = 1e9, then = '';
      for (let f = 0; f < (run ? 200 : 420); f++) {
        S.input.z = run; T.go(2); const a = T.seen(), b = a.filter((l) => l.px >= 25); if (b.length < few) { few = b.length; const c = E.engine.camera.position; then = `${a.length} in the air, camera ${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)}`; } n.push(b.length); air.push(a.length); near.push(b.filter((l) => l.off < 4).length); upper.push(b.filter((l) => l.y < 0.5).length); left.push(b.filter((l) => l.x < 0.5).length);
        const p = S.player.pos, h = T.see({ x: p.x, y: 0.3, z: p.z }), k = 390 / E.engine.renderer.getContext().drawingBufferHeight; const over = a.some((l) => l.off < h.z && Math.abs(l.sx - h.x * k) < 28 + l.px * 0.35 && Math.abs(l.sy - h.y * k) < 18 + l.px * 0.35);
        hand.push(over); on = over ? on + 1 : 0; long = Math.max(long, on);
      }
      S.input.z = 0; const worst = n.indexOf(Math.min(...n)); const row = n.filter((v, i) => i % 7 === 0).map((v) => v.toString(36)).join(''); const at = (v, t) => [...v].sort((p, q) => p - q)[Math.floor((v.length - 1) * t)], sum = (v) => v.reduce((p, q) => p + +q, 0);
      return { some: n.filter((v) => v > 0).length / n.length, air: at(air, 0.5), most: at(air, 1), low: at(n, 0.05), mid: at(n, 0.5), high: at(n, 0.95), least: at(n, 0), near: at(near, 0.5), upper: sum(upper) / sum(n), left: sum(left) / sum(n), hand: sum(hand) / n.length, long: long / 15, row, worst: worst / 15, then };
    }, { x, z, weather, run });
    ok(`${name}: one or two are near enough to know, and now and then none`, r.mid <= 1 && r.high <= 3 && r.some > 0.15, `25 pixels or more on a screen 390 high: ${r.mid} as a rule, ${r.high} at the most for 95% of the time, at least one for ${(r.some * 100).toFixed(0)}% of it`);
    ok('   no rain of them: what is in the air can be counted on one hand or two', r.air <= 6 && r.most <= 12, `${r.air} in the picture as a rule, large and small, ${r.most} at the most`); console.log(`        every half second: ${r.row}; fewest after ${r.worst.toFixed(1)} s (${r.then})`);
    ok('   on either side of the picture', r.left > 0.1 && r.left < 0.9, `${(r.upper * 100).toFixed(0)}% up, ${(r.left * 100).toFixed(0)}% left`);
    ok('   and hardly ever before the hand', r.hand < 0.15 && r.long < 1.2, `${(r.hand * 100).toFixed(0)}% of the time, ${r.long.toFixed(1)} s at most`);
  }
}

/* ------------------------------------------------------------------- where */
if (part('where')) {
  console.log('\n== where they fall ==');
  await crowd(page, 1);
  const P = [['wood', 0, 0], ['autumn wood', 0, -2392], ['mountain', 0, -165], ['city', 0, -345], ['beach', 0, -668], ['snowy city', 0, -1528], ['deep winter', -22, -1336], ['winter wood', 0, -1240]];
  const r = await page.evaluate((P) => { const T = window.__T, out = {}; for (const [n, x, z] of P) { T.stand(x, z, z < -700 ? 'seasons' : 'clear'); const a = T.ask().filter((l) => l.show > 0.05); const c = [0, 0, 0, 0]; for (const l of a) c[l.place]++; out[n] = { n: a.length, c, red: a.filter((l) => l.kind < 3).length / Math.max(1, a.length), brown: a.every((l) => l.kind > 1 && l.kind < 5), snow: +window.__EMEEM__.engine.look.snow.toFixed(2), calls: T.mesh.visible }; } return out; }, P);
  for (const n in r) console.log(`        ${n}: ${r[n].n} (wood ${r[n].c[0]}, mountain ${r[n].c[1]}, beach ${r[n].c[2]}, street ${r[n].c[3]}), snow ${r[n].snow}`);
  ok('a few in the wood, all round you, those included that lie there', ['wood', 'autumn wood'].every((n) => r[n].n >= 3 && r[n].n <= 45), `${r.wood.n}, ${r['autumn wood'].n}`);
  for (const n of ['mountain', 'beach', 'city', 'snowy city', 'deep winter']) ok(`none: ${n}`, r[n].n === 0, `${r[n].n}`);
  ok('in the snow fewer still', r['winter wood'].n < r.wood.n * 0.6, `${r['winter wood'].n}`);
  await crowd(page);
  ok('and those are brown: oak, or a maple that has dried', await page.evaluate(() => { const T = window.__T; T.stand(0, -1240, 'seasons'); const a = T.ask().filter((l) => l.show > 0.05); return a.length > 3 && a.every((l) => l.kind > 1 && l.kind < 5); }));
  const t = await page.evaluate(() => { const T = window.__T, K = window.__EMEEM__.world.water.uniforms.uSnowK.value, out = []; T.stand(0, 0); const was = K.toArray(); for (const v of [0, 0.3, 0.7]) { K.set(v, v, v, v); out.push(T.ask().filter((l) => l.show > 0.05).length); } K.fromArray(was); return out; });
  ok('fewer with some snow on the ground', t[1] < t[0] * 0.8 && t[1] > t[2] && t[2] < t[0] * 0.3, t.join(', '));
}

/* ----------------------------------------------------------- not in the lens */
if (part('lens')) {
  console.log('\n== never in front of the lens ==');
  await crowd(page);
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, c = E.engine.camera.position; T.stand(0, 0); let near = 1e9, full = 1e9, n = 0, big = 0;
    for (let f = 0; f < 400; f++) {
      E.state.input.z = 1; T.him(); T.step(1 / 30);
      for (const l of T.ask()) { if (l.show < 0.02) continue; const d = Math.hypot(l.x - c.x, l.y - c.y, l.z - c.z); near = Math.min(near, d); if (l.show > 0.9) full = Math.min(full, d); n++; const s = T.see(l); if (s.in && l.show > 0.5) big = Math.max(big, l.size * s.px); }
    }
    E.state.input.z = 0; const h = E.engine.renderer.domElement.height; return { near, full, n, big: big / h, ran: -E.state.player.pos.z };
  });
  ok('a run through the wood: none of them within a metre and a half', r.near > 1.5 && r.n > 1000, `nearest ${r.near.toFixed(2)} m, whole from ${r.full.toFixed(2)} m, ran ${r.ran.toFixed(0)} m`);
  ok('and none ever fills the picture', r.big < 0.40, `${(r.big * 100).toFixed(1)}% of its height`);
}

/* ------------------------------------------------- the points, one at a time */
if (part('looks')) {
  console.log('\n== each part of how they look changes the picture ==');
  await crowd(page);
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, en = E.engine, S = en.sunDir, sun = [S.x, S.y, S.z], dot = (a) => a[0] * sun[0] + a[1] * sun[1] + a[2] * sun[2], out = {}; T.stand(0, 0); T.only(); const on = en.lens.post.on; on.film = on.air = false;
    const t0 = T.time.value, find = (test, from, skip = 0) => { T.time.value = t0; E.world.leaves.uniforms.uSheet.value.x = E.world.leaves.uniforms.uSheet.value.y = 0;
      // One that is still all there when the camera is held up to it.
      for (let k = 0; k < 60; k++) { en.setCinematic(null, null); en.render(); for (const l of T.ask().filter((q) => q.show > 0.99 && test(q)).slice(0, 6)) { T.at(l, from, l.size * 2.2); en.render(); const q = T.ask()[l.i]; if (q.show > 0.99 && test(q) && skip-- <= 0) return l; } T.time.value += 0.4; } return null; };
    const put = (i, v) => { const k = 'xyzw'[i]; const was = T.is[k]; return [() => { T.is[k] = v; }, () => { T.is[k] = was; }]; };
    const M = en.matter;
    const high = (l) => l.y > 3 && l.y < 7;
    const front = sun.map((v) => v * 2.8), behind = sun.map((v, i) => -v * 2.8 + [0.5, 0, 0.35][i]);
    find((q) => high(q) && dot(q.up) > 0.6, front);
    out.idle = T.share(() => {}, () => {}, 3); out.relief = T.share(...put(0, 0)); out.sheen = T.share(...put(3, 0), 3);
    // Some are in a patch of sun, where there is no shade to take away: the one of five that is most in it.
    out.shade = { share: 0 };
    for (let i = 0; i < 5; i++) {
      if (i) find((q) => high(q) && dot(q.up) > 0.6, front, i * 2);
  { const w = M.uMatter.value, was = w.y, c = M.uCloud.value, cw = c.w; const nail = (o, k, v) => { Object.defineProperty(o, k, { get: () => v, set() {}, configurable: true, enumerable: true }); return (b) => Object.defineProperty(o, k, { value: b, writable: true, configurable: true, enumerable: true }); }; let a, b; const sh = T.share(() => { a = nail(w, 'y', 1); b = nail(c, 'w', 1); }, () => { a(was); b(cw); }, 3); if (sh.share > out.shade.share) out.shade = sh; }
    }
    { const L = en.scene.children.find((o) => o.isLightProbe); out.sky = L ? T.share(() => { L.intensity *= 0.3; }, () => { L.intensity /= 0.3; }) : { share: 0 }; }
    find((q) => high(q) && dot(q.up) < -0.6, front); out.underside = T.share(...put(1, 0));
    find((q) => high(q) && Math.abs(dot(q.up)) > 0.6, behind); out.through = T.share(...put(2, 0));
    en.setCinematic(null, null); T.back(); T.time.value = t0; on.film = on.air = true;
    return out;
  });
  console.log(`        with nothing taken away: ${r.idle.share}%`);
  for (const [n, k, least] of [['its relief (a normal map)', 'relief', 20], ['its sheen, by roughness', 'sheen', 15], ['a cloud and the roof of the wood', 'shade', 50], ['the sky as its light', 'sky', 50], ['another underside', 'underside', 50], ['light coming through it', 'through', 50]]) ok(n, r[k].share > Math.max(least, 5 * r.idle.share) && r.idle.share < 12, `${r[k].share}% of the ${r[k].of} pixels of a leaf`);
}

/* ------------------------------------------------- no trails, and no blinking */
if (part('still')) {
  console.log('\n== ten frames in a row ==');
  await crowd(page);
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, en = E.engine, P = en.lens.post; T.stand(0, 0); const film = P.on.film; P.on.film = false; P.on.air = false;
    const dt = 1 / 60, W = en.matter.uWind.value, L = E.world.leaves, tw = T.named('leaves').userData.sway.twin;
    const out = { trail: 0, all: 0, seen: 0, blink: 0, gone: 0, idle: 0, told: 0, blind: 0, least: 0, thin: 0 };
    for (let round = 0; round < 2; round++) {
      T.him(); T.go(150); T.go(1, dt, true); T.only();
      const t0 = T.time.value, x0 = W.x, y0 = W.y;
      // The same sixteen pictures, as often as need be: that is how often the nudges come round.
      const sixteen = (each) => { en.cut(); for (let f = 0; f < 16; f++) { T.time.value = t0 + f * dt; en.render(); if (f > 5) each(f - 6, T.shot()); } };
      T.mesh.visible = false; const bare = []; sixteen((f, p) => bare.push(p)); sixteen((f, p) => { const b = bare[f]; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - b[i]) + Math.abs(p[i + 1] - b[i + 1]) + Math.abs(p[i + 2] - b[i + 2]) > 30) out.idle++; });
      T.mesh.visible = true; const ink = new Map();
      const look = (k, ink) => (f, p) => {
        const B = bare[f], w = T.w, h = T.h, dif = (i) => Math.abs(p[i] - B[i]) + Math.abs(p[i + 1] - B[i + 1]) + Math.abs(p[i + 2] - B[i + 2]);
        const leaves = T.ask().filter((l) => l.show > 0.005).map((l) => ({ l, s: T.see(l) })).filter(({ s }) => s.z > 0.5), near = new Uint8Array(w * h);
        for (const { l, s } of leaves) { const r = Math.max(l.size * s.px, 3.2) * 1.25 + 3; for (let y = Math.max(0, Math.floor(s.y - r)); y < Math.min(h, s.y + r); y++) for (let x = Math.max(0, Math.floor(s.x - r)); x < Math.min(w, s.x + r); x++) near[y * w + x] = 1; }
        for (let i = 0; i < w * h; i++) if (dif(i * 4) > 30) { 
          // A trail has the colour of the leaf. The far wood behind it is a little less sharp for a moment; that is grey, and nobody sees it.
          if (k === 'trail') out.all++; if (!near[i] && Math.abs((p[i * 4] - p[i * 4 + 2]) - (B[i * 4] - B[i * 4 + 2])) > 20) out[k]++; }
        if (!ink) return;
        // A leaf by itself: how much of it there is in the picture, one after the other.
        for (const { l, s } of leaves) {
          if (l.show < 0.98 || l.left < 0.5 || !s.in || s.z > 16) continue; const r = l.size * s.px * 0.9 + 2; if (leaves.some((o) => o.l !== l && Math.hypot(o.s.x - s.x, o.s.y - s.y) < 1.5 * r)) continue;
          let n = 0; for (let y = Math.max(0, Math.floor(s.y - r)); y < Math.min(h, s.y + r); y++) for (let x = Math.max(0, Math.floor(s.x - r)); x < Math.min(w, s.x + r); x++) { const d = dif((y * w + x) * 4); if (d > 12) n += d; }
          if (!ink.has(l.i)) ink.set(l.i, []); ink.get(l.i).push(n);
        }
      };
      sixteen(look('trail', ink));
      // And without the twins that tell it where each of them was.
      const lost = new Map(); tw.material.visible = false; sixteen(look('blindTrail', lost)); tw.material.visible = true;
      // And with leaves that may be thinner than a pixel, seen along the edge.
      const fine = new Map(), sh = L.uniforms.uSheet.value, sw = sh.w; Object.defineProperty(sh, 'w', { get: () => 1e6, set() {}, configurable: true, enumerable: true }); sixteen(look('thinTrail', fine)); Object.defineProperty(sh, 'w', { value: sw, writable: true, configurable: true, enumerable: true });
      for (const [i, v] of ink) { const u = fine.get(i), q = lost.get(i), sum = (a) => a.reduce((x, y) => x + y, 0); if (v.length < 10 || !u || u.length < 10 || !q || q.length < 10) continue; out.least += Math.min(...v); out.thin += Math.min(...u); out.told += sum(v); out.blind += sum(q); }
      // Growing and shrinking is what a leaf does as it turns. Blinking is there, gone, and there again.
      for (const v of ink.values()) { if (v.length < 10) continue; const top = Math.max(...v); if (top < 200) continue; out.seen++; for (let i = 1; i < 9; i++) if (v[i] < 0.35 * Math.min(v[i - 1], v[i + 1])) out.blink++; if (Math.min(...v) < 0.06 * top) out.gone++; }
      T.back(); W.x = x0; W.y = y0; T.time.value = t0;
    }
    P.on.film = film; P.on.air = true;
    return out;
  });
  ok('no trails: what changes is on a leaf or right beside it', r.all > 500 && r.trail / r.all < 0.03 && r.idle < r.all * 0.02, `${r.trail} of ${r.all} pixels, ${r.idle} change with no leaves at all`);
  ok('the upscaler is told where each of them was', r.blind < r.told * 0.95, `${((1 - r.blind / r.told) * 100).toFixed(0)}% less of them in the picture if it is not`);
  ok('because none is ever thinner than a pixel and a half', r.thin < r.least * 0.97, `at its thinnest there is ${((1 - r.thin / r.least) * 100).toFixed(0)}% less of one if it may be`);
  ok('no leaf is there, gone and there again', r.seen > 8 && r.blink === 0 && r.gone <= r.seen * 0.1, `${r.seen} followed, ${r.blink} blinked, ${r.gone} all but vanished`);
}

/* -------------------------------------------------------------------- cost */
if (part('cost')) {
  console.log('\n== what it costs ==');
  await crowd(page, 1);
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, en = E.engine, out = [];
    for (const level of [3, 2, 1, 0]) {
      en.setTier(level); E.world.setGrass(); E.world.refreshProps(); en.resize(); T.stand(0, 0);
      const c = T.cost();
      out.push({ level, ...c, n: E.world.leaves.count });
    }
    en.setTier(2); E.world.setGrass(); E.world.refreshProps(); en.resize();
    const gl = en.renderer.getContext(); let bad = 0; for (const p of en.renderer.info.programs) if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) bad++;
    return { out, bad, err: gl.getError() };
  });
  for (const v of r.out) ok(`level ${v.level}`, v.level === 0 ? v.calls === 0 && v.triangles === 0 && v.n === 0 : v.calls === (v.level > 2 ? 2 : 1) && v.triangles < (v.level > 2 ? 4500 : 2600) && v.all[0] < (v.level > 2 ? 600 : 320), `${v.calls} calls, ${v.triangles} triangles, ${v.n} leaves; in all ${v.all[0]} calls, ${Math.round(v.all[1] / 1000)}k`);
  ok('every shader is a good one', r.bad === 0 && r.err === 0);
}
if (page) await page.close();

/* ------------------------------------------------------------- the smallest */
if (part('poor')) {
  console.log('\n== the smallest phone ==');
  const asked = [];
  const p = await browser.newPage({ viewport: { width: 640, height: 300 }, hasTouch: true, isMobile: true });
  p.on('request', (q) => asked.push(q.url())); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${URL_}?q=0`, { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 300000, polling: 100 });
  const n = await p.evaluate(() => ({ mesh: !!window.__EMEEM__.engine.scene.getObjectByName('leaves falling'), n: window.__EMEEM__.world.leaves.count }));
  ok('has no leaves, and does not fetch their pictures', !n.mesh && n.n === 0 && !asked.some((u) => /fall_[dn]/.test(u)), JSON.stringify(n));
  await p.close();
}

/* ------------------------------------------------------------------ studio */
if (part('studio')) {
  console.log('\n== studio ==');
  const p = await open(4, { width: 640, height: 300, pc: true });
  await crowd(p);
  const r = await p.evaluate(() => { const T = window.__T, E = window.__EMEEM__, en = E.engine; T.stand(0, 0); const c = T.cost(); 
    // What their shadows do to the ground: everything else of them out of the picture.
    const on = en.lens.post.on; on.film = false; T.mesh.material.visible = false; const p = T.frames(); const still = T.frames(); T.shade.material.visible = false; const q = T.frames(); T.mesh.material.visible = T.shade.material.visible = true; on.film = true; 
    // No two pictures are quite the same up here, so what they do is what is left over that.
    const sums = (u, v) => { const o = [0, 0]; for (let i = 0; i < u.length; i += 4) { const d = v[i] + v[i + 1] + v[i + 2] - u[i] - u[i + 1] - u[i + 2]; if (d > 12) o[0] += d; else if (d < -12) o[1] -= d; } return o; };
    const all = sums(p, q), idle = sums(p, still), dark = all[0] - idle[0], light = all[1] - idle[1];
    return { dark, light, studio: en.studio, ...c, n: E.world.leaves.count, err: en.renderer.getContext().getError() }; });
  ok('more of them, finer, and with shadows', r.studio && r.n > 400 && r.calls === 2 && r.triangles > 20000 && r.triangles < 80000 && r.err === 0, JSON.stringify(r));
  ok('a shadow darkens the ground and never lights it', r.dark > 1500 && r.light < r.dark * 0.25, `${r.dark} darker in all, ${r.light} lighter`);
  await p.close();
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
