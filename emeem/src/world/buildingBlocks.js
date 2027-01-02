import { GREAT } from './buildingStyles.js';

/**
 * world/buildingBlocks.js - what stands on one block of the city.
 *
 * A block is 13.2 m from avenue to avenue and up to 24 m long. Most are two rows of
 * houses back to back; some begin with a pub on a round corner, or with two houses that
 * look down the street at you; some are one large building. Which, is a matter of the part
 * of town: TOWN lists what each part is made of, and partOf() says where it lies. What you
 * see in the first half minute after the falls is not left to the dice (FIRST).
 * Long rows mostly have an alley through them, five metres wide, as a way out (ALLEY).
 *
 *   for (const b of H.block(seed, { cx, cz, length })) H.put(items, mid + b.x, near - b.z, b.yaw, b.p);
 *
 * x is measured from the middle of the block, z from its near end, the one the camera sees.
 */

const HALF = 6.6, LONG = 24, L = -Math.PI / 2, R = Math.PI / 2;

/** houses: what the rows are made of, `mix` how many strangers among them; lots: [what, how often]. */
const TOWN = {
  backbay: { houses: ['brownstone', 'brownstone', 'shophouse'], mix: 0.25, lots: [['rows', 5], ['heads', 4], ['corner', 3], ['romanesque', 1]] },
  hill: { houses: ['federal'], mix: 0.3, lots: [['rows', 4], ['heads', 5], ['corner', 2]] },
  southend: { houses: ['bowfront'], mix: 0.25, lots: [['rows', 6], ['heads', 3], ['corner', 4]] },
  northend: { houses: ['tenement'], mix: 0.4, lots: [['rows', 5], ['heads', 2], ['corner', 4], ['warehouse', 2]] },
  uphill: { houses: ['bowfront', 'tenement'], mix: 0.4, lots: [['deckers', 7], ['rows', 2], ['corner', 1]] },
  wharf: { houses: ['tenement', 'infill', 'shophouse'], mix: 0.3, lots: [['warehouse', 6], ['warehouse2', 3], ['rows', 1], ['tower', 1]] },
  downtown: { houses: ['shophouse', 'infill', 'brownstone'], mix: 0.4, lots: [['downtown', 4], ['tower', 1.2], ['civic', 0.8], ['romanesque', 1.5], ['corner', 2], ['rows', 2]] },
};
const PARTS = ['backbay', 'southend', 'hill', 'northend', 'wharf', 'downtown', 'uphill'];

/** `cx,cz` -> [part of town, lot]. The street you land in, as far as you can see down it. */
const FIRST = {
  '0,-11': ['backbay', 'heads'], '-1,-11': ['southend', 'corner'],
  '0,-12': ['southend', 'rows'], '-1,-12': ['northend', 'rows'],
  '0,-13': ['hill', 'corner'], '-1,-13': ['backbay', 'heads'],
  '0,-14': ['wharf', 'warehouse'], '-1,-14': ['downtown', 'clocktower'],
  '1,-11': ['uphill', 'deckers'], '-2,-11': ['wharf', 'warehouse'],
  '1,-12': ['hill', 'statehouse'], '-2,-12': ['uphill', 'deckers'],
  '1,-13': ['downtown', 'downtown'], '-2,-13': ['southend', 'church'],
};

/**
 * A town has one of these here and another over there: of each, no more than one in any five
 * by five blocks, and none within sight of the one you begin with. (The number is its place
 * among the twenty-five; whatever part of town that is in.) They come in few looks, and two domes in one street are a set.
 */
const RARE = { church: 7, statehouse: 13, clocktower: 19, market: 21 };
const near = (lot, cx, cz) => Object.keys(FIRST).some((k) => { const [x, z] = k.split(',').map(Number); return FIRST[k][1] === lot && Math.abs(x - cx) < 5 && Math.abs(z - cz) < 5; });

/** A part of town is some two blocks across and three long, and has ragged edges. */
function partOf(H, cx, cz) {
  const r = (a, b) => dice(a * 7919 + 17, b * 104729 + 5);
  const gx = Math.floor((cx + (r(cx, cz) < 0.2 ? 1 : 0)) / 2), gz = Math.floor((cz + (r(cz, cx) < 0.25 ? 1 : 0)) / 3);
  return PARTS[Math.floor(r(gx, gz) * PARTS.length * 0.9999)];
}
function dice(a, b) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** As wide as the one who is after you, and room to pass him. */
const ALLEY = 5;

/** What it takes at least, for a lot where a car stands in the way. */
const NEEDS = { rows: 12, heads: 19, corner: 21, deckers: 23.5, warehouse: 23.5, warehouse2: 21, downtown: 19, tower: 17.5, civic: 22, romanesque: 17.5, market: 23.5, church: 21, statehouse: 17, clocktower: 20 };

