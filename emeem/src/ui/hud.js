/**
 * EMEEM - heads-up display.
 *
 * Owns everything the player reads: score, best, the threat meter, the danger
 * vignette, the level-up banner and the start / game-over cards.
 *
 * Performance contract: update() runs on every single frame, so this file is
 * written to touch the DOM as little as physically possible.
 *   - every text node has a cached last-written value and is only assigned
 *     when the value actually changes;
 *   - every animated property is `opacity` or `transform` (composited), never
 *     width/height/top/left, so nothing here can trigger layout;
 *   - numeric writes are quantised before the compare, so a value that drifts
 *     by 0.0001 per frame does not produce 60 pointless CSSOM writes a second.
 *
 * The style sheet is injected once with a unique `emhud-` class prefix so it
 * cannot collide with ui/touch.js, which shares #ui-root.
 */

import { ensureStyle, endlessRow } from './levels.js';

const STYLE_ID = 'emhud-style';
const TAU = Math.PI * 2;

/** The game-over card's title, for a level lost some way other than his. */
const OVER_TITLE = { time: 'Out of time', missed: 'Missed it' };

/** Sub-headline for each threat tier, indexed to CONFIG.levels. */
const LEVEL_TAGLINES = [
  'IT IS WATCHING',
  'IT HAS NOTICED YOU',
  'IT IS HUNTING NOW',
  'FASTER. ANGRIER.',
  'IT IS STARVING',
  'DO NOT LOOK BACK',
  'IT IS ALMOST ON YOU',
  'RUN.',
];

/**
 * Clamp to 0..1. Written so a NaN lands on 0 rather than propagating: this is
 * the funnel every proximity, opacity and smoothstep value passes through, and
 * one NaN reaching `smoothProx` would poison the damped accumulator for the
 * rest of the run (and write an invalid opacity every frame forever).
 */
function clamp01(v) { return v > 0 ? (v < 1 ? v : 1) : 0; }

