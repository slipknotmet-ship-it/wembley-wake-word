/**
 * EMEEM - the boat.
 *
 * Three canoes sit moored in the shallows on the near shore of every lake. Walk
 * into one and you are aboard; the 8-way pad steers instead of walking, JUMP
 * gets you off, and a hull meter drains the whole time you are on the water.
 * The paddle strokes while you move and stands stowed upright while you do not.
 *
 * WHY A FINITE HULL AND NOT A CLEVER TURN RADIUS. On open water the Protector's
 * steering degenerates to pure pursuit, so a boat holding a minimum-radius
 * circle settles at a steady separation of about 2.2m at the top tier - outside
 * its 1.35m reach. A boat that can circle is therefore uncatchable at EVERY
 * tier, and no turn rate fixes it: pulling the separation inside the catch
 * radius at 8.6 m/s would need a 5.4 rad/s turn, which is not a boat, it is a
 * spinning top. So the bound is a resource, not a geometry: 13.3 seconds of
 * water, ever, and a crossing costs 0.68 of it.
 *
 * NO COLLIDER, EVER. Colliders in this game live in immutable per-chunk buckets
 * and are all anchored to the ground plane; a moving one has nowhere to live,
 * and a raised one would wake a ceiling branch in player.js that has never
 * executed in this game's history. The boat is a mesh and a trigger radius.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../core/config.js';
import { lakeFrozen } from '../core/seasons.js';
import { waterAt, lakeIndex, lakeCentreZ, boatSpot, BOATS_PER_LAKE, LAKE_HALF_Z, SHORE_WARP_MAX, fallsLipZ } from '../world/biome.js';
import { waterHeight } from '../world/waves.js';

const B = CONFIG.world.boat;
const TAU = Math.PI * 2;
const _spot = { x: 0, z: 0 };

/**
 * A CANOE, and a paddle to drive it with.
 *
 * Hand-rolled triangles rather than boxes, because a canoe is the one shape a
 * box cannot fake: it is pointed at BOTH ends, its beam swells amidships, and
 * its keel and gunwale both rise toward the stems.
 *
 * It is a hollow shell - outer skin, inner skin, and a rim capping the two -
 * because the material is FrontSide and a single-sided hull is invisible from
 * above, which would show the lake straight through the boat you are sitting in.
 *
 * COLOUR IS THE VISIBILITY MARKER. The first version carried a 3.2m mast and a
 * pennant purely so a boat could be found at ninety metres through fog. A canoe
 * with a mast is not a canoe, so the job moves to the hull: a vermilion shell on
 * teal water is the loudest thing on the lake, and at 4.4m long it subtends more
 * of the screen at that range than the mast ever did.
 */
const HULL_LEN = 4.4;
const HULL_BEAM = 1.12;
/** Gunwale height amidships, and how much higher the stems ride. */
const SHEER_MID = 0.44;
const SHEER_END = 0.32;
/** Rocker: how far the keel lifts clear of the water at the ends. */
const KEEL_END = 0.17;

/** Half-beam at station t in [-1, 1]. Zero at both stems, fullest amidships. */
const halfBeam = (t) => (HULL_BEAM / 2) * Math.pow(Math.max(0, 1 - t * t), 0.62);
const gunwaleY = (t) => SHEER_MID + SHEER_END * t * t;
const keelY = (t) => KEEL_END * t * t;

/** Accumulates flat-shaded triangles with a baked vertex colour. */
function makeSink() {
  const pos = [], nor = [], col = [];
  const push = (ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    col.push(r, g, b, r, g, b, r, g, b);
  };
  return {
    tri: push,
    /** Two triangles, wound a-b-c-d. */
    quad(a, b, c, d, r, g, b2) {
      push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], r, g, b2);
      push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], r, g, b2);
    },
    /** An axis-aligned box, given centre and half-extents. */
    box(cx, cy, cz, hx, hy, hz, r, g, b2) {
      const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
      const P = [[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
      const F = [[4,5,6,7],[1,0,3,2],[0,4,7,3],[5,1,2,6],[3,7,6,2],[0,1,5,4]];
      for (const f of F) this.quad(P[f[0]], P[f[1]], P[f[2]], P[f[3]], r, g, b2);
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
      // barkMaterial has vertexColors: true, and a geometry with no colour
      // attribute reads the constant (0,0,0) and renders PURE BLACK. This is
      // the whole reason every part below carries one.
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
      g.computeBoundingSphere();
      return g;
    },
  };
}

