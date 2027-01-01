import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { BIOME_LEAD, BIOME_BAND, BIOME_COUNT } from './biome.js';
import { lapOf, roadD } from './way.js';
import { COVE_FROM, coveSide, onRoad } from './coast.js';

/**
 * world/skyline.js - THE TOWN ACROSS THE SAND.
 *
 * You see where you are going before you get there. From the first dune on, roofs, a steeple
 * and a few tall buildings stand in the haze ahead, further off than anything that is built
 * yet, and come nearer as you run, until the real fronts behind the sea wall hide them.
 *
 * It is one flat shape in two rows with no colours of its own: each bit of it is the sky low
 * down behind it, a little darker, which is what haze does to a town. So it fits every weather
 * and every hour without being told. And it is solid: no cloud is to be seen through a tower.
 * Where the sea lies beside the beach the roofs end, and there is nothing but water out there.
 *
 * NEVER BEFORE THE FALLS. The first town is a surprise, and there is no line of roofs for it.
 */
const LAP = BIOME_BAND * BIOME_COUNT;
/** The roofs repeat after this many metres to either side. */
const WIDE = 420;
const ROWS = [{ z: 0, dark: 0.36 }, { z: -55, dark: 0.23 }];
const FAR = 140;

function shape() {
  const P = []; const K = [];
  let seed = 20117;
  const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 2654435769) >>> 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  const tri = (k, z, ...p) => { for (let i = 0; i < 6; i += 2) { P.push(p[i], p[i + 1], z); K.push(k); } };
  const box = (k, z, x0, x1, y0, y1) => { tri(k, z, x0, y0, x1, y0, x1, y1); tri(k, z, x0, y0, x1, y1, x0, y1); };
  const roof = (k, z, x0, x1, y0, y1, flat) => { const m = ((x1 - x0) * (1 - flat)) / 2; tri(k, z, x0, y0, x1, y0, x1 - m, y1); tri(k, z, x0, y0, x1 - m, y1, x0 + m, y1); };
  for (const copy of [-1, 0]) {
    seed = 20117;
    const o = copy * WIDE;
    // Drawn from the back to the front. At the back what stands higher: a steeple, a dome,
    // and the business quarter by itself.
    const k = ROWS[1].dark; const z = ROWS[1].z;
    for (let x = 0; x < WIDE;) { const w = Math.min(12 + rnd() * 16, WIDE - x); box(k, z, o + x, o + x + w, 0, 16 + rnd() * 9); x += w; }
    for (const [x, w, h] of [[96, 15, 52], [113, 12, 66], [128, 17, 45], [142, 11, 59], [330, 13, 42]]) { box(k, z, o + x, o + x + w, 0, h); box(k, z, o + x + w * 0.3, o + x + w * 0.7, h, h + 3.5); }
    for (const [x, h] of [[38, 30], [226, 34], [372, 27]]) { box(k, z, o + x, o + x + 6, 0, h); box(k, z, o + x + 0.9, o + x + 5.1, h, h + 4.5); tri(k, z, o + x + 0.5, h + 4.5, o + x + 5.5, h + 4.5, o + x + 3, h + 21); }
    box(k, z, o + 268, o + 290, 0, 27); box(k, z, o + 274, o + 284, 27, 31);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI; const b = ((i + 1) / 8) * Math.PI; tri(k, z, o + 279, 31, o + 279 + Math.cos(a) * 5.4, 31 + Math.sin(a) * 6.4, o + 279 + Math.cos(b) * 5.4, 31 + Math.sin(b) * 6.4); }
    box(k, z, o + 278.4, o + 279.6, 37, 41.5);
    // And before it the front row: houses side by side, with dormers and chimneys.
    for (let x = 0; x < WIDE;) {
      const w = Math.min(7 + rnd() * 9, WIDE - x); const h = 10 + rnd() * 6; const a = o + x; const b = a + w - 0.1;
      box(ROWS[0].dark, 0, a, b, 0, h);
      if (rnd() < 0.6) roof(ROWS[0].dark, 0, a, b, h, h + 1.6 + rnd() * 2.2, 0.35 + rnd() * 0.5);
      for (let i = 0; i < 2; i++) if (rnd() < 0.7) { const c = a + (0.08 + rnd() * 0.84) * w; box(ROWS[0].dark, 0, c, c + 0.9, h, h + 3.2 + rnd() * 1.4); }
      x += w;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aDark', new THREE.Float32BufferAttribute(K, 1));
  return g;
}

