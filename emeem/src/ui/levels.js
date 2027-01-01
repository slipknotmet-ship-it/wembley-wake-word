/**
 * EMEEM - everything you see of the campaign.
 *
 * Four things: the level map, the briefing, the tracker that runs beside the
 * score during a level, and the results. The rules live in core/campaign.js;
 * this file only reads ctx.campaign and shows it, and nothing in here can win
 * or lose anything.
 *
 * Same performance contract as ui/hud.js: update() runs every frame, so it
 * writes to the DOM only when a rounded value has actually changed, and the
 * only things it moves are transforms and opacity. No backdrop-filter on
 * anything that is up during a run - blurring over a live WebGL canvas makes
 * the compositor read the framebuffer back every frame, and on a phone that
 * costs more than the game does.
 */
import { CHAPTERS, LEVELS, LOOKS, MAX_STARS, RULES, shortText, starCount } from '../core/campaign.js';

const STYLE_ID = 'emlv-style';

/* ------------------------------------------------------------------ icons -- */
/**
 * One stroke, one weight, 24 x 24, currentColor. Drawn rather than typed: an
 * emoji is a different picture on every phone, and this has to be the same one.
 */
const NO = '<path d="M4.5 4.5l15 15"/>';
const GLYPH = {
  collect: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.8"/>',
  golden: '<circle cx="12" cy="12" r="5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
  score: '<path d="M12 5v14M5 12h14"/>',
  survive: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  travel: '<path d="M12 20V5M6.5 10.5L12 5l5.5 5.5"/>',
  rock: '<path d="M4 19l3-7 5-2 5 3 3 6z"/><circle cx="12" cy="5.4" r="1.8"/>',
  exit: '<path d="M6 20V11a6 6 0 0112 0v9M3.5 20h17"/>',
  skates: '<path d="M8 3.5h6v6.500c1 1.700 5 1.900 5 5v1.500H8zM3.500 20h16.500c1 0 1.500-.6 1.500-1.400M10 16.500V20M16.500 16.500V20M11 7h3M11.500 9.800h2.800"/>',
  boat: '<path d="M3 13c3 5 15 5 18 0-5 1.6-13 1.6-18 0zM14 12L18 4"/>',
  falls: '<path d="M5 5h14M8 5v9M12 5v12M16 5v9M5 19c2-1.6 4-1.6 7 0s5 1.6 7 0"/>',
  lantern: '<path d="M9 8h6l1.5 10h-9zM9.5 8a2.5 2.5 0 015 0M10 21h4M12 11.5v3"/>',
  key: '<circle cx="8" cy="8" r="4"/><path d="M11 11l8.5 8.5M16 16l2.5-2.5"/>',
  powerup: '<path d="M13 3L6 13.5h5L10.5 21 18 10.5h-5z"/>',
  nearmiss: '<circle cx="12" cy="12" r="2"/><path d="M6.5 6.5a8 8 0 000 11M17.5 6.5a8 8 0 010 11"/>',
  noamaam: `<circle cx="12" cy="12" r="7.5"/>${NO}`,
  noswim: `<path d="M3 10c3-2.5 5-2.5 9 0s6 2.5 9 0M3 16c3-2.5 5-2.5 9 0s6 2.5 9 0"/>${NO}`,
  nojump: `<path d="M12 18V6M7.5 10.5L12 6l4.5 4.5"/>${NO}`,
  under: '<circle cx="12" cy="13" r="7.5"/><path d="M12 13l3.5-3.5M9.5 2.5h5"/>',
  far: '<path d="M3 12h18M6.5 8.5L3 12l3.5 3.5M17.5 8.5L21 12l-3.5 3.5"/>',
  lock: '<rect x="5.5" y="11" width="13" height="9" rx="1.5"/><path d="M8.5 11V8a3.5 3.5 0 017 0v3"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  hand: '<path d="M8 13V6.5a1.5 1.5 0 013 0V11M11 11V4.8a1.5 1.5 0 013 0V11M14 11V6.5a1.5 1.5 0 013 0V15c0 4-2.3 6-5.5 6-3 0-4.3-1.5-5.7-4.2L4 13.2c1-1.3 2.7-.9 4 1.3"/>',
};
const STAR = 'M12 2.6l2.82 6.05 6.63.77-4.92 4.5 1.33 6.54L12 17.2l-5.86 3.26 1.33-6.54-4.92-4.5 6.63-.77z';

export const icon = (name, cls = '') =>
  `<svg class="emlv-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${GLYPH[name] || ''}</svg>`;
export const star = (on, cls = '') =>
  `<svg class="emlv-star ${on ? 'emlv-got' : ''} ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${STAR}"/></svg>`;

