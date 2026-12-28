/**
 * EMEEM - what is happening to you, as a row of small round icons.
 *
 * One disc per power-up in effect, with a ring that drains as it runs out, and
 * one for whatever ground has hold of the hand. The disc of a power-up you have
 * just taken says its name for a moment, because an icon you have never seen
 * before means nothing on its own.
 *
 * The same contract as ui/hud.js: this runs every frame, so nothing is written
 * to the DOM unless the value on screen would actually change, and only
 * transform, opacity and stroke-dashoffset ever animate.
 */

/**
 * WHERE THE ROW SITS: pixels below the safe-area top, in each orientation.
 *
 * Landscape: under the threat meter, its golden-slow and hull bars, and a line
 * of room for the mission tracker. Portrait: below the Protector's portrait as
 * well, which on a narrow phone reaches in almost as far as the meter does.
 */
export const POWERBAR_TOP = { landscape: 104, portrait: 186 };

const PRE = 'empw';
const NAME_TIME = 2.1;      // seconds a new disc wears its name

/* Line icons on a 24 grid. Fill and stroke both come from currentColor. */
const ICONS = {
  shield: '<path d="M12 2.6c2.6 1.7 5.3 2.4 8 2.4 0 7.4-2.4 13-8 16.4C6.400 18 4 12.400 4 5c2.700 0 5.400-.7 8-2.400z" fill="currentColor" fill-opacity=".28"/><path d="M12 6.200v11.200M7.600 10.400h8.800"/>',
  boots: '<path d="M8.200 3.500h5.600v7.200c1 1.700 6.200 1.900 6.200 5.500v2H8.200z" fill="currentColor" fill-opacity=".28"/><path d="M8.200 20.600H20M1.800 7.200h3.900M1 10.800h4.700M2.400 14.400h3.300"/>',
  magnet: '<path d="M5 3.500h4.200v8.300a2.800 2.800 0 0 0 5.600 0V3.500H19v8.300a7 7 0 0 1-14 0z" fill="currentColor" fill-opacity=".28"/><path d="M5 7.200h4.200M14.800 7.200H19"/>',
  decoy: '<path d="M8 9.500h8l1 8.500H7z" fill="currentColor" fill-opacity=".28"/><path d="M8.600 9.500 10 6.800h4l1.400 2.700M10 6.800a2 2.400 0 0 1 4 0M6.300 20.800h11.400M7 18h10"/><path d="M12 11.800c1.500 1.700 1.500 3.900 0 4.500-1.500-.6-1.500-2.800 0-4.500z" fill="currentColor"/>',
  hourglass: '<path d="M7 3.500h10v2.800L13 12l4 5.700v2.800H7v-2.800L11 12 7 6.300z" fill="currentColor" fill-opacity=".28"/><path d="M5.500 3.500h13M5.500 20.500h13"/>',
  key: '<circle cx="8" cy="8" r="4.400" fill="currentColor" fill-opacity=".28"/><path d="m11.200 11.200 8.300 8.300M16.200 16.200l2.600-2.600M18.600 18.600l2-2"/>',
  thorns: '<path d="M3 19C7 7 16 4 21 5" /><path d="m6.200 12.300-3-2.300M9.200 9.200 8.200 5.500M13.200 6.600 14 3M8.500 10l3.700 1.700M12.500 7l2.700 2.800"/>',
  mud: '<path d="M2.500 16.500c0-2.300 4.300-3.500 9.500-3.500s9.500 1.200 9.500 3.500S17.200 20 12 20s-9.500-1.200-9.500-3.500z" fill="currentColor" fill-opacity=".28"/><path d="M8 9.500V5.200M12 8.500V3.500M16 9.500V5.200"/>',
  quicksand: '<path d="M2.500 9h19M5 13h14M8 17h8M11 20.600h2"/><path d="M12 2.500v4M10.200 5 12 6.800 13.800 5"/>',
};

const NAMES = {
  shield: 'Shield', boots: 'Sprint', magnet: 'Magnet', decoy: 'Decoy', hourglass: 'Slow time', key: 'Key',
  thorns: 'Thorns', mud: 'Mud', quicksand: 'Quicksand - jump!',
};

const CSS = `
.${PRE}-root{
  position:absolute; inset:0; z-index:58; overflow:hidden;
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
}
/* Same specificity fight as the HUD's: nothing here may eat a tap. */
#ui-root > .${PRE}-root{ pointer-events:none; }
.${PRE}-row{
  position:absolute; left:50%; transform:translateX(-50%);
  top:calc(var(--safe-t,0px) + ${POWERBAR_TOP.landscape}px);
  display:flex; align-items:center; justify-content:center; gap:7px;
  transition:opacity .25s ease;
}
@media (orientation:portrait){
  .${PRE}-row{ top:calc(var(--safe-t,0px) + ${POWERBAR_TOP.portrait}px); }
}
.${PRE}-row.${PRE}-off{ opacity:0; }
.${PRE}-item{
  display:none; align-items:center; height:38px; border-radius:19px;
  background:rgba(12,8,16,.52);
  box-shadow:0 1px 5px rgba(0,0,0,.35);
  color:var(--${PRE}-c,#fff);
}
.${PRE}-item.${PRE}-on{ display:flex; animation:${PRE}-in .28s cubic-bezier(.2,1.4,.4,1); }
@keyframes ${PRE}-in{ from{ transform:scale(.4); opacity:0 } to{ transform:none; opacity:1 } }
.${PRE}-disc{ position:relative; width:38px; height:38px; flex:none; }
.${PRE}-disc svg{ position:absolute; inset:0; width:100%; height:100%; }
.${PRE}-ico{ fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.${PRE}-track{ fill:none; stroke:rgba(255,255,255,.16); stroke-width:2.6; }
.${PRE}-ring{
  fill:none; stroke:currentColor; stroke-width:2.6; stroke-linecap:round;
  stroke-dasharray:100 100; transform:rotate(-90deg); transform-origin:50% 50%;
}
.${PRE}-name{
  display:none; padding:0 14px 0 5px; white-space:nowrap;
  font-size:12px; font-weight:750; letter-spacing:.05em; color:#fff;
  text-shadow:0 1px 2px rgba(0,0,0,.7);
}
.${PRE}-item.${PRE}-named .${PRE}-name{ display:block; }
.${PRE}-item.${PRE}-ending .${PRE}-disc{ animation:${PRE}-blink .34s steps(2,end) infinite; }
@keyframes ${PRE}-blink{ 0%{opacity:1} 50%{opacity:.35} 100%{opacity:1} }
@media (prefers-reduced-motion: reduce){
  .${PRE}-item.${PRE}-on, .${PRE}-item.${PRE}-ending .${PRE}-disc{ animation:none; }
}
`;

