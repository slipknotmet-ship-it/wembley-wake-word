/**
 * EMEEM - pause.
 *
 * A call, a notification, another app, or the phone tipped upright all used to
 * leave the hand standing still with nobody steering it and the Protector on
 * its way. Now the run waits, and it comes back with a count of three rather
 * than on the instant, because your thumbs are not on the pad yet.
 *
 * It is not a phase. Everything in the game asks whether the phase is
 * 'playing', and it still is; main.js simply does not step anything while
 * `held` is true.
 */
const CSS = `
.empz{ position:absolute; inset:0; display:grid; place-content:center; justify-items:center; gap:14px; text-align:center;
  background:rgba(6,7,9,.66); color:#ece7de; font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; pointer-events:auto; z-index:30; }
.empz[hidden], .empz-btn[hidden]{ display:none; }
.empz h2{ margin:0; font-size:clamp(34px,11vh,56px); font-weight:300; line-height:1; }
.empz p{ margin:0; font-size:15px; color:rgba(236,231,222,.72); }
.empz-row{ display:flex; gap:10px; margin-top:8px; }
.empz-row button{ -webkit-appearance:none; appearance:none; min-height:52px; padding:0 24px; border-radius:8px; cursor:pointer; touch-action:manipulation;
  font-weight:600; font-size:17px; line-height:1; font-family:inherit; color:#ece7de; background:rgba(255,255,255,.08); border:1px solid rgba(255,255,255,.18); }
.empz-row button.empz-go{ background:#ece7de; color:#15120d; border-color:#ece7de; }
.empz-row button:focus-visible{ outline:2px solid #e0ab62; outline-offset:2px; }
.empz.empz-count{ background:rgba(6,7,9,.22); }
.empz.empz-count h2{ font-size:clamp(70px,28vh,150px); font-weight:600; font-variant-numeric:tabular-nums; text-shadow:0 4px 30px rgba(0,0,0,.6); }
.empz.empz-count p, .empz.empz-count .empz-row{ display:none; }
.empz-btn{ position:absolute; top:calc(var(--safe-t,0px) + 4px); right:calc(var(--safe-r,0px) + 92px); width:46px; height:46px; padding:0;
  -webkit-appearance:none; appearance:none; border:0; background:none; color:#fff; opacity:.72; cursor:pointer; touch-action:manipulation; pointer-events:auto; z-index:12; }
.empz-btn svg{ width:20px; height:20px; display:block; margin:auto; filter:drop-shadow(0 1px 3px rgba(0,0,0,.7)); }
.empz-btn:active{ opacity:1; }
.empz-btn:focus-visible{ outline:2px solid #e0ab62; outline-offset:-6px; border-radius:10px; }
body.cinema .empz-btn{ visibility:hidden; }
/* A cutscene hides everything in front of it, but not this: a frozen waterfall
   with an invisible card over it is a game that has stopped working. */
body.empz-held #ui-root{ opacity:1; }
body.empz-held #skip{ opacity:0; transition:none; }
/* While it counts, your thumbs go straight through it on to the pad. The id is
   there to outrank the page's own "#ui-root > *". */
#ui-root > .empz.empz-count{ pointer-events:none; }
`;

const COUNT = 3;
const BEAT = 650;      // ms for each number

export function createPause(root, ctx) {
  const { state, bus } = ctx;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const make = (tag, cls, parent, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    parent.appendChild(n);
    return n;
  };
  const button = (cls, parent, text, fn) => {
    const b = make('button', cls, parent, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };

  const hold = button('empz-btn', root, '', () => pause());
  hold.setAttribute('aria-label', 'Pause');
  hold.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3h3.4v14H5zM11.6 3H15v14h-3.4z" fill="currentColor"/></svg>';
  hold.hidden = true;

  const card = make('div', 'empz', root);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Paused');
  card.hidden = true;
  const title = make('h2', '', card, 'Paused');
  make('p', '', card, 'He is waiting too.');
  const row = make('div', 'empz-row', card);
  const go = button('empz-go', row, 'Carry on', () => resume());
  button('', row, 'Stop this run', () => {
    clear();
    bus.emit('nav', { to: 'menu' });
  });

  const upright = window.matchMedia ? window.matchMedia('(orientation: portrait) and (pointer: coarse)') : { matches: false };
  const live = () => state.phase === 'playing' || state.phase === 'falling';
  let countFrom = 0;      // when the count began, or 0

  const api = {
    /** True while nothing in the game may move. */
    held: false,
    pause,
    resume,
    /** Every frame, held or not. */
    update(now) {
      const show = live() && !api.held;
      if (hold.hidden === show) hold.hidden = !show;
      if (!api.held) return;
      if (!live()) { clear(); return; }
      if (!countFrom) return;
      const n = COUNT - Math.floor(Math.max(0, now - countFrom) / BEAT);
      if (n <= 0) clear();
      else if (title.textContent !== String(n)) title.textContent = String(n);
    },
  };

  function pause() {
    if (!live()) return;
    api.held = state.held = true;
    document.body.classList.add('empz-held');
    countFrom = 0;
    title.textContent = 'Paused';
    card.classList.remove('empz-count');
    card.hidden = false;
    if (!upright.matches) go.focus({ preventScroll: true });
  }
  function resume() {
    if (!api.held || countFrom || upright.matches) return;
    countFrom = performance.now();
    title.textContent = String(COUNT);
    card.classList.add('empz-count');
  }
  function clear() {
    api.held = state.held = false;
    document.body.classList.remove('empz-held');
    // A tap during the count is not a hop when it ends.
    state.input.jumpPressed = false;
    countFrom = 0;
    card.hidden = true;
    card.classList.remove('empz-count');
  }

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pause(); });
  // Going full screen, which happens on the tap that starts a run, can take the
  // focus away for a moment. That is not somebody leaving.
  let begun = -1e9;
  window.addEventListener('blur', () => {
    if (document.visibilityState !== 'hidden' && performance.now() - begun > 1500) pause();
  });
  if (upright.addEventListener) upright.addEventListener('change', () => { if (upright.matches) pause(); });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || (e.code !== 'Escape' && e.code !== 'KeyP')) return;
    if (api.held) resume(); else pause();
  });
  const fresh = () => { begun = performance.now(); clear(); };
  bus.on('start', fresh);
  bus.on('restart', fresh);
  return api;
}
