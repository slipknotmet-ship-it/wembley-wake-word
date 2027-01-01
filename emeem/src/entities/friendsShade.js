import * as THREE from 'three';

/**
 * entities/friendsShade.js  -  the dark patch under each of their shoes.
 *
 * The sun's shadow falls away to one side, and in a wood or in the rain there is
 * next to none of it. What says that somebody is standing ON the ground, and not
 * in front of a picture of it, is the gap between a sole and the earth where no
 * light gets in at all. Six small soft discs, one draw call for the three of them.
 */
const LONG = 0.175, WIDE = 0.105;

export function createShade() {
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.name = 'friends-shade';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nfloat cr = 1.0 - smoothstep( 0.10, 1.0, length( vC ) );\ngl_FragColor.a = cr * 0.66;')
      // Fading a shadow into the sky colour would paint a bright disc.
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, length( vFogDir ) );\n#endif');
  };
  mat.customProgramCacheKey = () => 'friends-shade';
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat, 6);
  mesh.name = 'friends-shade';
  mesh.frustumCulled = false;                          // three people who are never far apart, and six quads
  mesh.renderOrder = 0.7;                              // with the other patches of shade, before anything see-through
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const E = mesh.instanceMatrix.array;

  return {
    mesh,
    /** `folk`: whoever there is, each with the body (`f`) that is standing there. */
    update(folk) {
      let n = 0;
      for (let i = 0; i < folk.length; i++) {
        const f = folk[i].f, k = f.height / 1.8;
        if (!f.mesh.visible) continue;
        for (let j = 0; j < 2; j++) {
          const o = f.foot[j], up = o.py + Math.max(0, o.pitch) * 0.06, r = Math.max(0, 1 - up * 6) * k;
          if (r < 0.05) continue;                      // in the air, and there is light under it
          const fwd = (0.045 + 0.05 * Math.min(1, Math.max(0, o.pitch) * 2)) * k;
          // Turned the way the shoe points and laid along the slope under it, written straight in: this is every frame.
          const s = Math.sin(o.h), c = Math.cos(o.h), st = Math.sin(o.tilt), ct = Math.cos(o.tilt), w = WIDE * r, l = LONG * r, q = n++ * 16;
          E[q] = c * w; E[q + 1] = 0; E[q + 2] = -s * w; E[q + 3] = 0;
          E[q + 4] = -s * st; E[q + 5] = ct; E[q + 6] = -c * st; E[q + 7] = 0;
          E[q + 8] = s * ct * l; E[q + 9] = st * l; E[q + 10] = c * ct * l; E[q + 11] = 0;
          E[q + 12] = o.x + s * fwd; E[q + 13] = o.gy + 0.014; E[q + 14] = o.z + c * fwd; E[q + 15] = 1;
        }
      }
      mesh.count = n; mesh.visible = n > 0;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
