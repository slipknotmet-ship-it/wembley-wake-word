/**
 * EMEEM - the lake, the boat and the swim, verified in the real game.
 *
 * Teleports the player to the near shore rather than walking 420m, which at
 * software-rendered frame rates would take ten minutes per case. Everything
 * after that is the real simulation.
 *
 * Usage: node tools/water.mjs [--url http://127.0.0.1:4199/]
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const _u = process.argv.indexOf('--url');
const URL = (_u >= 0 && process.argv[_u + 1]) || 'http://127.0.0.1:4199/';
/** `--only lake|waves|later|falls` runs one part, so that they can go side by side. */
const _o = process.argv.indexOf('--only');
const part = (name) => _o < 0 || process.argv[_o + 1] === name;
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1040, height: 480 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 });
const play = page.locator('button', { hasText: /play/i }).first();
if (await play.count()) await play.click({ timeout: 90000 }).catch(() => {});
await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing', null, { timeout: 240000 });

const gameWait = (sec) => page.waitForFunction((s) => window.__EMEEM__.state.time - window.__T0__ > s,
  sec, { timeout: 300000, polling: 50 }).catch(() => {});
const mark = () => page.evaluate(() => { window.__T0__ = window.__EMEEM__.state.time; });

/**
 * THE LAKE GEOMETRY COMES FROM THE GAME, not from constants retyped here.
 *
 * Twelve places in this file used to hard-code 420 and 1024. When the biome
 * bands were resized, LAKE_PERIOD had to move with them (a lake keeps its biome
 * only if BIOME_COUNT * BAND divides it) and LAKE_Z0 moved to sit at a beach
 * centre - and every one of those twelve was then testing a lake that was no
 * longer there, from a shore that was now dry land.
 */
const LK = await page.evaluate(() => ({
  z0: window.__EMEEM__.world.lakeZ0,
  period: window.__EMEEM__.world.lakePeriod,
  halfZ: window.__EMEEM__.world.lakeHalfZ,
}));
/** Centre z of lake n, and the x it wanders to. */
const lakeZ = (n) => -(LK.z0 + n * LK.period);
const lakeX = (n) => +(Math.sin(n * 2.399) * 34).toFixed(2);
console.log(`\nlakes: first at ${LK.z0}m, every ${LK.period}m, ${2 * LK.halfZ}m across\n`);
// Handy inside page.evaluate, where the node-side helpers are out of scope.
await page.evaluate(([cz, hz]) => {
  // Named spots on lake 0, all relative to its real centre: the twelve literal
  // z values these replace all pointed at a lake that moved.
  window.__LZ0__ = cz;              // the centre, open water
  window.__L_NEAR__ = cz + hz + 14; // dry ground on the near shore
  window.__L_MOOR__ = cz + hz - 2;  // the waterline the boats sit on
  window.__L_MID__ = cz + 12;       // just inside open water, near side
  window.__L_FAR__ = cz - 14;       // open water, far side
}, [lakeZ(0), LK.halfZ]);

