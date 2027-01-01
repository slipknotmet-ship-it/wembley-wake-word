import { PICTURES } from '../learn/words.js';

/**
 * ui/learnPictures.js - the few pictures the phone has no good one of, and the
 * four things to do in a break. Flat shapes, two or three colours, drawn here.
 */
const svg = (body, box = '0 0 64 64') => `<svg viewBox="${box}" aria-hidden="true">${body}</svg>`;
const L = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

const OWN = {
  cup: svg('<path d="M12 14h34l-4 38a5 5 0 0 1-5 4H21a5 5 0 0 1-5-4z" fill="#5aa7d8"/><path d="M12 14h34l-.8 8H12.800z" fill="#8cc8ee"/><path d="M45 22c12-3 14 18-2 20" ' + L + ' stroke="#5aa7d8" stroke-width="5"/>'),
  log: svg('<path d="M10 24h40v22H10z" fill="#8a5a33"/><path d="M12 30h22M18 38h26M26 43h14" ' + L + ' stroke="#6c4323" stroke-width="2.500"/><ellipse cx="50" cy="35" rx="7" ry="11" fill="#e3b981"/><ellipse cx="50" cy="35" rx="3.600" ry="6" fill="none" stroke="#b98550" stroke-width="2"/><ellipse cx="10" cy="35" rx="5" ry="11" fill="#8a5a33"/>'),
  net: svg('<path d="M40 30 58 58" ' + L + ' stroke="#b07a3f" stroke-width="5"/><path d="M8 20c0 20 8 30 18 34 8-6 15-16 14-32z" fill="#e9eef0"/><path d="M12 32h27M15 42h20M16 22l8 30M30 20l-6 32M9 24l16 28M38 24 26 52" ' + L + ' stroke="#8fa2ad" stroke-width="1.800"/><ellipse cx="24" cy="20" rx="17" ry="7" fill="none" stroke="#d2503e" stroke-width="4"/>'),
  jar: svg('<rect x="16" y="8" width="32" height="10" rx="3" fill="#d2503e"/><path d="M18 18h28c6 5 7 9 7 14v18a8 8 0 0 1-8 8H19a8 8 0 0 1-8-8V32c0-5 1-9 7-14z" fill="#cfe6ee"/><path d="M17 30v20" ' + L + ' stroke="#fff" stroke-width="4"/>'),
  mop: svg('<path d="M32 4v34" ' + L + ' stroke="#b07a3f" stroke-width="5"/><path d="M22 34h20v7H22z" fill="#4b8ec2"/><path d="M22 41c-3 8-8 12-10 18h40c-2-6-7-10-10-18z" fill="#e6e2d6"/><path d="M24 43c-1 7-4 11-5 16M32 43v16M40 43c1 7 4 11 5 16" ' + L + ' stroke="#b9b29e" stroke-width="2.500"/>'),
  jam: svg('<rect x="15" y="9" width="34" height="10" rx="3" fill="#e9d9b6"/><path d="M17 19h30c5 4 6 8 6 12v19a8 8 0 0 1-8 8H19a8 8 0 0 1-8-8V31c0-4 1-8 6-12z" fill="#c22f45"/><rect x="17" y="31" width="30" height="18" rx="2" fill="#fbf3df"/><path d="M32 46c-7-5-7-11-3-11 2 0 3 1 3 2 0-1 1-2 3-2 4 0 4 6-3 11z" fill="#c22f45"/>'),
  lamp: svg('<path d="M20 8h24l9 24H11z" fill="#f2b84b"/><path d="M32 32v20" ' + L + ' stroke="#7c6a58" stroke-width="5"/><path d="M18 56c0-6 28-6 28 0z" fill="#7c6a58"/>'),
  sock: svg('<path d="M22 6h20v26c0 4 3 6 8 9 7 4 7 16-3 16-12 0-25-7-25-17z" fill="#e06a4e"/><path d="M22 6h20v8H22zM22 20h20v5H22z" fill="#fff"/><path d="M41 42c7 2 12 8 9 15" ' + L + ' stroke="#fff" stroke-width="4"/>'),
  dish: svg('<ellipse cx="32" cy="34" rx="28" ry="20" fill="#dfe8ee"/><ellipse cx="32" cy="32" rx="28" ry="20" fill="#f8fbfd"/><ellipse cx="32" cy="32" rx="17" ry="11.500" fill="#e3edf3"/><ellipse cx="32" cy="32" rx="23.500" ry="16.300" fill="none" stroke="#4b8ec2" stroke-width="2.500"/>'),
  bench: svg('<path d="M8 18h48M8 27h48M6 39h52" ' + L + ' stroke="#b07a3f" stroke-width="6"/><path d="M14 14v44M50 14v44" ' + L + ' stroke="#4a4f57" stroke-width="5"/>'),
  three: svg('<circle cx="20" cy="42" r="12" fill="#e06a4e"/><circle cx="44" cy="42" r="12" fill="#4b8ec2"/><circle cx="32" cy="20" r="12" fill="#f2b84b"/>'),
};
/** A picture of a word. */
export const pictureOf = (w) => OWN[w] || `<span class="emln-emoji">${PICTURES.get(w) || ''}</span>`;
export const OWN_PICTURES = Object.keys(OWN);

const man = (limbs) => svg(`<circle cx="32" cy="13" r="7" fill="#f2b84b"/><path d="${limbs}" ${L} stroke="#f2b84b" stroke-width="6"/>`);
/** For the break: what to do, in a picture and at most four words. */
export const IDEAS = [
  ['Jump ten times!', man('M32 23v15M32 26 18 14M32 26l14-12M32 38 21 46l4 8M32 38l11 8-4 8').replace('</svg>', `<path d="M16 61h32" ${L} stroke="#ece7de" stroke-width="3" opacity=".5"/></svg>`)],
  ['Look far outside!', svg(`<rect x="8" y="8" width="48" height="44" rx="3" fill="#8cc8ee"/><path d="M8 42 24 28l12 10 8-7 12 11v10H8z" fill="#5c9a58"/><circle cx="44" cy="19" r="5" fill="#f7d774"/><path d="M8 8h48v44H8zM32 8v44M8 30h48M4 56h56" ${L} stroke="#ece7de" stroke-width="4"/>`)],
  ['Drink some water!', svg(`<path d="M16 10h32l-4 46H20z" fill="#eaf4f8" opacity=".35"/><path d="M17.800 24h28.400L43.400 55H20.600z" fill="#5aa7d8"/><path d="M16 10h32l-4 46H20z" ${L} stroke="#ece7de" stroke-width="3.500"/>`)],
  ['Stretch up high!', man('M32 23v18M32 26 26 6M32 26l6-20M32 41l-6 17M32 41l6 17')],
];
export const PLATE = svg(`<circle cx="32" cy="32" r="17" fill="#f3efe4"/><circle cx="32" cy="32" r="10.500" fill="none" stroke="#c9c2b0" stroke-width="2"/><path d="M7 12v10a4 4 0 0 0 8 0V12M11 12v40M56 52V12c-6 4-6 16-1 20" ${L} stroke="#ece7de" stroke-width="3.500"/>`);
export const BRAVE = svg('<path d="M32 5 54 13v17c0 14-9 23-22 29C19 53 10 44 10 30V13z" fill="#e0ab62"/><path d="M32 17l4.400 9 9.900 1.300-7.200 6.900 1.800 9.800L32 39.200 23.100 44l1.800-9.800-7.200-6.900 9.900-1.300z" fill="#fff6e4"/>');
