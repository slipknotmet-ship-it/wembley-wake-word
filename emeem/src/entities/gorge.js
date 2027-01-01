import * as THREE from 'three';
import { giveLeaf, giveMatter, grain } from '../engine/matter.js';
import { createScanMaterial } from '../world/props.js';
import { FIELD } from '../world/ground.js';
import { load, loadImage, retry } from '../engine/assets.js';

/**
 * entities/gorge.js - the rock of the waterfall.
 *
 * It was worked out beforehand (tools/gorge/): the big forms by hand, everything
 * smaller out of scans of real cliffs, and on top of that what the sun, the sky and ten
 * thousand years of water do to such a place. What arrives here is a shape of
 * some thirty thousand points and four pictures of it, which no two metres share:
 *
 *   wall_d  its colour, with the moss and the stains
 *   wall_n  which way it faces, finer than the shape can say, and how deep in a crack it lies
 *   wall_w  where water runs (r), where moss grows (g), where it is loose stone (b)
 *   wall_l  how much sun (r) and sky (g) gets there, and how much light off the rock across the way (b)
 *
 * The sun stands still during the shot and in the same place at every hour, so its
 * shadows can be in a picture too, and have soft edges for nothing.
 *
 * NOBODY WAITS FOR IT. It is fetched once the first run has begun, and built a
 * piece at a time while the player is in the forest. Until it is there the gorge that
 * came with the game stands in its place (`old`).
 */

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** The stones a hand's breadth away: three of its own, and moss and gravel, which the forest has already. */
const TILES = ['gorge/rock_a', 'gorge/rock_b', 'gorge/rock_c', 'ground/moss', 'ground/scree'];
/** The smallest phones never fetched the last of those. */
const FEWER = [...TILES.slice(0, 4), 'ground/mountain'];

/* ------------------------------------------------------------ the stone */

const PARS = /* glsl */`
varying vec3 vPW; varying vec3 vQ; varying vec3 vPN;
uniform float uTime; uniform float uWet; uniform float uSnow;
uniform mediump sampler2DArray tStone;
vec3 gBounce = vec3( 0.0 ); vec3 gN; vec4 gAt; float gDamp;
// One look at a tile from the side that faces it most, and from a second side where two meet.
vec3 stoneAt( float layer, vec3 p, vec3 n, float size, inout vec3 tip ) {
	vec3 w = pow( abs( n ), vec3( 9.0 ) ); w /= w.x + w.y + w.z; p *= size;
	vec3 dx = dFdx( p ), dy = dFdy( p ); vec3 s = vec3( 0.0 );
	w = max( w - 0.12, 0.0 ); w /= w.x + w.y + w.z;
	if ( w.x > 0.0 ) { vec3 a = textureGrad( tStone, vec3( p.zy, layer ), dx.zy, dy.zy ).rgb; s += a * w.x; tip += vec3( 0.0, a.g - 0.5, a.r - 0.5 ) * w.x; }
	if ( w.y > 0.0 ) { vec3 a = textureGrad( tStone, vec3( p.xz, layer ), dx.xz, dy.xz ).rgb; s += a * w.y; tip += vec3( a.r - 0.5, 0.0, a.g - 0.5 ) * w.y; }
	if ( w.z > 0.0 ) { vec3 a = textureGrad( tStone, vec3( p.xy, layer ), dx.xy, dy.xy ).rgb; s += a * w.z; tip += vec3( a.r - 0.5, a.g - 0.5, 0.0 ) * w.z; }
	return s;
}
`;

