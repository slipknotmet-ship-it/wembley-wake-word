import { S, C } from './buildingKit.js';
import { STREET } from './buildingWorks.js';

/**
 * world/buildingStyles.js - which pieces go with which, and what colours they wear.
 *
 * A house is never drawn as a whole. It is a front, a door with its steps, a roof, two
 * flanks, a back and what stands on the roof, and FAMILIES says which of those a street
 * of one time and one purse would have put together. The big ones are walls of equal
 * panels round all four sides; GREAT says how.
 *
 * COLOURS are what a wall comes to on the average, as you would match it on a card held
 * against it: the scans in tools/bake-city.py are all brought to grey for that. Real
 * brick is a good deal browner than one remembers. There are six different bricks.
 */

/* ------------------------------------------------------------ the palette */

const B = {
  red: [S.RED, 0x8a6353], red2: [S.RED, 0x7a5647], orange: [S.RED, 0x986f59], brown: [S.RED, 0x6d5246],
  dark: [S.DARK, 0x68534c], dark2: [S.DARK, 0x785c50], plum: [S.DARK, 0x5d4a48],
  clink: [S.CLINK, 0x85675b], clink2: [S.CLINK, 0x75594e],
  rose: [S.WASH, 0x947468], rose2: [S.WASH, 0x7f6154], rose3: [S.WASH, 0xa08374],
  buff: [S.STOCK, 0xa6937a], buff2: [S.STOCK, 0x948066], straw: [S.STOCK, 0xb5a486],
  cream: [S.WORN, 0xc4bdad], ox: [S.WORN, 0x74504a], grey: [S.WORN, 0x8c9797], blue: [S.WORN, 0x566672], white: [S.WORN, 0xd2cec4],
};
const BROWN = [[S.ASHLAR, 0x6f584b], [S.PLASTER, 0x77604f], [S.ASHLAR, 0x604c42], [S.PLASTER, 0x856e5f], [S.ASHLAR, 0x7c6656]];
const SAND = [[S.ASHLAR, 0xb3a58d], [S.ASHLAR, 0xa4988a], [S.PLASTER, 0xbdb19c], [S.ASHLAR, 0x9a8c78]];
const GRANITE = [[S.BLOCK, 0x8a8984], [S.ASHLAR, 0x94928c], [S.BLOCK, 0x777672], [S.ASHLAR, 0xa09c95]];
/** What the sides and backs are of: whatever was cheapest that year, and sometimes whitewashed or tarred. */
const PLAIN = [B.red2, B.dark2, B.buff2, B.rose2, B.clink2, B.brown, B.red, B.plum, B.orange, [S.WORN, 0x857c70], B.dark];
const SLATE = [[S.SLATE, 0x565b61], [S.SLATE, 0x4c5450], [S.SLATE, 0x605862], [S.SLATE, 0x6d6058], [S.SLATE, 0x474b52]];
const SHINGLE = [[S.SHINGLE, 0x5d5a55], [S.SHINGLE, 0x6c5f52], [S.SHINGLE, 0x4b4d50]];
const GREEN = [0x678a7b, 0x769483, 0x557366, 0x7e9b8c];                                   // copper that has seen a hundred winters
const PAINTED = [0x3b2c25, 0x26302c, 0x2c3138, 0xb9af9b, 0x4a2f2a];
const IRON = [0x1b1d1f, 0x1d2420, 0x232327];
const DOORS = [0x1b1d20, 0x572a25, 0x1f3a2c, 0x202c44, 0x5f4029, 0x402a38, 0x44707a, 0x823c32, 0xa98a40, 0x33524a, 0x2f3b55, 0xcfc8b6];
const FRAMES = [0x25272a, 0xd3cdbe, 0x3c2d25, 0xdad5c8, 0x2b3b33, 0x8b8e8c, 0x4a2622];
const SHUTTERS = [0x1e2123, 0x22372c, 0x23304a, 0x4c2824, 0x53646f, 0x3a4a3c, 0x2b2b2d];
const SHOPS = [0x1f3a2c, 0x23304a, 0x572a25, 0x24272a, 0x3f5f63, 0x664b34, 0x46304a, 0xb0a88e, 0x773a32, 0x50603f];
const CLAPS = [0xb5b9a6, 0xd0c8a6, 0x9aa9b0, 0xc2bdb1, 0x9a6a58, 0xd8d5ca, 0x8a9884, 0xc6a98e, 0x7c8b98, 0xb5a27f, 0x707f73, 0xcfbfb3, 0x5f6f7c, 0xa9b6b4, 0x84705c];