/**
 * @param {object} H  buildings.js
 * @param {number} seed
 * @param {{cx:number, cz:number, length:number, free?:Function}} o  the chunk, how long its block is, and
 *   free(x0, x1, z0, z1): may something stand there? In the measures of the block. What may not is left out,
 *   and whoever would have hidden behind it gets a proper flank.
 *   many  {} once for each chunk, and where its alley is (many.alley) afterwards: a car can cut its block in two, and both halves count on from the same number
 * @returns {Array<{p:object, x:number, z:number, yaw:number}>}
 */
export function layBlock(H, seed, { cx, cz, length, free, many = {} }) {
  const out = [], r = (i) => dice(seed, i);
  // Every chunk of five by five has serials of its own, so no house within two chunks can be its twin.
  const here = (((cx % 5) + 5) % 5) + 5 * (((cz % 5) + 5) % 5);
  // The small ones share one count: who asks for a serial does not always know yet what kind it will be.
  const serials = (kind) => { const big = !!GREAT[kind] || kind === 'infill', k = big ? kind : 'small', n = (many[k] = (many[k] || 0) + 1) - 1; if (RARE[kind] !== undefined) return 1 + (Math.floor(cx / 5) & 3) + 2 * (Math.floor(cz / 5) & 7); return big ? here + 25 * n : here * 8 + (n % 8) + 200 * Math.floor(n / 8); };
  const put = (p, x, z, yaw) => out.push({ p, x, z, yaw });
  const fixed = FIRST[`${cx},${cz}`];
  const part = fixed ? fixed[0] : partOf(H, cx, cz), T = TOWN[part];
  let lot = fixed ? fixed[1] : 'rows';
  if (!fixed) {
    let t = 0; for (const [, n] of T.lots) t += n;
    t *= r(1); for (const [k, n] of T.lots) { t -= n; if (t <= 0) { lot = k; break; } }
    for (const k in RARE) if (RARE[k] === here && !near(k, cx, cz) && r(4) < 0.75) lot = k;
  }
  if (length < NEEDS[lot] - 0.1) lot = 'rows';
  // The side of the street you start on gets the fronts.
  const face = cx === 0 ? -1 : cx === -1 ? 1 : r(2) < 0.5 ? 1 : -1;

  /** Two rows back to back from z0 to z1, or one house each way if that is all there is room for. */
  const rows = (z0, z1) => {
    const len = z1 - z0;
    if (len < 5.4) return;
    for (const side of [face, -face]) {
      const o = { kinds: T.houses, mix: T.mix, serials }, yaw = side > 0 ? R : L;
      if (len < 11.5) {
        const p = H.plan(Math.floor(r(60 + side) * 1e9), { kinds: [...T.houses.filter((k) => k !== 'infill'), 'federal', 'bowfront', 'tenement', 'brownstone'], width: len, serial: serials('tenement'), again: serials, unlike: out.length ? [out[out.length - 1].p.shape] : undefined });
        put(p, side * (HALF - p.d / 2), z0 + len / 2, yaw);
        continue;
      }
      // `at` runs away from you on the left of a street, and toward you on the right of it.
      for (const p of H.row(Math.floor(r(50 + side) * 1e9), len, o)) put(p, side * (HALF - p.d / 2), side > 0 ? z0 + p.at : z1 - p.at, yaw);
    }
  };
  const large = (kind, o, z, yaw) => { const p = H.plan(Math.floor(r(70) * 1e9), { kind, serial: serials(kind), ...o }); put(p, 0, z, yaw); return p; };

  if (lot === 'rows') {
    // Two blocks in three have an alley through the middle. Somebody who is being chased down a
    // street with a wall of houses on either side needs a way out of it, and not only at the corners.
    const rest = length - ALLEY;
    if (rest > 18.5 && r(5) < 0.67) {
      const a = [rest / 2, rest - 7.1, 7.1][Math.floor(r(6) * 2.999)];
      rows(0, a); rows(a + ALLEY, length);
      many.alley = a + ALLEY / 2;
    } else rows(0, length);
  }
  else if (lot === 'heads') {
    // Two houses that look at you, their flanks along the avenues.
    for (const p of H.row(Math.floor(r(80) * 1e9), HALF * 2, { kinds: T.houses, mix: T.mix, serials })) put(p, p.at - HALF, p.d / 2, 0);
    rows(HALF, length);
  } else if (lot === 'corner') {
    const p = H.plan(Math.floor(r(70) * 1e9), { kind: 'corner', width: HALF * 2, depth: 8.8, corner: face, serial: serials('corner') });
    put(p, 0, p.d / 2, 0);
    rows(p.d, length);
  } else if (lot === 'deckers') {
    const n = Math.floor((length + 0.5) / 8), step = length / n, facing = r(3) < 0.8 ? face : -face;
    for (let i = 0; i < n; i++) {
      const p = H.plan(Math.floor(r(90 + i) * 1e9), { kind: 'decker', serial: serials('decker'), again: serials, unlike: out.length ? [out[out.length - 1].p.shape] : undefined });
      put(p, facing * (HALF - 2.2 - p.d / 2), step * (i + 0.5), facing > 0 ? R : L);
    }
  } else if (lot === 'warehouse') {
    const p = large('warehouse', { width: 17.6, depth: 13.2 }, 8.8, face > 0 ? R : L);
    rows(p.w, length);
  } else if (lot === 'warehouse2') large('warehouse', { width: 13.2, depth: 22 }, 11, 0);
  else if (lot === 'downtown') { const p = large('downtown', { width: 13.2, depth: 16.5 }, 8.25, 0); rows(p.d, length); }
  else if (lot === 'tower') { const p = large('tower', { width: 13.2, depth: 17.6 }, 8.8, 0); rows(p.d, length); }
  else if (lot === 'civic') large('civic', { width: 13.2, depth: 22 }, 11, 0);
  else if (lot === 'romanesque') { const p = large('romanesque', { width: 13.2, depth: 17.6, corner: face }, 8.8, 0); rows(p.d, length); }
  else if (lot === 'market') large('market', {}, 12, 0);
  else if (lot === 'church') large('church', {}, 11.2, 0);
  else if (lot === 'statehouse') { const p = large('statehouse', {}, 9.4, 0); rows(p.d + 2.8, length); }
  else if (lot === 'clocktower') large('clocktower', { width: 13.2, depth: 17.6 }, 10.4, 0);
  return settle(H, out, free, r);
}

