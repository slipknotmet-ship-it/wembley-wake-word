import { DepthTexture, LessEqualCompare, Matrix4 } from 'three';

/**
 * world/foam.js - white water, and the light on all water, for whoever draws some:
 * the lake (water.js) and the sea that washes you up (surf.js).
 *
 * FOAM IS A THING, NOT A COLOUR. It lies on the water as a raft of bubbles with holes
 * in it, thick at its middle and thin at its rims, and wears away from the rim of every
 * hole outward. So whoever wants some says how much of this spot is covered (`k`), and
 * gets back how much white there is, how thick it lies, and which way it slopes: the sun
 * catches one side of every lump, and its shade falls on the water beside it.
 *
 * THE FRONT OF A WAVE THAT RUNS UP A BEACH (`rollAt`) is a thick tumbling roll, and right
 * behind it lace, drawn out longer the longer ago it was laid down. A few metres on there
 * is nothing left of it and you see the sand.
 *
 * Wants `lace( vec2 )`, which reads the picture of foam of ripples.js, and the noise.
 */
export const FOAM_PARS = /* glsl */`
struct Foam { float a; float body; float grain; vec2 sl; };
Foam foamOf( vec2 q, float k ) {
	Foam o = Foam( 0.0, 0.0, 0.5, vec2( 0.0 ) );
	if ( k < 0.012 ) return o;
	vec4 A = lace( q * 0.40 );
	float t = A.x, lo = 1.0 - k;
	o.sl = ( A.zw - 0.5 ) * 1.5;
	o.grain = A.y;                     // the bubbles it is made of
	#ifndef LEAN
		// A second, finer one, turned against the first: holes of every size, and no tile to be seen.
		vec4 B = lace( vec2( 0.80 * q.x - 0.60 * q.y, 0.60 * q.x + 0.80 * q.y ) * 1.27 + vec2( 0.37, 0.11 ) );
		t = t * 0.68 + B.x * 0.32;
		o.grain = o.grain * 0.45 + B.y * 0.55;
		vec2 b = B.zw - 0.5;
		o.sl += vec2( b.x * 0.80 + b.y * 0.60, b.y * 0.80 - b.x * 0.60 ) * 1.2;
	#endif
	#ifdef LEAN
		// (One scale of holes alone is chicken wire. The bubbles gnaw at its walls, and they were
		// looked up already. And nobody adds frames together there: a softer rim, or it is scissors.)
		t = t * 0.66 + A.y * 0.34;
		o.a = smoothstep( lo - 0.06, lo + 0.20 + 0.25 * k, t ) * smoothstep( 0.0, 0.12, k );
	#else
		o.a = smoothstep( lo - 0.04, lo + 0.10 + 0.22 * k, t ) * smoothstep( 0.0, 0.12, k );
	#endif
	o.body = clamp( ( t - lo ) / max( k, 0.05 ), 0.0, 1.0 );
	return o;
}
// How much of it stands between this spot and the sun, d metres on.
float foamShade( vec2 q, float k, vec2 d ) {
	#ifdef LEAN
		return 0.0;
	#else
		if ( k < 0.03 ) return 0.0;
		float t = lace( ( q + d ) * 0.40 ).x;
		return smoothstep( 0.90 - k, 1.10 - 0.8 * k, t ) * smoothstep( 0.0, 0.15, k );
	#endif
}
// Lit like snow: blue light from above everywhere, the sun on the sides that look at it.
vec3 foamLit( Foam f, vec2 tilt, vec3 sunC, float open, float light ) {
	float lit = max( dot( normalize( vec3( - f.sl.x - tilt.x, 0.85, - f.sl.y - tilt.y ) ), uSun ), 0.0 );
	vec3 c = vec3( 0.56, 0.63, 0.70 ) * mix( vec3( 1.0 ), skyTint, 0.7 ) * min( light, 1.1 ) * ( 0.72 + 0.28 * f.body ) + sqrt( max( sunC, 0.0 ) ) * vec3( 0.70, 0.70, 0.70 ) * lit * open;
	c *= 1.0 + 0.34 * ( f.grain - 0.5 ) * f.body;
	return min( c * 0.90 * mix( 0.84, 1.10, sqrt( f.body ) ), vec3( 0.97 ) );
}
/**
 * n: metres behind the front. na, nb: two noises, fine and broad. roll: 1 while it still
 * tumbles, 0 when it has come to rest. old: 0 when it stops, 1 when it has run back.
 */
float rollAt( float n, float na, float nb, float roll, float old ) {
	float m = n + ( na - 0.5 ) * 0.35, b = max( m, 0.0 );
	float wide = mix( 0.55, 1.25, roll ) * ( 0.35 + 1.5 * na ) * ( 0.35 + 0.65 * roll );
	float k = 1.30 * smoothstep( 1.55, 0.35, m / wide ) * ( 0.35 + 0.65 * roll );   // (more than all of it: where it tumbles there are no holes)
	k = max( k, 0.70 * exp( - b / ( 0.7 + 3.0 * nb * ( 0.5 + 0.5 * roll ) ) ) * smoothstep( 0.05, 0.5, na + 0.3 * roll ) * mix( 1.0, 0.62, old ) );
	k = max( k, 0.48 * smoothstep( 0.50, 0.88, nb * 0.55 + na * 0.45 ) * exp( - max( n, 0.0 ) / 8.0 ) * smoothstep( 1.7, 0.0, old + 0.4 * ( 1.0 - roll ) ) );
	k = max( k, 0.85 * exp( - b * 7.0 ) * ( 0.45 + 0.55 * na ) );
	return clamp( k, 0.0, 1.3 ) * smoothstep( - 0.02, 0.05, n );
}
// Where on the raft that is: lace laid down long ago has been pulled out long.
float drawnOut( float n, float old ) { return log( 1.0 + max( n, 0.0 ) * 0.85 ) / 0.85 * mix( 1.0, 0.55, old ); }
`;

