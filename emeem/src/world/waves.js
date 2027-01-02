import { Vector4 } from 'three';
import { gustAt } from '../engine/matter.js';
import { LAKE_HALF_X, LAKE_HALF_Z } from './biome.js';
import { FIELD } from './ground.js';
import { COVE_HALF, SWING } from './coast.js';

/**
 * world/waves.js - how high the water stands, everywhere, now.
 *
 * ONE SUM, WRITTEN TWICE. The shader lifts the surface with it and the processor
 * floats a canoe on it, out of the same table, so what you see is what carries
 * you. tools/water.mjs holds the two against each other.
 *
 *   swell    eight travelling waves, 14 m to a metre and a quarter. Each is a
 *            sharp crest over a long flat trough, which is the shape of water and
 *            not of a sine. They run toward the near shore, a little apart from
 *            one another, so they meet in heaps and leave gaps.
 *   shore    by the land they turn to face it, slow down, crowd together and
 *            stand up: one wave train whose phase follows the distance from the
 *            waterline, slower where that is small.
 *   the run  in front of the falls all that dies away into long ridges, drawn out
 *            toward the edge and going faster the nearer they are to it.
 *
 * NEVER BELOW THE GROUND. The world is flat and the ground is solid, so there is
 * no basin to have troughs in. Every term here is nought in its trough and
 * positive everywhere else: open water simply stands a hand's breadth higher than
 * its shore, and nobody can see that.
 *
 * NO LARGE NUMBERS. Every wave carries its own phase, moved on a little each
 * frame and wrapped at a full turn. A clock handed to the shader would lose its
 * fractions after half an hour, and the lake would start to tick.
 */

const TAU = Math.PI * 2;
const G = 9.81;
/** Metres the surface lies over the ground where there are no waves at all. */
export const SURFACE = 0.02;

/** length, height, degrees off straight toward the near shore, sharpness, where it starts */
const WAVES = [
  [13.6, 0.170, 13, 1.25, 0.0],
  [9.4, 0.140, -23, 1.35, 2.1],
  [6.9, 0.112, 37, 1.35, 4.4],
  [5.1, 0.078, -49, 1.30, 1.3],
  [3.3, 0.046, 6, 1.20, 5.0],
  [2.45, 0.032, -34, 1.15, 3.2],
  [1.75, 0.020, 58, 1.10, 0.7],
  [1.28, 0.013, -15, 1.05, 2.6],
].map(([len, a, deg, s, at]) => {
  const k = TAU / len, r = (deg * Math.PI) / 180;
  return { len, a, s, at, kx: Math.sin(r) * k, kz: Math.cos(r) * k, w: Math.sqrt(G * k) };
});
const SUM = WAVES.reduce((n, w) => n + w.a, 0);

/** The wave train at the land. `far` is where the swell has it all, metres from the waterline. */
export const SHORE = { B: 4.5, f0: 0.35, T: 4.3, a: 0.21, far: 14, skew: 0.62, s: 1.5, k2: 0.37 };
/** Where in its turn that wave is highest, which its lean has moved off nought. */
const CREST = (() => { let p = 0; for (let i = 0; i < 40; i++) p = -SHORE.skew * Math.cos(p); return -p; })();
/** The water that runs: where it starts, how fast there, and at the lip. */
export const RUN = { from: 30, v0: 1.1, v1: 8.5, beat: 1.5, a: 0.15 };
const RUN_A = (RUN.v1 - RUN.v0) / RUN.from;

/**
 * How finely the surface is cut, metres, at `d` metres from the lens: what a wave
 * shorter than a few of these would turn into is not a wave. water.js builds its
 * mesh from the same four numbers. (near step, where that ends, growth, across)
 */
export const CUT = { value: new Vector4(0.2, 6, 0.087, 0) };
export const cutAt = (d) => CUT.value.x + CUT.value.z * Math.max(0, d - CUT.value.y);

