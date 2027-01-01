import { svgOf } from '../learn/glyphs.js';
import { pieces } from '../learn/words.js';
import { MINUTES, factOf } from '../core/learn.js';
import { pictureOf, IDEAS, PLATE, BRAVE } from './learnPictures.js';

/**
 * ui/learn.js - what is written on the screen in Learn mode.
 *
 * For somebody of seven, so the rule is: a picture, and at most four short words.
 * Numbers always with the line they live on, left to right. The cards show the
 * very signs that stand in the grass, in white enamel, so that looking from one
 * to the other is enough. Nothing is ever red, crossed out or taken away.
 *
 * The one page with more words on it is for parents, behind a door that opens
 * when it is held for two seconds.
 */
const PRE = 'emln';
const INK = '#16233f', PAPER = '#f3efe4';
/** The box every letter of a word is drawn in, so that they stand on one line: bottom and top. */
const LINE = [-0.34, 1.02];

const CSS = `
.${PRE}{ --bone:#ece7de; --amber:#e0ab62; position:absolute; inset:0; z-index:11; pointer-events:none; color:var(--bone); overflow:hidden;
  font:600 16px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; -webkit-user-select:none; user-select:none; }
/* index.html gives everything that lies in #ui-root the finger, and by its id, so this has to say
   it with the id as well: else the sheet with nothing on it takes every tap meant for the arrows. */
#ui-root > .${PRE}{ pointer-events:none; }
.${PRE}.${PRE}-pages{ z-index:75; }          /* over the start card, which is 70; the rest is under the pause card */
.${PRE} *{ box-sizing:border-box; }
.${PRE} svg{ display:block; }
body.learning .emhud-score, body.learning .emhud-best, body.learning .emhud-threat, body.learning .emhud-vig, body.learning .emhud-banner,
body.learning .emlv-intro, body.learning .emlv-track, body.learning .emlv-toast{ display:none !important; }
body.resting .emhud-layer, body.resting .emtc-layer, body.resting .empz-btn{ opacity:0 !important; visibility:hidden !important; pointer-events:none !important; }
body.${PRE}-open #edition{ visibility:hidden; }
.emhud-btns.${PRE}-three{ grid-template-columns:repeat(3,minmax(0,1fr)); width:min(430px,100%); }
.emhud-btns.${PRE}-three .emhud-btn{ padding:0 10px; }

/* ---- the card at the top while you play */
.${PRE}-top{ position:absolute; left:50%; top:calc(var(--safe-t,0px) + 8px); transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:6px; transition:opacity .25s ease; }
.${PRE}-card{ display:flex; align-items:center; gap:14px; min-height:76px; max-width:min(540px,62vw); padding:8px 16px; border-radius:16px; background:rgba(13,15,18,.78); border:1px solid rgba(255,255,255,.14); box-shadow:0 4px 18px rgba(0,0,0,.35); }
.${PRE}-card.${PRE}-good{ border-color:var(--amber); box-shadow:0 0 0 2px rgba(224,171,98,.55), 0 4px 18px rgba(0,0,0,.35); }
.${PRE}-pic{ flex:none; width:64px; height:64px; display:grid; place-items:center; border-radius:12px; background:${PAPER}; }
.${PRE}-pic svg{ width:52px; height:52px; }
.${PRE}-emoji{ font-size:46px; line-height:1; font-family:"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif; }
.${PRE}-main{ display:flex; flex-direction:column; align-items:center; gap:6px; }
.${PRE}-title{ font-size:24px; line-height:1; font-weight:700; letter-spacing:.01em; white-space:nowrap; font-variant-numeric:tabular-nums; }
.${PRE}-title.${PRE}-sum{ font-size:30px; }
.${PRE}-chips{ display:flex; gap:6px; }
.${PRE}-chip{ display:grid; place-items:center; min-width:36px; height:42px; padding:0 7px; border-radius:10px; background:${PAPER}; }
.${PRE}-chip.${PRE}-empty{ background:rgba(255,255,255,.07); box-shadow:inset 0 0 0 2px rgba(236,231,222,.36); }
.${PRE}-chip.${PRE}-here{ box-shadow:inset 0 0 0 3px var(--amber); }
.${PRE}-chip.${PRE}-new{ animation:${PRE}-pop .35s ease; }
.${PRE}-shape{ min-width:48px; height:48px; }
.${PRE}-line{ width:min(330px,38vw); }
.${PRE}-line text{ font:700 15px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; text-anchor:middle; fill:var(--bone); font-variant-numeric:tabular-nums; }
.${PRE}-frame{ flex:none; display:grid; grid-template-columns:repeat(5,22px); gap:3px; padding:5px; border-radius:9px; background:${PAPER}; }
.${PRE}-frame i{ width:22px; height:22px; border-radius:5px; background:rgba(22,35,63,.10); display:grid; place-items:center; }
.${PRE}-frame i.${PRE}-on::after{ content:""; width:17px; height:17px; border-radius:50%; background:radial-gradient(circle at 36% 30%, #f8b9a0 0 12%, #d9573c 46%, #a93824 100%); }
.${PRE}-frame i.${PRE}-two::after{ background:radial-gradient(circle at 36% 30%, #c6e2f5 0 12%, #3f8fca 46%, #235f92 100%); }
.${PRE}-dots{ flex:none; display:grid; gap:3px; padding:6px; border-radius:9px; background:${PAPER}; }
.${PRE}-dots i{ border-radius:50%; background:${INK}; }
.${PRE}-say{ margin:-5px 0; padding:5px 16px; border-radius:18px; background:${PAPER}; color:${INK}; font-size:22px; line-height:24px; font-weight:700; white-space:nowrap; animation:${PRE}-pop .25s ease; }
.${PRE}-sum + .${PRE}-say, .${PRE}-say.${PRE}-sum{ margin:-2px 0; }
.${PRE}-cheer{ display:flex; align-items:center; gap:14px; }
.${PRE}-cheer b{ font-size:27px; font-weight:700; white-space:nowrap; }
.${PRE}-brave{ display:flex; align-items:center; gap:8px; padding:4px 14px 4px 6px; border-radius:24px; background:rgba(224,171,98,.18); font-size:20px; white-space:nowrap; animation:${PRE}-pop .4s .25s ease both; }
.${PRE}-brave svg{ width:36px; height:36px; }
@keyframes ${PRE}-pop{ from{ transform:scale(.6); opacity:0; } 70%{ transform:scale(1.08); opacity:1; } to{ transform:none; opacity:1; } }
.${PRE}-veil{ position:absolute; inset:0; background:#14181b; opacity:0; }

/* ---- pages */
.${PRE}-page{ position:absolute; inset:0; pointer-events:auto; display:grid; background:#0d1012; transition:opacity .2s ease; }
.${PRE}-page[hidden]{ display:none; }
.${PRE}-btn{ -webkit-appearance:none; appearance:none; cursor:pointer; touch-action:manipulation; display:flex; align-items:center; justify-content:center; gap:10px; min-height:52px; padding:0 22px; border-radius:14px; border:1px solid rgba(255,255,255,.2); background:rgba(255,255,255,.09); color:var(--bone); font-family:inherit; font-size:18px; line-height:1.1; font-weight:600; }
.${PRE}-btn:active{ transform:scale(.97); background:rgba(255,255,255,.17); }
.${PRE}-btn:focus-visible, .${PRE}-tile:focus-visible{ outline:3px solid var(--amber); outline-offset:3px; }
.${PRE}-btn.${PRE}-first{ background:var(--bone); border-color:var(--bone); color:#15120d; }
.${PRE}-choose{ align-content:center; justify-items:center; gap:clamp(10px,4vh,20px); padding:12px calc(var(--safe-r,0px) + 20px) 12px calc(var(--safe-l,0px) + 20px); }
.${PRE}-choose h2{ margin:0; font-size:clamp(22px,7.5vh,32px); font-weight:600; line-height:1; }
.${PRE}-tiles{ display:grid; grid-template-columns:repeat(4,minmax(0,178px)); gap:clamp(10px,2vw,18px); width:100%; justify-content:center; }
.${PRE}-tile{ -webkit-appearance:none; appearance:none; cursor:pointer; touch-action:manipulation; display:flex; flex-direction:column; align-items:center; justify-content:space-between; gap:8px; height:clamp(170px,54vh,230px); padding:12px 8px 14px; border-radius:20px; border:2px solid rgba(255,255,255,.16); background:linear-gradient(180deg,var(--a),var(--b)); color:#fff; font-family:inherit; font-size:22px; line-height:1; font-weight:700; box-shadow:0 6px 20px rgba(0,0,0,.35); transition:transform .1s ease; }
.${PRE}-tile:active{ transform:scale(.96); }
.${PRE}-tile .${PRE}-art{ flex:1; width:100%; display:grid; place-items:center; min-height:0; }
.${PRE}-tile .${PRE}-art > svg{ width:100%; height:100%; max-height:150px; overflow:visible; }
.${PRE}-row{ width:100%; display:flex; align-items:center; justify-content:space-between; }
.${PRE}-x{ min-height:46px; min-width:46px; padding:0 16px; font-size:16px; }
.${PRE}-door{ position:relative; overflow:hidden; min-height:46px; padding:0 16px; font-size:14px; font-weight:500; color:rgba(236,231,222,.66); background:none; border-color:rgba(255,255,255,.14); }
.${PRE}-door::before{ content:""; position:absolute; inset:0; background:rgba(224,171,98,.45); transform:scaleX(0); transform-origin:0 0; }
.${PRE}-door span{ position:relative; }
.${PRE}-door.${PRE}-held::before{ transform:scaleX(1); transition:transform 2s linear; }
.${PRE}-bravo{ display:flex; align-items:center; gap:8px; font-size:20px; font-variant-numeric:tabular-nums; }
.${PRE}-bravo svg{ width:34px; height:34px; }

/* ---- the break: he sleeps on the left, the card is on the right */
.${PRE}-rest{ background:linear-gradient(90deg, rgba(8,10,14,0) 34%, rgba(8,10,14,.72) 62%); align-items:center; justify-items:end; padding:12px calc(var(--safe-r,0px) + 26px) 12px 12px; animation:${PRE}-in .6s ease; }
@keyframes ${PRE}-in{ from{ opacity:0; } }
.${PRE}-rest > div{ width:min(360px,46vw); display:flex; flex-direction:column; gap:clamp(8px,2.6vh,14px); }
.${PRE}-rest h2{ margin:0; font-size:clamp(28px,9vh,38px); font-weight:600; line-height:1; }
.${PRE}-idea{ display:flex; align-items:center; gap:14px; font-size:21px; line-height:1.15; }
.${PRE}-idea svg{ flex:none; width:clamp(52px,17vh,72px); height:clamp(52px,17vh,72px); }
.${PRE}-idea > div{ display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.${PRE}-ask{ padding:10px 14px; border-radius:14px; background:rgba(255,255,255,.08); font-size:24px; font-variant-numeric:tabular-nums; }
.${PRE}-ask svg{ width:48px; height:48px; }
.${PRE}-ask small{ display:block; font-size:14px; font-weight:500; opacity:.7; margin-bottom:3px; }
.${PRE}-ask .${PRE}-emoji{ font-size:38px; }
.${PRE}-acts{ display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:10px; }
.${PRE}-acts .${PRE}-btn{ padding:0 10px; }

/* ---- for parents */
.${PRE}-parents{ overflow:auto; touch-action:pan-y; padding:14px calc(var(--safe-r,0px) + 22px) 20px calc(var(--safe-l,0px) + 22px); align-content:start; justify-items:center; background:#0a0c0e; }
.${PRE}-parents > div{ width:min(900px,100%); display:grid; gap:14px; font-size:15px; font-weight:400; line-height:1.4; }
.${PRE}-parents h2{ margin:0; font-size:22px; font-weight:600; }
.${PRE}-parents h3{ margin:0 0 6px; font-size:15px; font-weight:600; }
.${PRE}-parents p{ margin:0; opacity:.75; max-width:70ch; }
.${PRE}-mins{ display:flex; flex-wrap:wrap; gap:8px; }
.${PRE}-mins .${PRE}-btn{ min-height:44px; padding:0 16px; font-size:15px; }
.${PRE}-mins .${PRE}-btn[aria-pressed=true]{ background:var(--bone); color:#15120d; }
.${PRE}-cols{ display:grid; grid-template-columns:1.3fr 1fr 1fr; gap:10px 26px; }
.${PRE}-cols ul{ margin:0; padding:0; list-style:none; }
.${PRE}-cols li{ display:flex; align-items:baseline; gap:8px; padding:5px 0; border-top:1px solid rgba(255,255,255,.1); }
.${PRE}-cols li span:first-child{ flex:1; }
.${PRE}-cols li em{ font-style:normal; font-size:13px; white-space:nowrap; opacity:.6; }
.${PRE}-cols li.${PRE}-sure em{ opacity:1; color:#a9d6a0; }
.${PRE}-cols li.${PRE}-some em{ opacity:1; color:var(--amber); }
.${PRE}-cols li.${PRE}-now span:first-child::after{ content:" \\2190"; opacity:.5; }
@media (orientation:portrait){
  .${PRE}-tiles{ grid-template-columns:repeat(2,minmax(0,178px)); }
  .${PRE}-cols{ grid-template-columns:1fr; }
  .${PRE}-top{ top:calc(var(--safe-t,0px) + 62px); }
  .${PRE}-card{ max-width:94vw; } .${PRE}-line{ width:min(300px,58vw); }
  .${PRE}-rest{ align-items:end; background:linear-gradient(180deg, rgba(8,10,14,0) 30%, rgba(8,10,14,.8) 64%); }
  .${PRE}-rest > div{ width:min(360px,88vw); }
}
/* A small phone: the card keeps off the pause button and his picture, and gets narrower instead. */
@media (max-width:759px) and (orientation:landscape){
  .${PRE}-top{ left:calc(var(--safe-l,0px) + 8px); right:calc(var(--safe-r,0px) + 126px); transform:none; }
  .${PRE}-card{ max-width:100%; gap:10px; padding:8px 12px; } .${PRE}-main{ min-width:0; } .${PRE}-line{ width:min(300px,36vw); }
  .${PRE}-title{ font-size:21px; } .${PRE}-title.${PRE}-sum{ font-size:27px; } .${PRE}-chip{ min-width:31px; padding:0 5px; } .${PRE}-shape{ min-width:44px; }
  .${PRE}-frame{ grid-template-columns:repeat(5,18px); } .${PRE}-frame i{ width:18px; height:18px; } .${PRE}-frame i.${PRE}-on::after{ width:14px; height:14px; }
  .${PRE}-cheer b{ font-size:22px; } .${PRE}-brave{ font-size:17px; }
}
@media (max-height:359px){ .${PRE}-card{ min-height:66px; } .${PRE}-pic{ width:54px; height:54px; } }
@media (prefers-reduced-motion:reduce){ .${PRE} *{ animation:none !important; } }
`;

