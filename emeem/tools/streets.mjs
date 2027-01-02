/**
 * EMEEM - the streets of the city, verified in the real game: that there is brick along every
 * house and a road between them, in the picture and under the feet; that a kerb is a small step
 * for everybody and a wall for nobody; that what stands along it is in nobody's way; that a
 * restart leaves nothing behind; and what it all costs.
 *
 * As in cars.mjs the page's frame loop is held and handed its clock by this file.
 * tools/streets-node.mjs looks at the shapes alone and needs no browser.
 *
 * Usage: node tools/streets.mjs [--url http://127.0.0.1:4199/] [--only word]
 */
import { chromium } from 'playwright';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/', only = arg('--only');
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
let checks = 0;
const ok = (label, cond, detail = '') => {
  checks++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail !== '' ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail !== '' ? ': ' + detail : ''));
};
const part = (name) => { const on = !only || only.split(',').some((w) => name.includes(w)); if (on) console.log(`\n== ${name} ==`); return on; };
const f2 = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v)), f3 = (v) => v.toFixed(3);

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];

async function open(query, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    let asked = [];
    window.__held = null;
    const all = (now) => { const turn = asked; asked = []; for (const f of turn) f(now); };
    window.requestAnimationFrame = (f) => { asked.push(f); window.__held = all; return 0; };
  });
  await page.goto(URL_ + (URL_.includes('?') ? '&' : '?') + query, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, B = W.props.buildings, draw = E.engine.render, fill = W.props.fill, put = B.put;
    let now = performance.now();
    const T = window.__T = {
      chunks: [], homes: new Map(), leave: null,
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      away() { S.monster.pos.set(S.player.pos.x, S.monster.pos.y, S.player.pos.z + 60); S.monster.vel.set(0, 0, 0); },
      fresh(x, z, weather = 'clear', time = 'day') {
        T.homes.clear();
        S.env.weather = weather; S.env.time = time; S.mode = 'endless'; S.spawn.x = x; S.spawn.z = z; E.startRun(); S.env.weather = weather; S.env.time = time; S.spawn.x = S.spawn.z = 0;
        T.stick(0, 0); for (let i = 0; i < 3; i++) { T.away(); T.step(1 / 60); }
      },
      /** Across the screen and up it. */
      stick(x, z) { S.input.x = x; S.input.z = z; },
      /** Physics alone. */
      sim(sec, who, fn) { const n = Math.round(sec * 120); for (let i = 0; i < n; i++) { if (fn && fn(i / 120) === false) return i / 120; S.time += 1 / 120; for (const w of who) w.fixedUpdate(1 / 120, E.ctx); if (S.phase !== 'playing') return i / 120; } return sec; },
      rnd: (() => { let s = 11; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })(),
      free(x, z, r, top = 2) { return !W.queryAABB({ x: x - r, y: 0.2, z: z - r }, { x: x + r, y: top, z: z + r }, []).length && W.waterAt(x, z) <= 0; },
      clear(x0, z0, x1, z1, r) { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.4); for (let i = 0; i <= n; i++) if (!T.free(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, r)) return false; return true; },
      cities: [-376, -760, -1144, -1528],
      broken() { const R = E.engine.renderer, gl = R.getContext(), out = []; for (const p of R.info.programs) if (p.program && !gl.getProgramParameter(p.program, gl.LINK_STATUS)) out.push(`${p.name}: ${(gl.getShaderInfoLog(p.fragmentShader) || gl.getShaderInfoLog(p.vertexShader) || '').slice(0, 160)}`); return out; },
      fence: (it) => it.p && /^(letter|papers|cycle|trunk)$/.test(it.p.shape),
    };
    // What the world hands to be drawn, and which way every house looks.
    W.props.fill = (chunks, ...a) => { T.chunks = [...chunks]; fill(T.leave ? T.chunks.map((c) => ({ ...c, items: c.items.filter((it) => !T.leave(it)) })) : T.chunks, ...a); };
    B.put = (items, x, z, yaw, p, y) => { T.homes.set(`${x.toFixed(1)},${z.toFixed(1)}`, { x, z, yaw, p }); return put(items, x, z, yaw, p, y); };
  });
  return page;
}

if (part('the files')) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'ground');
  let sum = 0; for (const n of ['brick', 'herring', 'cobble']) for (const k of ['diff', 'nor']) sum += statSync(join(dir, `${n}_${k}.webp`)).size;
  ok('three new grounds are no more than 600 KB to fetch', sum <= 600 * 1024 && sum <= 600000, `${sum} bytes`);
}

const page = await open('q=1&post=0', { width: 640, height: 360 });

if (part('what you see')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, gl = E.engine.renderer.getContext(), v = new E.ctx.THREE.Vector3(), px = new Uint8Array(4 * 9);
    const out = { places: [], houses: 0, loose: [], bare: [], worst: 99, redRoad: 0 };
    const red = (x, y, z) => {
      v.set(x, y, z).project(E.engine.camera);
      if (Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95 || v.z > 1) return null;
      gl.readPixels(Math.round((v.x * 0.5 + 0.5) * gl.drawingBufferWidth) - 1, Math.round((v.y * 0.5 + 0.5) * gl.drawingBufferHeight) - 1, 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let a = 0, b = 0, c = 0; for (let i = 0; i < 9; i++) { a += px[i * 4]; c += px[i * 4 + 1]; b += px[i * 4 + 2]; } return [a / Math.max(1, b), (a + b + c) / 27];
    };
    const mid = (l, i, at = 0.5) => { const s = l.filter((q) => q !== null).map((q) => q[i]).sort((a, b) => a - b); return s.length > 4 ? s[Math.floor(s.length * at)] : null; };
    for (const weather of ['clear', 'seasons']) for (const z0 of T.cities) for (const k of [-2, -1, 0, 1, 2]) {
      const s = W.streets;
      T.fresh(k * 32, z0, weather, 'day');
      if (W.waterAt(k * 32, z0) > 0) continue;
      T.away(); T.step(1 / 60, true); T.step(1 / 60, true);
      const X = S.player.pos.x, Z = S.player.pos.z, walk = [], road = [];
      for (let d = 2; d < 14; d += 0.6) for (const e of [-1, 1]) {
        for (const a of [7.0, 7.6, 8.2]) { const x = k * 32 + e * a, z = Z - d; if (s.insideAt(x, z) > 0.5 && T.free(x, z, 0.3) && Math.abs(z - (s.at(x, z).cz * 32 + s.at(x, z).alley)) > 3) walk.push(red(x, W.sampleGroundY(x, z), z)); }
        for (const a of [0.4, 0.9, 1.4, 1.9, 2.4, 2.9, 3.4, 3.9]) { const x = k * 32 + e * a, z = Z - d; if (T.free(x, z, 0.3)) road.push(red(x, 0, z)); }
      }
      const a = mid(walk, 0), b = mid(road, 0);
      if (a !== null && b !== null) out.places.push({ at: `${weather} ${k * 32},${z0}`, walk: a, road: b, white: mid(walk, 1) / mid(road, 1, 0.15), n: walk.length });
      // And along the whole front of every house, whatever the picture holds.
      for (const H of T.homes.values()) {
        if (!H.p.doors.length) continue;
        out.houses++; if (!s.at(H.x, H.z)) { out.loose.push(`${H.p.kind} ${H.x.toFixed(0)},${H.z.toFixed(0)}`); continue; }
        const q = {};
        for (let t = -0.5; t <= 0.5; t += 0.125) { W.props.buildings.place(H.p, H.x, H.z, H.yaw, t * H.p.w, H.p.d / 2 + 0.25, q); if (s.insideAt(q.x, q.z) < 0.6) out.bare.push(`${q.x.toFixed(1)},${q.z.toFixed(1)} (${H.p.kind} at ${H.x.toFixed(1)},${H.z.toFixed(1)} turned ${H.yaw.toFixed(2)}: ${s.insideAt(q.x, q.z).toFixed(2)})`); }
      }
    }
    return out;
  });
  // Under deep snow both are white, and what is left of the road are the wet tracks in it.
  const red = r.places.filter((p) => p.walk > p.road * 1.15), seen = r.places.filter((p) => red.includes(p) || p.white > 1.15);
  ok('brick to both sides and a grey road between, at forty places in four cities and two levels', r.places.length >= 32 && seen.length === r.places.length, `${seen.length} of ${r.places.length}; ${r.places.filter((p) => !seen.includes(p)).slice(0, 4).map((p) => `${p.at}: ${f2(p.walk)} to ${f2(p.road)}, ${f2(p.white)} as bright`).join('; ') || `${red.length} times by its red, at least ${f2(Math.min(...red.map((p) => p.walk / p.road)))} times the road's; ${seen.length - red.length} times by its snow`}`);
  ok('the sidewalk goes right up to every house, along all of its front', r.houses > 200 && !r.bare.length && !r.loose.length, `${r.houses} houses; ${[...new Set(r.loose)].slice(0, 6).join('; ')} ${r.bare.slice(0, 4).join(' ') || 'none half on it'}`);
}