if (part('lake')) {
console.log('\n== the lake ==');
const lake = await page.evaluate(() => {
  const E = window.__EMEEM__;
  const w = E.world;
  // sample a line across the first lake
  const pts = [];
  for (let z = window.__LZ0__ + 80; z >= window.__LZ0__ - 80; z -= 10) pts.push([z, +w.waterAt(0, z).toFixed(2)]);
  return { pts, dry: w.waterAt(0, -100), wet: w.waterAt(0, window.__LZ0__) };
});
ok('there is water where the lake is', lake.wet === 1, `waterAt(0,${lakeZ(0)}) = ${lake.wet}`);
ok('and none where there is not', lake.dry === 0, `waterAt(0,-100) = ${lake.dry}`);

// --- put the player on the near shore, next to the middle boat
await page.evaluate(() => {
  const E = window.__EMEEM__;
  E.state.player.pos.set(0, 0, window.__L_MOOR__ + 16);
  E.state.monster.pos.set(0, 0, window.__L_NEAR__ + 40);   // behind, on the shore
});
await mark(); await gameWait(1.5);

console.log('\n== no props or prizes stand in the water ==');
const clean = await page.evaluate(() => {
  const E = window.__EMEEM__, w = E.world;
  let inWater = 0;
  for (const c of w.colliders) {
    const cx = (c.min.x + c.max.x) / 2, cz = (c.min.z + c.max.z) / 2;
    if (w.waterAt(cx, cz) > 0) inWater++;
  }
  let prizesInWater = 0;
  E.ctx.scene.traverse((o) => {
    if (!o.userData || !o.userData.kind || o.isSprite) return;
    const p = o.getWorldPosition(new o.position.constructor());
    if (w.waterAt(p.x, p.z) > 0) prizesInWater++;
  });
  return { inWater, prizesInWater, colliders: w.colliders.length };
});
ok('no collider stands in the lake', clean.inWater === 0, `${clean.inWater} of ${clean.colliders}`);
ok('no emeem floats on the lake', clean.prizesInWater === 0, `${clean.prizesInWater}`);

console.log('\n== wading is slow, and the swimmer is faster than you ==');
const wade = await page.evaluate(() => {
  const E = window.__EMEEM__, s = E.state;
  s.player.pos.set(0, 0, window.__LZ0__);   // open water
  s.input.z = 1;
  return { wet: s.player.wet };
});
await mark(); await gameWait(2.0);
const waded = await page.evaluate(() => {
  const s = window.__EMEEM__.state;
  const v = Math.hypot(s.player.vel.x, s.player.vel.z);
  s.input.z = 0;
  return { wet: +s.player.wet.toFixed(2), speed: +v.toFixed(2),
           walk: window.__EMEEM__.ctx.CONFIG.player.walkSpeed,
           mul: window.__EMEEM__.ctx.CONFIG.world.waterSpeedMul };
});
ok('the player is wet in open water', waded.wet === 1, `wet = ${waded.wet}`);
// The bound comes from CONFIG, not from a number retyped here: a retune that
// made wading fast again would otherwise still pass this line. The 1.06 is
// slack for the velocity damping, nothing more.
ok('wading is a fraction of walking', waded.speed < waded.walk * waded.mul * 1.06,
  `${waded.speed} m/s vs ${waded.walk} walking (waterSpeedMul ${waded.mul})`);
ok('and it is a SEVERE fraction, not a nudge', waded.mul <= 0.30,
  `waterSpeedMul = ${waded.mul} -> ${(waded.walk * waded.mul).toFixed(2)} m/s`);

// Put it in the lake but NOT on top of the player: at the same point it is
// inside the 1.35m catch radius, the run ends instantly, fixedUpdate stops and
// the speed freezes part-way down the ramp. The first version of this check
// read 3.70 m/s - which is not the swim speed at all, it is a corpse caught
// mid-damp - and passed anyway. Hold them 26m apart and keep the player wet.
const swimHold = setInterval(() => {
  page.evaluate(() => {
    const s = window.__EMEEM__.state;
    if (s.phase !== 'playing') return;
    s.player.pos.set(0, 0, window.__L_MID__);
    s.monster.pos.set(0, 0, window.__L_FAR__ - 12);
  }).catch(() => {});
}, 100);
await mark(); await gameWait(4.0);
clearInterval(swimHold);
const swam = await page.evaluate(() => {
  const s = window.__EMEEM__.state;
  const w = window.__EMEEM__.world;
  const C = window.__EMEEM__.ctx.CONFIG;
  return { speed: +s.monster.speed.toFixed(2), tier: s.level.speed, f: C.world.swimFactor,
           wade: C.player.walkSpeed * C.world.waterSpeedMul,
           phase: s.phase, wet: +w.waterAt(s.monster.pos.x, s.monster.pos.z).toFixed(2) };
});
ok('the swim check measured a LIVE game', swam.phase === 'playing', swam.phase);
ok('the Protector was actually in the water', swam.wet === 1, `wet = ${swam.wet}`);
ok('the Protector swims MUCH slower than it runs', swam.speed < swam.tier * 0.62,
  `${swam.speed} m/s vs ${swam.tier} on land (expected ${(swam.tier * swam.f).toFixed(2)})`);
ok('but still faster than a wader', swam.speed > swam.wade,
  `${swam.speed} m/s vs ${swam.wade.toFixed(2)} wading`);

/* --------------------------------------------------------------- the swim
 *
 * The creature's rig drops SWIM_SINK into the water and hauls itself along with
 * an overarm stroke. The drop is the observable part - the opaque ground plane
 * occludes everything below the feet line, which is what makes the legs vanish
 * under the surface for free - and it is published on the rig group because the
 * portrait camera frames one node above it and would otherwise keep aiming at a
 * chest that is no longer there.
 */
console.log('\n== the Protector swims rather than strolling along the bottom ==');
const rigDrop = () => page.evaluate(() => {
  let drop = null;
  window.__EMEEM__.ctx.scene.traverse((o) => {
    if (o.userData && typeof o.userData.portraitDrop === 'number') drop = o.userData.portraitDrop;
  });
  return { drop, wet: window.__EMEEM__.state.monster.wet };
});

const dryHold = setInterval(() => {
  page.evaluate(() => {
    const s = window.__EMEEM__.state;
    if (s.phase !== 'playing') return;
    s.player.pos.set(0, 0, -200);
    s.monster.pos.set(0, 0, -226);
  }).catch(() => {});
}, 100);
await mark(); await gameWait(1.6);
clearInterval(dryHold);
const onLand = await rigDrop();
ok('on land the rig stands at its full height', onLand.drop !== null && onLand.drop < 0.02,
  `drop = ${onLand.drop}, wet = ${onLand.wet}`);

const wetHold = setInterval(() => {
  page.evaluate(() => {
    const s = window.__EMEEM__.state;
    if (s.phase !== 'playing') return;
    s.player.pos.set(0, 0, window.__L_MID__);
    s.monster.pos.set(0, 0, window.__L_FAR__ - 8);
  }).catch(() => {});
}, 100);
await mark(); await gameWait(2.4);
clearInterval(wetHold);
const inWater = await rigDrop();
ok('in open water it is IN the water, not on it', inWater.wet === 1 && inWater.drop > 0.9,
  `drop = ${inWater.drop}m of a 1.20m sink, wet = ${inWater.wet}`);
ok('and the drop is a real change, not a constant', inWater.drop - onLand.drop > 0.9,
  `${onLand.drop} on land -> ${inWater.drop} in the lake`);

}
if (part('waves')) {
/* ------------------------------------------------------------------- wakes
 *
 * There used to be two rings on the water, one round each swimmer, and the player's
 * verdict was "no waves, just some circles". What is there now is drawn into a map
 * (world/wakes.js) which the surface reads; the map must have something in it when
 * somebody moves in the water, and must cost nothing at all when nobody does.
 */
console.log('\n== wakes ==');
const readWake = (at, him, go) => page.evaluate(async ([at, him, go]) => {
  const E = window.__EMEEM__, W = E.world.wakes, R = E.engine.renderer, s = E.state;
  let draws = 0, rings = 0;
  const real = R.setRenderTarget;
  R.setRenderTarget = function (t, ...rest) { if (t === W.target) draws++; return real.call(this, t, ...rest); };
  s.player.pos.set(0, 0, at); s.monster.pos.set(7, 0, him);
  // A few frames for everybody to notice where they are, and then a clean sheet: what
  // was in the water a moment ago is allowed to fade out, and that is not what is asked.
  for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
  W.reset(); draws = 0;
  const t0 = s.time;
  await new Promise((done) => { const tick = () => {
    s.input.z = go; if (!go) s.player.pos.set(0, 0, at);
    s.monster.pos.set(7, 0, him);
    if (s.time - t0 > 1.6 || s.phase !== 'playing') done(); else requestAnimationFrame(tick);
  }; requestAnimationFrame(tick); });
  s.input.z = 0;
  R.setRenderTarget = real;
  E.ctx.scene.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type === 'RingGeometry' && /wake|water/.test(`${o.name} ${o.material.name}`)) rings++; });
  let marked = 0;
  if (W.on) { const n = W.target.width, px = new Uint8Array(n * n * 4); R.readRenderTargetPixels(W.target, 0, 0, n, n, px); for (let i = 0; i < px.length; i += 4) if (px[i] > 12 || px[i + 2] > 12) marked++; marked /= n * n; }
  return { draws, rings, on: W.on, spray: W.spray.visible, marked: +marked.toFixed(4), water: E.world.water.mesh.visible, phase: s.phase };
}, [at, him, go]);
const wetNow = await readWake(lakeZ(0) + 12, lakeZ(0) - 14, 1);
ok('no rings lie on the water any more', wetNow.rings === 0, `${wetNow.rings} found`);
ok('a swimmer leaves marks in the water', wetNow.on && wetNow.marked > 0.002, `${(wetNow.marked * 100).toFixed(1)}% of the map, ${wetNow.phase}`);
// Deep in the forest: from 40 m off, as it was at first, the lake is there to be seen.
const dryNow = await readWake(-20, -50, 0);
ok('and with nobody in the lake the map is not even drawn', !dryNow.on && dryNow.draws === 0 && !dryNow.spray, `${dryNow.draws} draws`);
ok('nor the lake, when it is out of sight', !dryNow.water);