/** Colour, and everything else that is known about the place while we are at it. */
const MAP = /* glsl */`
	{
		vec4 wd = texture2D( tWallD, vUvW ), wn = texture2D( tWallN, vUvW ), ww = texture2D( tWallW, vUvW ), wl = texture2D( tWallL, vUvW );
		vec2 p = ( wn.rg - 0.5 ) * 3.0; float r2 = dot( p, p ), o = ( 1.0 - r2 ) / ( 1.0 + r2 ); p *= 1.0 + o;
		gN = normalize( vec3( vOut.x * o + vOut.y * p.x, p.y, vOut.y * o - vOut.x * p.x ) );
		float away = length( vPW - cameraPosition );
		vec3 tip = vec3( 0.0 ); vec3 g = normalize( vPN );
		float broad = texture2D( tNoise, vQ.xy * 0.021 + vQ.z * 0.017 ).b, ragged = texture2D( tNoise, ( vQ.xy + vQ.zz ) * 0.11 ).a;
		float moss = smoothstep( 0.28, 0.72, ww.g + ( ragged - 0.5 ) * 0.5 ), loose = smoothstep( 0.35, 0.7, ww.b + ( ragged - 0.5 ) * 0.4 );
		float kind = smoothstep( 0.44, 0.56, broad + ( ragged - 0.5 ) * 0.25 );
		vec3 s = vec3( 0.0 ); vec3 t;
		float bare = 1.0 - max( moss, loose );
		if ( bare > 0.02 ) {
			if ( kind < 0.98 ) { t = vec3( 0.0 ); s += stoneAt( 0.0, vQ, g, 0.30, t ) * ( 1.0 - kind ) * bare; tip += t * ( 1.0 - kind ) * bare * 2.2; }
			if ( kind > 0.02 ) { t = vec3( 0.0 ); s += stoneAt( 1.0, vQ, g, 0.36, t ) * kind * bare; tip += t * kind * bare * 2.0; }
		}
		if ( loose > 0.02 ) { t = vec3( 0.0 ); float k = loose * ( 1.0 - moss ); s += stoneAt( 4.0, vQ, g, 0.42, t ) * k; tip += t * k * 2.0; }
		if ( moss > 0.02 ) { t = vec3( 0.0 ); s += stoneAt( 3.0, vQ, g, 0.55, t ) * moss; tip += t * moss * 2.0; }
		float near = MATTER_ON ? 1.0 - smoothstep( 7.0, 15.0, away ) : 0.0;
		if ( near > 0.01 && bare > 0.02 ) { t = vec3( 0.0 ); vec3 f = stoneAt( 2.0, vQ, g, 1.15, t ); s *= mix( 1.0, f.b * 2.0, near * bare * 0.7 ); tip += t * near * bare * 1.3; }
		// How wet: where it runs, and everywhere in the rain.
		gDamp = clamp( ww.r * ( 1.0 - moss * 0.7 ) + uWet * 0.7, 0.0, 1.0 );
		float l = clamp( s.b * 2.0, 0.25, 1.9 );
		diffuseColor.rgb = wd.rgb * mix( 1.0, l, mix( 0.85, 0.6, gDamp ) ) * mix( 1.0, 0.62, gDamp );
		gN = normalize( gN + tip * mix( 1.0, 0.55, gDamp ) );
		gRough = clamp( mix( 0.92 - 0.22 * l + 0.1 * moss, 0.13 + 0.16 * l, gDamp * ( 1.0 - 0.8 * moss ) ), 0.06, 1.0 );
		gOcc = max( 0.03, wl.g * wl.g ) * mix( 0.45, 1.0, wn.b ); gShine = 1.0 + gDamp * 0.6;
		gSun = wl.r; gBounce = diffuseColor.rgb * wl.b * wl.b * 0.5 * vec3( 1.0, 0.86, 0.66 );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.45, 0.8, gN.y ) * smoothstep( 0.1, 0.4, wl.g ) );
	}
`;