export const SEA = {
  uSeaA: { value: new Vector4() },                 // where the eight waves are in their turn
  uSeaB: { value: new Vector4() },
  uSeaC: { value: new Vector4() },                 // the shore's wave, its slow companion, the run, seconds of ripple
  uSeaD: { value: new Vector4(1, 0, 0, 0) },       // strength of the swell, share of gusts in it, caps, seconds wrapped at 4096
  uSeaEye: { value: new Vector4(0, 0, 1, 0) },     // where the mesh stands, snapped, and which way it faces
  uCut: CUT,
};

const phase = new Float64Array(WAVES.map((w) => w.at));
let shore = 0, slow = 0, run = 0, secs = 0;
let strength = 1, gusty = 0.4;

/**
 * Moves the water on.
 * @param {number} dt
 * @param {object|null} L  look.js's answer: how wet it is, how windy
 */
export function tickWaves(dt, L) {
  for (let i = 0; i < phase.length; i++) phase[i] = (phase[i] + WAVES[i].w * dt) % TAU;
  shore = (shore + (TAU / SHORE.T) * dt) % TAU;
  slow = (slow + (TAU / SHORE.T) * SHORE.k2 * dt) % TAU;
  run = (run + (TAU / RUN.beat) * dt) % TAU;
  secs = (secs + dt) % 4096;
  const wet = L ? L.wet : 0;
  strength = 1 + 0.22 * wet;
  SEA.uSeaA.value.set(phase[0], phase[1], phase[2], phase[3]);
  SEA.uSeaB.value.set(phase[4], phase[5], phase[6], phase[7]);
  SEA.uSeaC.value.set(shore, slow, run, 0);
  SEA.uSeaD.value.set(strength, gusty, wet, secs);
}

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const out = { h: 0, sx: 0, sz: 0 };
/**
 * The surface over a point on the map: its height above the ground and its slope
 * along x and z. Writes into one object and gives that back, so copy what you keep.
 * @param {number} [cut]  how finely it is drawn there, see cutAt. Nought is every wave there is.
 */
