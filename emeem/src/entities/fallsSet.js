// COORDINATOR, 1 January: the curtain, pool, mist, gorge and crash splash are being rebuilt by two
// others (scratchpad/gorge and scratchpad/pool). Leave this file as it is; the lake, the river up to
// the lip, the canoe, the wreck and the surf stay with the lake's builder. Say so in your report.
import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { createCliffMaterial, createScanMaterial } from '../world/props.js';

/**
 * entities/fallsSet.js - the scenery of the waterfall: the gorge, the water, the
 * pool, the spray, and the bank of cloud that hides what is beyond the lip.
 *
 * falls.js directs the shot; this file only builds what it is pointed at. The
 * camera lives inside the gorge looking back up at the lip, so everything here
 * is made to be seen from below and downstream.
 *
 * Axes: the lip is at z = 0. +Z is upstream, -Z is downstream, y = 0 is the
 * lake and y = -DROP is the pool.
 */

const NOISE = /* glsl */`
float vh( vec3 p ) { p = fract( p * 0.3183099 + vec3( 0.11, 0.17, 0.13 ) ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float vn( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( vh( i ), vh( i + vec3( 1, 0, 0 ) ), f.x ), mix( vh( i + vec3( 0, 1, 0 ) ), vh( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( vh( i + vec3( 0, 0, 1 ) ), vh( i + vec3( 1, 0, 1 ) ), f.x ), mix( vh( i + vec3( 0, 1, 1 ) ), vh( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}`;

/* -------------------------------------------------- noise on the CPU side */
const hash = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
function vnoise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let f = x - i;
  let g = y - j;
  f = f * f * (3 - 2 * f);
  g = g * g * (3 - 2 * g);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * f;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * f;
  return a + (b - a) * g;
}
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1 + 9, y * 2.1 + 5) * 0.28 + vnoise(x * 4.3 + 3, y * 4.3 + 7) * 0.22;

/**
 * @param {object} ctx
 * @param {{DROP:number, FALL_HALF:number}} dim
 */
