import { PICTURES } from '../learn/words.js';

/**
 * ui/learnPictures.js - the few pictures the phone has no good one of, and the
 * four things to do in a break. Flat shapes, two or three colours, drawn here.
 */
const svg = (body, box = '0 0 64 64') => `<svg viewBox="${box}" aria-hidden="true">${body}</svg>`;
const L = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

const OWN = {
  three: svg('<path d="M19 14c3-6 9-9 15-8 13 1 15 18 1 22 17 2 18 25 1 29-8 2-15-2-18-9" ' + L + ' stroke="#3f8fca" stroke-width="8"/>'),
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
  ['Stretch up high!', man('M32 23v18M32 26 17 7M32 26l15-19M32 41l-6 17M32 41l6 17')],
];
export const PLATE = svg(`<circle cx="32" cy="32" r="17" fill="#f3efe4"/><circle cx="32" cy="32" r="10.500" fill="none" stroke="#c9c2b0" stroke-width="2"/><path d="M7 12v10a4 4 0 0 0 8 0V12M11 12v40M56 52V12c-6 4-6 16-1 20" ${L} stroke="#ece7de" stroke-width="3.500"/>`);
export const BRAVE = svg('<path d="M32 5 54 13v17c0 14-9 23-22 29C19 53 10 44 10 30V13z" fill="#e0ab62"/><path d="M32 17l4.400 9 9.900 1.300-7.200 6.900 1.800 9.800L32 39.200 23.100 44l1.800-9.800-7.200-6.900 9.900-1.300z" fill="#fff6e4"/>');
