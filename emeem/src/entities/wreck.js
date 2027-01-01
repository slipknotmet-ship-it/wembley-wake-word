/**
 * EMEEM - what becomes of the boat.
 *
 * You go over the falls sitting in it. On the way down it is whole; at the foot
 * it meets a rock and comes apart along its planks; and what is left of it lies
 * on the sand round you when you wake up. falls.js says when. This file owns the
 * pieces: how they are cut, how they fly, and where they wash up.
 *
 * The pieces ARE the boat, its own triangles dealt out to two halves, so there is
 * no moment at which one thing is swapped for another: together, they are it.
 */
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';

const GY = CONFIG.world.groundY;
/** Where along its length it breaks, metres from the middle, and how unevenly. */
const BREAK = 0.18;
const RAGGED = 0.95;
const hash = (i) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

/**
 * One side of the break. Every plank gives way at a place of its own, and whole
 * triangles go to one side or the other, which leaves the teeth splintered wood has.
 * @param {THREE.BufferGeometry} hull  not indexed
 * @param {number} side  -1 the bow, 1 the stern
 */
function half(hull, side) {
  const P = hull.attributes.position, G = hull.attributes.aGrain;
  const keep = [];
  let sum = 0;
  for (let i = 0; i < P.count; i += 3) {
    const z = (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3;
    const x = (P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3;
    const plank = Math.floor(G.getX(i)) + (x > 0 ? 40 : 0);
    const at = BREAK + (hash(plank) - 0.5) * RAGGED;
    if ((z < at) === (side < 0)) { keep.push(i, i + 1, i + 2); sum += z; }
  }
  const mid = (sum * 3) / keep.length;
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(hull.attributes)) {
    const a = hull.attributes[name], n = a.itemSize;
    const out = new Float32Array(keep.length * n);
    keep.forEach((v, k) => { for (let c = 0; c < n; c++) out[k * n + c] = a.array[v * n + c]; });
    if (name === 'position') for (let k = 2; k < out.length; k += 3) out[k] -= mid;
    g.setAttribute(name, new THREE.BufferAttribute(out, n));
  }
  g.computeBoundingSphere();
  return { geo: g, mid };
}

/** A length of broken plank: curved as it was in the hull, and torn at both ends. */
function plank(len, seed) {
  const N = 6, W = 0.062, T = 0.011;
  const P = [], C = [], G = [], I = [];
  const painted = [0.52, 0.105, 0.028], bare = [0.46, 0.215, 0.075];
  // Painted face up, bare face down, each with its own points: the two are not one colour.
  for (const [lift, col] of [[T, painted], [0, bare]]) {
    for (let i = 0; i <= N; i++) {
      const t = i / N - 0.5;
      for (const s of [-1, 1]) {
        const torn = i === 0 || i === N ? (hash(seed + i * 3 + s) - 0.5) * 0.30 : 0;
        P.push(s * W, lift - t * t * 0.16 * len, t * len + torn);
        C.push(...col); G.push(seed + 0.5 + s * 0.42, t * len + torn);
      }
    }
  }
  const R = (N + 1) * 2;
  for (let i = 0; i < N; i++) {
    const a = i * 2, b = a + 2;
    I.push(a, b, a + 1, a + 1, b, b + 1);
    I.push(R + a, R + a + 1, R + b, R + a + 1, R + b + 1, R + b);
    for (const s of [0, 1]) {
      const u0 = a + s, u1 = b + s, d0 = R + a + s, d1 = R + b + s;
      if (s) I.push(u0, u1, d0, d0, u1, d1); else I.push(u0, d0, u1, u1, d0, d1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aGrain', new THREE.Float32BufferAttribute(G, 2));
  g.setIndex(I);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  flat.computeBoundingSphere();
  return flat;
}

const PLANKS = 9;
const GRAVITY = 11;

/**
 * @param {object} ctx
 * @param {{hull:THREE.BufferGeometry, paddle:THREE.BufferGeometry, material:THREE.Material}} parts  the boat's own
 */
export function createWreck(ctx, parts) {
  const group = new THREE.Group();
  group.name = 'wreck';
  group.visible = false;

  const mesh = (geo) => {
    const m = new THREE.Mesh(geo, parts.material);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const bowCut = half(parts.hull, -1), sternCut = half(parts.hull, 1);
  const bow = { m: mesh(bowCut.geo), mid: bowCut.mid, r: 0.45 };
  const stern = { m: mesh(sternCut.geo), mid: sternCut.mid, r: 0.45 };
  const paddle = { m: mesh(parts.paddle), mid: 0, r: 0.1 };
  const lengths = [plank(1.25, 103), plank(0.85, 108), plank(0.55, 114)];      // 100 and up: see createWood
  const bits = [];
  for (let i = 0; i < PLANKS; i++) bits.push({ m: mesh(lengths[i % 3]), mid: 0, r: 0.08 });
  const all = [bow, stern, paddle, ...bits];
  for (const p of all) { p.v = new THREE.Vector3(); p.w = new THREE.Vector3(); p.wet = false; }

  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

  /** The whole boat, here, this way up. */
  function ride(pos, quat) {
    group.visible = true;
    for (const p of [bow, stern]) {
      p.m.visible = true;
      p.m.quaternion.copy(quat);
      p.m.position.copy(pos).add(_v.set(0, 0, p.mid).applyQuaternion(quat));
    }
    // Shipped: lying along the bottom, where it was dropped when the edge came up.
    paddle.m.visible = true;
    _q.setFromEuler(_e.set(-1.50, 0.16, 0));
    paddle.m.quaternion.copy(quat).multiply(_q);
    paddle.m.position.copy(pos).add(_v.set(0.20, 0.47, 0.95).applyQuaternion(quat));
    for (const p of bits) p.m.visible = false;
  }

  /**
   * It hits. Everything is thrown from where it is now.
   * @param {THREE.Vector3} at  the rock
   */
  function smash(at) {
    bow.v.set(-2.4, 3.0, 0.8); bow.w.set(1.9, 1.3, 2.4);
    stern.v.set(1.5, 4.8, -2.2); stern.w.set(-3.6, 0.5, -1.1);
    paddle.v.set(-1.9, 7.2, -3.4); paddle.w.set(6.5, 1.0, 2.0);
    bits.forEach((p, i) => {
      const a = (i / PLANKS) * Math.PI * 2 + hash(i) * 0.8, out = 2.2 + hash(i + 20) * 3.6;
      p.m.visible = true;
      p.m.position.set(at.x + Math.cos(a) * 0.5, at.y + 0.3 + hash(i + 5) * 0.7, at.z + Math.sin(a) * 0.5);
      p.m.rotation.set(hash(i) * 6, hash(i + 40) * 6, 0);
      p.v.set(Math.cos(a) * out, 4.2 + hash(i + 9) * 4.4, Math.sin(a) * out - 0.8);
      p.w.set((hash(i + 11) - 0.5) * 16, (hash(i + 12) - 0.5) * 10, (hash(i + 13) - 0.5) * 16);
    });
    for (const p of all) p.wet = false;
  }

  /** Flying, and then afloat. `water` says how high it stands at a point: they ride the wave they made. */
  function fly(dt, water) {
    for (const p of all) {
      const m = p.m;
      if (!m.visible) continue;
      p.v.y -= GRAVITY * dt;
      const deep = water(m.position.x, m.position.z) + p.r * 0.25 - m.position.y;
      if (deep > 0) {
        const k = Math.exp(-4.5 * dt);
        p.v.multiplyScalar(k); p.w.multiplyScalar(k);
        p.v.y += Math.min(1, deep * 2.2) * 22 * dt;
      }
      m.position.addScaledVector(p.v, dt);
      const a = p.w.length() * dt;
      if (a > 1e-5) m.quaternion.premultiply(_q.setFromAxisAngle(_v.copy(p.w).normalize(), a));
    }
  }

  /* -------------------------------------------------------------- washed up */
  const boxes = [new THREE.Box3(), new THREE.Box3()];
  let solid = false, restX = 0, restZ = 0;
  const _lo = new THREE.Vector3(), _hi = new THREE.Vector3(), _hits = [];
  const room = (x, z, r) => {
    _lo.set(x - r, GY + 0.05, z - r); _hi.set(x + r, GY + 1.2, z + r);
    return ctx.world.queryAABB(_lo, _hi, _hits).length === 0;
  };
  const sand = (x, z) => ctx.world.sampleGroundY(x, z);

  function lay(p, x, z, y, pitch, yaw, roll) {
    p.m.visible = true;
    p.m.position.set(x, sand(x, z) + y, z);
    p.m.quaternion.setFromEuler(_e.set(pitch, yaw, roll));
    p.home = { x, y: p.m.position.y, z, pitch, yaw, roll };
    p.up = p.off = p.turn = 0;
  }

  /**
   * Strewn round (x, z), which is where you lie. The two halves are solid, like
   * any other thing that size, and everything keeps off whatever stands here
   * already: a piece that finds no room is simply not among those washed up.
   */
  function ashore(x, z) {
    drop();
    group.visible = true;
    restX = x; restZ = z;
    const taken = [];
    const find = (r, spots) => {
      for (const [dx, dz] of spots) {
        const px = x + dx, pz = z + dz;
        if (taken.some((t) => Math.hypot(t.x - px, t.z - pz) < t.r + r)) continue;
        if (!room(px, pz, r)) continue;
        taken.push({ x: px, z: pz, r });
        return taken[taken.length - 1];
      }
      return null;
    };
    const put = (p, r, spots, y, pitch, yaw, roll) => {
      const at = find(r, spots);
      if (!at) { p.m.visible = false; return null; }
      lay(p, at.x, at.z, y, pitch, yaw, roll);
      return at;
    };
    // The bow run up on its side; the stern further on, sunk by the heel, open end to you.
    const b = put(bow, 1.15, [[-2.7, -3.6], [-3.3, -4.6], [-2.6, -5.8], [-4.4, -3.4], [-3.8, -7.0], [-5.6, -5.0], [3.0, -3.8], [4.4, -5.4]], 0.14, 0.10, 0.85, 1.02);
    const s = put(stern, 1.15, [[2.9, -5.2], [3.5, -6.6], [2.6, -7.6], [4.6, -4.4], [4.8, -8.0], [6.0, -6.0], [-3.2, -8.0], [-5.4, -8.6]], -0.10, 0.16, -0.62, -0.34);
    put(paddle, 0.55, [[1.5, -1.5], [1.9, -2.6], [-1.6, -1.9], [2.6, -2.2], [0.9, -3.4]], 0.045, -Math.PI / 2 + 0.03, 0.7, 0);
    const spread = [[-1.3, -0.6], [1.2, -3.1], [-0.9, -3.0], [2.3, 0.2], [-2.2, 0.5], [0.4, -4.9], [-1.5, -5.4], [3.9, -2.8], [-4.1, -1.6]];
    bits.forEach((p, i) => {
      const [dx, dz] = spread[i], j = (hash(i + 70) - 0.5) * 0.5;
      const at = put(p, 0.3, [[dx + j, dz], [dx * 1.5, dz - 0.8], [dx * 0.6, dz - 2.1]], 0.035, 0, hash(i + 30) * 6.28, (hash(i + 31) - 0.5) * 0.24);
      if (at) taken[taken.length - 1].r = 0.1;        // planks may lie near each other, and near you
    });
    group.updateMatrixWorld(true);
    [[b, bow], [s, stern]].forEach(([at, p], i) => {
      if (!at) return;
      // Round the wood itself, less the corners, which at this angle are air.
      const box = boxes[i].setFromObject(p.m, true);
      box.min.x += 0.22; box.max.x -= 0.22; box.min.z += 0.22; box.max.z -= 0.22;
      box.min.y = GY; box.max.y = Math.min(box.max.y, sand(at.x, at.z) + 0.75) - 0.06;
      ctx.world.extras.push(box);
      solid = true;
    });
  }

  /** Nothing of it is left anywhere. */
  function drop() {
    group.visible = false;
    if (!solid) return;
    solid = false;
    for (const b of boxes) {
      const list = ctx.world.extras, i = list.indexOf(b);
      if (i >= 0) { list[i] = list[list.length - 1]; list.length--; }
    }
  }

  const _in = [];
  /** What the surf has to go round: you, the two halves, and the nearest wood. */
  function inTheWay(you) {
    _in.length = 0;
    _in.push({ x: you.x, z: you.z, r: 0.3 });
    for (const p of [bow, stern, paddle, bits[0]]) if (p.m.visible) _in.push({ x: p.m.position.x, z: p.m.position.z, r: p === bow || p === stern ? 0.75 : 0.12 });
    return _in;
  }

  /**
   * The waves that run up the beach lift whatever is light, carry it a little and set
   * it down again; the two halves only rock. Nothing goes farther than half a metre
   * from where it was laid, so a wave never puts a plank where there was room for none.
   */
  function awash(dt, surf) {
    if (!group.visible) return;
    for (const p of all) {
      const m = p.m;
      if (!m.visible || !p.home) continue;
      const d = surf.depth(m.position.x, m.position.z), big = p === bow || p === stern;
      const go = d > 0.02 ? surf.flow(m.position.x - surf.at.x, surf.at.z - m.position.z) : 0;
      const lift = big ? Math.min(d, 0.12) * 0.22 : d * 0.92;
      p.up += (lift - p.up) * Math.min(1, dt * (big ? 5 : 9));
      if (!big) {
        // Up the beach is the way to less z.
        p.off += ((d > 0.035 ? Math.max(-0.5, Math.min(0.5, go * 0.28)) : p.off) - p.off) * Math.min(1, dt * 1.6);
        m.position.z = p.home.z - p.off;
      }
      m.position.y = p.home.y + p.up;
      p.turn += ((d > 0.02 ? Math.max(-1, Math.min(1, go * 0.35)) : 0) * (big ? 0.022 : 0.16) - p.turn) * Math.min(1, dt * 3);
      m.quaternion.setFromEuler(_e.set(p.home.pitch + p.turn * (big ? 0.5 : 1), p.home.yaw + (big ? 0 : p.off * 0.5 * (hash(p.home.x) - 0.5)), p.home.roll + p.turn * 0.7));
    }
  }

  return {
    group, ride, smash, fly, ashore, drop, awash, inTheWay,
    /** Left well behind: it will not be seen again, so it need not be there. */
    tidy(p) { if (group.visible && Math.hypot(p.x - restX, p.z - restZ) > 60) drop(); },
    debug: () => ({ on: group.visible, solid, boxes: solid ? boxes.map((b) => ({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z })) : [], pieces: all.filter((p) => p.m.visible).length }),
  };
}
