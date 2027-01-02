import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { BIOME_LEAD, BIOME_BAND, BIOME_COUNT } from './biome.js';
import { lapOf, roadD } from './way.js';
import { coveSide, onRoad } from './coast.js';
import { FROM, HALF, farTown, EDGE } from './farTown.js';

/**
 * world/skyline.js - THE TOWN ACROSS THE SAND.
 *
 * You see where you are going before you get there. From the first dune on a town lies in the
 * haze ahead, on the far side of the beach, and comes nearer as you run, until the real fronts
 * behind the sea wall hide it. Then the sky over the streets takes over, and that has the same
 * town in it, as large and in the same place. So all it ever does is grow. What it looks like
 * is in farTown.js; here it is put into the air.
 *
 * IT HAS NO LIGHT OF ITS OWN. Haze has the colour of the sky low down, and everything else is
 * a share of that, so the town fits every weather and every hour without being told. It is
 * solid: no cloud is to be seen through a tower.
 *
 * IT STANDS ON THE GROUND. The sand is gone in the haze long before it gets there, and a town
 * that begins at the horizon hangs in the air above a bright empty strip. So it has a foot:
 * sand that goes on under the haze, paler and paler, and lower floors that are lost in it. That has
 * to lie over the ground that is there, so the whole of it is drawn at the depth where the haze
 * closes (uAir.x) and not at its own: whatever is nearer than that stands before it.
 *
 * NEVER BEFORE THE FALLS. The first town is a surprise, and there is no roof in the haze for it.
 */
const LAP = BIOME_BAND * BIOME_COUNT;
/** How far behind the sea wall it lies. You are in the street when it is FROM metres away. */
const FAR = FROM - 12;
const GROUND = 10;
const GLOW = -1;

function shape() {
  const { at, tint, more } = farTown();
  const P = [], T = [], M = [];
  const quad = (row, x0, x1, y0, y1) => { for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) { P.push(x, y, row); T.push(0.98, 0.82, 0.60); M.push(0.38, 0, 0); } };
  // At night the air over a town is a little lighter than elsewhere.
  quad(GLOW, -HALF, HALF, 0, 62);
  for (const v of at) P.push(v);
  for (const v of tint) T.push(v);
  for (const v of more) M.push(v);
  for (let x = -HALF - 20; x < HALF + 20; x += 15) quad(GROUND, x, x + 15, -22, 0.35);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(T, 3));
  g.setAttribute('aMore', new THREE.Float32BufferAttribute(M, 3));
  return g;
}