/** Stained cedar outside, honey pine inside, ash on the rails. Linear RGB. */
const C_HULL = [0.52, 0.105, 0.028];
const C_IN = [0.46, 0.215, 0.075];
const C_RIM = [0.60, 0.42, 0.22];
const C_SEAT = [0.50, 0.30, 0.13];
const C_SHAFT = [0.56, 0.36, 0.17];
const C_BLADE = [0.72, 0.47, 0.20];

/** Points down one side of the hull at each station, keel to gunwale. */
const RIBS = 8;

/**
 * Where the skin is, `a` of the way from keel (0) to gunwale (1). Real hulls are
 * round-bottomed: the curve leaves the keel almost flat and turns up at the bilge.
 */
function skin(t, a, inset, lift, out) {
  const th = a * Math.PI * 0.5;
  const w = halfBeam(t) * inset;
  const ky = keelY(t) + lift;
  out[0] = w * Math.pow(Math.sin(th), 0.78);
  out[1] = ky + (gunwaleY(t) - ky) * Math.pow(1 - Math.cos(th), 1.05);
  out[2] = (t * HULL_LEN) / 2;
  return out;
}

function buildHullGeometry() {
  const parts = [];
  const N = 25;
  const p = [0, 0, 0];
  /** One continuous sheet, side to side, so its normals are smooth. */
  const sheet = (inset, lift, flip, c) => {
    const P = [];
    const C = [];
    const G = [];
    const I = [];
    const row = RIBS * 2 + 1;
    for (let i = 0; i < N; i++) {
      // Crowd the stations toward the stems, where the curve is.
      const u = -1 + (2 * i) / (N - 1);
      const t = Math.sin(u * Math.PI * 0.5) * 0.35 + u * 0.65;
      for (let j = -RIBS; j <= RIBS; j++) {
        skin(t, Math.abs(j) / RIBS, inset, lift, p);
        P.push(Math.sign(j) * p[0], p[1], p[2]);
        // Darker down in the bilge, where the light does not reach.
        const k = flip ? 0.45 + 0.55 * Math.abs(j) / RIBS : 1;
        C.push(c[0] * k, c[1] * k, c[2] * k);
        G.push(j * 0.62, p[2]);                       // strip number, and distance along it
      }
    }
    for (let i = 0; i < N - 1; i++) {
      for (let j = 0; j < row - 1; j++) {
        const q = i * row + j;
        const r = q + row;
        if (flip) I.push(q, r, q + 1, q + 1, r, r + 1);
        else I.push(q, q + 1, r, r, q + 1, r + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aGrain', new THREE.Float32BufferAttribute(G, 2));
    g.setIndex(I);
    g.computeVertexNormals();
    parts.push(g.toNonIndexed());
  };
  sheet(1, 0, false, C_HULL);
  sheet(0.95, 0.03, true, C_IN);

  const S = makeSink();
  // The rail: a square ash batten bent round the whole sheer.
  const M = 24;
  for (let i = 0; i < M; i++) {
    const t0 = -1 + (2 * i) / M;
    const t1 = -1 + (2 * (i + 1)) / M;
    for (const side of [1, -1]) {
      const at = (t, o, y) => [side * (halfBeam(t) + o), gunwaleY(t) + y, (t * HULL_LEN) / 2];
      const o0 = at(t0, 0.022, 0.022); const o1 = at(t1, 0.022, 0.022);
      const i0 = at(t0, -0.030, 0.022); const i1 = at(t1, -0.030, 0.022);
      const b0 = at(t0, 0.022, -0.026); const b1 = at(t1, 0.022, -0.026);
      const d0 = at(t0, -0.030, -0.026); const d1 = at(t1, -0.030, -0.026);
      if (side > 0) {
        S.quad(i0, i1, o1, o0, ...C_RIM); S.quad(o0, o1, b1, b0, ...C_RIM); S.quad(d0, d1, i1, i0, ...C_RIM);
      } else {
        S.quad(o0, o1, i1, i0, ...C_RIM); S.quad(b0, b1, o1, o0, ...C_RIM); S.quad(i0, i1, d1, d0, ...C_RIM);
      }
    }
  }
  // Two seats and a yoke, and the bent ribs you see when you look in.
  for (const [tz, hz] of [[-0.95, 0.12], [0.10, 0.035], [1.05, 0.12]]) {
    const t = tz / (HULL_LEN / 2);
    S.box(0, gunwaleY(t) - 0.055, tz, halfBeam(t) * 0.97, 0.014, hz, ...C_SEAT);
  }
  for (let i = 1; i < 14; i++) {
    const t = -0.86 + (1.72 * i) / 14;
    const z = (t * HULL_LEN) / 2;
    const q = [0, 0, 0];
    for (let j = -RIBS; j < RIBS; j++) {
      const c = [0.34, 0.16, 0.058];
      const v = (k, dz) => { skin(t, Math.abs(k) / RIBS, 0.93, 0.042, q); return [Math.sign(k) * q[0], q[1], z + dz]; };
      S.quad(v(j, 0.016), v(j + 1, 0.016), v(j + 1, -0.016), v(j, -0.016), ...c);
    }
  }
  parts.push(withGrain(S.build(), 2));
  // The painter - the rope you tie her up with - coiled on the front seat.
  for (const [r, y, x] of [[0.115, 0, 0], [0.108, 0.026, 0.006], [0.112, 0.052, -0.005], [0.074, 0.010, 0]]) {
    const coil = new THREE.TorusGeometry(r, 0.015, 6, 22).rotateX(Math.PI / 2).translate(x, gunwaleY(-0.43) - 0.026 + y, -0.95);
    coil.deleteAttribute('uv');
    const n = coil.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([0.50, 0.40, 0.25], i * 3);
    coil.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(withGrain(coil.toNonIndexed(), 2));
  }
  const g = mergeGeometries(parts, false);
  g.computeBoundingSphere();
  return g;
}

/** Grain runs along `axis` for parts that are not made of strips. */
function withGrain(g, axis) {
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    a[i * 2] = 0.5;                                    // mid-strip: no seams
    a[i * 2 + 1] = axis === 2 ? p.getX(i) * 0.7 + p.getZ(i) : p.getY(i);
  }
  g.setAttribute('aGrain', new THREE.BufferAttribute(a, 2));
  return g;
}

/**
 * A single-blade paddle, grip at the origin and blade straight down -Y, so the
 * whole stroke is two rotations of the mesh and no vertex ever moves.
 */
function buildPaddleGeometry() {
  // 1.55m overall, which is a real single-blade canoe paddle.
  const SHAFT = 1.02;
  const shaft = new THREE.CylinderGeometry(0.017, 0.019, SHAFT + 0.12, 8).translate(0, -SHAFT / 2, 0);
  const grip = new THREE.CapsuleGeometry(0.024, 0.13, 3, 8).rotateZ(Math.PI / 2).translate(0, 0.055, 0);
  // A beavertail blade: an ellipsoid flattened to a centimetre, widest low down.
  const blade = new THREE.SphereGeometry(1, 14, 12);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setXYZ(i, p.getX(i) * 0.105 * (1 - 0.18 * y), y * 0.30, p.getZ(i) * 0.014);
  }
  blade.computeVertexNormals();
  blade.translate(0, -SHAFT - 0.24, 0);
  const paint = (g, c) => {
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return withGrain(g.index ? g.toNonIndexed() : g, 1);
  };
  const g = mergeGeometries([paint(shaft, C_SHAFT), paint(grip, C_SHAFT), paint(blade, C_BLADE)], false);
  g.computeBoundingSphere();
  return g;
}

/**
 * Real timber: photographs of paint coming off an old hull, and of a grained
 * plank. The outside is painted and has been dragged up beaches; the inside is
 * oiled. One material, told apart by the colour baked into the shape.
 */
function createWood(tex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.34, metalness: 0, envMapIntensity: 1.1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.tHull = { value: tex.hullD };
    shader.uniforms.tWood = { value: tex.woodD };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aGrain;\nvarying vec2 vGrain;\nvarying vec3 vHullP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = aGrain;\nvHullP = position;\n// Strips from 100 up are loose planks: no part of them is the slimy part below the water.\nvHullP.y += step( 100.0, aGrain.x );');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      varying vec2 vGrain; varying vec3 vHullP;
      uniform sampler2D tHull; uniform sampler2D tWood;
      float gRough; float gHigh;`)
      .replace('#include <color_fragment>', /* glsl */`
      {
        float strip = floor( vGrain.x );
        float across = fract( vGrain.x );
        float each = fract( sin( strip * 41.7 + 5.0 ) * 4375.85 );
        float px = fwidth( vGrain.x );
        float seam = ( 1.0 - smoothstep( 0.0, 0.05 + px, min( across, 1.0 - across ) ) ) * ( 1.0 - smoothstep( 0.15, 0.6, px ) );
        float paint = step( 3.4, vColor.r / max( vColor.g, 0.001 ) );
        vec3 hull = texture2D( tHull, vec2( vGrain.y * 0.62 + each * 3.0, vGrain.x * 0.11 ) ).rgb;
        float wood = texture2D( tWood, vec2( vGrain.x * 0.13 + each * 5.0, vGrain.y * 0.55 ) ).r;
        vec3 oiled = vColor.rgb * ( 0.35 + 1.35 * wood ) * ( 0.80 + 0.36 * each );
        diffuseColor.rgb = mix( oiled, hull * ( 0.90 + 0.16 * each ), paint );
        diffuseColor.rgb *= 1.0 - 0.60 * seam;
        // The part that lives in the water: stained, slimy, always damp.
        float low = paint * ( 1.0 - smoothstep( 0.04, 0.17, vHullP.y + ( hull.g - 0.2 ) * 0.10 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.34, 0.40, 0.28 ), low );
        // Paint shines, bare wood does not.
        float bare = paint * smoothstep( 0.10, 0.30, hull.g );
        gRough = mix( mix( 0.40 + 0.20 * ( 1.0 - wood ), mix( 0.36, 0.80, bare ), paint ), 0.16, low );
        gHigh = mix( wood * 0.0022, - bare * 0.0016, paint ) - seam * 0.0030;
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
      {
        vec3 sp = - vViewPosition;
        vec3 sx = dFdx( sp ), sy = dFdy( sp );
        vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
        float det = dot( sx, r1 );
        vec3 grad = sign( det ) * ( dFdx( gHigh ) * r1 + dFdy( gHigh ) * r2 );
        vec3 nn = abs( det ) * normal - grad;
        if ( dot( nn, nn ) > 1e-20 ) normal = normalize( mix( normal, normalize( nn ), 0.8 ) );
      }`);
  };
  m.customProgramCacheKey = () => 'emeem-canoe-photo';
  return m;
}

export function createBoats(ctx) {
  const material = createWood(ctx.assets.tex);
  const { state } = ctx;
  const group = new THREE.Group();
  group.name = 'boats';
  const hullGeo = buildHullGeometry();
  const paddleGeo = buildPaddleGeometry();

  /**
   * One hull per mooring, each with its paddle as a CHILD so the paddle
   * inherits the boat's position and yaw for free and its own rotation is
   * nothing but the stroke. Six meshes in total, and the two boats you are not
   * near are frustum-culled, so the usual cost is two draw calls.
   */
  const boats = [];
  for (let i = 0; i < BOATS_PER_LAKE; i++) {
    const mesh = new THREE.Mesh(hullGeo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    const paddle = new THREE.Mesh(paddleGeo, material);
    paddle.castShadow = false;
    paddle.receiveShadow = false;
    mesh.add(paddle);
    group.add(mesh);
    boats.push({ mesh, paddle, x: 0, z: 0, yaw: 0, taken: false, lake: -1, hull: 1, hold: false, rest: 0, y: 0, pitch: 0, roll: 0, vy: 0, vp: 0, vr: 0, was: 0, fresh: true });
  }

  /**
   * THE STROKE.
   *
   * Stowed, the paddle stands upright in the boat, blade in the air - which is
   * how a moored canoe is actually left, and doubles as the tall bright thing
   * that finds it through fog now that the mast is gone.
   *
   * Under way it is one cycle: catch at the bow, sweep to the stern, lift, swing
   * forward, and change sides at the top of every other recovery. Nothing is
   * skinned and no vertex moves - the mesh is built with the grip at its origin
   * and the blade straight down, so a pitch and a roll are the whole animation.
   */
  const STROKE_TIME = 0.78;
  /** Fraction of the cycle spent in the water. The rest is the recovery. */
  const CATCH = 0.62;
  let strokeT = 0;
  let strokeSide = 1;

  /** Upright in the boat, blade up, resting against the forward thwart. */
  function stowPaddle(b) {
    b.paddle.position.set(0.20, gunwaleY(0) - 0.02, 0.35);
    b.paddle.rotation.set(Math.PI - 0.20, 0, 0.16);
  }

  function strokePaddle(b, dt, moving) {
    if (!moving) { strokeT = 0; stowPaddle(b); return; }
    strokeT += dt / STROKE_TIME;
    while (strokeT >= 1) { strokeT -= 1; strokeSide = -strokeSide; }

    let sweep;   // + is toward the bow (-Z), - is toward the stern
    let lift;    // radians of extra out-lean while the blade is clear
    if (strokeT < CATCH) {
      const u = strokeT / CATCH;                 // power: bow -> stern
      sweep = 0.62 - 1.16 * u;
      lift = 0;
    } else {
      const u = (strokeT - CATCH) / (1 - CATCH); // recovery: stern -> bow, clear
      sweep = -0.54 + 1.16 * u;
      lift = Math.sin(u * Math.PI) * 0.42;
    }
    // Hands at the gunwale on the working side; the shaft leans out over it.
    b.paddle.position.set(strokeSide * 0.30, gunwaleY(0) + 0.30, 0.15);
    b.paddle.rotation.set(sweep, 0, strokeSide * (0.62 + lift));
  }

  let lakeShown = -1;
  /** Index into `boats` of the one being ridden, or -1. */
  let riding = -1;
  let aboardT = 0;
  let heading = 0;            // 0 is up-screen, the way you arrive
  let speed = 0;

  function moorAll(n) {
    lakeShown = n;
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      boatSpot(n, i, _spot);
      b.x = _spot.x; b.z = _spot.z; b.yaw = 0; b.taken = false; b.lake = n; b.hull = 1; b.hold = false; b.rest = 0; b.fresh = true;
      b.mesh.visible = true;
      stowPaddle(b);
      if (lakeFrozen(n, state.env)) { b.taken = true; b.mesh.visible = false; }      // [ice] nothing to float on: entities/skates.js
    }
    riding = -1;
    speed = 0;
  }

  function place(b) {
    b.mesh.position.set(b.x, CONFIG.world.groundY + b.y, b.z);
    b.mesh.rotation.set(b.pitch, b.yaw, b.roll, 'YXZ');
  }

  /**
   * AFLOAT. The water under five places of the hull says where she would lie if
   * she weighed nothing; she is pulled there by springs, a little late and a little
   * too far, and that lateness is all the weight there is. Called by the world in
   * every phase, right after the water has moved.
   */
  const DRAFT = 0.11;
  const _oar = { side: 1, wet: false };
  const _spots = [[0, 0], [0, -1.55], [0, 1.55], [0.46, 0], [-0.46, 0]];
  const _h = new Float64Array(5);
  /**
   * The ground lies flat under every lake, and where the water is thin she is afloat on less than she draws:
   * then the sand came up through her floor. She lies on it instead, on her keel, or on her bilge if she leans.
   * (Her keel rises toward both ends, so a nod puts the lowest spot farther out and not so far down.)
   */
  const aground = (b) => {
    const nod = Math.abs(b.pitch);
    const least = (nod < 0.155 ? 7.2 * nod * nod : 2.2 * nod - 0.168) + 0.11 * Math.abs(b.roll) - 0.015;
    if (b.y < least) { b.y = least; if (b.vy < 0) b.vy = 0; }
  };
  function float(b, dt) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    for (let i = 0; i < 5; i++) {
      const [lx, lz] = _spots[i];
      const x = b.x + lx * c + lz * s, z = b.z - lx * s + lz * c;
      _h[i] = waterHeight(x, z);
    }
    const way = riding >= 0 && boats[riding] === b ? speed / B.speed : 0;
    // Under way the bow lifts; a turn leans her out, and each stroke rocks her.
    const y = _h[0] * 0.3 + (_h[1] + _h[2]) * 0.25 + (_h[3] + _h[4]) * 0.1 - DRAFT;
    const pitch = Math.atan((_h[1] - _h[2]) / 3.1) * 0.9 + way * 0.030;
    const turn = b.yaw - b.was;
    b.was = b.yaw;
    const lean = Math.abs(turn) < 1 && dt > 0 ? Math.max(-1.2, Math.min(1.2, turn / dt)) : 0;
    const roll = Math.atan((_h[3] - _h[4]) / 0.92) * 0.55 - lean * 0.085 * way
      + (way > 0.1 ? strokeSide * Math.sin(Math.min(1, strokeT / CATCH) * Math.PI) * -0.035 : 0);
    if (b.fresh || !(dt > 0)) { if (b.fresh) { b.y = y; b.pitch = pitch; b.roll = roll; b.vy = b.vp = b.vr = 0; b.fresh = false; aground(b); } place(b); return; }
    for (let left = Math.min(dt, 0.1); left > 1e-5;) {
      const d = Math.min(left, 0.02);
      left -= d;
      b.vy += ((y - b.y) * 52 - b.vy * 8.5) * d; b.y += b.vy * d;
      b.vp += ((pitch - b.pitch) * 30 - b.vp * 5.2) * d; b.pitch += b.vp * d;
      b.vr += ((roll - b.roll) * 24 - b.vr * 3.0) * d; b.roll += b.vr * d;
    }
    // However late she is, and however she leans, the lake never comes in over the side:
    // a hand's width of rail stays dry at the bow, the stern and amidships.
    const nod = Math.sin(b.pitch) * 1.55, tip = Math.sin(b.roll) * 0.52;
    b.y = Math.max(b.y, _h[1] - nod - 0.46, _h[2] + nod - 0.46, _h[3] - tip - 0.30, _h[4] + tip - 0.30);
    aground(b);
    place(b);
  }
  ctx.world.floaters.push((dt) => {
    let near = null, best = 400;
    const p = state.player.pos;
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      if (!b.mesh.visible) continue;
      const far = (b.x - p.x) * (b.x - p.x) + (b.z - p.z) * (b.z - p.z);
      if (far > 120 * 120) { b.fresh = true; continue; }
      float(b, dt);
      if (far < best) { best = far; near = b; }
    }
    ctx.world.water.hull(near ? near.mesh : null);
  });

  function board(i) {
    riding = i;
    heading = boats[i].yaw;
    speed = 0;
    state.player.boat = 1;
    state.player.hull = boats[i].hull;
    aboardT = 0;
    ctx.bus.emit('board', {});
  }

  /**
   * Leaves the boat where it is. A sunk one is gone; any other keeps the hull it
   * has left, and takes you again once you have stepped away from it - so it
   * cannot snatch you straight back out of the water.
   */
  function leave(swamped) {
    if (riding < 0) return;
    const b = boats[riding];
    b.taken = !!swamped;
    b.hull = state.player.hull;
    b.hold = true;
    // Aground: it slides back until it floats, and swings round to face the
    // water, so that getting in again is not running aground again.
    for (let k = 0; k < 8 && waterAt(b.x, b.z) <= 0.02; k++) {
      b.x += Math.sin(heading) * 0.4;
      b.z += Math.cos(heading) * 0.4;
    }
    b.rest = b.z > lakeCentreZ(b.lake) ? 0 : Math.PI;
    if (swamped) b.mesh.visible = false;
    riding = -1;
    speed = 0;
    state.player.boat = 0;
    ctx.bus.emit('unboard', { swamped: !!swamped });
  }

  /**
   * Over the edge of the first lake, where there is no shore to run up on: you go
   * over sitting in it. This one is the waterfall's from here on (falls.js), and
   * only its heading is handed across. Nobody else ever sees it again.
   */
  function handOver() {
    if (riding < 0) return null;
    const b = boats[riding];
    const yaw = heading;
    b.taken = true;
    b.hull = state.player.hull;
    b.mesh.visible = false;
    riding = -1;
    speed = 0;
    state.player.boat = 0;
    ctx.bus.emit('unboard', { swamped: false });
    return { yaw };
  }
  const overTheEdge = (b) => b.lake === 0 && b.z <= fallsLipZ(b.x) + 0.05 && !!ctx.falls && !ctx.falls.used();

  function update(dt, c) {
    const s = (c && c.state) || state;
    const p = s.player.pos;
    const n = lakeIndex(p.z);

    // Re-moor when a different lake becomes the near one. Anything ridden or
    // spent at the old lake is gone: crossing is one-way by construction.
    if (n >= 0 && n !== lakeShown && Math.abs(p.z - lakeCentreZ(n)) < CONFIG.world.fogFar + LAKE_HALF_Z + SHORE_WARP_MAX) {
      moorAll(n);
    }
    if (lakeShown < 0) return;

    if (s.phase !== 'playing') { if (riding >= 0) leave(false); return; }

    if (riding < 0 && !s.player.car) {        // [cars] not through the door of one
      // Board on proximity. One button in this game and it stays JUMP.
      const r2 = B.boardRadius * B.boardRadius;
      for (let i = 0; i < boats.length; i++) {
        const b = boats[i];
        if (b.taken) continue;
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const d2 = dx * dx + dz * dz;
        if (b.hold) { if (d2 > r2 * 2.2) b.hold = false; continue; }
        if (d2 < r2) { board(i); break; }
      }
    }

    if (riding >= 0) {
      const b = boats[riding];
      // JUMP is the only control that is not steering: it puts you overboard.
      // Not in the first half second, though: people arrive tapping it.
      aboardT += dt;
      if (s.input.jumpPressed && aboardT < 0.5) s.input.jumpPressed = false;
      if (s.input.jumpPressed) {
        s.input.jumpPressed = false;
        p.x = b.x - Math.sin(heading) * B.hopOut;
        p.z = b.z - Math.cos(heading) * B.hopOut;
        leave(false);
      } else {
        // The pad sets a desired heading; the boat swings toward it. Walking
        // turns instantly, a boat does not, and that difference is most of what
        // makes it feel like a boat rather than a faster hand.
        const ix = s.input.x || 0;
        const iz = s.input.z || 0;
        // atan2(-ix, iz), NOT atan2(ix, -iz). This game's forward vector is
        // (-sin h, -cos h), so heading 0 points up-screen at -Z. Getting it
        // backwards sailed the boat AWAY from the lake on an UP input, which
        // beached it after 1.4s and read as "the boat does not move".
        const want = (ix || iz) ? Math.atan2(-ix, iz) : heading;
        let d = want - heading;
        while (d > Math.PI) d -= TAU;
        while (d < -Math.PI) d += TAU;
        const step = B.turnRate * dt;
        heading += d > step ? step : (d < -step ? -step : d);
        const throttle = (ix || iz) ? 1 : 0;
        const rate = throttle ? B.accel : -B.decel;
        speed = Math.max(0, Math.min(B.speed, speed + rate * dt));

        // MINUS on both. Forward is (-sin h, -cos h) - the same convention the
        // heading solve above is written against - and this line had a plus on
        // the X term, which mirrored the boat's whole left-right axis: press
        // right, sail left. It survived because every test only ever sailed UP,
        // where sin(0) is 0 and the sign cannot be observed. There is now a
        // check for each of the eight directions.
        b.x -= Math.sin(heading) * speed * dt;
        b.z -= Math.cos(heading) * speed * dt;
        b.yaw = heading;
        // Stroke whenever it is actually making way. The threshold is above the
        // decel tail so the paddle stops the moment the boat is coasting to a
        // halt rather than miming a stroke that is doing nothing.
        strokePaddle(b, dt, speed > 0.8);
        p.x = b.x;
        p.z = b.z;

        // ONE flat drain rate from the moment you board. No spool-up, no
        // boarding charge: a crossing is 9.09s and costs 0.68 of the hull,
        // leaving 32% for a fumbled heading, and 13.3s is all the water time
        // that exists. Crossing and returning needs 1.36 and cannot happen.
        s.player.hull = Math.max(0, (s.player.hull || 0) - B.drain * dt);
        if (s.player.hull <= 0) leave(true);
        // Beaching: the far shore takes the boat back. The falls have no shore.
        else if (waterAt(b.x, b.z) <= 0 && !overTheEdge(b)) leave(false);
      }
    }

    for (let i = 0; i < boats.length; i++) {
      if (i !== riding) {
        const b = boats[i];
        stowPaddle(b);
        let d = b.rest - b.yaw;
        while (d > Math.PI) d -= TAU;
        while (d < -Math.PI) d += TAU;
        b.yaw += d * Math.min(1, dt * 1.6);
      }
      place(boats[i]);
    }
  }

  function reset() {
    lakeShown = -1;
    riding = -1;
    speed = 0;
    state.player.boat = 0;
    state.player.hull = 0;
    for (const b of boats) { b.taken = false; b.hull = 1; b.hold = false; b.mesh.visible = false; }
  }

  return {
    group,
    update,
    reset,
    handOver,
    /** What it is made of, for when it comes apart. */
    parts: { hull: hullGeo, paddle: paddleGeo, material },
    /** Which side the paddle is on, and whether its blade is in the water. */
    get oar() { _oar.side = strokeSide; _oar.wet = riding >= 0 && strokeT > 0.02 && strokeT < CATCH; return _oar; },
    /** The boat under you, for whoever sits in it: it pitches and rolls, and you with it. */
    get seat() { return riding >= 0 ? boats[riding].mesh : null; },
    /** True while the player is aboard - player.js hands over its controls. */
    riding: () => riding >= 0,
    /**
     * Test seam: drop the boat you are riding at a given spot. The suites need
     * it to check steering from the middle of the lake - every direction tried
     * from the mooring beaches instantly on the three that point at the shore
     * two metres away, which is exactly how a mirrored X axis went unnoticed.
     */
    placeRider: (x, z) => { if (riding >= 0) { boats[riding].x = x; boats[riding].z = z; } },
    /** Diagnostics for the suites. */
    debug: () => ({ riding, lake: lakeShown, hull: state.player.hull || 0, speed,
                    boats: boats.map((b) => ({ x: +b.x.toFixed(2), z: +b.z.toFixed(2), taken: b.taken, hull: +b.hull.toFixed(2) })) }),
  };
}