/** @param {{value:number}} night 1 when the lamps are on */
export function createSkyline(ctx, night) {
  const uThere = { value: new THREE.Vector4() };        // how much of it is there, how dark it stands, and from where on to the side there is sea
  const mesh = new THREE.Mesh(shape(), new THREE.ShaderMaterial({
    name: 'skyline', transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    uniforms: { ...SKY, uThere, uNightP: night },
    vertexShader: /* glsl */`
      attribute float aDark; varying vec3 vDir; varying vec3 vAt; varying float vX;
      void main() {
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vDir = w.xyz - cameraPosition; vAt = vec3( position.xy, aDark ); vX = w.x;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec4 uThere; uniform float uNightP; varying vec3 vDir; varying vec3 vAt; varying float vX;
      ${SKY_PARS}
      void main() {
        vec3 d = normalize( vDir );
        // Haze has the colour of the sky behind it, but of the sky down there where it is thickest.
        vec3 sky = skyAt( normalize( vec3( d.x, 0.035 + 0.10 * max( d.y, 0.0 ), d.z ) ), 4.6 );
        // Nothing far off is lighter than what is behind it: before a cliff the roofs are not there.
        vec3 back = skyAt( d, 3.6 );
        // The haze is thickest at the foot of it, but it has a foot: a row of roofs by itself hangs in the air.
        float dark = vAt.z * uThere.y * ( 0.45 + 0.55 * smoothstep( 1.0, 13.0, vAt.y ) );
        float k = uThere.x * smoothstep( 0.0, 1.6, vAt.y );
        k *= 1.0 - smoothstep( 110.0, 190.0, abs( vX ) );
        if ( uThere.z != 0.0 ) k *= 1.0 - smoothstep( 0.0, 46.0, vX * uThere.z - uThere.w );
        vec2 pane = vAt.xy / vec2( 2.3, 3.1 ) + vAt.z * 40.0;
        float h = fract( sin( dot( floor( pane ), vec2( 41.3, 289.1 ) ) ) * 9751.33 );
        vec2 in_ = abs( fract( pane ) - 0.5 );
        float lit = step( 0.86, h ) * step( in_.x, 0.24 ) * step( in_.y, 0.26 ) * uNightP;
        vec3 wall = sky * ( 1.0 - dark * mix( vec3( 1.10, 1.02, 0.88 ), vec3( 1.7 ), uNightP ) );
        wall *= min( 1.0, dot( back, vec3( 0.34 ) ) / max( dot( wall, vec3( 0.34 ) ), 1e-4 ) );
        gl_FragColor = vec4( mix( wall, vec3( 0.95, 0.66, 0.34 ), lit * 0.55 * smoothstep( 1.0, 15.0, vAt.y ) ), k );
      }`,
  }));
  mesh.name = 'skyline';
  mesh.frustumCulled = false;
  mesh.scale.y = 0.8;
  mesh.userData.noMirror = true;
  mesh.visible = false;
  mesh.renderOrder = -1;                 // before the water and the spray, which it stands behind
  const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

  return {
    mesh,
    /** Where you are decides it, and nothing else. */
    update(px, pz) {
      const d = roadD(px, pz);
      const r = lapOf(d + 40);
      const on = d - 3 * BIOME_BAND - LAP * r;
      const there = !onRoad(ctx.state.env) || ctx.state.env.scene || r < 1 || d < 6 * BIOME_BAND + 4 ? 0 : smooth(-118, -78, on) * (1 - smooth(-4, 24, on));
      // Once the real fronts come out of the mist this one goes back into it, or they would look like its ghosts.
      uThere.value.set(there, 1 - 0.60 * smooth(-74, -24, on), coveSide(r), COVE_FROM + 12);
      mesh.visible = there > 0.01;
      if (!mesh.visible) return;
      mesh.position.set(Math.round(px / WIDE) * WIDE, 0, -(BIOME_LEAD + 3 * BIOME_BAND + LAP * r) - FAR);
      mesh.updateMatrixWorld();
    },
  };
}