/**
 * WHAT STANDS IN THE SUN'S WAY. The canoe, he, you, a tree on the bank: out of the same
 * shadow map the land is shaded with, five looks at it, moved about by the waves. And
 * the clouds, the same ones that pass over the ground.
 */
export const SHADE_PARS = /* glsl */`
#ifndef LEAN
uniform highp sampler2DShadow tShade;
uniform mat4 uShade;
uniform sampler2D tBlock;
uniform vec3 uBlockAt;
uniform vec4 uPenumbra, uCloud, uMatter;
#endif
float openTo( vec3 w, vec2 bend, float wide ) {
	#ifdef LEAN
		return 1.0;
	#else
		float k = uMatter.y > 0.01 ? 1.0 - uMatter.y * smoothstep( 0.34, 0.84, textureLod( tNoise, w.xz * uCloud.z - uCloud.xy, 0.0 ).b ) : 1.0;
		vec3 s = ( uShade * vec4( w.x + bend.x, w.y, w.z + bend.y, 1.0 ) ).xyz;
		vec2 e = abs( s.xy - 0.5 );
		float rim = max( e.x, e.y );
		if ( rim > 0.49 || s.z > 1.0 ) return k;
		if ( SOFT_ON && textureLod( tBlock, s.xy + uBlockAt.xy, 0.0 ).g < 0.012 ) return k;
		float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853, sum = 0.0;
		// (metres, in shares of the shadow map: its own matrix knows how wide that is)
		wide *= length( vec3( uShade[ 0 ].x, uShade[ 1 ].x, uShade[ 2 ].x ) );
		for ( int i = 0; i < 5; i ++ ) {
			float a = float( i ) * 2.399963 + turn, r = sqrt( ( float( i ) + 0.5 ) * 0.2 ) * wide;
			sum += texture( tShade, vec3( s.xy + vec2( cos( a ), sin( a ) ) * r, s.z - 0.0006 ) );
		}
		return k * mix( sum * 0.2, 1.0, smoothstep( 0.42, 0.49, rim ) );
	#endif
}
`;

/** The uniforms of that, and who keeps them: call `aim` once a frame, before it is drawn. */
export function shadeUniforms(ctx) {
  const none = new Matrix4().makeScale(0, 0, 0);
  // While there is no map (the first frame, and the one after the level changed) something of
  // its kind has to hang there all the same: with nothing, the chip refuses to draw the water.
  const blank = new DepthTexture(1, 1);
  blank.compareFunction = LessEqualCompare;
  blank.needsUpdate = true;
  const u = { tShade: { value: blank }, uShade: { value: none } };
  return {
    u,
    aim() {
      const sun = ctx.engine && ctx.engine.sun;
      if (!sun || !sun.shadow) return;
      const map = sun.shadow.map && sun.shadow.map.depthTexture;
      // No map yet: a matrix that leads nowhere near it, and everything is in the sun.
      u.uShade.value = map ? sun.shadow.matrix : none;
      u.tShade.value = map || blank;
    },
  };
}
