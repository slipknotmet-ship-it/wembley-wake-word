import { seeThrough } from '../engine/see.js';
import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { FIELD } from './ground.js';
import { LYING } from '../engine/field.js';
import { settle, SNOW_ON, BURY_PARS } from './snow.js';
import { giveMatter, giveLeaf, grain, WIND_PARS } from '../engine/matter.js';
import { createTrees } from './trees.js';
import { fallsLipZ } from './biome.js';

/**
 * world/props.js - everything standing in the world, drawn by instancing.
 *
 * A chunk does not own meshes. It owns a list of ITEMS: "a pine, here, this
 * big, facing that way". This module owns one InstancedMesh per shape and
 * detail level, and refills them from those lists whenever the player has moved
 * a few metres. Three hundred trees are then two draw calls.
 *
 * Detail falls with distance: the scans are around a thousand triangles up
 * close and two hundred beyond `near` metres. Only the near set casts shadows,
 * because nothing further away lands inside the shadow box.
 */

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qt = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _ax = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/* ----------------------------------------------------------- materials */

/**
 * Shared patch: contact shading at the foot of things, snow that settles on
 * whatever faces up, and a darkening when it rains. Solid things get the scan's
 * own roughness and grain (engine/matter.js); leaves get light that comes
 * through as well as off.
 */
function patch(mat, o = {}) {
  const uniforms = { ...FIELD, ...(o.uniforms || {}) };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPW; varying vec3 vPN; varying float vHash;
        uniform float uTime;
        ${o.vertexPars || ''}`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vec4 pw = vec4( transformed, 1.0 );
        vec3 pn = objectNormal;
        vHash = 0.0;
        #ifdef USE_INSTANCING
          pw = instanceMatrix * pw;
          vec3 isc = vec3( dot( instanceMatrix[0].xyz, instanceMatrix[0].xyz ), dot( instanceMatrix[1].xyz, instanceMatrix[1].xyz ), dot( instanceMatrix[2].xyz, instanceMatrix[2].xyz ) );
          pn = mat3( instanceMatrix ) * ( pn / isc );
          vHash = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        #endif
        vPW = ( modelMatrix * pw ).xyz;
        vPN = normalize( mat3( modelMatrix ) * pn );
        ${o.vertex || ''}`);
    let frag = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPW; varying vec3 vPN; varying float vHash;
        uniform float uTime; uniform float uWet; uniform float uSnow;
        ${o.fragmentPars || ''}`)
      .replace('#include <map_fragment>', /* glsl */`
        ${o.mapFragment || '#include <map_fragment>'}
        ${o.afterMap || ''}
        ${o.ao === 0 ? '' : `diffuseColor.rgb *= mix( ${(o.ao ?? 0.42).toFixed(2)}, 1.0, smoothstep( -0.05, ${(o.aoH ?? 0.55).toFixed(2)}, vPW.y ) );`}
        diffuseColor.rgb *= mix( 1.0, 0.62, uWet );
        ${o.snow === 0 ? '' : `{
          ${settle('vPW', 'normalize( vPN )', o.snow ?? 0.45, !!o.leaf)}
          // White ground lights from below what earth would leave black.
          diffuseColor.rgb *= 1.0 + uSnow * ( 1.1 - 1.1 * normalize( vPN ).y );
          diffuseColor.rgb = mix( diffuseColor.rgb, ${SNOW_ON}, sn );
        }`}`);
    if (o.leaf) {
      frag = frag
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
      frag = giveLeaf(frag);
    } else {
      frag = giveMatter(frag).replace('#include <normal_fragment_maps>', /* glsl */`
        ${o.normalFragment || '#include <normal_fragment_maps>'}
        ${grain('vPW', 'vPN', (o.grain ?? 2.4).toFixed(2), (o.grit ?? 0.9).toFixed(2))}
        // Rain fills in what made a thing rough, and runs off whatever is steep.
        gRough = mix( gRough, gRough * 0.30 + 0.20, uWet * smoothstep( -0.5, 0.5, normalize( vPN ).y ) );
        ${o.snow === 0 ? '' : 'gRough = mix( gRough, 0.6, uSnow * step( 0.6, normalize( vPN ).y ) );'}`);
    }
    if (o.outgoing) frag = frag.replace('#include <opaque_fragment>', `${o.outgoing}\n#include <opaque_fragment>`);
    if (o.display) frag = frag.replace('#include <fog_fragment>', `${o.display}\n#include <fog_fragment>`);
    shader.fragmentShader = frag;
  };
  mat.customProgramCacheKey = () => `emeem-prop-${o.key || 'plain'}`;
  return mat;
}