const glyph = (s, size = 30, ink = INK, line = true) => svgOf(s, { size, ink, paper: PAPER, box: line ? LINE : null });
/** One enamel disc with something on it, for the four pictures. */
const disc = (x, y, r, s, k = 1.1) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="${r * 0.96}" rx="${r * 0.9}" ry="${r * 0.18}" fill="#000" opacity=".28"/><circle r="${r}" fill="#8b8f8e"/><circle r="${r * 0.86}" fill="${PAPER}"/><circle r="${r * 0.79}" fill="none" stroke="${INK}" stroke-width="${r * 0.045}"/>${s ? svgOf(s, { size: r * k }).replace('<svg ', `<svg x="${-60}" y="${-r * k / 2}" style="overflow:visible" `).replace(/width="[^"]+"/, 'width="120"') : ''}</g>`;
const sweet = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.35}" r="${r * 0.24}" fill="#fff" opacity=".7"/>`;
const ART = {
  numbers: `<svg viewBox="0 0 160 130">${disc(42, 48, 33, '6')}${disc(118, 48, 33, '4')}${sweet(42, 8, 9, '#d9573c')}${sweet(118, 8, 9, '#3f8fca')}<g transform="translate(22 92)"><rect width="116" height="36" rx="7" fill="${PAPER}"/>${[...Array(10)].map((_, i) => `<circle cx="${14 + (i % 5) * 22}" cy="${10.5 + (i > 4) * 15}" r="6" fill="${i < 6 ? '#d9573c' : '#3f8fca'}"/>`).join('')}</g></svg>`,
  words: `<svg viewBox="0 0 160 130"><rect x="46" y="0" width="68" height="68" rx="15" fill="${PAPER}"/><text x="80" y="53" font-size="52" text-anchor="middle" font-family="Noto Color Emoji,Apple Color Emoji,Segoe UI Emoji">\u{1F431}</text>${disc(30, 101, 24, 'c', 0.78)}${disc(80, 101, 24, 'a', 0.78)}${disc(130, 101, 24, 't', 1.05)}</svg>`,
  remember: `<svg viewBox="0 0 160 130">${disc(38, 36, 31, 'star')}${disc(122, 36, 31, 'moon')}${disc(80, 92, 31, '')}<text x="80" y="109" font-size="48" font-weight="800" text-anchor="middle" fill="${INK}" font-family="system-ui,sans-serif">?</text></svg>`,
  mix: `<svg viewBox="0 0 160 130">${disc(44, 38, 33, '7')}${disc(116, 46, 33, 'b')}${disc(76, 98, 29, 'heart')}</svg>`,
};
const TILES = [['numbers', 'Numbers', '#c8683a', '#8f3f22'], ['words', 'Words', '#3d86b8', '#1f5580'], ['remember', 'Remember', '#4d9468', '#296045'], ['mix', 'Mix', '#8a6bb0', '#58407c']];

