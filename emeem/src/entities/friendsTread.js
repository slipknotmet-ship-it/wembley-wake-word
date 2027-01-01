/**
 * EMEEM - the dark under a shoe.
 *
 * Under a grey sky the sun's shadow is too faint to hold anybody down, and the
 * three of them stood on the street as if they had been stuck on to it. Trees and
 * rocks have a soft patch where they meet the ground; this is the same for feet:
 * darkest with the sole flat on it, gone by the time it is a hand's breadth up.
 *
 * One mesh of a square a shoe, so that all six are one draw call.
 */
import * as THREE from 'three';

const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
const LONG = 0.270, WIDE = 0.165, FORWARD = 0.050;      // metres, on a grown-up; the toe is further out than the heel

/** `feet`: what the legs were solved to, in the order of `whose`, two to each. */
export function createTread(whose, ground) {
  const feet = whose.flatMap((f) => f.foot.map((o) => ({ f, o, k: f.height < 1.5 ? 0.78 : 1, x: 1e9, z: 0, h: 0, up: new Float32Array(4) })));
  const pos = new Float32Array(feet.length * 12), at = new Float32Array(feet.length * 12), index = [];
  feet.forEach((_, n) => { for (let c = 0; c < 4; c++) { at[n * 12 + c * 3] = CORNERS[c * 2]; at[n * 12 + c * 3 + 1] = CORNERS[c * 2 + 1]; } const a = n * 4; index.push(a, a + 3, a + 2, a, a + 2, a + 1); });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aTread', new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage));      // where on the patch, and how dark it is
  geo.setIndex(index);

  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTread;\nvarying vec3 vTread;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTread = aTread;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTread;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nfloat cr = 1.0 - smoothstep( 0.22, 1.0, length( vTread.xy ) );\ngl_FragColor.a = cr * vTread.z;')
      // Faded into the sky's colour a shadow would be a bright patch: it just goes.
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, length( vFogDir ) );\n#endif');
  };
  mat.customProgramCacheKey = () => 'emeem-tread';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'tread'; mesh.frustumCulled = false; mesh.renderOrder = 0.5;

  /** After the legs have been solved. Only looks at the ground again for a foot that has moved. */
  function update() {
    let any = false;
    for (let n = 0; n < feet.length; n++) {
      const q = feet[n], o = q.o, a = n * 12, near = q.f.mesh.visible ? Math.max(0, 1 - o.py / 0.13) : 0, dark = 0.78 * near * near;
      for (let c = 2; c < 12; c += 3) at[a + c] = dark;
      if (dark < 0.02) { pos.fill(0, a, a + 12); q.x = 1e9; continue; }
      any = true;
      if (Math.abs(q.x - o.x) + Math.abs(q.z - o.z) + Math.abs(q.h - o.h) < 1e-4) continue;
      q.x = o.x; q.z = o.z; q.h = o.h;
      const s = Math.sin(o.h), k = Math.cos(o.h);
      for (let c = 0; c < 4; c++) {
        const w = CORNERS[c * 2] * WIDE * q.k, l = (FORWARD + CORNERS[c * 2 + 1] * LONG) * q.k, x = o.x + k * w + s * l, z = o.z - s * w + k * l;
        pos[a + c * 3] = x; pos[a + c * 3 + 1] = ground(x, z) + 0.008; pos[a + c * 3 + 2] = z;
      }
    }
    mesh.visible = any;
    if (any) { geo.attributes.position.needsUpdate = true; geo.attributes.aTread.needsUpdate = true; }
  }
  return { mesh, update };
}