if (part('under the hand')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, P = S.player;
    const out = { runs: 0, stuck: [], air: 0, sunk: 0, slow: 9, off: 0, looks: 0, rise: 0 };
    const g = W.streets.mesh.geometry, ray = new E.ctx.THREE.Raycaster(), from = new E.ctx.THREE.Vector3(), down = new E.ctx.THREE.Vector3(0, -1, 0);
    for (const z0 of T.cities) {
      T.fresh(0, z0, 'clear', 'day');
      let n = 0;
      for (let t = 0; t < 400 && n < 26; t++) {
        const e = T.rnd() < 0.5 ? -1 : 1, avenue = Math.round((T.rnd() - 0.5) * 2) * 32, z = z0 + (T.rnd() - 0.5) * 50, a = (T.rnd() - 0.5) * 1.9, out_ = T.rnd() < 0.5;
        // From the road onto the sidewalk or off it, at any slant.
        const near = avenue + e * 4.2, far = avenue + e * 7.7, x0 = out_ ? far : near, x1 = out_ ? near : far, z1 = z + Math.tan(a) * 3.5;
        if (!W.streets.at(near + e * 4, z) || !W.streets.at(near + e * 4, z1) || W.streets.insideAt(far, z) < 1 || W.streets.insideAt(far, z1) < 1 || !T.clear(x0, z, x1, z1, 0.75)) continue;
        n++; out.runs++;
        P.pos.set(x0, W.sampleGroundY(x0, z), z); P.vel.set(0, 0, 0); P.grounded = true;
        const L = Math.hypot(x1 - x0, z1 - z), ux = (x1 - x0) / L, uz = (z1 - z) / L;
        T.stick(ux, -uz);
        let there = false, top = 0;
        T.sim(2.5, [E.player], (sec) => {
          T.away();
          const gone = (P.pos.x - x0) * ux + (P.pos.z - z) * uz;
          if (!P.grounded) out.air++;
          const gy = W.sampleGroundY(P.pos.x, P.pos.z);
          if (P.pos.y < gy - 0.02) out.sunk++;
          const v = Math.hypot(P.vel.x, P.vel.z); top = Math.max(top, v);
          if (sec > 0.5 && gone < L) out.slow = Math.min(out.slow, v / Math.max(1, top));
          // What the picture shows right there.
          if (W.streets.insideAt(P.pos.x, P.pos.z) > 0.16) {
            from.set(P.pos.x, 3, P.pos.z); ray.set(from, down);
            const hit = ray.intersectObject(W.streets.mesh, false)[0];
            if (hit) { out.looks++; out.off = Math.max(out.off, Math.abs(hit.point.y - gy)); out.rise = Math.max(out.rise, gy); }
          }
          if (gone >= L) { there = true; return false; }
        });
        if (!there) out.stuck.push(`${x0.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    T.stick(0, 0); void g;
    return out;
  });
  ok('the hand crosses a kerb a hundred times and is never held up', r.runs >= 100 && !r.stuck.length && r.slow > 0.85, `${r.runs} times, ${r.stuck.length} stuck ${r.stuck.slice(0, 3).join(' ')}, never under ${Math.round(r.slow * 100)}% of its pace`);
  ok('it is not thrown into the air by it and does not sink in', r.air === 0 && r.sunk === 0, `${r.air} and ${r.sunk}`);
  ok('the height of the sidewalk is what the picture shows, to two centimetres', r.looks > 500 && r.off < 0.02 && r.rise > 0.149, `${f3(r.off)} m off at worst in ${r.looks} looks; ${f2(r.rise)} m high`);
}

if (part('the Protector')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, P = S.player, M = S.monster;
    const out = { runs: 0, late: [], off: 0, hang: 0 };
    for (const z0 of T.cities) {
      T.fresh(0, z0, 'clear', 'day');
      let n = 0;
      for (let t = 0; t < 600 && n < 26; t++) {
        const e = T.rnd() < 0.5 ? -1 : 1, avenue = Math.round((T.rnd() - 0.5) * 2) * 32, z = z0 + (T.rnd() - 0.5) * 50, dz = (T.rnd() - 0.5) * 6, up = T.rnd() < 0.5;
        const a = avenue + e * 2.4, b = avenue + e * 7.9, hx = up ? b : a, mx = up ? a : b, r_ = 0.85 * M.scale + 0.1;      // as broad as he is

        if (!W.streets.at(b, z) || W.streets.insideAt(b, z) < 1 || W.streets.insideAt(b, z + dz) < 1 || !T.clear(mx, z, hx, z + dz, r_)) continue;
        n++; out.runs++;
        P.pos.set(hx, W.sampleGroundY(hx, z + dz), z + dz); P.vel.set(0, 0, 0);
        M.pos.set(mx, W.sampleGroundY(mx, z), z); M.vel.set(0, 0, 0); M.stunT = 0;
        let still = 0;
        const sec = T.sim(9, [E.monster], () => {
          const gy = W.sampleGroundY(M.pos.x, M.pos.z);
          out.off = Math.max(out.off, Math.abs(M.pos.y - gy));
          const d = Math.hypot(M.pos.x - hx, M.pos.z - z - dz);
          still = Math.hypot(M.vel.x, M.vel.z) < 0.4 * M.speed ? still + 1 / 120 : 0; out.hang = Math.max(out.hang, d > 2.4 ? still : 0);
          return d > 1.9 * M.scale + 0.4;
        });
        // (If a crate stands beside the line he may go round it. To stand still is another thing.)
        if (sec >= 9) out.late.push(`${mx.toFixed(1)},${z.toFixed(1)}: ${sec.toFixed(1)} s`);
        if (S.phase !== 'playing') T.fresh(0, z0, 'clear', 'day');
      }
    }
    return out;
  });
  ok('he crosses it a hundred times and is never held up', r.runs >= 100 && !r.late.length && r.hang < 1, `${r.runs} times, ${r.late.length} not there in nine seconds ${r.late.slice(0, 4).join('; ')}; ${f2(r.hang)} s the longest he was slow`);
  ok('his feet are on it', r.off < 0.06, `${f3(r.off)} m off at worst`);
}

if (part('the people')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, P = S.player;
    const out = { over: 0, off: 0, in: 0, looks: 0, ways: 0, stood: [] };
    for (const [n, z0] of [...T.cities, ...T.cities, ...T.cities, ...T.cities, ...T.cities].entries()) {
      if (out.over > 110) break;
      const x0 = [0, 32, -32, 64, -64][n >> 2];
      T.fresh(x0, z0 + 20, 'clear', 'day'); E.friends.call(true); T.step(1 / 30);
      // They stand on a sidewalk and the Protector comes at them along the houses, now from the one end and now from the
      // other: they run, over the kerb. (Otherwise they stroll or stand and wave. Held up is who moves his legs and gets nowhere.)
      for (let go = 0; go < 6; go++) {
        const e = go % 2 ? 1 : -1, z = z0 + 10 - go * 6, who = Object.keys(E.friends.people);
        if (W.streets.insideAt(x0 - e * 7.3, z) < 0.5 || W.streets.insideAt(x0 - e * 7.3, z - 4) < 0.5) continue;
        E.friends.put(Object.fromEntries(who.map((k, i) => [k, { x: x0 - e * 7.3, z: z - i * 1.7, h: 0 }])));
        const at = { x: x0 + e * 5, z: z + 17 }, was = new Map(), still = new Map();
        let went = 0;
        for (let i = 0; i < 30 * 7 && went < who.length; i++) {
          P.pos.set(at.x, W.sampleGroundY(at.x, at.z), at.z); P.vel.set(0, 0, 0);
          const d0 = go % 3 ? 1 : -1, c = E.friends.info().folk[1], m = S.monster; m.pos.set(x0 - e * 8.4, 0, (i < 20 ? z - 1.7 : c.z) + d0 * Math.max(3.5, 9 - i * 0.12)); m.vel.set(0, 0, -d0 * 4); m.stunT = 1; T.step(1 / 30);
          if (S.phase !== 'playing') break;
          for (const [j, f] of E.friends.info().folk.entries()) {
            const d = W.streets.insideAt(f.x, f.z), up = d > 0, of = f.feet;
            if (was.has(j) && was.get(j).up !== up && Math.abs(d) < 1) { out.over++; went++; }
            const moved = was.has(j) ? Math.hypot(f.x - was.get(j).x, f.z - was.get(j).z) : 1;
            still.set(j, f.v > 0.5 && moved < 0.01 ? (still.get(j) || 0) + 1 / 30 : 0);
            if (still.get(j) > 2 && still.get(j) < 2.034) out.stood.push(`${f.x.toFixed(1)},${f.z.toFixed(1)} ${f.mode}`);
            was.set(j, { up, x: f.x, z: f.z });
            const gy = W.sampleGroundY(f.x, f.z);
            out.looks++; if (Math.abs(f.y - gy) > 0.12) out.off++;
            for (const o of of) if (!o.air && Math.abs(o.gy - W.sampleGroundY(o.x, o.z)) > 0.05) out.in++;
          }
        }
        out.ways += who.length;
      }
    }
    return out;
  });
  ok('the people cross it a hundred times, and nobody walks on the spot there', r.over >= 100 && !r.stood.length, `${r.over} times on ${r.ways} ways; ${r.stood.slice(0, 5).join('; ') || 'nobody did'}`);
  ok('and walk on it, not in it or over it', r.off < r.looks * 0.01 && r.in < r.looks * 0.02, `${r.off} and ${r.in} of ${r.looks}`);
}

if (part('the cars')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, P = S.player;
    const out = { runs: 0, stuck: [], crashes: 0, slow: 9, jolts: 0, tilt: 0, on: 0, cars: 0, kerbside: 0 };
    let hits = 0; E.bus.on('crash', () => hits++);
    for (const [x00, z0] of T.cities.flatMap((z) => [[4, z], [100, z], [-92, z]])) {
      if (out.runs >= 110) break;
      E.cars.still = false; T.fresh(x00, z0 + 8, 'clear', 'day'); E.cars.scan();
      // Where they are parked: all four wheels on the road, and the kerb beside them.
      for (const c of E.cars.pool) { if (!c.key || W.streets.insideAt(c.x, c.z) < -50) continue; out.cars++; const s = Math.sin(c.yaw), k = Math.cos(c.yaw); let d = -9; for (const a of [-2, 2]) for (const b of [-0.86, 0.86]) d = Math.max(d, W.streets.insideAt(c.x - s * a + k * b, c.z - k * a - s * b)); if (d > -0.02) out.on++; else if (d > -0.6) out.kerbside++; }
      E.cars.still = true;
      const c = E.cars.pool.find((q) => q.key);
      if (!c) continue;
      let n = 0;
      for (let t = 0; t < 1500 && n < 26; t++) {
        const e = T.rnd() < 0.5 ? -1 : 1, avenue = Math.round((x00 - 4) / 32 + (T.rnd() - 0.5) * 2) * 32, z = z0 + (T.rnd() - 0.5) * 56, slant = 0.35 + T.rnd() * 0.45, v0 = 5 + T.rnd() * 7;
        // Up the avenue, over the kerb, a stretch along the sidewalk.
        const x0 = avenue + e * 3.4, x1 = avenue + e * 7.5, z1 = z - 4.1 / Math.tan(slant), nx = x1 + e * 2.4 * Math.sin(slant), nz = z1 - 2.4 * Math.cos(slant);
        if (!W.streets.at(x1, z1) || W.streets.insideAt(x1, z1) < 1 || !T.clear(x0, z, nx, nz, 1.05) || !T.clear(x0, z + 2.6, x0, z, 1.2) || !T.clear(x0 - e * 2.6 * Math.sin(slant), z + 2.6 * Math.cos(slant), x0, z, 1.05)) continue;     // (and its tail in nothing)
        n++; out.runs++;
        const yaw = -e * slant;
        E.cars.place(E.cars.pool.indexOf(c), x0, z, yaw);
        if (P.car !== 1) { P.pos.set(x0, 0, z); T.stick(0, 0); T.sim(0.05, [E.player]); }
        if (P.car !== 1) { n--; out.runs--; continue; }
        P.fuel = 1; c.v = v0; c.yaw = yaw; hits = 0;
        T.stick(-Math.sin(yaw), Math.cos(yaw));
        const L = Math.hypot(x1 - x0, z1 - z);
        let there = false, jolt = 0;
        T.sim(3, [E.player], () => {
          T.away(); jolt = Math.max(jolt, c.bump);
          const gone = (c.x - x0) * ((x1 - x0) / L) + (c.z - z) * ((z1 - z) / L);
          out.slow = Math.min(out.slow, c.v / v0);
          if (gone > L) { there = true; return false; }
        });
        out.crashes += hits; if (jolt > 0.2) out.jolts++;
        if (!there) out.stuck.push(`${x0.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    // And out on the sand before the town, where the ground goes up and down and there is no kerb.
    out.sand = { m: 0, up: 0, jolts: 0 }; E.bus.on('shake', (e) => { if (e.amount === 0.08) out.sand.jolts++; });
    T.fresh(20, -708, 'clear', 'day'); E.cars.still = false; E.cars.scan(); E.cars.still = true;
    const c = E.cars.pool.find((q) => q.key);
    if (c) {
      P.pos.set(c.x, W.sampleGroundY(c.x, c.z), c.z); T.stick(0, 0); T.sim(0.5, [E.player]);
      E.cars.place(-1, 20, -640, 0); for (let i = 0; i < 60; i++) W.update(0.03, E.ctx);
      out.sand.jolts = 0;
      for (let t = 0; t < 400 && out.sand.m < 250 && P.car === 1; t++) {
        const x = 20 + (T.rnd() - 0.5) * 70, z = -632 - T.rnd() * 16, yaw = (T.rnd() - 0.5) * 2 + (T.rnd() < 0.5 ? 1 : -1) * 1.571;
        if (W.waterAt(x, z) > 0 || W.queryAABB({ x: x - 1.5, y: 0.2 + W.sampleGroundY(x, z), z: z - 1.5 }, { x: x + 1.5, y: 3, z: z + 1.5 }, []).length) continue;
        E.cars.place(-1, x, z, yaw); P.fuel = 1; c.v = 8; let y = W.sampleGroundY(c.x, c.z), ox = c.x, oz = c.z;
        T.sim(2.5, [E.player], () => { T.away(); T.stick(-Math.sin(c.yaw), Math.cos(c.yaw)); out.sand.m += Math.hypot(c.x - ox, c.z - oz); ox = c.x; oz = c.z; const g = W.sampleGroundY(c.x, c.z); if (Math.abs(g - y) >= 0.09) { out.sand.up++; y = g; } });
      }
    }
    E.cars.still = false; T.stick(0, 0);
    return out;
  });
  ok('a car drives up it a hundred times', r.runs >= 100 && !r.stuck.length && r.crashes === 0 && r.slow > 0.8, `${r.runs} times, ${r.stuck.length} stuck ${r.stuck.slice(0, 3).join(' ')}, ${r.crashes} crashes, never under ${Math.round(r.slow * 100)}% of what it came with`);
  ok('and you feel it, softly', r.jolts > r.runs * 0.95, `${r.jolts} jolts`);
  ok('but not on a dune, which is no kerb', r.sand.m > 200 && r.sand.up > 20 && r.sand.jolts === 0, `${Math.round(r.sand.m)} m of sand, ${r.sand.up} times up or down by a hand, ${r.sand.jolts} jolts`);
  ok('parked ones stand on the road with the kerb beside them', r.cars > 8 && r.on === 0 && r.kerbside === r.cars, `${r.kerbside} of ${r.cars}, ${r.on} with a wheel on the sidewalk`);
}

if (part('what stands along it')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, W = E.world, T = window.__T, B = W.props.buildings;
    const out = { lamps: 0, things: 0, trees: 0, kinds: {}, alley: [], door: [], wall: [], kerb: [], car: [], crowd: 0, blocks: 0, climb: [], seen: new Set() };
    for (const weather of ['clear', 'seasons']) for (const z0 of T.cities) for (const k of [-3, 0, 3]) {
      T.fresh(k * 32 + 1, z0, weather, 'day');
      const doors = [];
      for (const H of T.homes.values()) for (const d of H.p.doors) { const q = {}, o = {}; B.place(H.p, H.x, H.z, H.yaw, d.x, H.p.d / 2, q); B.place(H.p, H.x, H.z, H.yaw, d.x, H.p.d / 2 + 1, o); doors.push({ x: q.x, z: q.z, nx: o.x - q.x, nz: o.z - q.z, w: d.w }); }
      for (const c of T.chunks) {
        const s = W.streets.at(c.cx * 32 + 16, c.cz * 32 + 16);
        if (!s) continue;
        out.blocks++;
        let few = 0;
        for (const b of c.colliders) {
          const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2, lamp = Math.abs(b.max.x - b.min.x - 0.38) < 0.01 && b.max.y > 5;
          if (!b.kerb && !lamp && !(b.max.x - b.min.x < 0.27 && b.max.y > 5)) continue;
          const at = `${x.toFixed(1)},${z.toFixed(1)}`, hx = (b.max.x - b.min.x) / 2, hz = (b.max.z - b.min.z) / 2, r_ = Math.max(hx, hz);
          if (lamp) out.lamps++; else if (b.kerb) { few++; out.things++; } else out.trees++;
          if (s.alley && Math.abs(z - c.cz * 32 - s.alley) < 2.5 + hz) out.alley.push(at);
          const d = W.streets.insideAt(x, z); if (d - hx < 0.17 || d > 1.2) out.kerb.push(`${at}: ${d.toFixed(2)}`);
          // From the door straight to the road: nobody has to walk round it with less than a hand's width to spare.
          for (const q of doors) { const a = (x - q.x) * q.nx + (z - q.z) * q.nz, t = Math.abs((x - q.x) * q.nz - (z - q.z) * q.nx); if (a > 0 && a < 1.7 && t < q.w / 2 + r_) out.door.push(at); }
          // (A crate or a bench is no wall: you go over it. What cannot be climbed is.)
          const by = x - Math.sign(x - c.cx * 32 - 16) * (hx + 0.5);
          if (W.queryAABB({ x: by - 0.42, y: 0.2, z: z - 0.42 }, { x: by + 0.42, y: 2, z: z + 0.42 }, []).some((o) => o.home || o.kerb || o.max.y > 1.6)) out.wall.push(at);
        }
        out.crowd = Math.max(out.crowd, few);
        for (const it of c.items) if (T.fence(it)) out.kinds[it.p.shape] = (out.kinds[it.p.shape] || 0) + 1;
      }
    }
    return { ...out, seen: 0 };
  });
  ok('lamps stand in line along the kerb', r.lamps > r.blocks, `${r.lamps} by ${r.blocks} blocks`);
  ok('a few other things do: trees, boxes, hydrants, bicycles', r.trees > 20 && r.things > 20 && ['letter', 'papers', 'cycle', 'trunk'].every((k) => r.kinds[k] > 1), `${r.trees} trees, ${r.things} others: ${JSON.stringify(r.kinds)}`);
  ok('and few they are', r.crowd <= 2 && r.things < r.blocks * 1.6, `${r.crowd} to a block at most, ${f2(r.things / r.blocks)} on the average`);
  ok('none stands in the mouth of an alley', !r.alley.length, r.alley.slice(0, 4).join(' '));
  ok('none before a door', !r.door.length, r.door.slice(0, 4).join(' '));
  ok('all on the sidewalk, close to the kerb', !r.kerb.length, r.kerb.slice(0, 4).join(' '));
  ok('and between it and the houses there is room to walk', !r.wall.length, r.wall.slice(0, 6).join(' '));
}