/** Warm metals for what helps you, earth and rust for what has hold of you. */
const COLOR = {
  shield: '#cfe0f2', boots: '#f0bd74', magnet: '#ff9a86', decoy: '#ffb45c', hourglass: '#ffe2a0', key: '#f2cf7a',
  thorns: '#ff8d92', mud: '#d3a57c', quicksand: '#ecc98c',
};
const ORDER = ['shield', 'boots', 'magnet', 'decoy', 'hourglass', 'key', 'thorns', 'mud', 'quicksand'];

/**
 * @param {HTMLElement} uiRoot
 * @param {object} ctx
 * @returns {{update:Function, reset:Function}}
 */
export function createPowerbar(uiRoot, ctx) {
  const noop = () => {};
  if (typeof document === 'undefined' || !uiRoot || typeof uiRoot.appendChild !== 'function') {
    return { update: noop, reset: noop };
  }
  const P = ctx.CONFIG.pickups;
  const style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  const root = document.createElement('div');
  root.className = `${PRE}-root`;
  const row = document.createElement('div');
  row.className = `${PRE}-row ${PRE}-off`;
  row.setAttribute('aria-hidden', 'true');
  root.appendChild(row);
  uiRoot.appendChild(root);

  const items = {};
  for (const kind of ORDER) {
    const el = document.createElement('div');
    el.className = `${PRE}-item`;
    el.style.setProperty(`--${PRE}-c`, COLOR[kind]);
    el.dataset.kind = kind;
    // pathLength 100 makes the dash offset a plain percentage.
    el.innerHTML = `<div class="${PRE}-disc"><svg viewBox="0 0 38 38">`
      + `<circle class="${PRE}-track" cx="19" cy="19" r="16.6"/>`
      + `<circle class="${PRE}-ring" cx="19" cy="19" r="16.6" pathLength="100"/>`
      + `<g class="${PRE}-ico" transform="translate(8.500 8.500) scale(.875)">${ICONS[kind]}</g></svg></div>`
      + `<div class="${PRE}-name">${NAMES[kind]}</div>`;
    row.appendChild(el);
    items[kind] = { el, ring: el.querySelector(`.${PRE}-ring`), on: false, named: false, ending: false, dash: -1, nameT: 0 };
  }

  /** One name at a time. Four of them side by side are wider than a phone. */
  function announce(kind) {
    for (let i = 0; i < ORDER.length; i++) items[ORDER[i]].nameT = 0;
    items[kind].nameT = NAME_TIME;
  }

  /** @param {number} fill 0..1 of the ring */
  function show(kind, fill, live, ending) {
    const it = items[kind];
    if (live !== it.on) { it.on = live; it.el.classList.toggle(`${PRE}-on`, live); if (live) announce(kind); }
    if (!live) return;
    // Half a percent is under a third of a pixel of ring.
    const dash = Math.round((1 - fill) * 200) / 2;
    if (dash !== it.dash) { it.dash = dash; it.ring.style.strokeDashoffset = dash; }
    if (ending !== it.ending) { it.ending = ending; it.el.classList.toggle(`${PRE}-ending`, ending); }
    const named = it.nameT > 0;
    if (named !== it.named) { it.named = named; it.el.classList.toggle(`${PRE}-named`, named); }
  }

  let shown = false;
  function update(dt, c) {
    const s = (c && c.state) || ctx.state;
    const playing = s.phase === 'playing';
    if (playing !== shown) { shown = playing; row.classList.toggle(`${PRE}-off`, !playing); }
    for (let i = 0; i < ORDER.length; i++) items[ORDER[i]].nameT -= dt;
    const w = s.power, h = s.hazards;
    show('shield', 1, w.shield > 0, false);
    show('boots', w.boostT / P.boots.time, w.boostT > 0, w.boostT < 1);
    show('magnet', w.magnetT / P.magnet.time, w.magnetT > 0, w.magnetT < 1);
    show('decoy', w.decoyT / P.decoy.time, w.decoyT > 0, w.decoyT < 1);
    show('hourglass', w.hourT / P.hourglass.time, w.hourT > 0, w.hourT < 1);
    show('key', 1, !!(ctx.pickups && ctx.pickups.keys > 0), false);
    show('thorns', 1, h.inside === 'thorns', false);
    show('mud', 1, h.inside === 'mud', false);
    // Fills rather than drains: this one is how far under you are.
    show('quicksand', h.sink, h.inside === 'quicksand', h.sink > 0.6);
  }

  // Taking a second one of a kind says its name again.
  ctx.bus.on('powerup', (e) => { if (e && items[e.kind]) announce(e.kind); });

  return { update, reset: noop, root };
}
