import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { lakeFrozen } from '../core/seasons.js';
import { lakeIndex, lakeCentreZ, boatSpot, BOATS_PER_LAKE, LAKE_HALF_Z, SHORE_WARP_MAX } from '../world/biome.js';
import { SKY } from '../engine/atmosphere.js';
import { buildSkate, buildHanging, buildLeft, createSkateMaterial } from './skateShape.js';

/**
 * entities/skates.js - SKATES, where there would be canoes.
 *
 * At a frozen lake a paddle stands in the snow at every mooring, and a pair hangs on
 * it by the laces. Run past and you have them on: index and middle finger, the two you
 * walk your hand with when you play at walking. core/glide.js is how they go. They come
 * off by themselves when the ice ends, and lie there in case you turn back.
 *
 * Also here, because blades do it: two fine lines cut into the ice behind you, and the
 * dust that flies when you turn hard. And one canoe that nobody pulled out in time.
 */
const S = CONFIG.ice.skate;
/** Points of one line: a good eighty metres of it, at four to the metre. */
const CUT = 340;
const STEP = 0.25;

/* ------------------------------------------------------------ the two lines */
function createCuts() {
  const N = CUT * 2;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 1, 0, 3, 1, 2]);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);      // from x, z to x, z
  const how = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);     // width and strength at both ends
  g.setAttribute('aAt', at);
  g.setAttribute('aHow', how);
  g.instanceCount = 0;
  const uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, uLit: { value: new THREE.Color(1, 1, 1) }, uHead: { value: 0 }, uPx: { value: 0.002 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'cuts', uniforms, transparent: true, depthWrite: false, fog: true,
    vertexShader: /* glsl */`
      attribute vec4 aAt, aHow;
      uniform float uHead, uPx;
      varying vec2 vCut;
      #include <fog_pars_vertex>
      void main() {
        vec2 a = aAt.xy, b = aAt.zw, d = b - a;
        float l = length( d );
        vec2 n = l > 1e-5 ? vec2( - d.y, d.x ) / l : vec2( 1.0, 0.0 );
        vec2 p = mix( a, b, position.x );
        vec2 h = mix( aHow.xy, aHow.zw, position.x );
        // Never finer than a pixel: thinner than that it gets fainter instead.
        float px = distance( vec3( p.x, 0.0, p.y ), cameraPosition ) * uPx;
        float w = max( h.x, px * 0.75 );
        // The oldest of them snow over before they go.
        float age = mod( uHead - float( gl_InstanceID ) + ${(CUT * 2).toFixed(1)}, ${(CUT * 2).toFixed(1)} ) / ${(CUT * 2).toFixed(1)};
        vCut = vec2( h.y * h.x / w * ( 1.0 - smoothstep( 0.72, 0.98, age ) ), position.y );
        p += n * position.y * w;
        vec4 mvPosition = viewMatrix * vec4( p.x, 0.018, p.y, 1.0 );
        gl_Position = l > 3.0 || l <= 1e-5 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vCut;
      uniform vec3 uLit;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4( vec3( 0.66, 0.74, 0.80 ) * uLit, vCut.x * ( 1.0 - vCut.y * vCut.y * 0.7 ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          gl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, length( vFogDir ) );
        #endif
      }`,
  }));
  mesh.name = 'wake cuts';               // "wake": nothing that lies flat is mirrored
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 0.6;
  let head = 0;
  const last = [{ x: 0, z: 0, w: 0, a: 0, on: false }, { x: 0, z: 0, w: 0, a: 0, on: false }];
  return {
    mesh, uniforms,
    /** Blade k is at (x, z): cut, if it has come far enough. */
    to(k, x, z, w, a) {
      const p = last[k];
      if (!p.on) { p.x = x; p.z = z; p.w = w; p.a = a; p.on = true; return; }
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < STEP) return;
      if (d < 2.5) {
        const i = head; head = (head + 1) % N;
        at.setXYZW(i, p.x, p.z, x, z); how.setXYZW(i, p.w, p.a, w, a);
        for (const q of [at, how]) { q.addUpdateRange(i * 4, 4); q.needsUpdate = true; }
        g.instanceCount = Math.max(g.instanceCount, i + 1);
        uniforms.uHead.value = head;
      }
      p.x = x; p.z = z; p.w = w; p.a = a;
    },
    up(k) { last[k].on = false; },
    clear() { head = 0; g.instanceCount = 0; last[0].on = last[1].on = false; at.clearUpdateRanges(); how.clearUpdateRanges(); },
    /** three keeps the list of what to send; it is empty again once it has been sent. */
    sent() { if (at.updateRanges.length > 64) { at.clearUpdateRanges(); how.clearUpdateRanges(); at.needsUpdate = how.needsUpdate = true; } },
  };
}