/* --------------------------------------------------------- houses in rows */

/**
 *   share   how often it turns up when nobody asks for one
 *   fronts, doors, heads   names out of FRONTS, DOORS (of the right height) and HEADS
 *   ends, backs   what its side and its yard show where no neighbour stands
 *   looks   how many liveries; `colours` the cards each of them is dealt from
 *   odds    how many in ten have shutters, flower boxes, coolers in the window, ivy ...
 */
export const FAMILIES = {
  /** Back Bay. Brownstone or brick with brownstone, a mansard of slate, eight steps up to the door. */
  brownstone: {
    share: 16, fronts: ['back1', 'back2', 'back3', 'back4'], doors: ['stone', 'portal', 'iron'], heads: ['three', 'barrel', 'broad', 'tall', 'rail', 'press', 'gable'], looks: 30,
    ends: ['party', 'oriel', 'windows', 'ivy'], backs: ['brick', 'rows', 'porches'], odds: { boxes: 5, garden: 8, coolers: 2, ivy: 5 },
    colours: { wall: [BROWN[0], B.red, BROWN[1], B.dark, BROWN[2], B.orange, B.rose, BROWN[4], B.buff, B.red2, SAND[1], B.plum], base: [BROWN[0], BROWN[2], BROWN[1], BROWN[4]], trim: [BROWN[1], BROWN[3], SAND[0], BROWN[4], SAND[1]], roof: SLATE, copper: [...GREEN, PAINTED[0], PAINTED[1]], party: PLAIN, frame: FRAMES, door: DOORS, accent: SHOPS },
  },
  /** Beacon Hill. Flat, red and plain, white wood round the door, black shutters, violet panes. */
  federal: {
    share: 13, fronts: ['fed1', 'fed2', 'fed3'], doors: ['fan', 'plain', 'porch'], heads: ['ridge', 'corbel', 'tall', 'rail'], looks: 24,
    ends: ['windows', 'ivy', 'party'], backs: ['rows', 'brick'], odds: { shutters: 8, boxes: 7, balcony: 7, ivy: 7, garden: 6 },
    colours: { wall: [B.red, B.rose2, B.orange, B.red2, B.rose, B.clink2, B.brown, B.cream], base: [B.red2, B.brown, GRANITE[1]], trim: [SAND[2], GRANITE[3], SAND[1], [S.PAINT, 0xd6d2c6]], roof: [SLATE[0], SLATE[4], SHINGLE[0], SLATE[2]], copper: [GREEN[2], PAINTED[1], PAINTED[2], GREEN[0]], party: [...PLAIN.slice(2), ...PLAIN.slice(0, 2)], frame: [0xdad5c8, 0xd3cdbe, 0xdad5c8, 0xcfc8b6], door: DOORS, accent: SHUTTERS },
  },
  /** South End. One round bow after another down the whole street, iron like black lace beside the steps. */
  bowfront: {
    share: 15, fronts: ['south1', 'south2', 'south3'], doors: ['iron', 'stone', 'iron', 'portal'], heads: ['three', 'barrel', 'tall', 'broad', 'corbel'], looks: 28,
    ends: ['party', 'windows', 'oriel', 'ghost'], backs: ['porches', 'brick', 'rows'], odds: { boxes: 5, garden: 9, coolers: 4, ivy: 4 },
    colours: { wall: [B.red, B.red2, B.rose, B.orange, B.rose2, B.dark2, B.clink, B.brown, B.cream, B.ox], base: [BROWN[0], BROWN[2], BROWN[3]], trim: [BROWN[1], BROWN[3], BROWN[4], SAND[1]], roof: SLATE, copper: [PAINTED[0], PAINTED[1], GREEN[2], PAINTED[4], PAINTED[3]], party: [...PLAIN.slice(4), ...PLAIN.slice(0, 4)], frame: FRAMES, door: DOORS, accent: SHOPS },
  },
  /** North End. Brick, narrow and high, an iron stair down the front, somebody's bakery below. */
  tenement: {
    share: 13, fronts: ['north1', 'north2', 'north3'], doors: null, heads: ['corbel', 'press', 'corbel', 'rail'], looks: 26,
    ends: ['escape', 'ghost', 'party', 'windows'], backs: ['porches', 'brick'], odds: { boxes: 5, coolers: 6, awning: 7, sign: 8, garden: 5, ivy: 2 },
    colours: { wall: [B.buff, B.red, B.dark2, B.straw, B.rose2, B.orange, B.clink, B.buff2, B.red2, B.grey], base: [SAND[3], [S.PLASTER, 0x8a8177], B.brown, BROWN[3], GRANITE[1]], trim: [SAND[0], SAND[2], BROWN[3], [S.CONCRETE, 0xb5afa3]], roof: SLATE, copper: [GREEN[0], PAINTED[0], GREEN[2], PAINTED[3], PAINTED[1], 0x5b4a3a], party: [...PLAIN.slice(6), ...PLAIN.slice(0, 6)], frame: FRAMES, door: SHOPS, accent: SHOPS },
  },
  /** Three flats one over the other, all of wood, each with its own porch. */
  decker: {
    share: 8, fronts: ['deck1', 'deck2', 'deck3'], doors: null, heads: ['deck'], looks: 200, alone: true,
    ends: ['windows'], backs: ['porches', 'rows'], odds: { shutters: 2, coolers: 7, garden: 6 },
    colours: { wall: CLAPS.map((c, i) => [i % 4 === 3 ? S.SHINGLE : S.CLAP, c]), base: [[S.CONCRETE, 0x86827a], GRANITE[0], B.red2], trim: [0xd6d1c4, 0xd8cfb9, 0xdcd9d1, 0x6e7a70, 0xcfd3d0], roof: SHINGLE, copper: [0xd6d2c6, 0x8b8e8c], party: null, frame: [0xdad5c8, 0xd3cdbe, 0x2b2d30, 0x4a2622], door: DOORS, accent: SHUTTERS },
  },
  /** The street where brownstones took in shops: one half a flight down, one up, glass on both. */
  shophouse: {
    share: 11, fronts: ['new1', 'new2'], doors: ['stone', 'iron', 'portal', 'fan', 'plain'], heads: ['three', 'tall', 'press', 'rail', 'broad', 'gable'], looks: 26,
    ends: ['party', 'ghost', 'oriel'], backs: ['brick', 'rows'], odds: { boxes: 6, sign: 9, garden: 7, ivy: 3 },
    colours: { wall: [B.red, BROWN[0], B.orange, SAND[1], B.rose, B.dark, BROWN[1], B.buff, B.red2, B.cream], base: [BROWN[0], SAND[1], BROWN[2], GRANITE[1]], trim: [BROWN[3], SAND[0], SAND[2], BROWN[1]], roof: SLATE, copper: [...GREEN, PAINTED[1], PAINTED[2]], party: [...PLAIN.slice(8), ...PLAIN.slice(0, 8)], frame: FRAMES, door: DOORS, accent: SHOPS },
  },
  /** Ten years old, where something burned down: brick, tall glass, zinc, and a terrace on top. */
  infill: {
    share: 4, fronts: ['infill'], doors: null, heads: ['glass', 'corbel'], looks: 10,
    ends: ['party', 'escape'], backs: ['rows'], odds: { garden: 4 },
    colours: { wall: [B.dark, B.plum, B.straw, B.red2, B.grey], base: [[S.CONCRETE, 0x8d8b86], GRANITE[2], B.plum], trim: [[S.CONCRETE, 0x9a9892], [S.CONCRETE, 0x7e7c78]], roof: [[S.METAL, 0x5a6066]], copper: [0x55595c, 0x3a3f42], party: [B.dark2, B.brown, B.buff2], frame: [0x25272a, 0x33383c, 0x3c2d25], door: [0x25272a, 0x664b34], accent: [0x33383c, 0x572a25, 0x2b3b33] },
  },
};

