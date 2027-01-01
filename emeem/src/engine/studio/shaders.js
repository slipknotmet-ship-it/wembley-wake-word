/**
 * engine/studio/shaders.js - the three longer pieces of shader text only studio has.
 *
 * They belong to engine/post.js, world/ground.js and entities/monsterSkin.js, and are
 * kept here because text is most of what a page downloads before it can do anything:
 * nobody else fetches this file. It is fetched before the first shader is made, and
 * handed on as BUILD.text in matter.js. If it does not come, studio does without.
 */

/**
 * At studio EVERY leaf, blade and pebble throws its shadow. The sun's own map has
 * a dot for every two centimetres and leaves out all that lies on the ground, or it
 * would have to be drawn twice. So from every spot the sun can reach, a ray is sent
 * toward it through the picture that is there already, a few decimetres far, and if
 * it goes behind something on the way the spot is in that thing's shade. What comes
 * out is how much of the sun is taken away here, 0 to 1, and only where there was
 * any: not under the trees, not under a cloud, not on a side that is turned away.
 */
export const RAYS = /* glsl */`
    uniform mat4 uInvView; uniform mat4 uShadowM; uniform vec3 uSunV;
    uniform sampler2D tNoise; uniform vec4 uMatter; uniform vec4 uCloud; uniform vec2 uSlant; uniform vec4 uWind;
    #if ANSWERS
    uniform highp sampler2DShadow tShadow;
    float open( vec3 s ) { return texture( tShadow, s ); }
    #else
    uniform highp sampler2D tShadow;
    float open( vec3 s ) { return step( s.z, textureLod( tShadow, s.xy, 0.0 ).r ); }
    #endif
    /** What a cloud and a roof of branches leave of the sun: cloudAt() in matter.js. */
    float overhead( vec3 w ) {
      vec2 p = w.xz - uSlant * w.y;
      float k = 1.0;
      if ( uMatter.y > 0.01 ) k = 1.0 - uMatter.y * smoothstep( 0.34, 0.84, textureLod( tNoise, p * uCloud.z - uCloud.xy, 0.0 ).b );
      if ( uCloud.w > 0.01 ) {
        vec2 c = textureLod( tNoise, p * 0.043 + sin( uWind.w * vec2( 0.31, 0.23 ) ) * 0.004, 0.0 ).ba;
        k *= 1.0 - uCloud.w * ( 1.0 - smoothstep( 0.40, 0.60, c.x * 0.42 + c.y * 0.58 ) );
      }
      return k;
    }
    float sunRay( vec3 p, float raw, float dither ) {
      if ( raw > 0.99998 || - p.z > 70.0 ) return 0.0;
      vec3 r = viewAt( vUv + vec2( uTexel.x, 0.0 ) ), l = viewAt( vUv - vec2( uTexel.x, 0.0 ) );
      vec3 t = viewAt( vUv + vec2( 0.0, uTexel.y ) ), b = viewAt( vUv - vec2( 0.0, uTexel.y ) );
      vec3 n = normalize( cross( abs( r.z - p.z ) < abs( p.z - l.z ) ? r - p : p - l, abs( t.z - p.z ) < abs( p.z - b.z ) ? t - p : p - b ) );
      float facing = dot( n, uSunV );
      if ( facing < 0.04 ) return 0.0;
      // One dot of the picture, in metres, here. Farther off a ray goes farther, or all of it falls into one dot.
      float dot1 = - p.z * uTexel.y * 2.0 * uProj.y;
      float far = 0.30 - p.z * 0.030, hit = 0.0;
      vec3 from = p + n * ( dot1 * 1.5 + 0.004 );
      for ( int i = 0; i < 20; i ++ ) {
        float f = ( float( i ) + dither ) / 20.0;
        vec3 q = from + uSunV * ( far * f * ( 0.25 + 0.75 * f ) + dot1 );
        vec2 uv = ( q.xy / ( - q.z * uProj.xy ) ) * 0.5 + 0.5;
        if ( uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || q.z > - 0.2 ) break;
        float behind = - q.z - linZ( textureLod( tDepth, uv, 0.0 ).r );
        // Behind it, but not by more than the thing can be thick: what stands far in front of here shades something else.
        if ( behind > dot1 * 0.5 + 0.003 && behind < 0.10 + far * 0.35 * f + dot1 * 3.0 ) { hit = 1.0 - 0.75 * f * f; break; }
      }
      if ( hit <= 0.0 ) return 0.0;
      vec3 w = ( uInvView * vec4( p, 1.0 ) ).xyz;
      vec4 s = uShadowM * vec4( w, 1.0 );
      s.xyz /= s.w;
      vec2 e = abs( s.xy - 0.5 );
      float lit = max( e.x, e.y ) < 0.495 && s.z < 1.0 ? open( vec3( s.xy, s.z - 0.0008 ) ) : 1.0;
      return hit * lit * overhead( w ) * smoothstep( 0.04, 0.30, facing ) * ( 1.0 - smoothstep( 45.0, 70.0, - p.z ) );
    }`;

/**
 * A wet street on a large screen: what stands over it is drawn out toward you in long
 * strokes, sharper the smoother the spot, and there is a good deal more of it. The
 * strokes are what rough ground does to a picture: it is smeared along the line of
 * sight and hardly at all across it.
 */
export const SHEEN = /* glsl */`vec4 mi = vec4( 0.0 );
            vec2 off = wn.xz * mix( 0.05, 0.04, deep );
            float blur = mix( 1.6 + 2.0 * gR, 0.0, deep ), far = ( 1.0 - deep ) * ( 0.010 + 0.030 * gR );
            for ( int i = - 2; i <= 2; i ++ ) mi += mirrorAt( vWPos, off + vec2( 0.0, float( i ) * far ), blur ) * 0.2;
            float amt = clamp( fr * mix( 2.3, 1.7, deep ), 0.0, 0.9 ) * mix( min( 1.0, hold * 2.2 ), hold, deep );`;

/**
 * For a screen on which he is a hand's breadth tall. The same pores once more at a
 * third of the size, so that there is something between them; deeper creases, blood
 * nearer the surface, and the shine of somebody who has run a long way.
 */
export const SKIN_CLOSE = /* glsl */`
{
  vec3 P = vA.xyz, Nb = normalize( vB.xyz ), gf, gm2;
  float oil = vMask.y;
  vec4 f = project3( tPores, P + 0.17, Nb, 9.1, gf );
  vec4 b = project3( tMacro, P + 0.57, Nb, 1.9, gm2 );
  diffuseColor.rgb *= ( 1.0 - 0.34 * f.b ) * mix( vec3( 1.0 ), vec3( 0.84, 0.90, 1.04 ), b.g * uVein * 0.9 );
  diffuseColor.rgb *= mix( vec3( 1.05, 0.93, 0.90 ), vec3( 0.98, 1.03, 1.02 ), smoothstep( 0.25, 0.75, b.r ) );
  gGrad = gGrad * 1.45 + gf * 0.55 * ( 1.0 - 0.6 * uWet );
  gRough = clamp( gRough - 0.10 * oil + 0.16 * ( f.a - 0.5 ), 0.12, 1.0 );
  gGloss += 0.16 * oil + 0.07;
}
`;