/* -------------------------------------------------------------------- css -- */
const CSS = `
/* ui-root carries this whenever no run is live. touch.js hides its own pad when
   you are caught; a level that is WON or timed out ends without that event. */
#ui-root.emlv-idle .emtc-layer{ opacity:0; visibility:hidden; }

.emlv-root{
  --ink:#0a0b0d; --glass:rgba(13,15,18,.74); --line:rgba(255,255,255,.12);
  --bone:#ece7de; --dim:rgba(236,231,222,.62); --faint:rgba(236,231,222,.36);
  --amber:#e0ab62; --blood:#d2553f;
  position:absolute; inset:0; z-index:70; overflow:hidden; color:var(--bone);
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  -webkit-font-smoothing:antialiased;
}
#ui-root > .emlv-root{ pointer-events:none; }
.emlv-ico{ width:20px; height:20px; flex:none; fill:none; stroke:currentColor;
  stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
.emlv-star{ width:16px; height:16px; flex:none; fill:none; stroke:var(--faint,rgba(236,231,222,.36)); stroke-width:1.4; stroke-linejoin:round; }
.emlv-star.emlv-got{ fill:var(--amber,#e0ab62); stroke:var(--amber,#e0ab62); }

/* ---------------------------------------------------------------- tracker -- */
/* Under the score, above the arrow pad: the one stretch of the left edge that
   neither a thumb nor the threat column ever uses. */
.emlv-track, .emlv-intro{
  position:absolute; left:calc(var(--safe-l,0px) + 14px); top:calc(var(--safe-t,0px) + 66px);
  width:214px; padding:9px 12px 10px; border-radius:10px; pointer-events:none;
  background:rgba(9,10,12,.66); border:1px solid rgba(255,255,255,.1);
  opacity:0; visibility:hidden; transition:opacity .25s ease, visibility 0s linear .25s;
}
.emlv-track.emlv-on{ opacity:1; visibility:visible; transition:opacity .25s ease; }
.emlv-tmain{ display:flex; align-items:baseline; gap:8px; }
.emlv-tname{ flex:1; font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.emlv-tval{ font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
.emlv-tval.emlv-late{ color:#ff8a73; }
.emlv-bar{ height:3px; margin-top:7px; border-radius:2px; overflow:hidden; background:rgba(255,255,255,.16); }
.emlv-bar i{ display:block; height:100%; background:var(--amber); transform:scaleX(0); transform-origin:left center; }
.emlv-tbonus{ display:flex; gap:12px; margin-top:8px; }
.emlv-chip{ display:flex; align-items:center; gap:5px; font-size:12px; font-weight:600;
  color:rgba(236,231,222,.86); font-variant-numeric:tabular-nums; white-space:nowrap; }
.emlv-chip .emlv-ico{ width:16px; height:16px; stroke-width:1.8; }
.emlv-chip.emlv-done{ color:var(--amber); }
.emlv-chip.emlv-lost{ color:rgba(236,231,222,.42); }

.emlv-aim{ display:none; align-items:center; gap:8px; margin-top:9px; padding-top:8px;
  border-top:1px solid rgba(255,255,255,.12); font-size:13px; font-weight:600; }
.emlv-aim.emlv-on{ display:flex; }
.emlv-aim svg{ width:22px; height:22px; flex:none; fill:var(--amber); will-change:transform; }
.emlv-aim b{ margin-left:auto; font-weight:600; font-variant-numeric:tabular-nums; }
/* Short phones: the arrow pad's top edge comes up to meet the tracker, so the
   arrow moves up beside the bonuses and drops its label. */
@media (max-height:440px){
  .emlv-track{ width:226px; }
  .emlv-foot{ display:flex; align-items:center; margin-top:7px; }
  .emlv-foot .emlv-tbonus{ margin:0; gap:10px; }
  .emlv-foot .emlv-aim{ margin:0 0 0 auto; padding:0; border:0; gap:4px; font-size:12.5px; }
  .emlv-foot .emlv-aim svg{ width:18px; height:18px; }
  .emlv-foot .emlv-aim span{ display:none; }
}

/* Endless says what its three missions are and then gets out of the way. */
.emlv-intro{ width:280px; padding:7px 12px; }
.emlv-intro.emlv-on{ visibility:visible; animation:emlv-intro 6s ease both; }
@keyframes emlv-intro{ 0%{opacity:0} 7%{opacity:1} 86%{opacity:1} 100%{opacity:0; visibility:hidden} }
.emlv-intro .emlv-row{ padding:2px 0; gap:9px; font-size:12.5px; }
.emlv-intro .emlv-row span{ white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.emlv-intro .emlv-row b{ color:var(--bone); }
.emlv-intro .emlv-row .emlv-ico{ width:16px; height:16px; }

/* ----------------------------------------------------------------- toasts -- */
.emlv-toast{
  /* Under the threat column and its hull and slow bars. */
  position:absolute; left:50%; top:calc(var(--safe-t,0px) + 68px); width:max-content; max-width:min(82vw,360px);
  transform:translate(-50%,-6px); opacity:0; pointer-events:none;
  display:flex; align-items:center; gap:8px; padding:8px 14px; border-radius:8px;
  background:rgba(9,10,12,.72); border:1px solid rgba(255,255,255,.1);
  font-size:13.5px; font-weight:600; transition:opacity .18s ease, transform .18s ease;
}
.emlv-toast.emlv-on{ opacity:1; transform:translate(-50%,0); }
.emlv-toast.emlv-good{ color:var(--amber); }
.emlv-toast.emlv-bad{ color:#ff9a86; }

/* --------------------------------------------------------------- overlays -- */
.emlv-ov{
  position:absolute; inset:0; pointer-events:auto; background:rgba(7,8,10,.86);
  opacity:1; visibility:visible; transition:opacity .24s ease;
  padding:calc(var(--safe-t,0px) + 12px) calc(var(--safe-r,0px) + 16px)
          calc(var(--safe-b,0px) + 12px) calc(var(--safe-l,0px) + 16px);
}
.emlv-ov.emlv-off{ opacity:0; visibility:hidden; pointer-events:none; transition:opacity .24s ease, visibility 0s linear .24s; }
.emlv-btn{
  -webkit-appearance:none; appearance:none; font:inherit; color:inherit; cursor:pointer;
  display:inline-flex; align-items:center; justify-content:center; gap:8px;
  min-height:48px; min-width:48px; padding:0 22px; border-radius:8px;
  background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.16);
  font-size:15px; font-weight:600; letter-spacing:.02em; touch-action:manipulation;
  transition:background-color .1s linear, transform .1s ease;
}
.emlv-btn:active{ transform:scale(.98); background:rgba(255,255,255,.14); }
.emlv-btn.emlv-primary{ background:var(--bone); border-color:var(--bone); color:#15120d; }
.emlv-btn.emlv-primary:active{ background:#fff; }
.emlv-btn:focus-visible, .emlv-tab:focus-visible, .emlv-lvl:focus-visible, .emlv-look:focus-visible{ outline:2px solid var(--amber); outline-offset:2px; }
.emlv-iconbtn{ padding:0; width:48px; }
.emlv-over{ font-size:12px; font-weight:600; letter-spacing:.08em; color:var(--dim); }

/* -------------------------------------------------------------------- map -- */
.emlv-map{ display:grid; grid-template-columns:216px minmax(0,1fr); grid-template-rows:48px minmax(0,1fr); gap:12px 16px; }
.emlv-head{ grid-column:1 / -1; display:flex; align-items:center; gap:14px; }
.emlv-head h2{ margin:0; font-size:19px; font-weight:600; }
.emlv-total{ margin-left:auto; display:flex; align-items:center; gap:7px; font-size:15px; font-weight:600; font-variant-numeric:tabular-nums; }
.emlv-total small{ font-size:13px; font-weight:500; color:var(--dim); }
.emlv-tabs{ display:flex; flex-direction:column; gap:4px; overflow-y:auto; touch-action:pan-y; overscroll-behavior:contain; scrollbar-width:none; }
.emlv-tabs::-webkit-scrollbar, .emlv-page::-webkit-scrollbar{ display:none; }
.emlv-tab{
  -webkit-appearance:none; appearance:none; font:inherit; color:var(--dim); cursor:pointer; text-align:left;
  display:flex; align-items:center; gap:8px; flex:none; min-height:52px; padding:0 12px;
  background:none; border:0; border-left:2px solid transparent; border-radius:0 8px 8px 0; font-size:14px; font-weight:600;
}
.emlv-tab span{ flex:1; white-space:nowrap; }
.emlv-tab small{ font-size:12px; font-weight:600; font-variant-numeric:tabular-nums; display:flex; align-items:center; gap:4px; }
.emlv-tab .emlv-ico{ width:15px; height:15px; }
.emlv-tab.emlv-on{ color:var(--bone); background:rgba(255,255,255,.07); border-left-color:var(--amber); }
.emlv-page{ overflow-y:auto; -webkit-overflow-scrolling:touch; touch-action:pan-y; overscroll-behavior:contain; scrollbar-width:none; padding-bottom:4px; }
.emlv-chead{ display:flex; align-items:baseline; gap:12px; margin:2px 0 12px; }
.emlv-chead h3{ margin:0; font-size:22px; font-weight:500; white-space:nowrap; }
.emlv-chead p{ margin:0; font-size:14px; color:var(--dim); }
.emlv-gate{ display:flex; align-items:center; gap:10px; margin:0 0 12px; padding:11px 14px; border-radius:8px;
  background:rgba(224,171,98,.1); border:1px solid rgba(224,171,98,.3); font-size:14px; }
.emlv-gate .emlv-ico{ color:var(--amber); }
.emlv-grid{ display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; }
.emlv-lvl{
  -webkit-appearance:none; appearance:none; font:inherit; color:inherit; text-align:left; cursor:pointer;
  position:relative; display:flex; flex-direction:column; min-height:132px; padding:12px 14px;
  border-radius:10px; background:var(--glass); border:1px solid var(--line); touch-action:pan-y;
}
.emlv-lvl:active{ background:rgba(40,43,48,.8); }
.emlv-lvl .emlv-num{ font-size:30px; font-weight:300; line-height:1; font-variant-numeric:tabular-nums; }
.emlv-lvl .emlv-name{ margin-top:auto; padding-top:6px; font-size:15px; font-weight:600; line-height:1.25; }
.emlv-lvl .emlv-stars{ margin-top:7px; }
.emlv-stars{ display:flex; gap:4px; }
.emlv-lvl .emlv-kind{ position:absolute; right:12px; top:12px; color:var(--dim); }
.emlv-lvl.emlv-shut{ color:rgba(236,231,222,.46); background:rgba(13,15,18,.45); border-color:rgba(255,255,255,.06); }
.emlv-lvl.emlv-shut .emlv-kind{ color:var(--faint); }
.emlv-lvl.emlv-now{ border-color:var(--amber); }

.emlv-looks{ display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }
.emlv-look{
  -webkit-appearance:none; appearance:none; font:inherit; color:inherit; cursor:pointer;
  display:flex; flex-direction:column; align-items:center; gap:9px; min-height:150px; padding:18px 8px 12px;
  border-radius:10px; background:var(--glass); border:1px solid var(--line); font-size:14px; font-weight:600; touch-action:pan-y;
}
.emlv-look i{ width:min(52px,100%); aspect-ratio:1; border-radius:50%; border:1px solid rgba(255,255,255,.22); }
.emlv-look small{ display:flex; align-items:center; gap:5px; font-size:12px; font-weight:600; color:var(--dim); }
.emlv-look.emlv-now{ border-color:var(--amber); }
.emlv-look.emlv-shut{ color:var(--faint); }
.emlv-look.emlv-shut i{ opacity:.35; }

/* --------------------------------------------------- briefing and results -- */
.emlv-mid{ display:flex; align-items:center; justify-content:center; overflow-y:auto; touch-action:pan-y; }
.emlv-panel{
  width:min(820px,100%); margin:auto; padding:22px 26px; border-radius:14px;
  background:var(--glass); border:1px solid var(--line);
  display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.06fr); gap:4px 34px;
}
.emlv-panel h2{ margin:4px 0 0; font-size:clamp(26px,7.4vh,36px); font-weight:400; line-height:1.1; }
.emlv-hook{ margin:10px 0 0; font-size:15px; line-height:1.45; color:var(--dim); }
.emlv-cond{ margin:14px 0 0; font-size:13px; color:var(--dim); }
.emlv-danger{ margin-top:4px; color:#f0a08c; }
.emlv-rows{ align-self:center; }
.emlv-row{ display:flex; align-items:center; gap:12px; padding:11px 0; font-size:15px; line-height:1.3; }
.emlv-panel .emlv-row + .emlv-row{ border-top:1px solid rgba(255,255,255,.08); }
.emlv-row .emlv-ico{ color:var(--dim); }
.emlv-row span{ flex:1; }
.emlv-row b{ font-weight:600; font-variant-numeric:tabular-nums; color:var(--dim); white-space:nowrap; }
.emlv-row.emlv-first span{ font-weight:600; }
.emlv-row.emlv-first .emlv-ico{ color:var(--amber); }
.emlv-row.emlv-miss span{ color:var(--faint); }
.emlv-row.emlv-paid b{ color:var(--amber); }
.emlv-tip{ grid-column:1 / -1; margin:8px 0 0; padding:11px 0 0; border-top:1px solid var(--line); font-size:14px; line-height:1.4; }
.emlv-tip b{ font-weight:600; color:var(--amber); }
.emlv-acts{ grid-column:1 / -1; display:flex; gap:10px; margin-top:14px; }
.emlv-acts .emlv-primary{ flex:1; font-size:17px; min-height:52px; }

.emlv-big{ display:flex; gap:12px; margin:16px 0 0; }
.emlv-big .emlv-star{ width:58px; height:58px; stroke-width:1; }
/* Each one drops in from in front of the screen and settles. The delay is the
   whole effect: three at once is a badge, one at a time is a result. */
.emlv-big .emlv-got{ opacity:0; animation:emlv-land .42s cubic-bezier(.2,.9,.3,1.25) both; }
@keyframes emlv-land{ 0%{ opacity:0; transform:scale(2.3) rotate(-14deg); } 60%{ opacity:1; } 100%{ opacity:1; transform:none; } }
.emlv-facts{ display:flex; gap:18px; margin:14px 0 0; font-size:14px; color:var(--dim); font-variant-numeric:tabular-nums; }
.emlv-facts b{ color:var(--bone); font-weight:600; }
.emlv-news{ grid-column:1 / -1; margin:10px 0 0; padding:10px 14px; border-radius:8px; font-size:14px; font-weight:600;
  background:rgba(224,171,98,.12); border:1px solid rgba(224,171,98,.34); }

/* --------------------------------------------------------------- portrait -- */
@media (max-width:719px) and (orientation:portrait){
  /* Below the tracker, the portrait and the strip under them where the
     power-up timers go. */
  .emlv-toast{ top:calc(var(--safe-t,0px) + 232px); }
  .emlv-map{ grid-template-columns:minmax(0,1fr); grid-template-rows:48px 52px minmax(0,1fr); }
  .emlv-tabs{ flex-direction:row; overflow-x:auto; overflow-y:hidden; touch-action:pan-x; margin:0 -16px; padding:0 16px; }
  .emlv-tab{ border-left:0; border-bottom:2px solid transparent; border-radius:8px 8px 0 0; }
  .emlv-tab.emlv-on{ border-bottom-color:var(--amber); }
  .emlv-chead{ flex-direction:column; gap:4px; }
  .emlv-grid{ grid-template-columns:repeat(2,minmax(0,1fr)); }
  .emlv-lvl{ min-height:148px; }
  .emlv-looks{ grid-template-columns:repeat(2,minmax(0,1fr)); }
  .emlv-panel{ grid-template-columns:minmax(0,1fr); padding:22px 20px; }
  .emlv-rows{ margin-top:14px; }
  .emlv-acts{ flex-wrap:wrap; }
  .emlv-acts .emlv-primary{ flex:1 0 100%; order:-1; }
  .emlv-acts .emlv-btn:not(.emlv-primary){ flex:1; }
}
/* A small phone on its side: 375px tall, less the browser's own bar. */
@media (max-height:400px){
  .emlv-lvl{ min-height:112px; }
  .emlv-panel{ padding:14px 20px; }
  .emlv-row{ padding:8px 0; }
}
/* The smallest phones on their side: give the chapter list's slack to the tiles. */
@media (max-width:719px) and (orientation:landscape){
  .emlv-map{ grid-template-columns:clamp(176px,31vw,216px) minmax(0,1fr); gap:12px 12px; }
  .emlv-tab{ padding:0 9px; gap:6px; font-size:13px; }
  .emlv-lvl{ padding:10px 11px; }
  .emlv-lvl .emlv-name{ font-size:14px; }
  .emlv-grid, .emlv-looks{ gap:8px; }
  .emlv-look{ padding:14px 5px 10px; font-size:13px; }
}
/* The tracker reaches further in than a centred toast leaves room for. */
@media (max-height:440px){
  .emlv-toast{ left:calc(var(--safe-l,0px) + 250px); max-width:calc(100vw - 366px); transform:translate(0,-6px); }
  .emlv-toast.emlv-on{ transform:none; }
}
@media (max-height:400px){
  .emlv-track, .emlv-intro{ top:calc(var(--safe-t,0px) + 52px); }
}
/* The very shortest: the box has to end where the arrow pad begins. */
@media (max-height:360px){
  .emlv-track{ top:calc(var(--safe-t,0px) + 40px); padding:4px 12px 5px; }
  .emlv-track .emlv-bar{ margin-top:5px; }
  .emlv-foot{ margin-top:4px; }
}
@media (prefers-reduced-motion:reduce){
  .emlv-big .emlv-got{ animation:none; opacity:1; }
  .emlv-toast, .emlv-ov, .emlv-track{ transition:none; }
}
`;