/* --------------------------------------------------------- the number line */
/**
 * A line from `a` to `b`, left to right. `marks` are [value, text, how]: how is
 * 'on' for what has been found, 'ask' for the one that is wanted, '' for plain.
 * `full` paints it from the left end as far as that; `hops` are little jumps.
 */
function numberLine(a, b, step, marks, { full = null, hops = null } = {}) {
  const X = (v) => 16 + ((v - a) / (b - a)) * 308;
  let s = '<path d="M8 22H332" stroke="#ece7de" stroke-width="3" stroke-linecap="round" opacity=".5"/>';
  if (full !== null && full > a) s += `<path d="M${X(a)} 22H${X(Math.min(full, b)).toFixed(1)}" stroke="#e0ab62" stroke-width="7" stroke-linecap="round"/>`;
  for (let v = a; v <= b + 1e-6; v += step) s += `<path d="M${X(v).toFixed(1)} 16v12" stroke="#ece7de" stroke-width="${(v - a) % (step * 5) === 0 ? 3 : 2}" stroke-linecap="round" opacity=".6"/>`;
  if (hops) { const [from, to, by] = hops, d = Math.sign(to - from) * by; for (let v = from; (to - v) * d > 1e-6; v += d) { const p = X(v), q = X(v + d); s += `<path d="M${p.toFixed(1)} 15Q${((p + q) / 2).toFixed(1)} -2 ${q.toFixed(1)} 15" fill="none" stroke="#e0ab62" stroke-width="2.500"/>`; } }
  for (const [v, text, how] of marks) {
    const x = X(v).toFixed(1);
    if (how === 'ask') s += `<circle cx="${x}" cy="22" r="11" fill="#2a2d31" stroke="#e0ab62" stroke-width="3"/><text x="${x}" y="27.500">?</text>`;
    else if (how === 'on') s += `<circle cx="${x}" cy="22" r="13" fill="${PAPER}"/><text x="${x}" y="27.500" style="fill:${INK}${String(text).length > 2 ? ';font-size:12px' : ''}">${text}</text>`;
    else s += `<text x="${x}" y="44" opacity=".85">${text}</text>`;
  }
  return `<svg class="${PRE}-line" viewBox="0 0 340 46">${s}</svg>`;
}
/** Two rows of five. What was added last has the other colour, so that 6 and 4 can be seen in the ten. */
const frame = (parts, goal) => { const of = parts.flatMap((v, k) => Array(v).fill(k % 2)); return `<div class="${PRE}-frame">${[...Array(goal)].map((_, i) => `<i class="${i < of.length ? `${PRE}-on${of[i] ? ` ${PRE}-two` : ''}` : ''}"></i>`).join('')}</div>`; };
const pic = (w) => `<div class="${PRE}-pic">${pictureOf(w)}</div>`;
/** What there is to say takes the place of the title for a moment, where you are looking anyway. */
let saying = '';
const title = (s, big) => saying ? `<div class="${PRE}-say${big ? ` ${PRE}-sum` : ''}">${saying}</div>` : `<div class="${PRE}-title${big ? ` ${PRE}-sum` : ''}">${s}</div>`;

