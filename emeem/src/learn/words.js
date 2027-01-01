/**
 * learn/words.js - the words of Learn mode.
 *
 * Every one is a thing a child of six has seen, that a picture shows without any
 * doubt, in American spelling, and none of them is frightening. The pictures are
 * the phone's own, so that they look like the ones children already know; the few
 * things the phone has no good picture of are drawn in ui/learnPictures.js, and
 * those have a '*' here. Nothing newer than what a five-year-old phone can show.
 */
const LIST = `
cat🐱 dog🐶 pig🐷 cow🐮 hen🐔 bee🐝 ant🐜 bat🦇 fox🦊 egg🥚 bus🚌 car🚗 van🚐 bed🛏️ box📦 cup* key🔑 map🗺️ pen🖊️ sun☀️
hat🎩 cap🧢 leg🦵 ear👂 eye👁️ pie🥧 nut🌰 web🕸️ owl🦉 can🥫 arm💪 tub🛁 bag👜 bow🎀 ice🧊 gem💎 log* net* jar* mop* jam*
bear🐻 frog🐸 duck🦆 goat🐐 lion🦁 crab🦀 deer🦌 swan🦢 bird🐦 tree🌳 leaf🍁 moon🌙 star⭐ rain🌧️ cake🍰 milk🥛 corn🌽
pear🍐 kiwi🥝 rice🍚 book📖 ball⚽ kite🪁 drum🥁 bell🔔 door🚪 boat⛵ bike🚲 tent⛺ hand✋ foot🦶 nose👃 ring💍 boot👢
coat🧥 flag🚩 gift🎁 lock🔒 rose🌹 wave🌊 yarn🧶 soap🧼 taco🌮 lamp* sock*
pizza🍕 apple🍎 lemon🍋 bread🍞 horse🐴 mouse🐭 tiger🐯 zebra🦓 panda🐼 koala🐨 camel🐫 snail🐌 robot🤖 train🚂 truck🚚
plane✈️ tulip🌷 candy🍬 clock⏰ spoon🥄 house🏠 heart❤️ crown👑 scarf🧣 smile🙂 cloud☁️ melon🍉 onion🧅 salad🥗 honey🍯
juice🧃 bacon🥓 donut🍩 eagle🦅 otter🦦 skunk🦨 medal🥇 skate⛸️
fish🐟 ship🚢 shell🐚 sheep🐑 shoe👟 shirt👕 brush🖌️ chair🪑 cheese🧀 chick🐤 cherry🍒 beach🏖️ watch⌚ couch🛋️ tooth🦷
bath🛀 three* thumb👍 sloth🦥 mouth👄 earth🌍 shorts🩳 church⛪ shower🚿 shrimp🦐 bench*`;

/** word -> its picture, or '' where the picture is one of ours. */
export const PICTURES = new Map(LIST.trim().split(/\s+/).map((s) => {
  const w = s.match(/^[a-z]+/)[0], p = s.slice(w.length);
  return [w, p === '*' ? '' : p];
}));
export const WORDS = [...PICTURES.keys()];

/** Two letters that make one sound are one stone. */
export const TEAMS = ['sh', 'ch', 'th'];
export const teamed = (w) => TEAMS.some((t) => w.includes(t));
/** A word as the stones spell it: ship is sh, i, p. */
export function pieces(w) {
  const o = [];
  for (let i = 0; i < w.length; i++) { const two = w.slice(i, i + 2); if (TEAMS.includes(two)) { o.push(two); i++; } else o.push(w[i]); }
  return o;
}

/** Letters that are one another in a mirror. They never lie about together. */
const MIRRORS = ['bd', 'pq', 'bp', 'dq'];
/** And letters that are only nearly the same: never put down next to one that is needed. */
const ALIKE = [...MIRRORS, 'nu', 'hn', 'mn', 'mw', 'il', 'ij', 'lt', 'uv', 'vy', 'vw', 'ad', 'aq', 'gq', 'ao', 'ce', 'co', 'fl', 'ft', 'gp', 'gy', 'nr', 'xz', 'jy', 'kx', 'sz', 'ag', 'dp', 'hk', 'bh', 'eo', 'oq', 'dl', 'bl', 'ci', 'rt', 'au', 'ae'];
const has = (list, a, b) => list.some((p) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a));
const any = (list, a, b) => [...a].some((x) => [...b].some((y) => x === y || has(list, x, y)));
export const mirrored = (a, b) => a !== b && a.length === 1 && b.length === 1 && has(MIRRORS, a, b);
/** Could a child take one for the other, or is one of them in the other? */
export const alike = (a, b) => any(ALIKE, a, b);
/** Words with both b and d in them are not spelled out of stones: see MIRRORS. */
export const fair = (w) => { const p = pieces(w); return !p.some((a, i) => p.some((b, j) => j > i && mirrored(a, b))); };

/** What a row of letters must not happen to spell, read from left to right. */
const RUDE = /shit|piss?|ass|tit|cum|bum|butt|fag|gay|sex|poo|pee|fart|crap|damn|hell|hate|die|dead|kill|gun|god|nig|fuk|fuc|coc|cok|dik|dic|slut|suc|nud|rape|wtf/;
export const seemly = (row) => !RUDE.test(row.join(''));

const plain = WORDS.filter((w) => !teamed(w));
export const SHORT = plain.filter((w) => w.length === 3);
export const LONG = plain.filter((w) => w.length > 3);
export const TEAM = WORDS.filter(teamed);