/* ------------------------------------------------------------------- waves
 *
 * The height of the water is worked out twice, once by the card that draws it and
 * once by everything that floats on it. This takes the very shader that ships, lets it
 * write its answer down instead of drawing it, and holds the other one against it.
 */
console.log('\n== the waves ==');
const sea = await page.evaluate(() => {
  const E = window.__EMEEM__, W = E.world, THREE = E.ctx.THREE, R = E.engine.renderer, real = W.water.material;
  const N = 20, out = { worst: 0, worstAt: null, control: 0, tall: 0, low: 9, calm: 0, shallow: 0, jump0: 0, jump1: 0, lateWorst: 0 };
  const spots = [];
  // From the shore to the lip, and to both sides. The lake the game is showing is the first.
  for (let i = 0; i < N; i++) spots.push([-70 + ((i * 47) % 140), window.__LZ0__ + 33 - ((i * 29) % 64)]);
  const vs = real.vertexShader
    .replace(/vec3 at = fanAt\([^;]*;/, 'ahead = 5.0; vec3 at = vec3( position.xy, 0.0 );')
    .replace(/gl_Position = [^;]*;/, 'gl_Position = vec4( position.z, 0.0, 0.0, 1.0 ); gl_PointSize = 1.0;');
  if (vs.includes('= fanAt(')) return { broken: 'the shader no longer says where it stands the way this check knows' };
  const mat = new THREE.ShaderMaterial({ uniforms: { ...real.uniforms, uTrail: { value: new THREE.Vector4() } }, fog: true, vertexShader: vs,
    fragmentShader: 'varying vec3 vW; void main() { gl_FragColor = vec4( vW.y, 0.0, 0.0, 1.0 ); }', depthTest: false, blending: THREE.NoBlending, toneMapped: false });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap(([x, z], i) => [x, z, ((i + 0.5) / N) * 2 - 1]), 3));
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(pts); scene.fog = E.engine.scene.fog;
  const rt = new THREE.WebGLRenderTarget(N, 1, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const px = new Float32Array(N * 4);
  const compare = () => {
    const was = R.getRenderTarget();
    R.setRenderTarget(rt); R.clear(); R.render(scene, E.engine.camera); R.readRenderTargetPixels(rt, 0, 0, N, 1, px); R.setRenderTarget(was);
    let w = 0;
    spots.forEach(([x, z], i) => { const cpu = W.waterHeight(x, z); const d = Math.abs(px[i * 4] - cpu); if (d > w) { w = d; out.worstAt = [x, +z.toFixed(1), +px[i * 4].toFixed(3), +cpu.toFixed(3)]; } });
    return w;
  };
  const L = E.engine.look;
  // How far the surface ever moves from one frame to the next: if the clock runs out of
  // figures, it stands still for a few frames and then jumps.
  const jump = () => { let m = 0; for (let k = 0; k < 240; k++) { const a = spots.map(([x, z]) => W.waterHeight(x, z)); W.tickWaves(1 / 60, L); spots.forEach(([x, z], i) => { m = Math.max(m, Math.abs(W.waterHeight(x, z) - a[i])); }); } return m; };
  for (let k = 0; k < N; k++) { W.tickWaves(1.37, L); out.worst = Math.max(out.worst, compare()); }
  // Can this check fail? Ask the two about moments a third of a second apart.
  { const a = spots.map(([x, z]) => W.waterHeight(x, z)); W.tickWaves(0.33, L); compare(); spots.forEach((_, i) => { out.control = Math.max(out.control, Math.abs(px[i * 4] - a[i])); }); }
  for (let k = 0; k < 900; k++) { W.tickWaves(1 / 30, L); const h = W.waterHeight(4, window.__LZ0__); out.tall = Math.max(out.tall, h); out.low = Math.min(out.low, h); }
  out.jump0 = jump();
  for (let k = 0; k < 40 * 60 * 10; k++) W.tickWaves(0.1, L);           // forty minutes
  out.jump1 = jump();
  for (let k = 0; k < N; k++) { W.tickWaves(1.37, L); out.lateWorst = Math.max(out.lateWorst, compare()); }
  // At the water's edge there is no wave, and half a metre in there is hardly one.
  for (let x = -90; x <= 90; x += 3) {
    let z = window.__LZ0__ + 50; while (W.waterAt(x, z) <= 0) z -= 0.02;
    for (let k = 0; k < 12; k++) { W.tickWaves(0.4, L); out.calm = Math.max(out.calm, W.waterHeight(x, z + 0.03)); out.shallow = Math.max(out.shallow, W.waterHeight(x, z - 0.5)); }
  }
  rt.dispose(); mat.dispose(); g.dispose();
  return out;
});
if (sea.broken) ok('the check can read the water shader', false, sea.broken);
else {
  const cm = (v) => `${(v * 100).toFixed(1)} cm`;
  ok('what is drawn and what floats agree, at twenty places and times', sea.worst < 0.03, `${(sea.worst * 1000).toFixed(3)} mm apart at worst`);
  ok('and the check would notice if they did not', sea.control > 0.03, `${cm(sea.control)} apart a third of a second later`);
  ok('the swell in the open is one you can see', sea.tall - sea.low > 0.25 && sea.tall - sea.low < 0.75, `${cm(sea.tall - sea.low)} from trough to crest`);
  ok('there is none at the edge of the land', sea.calm < 0.03, `${cm(sea.calm)} at the line, ${cm(sea.shallow)} half a metre in`);
  ok('after forty minutes it still moves as smoothly', sea.jump1 < sea.jump0 * 1.5 + 0.002, `${cm(sea.jump0)} a frame at first, ${cm(sea.jump1)} then`);
  ok('and the two still agree', sea.lateWorst < 0.03, `${(sea.lateWorst * 1000).toFixed(3)} mm`);
}