/** The same for what lies about: it has no picture of its own, so this makes one up from where it lies. */
const LOOSE = /* glsl */`
	{
		vec3 g = normalize( vPN ), tip = vec3( 0.0 ), t;
		float broad = texture2D( tNoise, vQ.xz * 0.045 + vQ.y * 0.03 ).b, ragged = texture2D( tNoise, ( vQ.xy + vQ.zz ) * 0.17 ).a;
		float away = length( vPW - cameraPosition );
		// The stream goes up and down: as high as it has been this week it is black, and below that slimy.
		float h = vQ.y + POOL + ( ragged - 0.5 ) * 0.7, low = 1.0 - smoothstep( 0.35, 0.95, h );
		float spray = exp( - length( max( abs( vQ.xz + vec2( 0.0, 2.0 ) ) - vec2( 7.0, 2.0 ), 0.0 ) ) * 0.22 );
		float moss = smoothstep( 0.42, 0.80, g.y * 0.62 + ( broad - 0.5 ) * 0.9 + ( ragged - 0.5 ) * 0.5 + spray * 0.12 ) * smoothstep( 0.5, 1.1, h ) * smoothstep( 0.15, 0.4, vLit.g );
		float kind = smoothstep( 0.42, 0.58, fract( vLit.a * 7.3 ) + ( ragged - 0.5 ) * 0.2 );
		vec3 s = vec3( 0.0 );
		if ( moss < 0.98 ) {
			t = vec3( 0.0 ); s = stoneAt( kind > 0.5 ? 1.0 : 0.0, vQ, g, 0.37, t ) * ( 1.0 - moss ); tip = t * ( 1.0 - moss ) * 2.2;
		}
		if ( moss > 0.02 ) { t = vec3( 0.0 ); s += stoneAt( 3.0, vQ, g, 0.6, t ) * moss; tip += t * moss * 2.0; }
		float near = MATTER_ON ? 1.0 - smoothstep( 8.0, 18.0, away ) : 0.0;
		if ( near > 0.01 ) { t = vec3( 0.0 ); vec3 f = stoneAt( 2.0, vQ, g, 1.25, t ); s *= mix( 1.0, f.b * 2.0, near * ( 1.0 - moss ) * 0.7 ); tip += t * near * ( 1.0 - moss ) * 1.4; }
		float l = clamp( s.b * 2.0, 0.22, 1.9 );
		gDamp = clamp( max( low, smoothstep( 0.35, 0.75, spray + ( ragged - 0.5 ) * 0.5 ) ) + uWet * 0.7, 0.0, 1.0 ) * ( 1.0 - moss * 0.6 );
		vec3 c = mix( vec3( 0.165, 0.150, 0.128 ), vec3( 0.205, 0.172, 0.130 ), broad ) * mix( 0.72, 1.2, ragged ) * ( 0.7 + 0.6 * vLit.a );
		c = mix( c, vec3( 0.030, 0.034, 0.018 ), ( 1.0 - smoothstep( 0.0, 0.35, h ) ) * 0.75 );
		c = mix( c, mix( vec3( 0.040, 0.062, 0.014 ), vec3( 0.092, 0.110, 0.024 ), ragged ), moss * 0.94 );
		diffuseColor.rgb = c * mix( 1.0, l, 0.85 ) * mix( 1.0, 0.45, gDamp );
		gN = normalize( g + tip * mix( 1.0, 0.6, gDamp ) );
		gRough = clamp( mix( 0.92 - 0.22 * l + 0.1 * moss, 0.11 + 0.16 * l, gDamp * ( 1.0 - 0.8 * moss ) ), 0.06, 1.0 );
		gOcc = max( 0.03, vLit.g * vLit.g ); gShine = 1.0 + gDamp * 0.6;
		gSun = vLit.r; gBounce = diffuseColor.rgb * vLit.b * vLit.b * 0.5 * vec3( 1.0, 0.86, 0.66 );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.45, 0.8, gN.y ) );
	}
`;

