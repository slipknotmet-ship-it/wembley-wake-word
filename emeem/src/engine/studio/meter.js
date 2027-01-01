/**
 * engine/studio/meter.js - what it costs, and what it looks like.
 *
 *   F   a small box of numbers, on and off
 *   G   this picture as a file, and the same numbers beside it
 *
 * For whoever looks after the game and for whoever has the computer we do not:
 * two files say what a page of describing would not. Fetched when one of the two
 * keys is first pressed, so a page that is never asked never pays for it.
 *
 * NOTHING HERE WAITS FOR THE GRAPHICS CHIP. Asking it how long it took makes it
 * finish first, and the number you get is the number you caused. What is counted
 * is how far apart the frames really come, which is what you see.
 *
 * It is handed all it needs. If it imported quality.js itself, that would become
 * a file of its own, and every phone would have one more to fetch.
 */

/** A frame later than this was not ready in time on a screen of sixty a second. The governor's own number for studio. */
const LATE = 21;
const KEEP = 120;              // frames the average and the worst are taken over
const SPAN = 10000;            // milliseconds the late ones are counted over

const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e4 ? `${Math.round(n / 1000)} k` : String(Math.round(n)));
const two = (n) => String(n).padStart(2, '0');

/** @param {{quality:{level:number, pinned:boolean}, governor:object, names:string[], chip:string}} o  names: what the levels are called */
export function createMeter(ctx, { quality, governor, names, chip }) {
  const { engine, state, world } = ctx;
  const last = new Float32Array(KEEP);
  let at = 0;
  let n = 0;
  let was = 0;
  let wrote = 0;
  let on = false;
  let running = false;
  /** When each late frame of the last seconds was. More than these and the number no longer matters. */
  const late = new Float64Array(600);
  let lateAt = 0;

  const box = document.createElement('pre');
  box.id = 'meter';
  box.style.cssText = 'position:fixed;left:calc(env(safe-area-inset-left,0px) + 12px);top:calc(env(safe-area-inset-top,0px) + 12px);z-index:95;margin:0;'
    + 'padding:10px 13px;border-radius:10px;background:rgba(8,11,15,.78);color:#eef3f6;font:600 13px/1.5 ui-monospace,Menlo,Consolas,monospace;'
    + 'pointer-events:none;white-space:pre;box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)';
  const note = box.cloneNode();
  note.id = 'meter-note';
  note.style.top = 'auto';
  note.style.bottom = '12px';

  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    const ms = now - was;
    was = now;
    if (ms <= 0 || ms > 1000) return;          // the tab was away
    last[at] = ms;
    at = (at + 1) % KEEP;
    n = Math.min(KEEP, n + 1);
    if (ms > LATE) { late[lateAt] = now; lateAt = (lateAt + 1) % late.length; }
    if (on && now - wrote > 250) { wrote = now; box.textContent = lines(now).join('\n'); }
  }
  /** Counting starts with the first key and then goes on: a picture should know the seconds before it. */
  function run() {
    if (running) return;
    running = true;
    was = performance.now();
    requestAnimationFrame(tick);
  }

  function pace(now) {
    let sum = 0;
    let worst = 0;
    let missed = 0;
    for (let i = 0; i < n; i++) { sum += last[i]; if (last[i] > worst) worst = last[i]; }
    for (let i = 0; i < late.length; i++) if (late[i] > now - SPAN && late[i] > 0) missed++;
    const mean = n ? sum / n : 0;
    return { mean, worst, missed };
  }

  function lines(now) {
    const p = pace(now);
    const c = engine.renderer.domElement;
    const post = engine.lens.post;
    const w = post ? post.width : c.width;
    const h = post ? post.height : c.height;
    const g = engine.gpu;
    const began = names[quality.level];
    const level = names[governor.level];
    return [
      n ? `${(1000 / p.mean).toFixed(0)} frames a second` : 'counting',
      `${p.mean.toFixed(1)} ms a frame, worst ${p.worst.toFixed(1)}`,
      `${p.missed} late in the last ${SPAN / 1000} s`,
      `${level} graphics, step ${governor.step + 1} of ${engine.scaleSteps}${level === began ? '' : ` (began at ${began})`}${quality.pinned ? ', pinned' : ''}`,
      `draws ${w} x ${h} = ${big(w * h)}`,
      `shows ${c.width} x ${c.height} = ${big(c.width * c.height)}`,
      `${g.calls} calls, ${big(g.triangles)} triangles`,
      `screen ${screen.width} x ${screen.height} at ${window.devicePixelRatio}, window ${window.innerWidth} x ${window.innerHeight}`,
      chip || 'the browser does not name the chip',
    ];
  }

  let gone = 0;
  function say(text) {
    note.textContent = text;
    document.body.appendChild(note);
    clearTimeout(gone);
    gone = setTimeout(() => note.remove(), 2600);
  }

  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  }

  return {
    toggle() {
      run();
      on = !on;
      wrote = 0;
      if (on) { box.textContent = lines(performance.now()).join('\n'); document.body.appendChild(box); } else box.remove();
    },
    async picture() {
      run();
      const p = state.player.pos;
      const d = new Date();
      const place = world.biomeNameAt(p.x, p.z);
      const words = [
        ...lines(performance.now()),
        `${place}, ${state.env.time}, ${state.env.weather}, at x ${p.x.toFixed(1)} z ${p.z.toFixed(1)}, ${state.phase}`,
        location.href, d.toString(), navigator.userAgent, '',
      ].join('\n');
      // The canvas is empty again as soon as the browser has shown it, so the
      // picture is drawn once more and taken before anything else can happen.
      engine.render();
      const blob = await new Promise((r) => { engine.renderer.domElement.toBlob(r, 'image/png'); });
      if (!blob) { say('No picture: the browser did not give one'); return; }
      const name = `emeem-${place}-${names[governor.level]}-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
      save(await annotate(blob, words), `${name}.png`);
      save(new Blob([words], { type: 'text/plain' }), `${name}.txt`);
      say(`Saved ${name}.png and .txt`);
    },
  };
}

/**
 * A browser may ask before it lets a page save a second file, and somebody may
 * say no. So the numbers are in the picture as well, where a PNG keeps a comment:
 * a piece of its own behind the header, which is always the first 33 bytes.
 */
async function annotate(blob, words) {
  const png = new Uint8Array(await blob.arrayBuffer());
  const text = new TextEncoder().encode(`Comment\0${words.replace(/[^\x20-\x7e\n]/g, '?')}`);
  const piece = new Uint8Array(text.length + 12);
  const view = new DataView(piece.buffer);
  view.setUint32(0, text.length);
  piece.set([116, 69, 88, 116], 4);            // tEXt
  piece.set(text, 8);
  let crc = -1;
  for (let i = 4; i < text.length + 8; i++) {
    crc ^= piece[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(text.length + 8, (crc ^ -1) >>> 0);
  return new Blob([png.subarray(0, 33), piece, png.subarray(33)], { type: 'image/png' });
}