if (part('behind a lamp')) {
  // Full grown he is broader than the sidewalk between a lamp and a house. Nobody is safe there for good; but
  // he may only reach out if something is in his way, if you stand still, and never in learn mode.
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, P = S.player, M = S.monster, T = window.__T, V = E.CONFIG.levels, out = { tries: 0, never: [], safe: [], far: 0, over: 0, held: 0, learn: 0, moving: 0, then: 0, open: 0, near: 0, wide: 0 };
    const was = S.level; let have = false; E.bus.on('caught', () => { have = true; });
    const put = (x, z, a, lv, d) => { S.phase = 'playing'; S.mode = 'endless'; E.monster.reset(); have = false; P.pos.set(x, W.sampleGroundY(x, z), z); P.vel.set(0, 0, 0); P.grounded = true; S.power.shield = 0; S.level = { ...was, speed: V[lv].speed, scale: V[lv].scale }; M.pos.set(x + Math.cos(a) * d, 0, z + Math.sin(a) * d); M.scale = V[lv].scale; M.speed = V[lv].speed; };
    const wait = (sec) => { for (let t = 0; t < sec * 120 && !have; t++) { S.phase = 'playing'; E.monster.fixedUpdate(1 / 120, E.ctx); } return have; };
    const gap = () => Math.hypot(M.pos.x - P.pos.x, M.pos.z - P.pos.z), side = () => 0.85 * M.scale;
    for (const z0 of T.cities) {
      T.fresh(0, z0, 'clear', 'day'); const spots = [];
      for (const c of T.chunks) for (const b of c.colliders) {
        if (b.home || b.max.y < 4.5 || b.max.x - b.min.x > 0.5) continue;
        const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2, to = Math.sign(c.cx * 32 + 16 - x); let back = 0;
        for (let d = 0.7; d < 3.4; d += 0.05) if (!T.free(x + to * d, z, 0.4)) { back = d - 0.05; break; }
        if (back > 0.8 && Math.abs(x) < 60) spots.push([x + to * back, z]);
      }
      for (const [x, z] of spots.slice(0, 6)) for (const lv of [6, 7]) {
        let no = 0; for (let k = 0; k < 4; k++) { put(x, z, k * 1.571 + 0.4, lv, 12); out.tries++; if (wait(40)) { out.far = Math.max(out.far, gap() - side()); } else no++; }
        if (no) out.never.push(`${x.toFixed(1)},${z.toFixed(1)}`); if (no === 4) out.safe.push(`${x.toFixed(1)},${z.toFixed(1)}`);
        // The same place while you think; then while you move; then while you stand.
        put(x, z, 0.4, lv, 12); S.mode = 'learn'; if (wait(15) || gap() > side() + 4) continue;
        out.held++; wait(10); if (have) { out.learn++; continue; }
        S.mode = 'endless'; P.vel.set(0, 0, 3); wait(10); if (have) { out.moving++; continue; }
        P.vel.set(0, 0, 0); if (wait(25)) out.then++;
      }
      // In the open he stands three metres from you for ten seconds, and has no longer arms than ever; then he comes.
      for (let n = 0, i = 0; n < 5 && i < 6000; i++) {
        const x = (T.rnd() - 0.5) * 70, z = z0 + (T.rnd() - 0.5) * 60; if (!T.free(x, z, 5.3)) continue;
        n++; out.open++; put(x, z, i, 7, side() + 1.5); M.scale = V[7].scale; M.pos.set(x + Math.cos(i) * (side() + 1.5), 0, z + Math.sin(i) * (side() + 1.5)); S.level.speed = M.speed = 0.0001; if (wait(10)) out.wide++;
        else { S.level.speed = V[7].speed; if (wait(8)) out.near = Math.max(out.near, gap() - side()); else out.wide++; }
      }
    }
    S.level = was; S.mode = 'endless'; T.fresh(0, -376, 'clear', 'day'); return out;
  });
  ok('full grown he gets you there too, wherever he comes from', r.tries >= 120 && r.never.length <= r.tries * 0.05 && !r.safe.length, `${r.tries} tries, ${r.never.length} places held out for 40 s from one side, ${r.safe.length} from every side`);
  ok('by reaching round it, no further than his arms are long', r.far < 2.65, `${f2(r.far)} m from his side at most`);
  ok('not in learn mode, and not while you move', r.held >= 8 && !r.learn && !r.moving && r.then >= r.held * 0.8, `held off ${r.held} times: ${r.learn} and ${r.moving}; then you stood still: ${r.then}`);
  ok('and on open ground his arms are no longer than they were', r.open >= 16 && !r.wide && r.near < 0.52, `${r.open} places, ${r.wide} wrong, ${f2(r.near)} m from his side`);
}