/** What is solid of a front besides the house: the bay and what the fence shuts in. From, to along the front, and how far out. */
export const YARDS = {
  back1: [0.15, 4.25, 1.5], back2: [3.1, 7.45, 1.45], back3: [2.95, 6.45, 1.3], back4: [0.1, 5.1, 1.55], fed2: [0.25, 5.2, 0.66],
  south1: [0.1, 4.45, 1.8], south2: [2.35, 6.2, 1.65], south3: [0.1, 4.9, 1.55], new1: [0.3, 4.6, 0.47],
  deck1: [4.55, 7.25, 0.74], deck3: [0.15, 2.85, 0.74],
};
/** The lowest porch of a wooden house: from, to. It is a step you can hop on. */
export const PORCHES = { deck1: [0.15, 4.35], deck2: [0.1, 7.5], deck3: [3.0, 7.0] };

/* ------------------------------------------------------- the large ones */

const deal = (list, r) => list[Math.floor(r * list.length * 0.9999)];
/** n panels: `odd` in the places it is given, the rest plain. */
const line = (n, plain, odd = {}) => Array.from({ length: n }, (_, i) => odd[i] ?? plain);

/**
 *   panel   the width of one; `w` and `d` how many of them make a front and a flank
 *   n       storeys as PANELS counts them: from, to
 *   walls(nx, nz, v)   what stands on each side, left to right as you look at it; v is which of `ways`
 *   top     what closes it: 'lid' a flat roof, 'hip', or a crown made for it; things: what may stand on that
 */