/** Recovers the coverage that thin leaves lose as their texture shrinks. */
const mipCoverage = (w, h, k) => /* glsl */`{
  vec2 tx = vMapUv * vec2( ${w}.0, ${h}.0 );
  vec2 dx = dFdx( tx ), dy = dFdy( tx );
  float da = max( dot( dx, dx ), dot( dy, dy ) ), db = min( dot( dx, dx ), dot( dy, dy ) );
  diffuseColor.a *= 1.0 + ${k} * max( 0.0, 0.5 * log2( min( da, db * 16.0 ) + 1e-6 ) );
  // A card seen edge-on is a line, and a line of leaves breaks up into dots
  // hanging in the air. The other cards of the same plant are facing you.
  diffuseColor.a *= 1.0 - smoothstep( 49.0, 225.0, da / max( db, 1e-6 ) );
}`;

/** Projects a tiling texture from three sides, for shapes that carry no uvs. */
const triplanar = (scale) => ({
  mapFragment: /* glsl */`
    vec3 tw = pow( abs( normalize( vPN ) ), vec3( 5.0 ) ); tw /= tw.x + tw.y + tw.z;
    vec3 tp = vPW * ${scale.toFixed(3)};
    diffuseColor *= texture2D( map, tp.zy ) * tw.x + texture2D( map, tp.xz ) * tw.y + texture2D( map, tp.xy ) * tw.z;`,
  normalFragment: /* glsl */`{
    vec3 wn = normalize( vPN );
    vec4 a = texture2D( normalMap, tp.zy ), b = texture2D( normalMap, tp.xz ), c = texture2D( normalMap, tp.xy );
    vec2 ro = a.ba * tw.x + b.ba * tw.y + c.ba * tw.z;
    gRough = ro.x; gOcc = ro.y;
    a.xy = a.xy * 2.0 - 1.0; b.xy = b.xy * 2.0 - 1.0; c.xy = c.xy * 2.0 - 1.0;
    wn = normalize( wn + vec3( 0.0, a.y, a.x ) * tw.x + vec3( b.x, 0.0, b.y ) * tw.y + vec3( c.x, c.y, 0.0 ) * tw.z );
    normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
  }`,
});

/** The waterfall's gorge: rock from three sides, moss on the ledges, dark where it is wet. */
export function createCliffMaterial(assets) {
  const tri = triplanar(0.115);
  const m = new THREE.MeshLambertMaterial({ map: assets.tex.cliff_d, normalMap: assets.tex.cliff_n, color: 0xf2efe8, side: THREE.DoubleSide });
  return patch(m, {
    key: 'cliff', ...tri, ao: 0, snow: 0,
    vertexPars: 'attribute vec3 aWet; varying vec3 vWet;',
    vertex: 'vWet = aWet;',
    fragmentPars: 'varying vec3 vWet;',
    afterMap: `{
      float up = normalize( vPN ).y;
      float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
      float mo = smoothstep( 0.25, 0.70, up + ( lum - 0.18 ) * 1.4 );
      diffuseColor.rgb = mix( diffuseColor.rgb * 1.25, lum * vec3( 0.62, 0.86, 0.26 ) + vec3( 0.012, 0.022, 0.004 ), mo * 0.86 );
      diffuseColor.rgb *= mix( 1.0, 0.42, vWet.x ) * mix( 1.0, 0.66, vWet.y * vWet.y );
    }`,
  });
}

/** One of the scans, for a set piece that does not stand at ground level. */
export function createScanMaterial(assets, tex, tone, leaf) {
  const T = assets.tex;
  const o = leaf
    ? { map: T[`${tex}_d`], alphaTest: 0.38, side: THREE.DoubleSide }
    : { map: T[`${tex}_d`], normalMap: T[`${tex}_n`] };
  const m = new THREE.MeshLambertMaterial(o);
  m.color.setScalar(tone);
  return patch(m, { key: leaf ? 'set-leaf' : 'set-rock', ao: 0, snow: 0, leaf });
}

