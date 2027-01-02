/**
 * For the tools that play Learn mode in plain node: what stands in for the things that are
 * only there to be looked at. world.js with its houses, play.js, monster.js and player.js
 * stay the real ones. Import this before anything out of src/.
 */
import { registerHooks } from 'node:module';

/* ------------------------------------------------- what is only looked at */
/** Takes everything that is asked of it, and is nothing. */
const nothing = () => { const f = function () {}; return new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === Symbol.iterator ? function* () {} : (t[k] ??= nothing())), apply: () => nothing(), construct: () => nothing(), set: (t, k, v) => { t[k] = v; return true; } }); };
globalThis.nothing = nothing;
const EMPTY = ['createWater', 'createWakes', 'createLitter', 'createWeather', 'createMotes', 'createLeaves', 'createSkyline', 'createIce'];
const shell = (names) => `import * as THREE from 'three'; const part = () => { const n = globalThis.nothing(), g = new THREE.Group(); return new Proxy({}, { get: (t, k) => (k in t ? t[k] : ['group', 'mesh', 'air', 'puffs', 'spray'].includes(k) ? (t[k] = new THREE.Group()) : n[k]), set: (t, k, v) => { t[k] = v; return true; } }); };\n` + names.map((n) => `export const ${n} = () => part();`).join('\n');
const STAND = {
  'world/props.js': (real) => `import * as THREE from 'three'; import { createBuildings } from './buildings.js'; import { NIGHT, duneHeight } from '${real}?real'; export { NIGHT, duneHeight };
    export function createProps(ctx) {
      const group = new THREE.Group(), blank = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), tex = new Proxy({}, { get: () => blank });
      const buildings = createBuildings({ kinds: {}, tex, night: NIGHT, group, engine: ctx.engine });
      return { group, buildings, kinds: {}, kind() {}, put() {}, fill() {}, footprint: (k, sx, sz, yaw, out) => { out[0] = out[1] = 0; out[2] = sx; out[3] = sz; return out; },
        trees: { put() {}, young() {}, at() {}, begin() {} }, materials: globalThis.nothing(), info: new Proxy({}, { get: () => ({ size: [1, 1, 1], lods: [] }) }) };
    }`,
  'world/ground.js': (real) => `export * from '${real}?real'; import * as THREE from 'three'; export const createGroundMaterial = () => new THREE.MeshBasicMaterial(); export const setGroundDetail = () => {};`,
  'entities/signs.js': () => 'export const createSigns = () => globalThis.signs;',
  'ui/learn.js': () => 'export const createLearnUI = () => ({ update() {} });',
  'learn/rest.js': () => 'export const createRest = () => ({ reset() {}, pose() {} });',
  'entities/monsterFace.js': () => `import * as THREE from 'three'; export const buildFace = () => ({ group: new THREE.Group(), update() {}, setAnger() {}, setMouthOpen() {}, reset() {}, materials: [] });`,
  'entities/hand.js': () => `import * as THREE from 'three'; export const SEATED = 0.74; export const createHand = () => { const h = globalThis.nothing(); h.group = new THREE.Group(); return h; };`,
};
registerHooks({
  load(url, context, next) {
    const at = url.replace(/.*\/src\//, ''), name = at.replace(/^world\/|\.js$/g, ''), one = EMPTY.find((n) => n.toLowerCase() === 'create' + name);
    if (one) return { format: 'module', shortCircuit: true, source: shell([one]) };
    if (STAND[at]) return { format: 'module', shortCircuit: true, source: STAND[at](url) };
    return next(url.replace('?real', ''), context);
  },
});
const shelf = new Map();
Object.assign(globalThis, {
  window: globalThis, innerWidth: 832, innerHeight: 384, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), location: { search: '?detail=0.3', href: 'http://x/' },
  localStorage: { getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => shelf.set(k, String(v)), removeItem: (k) => shelf.delete(k) },
  document: { body: { classList: { add() {}, remove() {} } }, addEventListener() {}, visibilityState: 'visible', createElement: () => nothing(), querySelectorAll: (q) => (/emtc-btn/.test(q) ? [{ getBoundingClientRect: () => ({ right: 212 }) }] : []), querySelector: () => null },
});