if (part('the secret')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, out = { looks: 0, seen: [], ready: 0, over: 0 };
    // All the way over the first lake and up to the lip, looking ahead and to both sides.
    for (const z of [0, -120, -200, -232, -262, -280, -290, -296]) for (const x of [-20, 0, 20]) {
      T.fresh(x, z, 'clear', 'day'); T.away(); T.step(1 / 60, true); W.refreshProps();
      out.looks++; out.ready = Math.max(out.ready, W.streets.plans().length);
      if (W.streets.mesh.visible && W.streets.stats.slabs) out.seen.push(`${x},${z}: ${W.streets.stats.slabs}`);
    }
    T.fresh(0, -360, 'clear', 'day'); T.step(1 / 60, true); out.over = W.streets.stats.slabs;
    return out;
  });
  ok('no sidewalk is drawn before you have been over the falls', r.looks === 24 && !r.seen.length && r.ready > 0 && r.over > 2, `${r.looks} looks, ${r.ready} blocks stand ready behind them, ${r.over} are drawn once you are there; ${r.seen.slice(0, 5).join('; ')}`);
}

if (part('twenty restarts')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, W = E.world, T = window.__T, R = E.engine.renderer, out = [];
    for (let i = 0; i < 21; i++) {
      T.fresh(0, i % 2 ? -760 : -376, 'clear', 'day'); T.step(1 / 60, i === 0 || i === 1 || i > 18);
      const s = W.streets; if (i > 0) out.push([R.info.memory.geometries, R.info.memory.textures, R.info.programs.length, s.plans().length + s.left(), T.chunks.length, W.colliders.length]);
    }
    T.fresh(0, 0, 'clear', 'day');
    return { out, forest: W.streets.plans().length, words: W.streets.mesh.visible };
  });
  const a = r.out[1], b = r.out[19];
  ok('leave nothing behind', [0, 1, 2, 3, 4].every((i) => a[i] === b[i]) && r.out.every((o) => o[3] === 64), `${a.join(' ')} then ${b.join(' ')}`);
  ok('and in the forest there is no sidewalk', r.forest === 0 && !r.words, `${r.forest}`);
}
await page.close();