/* What a side shows that nobody hides: toward the camera, toward an avenue, away from you. */
const SHOW = [['windows', 'oriel', 'escape', 'ghost', 'ivy', 'party', 'windows'], ['windows', 'oriel', 'ivy', 'windows'], ['party', 'windows']];

/** Leaves out what there is no room for, then looks who stands next to whom. */
function settle(H, all, free, r) {
  const box = (e) => { const t = Math.abs(Math.sin(e.yaw)) > 0.5, a = (t ? e.p.d : e.p.w) / 2, b = (t ? e.p.w : e.p.d) / 2; return [e.x - a, e.x + a, e.z - b, e.z + b]; };
  // Nor may its steps come down on the bonnet of a car.
  const list = !free ? all : all.filter((e) => free(...box(e)) && H.colliders(e.p, e.x, -e.z, e.yaw).every((c) => free(c.x - c.hx, c.x + c.hx, -c.z - c.hz, -c.z + c.hz)));
  const at = list.map(box), from = Math.floor(r(190) * 8);
  const who = (x, z, i) => at.findIndex((b, k) => k !== i && x > b[0] - 0.3 && x < b[1] + 0.3 && z > b[2] - 0.3 && z < b[3] + 0.3);
  // Who stands diagonally behind its left corner (-1) or its right one (1), with his own yard beginning there.
  const behind = (i, q) => { const e = list[i], c = Math.round(Math.cos(e.yaw)), s = Math.round(Math.sin(e.yaw)), lx = q * (e.p.w / 2 + 0.6), lz = -e.p.d / 2 - 0.6; return who(e.x + lx * c + lz * s, e.z + lx * s - lz * c, i); };
  return list.map((e, i) => {
    if (GREAT[e.p.kind]) return e;
    const c = Math.round(Math.cos(e.yaw)), s = Math.round(Math.sin(e.yaw)), { w, d } = e.p, sides = {};
    // Iron stairs and porches reach almost to the corner. Where two yards meet in one, only one of the two has any.
    if ([-1, 1].some((q) => { const k = behind(i, q); return k > i || (k >= 0 && behind(k, -1) !== i && behind(k, 1) !== i); })) sides.back = 'blind';
    for (const [name, lx, lz] of [['left', -w / 2 - 0.4, 0], ['right', w / 2 + 0.4, 0], ['back', 0, -d / 2 - 0.4]]) {
      const dx = lx * c + lz * s, dz = lx * s - lz * c, x = e.x + dx, z = e.z + dz;
      const j = who(x, z, i);
      // Over the roof of a lower neighbour you see the old wall, and the chimneys it carries.
      if (j >= 0) sides[name] = list[j].p.h > e.p.h - 0.7 || name === 'back' ? 'blind' : 'party';
      else if (name !== 'back') { const show = SHOW[dz < -1 ? 0 : dz > 1 ? 2 : 1]; sides[name] = show[Math.floor(r(200 + i * 3 + (lx > 0 ? 1 : 0)) * show.length * 0.999)];
        if (sides[name] === 'escape' && behind(i, Math.sign(lx)) >= 0) sides[name] = 'windows'; }
    }
    // And what it sells, if it has a shop: three hatters in a row do not stay in business.
    return { ...e, p: H.plan(e.p.seed, { ...e.p.wish, ...sides, trade: (from + i * 3) % 8 }) };
  });
}