/** @param {{value:number}} night 1 when the lamps are on */
export function createSkyline(ctx, night) {
  const uThere = { value: new THREE.Vector2() };      // how much of it is there, and on which side of it there is sea
  const uAir = { value: new THREE.Vector2(100, 1) };  // where the haze closes, metres, and how clear the day is
  const mesh = new THREE.Mesh(shape(), new THREE.ShaderMaterial({
    name: 'skyline', transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    uniforms: { ...SKY, uThere, uAir, uNightP: night },
    vertexShader: /* glsl */`
      attribute vec3 aTint; attribute vec3 aMore;
      uniform vec2 uThere; uniform vec2 uAir;
      varying vec3 vDir; varying vec3 vAt; varying vec3 vTint; varying vec3 vMore;
      void main() {
        vec3 p = vec3( position.xy, 0.0 );
        // Toward the ends the houses are low, then there are only trees, and then nothing. Where the sea is it ends sooner.
        float x = position.z > ${(GROUND - 0.5).toFixed(1)} ? position.x : aMore.z, out_ = abs( x );
        vec2 end = x * uThere.y > 0.0 ? vec2( 78.0, 150.0 ) : vec2( 185.0, ${HALF.toFixed(1)} );
        float low = ( 1.0 - 0.72 * smoothstep( end.x, mix( end.x, end.y, 0.72 ), out_ ) ) * ( 1.0 - smoothstep( mix( end.x, end.y, 0.66 ), end.y, out_ ) );
        if ( position.z > - 0.5 && position.z < ${(GROUND - 0.5).toFixed(1)} ) p.y *= low;
        vec4 w = modelMatrix * vec4( p, 1.0 );
        vDir = w.xyz - cameraPosition; vAt = vec3( position.xy, position.z ); vTint = aTint; vMore = vec3( aMore.xy, low );
        gl_Position = projectionMatrix * viewMatrix * w;
        // (And never at its own depth for another reason: at first it is farther off than the lens looks.)
        // Haze closes by how far a thing is, not by how deep it lies in the picture: toward the sides the town comes
        // nearer with it, or houses that are nothing but haze by then would cut holes in its roofs.
        vec3 far_ = ( viewMatrix * w ).xyz;
        vec4 near_ = projectionMatrix * vec4( 0.0, 0.0, - uAir.x * ( position.z < - 0.5 ? 1.0 : clamp( - far_.z / length( far_ ), 0.2, 1.0 ) ), 1.0 );      // (the glow is one sheet, and lies flat)
        gl_Position.z = near_.z / near_.w * gl_Position.w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec2 uThere; uniform vec2 uAir; uniform float uNightP;
      varying vec3 vDir; varying vec3 vAt; varying vec3 vTint; varying vec3 vMore;
      ${SKY_PARS}
      // How much of a pixel is window, and the mean of it where a window is smaller than that: nothing may crawl.
      float paneAt( vec2 p, vec2 half_ ) {
        vec2 w = max( fwidth( p ), 1e-4 );
        vec2 m = clamp( ( half_ - abs( fract( p ) - 0.5 ) ) / w + 0.5, 0.0, 1.0 );
        return mix( m.x * m.y, 4.0 * half_.x * half_.y, smoothstep( 0.35, 0.80, max( w.x, w.y ) ) );
      }
      void main() {
        vec3 d = normalize( vDir );
        // Haze has the colour of the sky behind it, but of the sky down there where it is thickest.
        vec3 haze = skyAt( normalize( vec3( d.x, 0.030, d.z ) ), 4.6 );
        if ( vAt.z < - 0.5 ) {
          vec2 g = vec2( vAt.x / 150.0, vAt.y / 30.0 );
          gl_FragColor = vec4( 0.42, 0.28, 0.16, 0.30 * uNightP * uThere.x * exp( - dot( g, g ) * 2.2 ) );
          return;
        }
        float lum = dot( haze, vec3( 0.34 ) );
        // More of the air lies low, so the walls go into it toward the street; but never all of it, or the roofs would hang there by themselves.
        float foot = 1.0 - clamp( vAt.y * vMore.z / 15.0, 0.0, 1.0 );   // (as high as it stands here, or the low ends would be a dark line)
        float air = 1.0 - ( 1.0 - mix( vMore.x, 0.93, foot ) ) * uAir.y;
        // The sand goes on under the haze until it gets there, paler and paler.
        float near_ = 0.0;
        if ( vAt.z > ${(GROUND - 0.5).toFixed(1)} ) { near_ = clamp( - d.y / max( length( d.xz ), 1e-3 ) * uAir.x / 2.6, 0.0, 1.0 ); air = mix( 0.91, 0.62, near_ ); }
        vec3 own = vTint * mix( haze, vec3( lum ), 0.45 ) * mix( 0.86, 0.50, uNightP );
        float lit = 0.0;
        if ( vMore.y > 0.5 ) {
          vec2 p = vAt.xy / ( vMore.y > 1.5 ? vec2( 3.4, 3.6 ) : vec2( 2.1, 3.1 ) ) + vAt.z * vec2( 0.37, 0.19 );
          float pane = paneAt( p, vec2( 0.25, 0.30 ) );
          own *= 1.0 - 0.34 * pane;
          float h = fract( sin( dot( floor( p ) + vAt.z * 7.0, vec2( 41.3, 289.1 ) ) ) * 9751.33 );
          lit = pane * step( 0.80, h ) * ( 1.0 - smoothstep( 9.0, 24.0, vAt.y ) ) * uNightP;
        }
        vec3 c = mix( own, haze, air );
        // Nothing far off is lighter than what is behind it: before a cliff the town goes dark with it.
        float back = dot( skyAt( d, 3.6 ), vec3( 0.34 ) );
        float cliff = 1.0 - smoothstep( 0.50, 0.85, back / max( lum, 1e-4 ) );
        c *= min( 1.0, max( back, 0.30 * lum ) / max( dot( c, vec3( 0.34 ) ), 1e-4 ) );
        c += vec3( 0.62, 0.38, 0.17 ) * lit * 0.75 * ( 1.0 - vMore.x );
        // And what there is of it out at the sides is not there at all.
        float k = uThere.x * ( 1.0 - cliff * smoothstep( 40.0, 85.0, abs( vAt.x ) ) );
        if ( vAt.z > ${(GROUND - 0.5).toFixed(1)} ) {
          // As far as there is a town behind it, and down to where you see the sand itself.
          k *= ( 1.0 - smoothstep( 0.45, 1.0, near_ ) ) * smoothstep( 0.0, 0.5, vMore.z );
        }
        gl_FragColor = vec4( c, k );
      }`,
  }));
  mesh.name = 'skyline';
  mesh.frustumCulled = false;
  mesh.userData.noMirror = true;
  mesh.visible = false;
  mesh.renderOrder = -1;                 // before the water and the spray, which it stands behind
  const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

  return {
    mesh,
    /**
     * Where you are decides it, and nothing else.
     * @param {object} L the light of the frame: engine/look.js
     */
    update(px, pz, L) {
      const d = roadD(px, pz);
      const r = lapOf(d + 40);
      const on = d - 3 * BIOME_BAND - LAP * r;
      // It comes out of the mist in which the mountains went, and goes into the one out of which the sky over the streets comes.
      const there = !onRoad(ctx.state.env) || ctx.state.env.scene || r < 1 || d < 6 * BIOME_BAND + 4 ? 0 : smooth(-116, -88, on) * (1 - smooth(4, 24, on));
      mesh.visible = there > 0.004;
      if (!mesh.visible) { EDGE.value = 1e6; return; }
      uThere.value.set(there, coveSide(r));
      const far = L && L.far ? L.far : 105;
      EDGE.value = far * (0.74 + 0.30 * (1 - there));      // (and as it goes out over the streets, the houses behind it may come)
      uAir.value.set(far * 0.74, Math.max(0.62, Math.min(1, far / 104)));
      // It goes along with you sideways, like everything that is very far away, and like the picture it turns into.
      mesh.position.set(px, 0, -(BIOME_LEAD + 3 * BIOME_BAND + LAP * r) - FAR);
      mesh.updateMatrixWorld();
    },
  };
}