/* ------------------------------------------------------------- the owner's thirteen */
if (part('the thirteen points')) {
  const helpers = () => {
    const E = window.__EMEEM__, S = E.state, W = E.world, T = window.__T, R = E.engine.renderer, gl = R.getContext(), THREE = E.ctx.THREE, slab = W.streets.mesh, mat = slab.material;
    T.grab = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { w, h, b }; };
    // (Three times: how soft a shadow is comes from the frame before, and the puddles show that one frame later still.)
    T.shot = () => { for (let i = 0; i < 3; i++) E.engine.render(); return T.grab(); };
    T.diff = (a, b, on) => { let t = 0, n = 0, m = 0; for (let i = 0; i < on.length; i++) { if (!on[i]) continue; const j = i * 4, d = (Math.abs(a.b[j] - b.b[j]) + Math.abs(a.b[j + 1] - b.b[j + 1]) + Math.abs(a.b[j + 2] - b.b[j + 2])) / 3; t += d; m++; if (d > 1.5) n++; } return { mean: m ? +(t / m).toFixed(2) : 0, share: m ? +(n / m * 100).toFixed(1) : 0, of: m }; };
    T.where = (a, b) => { const on = new Uint8Array(a.b.length / 4); for (let i = 0; i < on.length; i++) { const j = i * 4; on[i] = Math.abs(a.b[j] - b.b[j]) + Math.abs(a.b[j + 1] - b.b[j + 1]) + Math.abs(a.b[j + 2] - b.b[j + 2]) > 9 ? 1 : 0; } return on; };
    T.slab = () => { const a = T.shot(); slab.visible = false; const b = T.shot(); slab.visible = true; return { a, on: T.where(a, b) }; };
    /** The same moment with a few lines of somebody's shader changed. */
    T.cut = (m, cuts) => {
      // Its own words, without what engine/atmosphere.js hangs round them: hooked twice, that calls itself.
      const was = m[Object.getOwnPropertySymbols(m).find((k) => k.description === 'inner')], key = m.customProgramCacheKey; let gone = '';
      m.onBeforeCompile = function (s, r) { was.call(this, s, r); for (const [a, b] of cuts) { if (!s.fragmentShader.includes(a)) gone = a; s.fragmentShader = s.fragmentShader.split(a).join(b); } };
      m.customProgramCacheKey = () => 'cut ' + JSON.stringify(cuts); m.needsUpdate = true;
      const p = T.shot(); m.onBeforeCompile = was; m.customProgramCacheKey = key; m.needsUpdate = true;
      return gone ? { gone } : p;
    };
    T.swap = (values, f) => { const u = R.properties.get(mat).uniforms, was = {}; for (const k in values) { was[k] = u[k]; u[k] = { value: values[k] }; } const x = f(); for (const k in was) u[k] = was[k]; return x; };
    T.stand = (x, z, weather, time) => { T.fresh(x, z, weather, time); for (let i = 0; i < 40; i++) { T.away(); T.step(1 / 30); } T.away(); T.step(1 / 30, true); T.step(1 / 30, true); };
    return { THREE, slab: !!slab, hooked: !!mat.onBeforeCompile };
  };
  const p = await open('q=2&post=0', { width: 844, height: 390 });
  await p.evaluate(helpers);
  const r = await p.evaluate(() => {
    const E = window.__EMEEM__, W = E.world, T = window.__T, R = E.engine.renderer, THREE = E.ctx.THREE, slab = W.streets.mesh, mat = slab.material, r = {};
    const vs = (a, b, on) => (b.gone ? b : T.diff(a, b, on));
    const WALK = [8, -750];
    T.stand(...WALK, 'clear', 'day');
    const { a, on } = T.slab(), road = new Uint8Array(on.length); for (let i = 0; i < on.length * 0.62; i++) road[i] = on[i] ? 0 : 1;
    r.again = T.diff(a, T.shot(), on);
    r.noise = vs(a, T.cut(mat, [['float wide = noise2( p * 0.31 + 4.0 );', 'float wide = 0.5; n2 = 0.5;'], ['float tone = float( ( gPlan.y >> 11u ) & 3u );', 'float tone = 1.5;']]), on);
    r.relief = vs(a, T.cut(mat, [['gBump.z = sqrt( max( 1.0 - dot( gBump.xy, gBump.xy ), 0.04 ) );', 'gBump.z = sqrt( max( 1.0 - dot( gBump.xy, gBump.xy ), 0.04 ) ); if ( gWalk > 0 ) gBump = vec3( 0.0, 0.0, 1.0 );']]), on);
    r.crevice = vs(a, T.cut(mat, [['gO = 0.45 + 0.55 * smoothstep( 0.0, 0.55, high );', 'gO = gWalk > 0 ? 1.0 : 0.45 + 0.55 * smoothstep( 0.0, 0.55, high );']]), on);
    r.foot = vs(a, T.cut(mat, [['float ao = mix( 0.42, 1.0, smoothstep( 0.0, 0.20, d ) );', 'float ao = 1.0;']]), road);
    slab.receiveShadow = false; r.shade = T.diff(a, T.shot(), on); slab.receiveShadow = true;
    const g = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat); g.needsUpdate = true;
    r.sky = T.diff(a, T.swap({ skyPA: g, skyPB: g, tLightA: g, tLightB: g }, T.shot), on);
    // What a card held against each of them would say: no light, no mist, only the stuff itself.
    r.stuff = {};
    // (And nothing in front of it: a glass sweet or a lamp's light on the ground would be counted as its colour.)
    const gone = []; E.engine.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && o.visible && o.material !== mat) { gone.push(o); o.visible = false; } });
    for (const [name, w] of [['kerb', 1], ['brick', 2], ['stone', 3], ['road', 0]]) {
      const q = T.cut(mat, [['#include <fog_fragment>', `gl_FragColor.rgb = gWalk == ${w} ? sqrt( diffuseColor.rgb ) : vec3( 0.0 );`]]); if (q.gone) { r.stuff[name] = q; continue; }
      const l = [], sel = w ? on : road; for (let i = 0; i < sel.length * 0.45; i++) { if (!sel[i]) continue; const c = [0, 1, 2].map((k) => (q.b[i * 4 + k] / 255) ** 2), hi = Math.max(...c); if (hi > 0.002) l.push([hi, (hi - Math.min(...c)) / hi]); }
      const at = (k, f) => +(l.map((v) => v[k]).sort((x, y) => x - y)[Math.floor(l.length * f)] ?? -1).toFixed(3);
      r.stuff[name] = { n: l.length, dark: at(0, 0.05), mid: at(0, 0.5), light: at(0, 0.98), strong: at(1, 0.95) };
    }
    for (const o of gone) o.visible = true;
    { // How far the picture is from the same one made of nine times the pixels, as a share of what it changes by from pixel to pixel.
      const dpr = R.getPixelRatio(); R.setPixelRatio(dpr * 3); const big = T.shot(), t = new Float32Array(a.b.length); R.setPixelRatio(dpr); T.shot();
      for (let i = 0; i < big.b.length / 4; i++) { const q = (Math.floor(Math.floor(i / big.w) / 3) * a.w + Math.floor((i % big.w) / 3)) * 4; for (let k = 0; k < 3; k++) t[q + k] += big.b[i * 4 + k] / 9; }
      const torn = (x, sel) => { let e = 0, v = 0; for (let i = 0; i < sel.length - 1; i++) { if (!sel[i] || !sel[i + 1]) continue; const j = i * 4; for (let k = 0; k < 3; k++) { e += (x.b[j + k] - t[j + k]) ** 2; v += (t[j + 4 + k] - t[j + k]) ** 2; } } return v ? +Math.sqrt(e / v).toFixed(2) : 0; };
      r.torn = { walk: torn(a, on), road: torn(a, road) };
      // And whether it changes more from pixel to pixel than there is to be seen: that is what crawls.
      const loud = (sel) => { let x = 0, v = 0; for (let i = 0; i < sel.length - 1; i++) { if (!sel[i] || !sel[i + 1]) continue; const j = i * 4; for (let k = 0; k < 3; k++) { x += (a.b[j + 4 + k] - a.b[j + k]) ** 2; v += (t[j + 4 + k] - t[j + k]) ** 2; } } return v ? +Math.sqrt(x / v).toFixed(2) : 0; };
      r.loud = { walk: loud(on), road: loud(road) };
    }
    // Leaves with the sun in them: the next street tree, seen from a few steps before it.
    r.leaves = { n: 0 };
    for (const z0 of T.cities) { if (r.leaves.n) break; for (const x0 of [-32, 0, 32]) {
      T.fresh(x0, z0, 'clear', 'day'); let tree = null; for (const c of T.chunks) for (const it of c.items) if (!tree && it.p && it.p.shape === 'trunk' && it.z < z0 - 6 && it.z > z0 - 40 && Math.abs(it.x - x0) < 12) tree = it;
      if (!tree) continue;
      // (There on foot: where a run starts, nothing stands.)
      const P = E.state.player; P.pos.x = tree.x > x0 ? tree.x - 3 : tree.x + 3; P.pos.z = tree.z + 5; P.vel.set(0, 0, 0); for (let i = 0; i < 30; i++) { T.away(); T.step(1 / 30); } T.step(1 / 30, true); T.step(1 / 30, true);
      const mats = new Set(); E.engine.scene.traverse((o) => { if (o.isMesh && o.visible && o.material.customProgramCacheKey && /leaf/.test(o.material.customProgramCacheKey())) mats.add(o.material); });
      const x = T.shot(), all = new Uint8Array(x.b.length / 4).fill(1); T.leave = (it) => it.m && it.m[13] > 2.9 && it.r === 1.7; W.refreshProps(); const bare = T.shot(); T.leave = null; W.refreshProps(); const crown = T.where(x, bare);
      let best = { mean: 0 }; for (const m of mats) { const d = vs(x, T.cut(m, [['dye * ( thru * gThin * RECIPROCAL_PI )', 'dye * 0.0']]), crown); if (d.gone || d.mean > best.mean) best = d; }
      r.leaves = { n: mats.size, at: [tree.x, tree.z].map((v) => +v.toFixed(1)), crown: T.diff(x, bare, all), thru: best }; break; } }
    T.stand(...WALK, 'rain', 'day');
    { const m = T.slab();
      r.rough = vs(m.a, T.cut(mat, [['gR = t.b;', 'gR = gWalk > 0 ? 0.9 : t.b;']]), m.on);
      r.wet = T.diff(a, m.a, on);
      r.mirror = vs(m.a, T.cut(mat, [['vec4 mi = deep < 0.99 ? mirrorAt( vWPos, wn.xz * 0.10, 3.6 ) : vec4( 0.0 );', 'vec4 mi = vec4( 0.0 );']]), m.on); }
    T.stand(0, -352, 'clear', 'night');
    { const B = W.props.buildings.breath, x = T.shot(), all = new Uint8Array(x.b.length / 4).fill(1); r.halo = { lamps: B ? B.count.lamps : 0, d: { mean: 0, share: 0 } }; if (B) { B.mesh.visible = false; r.halo.d = T.diff(x, T.shot(), all); B.mesh.visible = true; } }
    r.broken = T.broken();
    return r;
  });
  await p.close();
  const say = (d) => (d.gone ? `the shader has no such line any more: ${d.gone}` : `${d.mean} of 255 on the average, ${d.share} % of ${d.of} pixels`);
  const missed = (d, mean = 0.25, share = 3) => !d.gone && d.mean >= mean && d.share >= share;
  ok('the same moment twice is the same picture', r.again.mean < 0.05, say(r.again));
  ok(' 1 noise: no two blocks and no two yards of brick alike', missed(r.noise), say(r.noise));
  ok(' 2 relief of the bricks and the setts', missed(r.relief), say(r.relief));
  ok(' 3 roughness by the texel, in the wet', missed(r.rough, 0.1, 1), say(r.rough)); ok(' 3 and the rain changes all of it', missed(r.wet, 2, 30), say(r.wet));
  ok(' 4 dark in the joints', missed(r.crevice, 0.15, 2), say(r.crevice)); ok(' 4 and at the foot of the kerb', missed(r.foot, 0.02, 0.3), say(r.foot));
  ok(' 5 the measured sky lights them', missed(r.sky, 1, 20), say(r.sky));
  ok(' 6 shadows fall on them', missed(r.shade, 0.25, 2), say(r.shade));
  ok(' 7 wet brick mirrors what stands over it', missed(r.mirror, 0.1, 1), say(r.mirror));
  ok(' 8 light comes through the leaves of a street tree', r.leaves.n > 0 && missed(r.leaves.thru, 0.25, 3), r.leaves.n ? `at ${r.leaves.at}: ${say(r.leaves.thru)}` : 'no street tree found');
  console.log('         9 none of its own, on purpose: nothing small may fly or lie about in the streets');
  ok('10 halos round its lamps by night', r.halo.lamps > 0 && r.halo.d.share > 0.1, `${r.halo.lamps} lamps; ${say(r.halo.d)}`);
  for (const k of ['kerb', 'brick', 'stone', 'road']) { const v = r.stuff[k]; ok(`11 ${k}: a colour such stuff can have`, !v.gone && v.n > 150 && v.light < 0.45 && v.mid > 0.02 && v.strong < 0.85, v.gone || `${v.n} pixels, darkest ${v.dark}, middle ${v.mid}, lightest ${v.light}, strongest ${v.strong}`); }