/** Stone that carries its own shadows. `loose`: what lies about, and not the wall. */
function createStone(tex, loose, DROP) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { ...FIELD };
  for (const k of Object.keys(tex)) uniforms[k] = { value: tex[k] };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPW; varying vec3 vQ; varying vec3 vPN;\n${loose ? 'attribute vec4 aLit; varying vec4 vLit;' : 'attribute vec2 aOut; attribute vec2 aAt; varying vec2 vOut; varying vec2 vUvW;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvQ = position; vPW = ( modelMatrix * vec4( position, 1.0 ) ).xyz; vPN = objectNormal; ${loose ? 'vLit = aLit;' : 'vUvW = aAt; vOut = aOut;'}`);
    s.fragmentShader = giveMatter(s.fragmentShader
      .replace('#include <common>', `#include <common>\n${loose ? 'varying vec4 vLit;' : 'varying vec2 vOut; varying vec2 vUvW;'} float gSun = 1.0;`)
      .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${loose ? '' : 'uniform sampler2D tWallD; uniform sampler2D tWallN; uniform sampler2D tWallW; uniform sampler2D tWallL;'}\n${PARS}`)
      .replace('#include <map_fragment>', loose ? LOOSE.replace(/POOL/g, DROP.toFixed(1)) : MAP)
      .replace('#include <normal_fragment_maps>', `normal = normalize( ( viewMatrix * vec4( gN, 0.0 ) ).xyz );\n${grain('vPW', 'gN', '2.4', '0.9')}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\nreflectedLight.directDiffuse += gBounce * directionalLights[ 0 ].color;\n#endif'))
      .replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color * gSun;');
  };
  m.customProgramCacheKey = () => (loose ? 'emeem-gorge-loose' : 'emeem-gorge');
  return m;
}