export function createFallsSet(ctx, { DROP, FALL_HALF }) {
  const { assets } = ctx;
  const props = ctx.world.props;
  const group = new THREE.Group();
  const uT = { value: 0 };
  const uLight = { value: 1 };
  /** How thick the spray hangs. Standing in it, as the camera does at the end, it is a white wall. */
  const uMist = { value: 1 };

  /* ------------------------------------------------------------ the gorge */
  // The wall in plan: down one side, round the back behind the water, and up the
  // other. `s` runs along it in metres.
  const HALF = 21;
  const BACK = 11;            // how far the head of the gorge curves back
  const MOUTH = -88;
  const side = -MOUTH - BACK;
  const arc = 0.5 * Math.PI * (HALF + BACK) * 1.02;
  const LEN = side * 2 + arc;
  function plan(s, o) {
    if (s < side) { o.x = HALF; o.z = MOUTH + s; o.nx = -1; o.nz = 0; } else if (s < side + arc) {
      const a = ((s - side) / arc) * Math.PI;
      o.x = HALF * Math.cos(a);
      o.z = -BACK + (BACK + 2.6) * Math.sin(a);
      const nx = -Math.cos(a) / HALF;
      const nz = -Math.sin(a) / (BACK + 2.6);
      const l = Math.hypot(nx, nz);
      o.nx = nx / l;
      o.nz = nz / l;
    } else { o.x = -HALF; o.z = -BACK - (s - side - arc); o.nx = 1; o.nz = 0; }
    return o;
  }
  const U = 170;
  const V = 52;
  const RIM = 8;
  const P = [];
  const C = [];
  const I = [];
  const o = {};
  for (let j = 0; j <= V; j++) {
    for (let i = 0; i <= U; i++) {
      const s = (i / U) * LEN;
      plan(s, o);
      let y;
      let out;                                  // metres out from the plan line, into the gorge
      const mid = Math.abs(o.x) < 13 && o.z > -6 ? 1 - Math.abs(o.x) / 13 : 0;
      if (j < RIM) {
        // Back from the edge: the top of the plateau, rolling a little.
        const back = Math.pow((RIM - j) / RIM, 1.6) * 34;
        y = 0.1 + (1 - mid) * (fbm(s * 0.09, back * 0.16) * 1.9 - 0.6) * Math.min(1, back / 4 + 0.25);
        out = -back - (fbm(s * 0.11, 3.0) - 0.5) * 3.4;
      } else {
        const v = (j - RIM) / (V - RIM);
        y = -v * (DROP + 3);
        // Beds of harder and softer rock: the hard ones stand out as ledges.
        const bed = y * 0.21 + (fbm(s * 0.035, 1.7) - 0.5) * 3.2;
        const f = bed - Math.floor(bed);
        const ledge = (f < 0.72 ? f / 0.72 : 1 - (f - 0.72) / 0.28) * (0.8 + 1.5 * hash(Math.floor(bed), 4));
        const crag = (fbm(s * 0.13, y * 0.07) - 0.5) * 6.2 + (fbm(s * 0.55 + 20, y * 0.42) - 0.5) * 2.1;
        const cleft = Math.pow(1 - Math.abs(fbm(s * 0.17 + 40, y * 0.018) * 2 - 1), 7) * -3.6;
        out = (ledge + crag + cleft) * (1 - mid * 0.72) - (fbm(s * 0.11, 3.0) - 0.5) * 3.4 * (1 - Math.min(1, v * 5));
        // Fallen rock piles against the foot of the wall.
        out += Math.pow(Math.max(0, (v - 0.84) / 0.16), 1.6) * (3.4 + 3 * fbm(s * 0.2, 8)) * (1 - mid * 0.8);
        y += (fbm(s * 0.31, y * 0.27 + 11) - 0.5) * 0.9;
      }
      P.push(o.x + o.nx * out, y, o.z + o.nz * out);
      // r: how wet (darker, near the water). g: how deep in the gorge. b: spare.
      const wet = Math.max(0, 1 - Math.max(0, Math.abs(o.x) - FALL_HALF) / 7) * (o.z > -9 ? 1 : 0) * (j < RIM ? 0 : 1);
      C.push(wet, Math.max(0, -y / DROP), 0);
    }
  }
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < U; i++) {
      const a = j * (U + 1) + i;
      const b = a + U + 1;
      I.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const gorge = new THREE.BufferGeometry();
  gorge.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  gorge.setAttribute('aWet', new THREE.Float32BufferAttribute(C, 3));
  gorge.setIndex(I);
  gorge.computeVertexNormals();
  const cliff = createCliffMaterial(assets);
  const rock = new THREE.Mesh(gorge, cliff);
  rock.name = 'falls-rock';
  group.add(rock);

  /* --------------------------------------------- boulders, trees, scrub */
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  let seed = 77;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  function scatter(geo, mat, list) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => mesh.setMatrixAt(i, m4.compose(v3.set(it[0], it[1], it[2]), q.setFromEuler(e.set(it[6] || 0, it[7] || 0, it[8] || 0)), s3.set(it[3], it[4], it[5]))));
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }
  const scanB = createScanMaterial(assets, 'rockB', 0.72);
  const scanA = createScanMaterial(assets, 'rockA', 0.62);
  const stones = { rockB08: [], rockB12: [], rockA4: [], rockA1: [] };
  const names = Object.keys(stones);
  // Clustered where the water would have put them, and along both banks.
  const drop = [[-6.2, -5.5, 2.3], [4.4, -9.5, 2.9], [8.8, -4.2, 2.0], [-8.6, -17.5, 1.9], [-10.5, -11, 2.6], [11.8, -14, 3.1], [-13.5, -21, 3.4], [6.5, -21, 1.5], [14.5, -27, 3.8], [-9, -31, 2.0], [-15.5, -39, 3.0], [15, -44, 2.7]];
  for (let i = 0; i < 16; i++) drop.push([(i % 2 ? 1 : -1) * (13 + rnd() * 5), -6 - rnd() * 60, 1.0 + rnd() * 2.6]);
  drop.forEach(([x, z, r], i) => stones[names[i % 4]].push([x, -DROP - r * 0.32, z, r, r * (1.0 + rnd() * 0.5), r * (0.75 + rnd() * 0.4), 0, rnd() * 6.3, 0]));
  for (const n of names) scatter(props.info[n].lods[0], n.startsWith('rockB') ? scanB : scanA, stones[n]);

  // Conifers crowd the rim: they are what tells you how big the rest of it is.
  for (const kind of ['fir_a', 'pine_a', 'fir_c']) {
    const K = props.CROWNS[kind];
    const crowns = [];
    const trunks = [];
    for (let i = 0; i < 26; i++) {
      const s = rnd() * LEN;
      plan(s, o);
      const back = 2.2 + rnd() * rnd() * 24;
      const x = o.x - o.nx * back;
      const z = o.z - o.nz * back;
      if (z > -3 && Math.abs(x) < 13) continue;           // the river comes through here
      const h = 12 + rnd() * 9;
      const k = h / K.top;
      const y = -0.3;
      const yaw = rnd() * 6.3;
      crowns.push([x, y + K.y0 * k, z, K.R * k, (K.top - K.y0) * k, K.R * k, 0, yaw, 0]);
      trunks.push([x, y, z, 0.026 * h, h * 0.94, 0.026 * h, 0, yaw, 0]);
    }
    scatter(props.kinds[`tree_${kind}`].near.mesh.geometry, props.materials[`tree_${kind}`], crowns);
    scatter(props.kinds[`trunk_${K.bark}`].far.mesh.geometry, props.materials[`bark_${K.bark}`], trunks);
  }
  // Scrub that has got a hold on the ledges.
  const leaf = createScanMaterial(assets, 'shrub', 0.9, true);
  const scrub = [];
  const pos = gorge.attributes.position;
  const nor = gorge.attributes.normal;
  for (let i = 0; i < pos.count && scrub.length < 90; i++) {
    if (nor.getY(i) < 0.42 || pos.getY(i) > -1.5 || pos.getY(i) < -DROP + 2 || rnd() > 0.30) continue;
    if (Math.abs(pos.getX(i)) < FALL_HALF + 2 && pos.getZ(i) > -8) continue;
    const k = 0.7 + rnd() * 1.1;
    scrub.push([pos.getX(i), pos.getY(i) - 0.15, pos.getZ(i), k, k, k, 0, rnd() * 6.3, 0]);
  }
  if (scrub.length) scatter(props.info.shrub_b.lods[1], leaf, scrub);

  /* ------------------------------------------------------------ the water */
  // It comes to the edge as a smooth green tongue, folds over, and tears.
  const sheets = [];
  const fallVS = /* glsl */`
    varying vec2 vUv2; varying float vDown; varying vec3 vW2;
    #include <fog_pars_vertex>
    void main() {
      vUv2 = uv; vDown = max( 0.0, - position.y );
      vec4 w = modelMatrix * vec4( position, 1.0 ); vW2 = w.xyz;
      vec4 mvPosition = viewMatrix * w;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const fallFS = /* glsl */`
    varying vec2 vUv2; varying float vDown; varying vec3 vW2;
    uniform float uT; uniform float uLight; uniform float uSeed; uniform float uThin; uniform float uHalf; uniform float uBack;
    #include <fog_pars_fragment>
    ${NOISE}
    void main() {
      float x = ( vUv2.x - 0.5 ) * 2.0 * uHalf;
      float d = vUv2.y;                                   // metres along the flow
      // Water speeds up as it drops, so the threads stretch.
      float fl = pow( d + 1.0, 0.72 ) * 1.9;
      float a = vn( vec3( x * 0.55 + uSeed, fl * 0.34 - uT * 1.9, uSeed ) );
      float b = vn( vec3( x * 1.9 + uSeed * 3.0, fl * 0.62 - uT * 3.1, uSeed + 4.0 ) );
      float c = vn( vec3( x * 6.5, fl * 1.25 - uT * 5.2, uSeed + 9.0 ) );
      float g = vn( vec3( x * 17.0, fl * 1.9 - uT * 7.5, uSeed + 2.0 ) );
      float n = a * 0.38 + b * 0.28 + c * 0.20 + g * 0.14;
      float torn = smoothstep( 1.0, 16.0, vDown );
      float ex = abs( x ) / uHalf + ( a - 0.5 ) * 0.34 * torn + ( c - 0.5 ) * 0.12;
      float edge = 1.0 - smoothstep( 0.70, 0.98, ex );
      float body = mix( 0.97, smoothstep( uThin, uThin + 0.26, n ), torn );
      float white = smoothstep( 0.36, 0.62, n + torn * 0.10 );
      vec3 deep = vec3( 0.16, 0.30, 0.31 );
      vec3 col = mix( mix( deep, vec3( 0.50, 0.62, 0.66 ), torn ), vec3( 0.93, 0.965, 0.98 ), white * mix( 0.35, 1.0, torn ) );
      col *= 0.80 + 0.34 * b;
      col *= uLight;
      float alpha = edge * body * mix( 0.92, 0.80, torn );
      if ( uBack > 0.5 && alpha < 0.30 ) discard;
      gl_FragColor = vec4( col, alpha );
      #include <fog_fragment>
    }`;
  for (const [half, z, seedN, thin] of [[FALL_HALF, 0.95, 1.7, 0.20], [FALL_HALF - 1.0, 0.45, 5.3, 0.36], [FALL_HALF - 2.4, 0.05, 11.9, 0.47]]) {
    const pts = [];
    // Along the flow: a few metres of river, a rounded lip, and the long drop.
    for (let i = 0; i <= 6; i++) pts.push([12 - i * 1.9, 0.22]);
    for (let i = 1; i <= 7; i++) { const t = (i / 7) * Math.PI * 0.5; pts.push([0.6 - Math.sin(t) * 0.6, 0.22 - (1 - Math.cos(t)) * 0.9]); }
    for (let i = 1; i <= 26; i++) pts.push([-0.10 * Math.sqrt(i), -0.68 - (i / 26) * (DROP - 0.2)]);
    const VP = [];
    const VU = [];
    const VI = [];
    let run = 0;
    pts.forEach(([pz, py], j) => {
      if (j) run += Math.hypot(pz - pts[j - 1][0], py - pts[j - 1][1]);
      const spread = 1 + Math.max(0, -py) * 0.0045;
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        VP.push((u - 0.5) * 2 * half * spread, py, pz + z);
        VU.push(u, run);
      }
    });
    for (let j = 0; j < pts.length - 1; j++) for (let i = 0; i < 10; i++) { const k = j * 11 + i; VI.push(k, k + 1, k + 11, k + 11, k + 1, k + 12); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(VP, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(VU, 2));
    g.setIndex(VI);
    const m = new THREE.ShaderMaterial({
      name: 'falls-water',
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, uT, uLight, uSeed: { value: seedN }, uThin: { value: thin }, uHalf: { value: half }, uBack: { value: sheets.length ? 0 : 1 } },
      // The one at the back is in the depth picture. Otherwise the lens takes the
      // ledges behind the water for what is there, and shades them onto it in bars.
      vertexShader: fallVS, fragmentShader: fallFS, transparent: true, depthWrite: !sheets.length, side: THREE.DoubleSide, fog: true, toneMapped: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 2 + sheets.length;
    mesh.frustumCulled = false;
    group.add(mesh);
    sheets.push(mesh);
  }

  /* ------------------------------------------------------------- the pool */
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 16, -MOUTH + 16).rotateX(-Math.PI / 2).translate(0, -DROP, MOUTH / 2 + 4), new THREE.ShaderMaterial({
    name: 'falls-pool',
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, uT, uLight, tN: { value: assets.tex.waterN } },
    vertexShader: /* glsl */`
      varying vec3 vW2; varying vec3 vL2;
      #include <fog_pars_vertex>
      void main() { vL2 = position; vec4 w = modelMatrix * vec4( position, 1.0 ); vW2 = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW2; varying vec3 vL2;
      uniform sampler2D tN; uniform float uT; uniform float uLight;
      #include <fog_pars_fragment>
      ${NOISE}
      void main() {
        vec3 v = normalize( cameraPosition - vW2 );
        float d = length( vec2( vL2.x * 0.72, vL2.z - 0.5 ) );
        vec2 out2 = normalize( vec2( vL2.x, vL2.z - 0.5 ) + 0.001 );
        vec2 p = vL2.xz;
        // Everything runs away from the foot of the fall, and downstream.
        vec2 run = out2 * uT * 1.1 * exp( - d * 0.05 ) + vec2( 0.0, - uT * 0.55 );
        vec2 n = texture2D( tN, ( p - run ) * 0.11 ).xy + texture2D( tN, ( p.yx + run.yx * 0.6 ) * 0.27 ).xy - 1.1;
        float rough = mix( 0.22, 0.75, exp( - d * 0.075 ) );
        vec3 nw = normalize( vec3( - n.x * rough, 1.0, - n.y * rough ) );
        float fr = 0.03 + 0.97 * pow( 1.0 - max( dot( nw, v ), 0.0 ), 5.0 );
        vec3 rd = reflect( - v, nw ); rd.y = abs( rd.y ) + 0.02; rd = normalize( rd );
        // Down here most of what the water mirrors is rock.
        vec3 mirror = mix( vec3( 0.16, 0.15, 0.13 ) * uLight, skyAt( rd, 2.0 ), smoothstep( 0.35, 0.78, rd.y ) );
        vec3 body = mix( vec3( 0.10, 0.27, 0.27 ), vec3( 0.045, 0.135, 0.145 ), smoothstep( 4.0, 34.0, d ) ) * uLight;
        vec3 col = mix( body, mirror, clamp( fr, 0.0, 0.9 ) );
        vec2 q = p - run * 1.4;
        float lace = vn( vec3( q * 0.9, uT * 0.35 ) ) * 0.55 + vn( vec3( q * 2.7, uT * 0.6 ) ) * 0.45;
        float boil = exp( - max( 0.0, d - 4.5 ) * 0.17 );
        float foam = smoothstep( 0.66 - boil * 0.62, 0.86 - boil * 0.45, lace );
        foam = max( foam, smoothstep( 0.62, 0.72, vn( vec3( q.x * 0.55, q.y * 0.16, uT * 0.12 ) ) * 0.6 + lace * 0.4 ) * 0.5 * smoothstep( 70.0, 10.0, d ) );
        col = mix( col, vec3( 0.88, 0.93, 0.94 ) * uLight, clamp( foam, 0.0, 1.0 ) * 0.92 );
        gl_FragColor = vec4( col, 1.0 );
        #include <fog_fragment>
      }`,
    fog: true, toneMapped: false,
  }));
  pool.name = 'falls-pool';
  pool.frustumCulled = false;
  group.add(pool);

  /* ------------------------------------------------------------ the spray */
  const N = 54;
  const sprayGeo = new THREE.InstancedBufferGeometry();
  const card = new THREE.PlaneGeometry(1, 1);
  sprayGeo.index = card.index;
  sprayGeo.setAttribute('position', card.attributes.position);
  const at = new Float32Array(N * 4);
  const ex = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const up = i < 34 ? 0 : 1;
    // Most of it boils off the foot; the rest hangs beside the curtain.
    at[i * 4] = up ? (rnd() < 0.5 ? -1 : 1) * (FALL_HALF * (0.7 + rnd() * 0.5)) : (rnd() - 0.5) * 26;
    at[i * 4 + 1] = up ? -DROP + 8 + rnd() * 30 : -DROP + 0.5 + rnd() * 5;
    at[i * 4 + 2] = up ? -0.5 - rnd() * 2 : -1 - rnd() * 14;
    at[i * 4 + 3] = up ? 4 + rnd() * 5 : 7 + rnd() * 9;
    ex[i * 2] = rnd();
    ex[i * 2 + 1] = up ? 0.10 : 0.20;
  }
  sprayGeo.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  sprayGeo.setAttribute('aEx', new THREE.InstancedBufferAttribute(ex, 2));
  sprayGeo.instanceCount = N;
  const mist = new THREE.Mesh(sprayGeo, new THREE.ShaderMaterial({
    name: 'falls-mist',
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, uT, uLight, uMist },
    vertexShader: /* glsl */`
      attribute vec4 aAt; attribute vec2 aEx; uniform float uT; uniform float uMist;
      varying vec2 vC; varying float vA; varying float vS;
      #include <fog_pars_vertex>
      void main() {
        float life = fract( aEx.x + uT * 0.10 );
        vec3 c = aAt.xyz + vec3( ( aEx.x - 0.5 ) * 6.0 * life, life * 7.0, - life * 5.0 );
        vec4 mvPosition = viewMatrix * ( modelMatrix * vec4( c, 1.0 ) );
        mvPosition.xy += position.xy * aAt.w * ( 0.7 + life * 0.9 );
        vC = position.xy * 2.0; vS = aEx.x * 40.0;
        vA = uMist * aEx.y * smoothstep( 0.0, 0.2, life ) * ( 1.0 - smoothstep( 0.55, 1.0, life ) );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying float vA; varying float vS; uniform float uT; uniform float uLight;
      ${NOISE}
      void main() {
        float r = 1.0 - length( vC ); if ( r <= 0.0 ) discard;
        float n = vn( vec3( vC * 1.8 + vS, uT * 0.4 + vS ) ) * 0.6 + vn( vec3( vC * 4.5 - vS, uT * 0.6 ) ) * 0.4;
        gl_FragColor = vec4( vec3( 0.93, 0.965, 0.98 ) * uLight, vA * smoothstep( 0.0, 0.7, r ) * smoothstep( 0.18, 0.75, n + r * 0.25 ) );
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  }));
  mist.name = 'falls-mist';
  mist.renderOrder = 8;
  mist.frustumCulled = false;
  group.add(mist);

  const splash = createSplash(uLight);
  group.add(splash.mesh);

  group.traverse((x) => { if (x.isMesh) { x.castShadow = false; x.receiveShadow = false; } });
  return { group, uT, uLight, uMist, splash };
}