// A brick has more edges than gravel has, so it is never as like the large picture. What crawls is contrast that is not there.
  ok('12 its joints do not crawl', r.loud.walk > 0.8 && r.loud.walk <= 1.08 && r.torn.walk < 0.75, `from pixel to pixel ${r.loud.walk} times the contrast of a picture of nine times the pixels (the road ${r.loud.road}); off from it by ${r.torn.walk} of that contrast (the road ${r.torn.road})`);
  ok('and every shader was built', !r.broken.length, r.broken.join(' | '));

  const l = await open('q=2', { width: 844, height: 390 });
  await l.evaluate(helpers);
  const u = await l.evaluate(() => {
    const E = window.__EMEEM__, W = E.world, T = window.__T, R = E.engine.renderer, THREE = E.ctx.THREE, slab = W.streets.mesh, P = E.engine.lens && E.engine.lens.post, out = { up: !!(E.engine.lens && E.engine.lens.up && P) };
    if (!out.up) return out;
    T.stand(8, -750, 'clear', 'day');
    Object.assign(P.on, { ao: false, air: false, glow: false, grade: false, film: false, sharpen: false });
    const best = () => {
      const w = R.domElement.width, h = R.domElement.height, k = 2, t = new THREE.WebGLRenderTarget(w * k, h * k, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' }); t.isXRRenderTarget = true;
      const one = () => { R.setRenderTarget(t); R.render(E.engine.scene, E.engine.camera); const b = new Uint8Array(w * k * h * k * 4); R.readRenderTargetPixels(t, 0, 0, w * k, h * k, b); R.setRenderTarget(null); const o = new Float32Array(w * h * 4); for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) { const i = (y * w * k + x) * 4, j = (((y / k) | 0) * w + ((x / k) | 0)) * 4; for (let c = 0; c < 3; c++) o[j + c] += b[i + c] / (k * k); } return { w, h, b: o }; };
      const a = one(); slab.visible = false; const b = one(); slab.visible = true; t.dispose(); return { a, on: T.where(a, b) };
    };
    const like = (a, r) => { let e = 0, n = 0; for (let i = 0; i < r.on.length; i++) { if (!r.on[i]) continue; const j = i * 4, d = (a.b[j] - r.a.b[j]) * 0.299 + (a.b[j + 1] - r.a.b[j + 1]) * 0.587 + (a.b[j + 2] - r.a.b[j + 2]) * 0.114; e += d * d; n++; } return n ? +(10 * Math.log10(65025 / (e / n))).toFixed(1) : 0; };
    for (let i = 0; i < 12; i++) T.step(1 / 30, true);
    { const g = T.grab(); out.still = like(g, best()); }
    const z = E.state.player.pos.z; T.stick(0, 1); out.run = [];
    for (let k = 0; k < 3; k++) { for (let i = 0; i < 6; i++) { T.away(); T.step(1 / 30, true); } const g = T.grab(); out.run.push(like(g, best())); }
    T.stick(0, 0); out.went = z - E.state.player.pos.z;
    return out;
  });
  await l.close();
  const ran = u.run ? u.run.reduce((a, b) => a + b, 0) / u.run.length : 0;
  ok('13 upscaler: the sidewalk is as sharp running as standing still', u.up && u.went > 2 && ran > u.still - 3 && ran > 24, u.up ? `${ran.toFixed(1)} dB like the best picture there is after ${u.went.toFixed(1)} m, standing ${u.still} dB` : 'no upscaler on this page');
}