export const GREAT = {
  /** Fort Point. Brick, iron stars, arches full of small panes, a door on every floor to pull bales in at. */
  warehouse: {
    share: 10, panel: 4.4, w: [2, 4], d: [2, 5], n: [5, 7], ways: 6, looks: 14, top: 'lid', things: ['tank', 'hatch', 'light', 'plant'],
    walls: (nx, nz, v) => ({
      front: line(nx, v % 2 ? 'wareShop' : 'ware', { [v % nx]: 'wareLift' }), back: line(nx, 'ware', { [(v + 1) % nx]: v % 3 ? 'wareLift' : 'ware' }),
      left: line(nz, 'ware', { [nz - 1]: v % 2 ? 'wareShop' : 'ware', [v % nz]: v > 2 ? 'wareLift' : 'ware' }), right: line(nz, 'ware', { 0: v % 2 ? 'wareShop' : 'ware', [(v + 1) % nz]: 'wareLift' }),
    }),
    colours: { wall: [B.red, B.brown, B.clink, B.dark, B.orange, B.buff2, B.red2], base: [B.brown, GRANITE[0], B.plum], trim: [B.red2, B.brown, GRANITE[1], B.dark2], roof: SLATE, copper: PAINTED, party: null, frame: [0x25272a, 0x2b3b33, 0x33424c, 0x4a2622], door: [0x33524a, 0x572a25, 0x3c4a56, 0x5f4029, 0x26302c], accent: SHOPS, wood: [0x6f5a48, 0x5d4a3c] },
  },
  /** The market: a temple at either end, arches all along, and a dome of green copper over the middle. */
  market: {
    share: 2, fixed: [12, 24], n: [3, 3], ways: 2, looks: 4, top: 'hallRoof', only: true,
    walls: () => ({ front: ['hallEnd'], back: ['hallEnd'], left: line(7, 'hall'), right: line(7, 'hall') }),
    colours: { wall: [GRANITE[3], GRANITE[1], SAND[1]], base: [GRANITE[1], GRANITE[3]], trim: [GRANITE[3], SAND[2]], roof: [SLATE[0], SLATE[4]], copper: [GREEN[0], GREEN[1]], party: null, frame: [0x2b3b33, 0xd3cdbe], door: [0x1f3a2c, 0x572a25], accent: [0x22503c, 0x66312b, 0x23304a] },
  },
  /** Romanesque: rough granite, bands of brownstone, an arch you could drive a coach through. */
  romanesque: {
    share: 4, panel: 4.4, w: [3, 3], d: [3, 5], n: [3, 4], ways: 4, looks: 8, top: 'hip', corner: 'cone',
    walls: (nx, nz, v) => ({ front: v % 2 ? ['romanArch', 'roman'] : ['roman', 'romanArch'], back: line(nx, 'roman'), left: line(nz, 'roman'), right: line(nz, 'roman') }),
    colours: { wall: [GRANITE[0], GRANITE[2], [S.BLOCK, 0x8f8375], B.brown], base: [BROWN[2], GRANITE[2]], trim: [BROWN[0], BROWN[2], BROWN[4]], roof: [SLATE[3], SLATE[0], SLATE[2]], copper: [GREEN[2], GREEN[0]], party: null, frame: [0x3c2d25, 0x4a2622, 0x25272a], door: [0x5f4029, 0x3c2d25], accent: [0x572a25] },
  },
  /** Downtown about 1905: a base, a shaft and a capital, like a column a dozen storeys high. */
  downtown: {
    share: 5, panel: 3.3, w: [3, 5], d: [4, 7], n: [9, 13], ways: 4, looks: 12, top: 'lid', things: ['tank', 'plant', 'hatch', 'plant'],
    walls: (nx, nz, v) => ({ front: line(nx, 'down', { [v % 2 ? 0 : Math.floor(nx / 2)]: 'downDoor' }), back: line(nx, 'down'), left: line(nz, 'down', v > 1 ? { [nz - 2]: 'downDoor' } : {}), right: line(nz, 'down') }),
    colours: { wall: [B.buff, B.red, SAND[1], B.dark2, B.straw, B.rose2, SAND[3], B.orange], base: [GRANITE[1], SAND[1], GRANITE[3]], trim: [SAND[2], SAND[0], [S.PLASTER, 0xb4aa96]], roof: SLATE, copper: [...GREEN, 0x6a5a48], party: null, frame: [0x25272a, 0x2b3b33, 0x3c2d25], door: [0x664b34, 0x25272a], accent: [0x2b3b33, 0x572a25] },
  },
  /** Blue glass that is mostly sky. */
  tower: {
    share: 1, panel: 4.4, w: [3, 3], d: [3, 4], n: [11, 15], ways: 2, looks: 4, top: 'lid', things: ['plant', 'plant'], only: true,
    walls: (nx, nz, v) => ({ front: line(nx, 'glass', { [1]: 'glassDoor' }), back: line(nx, 'glass'), left: line(nz, 'glass'), right: line(nz, 'glass', v ? { 1: 'glassDoor' } : {}) }),
    colours: { wall: [[S.CONCRETE, 0x8a9298], [S.CONCRETE, 0x5b4a3e], [S.CONCRETE, 0xa79e90], [S.CONCRETE, 0x565c62]], base: [[S.CONCRETE, 0x7f858a], [S.ASHLAR, 0x77706a]], trim: [[S.METAL, 0x9aa6ae], [S.METAL, 0x6b5848], [S.METAL, 0xb0aa9e], [S.METAL, 0x4a5056]], roof: [[S.METAL, 0x5a6066]], copper: [0x55595c], party: null, frame: [0x8fa3b0, 0x5a4a3e, 0xa3a8a6, 0x3d464e], door: [0x33383c], accent: [0x33383c] },
  },
  /** The hall the city built itself in the sixties, and has argued about ever since. */
  civic: {
    share: 1, panel: 4.4, w: [3, 3], d: [3, 5], n: [6, 7], ways: 2, looks: 4, top: 'lid', things: ['plant', 'hatch'], only: true,
    walls: (nx, nz) => ({ front: line(nx, 'civic'), back: line(nx, 'civic'), left: line(nz, 'civic'), right: line(nz, 'civic') }),
    colours: { wall: [[S.CONCRETE, 0x9d978c], [S.CONCRETE, 0x857c70], [S.CONCRETE, 0x8b8a86], [S.CONCRETE, 0xa39a86]], base: [B.brown, [S.CONCRETE, 0x7c776e]], trim: [[S.CONCRETE, 0xaaa397]], roof: [[S.CONCRETE, 0x6a675f]], copper: [0x55595c], party: null, frame: [0x25272a, 0x3c2d25], door: [0x25272a], accent: [0x25272a] },
  },
  /** Where two streets meet: a round corner with a cap of copper, a pub under it with its lamps lit. */
  corner: {
    share: 6, panel: 4.4, w: [2, 3], d: [2, 3], n: [4, 6], ways: 6, looks: 14, top: 'lid', things: ['stack', 'hatch', 'stack2', 'light'], corner: 'turret',
    walls: (nx, nz, v) => ({ front: line(nx, v % 2 ? 'pub' : 'pubDoor', { [v % nx]: 'pubDoor', [(v + 1) % nx]: 'pub' }), back: line(nx, 'pubPlain'), left: line(nz, 'pubPlain', { [nz - 1]: 'pub', 0: v % 3 ? 'pubPlain' : 'pubDoor' }), right: line(nz, 'pubPlain', { 0: 'pub' }) }),
    colours: { wall: [B.red, B.orange, B.rose, B.buff, B.dark2, B.red2, BROWN[4]], base: [BROWN[0], GRANITE[1], BROWN[2], SAND[1]], trim: [SAND[0], BROWN[3], SAND[2], BROWN[1]], roof: SLATE, copper: [...GREEN, PAINTED[1]], party: null, frame: FRAMES, door: [0x1f3a2c, 0x572a25, 0x24272a, 0x23304a, 0x5f4029, 0x1d4038], accent: SHOPS },
  },
  /* The three you steer by. They only stand where somebody puts them. */
  statehouse: {
    share: 0, panel: 4.4, w: [3, 3], d: [3, 3], n: [4, 4], ways: 1, looks: 2, top: 'lid', crown: 'gold', only: true, land: true,
    walls: (nx, nz) => ({ front: ['stateFront'], back: line(nx, 'state'), left: line(nz, 'state'), right: line(nz, 'state') }),
    colours: { wall: [B.red, B.orange], base: [B.red2], trim: [[S.PAINT, 0xd0cbbf]], roof: [SLATE[0]], copper: [GREEN[0]], party: null, frame: [0xdad5c8], door: [0x1f3a2c, 0x1b1d20], accent: [0x1e2123] },
  },
  clocktower: {
    share: 0, panel: 4.4, w: [3, 3], d: [3, 4], n: [4, 4], ways: 2, looks: 2, top: 'hip', tower: 'clock', only: true, land: true,
    walls: (nx, nz) => ({ front: ['roman', null, 'roman'], back: line(nx, 'roman'), left: line(nz, 'roman'), right: line(nz, 'roman') }),
    colours: { wall: [GRANITE[3], GRANITE[1]], base: [GRANITE[1]], trim: [GRANITE[3], SAND[1]], roof: [SLATE[0], SLATE[2]], copper: [GREEN[0]], party: null, frame: [0x25272a], door: [0x5f4029], accent: [0x25272a] },
  },
  church: {
    share: 0, fixed: [10.4, 21], whole: 'steeple', ways: 1, looks: 2, only: true, land: true, high: 9.2,
    colours: { wall: [B.red, B.rose2], base: [B.red2], trim: [[S.PAINT, 0xd8d3c8]], roof: [SLATE[0], SLATE[4]], copper: [GREEN[2]], party: null, frame: [0xdad5c8], door: [0x1b1d20, 0x1f3a2c], accent: [0x1e2123] },
  },
};
export const KINDS = { ...FAMILIES, ...GREAT };

