/**
 * engine/studio/meadow.js - grass, blade by blade.
 *
 * world/litter.js lays tufts, and between them the ground is a photograph. That is
 * enough on a small screen. On a large one the floor of the wood is a carpet with
 * things on it. So where moss and turf lie, and in a thinner scatter between them,
 * every blade is there: some hundred to the square metre near the lens and fewer and
 * broader ones farther off, until the haze has them.
 *
 * NOTHING IS LAID AND NOTHING IS KEPT. One piece of four metres by four, with its
 * blades in an order of importance, is drawn again and again at whole multiples of
 * four metres. Where it comes to lie, the same slow noise that says where the ground
 * is moss (world/ground.js) says to each blade whether it grows here and how tall. A
 * blade that does not is folded into a point, which costs a graphics card of this
 * size next to nothing. So it cannot pop, run full or need a loading card.
 *
 * It is two draw calls, and between a hundred and three hundred thousand triangles.
 * It throws no shadow into the sun's map; the short rays in post.js give every blade
 * one. Like everything in this folder it is handed what it needs, because a file it
 * shared with the game would be one more for every phone to fetch.
 */

const SIZE = 4;             // metres, a side of the piece
const BLADES = 3600;        // in one of them
const FAR_SHARE = 0.26;     // of those are still there far off
const NEAR = 12.5;          // metres, from where on only those are drawn
const REACH = 40;
const MOST = 260;           // pieces in view
const KEEP = 12;            // traps it keeps clear of

/**
 * @param {object} use  { THREE, FIELD, FIELD_PARS, WAY_PARS, WIND_PARS, LIE, giveLeaf }
 */