function buildMaterials(assets) {
  const T = assets.tex;
  const M = {};
  const lambert = (o) => new THREE.MeshLambertMaterial(o);
  for (const k of ['rockA', 'rockB', 'rockC', 'rockD', 'log1', 'log2', 'stump', 'branch', 'car', 'barrier1', 'barrier2', 'barrel', 'tyre', 'bin', 'hydrant', 'bench', 'trash', 'carton', 'crate', 'buoy', 'roots']) {
    // The cover over a parked car is black, and black has no folds.
    const cloth = k === 'car';
    M[k] = patch(lambert({ map: T[`${k}_d`], normalMap: T[`${k}_n`] }), { key: cloth ? 'cloth' : 'solid', afterMap: cloth ? 'diffuseColor.rgb *= 1.8;' : '', ao: 0.40, aoH: 0.5 });
  }
  for (const k of ['fern', 'weed', 'shrub', 'bush', 'flower']) {
    M[k] = patch(lambert({ map: T[`${k}_d`], alphaTest: 0.38, side: THREE.DoubleSide, alphaToCoverage: true }), {
      key: `leaf-${k}`, leaf: true, vertexPars: WIND_PARS, ao: 0.34, aoH: k === 'shrub' ? 0.9 : 0.35, snow: 0.3,
      vertex: `#ifdef USE_INSTANCING
        { float b = max( vPW.y, 0.0 ); transformed.xz += ( 1.0 + 2.6 * gustAt( vPW.xz ) ) * vec2( 0.018, 0.010 ) * sin( uTime * 2.1 + vPW.x * 0.9 + vPW.z * 0.6 + position.x * 3.0 ) * min( b, 1.4 ); }
      #endif`,
      afterMap: mipCoverage(k === 'bush' ? 1024 : 512, k === 'bush' ? 1024 : 512, 0.28),
    });
  }
  M.concrete = patch(lambert({ map: T.concrete_d, normalMap: T.concrete_n, color: 0xc9c6c0 }), { key: 'concrete', grain: 3.1, grit: 1.5, ...triplanar(0.42), ao: 0.45, aoH: 0.8 });
  // [seams] What the sea wall and the gate posts are cut from, and what the rails are made of.
  M.granite = patch(lambert({ map: T.concrete_d, normalMap: T.concrete_n, color: 0xd6d1cb }), {
    key: 'granite', grain: 3.1, grit: 0.6, ...triplanar(0.33), ao: 0.5, aoH: 0.4, snow: 0.55,
    afterMap: `{
      // Every stone is a little different, and up close it is grains: pale, grey, pink and black.
      vec3 gc = floor( vPW * 140.0 );
      float g1 = fract( sin( dot( gc, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
      float near = clamp( 1.6 - length( fwidth( vPW ) ) * 90.0, 0.0, 1.0 );
      diffuseColor.rgb *= mix( vec3( 1.0 ), g1 > 0.86 ? vec3( 0.45, 0.45, 0.48 ) : g1 > 0.62 ? vec3( 1.20, 1.10, 1.03 ) : vec3( 1.0 ), near * 0.8 );
    }`,
  });
  M.iron = patch(lambert({ color: 0x1d2022 }), { key: 'iron', ao: 0, snow: 0.5, grain: 5.0, grit: 0.5 });
  M.lamp = patch(lambert({ map: T.lamp_d, normalMap: T.lamp_n }), {
    key: 'lamp', ao: 0.5, uniforms: { uNightP: NIGHT },
    fragmentPars: 'uniform float uNightP;',
    // The lantern itself: the top of the post, once it is dark enough to need it.
    outgoing: 'outgoingLight += vec3( 3.2, 2.0, 0.95 ) * uNightP * smoothstep( 4.4, 4.7, vPW.y ) * ( 1.0 - smoothstep( 5.6, 5.8, vPW.y ) );',
  });
  for (const k of ['fac0', 'fac1']) {
    M[k] = patch(lambert({ map: T[`${k}_d`], normalMap: T[`${k}_n`] }), {
      key: 'facade', ao: 0.5, aoH: 1.6, snow: 0.7, grain: 2.6, grit: 0.7, uniforms: { ...SKY, uNightP: NIGHT },
      fragmentPars: `uniform float uNightP; float gGlass;
#ifndef USE_FOG
${SKY_PARS}
#endif
`,
      afterMap: 'gGlass = smoothstep( 0.12, 0.5, ( 1.0 - sampledDiffuseColor.a ) / 0.6 ); diffuseColor.a = 1.0;',
      // Window panes are little mirrors by day, and one in five is lit at night.
      display: `{
        vec3 vd = normalize( vPW - cameraPosition );
        // Old glass is never flat, and no two panes hang quite alike.
        vec2 pane = floor( vMapUv * vec2( 16.0, 8.0 ) ) + floor( vHash * 90.0 );
        vec3 tip = ! MATTER_ON ? vec3( 0.0 ) : vec3( fract( sin( dot( pane, vec2( 12.7, 78.2 ) ) ) * 4375.5 ), fract( sin( dot( pane, vec2( 63.7, 10.9 ) ) ) * 2345.7 ), 0.0 ) - vec3( 0.5, 0.5, 0.0 );
        vec3 rf = reflect( vd, normalize( normalize( vPN ) + tip.xyx * 0.14 ) );
        vec3 sk = skyAt( normalize( vec3( rf.x, abs( rf.y ) + 0.05, rf.z ) ), 2.0 );
        float fr = 0.22 + 0.6 * pow( 1.0 - abs( dot( vd, normalize( vPN ) ) ), 3.0 );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, sk, gGlass * fr );
        vec2 cell = floor( vMapUv * vec2( 8.0, 4.0 ) );
        float lit = step( 0.80, fract( sin( dot( cell + floor( vHash * 90.0 ), vec2( 41.3, 289.1 ) ) ) * 9751.33 ) );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 1.0, 0.74, 0.38 ), gGlass * lit * uNightP * 0.85 );
      }`,
    });
  }
  // Soft dark patches where things meet the ground, beyond the shadow map's reach.
  M.contact = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, opacity: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // On snow there is less of it: white ground sends the light in from below.
  M.contact.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, LYING);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vC;\nvarying float vDim;\n${BURY_PARS}`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vC = position.xz;
        vec4 mid = vec4( 0.0, 0.0, 0.0, 1.0 );
        #ifdef USE_INSTANCING
          mid = instanceMatrix * mid;
        #endif
        vDim = 0.62 * shadeLeft( ( modelMatrix * mid ).xz );`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;\nvarying float vDim;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nfloat cr = 1.0 - smoothstep( 0.35, 1.0, length( vC ) );\ngl_FragColor.a = cr * cr * vDim;')
      // Fading a shadow into the sky colour would paint a bright disc.
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, length( vFogDir ) );\n#endif');
  };
  M.contact.customProgramCacheKey = () => 'emeem-contact';
  M.pool = new THREE.MeshBasicMaterial({ color: 0xffb45e, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  M.pool.onBeforeCompile = (s) => {
    s.uniforms.uNightP = NIGHT;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;\nuniform float uNightP;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nfloat cr = max( 0.0, 1.0 - length( vC ) );\ngl_FragColor.a = cr * cr * 0.55 * uNightP;');
  };
  M.pool.customProgramCacheKey = () => 'emeem-lamp-pool';
  return M;
}

/** 1 when it is dark enough for lights to be on. Shared by lamps and windows. */
export const NIGHT = { value: 0 };

/* ------------------------------------------------------------ geometry */

/** A sand ridge: long, low, steeper on one side, feathering to nothing at the rim. */
function duneProfile(r, a) {
  const x = 1 - r;
  const h = x * x * (3 - 2 * x);
  return Math.max(0, h * (1 + 0.10 * Math.sin(a * 3 + r * 4) * r));
}

/**
 * Height of the dune mesh over a point of its own unit disc, for feet. The mesh
 * leans a little to +z, so the ring a point lies on is found by stepping back.
 */
export function duneHeight(u, v) {
  let r = Math.hypot(u, v);
  if (r >= 1.1) return 0;
  let w = v;
  for (let i = 0; i < 3; i++) {
    const k = 1 - Math.min(1, r);
    w = v - 0.10 * k * k;
    r = Math.hypot(u, w);
  }
  return r >= 1 ? 0 : duneProfile(r, Math.atan2(w, u));
}

/** R rings of S. The ones you run over are fine, the ones in the distance are not. */
function duneGeometry(R = 9, S = 26) {
  const P = [0, 1, 0];
  const I = [];
  for (let j = 1; j <= R; j++) {
    for (let i = 0; i < S; i++) {
      const a = (i / S) * Math.PI * 2;
      const r = j / R;
      const lean = 0.10 * (1 - r) * (1 - r);
      P.push(Math.cos(a) * r, j === R ? -0.02 : duneProfile(r, a), Math.sin(a) * r + lean);
    }
  }
  for (let i = 0; i < S; i++) I.push(0, 1 + ((i + 1) % S), 1 + i);
  for (let j = 0; j < R - 1; j++) {
    for (let i = 0; i < S; i++) {
      const a = 1 + j * S + i;
      const b = 1 + j * S + ((i + 1) % S);
      I.push(a, b, a + S, a + S, b, b + S);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/**
 * A fallen log gives way until it lies on the ground. The scans are crooked: laid down
 * by their thickness, one end touched and the rest hung in the air, which brown earth
 * hides and snow does not. So every stretch of it is let down to where the ground is.
 * `fat` is how much thicker than its collider it is drawn: see placeLog in world.js.
 * These are copies: the dead tree at the falls is the same scan, and that one leans.
 */
function settleLog(log, fat) {
  const N = 24, [L, h, d] = log.size, low = new Float32Array(N + 1).fill(Infinity);
  const a = log.lods[0].attributes.position, bin = (x) => Math.min(N, Math.max(0, (x / L + 0.5) * N));
  for (let i = 0; i < a.count; i++) { const k = Math.round(bin(a.getX(i))); low[k] = Math.min(low[k], a.getY(i)); }
  for (let k = 0; k <= N; k++) if (low[k] === Infinity) low[k] = k ? low[k - 1] : a.getY(0);
  // It bends, it does not break: what one stretch does the next ones follow.
  for (let n = 0; n < 6; n++) { const was = low.slice(); for (let k = 0; k <= N; k++) low[k] = (was[Math.max(0, k - 1)] + was[k] * 2 + was[Math.min(N, k + 1)]) / 4; }
  const floor = -0.92 * ((h + d) / 4) / fat - 0.06 * h;      // and a little way into it
  const lods = log.lods.map((g) => g.clone());
  for (const g of lods) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = bin(p.getX(i)), k = Math.min(N - 1, Math.floor(u)); p.setY(i, p.getY(i) + floor - (low[k] + (low[k + 1] - low[k]) * (u - k))); }
    p.needsUpdate = true;
    g.computeBoundingSphere(); g.computeBoundingBox();
  }
  return lods;
}

/** A building: `bx` by `bz` window bays, four storeys, a cornice and a flat roof. */
function buildingGeometry(bx, bz, shift) {
  const P = [];
  const N = [];
  const U = [];
  const I = [];
  const quad = (a, b, c, d, n, uv) => {
    const i = P.length / 3;
    P.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) N.push(...n);
    U.push(...uv);
    I.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const H = 1;
  const wall = (x0, z0, x1, z1, n, bays, off) => {
    const u0 = off / 4;
    const u1 = (off + bays) / 4;
    quad([x0, 0, z0], [x1, 0, z1], [x1, H, z1], [x0, H, z0], n, [u0, 0, u1, 0, u1, 1, u0, 1]);
  };
  wall(-0.5, 0.5, 0.5, 0.5, [0, 0, 1], bx, shift);
  wall(0.5, 0.5, 0.5, -0.5, [1, 0, 0], bz, shift + 2);
  wall(0.5, -0.5, -0.5, -0.5, [0, 0, -1], bx, shift + 1);
  wall(-0.5, -0.5, -0.5, 0.5, [-1, 0, 0], bz, shift + 3);
  // Cornice: a lip round the top, textured from the dark band of the crown.
  const e = 0.5 + 0.10 / bx;
  const f = 0.5 + 0.10 / bz;
  const y0 = 0.962;
  const y1 = 1.012;
  const cu = [0.02, 0.965, 0.23, 0.965, 0.23, 0.995, 0.02, 0.995];
  quad([-e, y0, f], [e, y0, f], [e, y1, f], [-e, y1, f], [0, 0, 1], cu);
  quad([e, y0, f], [e, y0, -f], [e, y1, -f], [e, y1, f], [1, 0, 0], cu);
  quad([e, y0, -f], [-e, y0, -f], [-e, y1, -f], [e, y1, -f], [0, 0, -1], cu);
  quad([-e, y0, -f], [-e, y0, f], [-e, y1, f], [-e, y1, -f], [-1, 0, 0], cu);
  quad([-e, y1, f], [e, y1, f], [e, y1, -f], [-e, y1, -f], [0, 1, 0], cu);
  quad([-e, y0, -f], [e, y0, -f], [e, y0, f], [-e, y0, f], [0, -1, 0], cu);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

/** A cast block with worn, bevelled edges. */
function blockGeometry() {
  const b = 0.06;
  const s = new THREE.Shape();
  s.moveTo(-1 + b, -1); s.lineTo(1 - b, -1); s.lineTo(1, -1 + b); s.lineTo(1, 1 - b);
  s.lineTo(1 - b, 1); s.lineTo(-1 + b, 1); s.lineTo(-1, 1 - b); s.lineTo(-1, -1 + b); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1 - b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, steps: 1 });
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

/* ------------------------------------------------------------- the field */

export function createProps(ctx, assets, groundMaterial) {
  const group = new THREE.Group();
  group.name = 'props';
  group.matrixAutoUpdate = false;
  const M = buildMaterials(assets);
  const G = assets.props;
  /** @type {Object<string, {near:object, far:object|null, max:number}>} */
  const kinds = {};
  const batches = [];

  function batch(geo, mat, cap, cast, receive) {
    // Each batch owns its geometry's draw range but shares its buffers.
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = !!cast;
    mesh.receiveShadow = receive !== false;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    const b = { mesh, cap, n: 0 };
    batches.push(b);
    return b;
  }

  /**
   * @param {string} name
   * @param {THREE.BufferGeometry} near
   * @param {THREE.BufferGeometry|null} far  null: one level of detail
   * @param {THREE.Material} mat
   * @param {{max?:number, cap?:number, cast?:boolean, receive?:boolean, lod?:number, order?:number}} [o]
   *   max - metres beyond which it is not drawn at all
   *   lod - multiplies the tier's near distance
   */
  function kind(name, near, far, mat, o = {}) {
    const cap = o.cap || 96;
    const k = {
      near: batch(near, mat, Math.min(cap, o.nearCap || 64), o.cast !== false, o.receive),
      far: batch(far || near, mat, cap, false, o.receive),
      max: o.max || 130,
      lod: o.lod || 1,
    };
    if (o.order !== undefined) { k.near.mesh.renderOrder = o.order; k.far.mesh.renderOrder = o.order; }
    k.near.mesh.name = `${name} near`;
    k.far.mesh.name = `${name} far`;
    kinds[name] = k;
  }

  for (const [key, p] of Object.entries(G)) {
    const o = { cap: 96 };
    if (p.mode === 'rock') { o.cap = 160; }
    if (/^(fern|weed)/.test(key)) { o.max = 48; o.lod = 0.55; o.cap = 160; o.cast = false; }
    if (/^flower/.test(key)) { o.max = 44; o.lod = 0.5; o.cap = 160; o.cast = false; }
    if (/^(trash|carton|buoy|hydrant|bin1|bench)$/.test(key)) o.max = 90;
    if (/^bush/.test(key)) { o.max = 70; o.lod = 0.55; }
    if (/^shrub/.test(key)) { o.max = 100; o.lod = 0.8; }
    if (/^branch/.test(key)) { o.max = 42; o.lod = 0.8; }
    if (key === 'log1') o.lod = 1.4;
    if (key === 'car') o.lod = 1.5;
    const lods = key === 'log1' ? settleLog(p, 1.06) : key === 'log2' ? settleLog(p, 1) : p.lods;
    kind(key, lods[0], lods[1], M[p.tex], o);
  }
  kind('dune', duneGeometry(), duneGeometry(5, 18), groundMaterial, { cap: 200, nearCap: 80 });
  kind('block', blockGeometry(), null, M.concrete, { cap: 120, lod: 1.6 });
  // A building between the camera and the hand opens up around the hand.
  seeThrough(M.fac0);
  seeThrough(M.fac1);
  [['fac0', 2, 1, 0], ['fac1', 2, 2, 1], ['fac0', 1, 2, 2], ['fac1', 1, 1, 0], ['fac0', 2, 2, 3], ['fac1', 1, 2, 2]].forEach(([mat, bx, bz, sh], i) => {
    kind(`bld${i}`, buildingGeometry(bx, bz, sh), null, M[mat], { cap: 60, lod: 2.4 });
    kinds[`bld${i}`].bays = [bx, bz];
  });
  const trees = createTrees(assets, group);
  const disc = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  kind('contact', disc, null, M.contact, { cap: 700, nearCap: 8, lod: 0, cast: false, receive: false, order: 0.5 });
  kind('pool', disc, null, M.pool, { cap: 60, nearCap: 8, lod: 0, cast: false, receive: false, order: 0.6, max: 80 });

  /**
   * Adds one thing to a chunk's list.
   * @param {Array} items
   * @param {string} name
   * @param {number} r  how far it reaches, for culling at the screen edge
   * @param {{lean?:number, leanDir?:number, tint?:number[]}} [o]
   */
  function put(items, name, x, y, z, sx, sy, sz, yaw, r, o) {
    _q.setFromAxisAngle(UP, yaw);
    if (o && o.lean) {
      _ax.set(Math.cos(o.leanDir || 0), 0, Math.sin(o.leanDir || 0));
      _q.premultiply(_qt.setFromAxisAngle(_ax, o.lean));
    }
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    const k = kinds[name];
    items.push({ k, m: new Float32Array(_m.elements), x, z, r, c: (o && o.tint) || null });
  }

  /**
   * The ground a stone really covers at this yaw and size, from its own
   * silhouette. Writes [centre x, centre z, half x, half z] to `out`.
   */
  function footprint(key, sx, sz, yaw, out) {
    const pos = (G[key].lods[1].attributes.position.count ? G[key].lods[1] : G[key].lods[0]).attributes.position.array;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] < 0.12) continue;             // below ground: not part of what you meet
      const x = pos[i] * sx;
      const z = pos[i + 2] * sz;
      const wx = x * c + z * s;
      const wz = -x * s + z * c;
      if (wx < x0) x0 = wx;
      if (wx > x1) x1 = wx;
      if (wz < z0) z0 = wz;
      if (wz > z1) z1 = wz;
    }
    out[0] = (x0 + x1) / 2;
    out[1] = (z0 + z1) / 2;
    out[2] = (x1 - x0) / 2;
    out[3] = (z1 - z0) / 2;
    return out;
  }

  /**
   * Refills every batch from the chunks' lists.
   * @param {Iterable<{items:Array}>} chunks
   * @param {number} px player x
   * @param {number} pz player z
   * @param {{near:number, far:number, tan:number, free:boolean}} view
   *   tan  - tangent of half the horizontal field of view
   *   cutZ - further on than this, nothing past the edge of the falls is drawn
   *   free - the camera may be pointing anywhere: do not cull by heading
   */
  /** A stone this small for its distance is a pixel or two in the haze, and costs as much as a boulder. */
  const SPECK = 0.0055;
  function fill(chunks, px, pz, view) {
    for (let i = 0; i < batches.length; i++) batches[i].n = 0;
    const camZ = pz + 5.4;
    trees.begin(view, px, pz);
    for (const chunk of chunks) {
      const items = chunk.items;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.z < view.cutZ && it.z < fallsLipZ(it.x)) continue;
        const k = it.k;
        const dx = it.x - px;
        const dz = it.z - pz;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d - it.r > (k ? k.max : 130) || d - it.r > view.far || it.r < d * SPECK) continue;
        if (!view.free) {
          // The heading never changes, so "in front" is just -z. A tree twenty
          // metres behind still throws its shadow into the picture.
          const ahead = camZ - it.z;
          if (ahead + it.r < -17) continue;
          if (Math.abs(dx) - it.r > 11 + Math.max(0, ahead) * view.tan) continue;
        }
        if (!k) { trees.see(it, px, pz); continue; }       // trees look after themselves
        const near = d - it.r * 0.5 < view.near * k.lod;
        let b = near ? k.near : k.far;
        if (b.n >= b.cap) { b = k.far; if (b.n >= b.cap) continue; }
        const j = b.n++;
        b.mesh.instanceMatrix.array.set(it.m, j * 16);
        const c = b.mesh.instanceColor.array;
        if (it.c) { c[j * 3] = it.c[0]; c[j * 3 + 1] = it.c[1]; c[j * 3 + 2] = it.c[2]; } else { c[j * 3] = c[j * 3 + 1] = c[j * 3 + 2] = 1; }
      }
    }
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i];
      const m = b.mesh;
      m.count = b.n;
      m.visible = b.n > 0;
      if (b.n === 0) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, b.n * 16);
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.clearUpdateRanges();
      m.instanceColor.addUpdateRange(0, b.n * 3);
      m.instanceColor.needsUpdate = true;
    }
    trees.done();
  }

  return { group, kinds, kind, put, fill, footprint, trees, info: G, materials: M };
}
