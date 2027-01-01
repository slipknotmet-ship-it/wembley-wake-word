/**
 * engine/studio/undergrowth.js - more on the ground, and farther.
 *
 * What lies on the ground is laid by world/litter.js, and one number says how
 * much of it there is and how far it goes. It may be turned up past what an
 * ordinary computer gets, but the lists that go to the graphics card have a fixed
 * length, and whatever does not fit in them is left out without a word: in the
 * forest half of the far grass already is. So here they are made longer first.
 *
 * Only a page that begins at studio fetches this, and nobody else pays for it. It
 * is handed three.js: if it imported it, every phone would have a file more to fetch.
 */
const ROOM = { near: 5, far: 4, grassNear: 6, grassFar: 8, leavesNear: 10 };      // a street in autumn has leaves in every gutter
/**
 * And some places can take more than others. The forest and the mountain are full
 * already; the beach and the street are mostly bare, and cost a third as much. More
 * sticks would only look untidy on the sand, so what it gets more of is marram: `dune`.
 * Order as in world/biome.js: forest, mountain, beach, city.
 */
const BY_PLACE = [1, 1.15, 1.15, 1.5];
const PARTS = { iA: 0, iB: 4, iC: 8 };

/** Before anything is drawn, or the cards it was drawn with are thrown away again. */
export function makeRoom(THREE, litter, engine) {
  // Asked each time a patch is laid, so a page that has stepped down lays no more than anybody.
  Object.defineProperties(litter.level, { by: { get: () => (engine.studio ? BY_PLACE : null) }, dune: { get: () => (engine.studio ? 1 : 0) } });
  for (const k of litter.kinds) {
    const grass = /^grass|^marram/.test(k.name), leaves = /^leaves/.test(k.name);
    k.lod.forEach((l, far) => {
      if (!l || !l.g || !l.a) return;
      const cap = l.cap * (grass ? (far ? ROOM.grassFar : ROOM.grassNear) : far ? ROOM.far : leaves ? ROOM.leavesNear : ROOM.near);
      const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * l.buf.stride), l.buf.stride);
      buf.setUsage(THREE.DynamicDrawUsage);
      for (const [name, at] of Object.entries(PARTS)) l.g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, at));
      l.buf = buf;
      l.a = buf.array;
      l.cap = cap;
      l.n = 0;
    });
  }
}