/** Injected once. Exported because the game-over card borrows the mission rows. */
export function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  (document.head || document.documentElement).appendChild(s);
}

const clockText = (s) => {
  const n = Math.max(0, Math.ceil(s));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};
const hexCss = (n) => '#' + ((n >>> 0) & 0xffffff).toString(16).padStart(6, '0');
/** The first tiers of CONFIG.levels, as the end of a sentence. */
const WAKE = ['watching', 'stirring', 'hunting', 'furious', 'ravenous'];
const SKY = { day: 'Day', dusk: 'Dusk', night: 'Night', clear: 'clear', rain: 'rain', snow: 'snow', fog: 'fog' };
const TARGET_NAME = { lantern: 'Lantern', key: 'Key', gate: 'Gate', canoe: 'Canoe', shore: 'Far shore', powerup: 'Power-up' };
/** What the briefing calls each hazard. Only shown when the part exists. */
const DANGER_NAME = { rocks: 'Falling rocks', quicksand: 'Quicksand', vents: 'Steam vents', mud: 'Mud', thorns: 'Thorns' };

/** One mission as a line: icon, words, and optionally something at the end. */
export function missionRow(type, text, tail, cls = '') {
  const d = document.createElement('div');
  d.className = `emlv-row ${cls}`;
  d.innerHTML = icon(type);
  const s = document.createElement('span');
  s.textContent = text;
  d.appendChild(s);
  if (tail) { const b = document.createElement('b'); b.textContent = tail; d.appendChild(b); }
  return d;
}