export function seaAt(x, z, cut = 0) {
  out.h = out.sx = out.sz = 0;
  const L = FIELD.uLake.value, turned = FIELD.uCove.value;
  // In the lake's own measure, which for the sea is turned by a quarter: lakeTurn() in ground.js.
  const qx = turned ? turned * (z - L.y) : x - L.x, qz = turned ? -turned * (x - L.x) : z - L.y;
  const wave = Math.sin(qx / 19) * 4 + Math.sin(qx / 7 + 1.7) * 2;
  let hd = Math.cos(qx / 19) * (4 / 19) + Math.cos(qx / 7 + 1.7) * (2 / 7);
  let near = LAKE_HALF_Z + wave - qz, lip = LAKE_HALF_Z + wave + qz, side = LAKE_HALF_X - Math.abs(qx), nk = 1;
  if (turned) {
    const a = Math.max(0, -turned * qx - SWING.on), b = Math.max(0, turned * qx - SWING.back);
    const k = 2 * (a * SWING.onBy + b * SWING.backBy);
    nk = 1 / Math.sqrt(1 + k * k);
    near = (COVE_HALF + wave - a * a * SWING.onBy - b * b * SWING.backBy - qz) * nk;
    hd += 2 * turned * (a * SWING.onBy - b * SWING.backBy);
    lip = COVE_HALF + qz; side = 1e3;
  }
  if (Math.min(near, lip, side) <= 0) return out;
  // The nearest land. The lip of the falls is none.
  let f = near, gx = hd * nk, gz = -nk;
  if (L.z < 0.5 && lip < f) { f = lip; gz = 1; }
  if (side < f) { f = side; gx = -Math.sign(qx); gz = 0; }

  const flow = L.z * sm(RUN.from, 2, lip);
  const far = sm(0.5, SHORE.far, f);
  const E = far * (1 - 0.72 * flow) * strength * (1 + gusty * gustAt(x, z));
  const w1 = Math.cos(qx * 0.19 + qz * 0.05 + 0.7), warp = 0.6 * Math.sin(qx * 0.19 + qz * 0.05 + 0.7);
  if (E > 0) for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    const a = w.a * E * (1 - sm(0.22, 0.42, cut / w.len));
    if (a <= 0) continue;
    const t = i % 2 ? -1 : 1;
    const p = w.kx * qx + w.kz * qz + t * warp - phase[i];
    const S = Math.exp(w.s * (Math.cos(p) - 1)) * a;
    const d = -w.s * Math.sin(p) * S;
    out.h += S;
    out.sx += d * (w.kx + t * 0.6 * 0.19 * w1);
    out.sz += d * (w.kz + t * 0.6 * 0.05 * w1);
  }

  const A = SHORE.a * sm(0, 2.6, f) * (1 - sm(5, SHORE.far, f)) * (1 - flow) * strength * (1 - sm(1.1, 2.2, cut));
  if (A > 0) {
    const r = Math.sqrt(f + SHORE.f0);
    const wx = 1.1 * Math.sin(qx * 0.11 + 0.4) + 0.7 * Math.sin(qx * 0.27 + qz * 0.09 + 2);
    const dx = 1.1 * 0.11 * Math.cos(qx * 0.11 + 0.4) + 0.7 * 0.27 * Math.cos(qx * 0.27 + qz * 0.09 + 2);
    const at = SHORE.B * r + wx;
    const m = 0.68 + 0.32 * Math.sin(at * SHORE.k2 + slow + qx * 0.09);
    const p = at + shore;
    const t = p + SHORE.skew * Math.cos(p);
    const S = Math.exp(SHORE.s * (Math.cos(t) - 1)) * A * m;
    const d = -SHORE.s * Math.sin(t) * (1 - SHORE.skew * Math.sin(p)) * S;
    const k = SHORE.B / (2 * r);
    out.h += S;
    out.sx += d * (k * gx + dx);
    out.sz += d * k * gz;
  }

  if (flow > 0) {
    const v = RUN.v0 + RUN_A * Math.max(0, RUN.from - lip);
    const t = Math.log(v / RUN.v0) / RUN_A;
    const A2 = RUN.a * flow * sm(-0.5, 5, lip) * strength;
    const w = TAU / RUN.beat;
    const p = w * t - run + 1.5 * Math.sin(qx * 0.42 + 1);
    const q = qx * 1.27 + 0.9 * Math.sin(t * 1.9 + qx * 0.3);
    const S = Math.exp(Math.cos(p) - 1), R = 0.45 + 0.55 * Math.cos(q) * Math.cos(q);
    out.h += A2 * S * R;
    const dp = -Math.sin(p) * S * R * A2, dq = -0.55 * Math.sin(2 * q) * S * A2;
    out.sx += dp * ((-w / v) * hd + 1.5 * 0.42 * Math.cos(qx * 0.42 + 1)) + dq * 1.27;
    out.sz += (dp * -w) / v;
  }
  if (turned) { const sx = out.sx; out.sx = -turned * out.sz; out.sz = turned * sx; }
  return out;
}

/** Height of the water over the ground at a point, as it is drawn `d` metres from the lens. */
export const waterHeight = (x, z, d = 5) => SURFACE + seaAt(x, z, cutAt(d)).h;

const f = (v) => { const s = String(+v.toFixed(6)); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };
const v4 = (key, from) => `vec4( ${WAVES.slice(from, from + 4).map((w) => f(w[key])).join(', ')} )`;