/**
 * Somebody hitting the pool: a crown thrown outward, a column up the middle, and
 * drops that go higher than either. Cards, like the spray, each on a throw of its
 * own, so the whole of it is one draw and a clock.
 */
function createSplash(uLight) {
  const N = 190;
  let seed = 4021;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  const g = new THREE.InstancedBufferGeometry();
  const card = new THREE.PlaneGeometry(1, 1);
  g.index = card.index;
  g.setAttribute('position', card.attributes.position);
  const v = new Float32Array(N * 4);
  const k = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = rnd() * Math.PI * 2;
    const sort = i < 84 ? 0 : i < 130 ? 1 : 2;            // crown, column, drops
    const out = sort === 0 ? 3.4 + rnd() * 2.4 : sort === 1 ? rnd() * 1.1 : 1.5 + rnd() * 5.0;
    v[i * 4] = Math.cos(a) * out;
    v[i * 4 + 1] = sort === 0 ? 3.4 + rnd() * 3.4 : sort === 1 ? 5.0 + rnd() * 6.5 : 5.5 + rnd() * 7.5;
    v[i * 4 + 2] = Math.sin(a) * out;
    v[i * 4 + 3] = sort === 0 ? 1.2 + rnd() * 1.5 : sort === 1 ? 1.1 + rnd() * 1.4 : 0.05 + rnd() * 0.10;
    k[i * 3] = rnd();
    k[i * 3 + 1] = sort === 2 ? 1 : 0;
    k[i * 3 + 2] = sort === 1 ? rnd() * 0.22 : rnd() * 0.05;
  }
  g.setAttribute('aV', new THREE.InstancedBufferAttribute(v, 4));
  g.setAttribute('aK', new THREE.InstancedBufferAttribute(k, 3));
  g.instanceCount = N;
  const uHit = { value: new THREE.Vector4(0, 0, 0, -1) };  // where, and seconds since
  const uBig = { value: 1 };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'falls-splash',
    uniforms: { uHit, uBig, uLight },
    vertexShader: /* glsl */`
      attribute vec4 aV; attribute vec3 aK; uniform vec4 uHit; uniform float uBig;
      varying vec2 vC; varying float vA; varying float vS; varying float vD; varying vec2 vGo;
      void main() {
        float t = uHit.w - aK.z;
        float life = clamp( t / ( 1.1 + aK.x * 0.9 ), 0.0, 1.0 );
        vec3 c = uHit.xyz + aV.xyz * uBig * t + vec3( 0.0, - 5.2 * t * t, 0.0 );
        c.y = max( c.y, uHit.y + 0.05 );
        vec4 mv = viewMatrix * ( modelMatrix * vec4( c, 1.0 ) );
        float s = aV.w * uBig * ( aK.y > 0.5 ? 1.0 : 0.45 + life * 1.5 );
        // Which way it is going across the picture: thrown water is drawn out along its path.
        vec2 go = ( viewMatrix * vec4( aV.xyz * uBig + vec3( 0.0, - 10.4 * t, 0.0 ), 0.0 ) ).xy;
        vGo = go / max( length( go ), 0.001 );
        // And a single drop, at this speed, is a short bright line.
        vec2 streak = vec2( - vGo.y, vGo.x ) * position.x * 0.55 + vGo * position.y * 2.1;
        mv.xy += mix( position.xy, streak, aK.y ) * s;
        vC = position.xy * 2.0; vS = aK.x * 37.0; vD = aK.y;
        vA = t <= 0.0 ? 0.0 : ( 1.0 - smoothstep( 0.45, 1.0, life ) ) * smoothstep( 0.0, 0.04, t );
        gl_Position = vA <= 0.0 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying float vA; varying float vS; varying float vD; varying vec2 vGo; uniform float uLight; uniform vec4 uHit;
      ${NOISE}
      void main() {
        float r = 1.0 - length( vC ); if ( r <= 0.0 ) discard;
        vec2 q = vec2( dot( vC, vGo ) * 1.5, dot( vC, vec2( - vGo.y, vGo.x ) ) * 4.2 );
        float n = vn( vec3( q * 1.5 + vS, uHit.w * 1.6 + vS ) ) * 0.40 + vn( vec3( q * 4.2 - vS, uHit.w * 2.2 ) ) * 0.34 + vn( vec3( q * 11.0 + vS, 3.0 ) ) * 0.26;
        float soft = smoothstep( 0.0, 0.55, r ) * smoothstep( 0.42, 0.72, n + r * 0.30 ) * 0.88;
        float a = vA * mix( soft, smoothstep( 0.0, 0.5, r ) * 0.7, vD );
        n = mix( n, 0.55 + 0.3 * vC.y, vD );                // a drop is clear: lit from above, and no more to it
        gl_FragColor = vec4( mix( vec3( 0.80, 0.86, 0.88 ), vec3( 1.0, 1.0, 1.0 ), smoothstep( 0.35, 0.62, n ) ) * uLight, a );
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  }));
  mesh.name = 'falls-splash';
  mesh.renderOrder = 9;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh,
    /** In the set's own space. `big` is 1 for a boat. */
    hit(x, y, z, big) { uHit.value.set(x, y, z, 0); uBig.value = big; mesh.visible = true; },
    run(dt) { if (mesh.visible) { uHit.value.w += dt; if (uHit.value.w > 2.4) mesh.visible = false; } },
    off() { mesh.visible = false; uHit.value.w = -1; },
  };
}

/**
 * THE WAVE THAT LEFT YOU HERE, going out again. A sheet of water and lace sliding
 * back past you toward the sea, which is behind the camera, and the dark wet sand
 * it uncovers, which takes its time drying.
 */
export function createWash(tex) {
  const W = 30, L = 17;
  const u = { uT: { value: 0 }, tN: { value: tex.waterN }, uLight: { value: 1 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, L).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    name: 'falls-wash',
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, ...u },
    vertexShader: /* glsl */`
      varying vec2 vP; varying vec3 vW2;
      #include <fog_pars_vertex>
      void main() { vP = position.xz; vec4 w = modelMatrix * vec4( position, 1.0 ); vW2 = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vP; varying vec3 vW2; uniform float uT; uniform float uLight; uniform sampler2D tN;
      #include <fog_pars_fragment>
      ${NOISE}
      void main() {
        // How far up the beach it reached, and where its edge has got back to.
        float line = - 6.6 + sin( vP.x * 0.31 + 1.0 ) * 0.7 + ( vn( vec3( vP.x * 0.42, 1.0, 3.0 ) ) - 0.5 ) * 2.6;
        float side = 1.0 - smoothstep( 9.0, 14.5, abs( vP.x ) + ( vn( vec3( vP * 0.5, 8.0 ) ) - 0.5 ) * 3.0 );
        float wet = smoothstep( line - 0.10, line + 0.55, vP.y ) * side;
        float back = line + 0.25 + uT * uT * 2.6 + uT * 1.2;
        float in2 = smoothstep( back - 0.05, back + 0.25, vP.y ) * side;
        vec3 v = normalize( cameraPosition - vW2 );
        vec2 n = texture2D( tN, vP * 0.14 + vec2( 0.0, uT * 0.22 ) ).xy + texture2D( tN, vP.yx * 0.31 - vec2( uT * 0.16, 0.0 ) ).xy - 1.0;
        vec3 nw = normalize( vec3( n.x * 0.22, 1.0, n.y * 0.22 ) );
        float fr = 0.03 + 0.97 * pow( 1.0 - max( dot( nw, v ), 0.0 ), 5.0 );
        vec3 sky = skyAt( reflect( - v, nw ), 2.0 );
        vec2 q = vec2( vP.x, vP.y - uT * uT * 2.0 );
        // Foam goes out as threads round the holes where bubbles were, and closes up
        // into a white line only along the edge of the water.
        vec2 warp = vec2( vn( vec3( q * 0.9, 2.0 ) ), vn( vec3( q * 0.9, 7.0 ) ) ) * 1.6;
        float c1 = abs( vn( vec3( q * 2.3 + warp, 2.0 + uT * 0.2 ) ) * 2.0 - 1.0 );
        float c2 = abs( vn( vec3( q * 5.6 + warp * 2.0, 5.0 ) ) * 2.0 - 1.0 );
        float patchy = smoothstep( 0.30, 0.68, vn( vec3( q * 0.55, 9.0 ) ) );
        float foam = max( 1.0 - smoothstep( 0.03, 0.17, c1 ), ( 1.0 - smoothstep( 0.03, 0.20, c2 ) ) * 0.7 ) * patchy * 0.85;
        float rim = vP.y - back;
        foam = max( foam, ( 1.0 - smoothstep( 0.0, 0.55, rim ) ) * ( 1.0 - 0.6 * smoothstep( 0.35, 0.8, c2 ) ) );
        vec3 sea = mix( vec3( 0.16, 0.25, 0.24 ) * uLight, sky, clamp( fr + 0.10, 0.0, 0.85 ) );
        sea = mix( sea, vec3( 0.90, 0.94, 0.94 ) * uLight, foam );
        // Wet sand is darker sand with a shine on it, and it dries from the top down.
        float dry = smoothstep( 3.0, 15.0, uT + ( vP.y - line ) * - 0.35 );
        vec3 damp = mix( vec3( 0.16, 0.125, 0.085 ) * uLight, sky, clamp( fr * 0.8, 0.0, 0.6 ) );
        float a = wet * 0.50 * ( 1.0 - dry );
        vec3 col = mix( damp, sea, in2 );
        a = mix( a, mix( 0.62, 0.95, foam ), in2 );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( col, a );
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  mesh.name = 'falls-wash';
  mesh.visible = false;
  mesh.renderOrder = 1;
  return {
    mesh,
    come(x, y, z, light) { u.uT.value = 0; u.uLight.value = light; mesh.position.set(x, y + 0.045, z); mesh.visible = true; },
    run(dt, L) {
      if (!mesh.visible) return;
      u.uT.value += dt;
      if (L) u.uLight.value = Math.min(1.05, 0.26 + (0.2126 * L.sun.r + 0.7152 * L.sun.g + 0.0722 * L.sun.b) * 0.70);
      if (u.uT.value > 21) mesh.visible = false;
    },
    off() { mesh.visible = false; },
  };
}

/* ================================================================== clouds */

/**
 * WHAT YOU SEE INSTEAD OF WHAT IS NEXT.
 *
 * A bank of cumulus standing on the lip. It has one real job, which is to hide
 * everything past the drop, so its core is solid: a row of puffs with no
 * sideways jitter, spaced at three quarters of their radius, so there is never a
 * gap to see through. The rest is looks. Edges fade with the angle you see them
 * at, broken up by noise, and form comes from the sun: warm white where it
 * strikes, blue-grey underneath where only the sky does.
 */
export function createCloudBank(sunDir) {
  const group = new THREE.Group();
  group.name = 'falls-cloud';
  group.visible = false;
  const ico = new THREE.IcosahedronGeometry(1, 2);
  const src = ico.attributes.position.array;
  const P = [];
  const N = [];
  const K = [];
  const w = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  const blob = (cx, cy, cz, rx, ry, rz, solid) => {
    for (let i = 0; i < src.length; i += 3) {
      P.push(cx + src[i] * rx, cy + src[i + 1] * ry, cz + src[i + 2] * rz);
      const nx = src[i] / rx;
      const ny = src[i + 1] / ry;
      const nz = src[i + 2] / rz;
      const l = Math.hypot(nx, ny, nz) || 1;
      N.push(nx / l, ny / l, nz / l);
      K.push(solid);
    }
  };
  // Far to near: one mesh draws in the order it was written, and soft edges only
  // blend properly over what is already behind them.
  const rows = [
    { z: -66, n: 8, rx: 21, ry: 8.5, y: 8.4 },
    { z: -34, n: 10, rx: 15, ry: 6.4, y: 5.8 },
    { z: -10, n: 13, rx: 11.5, ry: 4.9, y: 4.0 },
  ];
  rows.forEach((row, r) => {
    for (let i = 0; i < row.n; i++) {
      const f = (i / (row.n - 1)) * 2 - 1;
      const a = w(i, r);
      const b = w(i + 31, r);
      const c = w(i + 57, r);
      const rx = row.rx * (0.76 + a * 0.55);
      const ry = row.ry * (0.72 + b * 0.62);
      const x = f * 108 + (a - 0.5) * 16;
      const y = row.y + ry * 0.4;
      const z = row.z + (b - 0.5) * 10;
      blob(x, y, z, rx, ry, rx * 0.8, 0);
      blob(x + (c - 0.5) * rx * 1.1, y + ry * 0.62, z + 2, rx * (0.42 + c * 0.24), ry * (0.46 + a * 0.26), rx * 0.4, 0);
    }
  });
  const SILL = 25;
  for (let i = 0; i < SILL; i++) {
    const f = (i / (SILL - 1)) * 2 - 1;
    const j = w(i, 9);
    blob(f * 108, -1.2 + j * 2.2, 1.5 - j * 4, 13, 7.4 + j * 1.8, 8, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aSolid', new THREE.Float32BufferAttribute(K, 1));
  const uT = { value: 0 };
  const m = new THREE.ShaderMaterial({
    name: 'falls-cloud',
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, uT, uSun: { value: sunDir.clone() } },
    vertexShader: /* glsl */`
      attribute float aSolid; varying vec3 vW2; varying vec3 vN2; varying float vK;
      #include <fog_pars_vertex>
      void main() { vN2 = normal; vK = aSolid; vec4 w = modelMatrix * vec4( position, 1.0 ); vW2 = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW2; varying vec3 vN2; varying float vK; uniform float uT; uniform vec3 uSun;
      #include <fog_pars_fragment>
      ${NOISE}
      void main() {
        vec3 v = normalize( cameraPosition - vW2 );
        vec3 n = normalize( vN2 );
        vec3 q = vW2 * 0.20 + vec3( uT * 0.03, 0.0, 0.0 );
        float b = vn( q ) * 0.55 + vn( q * 2.6 + 7.0 ) * 0.30 + vn( q * 6.1 + 3.0 ) * 0.15;
        float nv = abs( dot( n, v ) );
        float a = smoothstep( 0.16, 0.62 - vK * 0.22, nv + ( b - 0.5 ) * 0.85 );
        if ( a < 0.01 ) discard;
        // Billows: push the shading normal about with the same noise.
        float lit = dot( normalize( n + ( b - 0.5 ) * vec3( 1.4, 1.8, 1.4 ) ), uSun ) * 0.5 + 0.5;
        lit = smoothstep( 0.38, 1.05, lit + ( b - 0.5 ) * 0.55 );
        lit *= mix( 0.62, 1.0, smoothstep( - 2.0, 7.0, vW2.y ) );
        vec3 col = mix( vec3( 0.50, 0.58, 0.70 ), vec3( 0.97, 0.955, 0.925 ), lit );
        gl_FragColor = vec4( skyGrade( col ), a );
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false, fog: true,
  });
  const bank = new THREE.Mesh(g, m);
  bank.name = 'falls-cloud-mesh';
  bank.frustumCulled = false;
  bank.renderOrder = 6;
  group.add(bank);
  return { group, uT };
}