/** Ferns and scrub, each lit as the place is where it stands. */
function createGreen(assets, tex) {
  const m = new THREE.MeshLambertMaterial({ map: assets.tex[`${tex}_d`], alphaTest: 0.38, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLit; varying vec3 vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    s.fragmentShader = giveLeaf(s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLit;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vLit.b;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vLit.r; reflectedLight.indirectDiffuse *= vLit.g * vLit.g;'));
  };
  m.customProgramCacheKey = () => 'emeem-gorge-green';
  return m;
}

/* -------------------------------------------------------------- fetching */

/**
 * @param {object} ctx
 * @param {{DROP:number, FALL_HALF:number, old:THREE.Object3D}} o  old: what stands there until this does
 */
export function createGorge(ctx, { DROP, old }) {
  const { assets } = ctx;
  const props = ctx.world.props;
  const group = new THREE.Group();
  group.name = 'gorge';
  const log = { ready: false, began: 0, took: 0, steps: [], bytes: 0, error: '' };
  const renderer = () => ctx.engine.renderer;
  const level = () => (ctx.engine.level ?? 2);

  /** One thing at a time, with air between them, and the clock on each. */
  async function step(name, fn) {
    await wait(log.hurry ? 0 : 60);
    const a = performance.now();
    const r = fn();
    log.steps.push([name, +(performance.now() - a).toFixed(1)]);
    return r;
  }

  async function picture(name, srgb, max) {
    const img = await retry(() => loadImage(`assets/${name}.webp`));
    let src = img;
    const k = Math.min(1, max / img.width);
    // Opened on another thread, and only then handed to the graphics chip.
    try { src = await createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...(k < 1 ? { resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k), resizeQuality: 'medium' } : {}) }); } catch { /* as it is, then */ }
    const t = new THREE.Texture(src);
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = Math.min(4, renderer().capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    await step(name, () => renderer().initTexture(t));
    if (src.close) src.close();
    t.source.data = { width: src.width || img.width, height: src.height || img.height };
    return t;
  }

  /** The tiles, in one array. Moss and gravel come out of the forest's own pictures. */
  async function tiles(size, names) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d', { willReadFrequently: true });
    const data = new Uint8Array(size * size * 4 * names.length);
    for (let i = 0; i < names.length; i++) {
      const own = names[i].startsWith('gorge');
      const imgs = await Promise.all((own ? [''] : ['_nor', '_diff']).map((s) => retry(() => loadImage(`assets/${names[i]}${s}.webp`))));
      const at = i * size * size * 4;
      for (let k = 0; k < imgs.length; k++) {
        // In strips: reading a picture back is the one thing here that cannot be done elsewhere.
        for (let y = 0; y < size; y += 256) {
          await step(`${names[i]} ${y}`, () => {
            x.globalCompositeOperation = 'copy';
            const sy = imgs[k].height * y / size;
            x.drawImage(imgs[k], 0, sy, imgs[k].width, imgs[k].height * 256 / size, 0, 0, size, 256);
            const d = x.getImageData(0, 0, size, 256).data;
            const to = at + y * size * 4;
            if (!k) data.set(d, to);
            else for (let q = 0; q < d.length; q += 4) data[to + q + 2] = Math.min(255, (d[q] * 0.3 + d[q + 1] * 0.6 + d[q + 2] * 0.1) * 1.3);
          });
        }
      }
    }
    const t = new THREE.DataArrayTexture(data, size, size, names.length);
    t.format = THREE.RGBAFormat;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = Math.min(level() > 1 ? 4 : 1, renderer().capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    await step('tiles', () => renderer().initTexture(t));
    t.source.data.data = null;
    return t;
  }

  /* ---------------------------------------------------------- building */
  const parts = [];

  async function build() {
    log.began = performance.now();
    const [head, bin, { MeshoptDecoder }] = await Promise.all([
      retry(() => load('gorge/gorge.json', 'json')), retry(() => load('gorge/gorge.bin', 'arrayBuffer')), import('three/addons/libs/meshopt_decoder.module.js'),
    ]);
    await MeshoptDecoder.ready;
    const open = ([at, bytes, count, stride], index) => {
      const out = new Uint8Array(count * stride);
      const src = new Uint8Array(bin, at, bytes);
      if (index) MeshoptDecoder.decodeIndexBuffer(out, count, stride, src); else MeshoptDecoder.decodeVertexBuffer(out, count, stride, src);
      return out.buffer;
    };
    const points = (r) => {
      const p = new Uint16Array(open(r));
      const P = new Float32Array(r[2] * 3);
      const k = head.box.size / 16383;
      for (let i = 0; i < r[2]; i++) for (let q = 0; q < 3; q++) P[i * 3 + q] = p[i * 4 + q] * k + head.box.at[q];
      return P;
    };
    const small = level() < 1 ? 1024 : 2048;
    const [tWallD, tWallN, tWallW, tWallL] = [await picture('gorge/wall_d', true, small), await picture('gorge/wall_n', false, small), await picture('gorge/wall_w', false, small / 2), await picture('gorge/wall_l', false, small / 2)];
    const tStone = await tiles(level() < 1 ? 256 : level() < 2 ? 512 : 1024, level() < 1 ? FEWER : TILES);
    const stone = createStone({ tWallD, tWallN, tWallW, tWallL, tStone }, false, DROP);

    /* the wall */
    const W = head.wall;
    const pos = await step('points', () => points(W.p));
    const at = await step('places', () => {
      const g = new Uint16Array(open(W.uv));
      const n = W.uv[2];
      const uv = new Float32Array(n * 2);
      const out = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        uv[i * 2] = (g[i * 2] + 0.5) / head.grid[0];
        uv[i * 2 + 1] = (g[i * 2 + 1] + 0.5) / head.grid[1];
        const k = (g[i * 2] / (head.grid[0] - 1)) * (head.out.length - 1);
        const a = Math.min(head.out.length - 2, Math.floor(k));
        const t = head.out[a] + (head.out[a + 1] - head.out[a]) * (k - a);
        out[i * 2] = Math.cos(t);
        out[i * 2 + 1] = Math.sin(t);
      }
      return { uv, out };
    });
    const index = await step('faces', () => new Uint32Array(open(W.i, true)));
    const whole = new THREE.BufferGeometry();
    whole.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    whole.setAttribute('aAt', new THREE.BufferAttribute(at.uv, 2));
    whole.setAttribute('aOut', new THREE.BufferAttribute(at.out, 2));
    whole.setIndex(new THREE.BufferAttribute(index, 1));
    await step('facing', () => whole.computeVertexNormals());
    await step('bounds', () => whole.computeBoundingSphere());
    const wall = new THREE.Mesh(whole, stone);
    wall.name = 'gorge-wall';
    parts.push(wall);

    /* what has come down */
    const shapes = await step('stones', () => head.shapes.map((h) => {
      if (h.prop) return ['full', 'few'].map((_, k) => { const g = props.info[h.prop].lods[k]; return { p: g.attributes.position.array, n: g.attributes.normal.array, i: g.index.array, by: h.by }; });
      return [h.full, h.few].map((f) => ({ p: new Int16Array(open(f.p)), n: new Int8Array(open(f.n)), i: new Uint32Array(open(f.i, true)), by: 1 / 4000, four: true }));
    }));
    const light = new Uint8Array(open(head.stoneLight));
    const total = head.stoneLight[2];
    let faces = 0;
    for (const t of head.stones) faces += shapes[t[0]][t[1]].i.length;
    const P = new Float32Array(total * 3);
    const N = new Int8Array(total * 4);
    const I = new Uint32Array(faces);
    const m4 = new THREE.Matrix4();
    const m3 = new THREE.Matrix3();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s3 = new THREE.Vector3();
    let pi = 0;
    let ii = 0;
    for (let from = 0; from < head.stones.length; from += 24) {
      await step('stones laid', () => {
        for (const t of head.stones.slice(from, from + 24)) {
          const g = shapes[t[0]][t[1]];
          const n = g.p.length / (g.four ? 4 : 3);
          m4.compose(v.set(t[2], t[3], t[4]), q.setFromEuler(e.set(t[9], t[8], t[10], 'YXZ')), s3.set(t[5], t[6], t[7]));
          m3.getNormalMatrix(m4);
          const w = g.four ? 4 : 3;
          for (let i = 0; i < n; i++) {
            const at3 = (pi + i) * 3;
            const at4 = (pi + i) * 4;
            v.set(g.p[i * w] * g.by, g.p[i * w + 1] * g.by, g.p[i * w + 2] * g.by).applyMatrix4(m4);
            P[at3] = v.x; P[at3 + 1] = v.y; P[at3 + 2] = v.z;
            v.set(g.n[i * 4], g.n[i * 4 + 1], g.n[i * 4 + 2]).applyMatrix3(m3).normalize();
            N[at4] = v.x * 127; N[at4 + 1] = v.y * 127; N[at4 + 2] = v.z * 127;
            light[at4 + 3] = (t[11] - 0.5) * 255;
          }
          for (let k = 0; k < g.i.length; k++) I[ii + k] = g.i[k] + pi;
          pi += n;
          ii += g.i.length;
        }
      });
    }
    const heap = new THREE.BufferGeometry();
    heap.setAttribute('position', new THREE.BufferAttribute(P, 3));
    heap.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
    heap.setAttribute('aLit', new THREE.BufferAttribute(light, 4, true));
    heap.setIndex(new THREE.BufferAttribute(I, 1));
    const stones = new THREE.Mesh(heap, createStone({ tStone }, true, DROP));
    stones.name = 'gorge-stones';
    parts.push(stones);

    /* what has got a hold */
    await step('green', () => {
      const mats = {};
      head.kinds.forEach((kind, k) => {
        const list = head.green.filter((t) => t[0] === k);
        const info = props.info[kind];
        if (!list.length || !info) return;
        const g = info.lods[Math.min(1, info.lods.length - 1)].clone();
        const lit = new Float32Array(list.length * 3);
        const mesh = new THREE.InstancedMesh(g, mats[info.tex] || (mats[info.tex] = createGreen(assets, info.tex)), list.length);
        list.forEach((t, i) => {
          // It leans out of the wall, toward the light.
          mesh.setMatrixAt(i, m4.compose(v.set(t[1], t[2], t[3]), q.setFromEuler(e.set(t[7] * 0.5, t[5], -t[6] * 0.5)), s3.setScalar(t[4])));
          lit.set([t[8], t[9], 0.8 + 0.4 * ((i * 0.618) % 1)], i * 3);
        });
        g.setAttribute('aLit', new THREE.InstancedBufferAttribute(lit, 3));
        mesh.name = `gorge-${kind}`;
        parts.push(mesh);
      });
    });
    await step('trees', () => {
      const rim = [];
      head.trees.forEach((t, i) => {
        const [x, y, z, H, yaw, lean, pine, sun, sky] = t;
        const k = 0.5 + 0.3 * sun + 0.25 * sky;
        props.trees.put(rim, { x, y, z, yaw, H, wide: H * 0.058, foot: 0.026 * H, base: H * (pine ? 0.42 : 0.16), crown: pine ? 'pine_a' : i % 2 ? 'fir_a' : 'fir_b', trunk: i % 2, bend: 0.5 + lean * 2, bendDir: i, tint: [k, k, k], pine: !!pine });
      });
      const stand = new THREE.Group();
      props.trees.stand(rim, stand);
      stand.name = 'gorge-trees';
      parts.push(stand);
    });
    await step('log', () => {
      for (const t of head.logs) {
        const mesh = new THREE.Mesh(props.info[t.k].lods[0], createScanMaterial(assets, t.k, 0.35 + 0.4 * t.lit[0]));
        mesh.position.set(t.x, t.y, t.z);
        mesh.rotation.set(t.tip, t.yaw, 0, 'YXZ');
        mesh.scale.setScalar(t.r);
        mesh.name = 'gorge-log';
        parts.push(mesh);
      }
    });
  }

  /** Sends a shape to the graphics chip without anybody seeing it: a few dots of a picture that is thrown away. */
  async function rehearse() {
    const gl = renderer();
    const tiny = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    const plain = new THREE.MeshBasicMaterial({ colorWrite: false });
    const hall = new THREE.Scene();
    const eye = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    eye.position.set(0, -20, -30);
    eye.updateMatrixWorld();
    const apart = (fn) => { const was = gl.getRenderTarget(); gl.setRenderTarget(tiny); try { return fn(); } finally { gl.setRenderTarget(was); } };
    for (const p of parts) {
      const list = [];
      p.traverse((x) => { if (x.isMesh) list.push(x); });
      for (const x of list) {
        const d = new THREE.Mesh(x.geometry, plain);
        d.frustumCulled = false;
        hall.add(d);
        await step(`send ${p.name}`, () => apart(() => gl.render(hall, eye)));
        hall.remove(d);
      }
    }
    // The shaders, for the picture the scene is really drawn into.
    const root = new THREE.Group();
    root.add(...parts);
    const into = ctx.engine.lens && ctx.engine.lens.on;
    await wait(60);
    const a = performance.now();
    let p;
    if (into) p = apart(() => gl.compileAsync(root, ctx.engine.camera, ctx.engine.scene)); else p = gl.compileAsync(root, ctx.engine.camera, ctx.engine.scene);
    log.steps.push(['shaders', +(performance.now() - a).toFixed(1)]);
    await p;
    tiny.dispose();
    plain.dispose();
  }

  let begun = false;
  /** Called when a run begins. Only the first one has anything to do. */
  function wake(hurry) {
    if (begun) return;
    begun = true;
    log.hurry = !!hurry;
    wait(hurry ? 0 : 3000).then(build).then(rehearse).then(() => {
      for (const p of parts) group.add(p);
      group.traverse((x) => { if (x.isMesh) { x.castShadow = x.receiveShadow = false; } });
      old.visible = false;
      old.traverse((x) => { if (x.isMesh) x.geometry.dispose(); });
      log.took = performance.now() - log.began;
      log.ready = true;
    }).catch((e) => {
      // The gorge that came with the game is still standing there.
      log.error = String((e && e.stack) || e);
      console.warn(`gorge: ${log.error}`);
    });
  }

  return { group, wake, log, get ready() { return log.ready; } };
}