/** The card for a question, as it stands now. */
export function cardOf(q, { look = false, peek = false, say = '' } = {}) {
  // Once it is found the card says what is so, and not any more what was asked.
  const head = (q.done && factOf(q)) || q.title;
  saying = q.done ? '' : say;
  const [what, a, b] = q.id.split(':'), A = +a, B = +b, n = q.got.length, main = (...x) => `<div class="${PRE}-main">${x.join('')}</div>`;
  if (what === 'count') return main(title(head), numberLine(1, 10, 1, [...Array(q.from + n).keys()].map((i) => [i + 1, i + 1, 'on']).concat(q.done ? [] : [[q.from + n + 1, '', 'ask']])));
  if (what === 'by') { const top = A * 10, all = []; for (let v = A; v <= B + n * A; v += A) all.push([v, v, 'on']); return main(title(head), numberLine(0, top, A, all.concat(q.done ? [] : [[B + (n + 1) * A, '', 'ask']]))); }
  if (what === 'more') { const top = B > 10 ? 20 : 10; return main(title(head), numberLine(0, top, 1, q.done ? [[A, A, ''], [B, B, 'on']] : [[A, A, ''], [B, B, '']], q.hint || q.done ? { full: q.done ? B : 0 } : {})); }
  if (what === 'add' || what === 'take') {
    const r = what === 'add' ? A + B : A - B, hops = q.hint || q.done ? [A, r, 1] : null;
    return main(title(head, 1), numberLine(0, 20, 1, [[0, 0, ''], [10, 10, ''], [20, 20, ''], [A, A, 'on'], ...(q.done ? [[r, r, 'on']] : hops ? [[r, '', 'ask']] : [])], { hops }));
  }
  if (what === 'times') {
    const d = Math.min(15, Math.floor(60 / A) - 2, Math.floor(110 / B) - 2), gap = 2;
    const dots = `<div class="${PRE}-dots" style="grid-template-columns:repeat(${B},${d}px);gap:${gap}px">${`<i style="width:${d}px;height:${d}px"></i>`.repeat(A * B)}</div>`;
    const marks = []; if (q.hint) for (let i = 1; i < A; i++) marks.push([i * B, i * B, '']);
    return dots + main(title(head, 1), numberLine(0, A * B, B, [...marks, [A * B, A * B, q.done ? 'on' : 'ask']], { hops: [0, A * B, B] }));
  }
  if (what === 'only') {
    const lo = [1, 2, 3].map((k) => k * A), top = (B + 6) * A, chip = (v, c = '') => `<div class="${PRE}-chip ${c}">${v === '' ? '' : glyph(String(v), 30)}</div>`;
    return `<div class="${PRE}-chips">${q.got.map((v) => chip(v)).join('')}${[...Array(q.need - n)].map((_, i) => chip('', `${PRE}-empty${i ? '' : ` ${PRE}-here`}`)).join('')}</div>`
      + main(title(q.title), numberLine(0, top, A, [...lo.map((v) => [v, v, '']), ...q.got.map((v) => [+v, v, 'on'])]));
  }
  if (what === 'make') return frame([...(q.start ? [q.start] : []), ...q.got.map(Number)], q.goal) + main(title(head), numberLine(0, q.goal, 1, [[0, 0, ''], [q.goal, q.goal, q.done ? 'on' : ''], ...(q.total && !q.done ? [[q.total, q.total, 'on']] : [])], { full: q.total }));
  const chips = (list, cls = '') => `<div class="${PRE}-chips">${list.map(([s, how]) => `<div class="${PRE}-chip ${cls} ${how ? how.split(' ').map((c) => `${PRE}-${c}`).join(' ') : ''}">${s}</div>`).join('')}</div>`;
  if (what === 'miss') return pic(q.word) + main(title(q.title), chips([...q.word].map((c, i) => (i !== q.hole ? [glyph(c)] : q.done ? [glyph(c), 'new'] : [q.hint ? glyph(c, 30, 'rgba(236,231,222,.45)') : glyph('?', 30, 'rgba(236,231,222,.0)'), 'empty here']))));
  if (what === 'spell') {
    // A word nobody has met yet is there to be looked at until the first letter has been
    // found; the rest is from memory, or it would be copying. After a miss the next one shows.
    const all = pieces(q.word);
    return pic(q.word) + main(title(q.title), chips(all.map((c, i) => (i < n ? [glyph(c), i === n - 1 ? 'new' : ''] : [glyph(c, 30, `rgba(236,231,222,${q.first && !n ? 0.42 : i === n && q.hint ? 0.5 : 0})`), `empty${i === n ? ' here' : ''}`]))));
  }
  const show = look || peek;
  return main(title(look ? 'Look!' : q.title), chips(q.want.map((c, i) => (i < n ? [glyph(c, 36, INK, false)] : show ? [glyph(c, 36, INK, false), i === n ? 'here' : ''] : ['', `empty${i === n ? ' here' : ''}`])), `${PRE}-shape`));
}

