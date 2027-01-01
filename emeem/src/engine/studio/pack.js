import * as THREE from 'three';
import { state } from '../../core/state.js';
import { BIOME_NAMES, biomeAt } from '../../world/biome.js';
import { GROUNDS } from '../../world/ground.js';
import { load, retry } from '../assets.js';

/**
 * engine/studio/pack.js  -  the large pictures of the Studio level.
 *
 * The game starts on the pictures everybody gets, as fast as everybody's. Then
 * these are fetched, the place you are in first and the one ahead after it, and
 * each takes the place of its small one while the game runs: the nine grounds at
 * twice the size, and the front of the five skies cut from the original
 * photographs. Nothing in the game waits for them, and if one never comes, or
 * none do, the small one stays and nobody is told.
 *
 * Only assets.js knows this file, and only asks for it on the Studio level, so
 * no phone ever downloads a byte of it (tools/studio-pack.mjs looks).
 *
 *   const pack = createPack({ renderer, tex, skies });    once the game is up
 *   pack.state     { done: [names], lost: [names], bytes, busy }    to look at
 *   pack.stop()    no more of it
 *
 * tex.groundD and tex.groundN stay the textures they are, with more room on the
 * chip behind them, so whoever holds them has nothing to do. A sky is replaced by
 * writing skies[name].front, which engine/renderer.js reads every frame.
 *
 * NEVER WAIT FOR THIS FILE in assets.js. It imports things that are in one file
 * with main.js, and main.js is not done until the pictures are loaded: the two
 * would wait for each other for good. Not waited for, it comes at the right time.
 */
/* global __STUDIO_STAMPS__ */
// As in engine/fresh.js, but for this folder alone: phones carry a list without it.
const STAMPS = typeof __STUDIO_STAMPS__ === 'undefined' ? {} : __STUDIO_STAMPS__;

const SIZE = 2048;
const LEVELS = Math.log2(SIZE) + 1;
/** What a place needs, the most seen first: its sky, its ground, and what lies about on that. */
const PLACES = {
  forest: ['sky/forest', 'forest', 'moss', 'mud'],
  mountain: ['mountain', 'sky/mountain', 'scree', 'moss'],
  beach: ['beach', 'sky/beach', 'shingle'],
  city: ['city', 'sky/city', 'setts'],
};
/** Bytes handed to the graphics chip in one frame. Four million take it a millisecond or two. */
const PIECE = 4 << 20;
/** Frames in which a ground turns into the larger one: moss that is suddenly other moss would be seen. */
const FADE = 24;
/** After this many in a row that did not come, the folder is not there or the line is down. */
const GIVE_UP = 4;