/** Hermite ramp: 0 below `a`, 1 above `b`, smooth in between. */
function smoothstep(a, b, v) {
  if (b === a) return v < a ? 0 : 1;
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

const CSS = `
.emhud-root{
  position:absolute; inset:0; overflow:hidden;
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  color:#fff; z-index:60;
}
/* #ui-root > * forces pointer-events:auto with id specificity - out-specify it
   so the HUD never eats a tap meant for the D-pad underneath. */
#ui-root > .emhud-root{ pointer-events:none; }

/* ------------------------------------------------------------- vignette -- */
.emhud-vig{
  position:absolute; inset:-2px; opacity:0; pointer-events:none;
  will-change:opacity; contain:paint;
}
.emhud-vig-a{
  background:radial-gradient(ellipse 76% 64% at 50% 54%,
    rgba(120,0,14,0) 34%, rgba(126,2,16,.50) 74%, rgba(48,0,6,.94) 100%);
}
.emhud-vig-b{
  background:radial-gradient(ellipse 60% 50% at 50% 54%,
    rgba(255,26,26,0) 16%, rgba(255,30,26,.40) 66%, rgba(150,0,0,.96) 100%);
}

/* ----------------------------------------------------------- hud layer --- */
.emhud-layer{
  position:absolute; inset:0; pointer-events:none;
  transition:opacity .28s ease;
}
.emhud-layer.emhud-off{ opacity:0; }

.emhud-score{
  position:absolute;
  top:calc(var(--safe-t,0px) + 10px);
  left:calc(var(--safe-l,0px) + 16px);
  display:flex; align-items:center; gap:9px;
  transform-origin:left center; will-change:transform;
}
.emhud-chip{
  position:relative; flex:none;
  width:clamp(15px,3.6vh,22px); height:clamp(15px,3.6vh,22px);
  border-radius:50%;
  /* Glossy candy button: hot specular top-left, saturated body, dark rim. */
  background:radial-gradient(circle at 33% 27%,
    #ffffff 0%, rgba(255,255,255,.9) 7%, #ffa24d 30%, #ff4152 74%, #c11d38 100%);
  box-shadow:0 1px 3px rgba(0,0,0,.55), inset 0 -2px 4px rgba(110,0,20,.55);
}
.emhud-scorewrap{ position:relative; display:flex; align-items:baseline; }
.emhud-scoreglow{
  position:absolute; inset:-14% -22%; border-radius:40%; opacity:0;
  background:radial-gradient(ellipse at center, rgba(255,214,120,.85) 0%, rgba(255,150,60,0) 70%);
  will-change:opacity; pointer-events:none;
}
.emhud-scorenum{
  position:relative;
  font-size:clamp(28px,8vh,46px); font-weight:800; line-height:1;
  letter-spacing:-.02em; font-variant-numeric:tabular-nums;
  text-shadow:0 2px 0 rgba(0,0,0,.45), 0 0 14px rgba(255,180,90,.35);
}

.emhud-best{
  position:absolute;
  top:calc(var(--safe-t,0px) + 13px);
  right:calc(var(--safe-r,0px) + 16px);
  font-size:clamp(10px,2.6vh,14px); font-weight:700;
  letter-spacing:.16em; text-transform:uppercase;
  color:rgba(255,255,255,.62); font-variant-numeric:tabular-nums;
  text-shadow:0 1px 2px rgba(0,0,0,.6);
}
.emhud-best b{ color:rgba(255,255,255,.92); font-weight:800; letter-spacing:.06em; }

/* ----------------------------------------------------- golden slow timer -- */
/* Hung UNDER the threat meter on purpose: the two are about the same thing -
   how much trouble the Protector is - so they read as one column. It shares the
   meter's width, so nothing here can collide with the score (top-left), BEST
   and the portrait (top-right), the 244x244 arrow pad (bottom-left) or the JUMP
   disc (bottom-right). It is display:none when idle, so it costs no layout at
   all during an ordinary run. */
.emhud-slow{
  display:none; width:100%; flex-direction:column; align-items:center; gap:3px;
}
.emhud-slow.emhud-on{ display:flex; }
.emhud-slowname{
  font-size:clamp(9px,2.3vh,12px); font-weight:800;
  letter-spacing:.24em; text-transform:uppercase; white-space:nowrap;
  color:#ffe9a8; text-shadow:0 1px 3px rgba(0,0,0,.8);
}
.emhud-slowbar{
  position:relative; width:78%; height:clamp(5px,1.2vh,7px);
  border-radius:99px; overflow:hidden;
  background:rgba(10,4,10,.55);
  box-shadow:inset 0 0 0 1px rgba(255,220,120,.28);
}
.emhud-slowfill{
  position:absolute; inset:0; transform-origin:left center;
  background:linear-gradient(90deg,#ffe07a,#ffc21f);
}
/* The last second flashes, matching the emeem that bought it, so the warning
   that your time is nearly up uses the same language as the pickup. */
.emhud-slow.emhud-ending .emhud-slowname,
.emhud-slow.emhud-ending .emhud-slowfill{ animation:emhud-slowblink .32s steps(2,end) infinite; }
@keyframes emhud-slowblink{ 0%{opacity:1} 50%{opacity:.35} 100%{opacity:1} }

/* ------------------------------------------------------------ boat hull -- */
/* Shares the threat column with the golden-slow bar, for the same reason: both
   answer "how much trouble am I in". Green rather than gold so a glance never
   confuses the two, and it turns red and flashes under a quarter, because the
   moment the hull runs out you are in open water with something faster than you
   already swimming toward you. */
.emhud-hull{ display:none; width:100%; flex-direction:column; align-items:center; gap:3px; }
.emhud-hull.emhud-on{ display:flex; }
.emhud-hullname{
  font-size:clamp(9px,2.3vh,12px); font-weight:800;
  letter-spacing:.24em; text-transform:uppercase; white-space:nowrap;
  color:#bff0d0; text-shadow:0 1px 3px rgba(0,0,0,.8);
}
.emhud-hullbar{
  position:relative; width:78%; height:clamp(5px,1.2vh,7px);
  border-radius:99px; overflow:hidden;
  background:rgba(4,12,8,.55);
  box-shadow:inset 0 0 0 1px rgba(150,240,190,.28);
}
.emhud-hullfill{
  position:absolute; inset:0; transform-origin:left center;
  background:linear-gradient(90deg,#7fe0a8,#35c47a);
}
.emhud-hull.emhud-sinking .emhud-hullfill{ background:linear-gradient(90deg,#ff9a6a,#ff3b30); }
.emhud-hull.emhud-sinking .emhud-hullname{ color:#ffc0b0; animation:emhud-slowblink .32s steps(2,end) infinite; }

/* ----------------------------------------------------------- [cars] car -- */
/* The hull's neighbour in the column and never up at the same time. Cool white
   where the hull is green, and notched in three, because a crash takes a third:
   you can count what you have left. */
.emhud-car{ display:none; width:100%; flex-direction:column; align-items:center; gap:3px; }
.emhud-car.emhud-on{ display:flex; }
.emhud-carname{
  font-size:clamp(9px,2.3vh,12px); font-weight:800;
  letter-spacing:.24em; text-transform:uppercase; white-space:nowrap;
  color:#d6ecff; text-shadow:0 1px 3px rgba(0,0,0,.8);
}
.emhud-carbar{
  position:relative; width:78%; height:clamp(6px,1.5vh,9px);
  border-radius:99px; overflow:hidden;
  background:rgba(6,10,16,.6);
  box-shadow:inset 0 0 0 1px rgba(180,220,255,.34);
}
.emhud-carfill{
  position:absolute; inset:0; transform-origin:left center;
  background:linear-gradient(90deg,#9fd4ff,#eaf6ff);
}
.emhud-carbar::before,.emhud-carbar::after{
  content:''; position:absolute; top:0; bottom:0; width:2px; background:rgba(6,10,16,.85); z-index:1;
}
.emhud-carbar::before{ left:33.33%; } .emhud-carbar::after{ left:66.66%; }
.emhud-car.emhud-low .emhud-carfill{ background:linear-gradient(90deg,#ff9a6a,#ff3b30); }
.emhud-car.emhud-low .emhud-carname{ color:#ffc0b0; animation:emhud-slowblink .32s steps(2,end) infinite; }
.emhud-car.emhud-hit .emhud-carbar{ animation:emhud-carhit .42s ease-out; }
@keyframes emhud-carhit{
  0%{ transform:translateX(0) scaleY(2.2); box-shadow:0 0 0 2px #ff5a3c; }
  25%{ transform:translateX(-7px) scaleY(1.8); } 50%{ transform:translateX(5px) scaleY(1.4); }
  100%{ transform:none; }
}
/* Said once, low down between the two thumbs, where the road is. */
.emhud-cartip{
  position:absolute; left:55%; transform:translateX(-50%); bottom:calc(var(--safe-b,0px) + 20px);
  width:max-content; max-width:min(520px,52vw); padding:8px 15px; border-radius:12px; text-align:center;
  background:rgba(8,10,14,.66); color:#f3f7fb; opacity:0; visibility:hidden;
  font-size:clamp(13px,3.5vh,16px); font-weight:650; line-height:1.32; text-wrap:balance;
  text-shadow:0 1px 2px rgba(0,0,0,.6); transition:opacity .3s ease, visibility 0s linear .3s;
}
.emhud-cartip.emhud-on{ opacity:1; visibility:visible; transition:opacity .3s ease; }

/* --------------------------------------------------------- threat meter -- */
.emhud-threat{
  position:absolute;
  top:calc(var(--safe-t,0px) + 9px);
  left:50%; transform:translateX(-50%);
  width:min(320px,38vw); min-width:168px;
  display:flex; flex-direction:column; align-items:center; gap:5px;
}
.emhud-tname{
  font-size:clamp(10px,2.7vh,14px); font-weight:800;
  letter-spacing:.28em; text-transform:uppercase; white-space:nowrap;
  color:rgba(255,236,236,.9); text-shadow:0 1px 3px rgba(0,0,0,.75);
}
.emhud-bar{
  position:relative; width:100%; height:clamp(7px,1.7vh,10px);
  border-radius:99px; overflow:hidden;
  background:rgba(10,4,10,.55);
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.14), 0 2px 6px rgba(0,0,0,.45);
}
.emhud-fill{
  position:absolute; inset:0; border-radius:99px;
  transform:scaleX(0); transform-origin:left center;
  will-change:transform;
}
.emhud-fill-warm{ position:absolute; inset:0; background:linear-gradient(90deg,#ffe066,#ffa72e); }
.emhud-fill-hot{ position:absolute; inset:0; opacity:0; background:linear-gradient(90deg,#ff7a2e,#ff1f2e); will-change:opacity; }
.emhud-barglow{
  position:absolute; inset:-4px; border-radius:99px; opacity:0; pointer-events:none;
  box-shadow:0 0 14px 3px rgba(255,40,40,.9); will-change:opacity;
}

/* -------------------------------------------------------- levelup banner - */
.emhud-banner{
  /* Never higher than just under the power-ups, which are centred too. */
  position:absolute; left:50%; top:max(34%, calc(var(--safe-t,0px) + 176px)); transform:translate(-50%,-50%);
  text-align:center; pointer-events:none; visibility:hidden; opacity:0;
  width:max-content; max-width:90vw;
}
.emhud-banner-in{ will-change:transform; }
.emhud-banner-name{
  font-size:clamp(26px,9vh,54px); font-weight:900; line-height:1;
  letter-spacing:.06em; text-transform:uppercase;
  color:#fff; text-shadow:0 0 24px rgba(255,40,40,.85), 0 3px 0 rgba(90,0,10,.7);
}
.emhud-banner-sub{
  margin-top:6px;
  font-size:clamp(10px,2.8vh,15px); font-weight:700;
  letter-spacing:.3em; text-transform:uppercase; color:#ffb3ae;
  text-shadow:0 1px 6px rgba(0,0,0,.8);
}

/* ---------------------------------------------------------- overlays ----- */
.emhud-ov{
  position:absolute; inset:0; pointer-events:auto;
  display:flex; align-items:center; justify-content:center;
  padding:calc(var(--safe-t,0px) + 10px) calc(var(--safe-r,0px) + 20px)
          calc(var(--safe-b,0px) + 10px) calc(var(--safe-l,0px) + 20px);
  opacity:1; visibility:visible;
  transition:opacity .26s ease, visibility 0s linear 0s;
  overflow:hidden;
}
.emhud-ov.emhud-off{
  opacity:0; visibility:hidden; pointer-events:none;
  transition:opacity .26s ease, visibility 0s linear .26s;
}
.emhud-ov.emhud-off .emhud-card{ transform:translateY(14px) scale(.97); }
.emhud-ov.emhud-off .emhud-btn{ animation-play-state:paused; }
.emhud-ov{ --bone:#ece7de; --dim:rgba(236,231,222,.66); --amber:#e0ab62; }
/* The words sit on the left and the world shows through on the right, so the
   card is a caption on a shot of the place rather than a box in front of it. */
.emhud-scrim{
  position:absolute; inset:0;
  background:linear-gradient(90deg, rgba(6,7,9,.94) 0%, rgba(6,7,9,.86) 38%, rgba(6,7,9,.34) 100%);
}
.emhud-card{
  position:relative; width:min(980px,100%); color:var(--bone);
  transform:translateY(0) scale(1); transition:transform .3s ease;
}
.emhud-two{ display:grid; grid-template-columns:minmax(0,1fr) minmax(0,.8fr); align-items:center; gap:0 48px;
  grid-template-areas:"main side" "btns side"; }
.emhud-two > .emhud-main-col{ grid-area:main; }
.emhud-two > .emhud-missions{ grid-area:side; }
.emhud-two > .emhud-btns{ grid-area:btns; }

.emhud-title, .emhud-dead{ margin:0; font-weight:300; line-height:1; color:var(--bone); }
/* The negative indent takes back the space the tracking puts after a letter, so
   the word lines up with the text under it. */
.emhud-title{ font-size:clamp(46px,17vh,84px); letter-spacing:.16em; text-transform:uppercase; margin-left:-.05em; }
.emhud-dead{ font-size:clamp(40px,13vh,68px); letter-spacing:.01em; }
.emhud-hook, .emhud-tomb{ text-wrap:balance; margin:clamp(8px,2vh,14px) 0 0; font-size:clamp(15px,3.6vh,18px); line-height:1.4; color:var(--dim); }
.emhud-hint{ margin:clamp(10px,3vh,18px) 0 0; font-size:13px; line-height:1.4; color:var(--dim); }
.emhud-startbest{ margin:8px 0 0; font-size:14px; font-weight:600; color:var(--bone); font-variant-numeric:tabular-nums; }
.emhud-startbest i{ font-style:normal; font-weight:500; color:var(--dim); }
/* --- the Protector's portrait, left edge ------------------------------- */
.emhud-port{
  /* Top-RIGHT, under the best score. The left side belongs to the D-pad, and
     the jump button owns the bottom right, so this corner is the one piece of
     the screen no thumb ever covers. */
  position:absolute; right:calc(var(--safe-r, 0px) + 10px);
  top:calc(var(--safe-t, 0px) + 52px);
  display:flex; flex-direction:column; align-items:center; gap:5px;
  pointer-events:none;
}
.emhud-portframe{
  position:relative; width:104px; height:104px; border-radius:14px;
  /* The border is the threat readout: it heats up as he closes. */
  border:2px solid rgba(255,255,255,.22);
  box-shadow:0 4px 18px rgba(0,0,0,.45);
  /* No fill. The renderer scissors the live portrait into this exact rectangle
     of the canvas UNDERNEATH, so any background here paints over it - which is
     precisely what made the panel render as a black square. */
  background:transparent;
  transition:border-color .25s linear, box-shadow .25s linear;
}
/* The hole is genuinely empty - the renderer scissors the live portrait into
   exactly this rectangle, so nothing may be painted over it. */
.emhud-porthole{ position:absolute; inset:0; border-radius:12px; overflow:hidden; }
.emhud-portring{
  position:absolute; inset:-13px; border-radius:20px; pointer-events:none;
}
/* A needle on the ring, pointing where he is relative to the way you face.
   Straight up means dead ahead; straight down means directly behind you. */
.emhud-needle{
  position:absolute; left:50%; top:50%; width:0; height:0;
  transform-origin:0 0; will-change:transform;
  /* An explicit resting colour: the needle is tinted from JS only when
     proximity MOVES, so at the start of a run it would otherwise inherit
     whatever currentColor happened to be. */
  color:#fff;
}
.emhud-needle::before{
  content:''; position:absolute; left:-7px; top:-72px;
  border-left:7px solid transparent; border-right:7px solid transparent;
  border-bottom:13px solid currentColor;
  filter:drop-shadow(0 1px 3px rgba(0,0,0,.6));
}
.emhud-portdist{
  /* On the portrait's lower edge rather than under it: straight down is where
     the needle points when he is behind you, which is most of the time. */
  position:relative; margin-top:-28px; padding:3px 7px; border-radius:9px;
  background:rgba(14,6,16,.62);
  font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;
  letter-spacing:.06em; color:#fff;
  text-shadow:0 1px 3px rgba(0,0,0,.7); font-variant-numeric:tabular-nums;
}
@media (max-height:400px){
  .emhud-portframe{ width:82px; height:82px; }
  .emhud-needle::before{ top:-60px; }
}

.emhud-delta{
  position:absolute; left:100%; top:-2px; margin-left:6px;
  font:800 20px/1 system-ui,-apple-system,sans-serif;
  letter-spacing:-.01em; white-space:nowrap; opacity:0;
  text-shadow:0 2px 6px rgba(0,0,0,.65); pointer-events:none;
  font-variant-numeric:tabular-nums;
}

.emhud-scores{ display:flex; align-items:flex-end; gap:clamp(20px,5vw,36px); margin-top:clamp(12px,3.4vh,22px); }
.emhud-stat{ display:flex; flex-direction:column-reverse; gap:3px; }
.emhud-stat-k{ font-size:13px; font-weight:500; color:var(--dim); }
.emhud-stat-v{ font-size:clamp(28px,8.5vh,44px); font-weight:400; line-height:1; font-variant-numeric:tabular-nums; }
.emhud-stat-v.is-best{ color:var(--dim); }
.emhud-newbest{ margin-top:clamp(8px,2vh,12px); font-size:14px; font-weight:600; color:var(--amber); }
.emhud-newbest[hidden], .emhud-missions[hidden]{ display:none; }

.emhud-btns{ display:grid; grid-template-columns:1fr 1fr; gap:10px; width:min(380px,100%); margin-top:clamp(14px,4vh,26px); }
.emhud-btn{
  -webkit-appearance:none; appearance:none; cursor:pointer; touch-action:manipulation; pointer-events:auto;
  display:flex; align-items:center; justify-content:center; gap:10px;
  min-height:50px; padding:0 20px; border-radius:8px;
  background:rgba(255,255,255,.08); border:1px solid rgba(255,255,255,.18); color:var(--bone);
  font-family:inherit; font-size:16px; font-weight:600;
  transition:transform .1s ease, background-color .1s linear;
}
.emhud-btn:active{ transform:scale(.98); background:rgba(255,255,255,.16); }
.emhud-btn:focus-visible{ outline:2px solid var(--amber); outline-offset:2px; }
/* order:-1, because ENDLESS comes first in the document. See where it is built. */
.emhud-btn.emhud-main{ grid-column:1 / -1; order:-1; min-height:58px; background:var(--bone); border-color:var(--bone); color:#15120d; font-size:19px; }
.emhud-btn.emhud-main:active{ background:#fff; }
.emhud-btn small{ font-size:14px; font-weight:500; opacity:.72; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.emhud-sr{ position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }

.emhud-missions{ padding:14px 18px; border-radius:12px; background:rgba(9,10,12,.62); border:1px solid rgba(255,255,255,.10); }
.emhud-missions .emlv-row b{ color:var(--bone); }
.emhud-missions h3{ margin:0 0 4px; font-size:15px; font-weight:600; }
.emhud-missions p{ margin:8px 0 0; font-size:14px; color:var(--dim); }
.emhud-missions p b{ font-weight:600; color:var(--bone); font-variant-numeric:tabular-nums; }
.emhud-missions .emlv-row + .emlv-row{ border-top:1px solid rgba(255,255,255,.10); }

/* A small phone on its side has no room for a gutter and a column of three-line
   missions: the words matter more than the air. */
@media (max-width:719px) and (orientation:landscape){
  .emhud-two{ grid-template-columns:minmax(0,1fr) minmax(0,1.05fr); gap:0 22px; }
  .emhud-missions{ padding:10px 14px; }
  .emhud-missions .emlv-row{ font-size:14px; gap:9px; }
}
@media (max-width:719px) and (orientation:portrait){
  .emhud-ov{ align-items:flex-end; }
  .emhud-dead{ font-size:min(13vh,15.5vw,68px); }
  .emhud-scrim{ background:linear-gradient(0deg, rgba(6,7,9,.95) 0%, rgba(6,7,9,.88) 46%, rgba(6,7,9,.30) 100%); }
  .emhud-two{ grid-template-columns:minmax(0,1fr); grid-template-areas:"main" "side" "btns"; gap:18px; }
  .emhud-two > .emhud-btns{ margin-top:0; }
  .emhud-btns{ width:100%; }
  .emhud-title{ font-size:min(17vw,84px); }
  .emhud-card{ padding-bottom:22px; }
}
@media (max-width:719px) and (max-height:620px) and (orientation:portrait){
  .emhud-two{ gap:12px; }
  .emhud-missions{ padding:9px 14px; }
  .emhud-missions .emlv-row{ padding:7px 0; font-size:14px; }
  .emhud-scores{ margin-top:10px; }
  .emhud-card{ padding-bottom:8px; }
}
`;

/**
 * Builds the HUD inside `uiRootEl`.
 * @returns {{update:Function, showStart:Function, showGameOver:Function, hideOverlays:Function}}
 */
export function createHUD(uiRootEl, ctx) {
  const noop = () => {};
  // Headless smoke test: no document, no HUD, but still a valid API surface.
  if (typeof document === 'undefined' || !uiRootEl || typeof uiRootEl.appendChild !== 'function') {
    return { update: noop, showStart: noop, showGameOver: noop, hideOverlays: noop };
  }

  const CONFIG = (ctx && ctx.CONFIG) || {};
  /**
   * Full duration of the golden slow, so the bar knows what "full" means.
   * Computed HERE and not at module scope: this file takes CONFIG off ctx
   * rather than importing it, so a module-scope reference is a ReferenceError
   * at load - which takes the whole game down, since main.js builds the HUD
   * before anything renders.
   */
  const SLOW_FULL = (() => {
    const g = CONFIG.emeem && CONFIG.emeem.kinds && CONFIG.emeem.kinds.golden;
    const v = g && g.slowTime;
    return Number.isFinite(v) && v > 0 ? v : 6;
  })();
  const bus = (ctx && ctx.bus) || null;
  const stateRef = (ctx && ctx.state) || null;

  /** Wall clock, with a fallback for harnesses that have no performance. */
  const now = () => (typeof performance !== 'undefined' && performance.now
    ? performance.now() : Date.now());

  let reduceMotion = false;
  try {
    reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch { /* matchMedia missing under test harnesses */ }

  // -------------------------------------------------------------- styles --
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  const el = (tag, cls, parent, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };

  // ---------------------------------------------------------------- tree --
  const root = el('div', 'emhud-root', uiRootEl);

  // Two stacked vignettes so the colour shift is an opacity cross-fade rather
  // than a per-frame gradient rebuild (which would repaint the whole screen).
  const vigA = el('div', 'emhud-vig emhud-vig-a', root);
  const vigB = el('div', 'emhud-vig emhud-vig-b', root);

  const layer = el('div', 'emhud-layer emhud-off', root);

  // score, top-left
  const scoreBox = el('div', 'emhud-score', layer);
  el('div', 'emhud-chip', scoreBox);
  const scoreWrap = el('div', 'emhud-scorewrap', scoreBox);
  const scoreGlow = el('div', 'emhud-scoreglow', scoreWrap);
  const scoreNum = el('div', 'emhud-scorenum', scoreWrap, '0');
  // Floats off the score on every pickup: what just happened, and whether it
  // helped. The score number alone is not enough - it changes silently, and a
  // player sprinting away from something does not audit an integer.
  const scoreDelta = el('div', 'emhud-delta', scoreBox, '');

  /**
   * The Protector's portrait, left edge.
   *
   * Two jobs, because they are the same question. The frame is an empty hole
   * that the renderer draws a live head-and-shoulders of the creature into, so
   * you can watch his face escalate without turning round - which the
   * fixed-heading camera does not let you do. Around it, a needle points at
   * where he actually IS, so you know which way to run.
   */
  const port = el('div', 'emhud-port', layer);
  const portFrame = el('div', 'emhud-portframe', port);
  const portHole = el('div', 'emhud-porthole', portFrame);   // the WebGL inset
  const portRing = el('div', 'emhud-portring', portFrame);
  const portNeedle = el('div', 'emhud-needle', portRing);
  const portDist = el('div', 'emhud-portdist', port, '--m');

  // best, top-right
  const bestBox = el('div', 'emhud-best', layer);
  bestBox.appendChild(document.createTextNode('Best '));
  const bestNum = el('b', null, bestBox, '0');

  // threat meter, top-centre
  const threat = el('div', 'emhud-threat', layer);
  const threatName = el('div', 'emhud-tname', threat, 'Watching');
  const bar = el('div', 'emhud-bar', threat);
  const fill = el('div', 'emhud-fill', bar);
  el('div', 'emhud-fill-warm', fill);
  const fillHot = el('div', 'emhud-fill-hot', fill);
  const barGlow = el('div', 'emhud-barglow', bar);

  // The golden slow readout, inside the threat column.
  const slowBox = el('div', 'emhud-slow', threat);
  el('div', 'emhud-slowname', slowBox, 'SLOWED');
  const slowBar = el('div', 'emhud-slowbar', slowBox);
  const slowFill = el('div', 'emhud-slowfill', slowBar);
  let slowShown = false;
  let slowEnding = false;

  const hullBox = el('div', 'emhud-hull', threat);
  el('div', 'emhud-hullname', hullBox, 'HULL');
  const hullBar = el('div', 'emhud-hullbar', hullBox);
  const hullFill = el('div', 'emhud-hullfill', hullBar);
  let hullShown = false;
  // [cars]
  const carBox = el('div', 'emhud-car', threat);
  el('div', 'emhud-carname', carBox, 'CAR');
  const carBar = el('div', 'emhud-carbar', carBox);
  const carFill = el('div', 'emhud-carfill', carBar);
  const carTip = el('div', 'emhud-cartip', root, 'It cannot jump: steer round things. Pull back to brake.');
  carTip.setAttribute('role', 'status');
  let carShown = false;
  let carLow = false;
  let carHitT = 0;
  let carTipT = 0;
  let carTold = false;
  let hullSinking = false;

  // levelup banner
  const banner = el('div', 'emhud-banner', root);
  const bannerIn = el('div', 'emhud-banner-in', banner);
  const bannerName = el('div', 'emhud-banner-name', bannerIn, '');
  const bannerSub = el('div', 'emhud-banner-sub', bannerIn, '');

  // ------------------------------------------------------- start overlay --
  const startOv = el('div', 'emhud-ov emhud-off', root);
  el('div', 'emhud-scrim', startOv);
  const startCard = el('div', 'emhud-card', startOv);
  el('h1', 'emhud-title', startCard, 'Emeem');
  el('p', 'emhud-hook', startCard, 'Catch the emeems. Do not let him catch you.');
  let desktop = false;
  try { desktop = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { /* old browser */ }
  /** With a keyboard, Enter and Space should press the button you are looking at. */
  const offer = (btn) => { if (desktop) btn.focus({ preventScroll: true }); };
  const startBtns = el('div', 'emhud-btns', startCard);
  /**
   * ENDLESS IS FIRST IN THE DOCUMENT AND LAST ON THE SCREEN.
   *
   * Every browser suite in tools/ starts a run by clicking the first button
   * whose text matches /play/i and then assumes the endless game it has always
   * had: spawn at the origin, tier 0, no objective that could end it. So the
   * button that means that stays the first match, and CSS puts the campaign
   * above it. The hidden word also makes it "Play Endless" to a screen reader.
   */
  const endlessBtn = el('button', 'emhud-btn', startBtns);
  el('span', 'emhud-sr', endlessBtn, 'Play ');
  endlessBtn.appendChild(document.createTextNode('Endless'));
  endlessBtn.type = 'button';
  const playBtn = el('button', 'emhud-btn emhud-main', startBtns, 'Play');
  const playNext = el('small', null, playBtn, '');
  playBtn.type = 'button';
  const levelsBtn = el('button', 'emhud-btn', startBtns, 'Levels');
  levelsBtn.type = 'button';
  levelsBtn.style.order = '-1';
  el('p', 'emhud-hint', startCard, desktop
    ? 'Arrow keys or WASD to run, Space to hop. Run into an emeem to pinch it.'
    : 'Pad to run, JUMP to hop. Run into an emeem to pinch it.');
  const startBest = el('p', 'emhud-startbest', startCard, '');

  // ---------------------------------------------------- game-over overlay -
  const overOv = el('div', 'emhud-ov emhud-off', root);
  el('div', 'emhud-scrim', overOv);
  const overCard = el('div', 'emhud-card emhud-two', overOv);
  const overMain = el('div', 'emhud-main-col', overCard);
  const overTitle = el('h1', 'emhud-dead', overMain, 'Caught');
  const overSub = el('div', 'emhud-tomb', overMain, 'The Protector got you');
  const scores = el('div', 'emhud-scores', overMain);
  const statRun = el('div', 'emhud-stat', scores);
  const runKey = el('div', 'emhud-stat-k', statRun, 'Emeems');
  const runVal = el('div', 'emhud-stat-v', statRun, '0');
  const statBest = el('div', 'emhud-stat', scores);
  const bestKey = el('div', 'emhud-stat-k', statBest, 'Best');
  const bestVal = el('div', 'emhud-stat-v is-best', statBest, '0');
  const newBest = el('div', 'emhud-newbest', overMain, 'New best');
  newBest.hidden = true;
  // Endless: the three missions and what they have paid. A level: its tip again.
  const missions = el('div', 'emhud-missions', overCard);
  const overBtns = el('div', 'emhud-btns', overCard);
  const againBtn = el('button', 'emhud-btn emhud-main', overBtns, 'Run again');
  againBtn.type = 'button';
  const overMenuBtn = el('button', 'emhud-btn', overBtns, 'Menu');
  overMenuBtn.type = 'button';
  const overMapBtn = el('button', 'emhud-btn', overBtns, 'Levels');
  overMapBtn.type = 'button';

  // ------------------------------------------------------------- buttons --
  // `click` keeps the emit inside the user-gesture call stack, which is what
  // lets audio/sfx.js resume its AudioContext on mobile Safari and Chrome.
  const fireOnce = (fn) => {
    let armed = true;
    return (ev) => {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (!armed) return;
      armed = false;
      // Re-arm next frame so a stray double-tap cannot start two runs.
      setTimeout(() => { armed = true; }, 350);
      fn();
    };
  };
  const go = (to) => fireOnce(() => { hideOverlays(); if (bus) bus.emit('nav', { to }); });
  endlessBtn.addEventListener('click', fireOnce(() => { hideOverlays(); if (bus) bus.emit('start'); }));
  playBtn.addEventListener('click', go('continue'));
  levelsBtn.addEventListener('click', go('levels'));
  overMenuBtn.addEventListener('click', go('menu'));
  overMapBtn.addEventListener('click', go('levels'));
  againBtn.addEventListener('click', fireOnce(() => { hideOverlays(); if (bus) bus.emit('restart'); }));

  // -------------------------------------------------------- write caches --
  const textSetter = (node) => {
    let last = null;
    return (v) => { if (v !== last) { last = v; node.textContent = v; } };
  };
  /** Quantised opacity writer: ignores sub-perceptual drift. */
  const opacitySetter = (node) => {
    let last = -1;
    return (v) => {
      const q = Math.round(clamp01(v) * 200) / 200;
      if (q !== last) { last = q; node.style.opacity = q; }
    };
  };

  const setScoreText = textSetter(scoreNum);
  const setBestText = textSetter(bestNum);
  const setThreatName = textSetter(threatName);
  const setBannerName = textSetter(bannerName);
  const setBannerSub = textSetter(bannerSub);
  const setVigA = opacitySetter(vigA);
  const setVigB = opacitySetter(vigB);
  const setHot = opacitySetter(fillHot);
  const setBarGlow = opacitySetter(barGlow);
  const setScoreGlow = opacitySetter(scoreGlow);
  const setBannerAlpha = opacitySetter(banner);

  let lastFill = -1;
  let lastScoreScale = -1;
  let lastBannerXf = '';
  let bannerShown = false;
  let hudOn = false;

  // --------------------------------------------------------- run-time fx --
  let prevScore = -1;
  let prevBest = -1;
  let pop = 0;              // 1 -> 0 score punch
  let pulse = 0;            // vignette heartbeat phase, radians
  let calm = 0;             // 0..1: he is on his back, see the vignette
  let smoothProx = 0;       // proximity, damped so a teleporting monster
                            // (respawn, unstick) cannot strobe the screen
  let bannerT = 0;
  const BANNER_TIME = 2.2;
  const POP_TIME = 0.3;

  function showBanner(name, sub) {
    setBannerName(String(name || 'Danger').toUpperCase());
    setBannerSub(String(sub || 'The monster is faster').toUpperCase());
    bannerT = BANNER_TIME;
  }

  if (bus) {
    /**
     * Pickup feedback. A prize floats UP in its own colour; a penalty drops and
     * shakes in red, and punches the score itself, because losing points has to
     * feel like something going wrong rather than a number quietly getting
     * smaller.
     *
     * Driven by the Web Animations API rather than CSS classes: re-triggering a
     * CSS animation needs a class removal plus a forced reflow, and this fires
     * several times a second during a good streak.
     */
    bus.on('collect', (e) => {
      const pts = e && typeof e.points === 'number' ? e.points : 1;
      const bad = pts < 0;
      scoreDelta.textContent = (pts > 0 ? '+' : '') + pts;
      scoreDelta.style.color = bad ? '#ff5a48' : (e && e.kind === 'runner' ? '#ffd15c' : '#eaf5ea');
      try {
        scoreDelta.animate(
          bad
            ? [
                { opacity: 1, transform: 'translate(0,0) scale(1.15)' },
                { opacity: 1, transform: 'translate(3px,7px) scale(1)' },
                { opacity: 0, transform: 'translate(-2px,18px) scale(.95)' },
              ]
            : [
                { opacity: 1, transform: 'translate(0,4px) scale(.85)' },
                { opacity: 1, transform: 'translate(0,-6px) scale(1.2)' },
                { opacity: 0, transform: 'translate(0,-20px) scale(1)' },
              ],
          { duration: bad ? 900 : 700, easing: 'cubic-bezier(.2,.8,.3,1)' },
        );
        if (bad) {
          scoreNum.animate([
            { transform: 'translateX(0)', color: '#ff5a48' },
            { transform: 'translateX(-4px)' },
            { transform: 'translateX(4px)' },
            { transform: 'translateX(0)', color: '#fff' },
          ], { duration: 380, easing: 'ease-out' });
        }
      } catch { /* no Web Animations: the score still updates, just plainly */ }
    });

    // [cars] What a car is for and what is wrong with it, the first time you are
    // in one and never again; and a jolt of the gauge when you hit something.
    bus.on('drive', () => {
      if (carTold) return;
      carTold = true;
      carTipT = 5.5;
      carTip.classList.add('emhud-on');
    });
    bus.on('crash', () => {
      carBox.classList.remove('emhud-hit');
      void carBox.offsetWidth;          // so that a second one starts it again
      carBox.classList.add('emhud-hit');
      carHitT = 0.45;
    });

    bus.on('levelup', (e) => {
      const lvl = (e && e.level) || (stateRef && stateRef.level) || null;
      const idx = (e && typeof e.index === 'number')
        ? e.index
        : (stateRef ? stateRef.levelIndex : 0);
      showBanner(lvl && lvl.name ? lvl.name : 'Danger', LEVEL_TAGLINES[idx]);
    });
  }

  // ----------------------------------------------------------- overlays ---
  function showStart() {
    overOv.classList.add('emhud-off');
    const best = stateRef ? (stateRef.best | 0) : 0;
    const c = ctx && ctx.campaign;
    const nx = c && c.nextLevel();
    playNext.textContent = nx ? `Level ${nx.n}, ${nx.name}` : '';
    const bits = [];
    const stars = c ? c.stars() : 0;
    if (stars > 0) bits.push(['Stars', stars]);
    if (best > 0) bits.push(['Endless best', best]);
    if (c && c.save.data.bank > 0) bits.push(['Bank', c.save.data.bank]);
    startBest.textContent = '';
    bits.forEach(([k, v], i) => {
      el('i', null, startBest, `${i ? '\u2003' : ''}${k} `);
      startBest.appendChild(document.createTextNode(String(v)));
    });
    startOv.classList.remove('emhud-off');
    offer(playBtn);
  }

  /** What the game-over card says beyond the score: which level, or how the
   *  endless missions are going. */
  function dressGameOver(s, b) {
    const c = ctx && ctx.campaign;
    const lvl = c && c.level;
    overTitle.textContent = (lvl && OVER_TITLE[c.reason]) || 'Caught';
    overSub.textContent = lvl ? `Level ${lvl.n}, ${lvl.name}` : 'The Protector got you';
    againBtn.textContent = lvl ? 'Try again' : 'Run again';
    runKey.textContent = 'Emeems';
    bestKey.textContent = 'Best';
    runVal.textContent = String(s);
    bestVal.textContent = String(b);
    missions.textContent = '';
    missions.hidden = !c;
    if (!c) return;
    ensureStyle();
    if (lvl) {
      // The first number is how far into the objective you got, because that is
      // the one that says whether to try again.
      const o = c.objectives[0];
      const whole = o.target === 1;
      statRun.style.display = whole ? 'none' : '';
      runKey.textContent = o.text;
      runVal.textContent = `${Math.floor(o.value)} / ${o.target}`;
      bestKey.textContent = whole ? o.text : 'Emeems taken';
      bestVal.textContent = whole ? 'Not yet' : String(stateRef.stats.emeems | 0);
      el('h3', null, missions, 'Tip');
      el('p', null, missions, lvl.tip);
    } else {
      statRun.style.display = '';
      el('h3', null, missions, 'Endless missions');
      for (const o of c.objectives) missions.appendChild(endlessRow(o));
      const p = el('p', null, missions, 'Emeem bank ');
      el('b', null, p, String(c.save.data.bank));
    }
  }

  /**
   * @param {number} score
   * @param {number} best
   * @param {boolean} [record] whether this run beat the old best
   * @param {number} [delaySec] seconds to hold the card back. The death camera
   *   needs the screen to itself, and a scrim over that shot is the same as not
   *   having taken it. Checked from update() rather than on a setTimeout, so it
   *   cannot fire into the middle of the next run.
   */
  function showGameOver(score, best, delaySec, record) {
    const s = Number.isFinite(score) ? score | 0 : 0;
    const b = Number.isFinite(best) ? best | 0 : 0;
    dressGameOver(s, b);
    // `best` already has this run in it, so main.js says whether it was beaten
    // or only equalled.
    newBest.hidden = !(s > 0 && record);
    // Dying inside 2.2s of a tier-up is common (the tier-up is what speeds him
    // up); without this the banner ghosts through the card's scrim.
    bannerT = 0;
    startOv.classList.add('emhud-off');
    const wait = Number.isFinite(delaySec) && delaySec > 0 ? delaySec : 0;
    if (wait > 0 && !reduceMotion) {
      overAt = now() + wait * 1000;
    } else {
      overAt = 0;
      overOv.classList.remove('emhud-off');
      offer(againBtn);
    }
  }

  function hideOverlays() {
    overAt = 0;
    startOv.classList.add('emhud-off');
    overOv.classList.add('emhud-off');
    // Clear a banner left over from the previous run.
    bannerT = 0;
    // update() only writes the score transform while pop > 0, so zeroing pop
    // on its own would freeze the score box wherever the punch had got to.
    // Restarting mid-punch is reachable: collect, get caught, tap RUN AGAIN.
    pop = 0;
    if (lastScoreScale !== 1) { lastScoreScale = 1; scoreBox.style.transform = 'scale(1)'; }
    setScoreGlow(0);
  }

  // ------------------------------------------------------------- update ---
  // Portrait/bearing memos, so the DOM is only touched when a value moves.
  /**
   * Wall-clock time the game-over card is allowed on screen, or 0 for "now".
   *
   * A WALL CLOCK, not the accumulated dt. main.js clamps dt to render.maxDelta
   * (0.05s) so a hitch cannot tunnel the physics, which means at 4fps the world
   * advances at a fifth of real time - and a three-second hold counted in that
   * currency took fifteen real seconds under software rasterisation. Physics
   * wants the clamp; a UI beat wants the clock on the wall. It is still checked
   * from update(), so a backgrounded tab reveals the card on its first frame
   * back rather than while nothing is being drawn.
   */
  let overAt = 0;
  let prevBearing = 1e9;
  let prevDist = -1;
  let prevProx = -1;
  let portTick = 0;

  function update(dt, c) {
    const s = (c && c.state) || stateRef;

    // The held-back game-over card. Guarded on the phase as well as the clock:
    // tapping RUN AGAIN during the hold clears overAt via hideOverlays,
    // but the guard means even a missed clear cannot drop a death card over a
    // live run.
    if (overAt > 0 && now() >= overAt) {
      overAt = 0;
      if (!s || s.phase !== 'playing') { overOv.classList.remove('emhud-off'); offer(againBtn); }
    }
    if (!s) return;
    const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;

    const playing = s.phase === 'playing';

    // --- boat hull ---------------------------------------------------------
    const aboard = playing && s.player.boat > 0;
    if (aboard !== hullShown) {
      hullShown = aboard;
      hullBox.classList.toggle('emhud-on', aboard);
    }
    if (aboard) {
      const h = Math.max(0, Math.min(1, s.player.hull || 0));
      hullFill.style.transform = `scaleX(${h})`;
      const sinking = h <= 0.25;
      if (sinking !== hullSinking) {
        hullSinking = sinking;
        hullBox.classList.toggle('emhud-sinking', sinking);
      }
    } else if (hullSinking) {
      hullSinking = false;
      hullBox.classList.remove('emhud-sinking');
    }

    // --- [cars] what the car has left ---------------------------------------
    const driving = playing && s.player.car > 0;
    if (driving !== carShown) {
      carShown = driving;
      carBox.classList.toggle('emhud-on', driving);
    }
    if (driving) carFill.style.transform = `scaleX(${Math.max(0, Math.min(1, s.player.fuel || 0)).toFixed(3)})`;
    const low = driving && s.player.fuel <= 1 / 3;
    if (low !== carLow) { carLow = low; carBox.classList.toggle('emhud-low', low); }
    if (carHitT > 0) { carHitT -= step; if (carHitT <= 0) carBox.classList.remove('emhud-hit'); }
    if (carTipT > 0) { carTipT = driving ? carTipT - step : 0; if (carTipT <= 0) carTip.classList.remove('emhud-on'); }

    // --- golden slow readout ---------------------------------------------
    // scaleX rather than width: a transform stays on the compositor, where a
    // width animation would relayout the bar every frame of the six seconds.
    const slowT = playing ? (s.monster.slowT || 0) : 0;
    const on = slowT > 0;
    if (on !== slowShown) {
      slowShown = on;
      slowBox.classList.toggle('emhud-on', on);
    }
    if (on) {
      slowFill.style.transform = `scaleX(${Math.max(0, Math.min(1, slowT / SLOW_FULL))})`;
      const ending = slowT <= 1;
      if (ending !== slowEnding) {
        slowEnding = ending;
        slowBox.classList.toggle('emhud-ending', ending);
      }
    } else if (slowEnding) {
      slowEnding = false;
      slowBox.classList.remove('emhud-ending');
    }

    // --- the Protector's portrait and bearing -----------------------------
    // Hand the renderer the hole's rectangle in CSS pixels. Measured rather
    // than assumed, so the inset tracks the safe-area insets and the shorter
    // layout on a small screen without the two ever disagreeing.
    portTick -= step;
    if (portTick <= 0) {
      portTick = 0.25;
      const eng = c && c.engine;
      if (eng && eng.setPortraitRect) {
        if (playing) {
          const r = portHole.getBoundingClientRect();
          eng.setPortraitRect({ x: r.left, y: r.top, w: r.width, h: r.height });
        } else {
          eng.setPortraitRect(null);   // no inset over the menu or the game-over card
        }
      }
    }

    if (playing) {
      const dx = s.monster.pos.x - s.player.pos.x;
      const dz = s.monster.pos.z - s.player.pos.z;
      // Bearing relative to the way the player faces, which with a fixed-heading
      // camera is always screen-up = -Z. 0 is dead ahead, +90 is off to the
      // right, 180 is directly behind you.
      const bearing = Math.atan2(dx, -dz) * 180 / Math.PI;
      if (Math.abs(bearing - prevBearing) > 0.8) {
        prevBearing = bearing;
        portNeedle.style.transform = `rotate(${bearing.toFixed(1)}deg)`;
      }

      const dist = Math.hypot(dx, dz);
      const shown = Math.round(dist);               // as far as it really is: held at 99 it read as him being stuck
      if (shown !== prevDist) {
        prevDist = shown;
        portDist.textContent = `${shown}m`;
      }

      // Frame and needle heat together with proximity: white and calm when he
      // is far, hot and glowing when he is on you. Colour is the cheap channel
      // that survives being small.
      const prox = clamp01(s.monster.proximity);
      if (Math.abs(prox - prevProx) > 0.02) {
        prevProx = prox;
        const heat = Math.round(24 + 231 * prox);
        const cool = Math.round(255 - 210 * prox);
        const col = `rgb(${heat > 255 ? 255 : 255},${cool},${cool})`;
        portFrame.style.borderColor = prox > 0.02
          ? `rgba(${255},${cool},${cool},${(0.24 + 0.66 * prox).toFixed(2)})`
          : 'rgba(255,255,255,.22)';
        portFrame.style.boxShadow = `0 4px 18px rgba(0,0,0,.45), 0 0 ${Math.round(26 * prox)}px rgba(255,60,40,${(0.55 * prox).toFixed(2)})`;
        portNeedle.style.color = col;
      }
    }

    // --- score punch ------------------------------------------------------
    const score = s.score | 0;
    if (score !== prevScore) {
      if (prevScore >= 0 && score > prevScore) pop = 1;
      prevScore = score;
      setScoreText(String(score));
    }
    const best = s.best | 0;
    if (best !== prevBest) { prevBest = best; setBestText(String(best)); }

    if (pop > 0) {
      pop = Math.max(0, pop - step / POP_TIME);
      // easeOut on the way back down: instant punch, soft settle.
      const e = pop * (2 - pop);
      const scale = 1 + 0.34 * e;
      const q = Math.round(scale * 400) / 400;
      if (q !== lastScoreScale) {
        lastScoreScale = q;
        scoreBox.style.transform = 'scale(' + q + ')';
      }
      setScoreGlow(e * 0.9);
    }

    // --- threat readout ---------------------------------------------------
    const lvl = s.level || null;
    setThreatName(lvl && lvl.name ? lvl.name : 'Watching');

    // Damp toward the real proximity. 12/s reaches ~99% in a quarter second,
    // fast enough to feel live, slow enough to swallow a respawn jump.
    const target = playing ? clamp01(s.monster ? s.monster.proximity : 0) : 0;
    // k is 0 when step is 0, so a zero-length frame holds the current value
    // instead of snapping straight onto the target (which would defeat the
    // whole point of the damping the first time two rAFs share a timestamp).
    const k = 1 - Math.exp(-12 * step);
    smoothProx += (target - smoothProx) * k;
    const p = clamp01(smoothProx);

    // A bar pinned at zero reads as "broken", so it never fully empties.
    const fillAmt = 0.04 + p * 0.96;
    const fq = Math.round(fillAmt * 400) / 400;
    if (fq !== lastFill) {
      lastFill = fq;
      fill.style.transform = 'scaleX(' + fq + ')';
    }
    // Yellow -> red cross-fade; red starts creeping in around half range.
    setHot(smoothstep(0.32, 0.92, p));

    // --- heartbeat --------------------------------------------------------
    // Pulse rate climbs from ~0.9Hz at a comfortable distance to ~4Hz when it
    // is breathing on your neck. Squaring the positive half of the sine gives
    // a thump rather than a hum.
    if (!reduceMotion) {
      pulse += step * TAU * (0.9 + p * 3.1);
      if (pulse > TAU) pulse -= TAU;
    }
    const sn = Math.sin(pulse);
    const beat = reduceMotion ? 0.5 : (sn > 0 ? sn * sn : 0);

    // --- vignette ---------------------------------------------------------
    // Nothing at all until the monster is genuinely a threat, then it ramps
    // hard. This is the cheapest scare in the game; keep it stingy so the
    // moments it does fire actually land.
    const dread = smoothstep(0.18, 1, p);
    // Flat on his back he is no danger, and it is the one time you want to see him.
    calm += ((playing && s.monster && s.monster.bonkT > 0 ? 1 : 0) - calm) * (1 - Math.exp(-6 * step));
    setVigA(dread * (0.55 + 0.45 * beat) * (1 - 0.75 * calm));
    setVigB(smoothstep(0.62, 1, p) * (0.25 + 0.75 * beat) * (1 - calm));
    setBarGlow(smoothstep(0.55, 1, p) * (0.2 + 0.8 * beat));

    // --- levelup banner ---------------------------------------------------
    if (bannerT > 0) {
      bannerT -= step;
      const t = Math.max(0, bannerT);
      const inA = smoothstep(0, 0.18, BANNER_TIME - t);   // slam in
      const outA = smoothstep(0, 0.55, t);                // drift out
      if (!bannerShown) { bannerShown = true; banner.style.visibility = 'visible'; }
      setBannerAlpha(inA * outA);
      // Overshoot on entry, float upward on exit.
      const scale = 0.82 + 0.18 * inA + 0.06 * (1 - outA);
      const y = (1 - inA) * 22 - (1 - outA) * 16;
      const xf = 'translateY(' + (Math.round(y * 10) / 10) + 'px) scale(' +
        (Math.round(scale * 200) / 200) + ')';
      if (xf !== lastBannerXf) { lastBannerXf = xf; bannerIn.style.transform = xf; }
      if (bannerT <= 0) { bannerShown = false; banner.style.visibility = 'hidden'; }
    } else if (bannerShown) {
      bannerShown = false;
      setBannerAlpha(0);
      banner.style.visibility = 'hidden';
    }

    // --- layer visibility -------------------------------------------------
    if (playing !== hudOn) {
      hudOn = playing;
      layer.classList.toggle('emhud-off', !playing);
    }
  }

  return { update, showStart, showGameOver, hideOverlays };
}