/* ------------------------------------------------------------ the liveries */

/** Liveries are dealt so that every list goes round at its own pace: no two in a family come out alike. */
function cards(K, i) {
  const c = K.colours, n = { wall: 1, base: 1, trim: 3, roof: 2, copper: 5, party: 1, frame: 2, door: 5, accent: 3, wood: 1 }, out = {};
  const lap = (len) => Math.floor(i / len);
  for (const s in n) if (c[s]) { const L = c[s]; out[s] = L[(i * (L.length % n[s] === 0 && n[s] > 1 ? 1 : n[s]) + lap(c.wall.length) * (s === 'wall' ? 0 : 1) + (s === 'door' ? lap(L.length) * 3 : 0)) % L.length]; }
  out.party = out.party || out.wall;
  return out;
}

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
/** @returns {{data:Float32Array, n:number, rows:Object<string, number[]>}} sixteen colours to a row; alpha is the surface */
export function buildLooks() {
  let n = 0;
  for (const k in KINDS) n += KINDS[k].looks;
  n += STREET.length;
  const data = new Float32Array(16 * 4 * n), rows = {};
  let r = 0;
  for (const k in KINDS) {
    rows[k] = [];
    for (let i = 0; i < KINDS[k].looks; i++, r++) {
      const L = cards(KINDS[k], i), wood = KINDS[k].fronts && KINDS[k].fronts[0].startsWith('deck');
      const put = (slot, v, mat = S.PLASTER) => {
        const [a, hex] = Array.isArray(v) ? v : [mat, v];
        data.set([lin(hex >> 16), lin((hex >> 8) & 255), lin(hex & 255), a], (r * 16 + slot) * 4);
      };
      put(C.WALL, L.wall); put(C.BASE, L.base); put(C.TRIM, L.trim, wood ? S.PAINT : S.PLASTER); put(C.FRAME, L.frame); put(C.DOOR, L.door); put(C.IRON, IRON[i % 3]); put(C.ACCENT, L.accent);
      put(C.ROOF, L.roof); put(C.PARTY, L.party); put(C.COPPER, L.copper, S.METAL); put(C.STONE, [0x9f9c95, 0x918f8b, 0xa59f93][i % 3], S.ASHLAR); put(C.BLACK, 0x232426); put(C.WHITE, 0xd3cec2);
      put(C.CLAY, 0xa5694e); put(C.ZINC, 0x8b9094); put(C.WOOD, L.wood ?? 0x6c5543);
      rows[k].push(r);
    }
  }
  // What stands on the sidewalk has colours of its own (STREET in buildingWorks.js).
  rows.street = STREET.map((L) => {
    for (const slot in L) data.set([lin(L[slot] >> 16), lin((L[slot] >> 8) & 255), lin(L[slot] & 255), S.PLASTER], (r * 16 + C[slot]) * 4);
    return r++;
  });
  return { data, n, rows };
}
export { deal };