/** An endless mission as a line, with what it pays or how far along it is. */
export function endlessRow(o) {
  return o.done
    ? missionRow(o.type, o.text, `+${o.pay}`, 'emlv-paid')
    : missionRow(o.type, o.text, `${Math.min(o.target, Math.floor(o.value))} / ${o.target}`);
}

export function createLevelsUI(uiRoot, ctx) {
  const { state, bus, campaign } = ctx;
  ensureStyle();

  const el = (tag, cls, parent, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };
  const button = (cls, parent, label, fn) => {
    const b = el('button', cls, parent, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  /** The wall clock, for beats that must not stretch when the frame rate drops. */
  const now = () => performance.now();

  const root = el('div', 'emlv-root', uiRoot);

  // ---------------------------------------------------------------- tracker
  const track = el('div', 'emlv-track', root);
  const tmain = el('div', 'emlv-tmain', track);
  const tname = el('div', 'emlv-tname', tmain);
  const tval = el('div', 'emlv-tval', tmain);
  const barFill = el('i', null, el('div', 'emlv-bar', track));
  const foot = el('div', 'emlv-foot', track);
  const tbonus = el('div', 'emlv-tbonus', foot);
  const chips = [0, 1].map(() => {
    const c = el('div', 'emlv-chip', tbonus);
    const ico = el('div', null, c);
    ico.style.display = 'contents';
    return { c, ico, t: el('span', null, c), type: '', text: '', cls: '' };
  });
  const aimBox = el('div', 'emlv-aim', foot);
  aimBox.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5L19.5 20.5 12 16.5 4.5 20.5z"/></svg>';
  const aimSvg = aimBox.firstChild;
  const aimName = el('span', null, aimBox);
  const aimDist = el('b', null, aimBox);

  const intro = el('div', 'emlv-intro', root);

  /** Last written values, so an unchanged frame writes nothing at all. */
  const memo = { on: false, main: null, bar: -1, late: false, aim: false, aimName: '', dist: -1, rot: 1e9, idle: null };
  /** Raw numbers behind the text, so an unchanged frame BUILDS no string either. */
  const raw = { v: -1, c0: -1, c1: -1 };

  function writeChip(i, o) {
    const chip = chips[i];
    if (chip.type !== o.type) { chip.type = o.type; chip.ico.innerHTML = icon(o.type); }
    const state3 = o.failed ? 2 : (o.done ? 1 : 0);
    const n = o.type === 'under' ? Math.max(0, Math.ceil(o.target - o.value)) : Math.floor(o.value);
    // One small number for "has anything about this chip changed".
    const key = n * 4 + state3;
    if (raw[i ? 'c1' : 'c0'] === key) return;
    raw[i ? 'c1' : 'c0'] = key;
    const text = o.failed ? 'lost' : o.done ? 'done'
      : o.type === 'under' ? clockText(o.target - o.value)
        : o.hold ? (o.type === 'far' ? `${o.target} m` : 'safe')
          : `${n}/${o.target}`;
    const cls = o.failed ? 'emlv-lost' : o.done ? 'emlv-done' : '';
    if (text !== chip.text) { chip.text = text; chip.t.textContent = text; }
    if (cls !== chip.cls) { chip.cls = cls; chip.c.className = `emlv-chip ${cls}`; }
  }

  function writeMain(o) {
    // Objectives are rebuilt every run, so a new object is the only new name.
    if (o !== memo.main) { memo.main = o; tname.textContent = shortText(o); }
    const timed = campaign.timeLeft >= 0;
    const n = timed ? Math.ceil(campaign.timeLeft) : Math.floor(o.value);
    if (n !== raw.v) {
      raw.v = n;
      tval.textContent = timed ? clockText(campaign.timeLeft)
        : o.type === 'travel' ? `${n} / ${o.target} m`
          : o.target === 1 ? '' : `${n} / ${o.target}`;
      const late = o.limit > 0 && campaign.timeLeft <= 10;
      if (late !== memo.late) { memo.late = late; tval.classList.toggle('emlv-late', late); }
    }
    // An all-or-nothing objective has no progress of its own, so its bar is the
    // clock running out if it has one, and how much ground is left if not.
    const p = o.limit > 0 ? campaign.timeLeft / o.limit : o.value / o.target;
    const q = Math.round(Math.min(1, Math.max(0, p)) * 200) / 200;
    if (q !== memo.bar) { memo.bar = q; barFill.style.transform = `scaleX(${q})`; }
  }

  function writeAim(t) {
    if (t.on !== memo.aim) { memo.aim = t.on; aimBox.classList.toggle('emlv-on', t.on); }
    if (!t.on) return;
    if (t.kind !== memo.aimName) { memo.aimName = t.kind;
      // The same doorway, called what the level's own sentence calls it.
      aimName.textContent = t.kind === 'gate' && campaign.objectives[0].type === 'exit' ? 'Arch' : TARGET_NAME[t.kind] || 'Target';
    }
    const d = Math.round(t.dist);
    if (d !== memo.dist) { memo.dist = d; aimDist.textContent = `${d} m`; }
    const r = Math.round(t.bearing / 3) * 3;
    if (r !== memo.rot) { memo.rot = r; aimSvg.style.transform = `rotate(${r}deg)`; }
  }

  // ----------------------------------------------------------------- toasts
  const toast = el('div', 'emlv-toast', root);
  toast.setAttribute('role', 'status');
  const queue = [];
  let toastUntil = 0;

  /** One at a time, in order, and never a backlog: old news is not news. */
  function say(type, text, cls = '') {
    if (queue.length > 2) queue.shift();
    queue.push({ type, text, cls });
  }
  function clearToasts() {
    queue.length = 0;
    toastUntil = 0;
    toast.className = 'emlv-toast';
  }
  function updateToast(t) {
    if (toastUntil && t < toastUntil) return;
    if (queue.length) {
      const q = queue.shift();
      toast.innerHTML = icon(q.type);
      el('span', null, toast, q.text);
      toast.className = `emlv-toast emlv-on ${q.cls}`;
      toastUntil = t + 1700;
    } else if (toastUntil) {
      toastUntil = 0;
      toast.classList.remove('emlv-on');
    }
  }

  const LOST = {
    noamaam: 'You touched an amaam', noswim: 'You went in the water',
    nojump: 'You jumped', under: 'Too slow for the bonus', far: 'He got too close',
  };
  const STEP = {
    lantern: (v, n) => `Lantern ${v} of ${n}`, key: () => 'You have the key. Now the gate',
    rock: (v, n) => `Rock top ${v} of ${n}`, golden: (v, n) => `Golden ${v} of ${n}`,
    nearmiss: (v, n) => `Got away. ${v} of ${n}`, powerup: (v, n) => `Power-up ${v} of ${n}`,
  };
  bus.on('missionprogress', (e) => {
    const o = campaign.objectives[e.index];
    if (!o || state.phase === 'won') return;
    if (o.failed) { say(o.type, `Bonus lost. ${LOST[o.type] || ''}`, 'emlv-bad'); return; }
    if (o.done) { if (e.index > 0) say(o.type, `Bonus. ${o.text}`, 'emlv-good'); return; }
    if (STEP[o.type]) { if (e.value > 0) say(o.type, STEP[o.type](e.value, e.target)); return; }
    // Counts and distances speak up once, at halfway: a toast per emeem would
    // be on screen for the whole level.
    if (e.index === 0 && !o.told && o.value >= o.target / 2 && o.target > 2) {
      o.told = true;
      say(o.type, 'Halfway');
    }
  });
  bus.on('bank', (e) => say('collect', `${e.text}. ${e.pay} banked`, 'emlv-good'));
  bus.on('skates', (e) => { if (e.first) say('skates', 'Skates! Ice is fast now.', 'emlv-good'); });      // [ice]
  bus.on('board', () => {
    if (campaign.level && campaign.level.lake >= 0) say('boat', 'Straight across. The hull will not last');
  });

  // --------------------------------------------------------------- overlays
  const map = el('div', 'emlv-ov emlv-map emlv-off', root);
  const brief = el('div', 'emlv-ov emlv-mid emlv-off', root);
  const done = el('div', 'emlv-ov emlv-mid emlv-off', root);
  const panes = [map, brief, done];
  /** Which one is up, or null. */
  let open = null;
  function show(pane) {
    open = pane;
    for (const p of panes) p.classList.toggle('emlv-off', p !== pane);
    if (pane) clearToasts();
    // With a keyboard, Enter takes the obvious way on from whatever is showing.
    const next = pane && pane !== map && pane.querySelector('.emlv-primary');
    if (next && window.matchMedia('(hover: hover) and (pointer: fine)').matches) next.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------- map
  let page = 0;
  const head = el('div', 'emlv-head', map);
  const backBtn = button('emlv-btn emlv-iconbtn', head, null, () => { show(null); bus.emit('nav', { to: 'menu' }); });
  backBtn.innerHTML = icon('back');
  backBtn.setAttribute('aria-label', 'Back');
  el('h2', null, head, 'Levels');
  const total = el('div', 'emlv-total', head);
  const tabs = el('div', 'emlv-tabs', map);
  const pageBox = el('div', 'emlv-page', map);

  const openBrief = (id) => { fillBrief(id); show(brief); };

  /** Rebuilt whole each time it opens. It is thirty elements on a paused game,
   *  and a map that patches itself is a map that can be wrong. */
  function fillMap() {
    const stars = campaign.save.data.stars;
    const have = campaign.stars();
    total.innerHTML = `${star(true)}<span>${have}<small> / ${MAX_STARS}</small></span>`;

    const kept = tabs.scrollTop;
    tabs.textContent = '';
    for (let i = 0; i <= CHAPTERS.length; i++) {
      const c = CHAPTERS[i];
      const shut = c && !campaign.chapterOpen(i);
      const b = button(`emlv-tab${i === page ? ' emlv-on' : ''}`, tabs, null, () => { page = i; fillMap(); pageBox.scrollTop = 0; });
      el('span', null, b, c ? c.name : 'Your hand');
      const s = el('small', null, b);
      if (!c) s.innerHTML = icon('hand');
      else if (shut) s.innerHTML = icon('lock');
      else {
        let n = 0;
        for (const l of LEVELS) if (l.chapter === i) n += starCount(stars[l.id] | 0);
        s.textContent = `${n}/18`;
      }
      if (i === page) b.setAttribute('aria-current', 'page');
    }
    const cur = tabs.children[page];
    // Sideways in portrait, where the row is wider than the phone, and up and
    // down on a short phone on its side. scrollIntoView would also scroll the
    // page underneath.
    if (cur && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = cur.offsetLeft - 60;
    else if (cur && tabs.scrollHeight > tabs.clientHeight) {
      tabs.scrollTop = kept;
      const box = tabs.getBoundingClientRect();
      const at = cur.getBoundingClientRect();
      if (at.bottom > box.bottom) tabs.scrollTop += at.bottom - box.bottom;
      else if (at.top < box.top) tabs.scrollTop += at.top - box.top;
    }

    pageBox.textContent = '';
    if (page < CHAPTERS.length) fillChapter(stars, have);
    else fillLooks(have);
  }

  function fillChapter(stars, have) {
    const c = CHAPTERS[page];
    const h = el('div', 'emlv-chead', pageBox);
    el('h3', null, h, c.name);
    el('p', null, h, c.line);
    if (!campaign.chapterOpen(page)) {
      const g = el('div', 'emlv-gate', pageBox);
      g.innerHTML = icon('lock');
      const n = c.need - have;
      el('span', null, g, `Opens at ${c.need} stars. ${n} more to go.`);
    }
    const grid = el('div', 'emlv-grid', pageBox);
    const nextUp = campaign.nextLevel();
    for (const l of LEVELS) {
      if (l.chapter !== page) continue;
      const ok = campaign.levelOpen(l.id);
      const b = button(
        `emlv-lvl${ok ? '' : ' emlv-shut'}${nextUp && nextUp.id === l.id ? ' emlv-now' : ''}`,
        grid, null, () => { if (ok) openBrief(l.id); },
      );
      b.disabled = !ok;
      b.dataset.level = l.id;
      const m = stars[l.id] | 0;
      b.innerHTML = `<div class="emlv-num">${l.n}</div><div class="emlv-kind">${icon(ok ? l.main.type : 'lock')}</div>`;
      el('div', 'emlv-name', b, l.name);
      el('div', 'emlv-stars', b).innerHTML = star(m & 1) + star(m & 2) + star(m & 4);
      b.setAttribute('aria-label', `Level ${l.n}, ${l.name}, ${ok ? `${starCount(m)} of 3 stars` : 'locked'}`);
    }
  }

  function fillLooks(have) {
    const h = el('div', 'emlv-chead', pageBox);
    el('h3', null, h, 'Your hand');
    el('p', null, h, 'Stars open these. They change nothing but the look.');
    const grid = el('div', 'emlv-looks', pageBox);
    for (const k of LOOKS) {
      const ok = have >= k.need;
      const on = state.cosmetic.id === k.id;
      const b = button(`emlv-look${ok ? '' : ' emlv-shut'}${on ? ' emlv-now' : ''}`, grid, null, () => {
        if (campaign.chooseLook(k.id)) fillMap();
      });
      b.disabled = !ok;
      // The default is a tint of white, which is no use as a picture of itself.
      el('i', null, b).style.background = hexCss(k.id === 'default' ? 0xe3b294 : k.tint);
      el('span', null, b, k.name);
      const s = el('small', null, b);
      if (ok) s.textContent = on ? 'In use' : 'Use';
      else s.innerHTML = `${star(true)}${k.need}`;
      b.dataset.look = k.id;
    }
  }

  // --------------------------------------------------------------- briefing
  const briefPanel = el('div', 'emlv-panel', brief);
  function fillBrief(id) {
    const l = LEVELS.find((x) => x.id === id);
    const m = campaign.save.data.stars[l.id] | 0;
    briefPanel.textContent = '';
    const left = el('div', null, briefPanel);
    el('div', 'emlv-over', left, `${CHAPTERS[l.chapter].name}, level ${l.n}`);
    el('h2', null, left, l.name);
    el('p', 'emlv-hook', left, l.hook);
    el('p', 'emlv-cond', left, `${SKY[l.env.time]}, ${SKY[l.env.weather]}. The Protector is ${WAKE[l.threat.start]}.`);
    // Hazards are another part of the game. Say nothing about them without it.
    const danger = ctx.hazards ? l.danger : [];
    if (danger.length) el('p', 'emlv-cond emlv-danger', left, `${danger.map((d) => DANGER_NAME[d]).join(', ')}.`);

    const rows = el('div', 'emlv-rows', briefPanel);
    [l.main, ...l.bonus].forEach((x, i) => {
      const r = missionRow(x.type, RULES[x.type].text(x), '', i === 0 ? 'emlv-first' : '');
      r.insertAdjacentHTML('beforeend', star(m & (1 << i)));
      rows.appendChild(r);
    });

    const tip = el('p', 'emlv-tip', briefPanel);
    el('b', null, tip, 'Tip ');
    tip.appendChild(document.createTextNode(danger.length && l.dangerTip ? l.dangerTip : l.tip));

    const acts = el('div', 'emlv-acts', briefPanel);
    button('emlv-btn', acts, 'Map', () => openMap(l.chapter));
    button('emlv-btn emlv-primary', acts, 'Start', () => campaign.start(l.id)).dataset.act = 'start';
  }

  // ---------------------------------------------------------------- results
  const donePanel = el('div', 'emlv-panel', done);
  /** Wall-clock times the stars land, so each one can be heard as well as seen. */
  const landAt = [];
  let doneAt = 0;
  const LAND = [380, 860, 1340];

  function fillDone() {
    const r = campaign.result;
    donePanel.textContent = '';
    landAt.length = 0;
    const left = el('div', null, donePanel);
    el('div', 'emlv-over', left, `Level ${r.level.n} complete`);
    el('h2', null, left, r.level.name);
    const big = el('div', 'emlv-big', left);
    let k = 0;
    for (let i = 0; i < 3; i++) {
      const got = !!(r.mask & (1 << i));
      big.insertAdjacentHTML('beforeend', star(got));
      if (!got) continue;
      big.lastChild.style.animationDelay = `${LAND[k]}ms`;
      landAt.push(now() + LAND[k] + 160);
      k++;
    }
    const f = el('p', 'emlv-facts', left);
    const fact = (label, value) => el('b', null, el('span', null, f, `${label} `), value);
    fact('Time', clockText(r.time));
    fact('Emeems', String(r.emeems));
    fact('Stars', `${r.total}`);

    const rows = el('div', 'emlv-rows', donePanel);
    campaign.objectives.forEach((o, i) => {
      const got = !!(r.mask & (1 << i));
      const row = missionRow(o.type, o.text, '', `${i === 0 ? 'emlv-first' : ''}${got ? '' : ' emlv-miss'}`);
      row.insertAdjacentHTML('beforeend', star(got));
      rows.appendChild(row);
    });

    for (const c of r.chapters) el('p', 'emlv-news', donePanel, `${c.name} is open.`);
    for (const c of r.looks) el('p', 'emlv-news', donePanel, `New hand: ${c.name}. Find it on the map.`);

    const acts = el('div', 'emlv-acts', donePanel);
    button('emlv-btn', acts, 'Map', () => openMap(r.level.chapter));
    button('emlv-btn', acts, 'Retry', () => campaign.start(r.level.id)).dataset.act = 'retry';
    // After a finale with the next chapter still shut there is no next level,
    // so the button goes to the page that says what would open it.
    const nx = r.next;
    const shutNext = !nx && LEVELS[r.level.n];
    button('emlv-btn emlv-primary', acts, nx ? 'Next' : shutNext ? 'Next chapter' : 'Your hand', () => {
      if (nx) openBrief(nx.id);
      else if (shutNext) openMap(LEVELS[r.level.n].chapter);
      else openMap(CHAPTERS.length);
    }).dataset.act = 'next';
  }

  // ------------------------------------------------------------- navigation
  function openMap(p) {
    if (Number.isInteger(p)) page = p;
    fillMap();
    show(map);
    bus.emit('nav', { to: 'away' });
    pageBox.scrollTop = 0;
  }
  bus.on('nav', (e) => {
    if (e.to === 'continue') {
      const l = campaign.nextLevel();
      if (l) openBrief(l.id); else openMap(CHAPTERS.length);
    } else if (e.to === 'levels') {
      const l = campaign.level || campaign.nextLevel();
      openMap(l ? l.chapter : 0);
    }
  });

  const onStart = () => {
    show(null);
    memo.aimName = '';
    doneAt = 0;
    landAt.length = 0;
    clearToasts();
    introDue = true;
    raw.v = raw.c0 = raw.c1 = -1;
  };
  let introDue = false;
  bus.on('start', onStart);
  bus.on('restart', onStart);
  bus.on('missioncomplete', () => {
    doneAt = now() + 900;
    clearToasts();
    // The golden emeem's own sound: the game's existing word for "that was good".
    if (ctx.audio && ctx.audio.collect) ctx.audio.collect({ kind: 'golden', points: 0 });
  });
  bus.on('missionfailed', clearToasts);

  function fillIntro() {
    intro.textContent = '';
    for (const o of campaign.objectives) intro.appendChild(endlessRow(o));
    // Off, reflow, on: the only way to make a CSS animation play twice.
    intro.classList.remove('emlv-on');
    void intro.offsetWidth;
    intro.classList.add('emlv-on');
  }

  // ----------------------------------------------------------------- update
  function update() {
    const t = now();
    const live = state.phase === 'playing' || state.phase === 'falling';
    if (memo.idle !== !live) { memo.idle = !live; uiRoot.classList.toggle('emlv-idle', !live); }

    const on = state.phase === 'playing' && !!campaign.level && campaign.status === 'running';
    if (on !== memo.on) { memo.on = on; track.classList.toggle('emlv-on', on); }
    if (on) {
      const list = campaign.objectives;
      writeMain(list[0]);
      if (list[1]) writeChip(0, list[1]);
      if (list[2]) writeChip(1, list[2]);
      writeAim(campaign.target);
    }
    if (introDue && state.phase === 'playing') {
      introDue = false;
      if (campaign.level) intro.classList.remove('emlv-on');
      else fillIntro();
    }
    if (!live && intro.classList.contains('emlv-on')) intro.classList.remove('emlv-on');
    updateToast(t);

    if (doneAt && t >= doneAt) {
      doneAt = 0;
      if (state.phase === 'won') { fillDone(); show(done); }
    }
    if (landAt.length && t >= landAt[0]) {
      landAt.shift();
      // The pickup chime, which already climbs a step each time it is repeated
      // within a second: three stars play three rising notes by themselves.
      if (open === done && ctx.audio && ctx.audio.collect) ctx.audio.collect({ kind: 'emeem', points: 1 });
    }
  }

  return {
    update, openMap, openBrief,
    /** For the suites: 'map' | 'briefing' | 'results' | null. */
    screen: () => (open === map ? 'map' : open === brief ? 'briefing' : open === done ? 'results' : null),
  };
}