export function createMeadow(ctx, use) {
  const { THREE, FIELD, FIELD_PARS, WAY_PARS, LYING_PARS, WIND_PARS, LIE, giveLeaf } = use;
  const { litter } = ctx.world;

  let s = 90210;
  const rnd = () => { s = (Math.imul(s, 48271) >>> 0) % 2147483647; return s / 2147483647; };

  /** `from` the blade, `to` the blade after the last. Near ones have a knee in them, far ones are a single triangle. */
  const seeds = Array.from({ length: BLADES }, () => [rnd() * SIZE, rnd() * SIZE, rnd() * 6.2832, rnd(), rnd()]);
  function piece(count, knees) {
    const rows = knees ? [[0, -1], [0, 1], [0.5, -0.78], [0.5, 0.78], [1, 0]] : [[0, -1], [0, 1], [1, 0]];
    const faces = knees ? [0, 1, 2, 2, 1, 3, 2, 3, 4] : [0, 1, 2];
    const V = rows.length;
    const at = new Float32Array(count * V * 4);
    const more = new Float32Array(count * V * 3);
    const index = new Uint32Array(count * faces.length);
    for (let i = 0; i < count; i++) {
      const [x, z, turn, r1, r2] = seeds[i];
      for (let v = 0; v < V; v++) {
        const o = i * V + v;
        at.set([x, z, turn, (i + 0.5) / BLADES], o * 4);
        more.set([rows[v][0], rows[v][1], r1 * 0.999 + Math.floor(r2 * 64)], o * 3);
      }
      for (let f = 0; f < faces.length; f++) index[i * faces.length + f] = i * V + faces[f];
    }
    const g = new THREE.InstancedBufferGeometry();
    // three wants a `position` to know how many corners there are, and a `normal`, or it
    // takes the piece for something with flat sides. The shader makes its own of both.
    const corners = new THREE.BufferAttribute(more, 3);
    g.setAttribute('position', corners);
    g.setAttribute('normal', corners);
    g.setAttribute('aAt', new THREE.BufferAttribute(at, 4));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const where = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
    where.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aWhere', where);
    g.instanceCount = 0;
    return { g, where, faces: count * faces.length / 3 };
  }

  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const uniforms = { uEye: litter.uniforms.uEye, uFeet: litter.uniforms.uFeet, uTrail: litter.uniforms.uTrail,
    // Round a trap it is kept short: you have to see it coming. Place, radius, and how much so.
    uKeep: { value: Array.from({ length: KEEP }, () => new THREE.Vector4(0, 0, 1, 0)) } };
  const trail = uniforms.uTrail.value.length;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, FIELD, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aAt;         // place in the piece, turn, rank
        attribute vec2 aWhere;      // the piece: x, z
        uniform vec4 uKeep[ ${KEEP} ];
        uniform vec3 uEye;
        uniform vec4 uFeet;
        uniform vec4 uTrail[ ${trail} ];
        varying vec3 vTone;
        varying float vUp;
        ${WIND_PARS}
        ${FIELD_PARS}
        ${WAY_PARS}
        ${LYING_PARS}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        vec2 at = aWhere.xy + aAt.xy;
        float r1 = fract( position.z ), r2 = floor( position.z ) / 64.0;
        float d = distance( uEye, vec3( at.x, 0.0, at.y ) );
        // How many there are goes down with the distance, and their breadth goes up, so the green stays the same.
        float keep = mix( 1.0, ${FAR_SHARE.toFixed(2)}, smoothstep( 5.0, ${(NEAR - 1).toFixed(1)}, d ) );
        keep *= 1.0 - 0.6 * smoothstep( 18.0, ${REACH.toFixed(1)}, d );
        float much = 1.0 - smoothstep( keep * 0.88, keep, aAt.w );
        vec4 st = textureLod( tNoise, at * ${LIE.size.toFixed(4)} + ${LIE.off.toFixed(2)}, 0.0 );
        float lie = mix( st.a, st.b, ${LIE.broad.toFixed(2)} ) + ( noise2( at * 1.3 + 17.0 ) - 0.5 ) * 0.10;
        float tufts = textureLod( tNoise, at * 0.118, 0.0 ).a, fine = noise2( at * 2.6 + 5.0 );
        vec3 bf = biomeField( at );
        float wood = ( bf.x < 0.5 ? 1.0 - bf.z : 0.0 ) + ( bf.y < 0.5 ? bf.z : 0.0 );
        float hill = ( abs( bf.x - 1.0 ) < 0.5 ? 1.0 - bf.z : 0.0 ) + ( abs( bf.y - 1.0 ) < 0.5 ? bf.z : 0.0 );
        // In the wood it follows the moss and comes up in patches through the leaves; on the mountain it is the turf, and stands between the stones.
        float here1 = max( smoothstep( 0.36, 0.52, lie ), smoothstep( 0.50, 0.74, tufts ) * 0.85 ) * smoothstep( 0.14, 0.28, lie );
        float here2 = max( 1.0 - smoothstep( 0.42, 0.56, lie ), smoothstep( 0.50, 0.78, tufts ) * 0.80 ) * ( 1.0 - smoothstep( 0.64, 0.74, lie ) );
        float water = lakeField( at );
        float lush = wood * here1 + hill * here2, mown = 0.0;
        // On the road the town ends at a kerb, and behind it is a lawn with a path through it: world/way.js.
        vec3 way = wayField( at, water );
        if ( way.z > - 20.0 && way.y < 60.0 ) {
          mown = way.y < 0.0 ? 0.0 : 1.0 - smoothstep( 18.0, 42.0, way.y );
          lush = way.y < 0.25 ? 0.0 : mix( lush, 0.62 + 0.38 * here1, mown ) * smoothstep( 0.0, 0.30, - wayPath( at.x, way.y ) );
        }
        lush *= smoothstep( - 2.5, - 7.0, water );
        // Snow presses it flat and covers it, and where there is little the tallest still look out.
        float lies = lyingAt( at ).x;
        lush *= 1.0 - smoothstep( 0.06, 0.52, lies + ( st.a - 0.5 ) * 0.25 );
        // Thin where it ends, and short: it does not stop at a line.
        float grown = much * smoothstep( r2 * 0.85, r2 * 0.85 + 0.15, lush );
        float tall = ( 0.07 + 0.20 * r1 * r1 + 0.16 * fine ) * mix( 0.50, 1.20, lush ) * mix( 0.95, 1.10, hill ) * ( 1.0 - 0.45 * mown ) * grown;
        for ( int i = 0; i < ${KEEP}; i ++ ) tall *= 1.0 - uKeep[ i ].w * 0.8 * ( 1.0 - smoothstep( uKeep[ i ].z * 0.9, uKeep[ i ].z + 1.0, distance( at, uKeep[ i ].xy ) ) );
        tall *= 1.0 - smoothstep( ${(REACH - 9).toFixed(1)}, ${(REACH - 1).toFixed(1)}, d + r2 * 3.0 );
        float t = position.x, sweep = gustAt( at );
        float c = cos( aAt.z ), sn = sin( aAt.z );
        vec2 lean = vec2( c, sn ) * ( 0.18 + 0.50 * r2 );
        float sway = sin( uTime * 1.9 + at.x * 0.5 + at.y * 0.31 ) * 0.5 + sin( uTime * 4.3 + at.x * 1.3 + r1 * 6.0 ) * 0.3;
        lean += WIND * ( 0.12 + 0.13 * sway * ( 1.0 + sweep ) + 0.50 * sweep );
        // It gives way to whatever runs through it.
        vec2 d1 = at - uFeet.xy; float k1 = 1.0 - smoothstep( 0.15, 0.80, length( d1 ) );
        vec2 d2 = at - uFeet.zw; float k2 = 1.0 - smoothstep( 0.4, 1.7, length( d2 ) );
        vec2 push = normalize( d1 + 0.001 ) * k1 + normalize( d2 + 0.001 ) * k2;
        float down = max( k1, k2 );
        for ( int i = 0; i < ${trail}; i ++ ) {
          vec2 e = at - uTrail[ i ].xy;
          float k = uTrail[ i ].z * ( 1.0 - smoothstep( uTrail[ i ].w * 0.35, uTrail[ i ].w, length( e ) ) );
          push += normalize( e + 0.001 ) * k * 0.7;
          down = max( down, k );
        }
        lean += push * 0.9;
        float broad = ( 0.0042 + 0.0035 * r1 ) * inversesqrt( max( keep, 0.05 ) ) * ( 1.0 + d * 0.035 );
        // Across the blade, turned a little toward the lens, or the thin side of half of them is all there is to see.
        vec2 side = normalize( vec2( - sn, c ) + 0.001 );
        vec2 see = normalize( at - uEye.xz );
        side = normalize( mix( side, vec2( - see.y, see.x ) * sign( dot( side, vec2( - see.y, see.x ) ) + 0.0001 ), 0.55 ) );
        vec3 objectNormal = normalize( vec3( lean.x * 0.9 + side.x * position.y * 0.55, 0.95, lean.y * 0.9 + side.y * position.y * 0.55 ) );`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = vec3( at.x, 0.0, at.y );
        transformed.xz += lean * tall * t * t;
        transformed.y += tall * t * ( 1.0 - 0.22 * dot( lean, lean ) * t ) * ( 1.0 - 0.72 * min( down, 1.0 ) ) - 0.004;
        transformed.xz += side * position.y * broad * step( 0.0001, tall ) * min( 1.0, tall * 14.0 );
        vUp = t;
        // No two alike, no patch like the next, and here and there a dry one.
        float dry = smoothstep( 0.80, 0.97, r2 + 0.25 * ( st.b - 0.5 ) );
        vTone = mix( vec3( 0.055, 0.118, 0.020 ), vec3( 0.135, 0.190, 0.034 ), r1 * 0.55 + fine * 0.45 );
        vTone = mix( vTone, vTone * vec3( 1.25, 1.08, 0.95 ), hill );
        vTone = mix( vTone, vec3( 0.26, 0.20, 0.085 ), dry * 0.75 ) * ( 1.0 + 0.5 * sweep );`);
    shader.fragmentShader = giveLeaf(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nuniform float uWet;\nvarying vec3 vTone;\nvarying float vUp;')
      .replace('#include <map_fragment>', /* glsl */`
        // Down among the stalks it is dark.
        diffuseColor.rgb = vTone * mix( 0.24, 1.60, smoothstep( -0.10, 0.90, vUp ) ) * mix( 1.0, 0.72, uWet );
        gThin = smoothstep( 0.1, 0.9, vUp ) * 0.8;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.50, 0.53, 0.56 ), uSnow * smoothstep( 0.3, 0.9, vUp ) * 0.75 );`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
  };
  material.customProgramCacheKey = () => 'emeem-meadow';

  const near = piece(BLADES, true);
  const far = piece(Math.round(BLADES * FAR_SHARE), false);
  const group = new THREE.Group();
  group.name = 'meadow';
  for (const p of [near, far]) {
    const m = new THREE.Mesh(p.g, material);
    m.name = 'meadow';
    m.frustumCulled = m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noMirror = true;
    group.add(m);
  }
  litter.group.add(group);

  const _f = new THREE.Vector3();
  const _m = { a: 0, b: 0, w: 0 };
  const stats = { near: 0, far: 0, triangles: 0 };

  /** A rock that is about to come down was not there a moment ago, so it lies down and gets up again. */
  const fear = new Map();
  let kept = 0;
  function add(e, x, z, r, k) {
    if (kept < KEEP && k > 0 && (x - e.x) ** 2 + (z - e.z) ** 2 < (REACH + r) ** 2) uniforms.uKeep.value[kept++].set(x, z, r, k);
  }
  function keepClear(dt, e) {
    const hz = ctx.hazards;
    kept = 0;
    if (hz && hz.rocks) {
      for (let i = 0; i < hz.rocks.length; i++) {
        const k = hz.rocks[i];
        const was = fear.get(k) || 0;
        const now = k.state ? Math.min(1, was + dt * 4) : Math.max(0, was - dt * 0.5);
        if (now !== was) fear.set(k, now);
        add(e, k.x, k.z, 1.8, now);
      }
      for (let i = 0; i < hz.spots.length; i++) { const q = hz.spots[i]; if (q.active) add(e, q.x, q.z, q.r, q.grow); }
    }
    for (let i = kept; i < KEEP; i++) uniforms.uKeep.value[i].w = 0;
  }

  function update(dt, cutZ) {
    near.g.instanceCount = far.g.instanceCount = 0;
    group.visible = !!(ctx.engine.studio && ctx.camera);
    if (!group.visible) return;
    const e = ctx.camera.position;
    ctx.camera.getWorldDirection(_f);
    const all = _f.y < -0.7;
    const len = Math.hypot(_f.x, _f.z) || 1;
    const fx = _f.x / len; const fz = _f.z / len;
    const tan = Math.tan((ctx.camera.fov * Math.PI) / 360) * ctx.camera.aspect * (1 + Math.max(0, -_f.y) * 0.5) * 1.06;
    const low = Math.max(0, e.y) * Math.max(0, -_f.y);
    const r = Math.ceil(REACH / SIZE);
    const cx = Math.floor(e.x / SIZE); const cz = Math.floor(e.z / SIZE);
    keepClear(dt, e);
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const x = (cx + i) * SIZE; const z = (cz + j) * SIZE;
        const mx = x + 2; const mz = z + 2;
        const dx = mx - e.x; const dz = mz - e.z;
        const d = Math.hypot(dx, dz) - 2.9;
        if (d > REACH || mz - 2 < cutZ) continue;
        const along = dx * fx + dz * fz;
        if (!all && (along < -3.2 || Math.abs(dz * fx - dx * fz) > (Math.max(0, along + 2.9) + low) * tan + 4)) continue;
        // Wood and mountain only: nothing of this grows on the beach or in the street.
        use.biomeMix(mx, mz, _m);
        if (_m.a > 1 && _m.b > 1) continue;
        if (use.inFallsVoid(mx, mz, 3.2)) continue;
        const p = Math.hypot(d, e.y) < NEAR ? near : far;
        const n = p.g.instanceCount;
        if (n >= MOST) continue;
        p.where.array[n * 2] = x; p.where.array[n * 2 + 1] = z;
        p.g.instanceCount = n + 1;
      }
    }
    for (const p of [near, far]) {
      p.where.clearUpdateRanges();
      p.where.addUpdateRange(0, p.g.instanceCount * 2);
      p.where.needsUpdate = true;
    }
    stats.near = near.g.instanceCount; stats.far = far.g.instanceCount;
    stats.triangles = stats.near * near.faces + stats.far * far.faces;
  }

  // It goes along with what lies on the ground: whoever updates the one updates the other.
  const lay = litter.update;
  litter.update = (dt, state, look, cutZ) => { lay(dt, state, look, cutZ); update(dt || 0, cutZ === undefined ? -Infinity : cutZ); };
  return { group, update, stats, material };
}