const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D tNew;
uniform int level;
out vec4 to;
void main() { to = texelFetch(tNew, ivec2(gl_FragCoord.xy), level); }`;

/**
 * The part that talks to the graphics chip itself. three can fill a texture, but
 * only all at once; this does it a piece at a time and mixes old into new.
 */
function createBench(renderer) {
  const gl = renderer.getContext();
  const from = gl.createFramebuffer();
  const to = gl.createFramebuffer();
  const none = gl.createVertexArray();
  const scratch = [];
  let prog = null;
  const at = {};
  const raw = (t) => renderer.properties.get(t).__webglTexture;

  function program() {
    prog = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'no program');
    at.level = gl.getUniformLocation(prog, 'level');
  }

  /** A flat picture on the chip to gather the pieces in. */
  function sheet(i, srgb) {
    if (!scratch[i]) {
      scratch[i] = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, scratch[i]);
      gl.texStorage2D(gl.TEXTURE_2D, LEVELS, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, SIZE, SIZE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    return scratch[i];
  }

  /** Rows y0 to y0+n of a picture. `flip` is for the skies, which lie upside down as three's pictures do. */
  function rows(texture, pic, y0, n, flip) {
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const w = pic.width * 4;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, flip ? pic.height - y0 - n : y0, pic.width, n, gl.RGBA, gl.UNSIGNED_BYTE, pic.px.subarray(y0 * w, (y0 + n) * w));
  }

  return {
    raw,
    sheet,
    rows,
    /** three keeps a list of what is set on the chip. After we have been at it, that list is wrong. */
    leave() { renderer.resetState(); },

    mips(t) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); },

    /**
     * The small pictures into the large array: each size of theirs is the next
     * smaller one of ours, and the largest is theirs pulled out to twice.
     */
    carry(small, large, size, layers) {
      gl.getError();
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
      const top = Math.log2(size);
      for (let i = 0; i < layers; i++) {
        for (let l = 0; l < LEVELS; l++) {
          const k = Math.min(Math.max(0, l - (LEVELS - 1 - top)), top);
          gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, small, k, i);
          gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, large, l, i);
          const a = size >> k;
          const b = SIZE >> l;
          gl.blitFramebuffer(0, 0, a, a, 0, 0, b, b, gl.COLOR_BUFFER_BIT, a === b ? gl.NEAREST : gl.LINEAR);
        }
      }
      return gl.getError() === 0;
    },

    /** Mixes so much of a gathered picture into one layer, at every size of it. */
    mix(flat, large, layer, k) {
      if (!prog) program();
      gl.useProgram(prog);
      gl.bindVertexArray(none);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, flat);
      gl.bindSampler(0, null);
      for (const off of [gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE]) gl.disable(off);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendColor(0, 0, 0, k);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to);
      for (let l = 0; l < LEVELS; l++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, large, l, layer);
        gl.viewport(0, 0, SIZE >> l, SIZE >> l);
        gl.uniform1i(at.level, l);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    },

    dispose() {
      for (const t of scratch) gl.deleteTexture(t);
      scratch.length = 0;
      gl.deleteFramebuffer(from);
      gl.deleteFramebuffer(to);
      gl.deleteVertexArray(none);
      if (prog) gl.deleteProgram(prog);
    },
  };
}

/** A texture of three's that is there on the chip and has nothing in it yet. */
function empty(renderer, t, like) {
  for (const k of ['colorSpace', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'generateMipmaps', 'anisotropy', 'format', 'type']) t[k] = like[k];
  t.source.dataReady = false;
  t.needsUpdate = true;
  renderer.initTexture(t);
  return t;
}

/**
 * Gives an array twice the room, with the phones' pictures still in it. The texture
 * itself stays, because the ground has long taken hold of it: what it stands for on
 * the chip is exchanged, and the small one is thrown away with the one that came for it.
 */
function enlarge(renderer, bench, t) {
  const { width, depth } = t.image;
  const big = empty(renderer, new THREE.DataArrayTexture(null, SIZE, SIZE, depth), t);
  const ok = bench.carry(bench.raw(t), bench.raw(big), width, depth);
  if (ok) {
    const a = renderer.properties.get(t);
    const b = renderer.properties.get(big);
    [a.__webglTexture, b.__webglTexture] = [b.__webglTexture, a.__webglTexture];
    t.image.width = t.image.height = SIZE;
  }
  bench.leave();
  big.dispose();
  return ok;
}

/** The next frame the game draws, or a quarter of a second where it draws none. */
function nextFrame(renderer) {
  const now = renderer.info.render.frame;
  const t = performance.now();
  return new Promise((done) => {
    const look = () => { if (renderer.info.render.frame !== now || performance.now() - t > 250) done(); else setTimeout(look, 4); };
    setTimeout(look, 4);
  });
}

/** Everything there is, the place the player is in first and the rest in the order they are met. */
function order() {
  const here = biomeAt(state.player.pos.x, state.player.pos.z);
  const list = [];
  for (let i = 0; i < 4; i++) list.push(...PLACES[BIOME_NAMES[(here + i) % 4]]);
  // Only from dusk on is the evening sky seen.
  if (state.env.time === 'day') list.push('sky/dusk'); else list.unshift('sky/dusk');
  return [...new Set(list)];
}

/**
 * @param {{renderer:THREE.WebGLRenderer, tex:object, skies:object}} o  what assets.js has just loaded
 * @returns {{state:object, over:Promise, stop:Function}|null}  null where it cannot be done: the small pictures do then
 */
export function createPack(o) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  try { return start(o); } catch (e) { console.warn('studio pack:', e && e.message); return null; }
}

function start({ renderer, tex, skies }) {
  const bench = createBench(renderer);
  const now = { done: [], lost: [], bytes: 0, busy: '' };
  let stopped = false;

  // The smallest phones have five; nobody who comes here does.
  const large = tex.groundD.image.depth === GROUNDS.length && renderer.capabilities.maxTextureSize >= SIZE
    && enlarge(renderer, bench, tex.groundD) && enlarge(renderer, bench, tex.groundN);

  // Taken on when there is something for it to do, and another one after it has failed: one
  // that never arrived says so only once, and whoever asked it later would wait for ever.
  const asked = new Map();
  let worker = null;
  function hire() {
    const w = new Worker(new URL('./unpack.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      const a = asked.get(data.id);
      asked.delete(data.id);
      if (a) { if (data.error) a.no(new Error(data.error)); else a.yes(data); }
    };
    w.onerror = (e) => {
      if (worker === w) worker = null;
      w.terminate();
      for (const a of asked.values()) a.no(new Error(e.message || 'the worker failed'));
      asked.clear();
    };
    return w;
  }

  const picture = async (path) => {
    const stamp = STAMPS[path];
    const blob = await retry(() => load(`studio/${path}${stamp ? `?${stamp}` : ''}`, 'blob'));
    now.bytes += blob.size;
    return new Promise((yes, no) => { asked.set(path, { yes, no }); worker = worker || hire(); worker.postMessage({ id: path, blob, tall: path.startsWith('ground/') }); });
  };

  /** Fetched and unpacked, and nothing put up yet. */
  const fetched = (name) => {
    const p = name.startsWith('sky/')
      ? picture(`${name}.avif`).then((pic) => [pic])
      : Promise.all([picture(`ground/${name}_c.avif`), picture(`ground/${name}_n.avif`)]);
    p.catch(() => {});      // it is waited for later, and must not count as nobody's until then
    return p;
  };

  async function pieces(texture, pic, flip) {
    const n = Math.max(1, Math.floor(PIECE / (pic.width * 4)));
    for (let y = 0; y < pic.height && !stopped; y += n) {
      await nextFrame(renderer);
      bench.rows(texture, pic, y, Math.min(n, pic.height - y), flip);
      bench.leave();
    }
  }

  async function hangSky(name, [pic]) {
    const old = skies[name].front;
    const t = empty(renderer, new THREE.DataTexture(null, pic.width, pic.height), old);
    await pieces(bench.raw(t), pic, true);
    if (stopped) { t.dispose(); return; }
    skies[name].front = t;
    await nextFrame(renderer);
    await nextFrame(renderer);
    old.dispose();
  }

  async function layGround(name, [colour, slopes]) {
    if (colour.width !== SIZE || colour.height !== SIZE || slopes.width !== SIZE || slopes.height !== SIZE) throw new Error(`${name} has another size`);
    const layer = GROUNDS.findIndex((g) => g.name === name);
    const both = [[bench.sheet(0, true), colour, tex.groundD], [bench.sheet(1, false), slopes, tex.groundN]];
    bench.leave();
    for (const [flat, pic] of both) {
      await pieces(flat, pic, false);
      await nextFrame(renderer);
      bench.mips(flat);
      bench.leave();
    }
    for (let i = 0; i < FADE && !stopped; i++) {
      await nextFrame(renderer);
      // A half, a third, a quarter of the way there, backwards: even steps, and the last is all of it.
      for (const [flat, , array] of both) bench.mix(flat, bench.raw(array), layer, 1 / (FADE - i));
      bench.leave();
    }
  }

  async function run() {
    const left = new Set(order().filter((n) => n.startsWith('sky/') || large));
    const jobs = new Map();
    let bad = 0;
    while (left.size && !stopped && bad < GIVE_UP) {
      // Asked again each time: the player has moved on meanwhile.
      const [name, after] = order().filter((n) => left.has(n));
      if (!jobs.has(name)) jobs.set(name, fetched(name));
      // One ahead, so that the line is never idle; more would only be held in memory.
      if (after && !jobs.has(after) && jobs.size < 2) jobs.set(after, fetched(after));
      left.delete(name);
      now.busy = name;
      try {
        const pics = await jobs.get(name);
        if (stopped) break;
        await (name.startsWith('sky/') ? hangSky(name.slice(4), pics) : layGround(name, pics));
        now.done.push(name);
        bad = 0;
      } catch (e) {
        console.warn('studio picture:', String((e && e.message) || e));
        now.lost.push(name);
        bad++;
      }
      jobs.delete(name);
    }
    now.busy = '';
  }

  const over = run().catch((e) => console.warn('studio pack:', e && e.message)).then(() => { if (worker) worker.terminate(); bench.dispose(); });
  return { state: now, over, stop() { stopped = true; } };
}