console.log('\n== and everything floats on them ==');
const hull = await page.evaluate(() => {
  const E = window.__EMEEM__, W = E.world, THREE = E.ctx.THREE, s = E.state;
  const out = { board: 9, heave: 0, pitch: 0, hand: 0, n: 0 };
  s.player.pos.set(0, 0, window.__L_MOOR__ + 6); s.monster.pos.set(0, 0, window.__L_NEAR__ + 60);
  E.boats.reset();
  const d = E.boats.debug().boats[1];
  s.player.pos.set(d.x, 0, d.z); s.input.x = s.input.z = 0;
  for (let k = 0; k < 30 && !E.boats.riding(); k++) E.boats.update(1 / 60, E.ctx);
  if (!E.boats.riding()) return { boarded: false };
  const boat = E.boats.group.children.filter((o) => Math.hypot(o.position.x - s.player.pos.x, o.position.z - s.player.pos.z) < 1.5)[0];
  const v = new THREE.Vector3();
  let lo = 9, hi = -9, look = { ...E.engine.look, wet: 1 };
  const places = [[0, 0], [30, 14], [-40, -8], [10, -16], [-12, 26]];
  for (const [x, z] of places) {
    E.boats.placeRider(x, window.__LZ0__ + z);
    for (let k = 0; k < 420; k++) {
      s.player.hull = 1; s.input.z = k % 200 < 90 ? 1 : 0; s.input.x = k % 130 < 50 ? 1 : 0;
      if (k % 210 === 0) E.boats.placeRider(x, window.__LZ0__ + z);
      E.boats.update(1 / 60, E.ctx);
      W.tickWaves(1 / 60, look);                                    // as hard as it ever blows
      for (const f of W.floaters) f(1 / 60);
      if (k < 60) continue;                                        // she was dropped here from somewhere else
      boat.updateMatrixWorld(true);
      // Along both gunwales, as they are cut in boat.js.
      for (let i = -8; i <= 8; i++) for (const side of [-1, 1]) {
        const t = i / 9, t2 = t * t;
        v.set(side * 0.56 * Math.pow(1 - t2, 0.62), 0.44 + 0.32 * t2, t * 2.2).applyMatrix4(boat.matrixWorld);
        out.board = Math.min(out.board, v.y - W.waterHeight(v.x, v.z));
        out.n++;
      }
      lo = Math.min(lo, boat.position.y); hi = Math.max(hi, boat.position.y); out.pitch = Math.max(out.pitch, Math.abs(boat.rotation.x));
    }
  }
  s.input.x = s.input.z = 0;
  out.heave = hi - lo; out.boarded = true;
  E.boats.reset();
  return out;
});
ok('a canoe could be boarded to try it', hull.boarded);
if (hull.boarded) {
  ok('the lake never comes in over her side, in rain and turning', hull.board > 0.04, `${(hull.board * 100).toFixed(0)} cm of side left at worst, of ${hull.n} looks`);
  ok('and she does ride: up and down, bow and stern', hull.heave > 0.15 && hull.pitch > 0.03, `${(hull.heave * 100).toFixed(0)} cm, ${(hull.pitch * 57.3).toFixed(1)} degrees`);
}
await page.evaluate(() => { const E = window.__EMEEM__; E.world.wakes.reset(); E.state.player.pos.set(0, 0, window.__L_NEAR__ + 30); E.state.monster.pos.set(0, 0, window.__L_NEAR__ + 70); });
await mark(); await gameWait(0.4);

}
if (part('lake')) {
console.log('\n== the boat ==');
const boarded = await page.evaluate(() => {
  const E = window.__EMEEM__;
  const d = E.boats.debug();
  const b = d.boats[1];
  E.state.player.pos.set(b.x, 0, b.z);      // walk into the middle boat
  E.state.monster.pos.set(b.x, 0, b.z + 60);
  return { spot: b };
});
await mark(); await gameWait(0.6);
const aboard = await page.evaluate(() => {
  const E = window.__EMEEM__;
  return { riding: E.boats.riding(), hull: +(E.state.player.hull || 0).toFixed(3), boat: E.state.player.boat };
});
ok('walking into a boat boards it', aboard.riding === true, `riding = ${aboard.riding}`);
// Not === 1: boarding happens the instant you are in range, and the check
// runs 0.6s of game time later, by which point the hull has honestly drained
// 0.6 * 0.075 = 0.045. Asserting equality was asserting that no time passed.
ok('the hull starts full', aboard.hull > 0.9, `${aboard.hull}`);

// steer up-screen across the lake
await page.evaluate(() => { const i = window.__EMEEM__.state.input; i.z = 1; i.x = 0; });
await mark(); await gameWait(4.0);
const sailing = await page.evaluate(() => {
  const E = window.__EMEEM__;
  return { hull: +(E.state.player.hull || 0).toFixed(3), z: +E.state.player.pos.z.toFixed(1),
           riding: E.boats.riding(), speed: +E.boats.debug().speed.toFixed(2) };
});
ok('the boat moves up-screen under the pad', sailing.z < lakeZ(0) + LK.halfZ - 16,
  `z = ${sailing.z} (moored at ${(lakeZ(0) + LK.halfZ - 2).toFixed(0)})`);
ok('the boat is faster than wading', sailing.speed > 5, `${sailing.speed} m/s`);
ok('the hull drains while aboard', sailing.hull < 1 && sailing.hull > 0.4, `${sailing.hull} left`);

// run the hull to nothing and check it swamps
await page.evaluate(() => { window.__EMEEM__.state.player.hull = 0.05; });
await mark(); await gameWait(1.5);
const swamped = await page.evaluate(() => {
  const E = window.__EMEEM__;
  return { riding: E.boats.riding(), hull: +(E.state.player.hull || 0).toFixed(3), boat: E.state.player.boat };
});
ok('an empty hull swamps the boat', swamped.riding === false, `riding = ${swamped.riding}`);
ok('and puts you back in the water', swamped.boat === 0, `boat = ${swamped.boat}`);
await page.evaluate(() => { const i = window.__EMEEM__.state.input; i.z = 0; i.x = 0; });

/* --------------------------------------------------------- steering, all eight
 *
 * The boat's motion had a PLUS on its X term where the game's forward vector
 * (-sin h, -cos h) wants a minus, so the entire left-right axis was mirrored:
 * press right, sail left. It shipped, and every check in this file passed,
 * because every one of them sailed UP - and at heading 0, sin is 0 and the sign
 * of the X term cannot be observed at all.
 *
 * So: all eight, each from a fresh boat on a fresh heading, recentred in the
 * lake before the measurement so no direction can beach mid-window. The
 * expected direction falls out of the same identity the heading solve uses -
 * want = atan2(-ix, iz) makes forward exactly (ix, -iz) normalised - so this
 * checks the boat against the convention rather than against numbers copied
 * out of the implementation.
 *
 * EVERY WAIT IS IN GAME TIME. state.dt is clamped to render.maxDelta (0.05s),
 * so under software rasterisation at ~4fps the world advances at a fifth of
 * wall-clock. The first cut of this test slept in real milliseconds and gave
 * the boat 0.38s of game time to complete a 1.66s turn: eight directions all
 * still pointing roughly up, and eight failures that said nothing about the
 * boat.
 */
console.log('\n== the boat steers where you point it ==');
const DIRS = [
  ['up', 0, 1], ['upright', 1, 1], ['right', 1, 0], ['downright', 1, -1],
  ['down', 0, -1], ['downleft', -1, -1], ['left', -1, 0], ['upleft', -1, 1],
];
const LAKE0_CX = lakeX(0), LAKE0_CZ = lakeZ(0);
for (const [name, ix, iz] of DIRS) {
  const res = await page.evaluate(async ([x, z, cx, cz]) => {
    const E = window.__EMEEM__;
    const gwait = (secs) => new Promise((done) => {
      const t0 = E.state.time;
      const tick = () => {
        if (E.state.time - t0 >= secs || E.state.phase !== 'playing') done();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    // Fresh boat, fresh heading: moorAll sets yaw 0 and board() copies it.
    E.boats.reset();
    E.state.input.x = 0; E.state.input.z = 0;
    E.state.player.pos.set(cx, 0, cz + 34);
    E.state.monster.pos.set(cx + 90, 0, cz + 90);   // nothing dies mid-measurement
    for (let i = 0; i < 20 && !E.boats.riding(); i++) await gwait(0.2);
    if (!E.boats.riding()) return { boarded: false };

    E.boats.placeRider(cx, cz);
    E.state.player.hull = 1;
    E.state.input.x = x; E.state.input.z = z;
    // 2.2s of GAME time covers the worst turn (pi at turnRate 1.9 rad/s = 1.66s)
    // and leaves the boat at full speed.
    await gwait(2.2);

    // Recentre before the window so no heading can reach a shore inside it.
    E.boats.placeRider(cx, cz);
    E.state.player.hull = 1;
    await gwait(0.05);
    const a = { x: E.state.player.pos.x, z: E.state.player.pos.z };
    await gwait(0.8);
    const b = { x: E.state.player.pos.x, z: E.state.player.pos.z };
    E.state.input.x = 0; E.state.input.z = 0;

    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const el = Math.hypot(x, z);
    const dot = len > 0.01 ? (dx * (x / el) + dz * (-z / el)) / len : 0;
    return { boarded: true, riding: E.boats.riding(), len: +len.toFixed(2),
             dot: +dot.toFixed(3), dx: +dx.toFixed(2), dz: +dz.toFixed(2),
             phase: E.state.phase };
  }, [ix, iz, LAKE0_CX, LAKE0_CZ]);

  ok(`${name}: still aboard and under way when measured`,
    res.boarded && res.riding && res.phase === 'playing' && res.len > 4,
    res.boarded ? `${res.len}m in 0.8s, riding=${res.riding}, ${res.phase}` : 'never boarded');
  ok(`${name}: and the boat went ${name}`, res.dot > 0.95,
    `agreement ${res.dot} (dx=${res.dx}, dz=${res.dz})`);
}

// Put everything back: still riding a spent boat here would snap the player
// out of every teleport the rest of this file does.
await page.evaluate(() => {
  const E = window.__EMEEM__;
  E.state.input.x = 0; E.state.input.z = 0;
  E.boats.reset();
  E.state.player.pos.set(0, 0, window.__L_NEAR__ + 40);
});
await mark(); await gameWait(0.5);

/* ------------------------------------------------- and does the canoe SAVE you?
 *
 * Everything above proves mechanisms: the boat is faster than a swimmer, a
 * crossing costs two thirds of a hull. None of it proves the thing a player
 * actually asks, which is whether going for the canoe instead of wading keeps
 * them alive.
 *
 * The two cells are deliberately asymmetric, because each is the STRONGEST
 * version of its claim:
 *
 *   wading at WATCHING  - the gentlest tier in the game, the Protector at its
 *                         slowest. Caught after 11.4s, eleven metres in. If the
 *                         lake is lethal on foot here it is lethal everywhere.
 *   the canoe at THE END - the harshest tier, the Protector at 9.2 m/s. Across
 *                         in 9.4s with 25m of clear water behind. If the canoe
 *                         saves you here it saves you everywhere.
 *
 * That pair is the whole feature and the first casualty of any retune of
 * waterSpeedMul, swimFactor or boat.speed, so it is pinned rather than left to
 * be rediscovered by someone drowning.
 */
}
if (part('later')) {
console.log('\n== the canoe is the answer and wading is not ==');
// LAKE 1, not lake 0. Crossing lake 0 now ends in the waterfall cutscene, so
// "did wading get you caught" cannot be asked there any more - the answer is
// always "no, you went over the falls". Every second lake is frozen over in endless
// mode (tools/ice.mjs asks about those), so lake 2 is the next one with water in it.
const CZ0 = lakeZ(2);
const CX0 = lakeX(2);
for (const useBoat of [false, true]) {
  // The gentlest tier for the wade, the harshest for the canoe.
  const tierIdx = useBoat ? 7 : 0;
  const r = await page.evaluate(async ([boat, cz, ti, cx]) => {
    const E = window.__EMEEM__;
    const gwait = (s) => new Promise((d) => {
      const t0 = E.state.time;
      const tick = () => { if (E.state.time - t0 >= s || E.state.phase !== 'playing') d(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const holdTier = () => {
      // Re-applied every step. An amaam taken in passing costs 2 points and
      // drops the tier under the measurement - which is how an earlier version
      // of this reported a cell it had not run.
      E.state.levelIndex = ti;
      E.state.level = E.CONFIG.levels[ti];
      E.state.score = E.state.level.score;
      E.state.dread = E.state.level.dread;
    };
    E.bus.emit('restart');
    await gwait(0.2);
    E.boats.reset();
    holdTier();
    // Beside the middle mooring to board; 12m clear of it to be sure the wading
    // run cannot board by accident.
    E.state.player.pos.set(boat ? cx : cx + 12, 0, cz + 34);
    E.state.monster.pos.set(cx, 0, cz + 52);        // 18m behind, either way
    E.state.monster.speed = E.state.level.speed;
    await gwait(0.3);
    if (boat) { for (let i = 0; i < 12 && !E.boats.riding(); i++) await gwait(0.15); }
    const boarded = E.boats.riding();

    E.state.input.x = 0; E.state.input.z = 1;      // hold UP and commit
    const t0 = E.state.time;
    let escaped = false;
    for (let i = 0; i < 300; i++) {
      await gwait(0.25);
      holdTier();
      if (E.state.phase !== 'playing') break;
      const p = E.state.player.pos;
      if (p.z < cz - 20 && E.world.waterAt(p.x, p.z) === 0) { escaped = true; break; }
      if (E.state.time - t0 > 40) break;
    }
    E.state.input.z = 0;
    return { boarded, escaped, died: E.state.phase !== 'playing',
             secs: +(E.state.time - t0).toFixed(1), z: +E.state.player.pos.z.toFixed(1),
             tier: E.state.level.name };
  }, [useBoat, CZ0, tierIdx, CX0]);

  if (useBoat) {
    ok('the canoe run actually boarded', r.boarded, `riding = ${r.boarded}`);
    ok('at the HARSHEST tier the canoe still gets you across alive', r.escaped && !r.died,
      `${r.tier}: ${r.escaped ? 'across' : 'stopped'} in ${r.secs}s at z=${r.z}`);
  } else {
    ok('the wading run stayed on foot', !r.boarded, `riding = ${r.boarded}`);
    ok('at the GENTLEST tier wading the same lake still gets you caught',
      r.died && !r.escaped,
      `${r.tier}: ${r.died ? 'caught' : 'survived'} after ${r.secs}s at z=${r.z}`);
  }
}
// Back to a clean, live run for whatever comes next.
await page.evaluate(() => {
  const E = window.__EMEEM__;
  E.state.input.x = 0; E.state.input.z = 0;
  E.bus.emit('restart');
});
await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing', null, { timeout: 240000 });
await page.evaluate(() => { window.__EMEEM__.boats.reset(); });

/* --------------------------------------------------------- the lakes AFTER the first
 *
 * Everything above tests lake 0 only, and for a while that was the whole
 * suite - which meant the repeating half of a repeating feature was unproven.
 * Lakes recur every LAKE_PERIOD and their centres WANDER in X (lakeCentreX is a
 * sine of the index), so lake 1 is at (23.0, -1444) and lake 2 at (-33.9,
 * -2468). A boat moored at x=0 or a water plane left on the first lake would
 * pass every check above and strand every player who got past the first
 * crossing.
 */
console.log('\n== the lakes after the first ==');

const SCAN = LK.z0 + LK.period * 3 + LK.halfZ;      // far enough for four lakes
const expectRuns = 4;
const lakeGeom = await page.evaluate(([Z0, PER]) => {
  const w = window.__EMEEM__.world;
  const out = [];
  for (let n = 0; n < 4; n++) {
    const cz = -(Z0 + n * PER);
    const cx = Math.sin(n * 2.399) * 34;
    out.push({ n, cx: +cx.toFixed(2), cz, centre: w.waterAt(cx, cz), ice: w.iceAt ? w.iceAt(cx, cz) : 0, short: w.waterAt(cx, cz + 40) });
  }
  return out;
}, [LK.z0, LK.period]);
for (const g of lakeGeom) {
  if (g.n % 2) ok(`lake ${g.n} is frozen over (${g.cx}, ${g.cz})`, g.centre === 0 && g.ice === 1, `waterAt = ${g.centre}, iceAt = ${g.ice}`);
  else ok(`lake ${g.n} is open water at its centre (${g.cx}, ${g.cz})`, g.centre === 1 && g.ice === 0, `waterAt = ${g.centre}`);
  ok(`lake ${g.n} is dry 40m short of it`, g.short === 0, `waterAt = ${g.short}`);
}

// Sample the whole corridor. A lake that never appears and a lake that never
// ends both fail this; a single centre-point probe catches neither.
// Down the middle of the road: 25 m to the side of it lies the sea, at some of the
// beaches (world/coast.js), and that is no lake to get across.
const profile = await page.evaluate(([Z0, PER, SCAN]) => {
  const w = window.__EMEEM__.world;
  let wet = 0, dry = 0, runs = 0, was = false, narrow = 99;
  const at = (x, z) => w.waterAt(x, z) > 0 || (w.iceAt ? w.iceAt(x, z) > 0 : false);      // frozen or not, a lake is a lake
  for (let z = 0; z >= -SCAN; z -= 2) {
    const isWet = at(0, z);
    if (!isWet && Math.abs(((-z - Z0 + PER * 1.5) % PER) - PER / 2) > 90) for (let x = 2; x < narrow; x += 1) if (at(x, z) || at(-x, z)) narrow = x;
    if (isWet && !was) runs++;
    was = isWet;
    if (isWet) wet++; else dry++;
  }
  return { wet, dry, runs, narrow };
}, [LK.z0, LK.period, SCAN]);
// THE SHORELINE MUST NOT BE STRAIGHT. A rectangle seen from a camera that never
// rotates draws a dead horizontal line across the whole screen, and that is what
// the first build of this lake looked like. Walk the near waterline across the
// visible width and check it actually moves.
const shore = await page.evaluate(([Z0C, HZ]) => {
  const w = window.__EMEEM__.world;
  const zs = [];
  for (let x = -60; x <= 60; x += 4) {
    // bisect for the waterline on this column of the first lake
    let lo = Z0C - HZ, hi = Z0C + HZ;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (w.waterAt(x, mid) > 0) lo = mid; else hi = mid;
    }
    zs.push(lo);
  }
  return { min: Math.min(...zs), max: Math.max(...zs), n: zs.length };
}, [lakeZ(0), LK.halfZ + 12]);
ok('the shoreline bends instead of ruling a straight line',
  shore.max - shore.min > 4,
  `${(shore.max - shore.min).toFixed(1)}m of wander across 120m of shore`);
ok('but it stays a shoreline, not a fjord',
  shore.max - shore.min < 16,
  `${(shore.max - shore.min).toFixed(1)}m`);

ok(`one lake per ${LK.period}m of walking`, profile.runs === expectRuns,
  `${profile.runs} stretches of water in ${SCAN}m, expected ${expectRuns}`);
ok('and between the lakes the road is dry, far to either side', profile.narrow >= 16, `the sea comes no nearer than ${profile.narrow} m`);
ok('water stays a small fraction of the walk', profile.wet / (profile.wet + profile.dry) < 0.10,
  `${(100 * profile.wet / (profile.wet + profile.dry)).toFixed(1)}% wet`);

for (const n of [2, 4]) {      // 1 and 3 are ice
  const cz = lakeZ(n);
  const cx = lakeX(n);
  console.log(`\n-- lake ${n} at (${cx}, ${cz}) --`);

  await page.evaluate(([x, z]) => {
    const E = window.__EMEEM__;
    E.state.player.pos.set(x, 0, z + 50);   // walking in from the near shore
    E.state.player.hull = 1;
    E.state.monster.pos.set(x, 0, z + 90);  // well behind, so nothing dies mid-measurement
  }, [cx, cz]);
  await mark(); await gameWait(1.5);

  const here = await page.evaluate(([x, z]) => {
    const E = window.__EMEEM__, w = E.world;
    let inWater = 0, total = 0;
    for (const c of w.colliders) {
      const mx = (c.min.x + c.max.x) / 2, mz = (c.min.z + c.max.z) / 2;
      if (Math.abs(mz - z) > 200) continue;
      total++;
      if (w.waterAt(mx, mz) > 0) inWater++;
    }
    let water = null;
    const boats = [];
    E.ctx.scene.traverse((o) => {
      if (o.name === 'water') water = { visible: o.visible, x: +o.position.x.toFixed(1), z: +o.position.z.toFixed(1) };
      if (o.parent && o.parent.name === 'boats' && o.visible) boats.push({ x: +o.position.x.toFixed(1), z: +o.position.z.toFixed(1) });
    });
    return { inWater, total, water, boats };
  }, [cx, cz]);

  ok(`lake ${n}: the water plane moved to THIS lake`,
    !!here.water && here.water.visible && Math.abs(here.water.z - cz) < 1 && Math.abs(here.water.x - cx) < 1,
    here.water ? `visible=${here.water.visible} at (${here.water.x}, ${here.water.z})` : 'no water mesh');
  ok(`lake ${n}: three boats re-moored here`, here.boats.length === 3,
    here.boats.map((b) => `(${b.x},${b.z})`).join(' '));
  // Not a magic z. The shoreline bends with x (shoreWarp), so "34m from the
  // centre" stopped being true the moment the lake stopped being a rectangle -
  // and a test that pins a number the design deliberately varies fails for the
  // wrong reason. Assert the CONTRACT: every boat floats, and every boat has
  // dry land close behind it, which is what "moored on the near shore" means.
  const mooring = await page.evaluate((bs) => {
    const w = window.__EMEEM__.world;
    return bs.map((b) => ({ x: b.x, z: b.z, wet: +w.waterAt(b.x, b.z).toFixed(2), behind: +w.waterAt(b.x, b.z + 3).toFixed(2) }));
  }, here.boats);
  ok(`lake ${n}: every boat is afloat`, mooring.every((m) => m.wet > 0),
    mooring.map((m) => m.wet).join(', '));
  ok(`lake ${n}: and moored on the shore, not out in the middle`,
    mooring.every((m) => m.wet < 0.4 && m.behind === 0),
    mooring.map((m) => `${m.wet}/${m.behind}`).join(' '));
  ok(`lake ${n}: nothing stands in the water`, here.inWater === 0, `${here.inWater} of ${here.total} nearby colliders`);

  await page.evaluate(([x, z]) => { window.__EMEEM__.state.player.pos.set(x, 0, z + 35); }, [cx, cz]);
  await mark(); await gameWait(0.6);
  const rode = await page.evaluate(() => window.__EMEEM__.state.player.boat);
  ok(`lake ${n}: the middle boat boards`, rode === 1, `boat = ${rode}`);

  // Sail to the far shore and price the crossing in hull. The design rests on a
  // crossing costing well under a full hull but far more than nothing: a free
  // crossing makes the lake scenery, one that cannot be finished makes the boat
  // a trap. The loop also stops on a dead run, so this can never grade a corpse.
  await page.evaluate(() => { const i = window.__EMEEM__.state.input; i.z = 1; i.x = 0; });
  const t0 = await page.evaluate(() => window.__EMEEM__.state.time);
  // "Past the far shore" is asked of the FIELD, not of a constant: the shore
  // bends, so the crossing on this line is not 72m and no fixed number is the
  // right one. Dry ground, moving away from the lake, is the whole condition.
  const reached = await page.waitForFunction((z) => {
    const E = window.__EMEEM__;
    const p = E.state.player.pos;
    return (p.z < z && E.world.waterAt(p.x, p.z) === 0)
      || E.state.player.hull <= 0 || E.state.phase !== 'playing';
  }, cz, { timeout: 300000, polling: 50 }).then(() => true).catch(() => false);
  const land = await page.evaluate(([z, t]) => {
    const E = window.__EMEEM__;
    const p = E.state.player.pos;
    return { z: p.z, hull: E.state.player.hull, secs: E.state.time - t,
             past: p.z < z && E.world.waterAt(p.x, p.z) === 0, phase: E.state.phase };
  }, [cz, t0]);
  await page.evaluate(() => { const i = window.__EMEEM__.state.input; i.z = 0; i.x = 0; });

  ok(`lake ${n}: the crossing measured a LIVE game`, land.phase === 'playing', land.phase);
  ok(`lake ${n}: the boat reaches the far shore`, reached && land.past,
    `dry land at z = ${land.z.toFixed(1)}, ${(Math.abs(land.z - cz)).toFixed(1)}m past the centre, took ${land.secs.toFixed(1)}s`);
  ok(`lake ${n}: the crossing costs most of a hull, not all of it`,
    land.hull > 0.05 && land.hull < 0.60,
    `${(100 * land.hull).toFixed(0)}% hull left`);

  // Leave the boat so the next lake starts from a walk, not a ride.
  await page.evaluate(() => { window.__EMEEM__.state.input.jumpPressed = true; });
  await mark(); await gameWait(0.4);
}

/* ------------------------------------------------------------ the waterfall
 *
 * The world is flat by construction, so a forty-six metre drop cannot exist in
 * it. Going over the far lip of the FIRST lake therefore stops the simulation,
 * hides the world, and shows a diorama instead - cliff, curtain, mist, basin -
 * with the camera swinging downstream in slow motion while the hand falls past.
 *
 * The checks that matter are the ones about putting it all back. A cutscene
 * that leaves the world hidden, the camera in a gorge or the phase stuck is a
 * dead game, and none of that shows up in a screenshot of the pretty part.
 */
}
if (part('falls')) {
console.log('\n== the waterfall ==');
const farLip = lakeZ(0) - LK.halfZ;

await page.evaluate(() => { window.__EMEEM__.bus.emit('restart'); });
await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing', null, { timeout: 240000 });
await page.evaluate((z) => {
  const E = window.__EMEEM__;
  E.boats.reset();
  E.state.player.pos.set(0, 0, z + 6);      // in the water, just short of the lip
  E.state.monster.pos.set(20, 0, z + 130);  // far back: this is not a chase test
  E.state.input.x = 0; E.state.input.z = 1;
}, farLip);

// Hold the creature off while the hand wades the last few metres.
const farHold = setInterval(() => {
  page.evaluate((z) => {
    const E = window.__EMEEM__;
    if (E.state.phase === 'playing') { E.state.monster.pos.set(20, 0, z + 130); E.state.input.z = 1; }
  }, farLip).catch(() => {});
}, 120);
const fired = await page.waitForFunction(() => window.__EMEEM__.falls.active(), null, { timeout: 300000 })
  .then(() => true).catch(() => false);
clearInterval(farHold);
ok('walking off the far lip of the first lake starts the fall', fired,
  fired ? 'falls.active()' : 'never fired');

const during = await page.evaluate(() => {
  const E = window.__EMEEM__;
  return {
    phase: E.state.phase,
    worldHidden: E.world.group.visible === false,
    cinematic: E.engine.isCinematic(),
    y: E.state.player.pos.y,
  };
});
ok('the simulation stops while it plays', during.phase === 'falling', during.phase);
ok('and the world is hidden, not left hanging in the sky', during.worldHidden,
  `world.group.visible = ${!during.worldHidden}`);
ok('the camera is on the cutscene, not the chase rig', during.cinematic === true, String(during.cinematic));

// Let it run out.
const landed = await page.waitForFunction(() => !window.__EMEEM__.falls.active(), null, { timeout: 900000 })
  .then(() => true).catch(() => false);
await page.evaluate(() => { const i = window.__EMEEM__.state.input; i.x = 0; i.z = 0; });
const after = await page.evaluate(() => {
  const E = window.__EMEEM__;
  return {
    phase: E.state.phase,
    y: +E.state.player.pos.y.toFixed(3),
    z: +E.state.player.pos.z.toFixed(1),
    worldVisible: E.world.group.visible,
    cinematic: E.engine.isCinematic(),
    groundY: E.CONFIG.world.groundY,
    used: E.falls.debug().used,
  };
});
ok('it ends on its own', landed && after.phase === 'playing', `${after.phase} after ${landed ? 'finishing' : 'a timeout'}`);
ok('the world comes back', after.worldVisible === true, String(after.worldVisible));
ok('the camera comes back', after.cinematic === false, String(after.cinematic));
ok('the hand lands on the ground, not below it', Math.abs(after.y - after.groundY) < 0.01,
  `y = ${after.y}, ground ${after.groundY}`);
ok('and comes out past the lip, in the next band', after.z < farLip - 20,
  `z = ${after.z}, lip at ${farLip.toFixed(0)}`);

// ONCE. A set piece you meet every 1152m is a toll booth.
const again = await page.evaluate((z) => {
  const E = window.__EMEEM__;
  E.state.player.pos.set(0, 0, z + 4);
  return E.falls.debug().used;
}, farLip);
await mark(); await gameWait(1.2);
const refired = await page.evaluate(() => window.__EMEEM__.falls.active());
ok('it does not fire twice in one run', again === true && refired === false,
  `used=${again}, active again=${refired}`);

// ...but a new run re-arms it.
await page.evaluate(() => { window.__EMEEM__.bus.emit('restart'); });
await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing', null, { timeout: 240000 });
const rearmed = await page.evaluate(() => window.__EMEEM__.falls.debug().used === false);
ok('and a fresh run arms it again', rearmed, String(rearmed));

/* ------------------------------------------ the Protector on an open beach
 *
 * The first lake sits at a beach centre, and a beach is 68% dunes - wide, low
 * ridges the player HOPS and the creature has to go round, because it has no
 * jump. That is a fair trade only if it can still catch someone standing still.
 * If a dune field is a maze it cannot solve, the whole biome is a safe room.
 */
console.log('\n== the Protector still hunts on a beach ==');
const hunt = await page.evaluate(async ([z]) => {
  const E = window.__EMEEM__;
  const gwait = (s) => new Promise((d) => {
    const t0 = E.state.time;
    const t = () => { if (E.state.time - t0 >= s || E.state.phase !== 'playing') d(); else requestAnimationFrame(t); };
    requestAnimationFrame(t);
  });
  E.bus.emit('restart');
  await gwait(0.2);
  // Dry beach, well clear of the lake, player standing still.
  E.state.player.pos.set(0, 0, z);
  E.state.monster.pos.set(0, 0, z + 34);
  E.state.input.x = 0; E.state.input.z = 0;
  const start = 34;
  let closest = start;
  const t0 = E.state.time;
  for (let i = 0; i < 200; i++) {
    await gwait(0.25);
    E.state.player.pos.set(0, 0, z);       // pinned: this measures the creature
    const d = Math.hypot(E.state.monster.pos.x, E.state.monster.pos.z - z);
    if (d < closest) closest = d;
    if (E.state.phase !== 'playing' || E.state.time - t0 > 30) break;
  }
  return { closest: +closest.toFixed(1), start, caught: E.state.phase !== 'playing',
           secs: +(E.state.time - t0).toFixed(1) };
// A DRY beach band centre. Beaches recur every 4 * BIOME_BAND; the one at
// LAKE_Z0 is under water, so take the next one along.
}, [-(await page.evaluate(() => window.__EMEEM__.world.biomeLead + 6.5 * window.__EMEEM__.world.biomeBand))]);
ok('it closes on a standing target through a dune field',
  hunt.caught || hunt.closest < 3,
  `${hunt.caught ? 'caught' : 'got to ' + hunt.closest + 'm'} in ${hunt.secs}s from ${hunt.start}m`);

}
const realErrors = errors.filter((e) => !/WebGL|SwiftShader|fallback|deprecated/i.test(e));
ok('no console errors', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
await browser.close();

if (fails.length) { console.log(`\n${fails.length} WATER CHECK(S) FAILED:`); for (const f of fails) console.log('  - ' + f); process.exitCode = 1; }
else console.log('\nAll water checks passed.');