export function createSkates(ctx, hand) {
  const { state, bus } = ctx;
  const group = new THREE.Group();
  group.name = 'skates';
  const material = createSkateMaterial();
  const one = buildSkate();
  const hanging = buildHanging(one), left = buildLeft(one);

  // --- on your fingers
  const worn = [0, 1].map((k) => {
    const m = new THREE.Mesh(one, material);
    m.castShadow = true;
    m.visible = false;
    if (hand && hand.feet) hand.feet[k].add(m);
    return m;
  });

  // --- at the shore
  const wood = ctx.boats.parts;
  const spots = [];
  for (let i = 0; i < BOATS_PER_LAKE; i++) {
    const post = new THREE.Mesh(wood.paddle, wood.material);
    const pair = new THREE.Mesh(hanging, material);
    post.castShadow = pair.castShadow = true;
    post.visible = pair.visible = false;
    group.add(post, pair);
    spots.push({ post, pair, x: 0, z: 0, there: false });
  }
  // --- where you took them off
  const off = new THREE.Mesh(left, material);
  off.castShadow = true;
  off.visible = false;
  let offHold = false;
  group.add(off);

  // --- the canoe nobody pulled out, standing in the ice at the edge. See keepOff().
  const canoe = new THREE.Mesh(wood.hull, wood.material);
  canoe.castShadow = canoe.receiveShadow = true;
  canoe.visible = false;
  group.add(canoe);

  const cuts = createCuts();
  group.add(cuts.mesh);

  const _spot = { x: 0, z: 0 };
  const _v = new THREE.Vector3();
  let lake = -1;
  let on = false;            // wearing them
  let been = false;          // and been on the ice with them
  let dry = 0;               // seconds since there was ice under you
  let told = false;          // the one line, once
  let sway = 0;
  let dust = 0;
  let bite = 0;              // how hard the blades cut, eased: a scrape begins as a line

  function lay(n) {
    lake = n;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      boatSpot(n, i, _spot);
      s.x = _spot.x; s.z = _spot.z + 2.6;          // a stride up the beach from where a canoe would float
      s.there = true;
      s.post.position.set(s.x, 2.22, s.z);
      s.post.scale.setScalar(1.5);
      s.post.rotation.set(0.07, 0.5 + i, -0.10);
      s.pair.position.set(s.x - 0.02, 2.10, s.z + 0.10);
      s.pair.scale.setScalar(1.75);           // as big as they are on you, and then some: they are to be seen from the wood
      s.post.visible = s.pair.visible = true;
    }
    boatSpot(n, 1, _spot);
    canoe.position.set(_spot.x + 11, -0.10, _spot.z - 5.5);
    canoe.rotation.set(0.05, 1.05, 0.20, 'YXZ');
    canoe.visible = true;
  }
  function clearShore() {
    lake = -1;
    for (const s of spots) { s.there = false; s.post.visible = s.pair.visible = false; }
    canoe.visible = off.visible = false;
  }

  /** It is frozen in, so it is you that gives way: out to the side of it. */
  const LONG = 1.9, BROAD = 0.42;
  function keepOff(pos, vel, r, dt) {
    const dx = pos.x - canoe.position.x, dz = pos.z - canoe.position.z;
    if (pos.y > 0.55 || dx * dx + dz * dz > 9) return;
    const s = Math.sin(canoe.rotation.y), c = Math.cos(canoe.rotation.y);
    // Along its keel and across it.
    const a = Math.max(-LONG, Math.min(LONG, dx * s + dz * c));
    let nx = dx - a * s, nz = dz - a * c;
    const d = Math.hypot(nx, nz), least = BROAD * (1 - 0.5 * (a / LONG) ** 2) + r;
    if (d >= least || d < 1e-4) return;
    nx /= d; nz /= d;
    const into = vel.x * nx + vel.z * nz;
    // All of it at once for whoever runs into it; whoever comes down on it from above slides off.
    const push = Math.min(least - d, (3.5 + Math.max(0, -into)) * dt);
    pos.x += nx * push; pos.z += nz * push;
    if (into < 0) { vel.x -= nx * into; vel.z -= nz * into; }
  }

  function putOn() {
    on = true; been = false; dry = 0;
    bus.emit('skates', { first: !told });
    told = true;
  }
  /** They lie where you left them, and do not jump on again until you have been away. */
  function takeOff(leave) {
    on = false;
    cuts.up(0); cuts.up(1);
    if (!leave) return;
    const p = state.player;
    off.position.set(p.pos.x + Math.sin(p.yaw) * 0.9, 0.0, p.pos.z + Math.cos(p.yaw) * 0.9);
    off.rotation.y = p.yaw + 0.6;
    off.visible = true;
    offHold = true;
  }

  function update(dt) {
    const p = state.player;
    const n = lakeIndex(p.pos.z);
    const hard = n >= 0 && lakeFrozen(n, state.env) && Math.abs(p.pos.z - lakeCentreZ(n)) < CONFIG.world.fogFar + LAKE_HALF_Z + SHORE_WARP_MAX;
    if (hard && lake !== n) { clearShore(); lay(n); cuts.clear(); }
    else if (!hard && lake >= 0 && !on) { clearShore(); cuts.clear(); }

    sway += dt;
    for (const s of spots) if (s.there) s.pair.rotation.set(Math.sin(sway * 1.3 + s.x) * 0.05, 0.25, Math.sin(sway * 1.7 + s.z) * 0.07);

    const playing = state.phase === 'playing';
    // He is not kept off it: he strides over whatever is lower than his knee (monster.js), and he
    // knows nothing of a push from here. It would pin him to one side of it, and you to the other, safe for good.
    if (playing && canoe.visible && !p.car) keepOff(p.pos, p.vel, 0.42, dt);
    if (playing && !on && lake >= 0 && !p.car && !p.boat) {
      for (const s of spots) {
        if (!s.there || (p.pos.x - s.x) ** 2 + (p.pos.z - s.z) ** 2 > S.reach * S.reach) continue;
        s.there = false; s.pair.visible = false;
        putOn();
        break;
      }
      if (!on && off.visible) {
        const d = (p.pos.x - off.position.x) ** 2 + (p.pos.z - off.position.z) ** 2;
        if (offHold) offHold = d < 9;
        else if (d < S.reach * S.reach) { off.visible = false; putOn(); }
      }
    } else if (playing && on) {
      const ice = ctx.world.iceAt(p.pos.x, p.pos.z);
      if (ice > 0) { been = true; dry = 0; } else dry += dt;
      // Off when the ice has ended; and if you never got to it, after a while on land.
      if (p.car || p.boat || (ice <= 0 && p.grounded && dry > (been ? 0.3 : 5))) takeOff(true);
    }
    p.skates += Math.max(-dt / S.wear, Math.min(dt / S.wear, (on ? 1 : 0) - p.skates));
    const size = p.skates < 1 ? p.skates * (1 + 0.35 * Math.sin(p.skates * Math.PI)) : 1;      // a little too big for a moment
    for (const m of worn) { m.visible = p.skates > 0.01; m.scale.setScalar(Math.max(0.01, size)); }

    // --- what the blades leave
    cuts.mesh.visible = lake >= 0;
    if (!cuts.mesh.visible) return;
    const L = ctx.engine && ctx.engine.look;
    if (L) {
      const k = L.sunI * 0.68 / Math.PI * 0.9, a = L.sh[0];
      cuts.uniforms.uLit.value.setRGB(L.sun.r * k + a.x * 0.42, L.sun.g * k + a.y * 0.42, L.sun.b * k + a.z * 0.42);
    }
    const H = ctx.renderer ? ctx.renderer.domElement.height : 700;
    cuts.uniforms.uPx.value = 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / Math.max(200, H * 0.6);
    cuts.sent();
    const cutting = playing && on && p.skates > 0.6 && p.ice > 0.4 && p.grounded && hand && hand.feet;
    const v = Math.hypot(p.vel.x, p.vel.z);
    const hardTurn = Math.max(Math.abs(p.edge), p.stop);
    dust -= dt * (v * 0.9 + 2);
    bite += (hardTurn - bite) * (1 - Math.exp(-7 * dt));
    for (let k = 0; k < 2; k++) {
      const f = hand && hand.feet ? hand.feet[k] : null;
      if (!cutting || f.position.y > 0.012) { cuts.up(k); continue; }
      _v.copy(f.position).applyEuler(hand.group.rotation).add(hand.group.position);
      const x = _v.x, z = _v.z;
      cuts.to(k, x, z, 0.006 + 0.022 * bite * bite + 0.05 * p.stop * bite, 0.42 + 0.42 * bite);
      if (hardTurn > 0.45 && v > 3 && dust <= 0 && ctx.world.puff) {
        // Out to the side the turn throws it, low, and gone in a second.
        const side = p.stop > 0.3 ? 0 : -Math.sign(p.edge);
        const nx = -p.vel.z / v * side, nz = p.vel.x / v * side;
        for (let i = 0; i < 2; i++) {
          ctx.world.puff(x + (Math.random() - 0.5) * 0.2, 0.01, z + (Math.random() - 0.5) * 0.2,
            nx * (2.2 + 2.6 * Math.random()) + p.vel.x * (0.35 + 0.4 * p.stop), nz * (2.2 + 2.6 * Math.random()) + p.vel.z * (0.35 + 0.4 * p.stop),
            0.30 + 0.34 * Math.random() + 0.25 * p.stop, 0.45 + 0.4 * hardTurn);
        }
        if (k === 1) dust = 1;
      }
    }
  }

  // He sits down, and the ice flies from under him.
  bus.on('sat', (e) => {
    if (!ctx.world.puff) return;
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; ctx.world.puff(e.x + Math.cos(a) * 0.5, 0.02, e.z + Math.sin(a) * 0.5, Math.cos(a) * 3.2 + state.monster.vel.x * 0.5, Math.sin(a) * 3.2 + state.monster.vel.z * 0.5, 0.9, 0.8); }
  });

  function reset() {
    on = been = offHold = false;
    dry = 0;
    state.player.skates = 0;
    for (const m of worn) m.visible = false;
    clearShore();
    cuts.clear();
  }
  return { group, update, reset, debug: () => ({ on, lake, been, dry, canoe: canoe.visible ? { x: canoe.position.x, z: canoe.position.z, yaw: canoe.rotation.y } : null, spots: spots.map((s) => ({ x: s.x, z: s.z, there: s.there })), off: off.visible ? { x: off.position.x, z: off.position.z, hold: offHold } : null, cuts: cuts.mesh.geometry.instanceCount }) };
}