/** The same for the shader. Wants FIELD_PARS and WIND_PARS in front of it. */
export const WAVE_PARS = /* glsl */`
uniform vec4 uSeaA, uSeaB, uSeaC, uSeaD, uCut;
struct Sea {
	float h;          // height
	vec2 s;           // slope along x and z
	float f;          // metres from the nearest land, negative on it
	float lip;        // metres from the far side
	float flow;       // how much of this is running for the falls, 0 to 1
	float v;          // and how fast, metres a second
	float t;          // seconds from where the run begins
	float shore;      // where the shore's wave is in its turn, and how high this one is
	float tall;
	vec4 pA;          // the turns of the four long ones, for what rides on them
	float E;
};
float cutAt( float d ) { return uCut.x + uCut.z * max( 0.0, d - uCut.y ); }
// Turns along the land, and what each of them has to do with this spot.
vec3 shoreTurn( vec2 q, float fs ) {
	float a = sin( q.x * 0.11 + 0.4 ), b = q.x * 0.27 + q.y * 0.09 + 2.0;
	float at = ${f(SHORE.B)} * sqrt( max( fs, 0.0 ) + ${f(SHORE.f0)} ) + 1.1 * a + 0.7 * sin( b );
	return vec3( at, 0.68 + 0.32 * sin( at * ${f(SHORE.k2)} + uSeaC.y + q.x * 0.09 ), 0.121 * cos( q.x * 0.11 + 0.4 ) + 0.189 * cos( b ) );
}
Sea seaAt( vec2 p, float cut ) {
	Sea o;
	vec2 q = lakeTurn( p - uLake.xy );
	vec3 e = lakeEdge( q.x );
	float hd = cos( q.x / 19.0 ) * 0.210526 + cos( q.x / 7.0 + 1.7 ) * 0.285714;
	float side = uCove == 0.0 ? ${f(LAKE_HALF_X)} - abs( q.x ) : 1e3;
	if ( uCove != 0.0 ) hd += 2.0 * uCove * ( max( 0.0, - uCove * q.x - ${f(SWING.on)} ) * ${f(SWING.onBy)} - max( 0.0, uCove * q.x - ${f(SWING.back)} ) * ${f(SWING.backBy)} );
	o.lip = e.y + q.y;
	o.f = ( e.x - q.y ) * e.z;
	vec2 g = vec2( hd, - 1.0 ) * e.z;
	if ( uLake.z < 0.5 && o.lip < o.f ) { o.f = o.lip; g.y = 1.0; }
	if ( side < o.f ) { o.f = side; g = vec2( - sign( q.x ), 0.0 ); }
	float dry = step( min( o.f, o.lip ), 0.0 );
	o.flow = uLake.z * smoothstep( ${f(RUN.from)}, 2.0, o.lip );
	float gust = gustAt( p );
	o.E = smoothstep( 0.5, ${f(SHORE.far)}, o.f ) * ( 1.0 - 0.72 * o.flow ) * uSeaD.x * ( 1.0 + uSeaD.y * gust ) * ( 1.0 - dry );
	float wa = q.x * 0.19 + q.y * 0.05 + 0.7, warp = 0.6 * sin( wa );
	vec2 wd = vec2( 0.114, 0.03 ) * cos( wa );
	const vec4 turn = vec4( 1.0, - 1.0, 1.0, - 1.0 );
	o.pA = ${v4('kx', 0)} * q.x + ${v4('kz', 0)} * q.y + turn * warp - uSeaA;
	vec4 pB = ${v4('kx', 4)} * q.x + ${v4('kz', 4)} * q.y + turn * warp - uSeaB;
	vec4 S = exp( ${v4('s', 0)} * ( cos( o.pA ) - 1.0 ) ) * ${v4('a', 0)} * ( 1.0 - smoothstep( vec4( 0.22 ), vec4( 0.42 ), cut / ${v4('len', 0)} ) ) * o.E;
	vec4 R = exp( ${v4('s', 4)} * ( cos( pB ) - 1.0 ) ) * ${v4('a', 4)} * ( 1.0 - smoothstep( vec4( 0.22 ), vec4( 0.42 ), cut / ${v4('len', 4)} ) ) * o.E;
	o.h = dot( S + R, vec4( 1.0 ) );
	S *= - ${v4('s', 0)} * sin( o.pA );
	R *= - ${v4('s', 4)} * sin( pB );
	o.s = vec2( dot( S, ${v4('kx', 0)} + turn * wd.x ) + dot( R, ${v4('kx', 4)} + turn * wd.x ),
		dot( S, ${v4('kz', 0)} + turn * wd.y ) + dot( R, ${v4('kz', 4)} + turn * wd.y ) );

	vec3 st = shoreTurn( q, o.f );
	float A = ${f(SHORE.a)} * smoothstep( 0.0, 2.6, o.f ) * ( 1.0 - smoothstep( 5.0, ${f(SHORE.far)}, o.f ) ) * ( 1.0 - o.flow ) * uSeaD.x * ( 1.0 - smoothstep( 1.1, 2.2, cut ) ) * ( 1.0 - dry );
	float ps = st.x + uSeaC.x, t = ps + ${f(SHORE.skew)} * cos( ps );
	o.shore = ps;
	o.tall = st.y;
	float s1 = exp( ${f(SHORE.s)} * ( cos( t ) - 1.0 ) ) * A * st.y;
	o.h += s1;
	s1 *= - ${f(SHORE.s)} * sin( t ) * ( 1.0 - ${f(SHORE.skew)} * sin( ps ) );
	float k = ${f(SHORE.B / 2)} / sqrt( max( o.f, 0.0 ) + ${f(SHORE.f0)} );
	o.s += s1 * ( k * g + vec2( st.z, 0.0 ) );

	o.v = ${f(RUN.v0)} + ${f(RUN_A)} * max( 0.0, ${f(RUN.from)} - o.lip );
	o.t = log( o.v / ${f(RUN.v0)} ) * ${f(1 / RUN_A)};
	if ( o.flow > 0.0 ) {
		float A2 = ${f(RUN.a)} * o.flow * smoothstep( - 0.5, 5.0, o.lip ) * uSeaD.x;
		float p1 = ${f(TAU / RUN.beat)} * o.t - uSeaC.z + 1.5 * sin( q.x * 0.42 + 1.0 ), q1 = q.x * 1.27 + 0.9 * sin( o.t * 1.9 + q.x * 0.3 );
		float S1 = exp( cos( p1 ) - 1.0 ), R1 = 0.45 + 0.55 * cos( q1 ) * cos( q1 );
		o.h += A2 * S1 * R1;
		float dp = - sin( p1 ) * S1 * R1 * A2, dq = - 0.55 * sin( 2.0 * q1 ) * S1 * A2, kv = - ${f(TAU / RUN.beat)} / o.v;
		o.s += vec2( dp * ( kv * hd + 0.63 * cos( q.x * 0.42 + 1.0 ) ) + dq * 1.27, dp * kv );
	}
	o.s = lakeBack( o.s );
	return o;
}
/**
 * White water. A crest that has grown too steep breaks, and what it leaves stays
 * where it is, tears into lace and is gone before the next one comes. So for each
 * of the two longest waves: how long ago did its crest pass here, and how high was
 * everything THEN? No memory is needed for that, only the same sum at another time.
 * Returns how much foam, and how old it is.
 */
vec2 capAt( vec4 pA, float E, float push ) {
	const vec4 w = ${v4('w', 0)};
	const vec4 a = ${v4('a', 0)} / ${f(WAVES.slice(0, 4).reduce((n, w) => n + w.a, 0))};
	vec2 age = fract( - pA.xy * 0.15915494 ) * 6.2831853 / w.xy;
	float h1 = dot( a, exp( ${v4('s', 0)} * ( cos( pA + w * age.x ) - 1.0 ) ) );
	float h2 = dot( a, exp( ${v4('s', 0)} * ( cos( pA + w * age.y ) - 1.0 ) ) );
	vec2 k = smoothstep( vec2( 0.70 - push ), vec2( 0.92 - push ), vec2( h1, h2 ) ) * exp( - age * 0.75 );
	return ( k.x > k.y ? vec2( k.x, age.x ) : vec2( k.y, age.y ) ) * vec2( clamp( E, 0.0, 1.0 ), 1.0 );
}
/** When the crest of the shore's wave went by: seconds ago, and how tall that one was. */
vec2 brokeAt( vec2 q, float fs ) {
	vec3 st = shoreTurn( q, fs );
	float t = mod( st.x + uSeaC.x + ${f(CREST)}, 6.2831853 );
	return vec2( t * ${f(SHORE.T / TAU)}, 0.68 + 0.32 * sin( st.x * ${f(SHORE.k2)} + uSeaC.y - ${f(SHORE.k2)} * t + q.x * 0.09 ) );
}
`;
/** For the suites. */
export const debugWaves = { WAVES, SUM, set: (o) => { if (o.gusty !== undefined) gusty = o.gusty; } };