export function createLearnUI(root, ctx, learn) {
  const { bus } = ctx, { core, view } = learn;
  const el = (tag, cls, parent, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html !== undefined) n.innerHTML = html; if (parent) parent.appendChild(n); return n; };
  const style = el('style'); style.textContent = CSS; document.head.appendChild(style);

  /* The door, on the start card: after Endless and Levels, which the suites know by their places. */
  const btns = root.querySelector('.emhud-btns');
  const door = el('button', 'emhud-btn', btns, 'Learn'); door.type = 'button';
  if (btns) btns.classList.add(`${PRE}-three`);
  door.addEventListener('click', () => { learn.prepare(); open(choose()); });

  let box = null, over = null, top = null, veil = null, pages = {}, shown = '', rev = -1;
  function build() {
    if (box) return;
    box = el('div', PRE, root); over = el('div', `${PRE} ${PRE}-pages`, root);
    top = el('div', `${PRE}-top`, box); top.setAttribute('role', 'status');
    veil = el('div', `${PRE}-veil`, box);
  }
  const button = (parent, text, f, cls = '') => { const b = el('button', `${PRE}-btn ${cls}`, parent, text); b.type = 'button'; b.addEventListener('click', f); return b; };
  function open(page) { document.body.classList.toggle(`${PRE}-open`, !!page); for (const k in pages) pages[k].hidden = pages[k] !== page; shown = page ? page.dataset.name : ''; }
  function page(name, cls) { build(); if (!pages[name]) { pages[name] = el('div', `${PRE}-page ${cls}`, over); pages[name].dataset.name = name; } pages[name].textContent = ''; return pages[name]; }

  /* ------------------------------------------------------- the four pictures */
  function choose() {
    const p = page('choose', `${PRE}-choose`);
    const head = el('div', `${PRE}-row`, p);
    button(head, '\u2190', () => open(null), `${PRE}-x`).setAttribute('aria-label', 'Back');
    el('h2', '', head, 'Pick one');
    el('div', `${PRE}-bravo`, head, core.data.brave ? `${BRAVE}${core.data.brave}` : '<span style="width:46px"></span>');
    const tiles = el('div', `${PRE}-tiles`, p);
    for (const [id, name, a, b] of TILES) {
      const t = el('button', `${PRE}-tile`, tiles, `<span class="${PRE}-art">${ART[id]}</span>${name}`);
      t.type = 'button'; t.dataset.kind = id; t.style.setProperty('--a', a); t.style.setProperty('--b', b);
      t.addEventListener('click', () => begin(id));
    }
    const foot = el('div', `${PRE}-row`, p); el('span', '', foot);
    const d = button(foot, '<span>For parents: hold</span>', () => {}, `${PRE}-door`);
    // Two seconds, which a child who wants to play does not wait.
    let timer = 0;
    const down = (e) => { if (e.type === 'keydown' && (e.repeat || (e.key !== 'Enter' && e.key !== ' '))) return; clearTimeout(timer); d.classList.add(`${PRE}-held`); timer = setTimeout(() => { up(); open(parents()); }, 2000); };
    const up = () => { clearTimeout(timer); d.classList.remove(`${PRE}-held`); };
    d.addEventListener('pointerdown', down); d.addEventListener('keydown', down);
    for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) d.addEventListener(e, up);
    d.addEventListener('contextmenu', (e) => e.preventDefault());
    return p;
  }
  let going = false;
  /** On the tap itself, because only a tap may ask for the whole screen; what is not built yet rises when it is. */
  function begin(kind) { if (going) return; going = true; open(null); try { learn.start(kind); } finally { going = false; } }

  /* ----------------------------------------------------------- for parents */
  let sureT = 0;
  function parents() {
    const p = page('parents', `${PRE}-parents`), c = el('div', '', p);
    const head = el('div', `${PRE}-row`, c); el('h2', '', head, 'For parents'); button(head, 'Close', () => open(choose()), `${PRE}-x`);
    const a = el('div', '', c, '<h3>Minutes of play before a break</h3>'), mins = el('div', `${PRE}-mins`, a);
    for (const m of MINUTES) { const b = button(mins, m ? String(m) : 'Off', () => { core.setMinutes(m); for (const x of mins.children) x.setAttribute('aria-pressed', x === b); }); b.setAttribute('aria-pressed', core.data.minutes === m); }
    el('p', '', a, 'The round is played to its end, then the Protector goes to sleep and the card suggests something else to do. One more round is possible, and nothing is locked.').style.marginTop = '8px';
    const cols = el('div', `${PRE}-cols`, c), rep = core.report();
    for (const [kind, name] of [['numbers', 'Numbers'], ['words', 'Words'], ['remember', 'Remember']]) {
      const col = el('div', '', cols, `<h3>${name}</h3>`), ul = el('ul', '', col);
      for (const r of rep.filter((x) => x.kind === kind)) el('li', `${r.how === 'sure' ? `${PRE}-sure` : r.how === 'new' ? '' : `${PRE}-some`} ${r.now ? `${PRE}-now` : ''}`, ul, `<span>${r.name}</span><em>${r.how}${r.of ? `, ${r.good} of the last ${r.of}` : ''}</em>`);
    }
    el('p', '', c, 'The arrow shows where your child is now. It gets a little harder after three right in a row and a little easier after two that were missed, and your child is never told. Brave points are for going on after a miss, and for trying something new or harder.');
    const foot = el('div', `${PRE}-row`, c);
    el('p', '', foot, 'All of this is kept on this device only. Nothing is sent anywhere.');
    const wipe = button(foot, 'Start over', () => {
      if (performance.now() - sureT < 4000 && sureT) { sureT = 0; core.startOver(); open(parents()); return; }
      sureT = performance.now(); wipe.textContent = 'Forget everything?'; setTimeout(() => { sureT = 0; if (wipe.isConnected) wipe.textContent = 'Start over'; }, 4000);
    }, `${PRE}-x`);
    return p;
  }

  /* ------------------------------------------------------------- the break */
  function rest(night) {
    const p = page('rest', `${PRE}-rest`), c = el('div', '', p), d = view.dinner;
    el('h2', '', c, night ? 'Good night!' : 'Break time!');
    const [words, art] = IDEAS[view.idea % IDEAS.length];
    if (!night) el('div', `${PRE}-idea`, c, `${art}<span>${words}</span>`);
    const extra = d.word ? pictureOf(d.word) : d.shapes ? `<span class="${PRE}-chips">${d.shapes.map((x) => `<span class="${PRE}-chip">${glyph(x, 28, INK, false)}</span>`).join('')}</span>` : '';
    el('div', `${PRE}-idea ${PRE}-ask`, c, `${PLATE}<div><span><small>Ask at dinner</small>${d.ask}</span>${extra}</div>`);
    if (night) el('div', `${PRE}-bravo`, c, `${BRAVE}${core.data.brave}`);
    const acts = el('div', `${PRE}-acts`, c);
    if (night) button(acts, 'Home', () => learn.goodNight(), `${PRE}-first`);
    else { button(acts, 'Good night', () => learn.goodNight(), `${PRE}-first`); button(acts, 'One more round', () => learn.oneMore()); }
    return p;
  }

  /* ------------------------------------------------------------ every frame */
  let veiled = -1;
  function update() {
    if (!box) return;
    if (view.veil !== veiled) { veiled = view.veil; veil.style.opacity = veiled.toFixed(3); veil.style.visibility = veiled > 0 ? 'visible' : 'hidden'; }
    if (view.rev === rev) return;
    rev = view.rev;
    if (view.card) { const want = view.card; if (shown !== 'rest' || pages.rest.dataset.what !== want) { open(rest(want === 'night')); pages.rest.dataset.what = want; } } else if (shown === 'rest') open(null);
    let html = '';
    const q = view.q, s = view.stage;
    if (s === 'cheer' && view.cheer) {
      const b = view.cheer.brave.length;
      html = `<div class="${PRE}-card ${PRE}-good"><div class="${PRE}-cheer"><b>${view.cheer.line}</b>${b ? `<span class="${PRE}-brave">${BRAVE}Brave +${b}</span>` : ''}</div></div>`;
    } else if (q && s !== 'off' && s !== 'sleep' && s !== 'card' && s !== 'veil') {
      html = `<div class="${PRE}-card${q.done ? ` ${PRE}-good` : ''}">${cardOf(q, { look: s === 'look', peek: view.peek > 0, say: view.say })}</div>`;
    } else if (s === 'sleep') html = `<div class="${PRE}-say" style="margin-top:6px">Yawn\u2026</div>`;
    top.innerHTML = html;
  }
  for (const e of ['start', 'restart']) bus.on(e, () => { if (box) open(null); });
  return { update, choose: () => open(choose()), parents: () => open(parents()), close: () => open(null) };
}