if (part('every level builds its shaders')) {
  for (const q of [0, 1, 2, 3, 4]) {
    const p = await open(`q=${q}`, { width: 420, height: 200 });
    const bad = await p.evaluate(() => { const T = window.__T, bad = []; for (const [w, t] of [['clear', 'day'], ['rain', 'night'], ['snow', 'dusk']]) { T.fresh(0, -376, w, t); for (let i = 0; i < 3; i++) T.step(1 / 30, true); bad.push(...T.broken()); } return [...new Set(bad)]; });
    ok(`at q=${q}, by day, in rain by night and in snow`, !bad.length, bad.join(' | '));
    await p.close();
  }
}

if (part('what it costs')) {
  for (const [w, h] of [[844, 390], [1280, 720]]) for (const q of [0, 1, 2]) {
    const p = await open(`q=${q}`, { width: w, height: h });
    const r = await p.evaluate(() => {
      const E = window.__EMEEM__, W = E.world, T = window.__T, out = [];
      const look = () => { W.refreshProps(); T.away(); T.step(1 / 60, true); return [E.engine.gpu.calls, E.engine.gpu.triangles]; };
      for (const [x, z] of [[0, -360], [0, -376], [32, -745]]) {
        T.fresh(x, z, 'clear', 'day'); for (let i = 0; i < 2; i++) T.step(1 / 60, true);
        const all = look();
        // The sweets come and go between two looks, so the comparison is made without them.
        E.emeems.group.visible = false;
        const on = look();
        // The same street without any of it: no slabs, no trees in squares, no boxes. Its lamps were there before.
        const leaves = new Set(); for (const c of T.chunks) for (const it of c.items) if (T.fence(it) && it.p.shape === 'trunk') leaves.add(`${Math.round(it.x)},${Math.round(it.z)}`);
        T.leave = (it) => T.fence(it) || (it.m && it.m[13] > 2.9 && it.r === 1.7);
        const own = W.streets.fill; W.streets.fill = () => { W.streets.mesh.visible = false; };
        const fill = W.streets.mesh; const was = Object.getOwnPropertyDescriptor(fill, 'visible'); Object.defineProperty(fill, 'visible', { get: () => false, set: () => {}, configurable: true });
        const off = look();
        Object.defineProperty(fill, 'visible', was); W.streets.fill = own; T.leave = null; E.emeems.group.visible = true;
        out.push({ all, on, off });
      }
      return out;
    });
    const calls = Math.max(...r.map((o) => o.all[0])), tris = Math.max(...r.map((o) => o.all[1])), dc = Math.max(...r.map((o) => o.on[0] - o.off[0])), dt = Math.max(...r.map((o) => o.on[1] - o.off[1]));
    ok(`${w}x${h} at q=${q}: no more than 6 calls and 25,000 triangles for all of it`, dc <= 6 && dt <= 25000, `${dc} calls, ${dt} triangles more`);
    ok(`${w}x${h} at q=${q}: the whole picture within its limits`, calls < 320 && tris < 400000, `${calls} calls, ${tris} triangles`);
    await p.close();
  }
}

ok('no errors on the page', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} of ${checks} FAILED:\n - ${fails.join('\n - ')}` : `\nall ${checks} passed`);
process.exit(fails.length ? 1 : 0);
