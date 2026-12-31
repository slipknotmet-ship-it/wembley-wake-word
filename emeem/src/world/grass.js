import * as THREE from 'three';
import { FIELD, FIELD_PARS } from './ground.js';
import { giveLeaf, WIND_PARS } from '../engine/matter.js';

/**
 * world/grass.js - a field of real grass that travels with you.
 *
 * One draw call. Every tuft has a fixed address in a repeating tile, and the
 * vertex shader slides that tile under the player in whole steps, so a tuft
 * stays exactly where it is in the world until it leaves behind you and turns
 * up again ahead. Nothing is rebuilt and nothing is uploaded.
 *
 * Which grass grows, how thickly and how tall is decided per tuft from the
 * same biome and lake fields the ground uses.
 */
const SIZE = 46;
export const GRASS_SIZE = SIZE;

export function createGrass(assets, count, falls) {
  const base = new THREE.BufferGeometry();
  // Two crossed cards, each split once so the wind can bend it.
  const P = [];
  const U = [];
  const I = [];
  for (let q = 0; q < 2; q++) {
    const c = Math.cos((q * Math.PI) / 2);
    const s = Math.sin((q * Math.PI) / 2);
    const b = P.length / 3;
    for (let y = 0; y <= 2; y++) {
      for (let x = 0; x <= 1; x++) {
        P.push((x - 0.5) * c, y / 2, (x - 0.5) * s);
        U.push(x, y / 2);
      }
    }
    for (let y = 0; y < 2; y++) I.push(b + y * 2, b + y * 2 + 1, b + y * 2 + 2, b + y * 2 + 2, b + y * 2 + 1, b + y * 2 + 3);
  }
  base.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  base.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  base.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  base.setIndex(I);

  const max = 6500;
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, base.attributes[k]);
  const a = new Float32Array(max * 4);
  let seed = 9137;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < max; i++) {
    a[i * 4] = rnd() * SIZE;
    a[i * 4 + 1] = rnd() * SIZE;
    a[i * 4 + 2] = rnd();
    a[i * 4 + 3] = rnd();
  }
  geo.setAttribute('aTuft', new THREE.InstancedBufferAttribute(a, 4));
  geo.instanceCount = Math.min(max, count);

  const uniforms = {
    ...FIELD,
    uCentre: { value: new THREE.Vector2() },
    uFeet: { value: new THREE.Vector4(0, 0, 0, 0) },   // player x,z then the Protector x,z
    uFalls: { value: falls },                          // z of the falls lip, and how deep the void is
  };
  const m = new THREE.MeshLambertMaterial({
    map: assets.tex.grass, alphaTest: 0.36, side: THREE.DoubleSide, alphaToCoverage: true,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aTuft;
        uniform vec2 uCentre;
        uniform vec4 uFeet;
        uniform vec2 uFalls;
        varying vec3 vTone;
        varying float vUp;
        varying float vRoot;
        ${WIND_PARS}
        const float gWide[ 6 ] = float[ 6 ]( 0.952, 0.62, 0.68, 0.99, 0.80, 0.99 );
        ${FIELD_PARS}`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec2 g = mod( aTuft.xy - uCentre + ${(SIZE / 2).toFixed(1)}, ${SIZE.toFixed(1)} ) - ${(SIZE / 2).toFixed(1)};
        float rim = max( abs( g.x ), abs( g.y ) );
        vec2 at = g + uCentre;
        vec3 bf = biomeField( at );
        float bi = bf.z + ( hash2( at * 3.1 ) - 0.5 ) * 0.5 > 0.5 ? bf.y : bf.x;
        float patchy = noise2( at * 0.16 + 3.0 );
        float lake = lakeField( at );
        // kind: 0 reeds, 1 meadow, 2 dry. Then how much of it, and how tall.
        float kind = 1.0, want = 0.0, tall = 0.6;
        if ( bi < 0.5 ) { want = 0.25 + 0.75 * smoothstep( 0.30, 0.62, patchy ); tall = 0.50; kind = 1.0; }
        else if ( bi < 1.5 ) { want = 0.62 * smoothstep( 0.42, 0.70, patchy ); tall = 0.50; kind = aTuft.z > 0.45 ? 2.0 : 1.0; }
        else if ( bi < 2.5 ) { want = 0.34 * smoothstep( 0.55, 0.78, patchy ); tall = 0.85; kind = 2.0; }
        else { want = 0.16 * smoothstep( 0.52, 0.74, patchy ); tall = 0.50; kind = 2.0; }
        if ( lake > - 6.0 ) {
          float bank = smoothstep( - 6.0, - 3.0, lake ) * ( 1.0 - smoothstep( - 0.8, 0.8, lake ) );
          want = max( want * step( lake, - 1.0 ) * ( 1.0 - bank ), bank * smoothstep( 0.46, 0.66, patchy ) );
          if ( bank > 0.5 ) { kind = aTuft.z > 0.5 ? 0.0 : 2.0; tall = 1.15; }
        }
        if ( at.y < uFalls.x + 1.0 && at.y > uFalls.x - uFalls.y ) want = 0.0;
        float on = step( aTuft.w, want ) * ( 1.0 - uSnow * 0.6 * step( 0.4, aTuft.z ) );
        float size = on * ( 0.70 + 0.65 * fract( aTuft.z * 7.0 ) ) * ( 1.0 - smoothstep( ${(SIZE * 0.36).toFixed(1)}, ${(SIZE * 0.5).toFixed(1)}, rim ) );
        float ca = cos( aTuft.z * 40.0 ), sa = sin( aTuft.z * 40.0 );
        // Six real tufts in the picture: four splayed and dry, two lush.
        float pickT = fract( aTuft.z * 23.0 );
        int cell = kind < 0.5 ? 0 : kind < 1.5 ? int( pickT * 5.999 ) : int( pickT * 3.999 );
        float wide = gWide[ cell ] * ( pickT > 0.5 ? 1.0 : 1.12 );
        vec3 transformed = vec3( position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca );
        transformed *= vec3( size * tall * wide, size * tall, size * tall * wide );
        float bend = position.y * position.y * size;
        float gust = sin( uTime * 1.7 + at.x * 0.35 + at.y * 0.22 ) * 0.5 + sin( uTime * 3.9 + at.x * 1.1 ) * 0.22;
        // Now and then a gust comes over the field. You see it as a wave of light:
        // blades it has laid over show the sky their whole length.
        float sweep = gustAt( at );
        transformed.xz += WIND * ( 0.14 * gust * ( 1.0 + sweep * 1.4 ) + 0.34 * sweep ) * bend;
        transformed.y *= 1.0 - 0.10 * sweep * position.y;
        // Grass gives way to whatever runs through it.
        vec2 d1 = at - uFeet.xy; float k1 = 1.0 - smoothstep( 0.25, 1.25, length( d1 ) );
        vec2 d2 = at - uFeet.zw; float k2 = 1.0 - smoothstep( 0.5, 2.2, length( d2 ) );
        transformed.xz += ( normalize( d1 + 0.001 ) * k1 + normalize( d2 + 0.001 ) * k2 ) * bend * 0.75;
        transformed.y *= 1.0 - 0.55 * max( k1, k2 );
        transformed.xz += at;
        transformed.y -= 0.03;
        vUp = position.y;
        float dry = noise2( at * 0.09 + 40.0 );
        vTone = mix( vec3( 0.66, 0.92, 0.46 ), vec3( 1.02, 0.98, 0.58 ), dry ) * ( 0.78 + 0.4 * fract( aTuft.z * 13.0 ) );
        if ( bi > 1.5 ) vTone = vec3( 1.18, 1.06, 0.82 ) * ( 0.85 + 0.3 * dry );
        vTone *= 1.0 + 0.55 * sweep * position.y;
        #ifdef USE_MAP
          vMapUv = vec2( ( uv.x * 0.984 + 0.008 + float( cell ) ) / 6.0, uv.y * 0.99 + 0.006 );
          vRoot = kind;
        #endif`);
    shader.fragmentShader = giveLeaf(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nvarying vec3 vTone;\nvarying float vUp;\nvarying float vRoot;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        // Thin blades vanish in the smaller mips; win back what averaging lost.
        vec2 tx = vMapUv * vec2( 1536.0, 384.0 );
        vec2 dx = dFdx( tx ), dy = dFdy( tx );
        diffuseColor.a *= 1.0 + 0.34 * max( 0.0, 0.5 * log2( max( dot( dx, dx ), dot( dy, dy ) ) ) );
        // In a wood even the straw is green underneath.
        float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, lum * vec3( 0.86, 1.16, 0.42 ), vRoot > 0.5 && vRoot < 1.5 ? 0.6 : 0.0 );
        diffuseColor.rgb *= vTone * mix( 0.42, 1.25, smoothstep( 0.0, 0.6, vUp ) );
        gThin = smoothstep( 0.1, 0.9, vUp ) * 0.8;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.46, 0.49, 0.50 ), uSnow * smoothstep( 0.15, 0.8, vUp ) * 0.8 );`)
      // Every blade is lit as if it faced the sky, like the ground it grows from.
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
  };
  m.customProgramCacheKey = () => 'emeem-grass';

  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'grass';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    uniforms,
    setCount: (n) => { geo.instanceCount = Math.min(max, n); },
  };
}
