#!/usr/bin/env python3
"""
tools/bake-falls.py OUT.webp - the one picture the waterfall is made of (public/assets/falls.webp).

Nothing in it was photographed or downloaded: it is all worked out here, and comes
out the same every time. One grey page of 2048 x 1024, which fallsMaps.js takes apart:

  left half       THE FALL: twenty-five million drops let go in an even sheet, pushed about by a
                  field of eddies drawn out the way water is drawn out as it falls. The thin
                  parts lag behind, because the air holds small drops back; so there are
                  arrowheads and ropes with tattered tails, and nobody drew one of them.
  right, above    LACE: bubbles adrift, gathered into lines where the water goes down and torn
                  by eddies. And CHURN: heaps upon heaps of white water, creased where they meet.
  right, below    SPRAY: two jets, a fan, a puff, and four clots of thrown water going to pieces.

Takes about a minute. Needs numpy and Pillow.
"""
import io
import sys
import numpy as np
from PIL import Image


def freqs(n):
    k = np.fft.fftfreq(n) * n
    return np.meshgrid(k, k, indexing='xy')      # kx, ky


def field(n, fn, seed):
    r = np.random.default_rng(seed)
    kx, ky = freqs(n)
    w = np.fft.fft2(r.standard_normal((n, n))) * fn(kx, ky)
    f = np.fft.ifft2(w).real
    return ((f - f.mean()) / f.std()).astype(np.float32)


def blur(a, sx, sy):
    n = a.shape[0]; kx, ky = freqs(n)
    return np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * np.pi**2 * ((kx * sx)**2 + (ky * sy)**2))).real.astype(np.float32)


def level(a):
    o = np.argsort(a, axis=None); r = np.empty(a.size, np.float32); r[o] = np.linspace(0, 1, a.size); return r.reshape(a.shape)


def sample(f, x, y):
    n = f.shape[0]; X = x * n; Y = y * n
    i = np.floor(X).astype(np.int32); j = np.floor(Y).astype(np.int32); u = X - i; v = Y - j
    i &= n - 1; j &= n - 1; i1 = (i + 1) & (n - 1); j1 = (j + 1) & (n - 1)
    return (f[j, i] * (1 - u) + f[j, i1] * u) * (1 - v) + (f[j1, i] * (1 - u) + f[j1, i1] * u) * v


def deposit(x, y, w, n):
    x = x.ravel(); y = y.ravel(); w = w.ravel(); X = (x % 1) * n; Y = (y % 1) * n
    i = np.floor(X).astype(np.int64); j = np.floor(Y).astype(np.int64); u = (X - i).astype(np.float32); v = (Y - j).astype(np.float32)
    i %= n; j %= n
    out = np.zeros(n * n, np.float64)
    for di, wu in ((0, 1 - u), (1, u)):
        for dj, wv in ((0, 1 - v), (1, v)):
            out += np.bincount(((j + dj) % n) * n + (i + di) % n, weights=(w * wu * wv), minlength=n * n)
    return out.reshape(n, n).astype(np.float32)


def fall(n=1024, seed=3, per=2):
    m = 1024
    # velocity potentials: ropes (long in tau), clumps, tatters
    def band(k0, kw, ax, ay, p):       # ax, ay stretch
        return lambda kx, ky: (lambda k: np.where(k > 0.5, np.exp(-(np.log(np.maximum(k, .5) / k0) / kw)**2) / np.maximum(k, 1)**p, 0))(np.hypot(kx * ax, ky * ay))
    comps = [(field(m, band(7, .55, 1, 2.6, 0), seed), .020), (field(m, band(15, .5, 1, 1.9, 0), seed + 1), .0105), (field(m, band(34, .5, 1, 1.5, 0), seed + 2), .0046), (field(m, band(80, .5, 1, 1.3, 0), seed + 3), .0019)]
    ux = np.zeros((m, m), np.float32); uy = ux.copy()
    for f, a in comps:
        gx = (np.roll(f, -1, 1) - np.roll(f, 1, 1)); gy = (np.roll(f, -1, 0) - np.roll(f, 1, 0))
        s = np.sqrt((gx**2).mean()); ux += -gx / s * a; uy += -gy / s * a * 1.25
    thick0 = np.exp(.55 * field(m, band(5, .7, 1, 3, 0), seed + 9) + .35 * field(m, band(19, .6, 1, 3.5, 0), seed + 10))
    # how bunched each bit will be: divergence of the displacement
    div = (np.roll(ux, -1, 1) - np.roll(ux, 1, 1)) + (np.roll(uy, -1, 0) - np.roll(uy, 1, 0))
    shield = level(-blur(div, .004, .006) * 1.0 + .0)          # 1 in the middle of clumps
    acc = np.zeros((n, n), np.float32); mist = acc.copy()
    g = np.arange(n * 2, dtype=np.float32) / (n * 2)
    for k in range(per):
        q0 = np.random.default_rng(100 + k + seed)
        for rows in np.array_split(np.arange(n * 2), 8):
            X, Y = np.meshgrid(g, g[rows]); X = X + q0.random(X.shape, dtype=np.float32) / (n * 2); Y = Y + q0.random(X.shape, dtype=np.float32) / (n * 2)
            dx = sample(ux, X, Y); dy = sample(uy, X, Y); sh = sample(shield, X, Y); th = sample(thick0, X, Y)
            # small drops hang back: the air holds them, and there are more of them where the water is thin
            e = np.maximum(-np.log(q0.random(X.shape, dtype=np.float32) + 1e-6), 0)
            lag = e**1.5 * (.006 + .085 * (1 - sh)**1.6)
            wob = q0.standard_normal(X.shape, dtype=np.float32) * (.0006 + .03 * lag)
            x = X + dx + wob; y = Y + dy + lag
            acc += deposit(x, y, th, n)
    acc /= acc.mean()
    return acc, shield


def band(k0, kw):
    return lambda kx, ky: (lambda k: np.where(k > .5, np.exp(-(np.log(np.maximum(k, .5) / k0) / kw)**2), 0))(np.hypot(kx, ky))


def grad(f):
    return (np.roll(f, -1, 1) - np.roll(f, 1, 1)), (np.roll(f, -1, 0) - np.roll(f, 1, 0))


def lace(n=512, m=512, seed=50, per=6):
    """Bubbles adrift: gathered into lines where the water goes down, swept out where it comes up, and torn by eddies."""
    u = np.zeros((m, m), np.float32); v = u.copy()
    for k0, conv, turn, s in ((5, .020, .030, 0), (11, .016, .016, 1), (24, .0085, .007, 2), (52, .0042, .003, 3)):
        gx, gy = grad(field(m, band(k0, .45), seed + s)); q = np.sqrt((gx**2).mean()); u += gx / q * conv; v += gy / q * conv
        gx, gy = grad(field(m, band(k0, .45), seed + 20 + s)); q = np.sqrt((gx**2).mean()); u += gy / q * turn; v -= gx / q * turn
    dens = np.exp(.5 * field(m, band(6, .6), seed + 40))
    a = np.zeros((n, n), np.float32); g = np.arange(n * 2, dtype=np.float32) / (n * 2)
    STEPS = 7
    for k in range(per):
        r = np.random.default_rng(seed + k)
        X, Y = np.meshgrid(g, g); X = (X + r.random(X.shape, dtype=np.float32) / (n * 2)).ravel(); Y = Y.ravel() + r.random(Y.size, dtype=np.float32) / (n * 2)
        w = sample(dens, X, Y); big = r.random(X.size, dtype=np.float32)
        for s in range(STEPS):
            X, Y = X + sample(u, X, Y) * (1.35 / STEPS), Y + sample(v, X, Y) * (1.35 / STEPS)
        jit = .0007 + .012 * np.maximum(big - .72, 0)
        X = X + r.standard_normal(X.size, dtype=np.float32) * jit; Y = Y + r.standard_normal(X.size, dtype=np.float32) * jit
        a += deposit(X, Y, w, n)
    a /= a.mean()
    s = blur(a, .0011, .0011)
    return level(np.log1p(s * 2) + .35 * np.log1p(blur(a, .008, .008) * 2)), a


def heaps(n, cells, seed, X, Y):
    """Round heaps of every size, each as high as it is wide, the nearest one on top."""
    r = np.random.default_rng(seed); px = r.random((cells, cells), dtype=np.float32); py = r.random((cells, cells), dtype=np.float32); pr = .45 + .75 * r.random((cells, cells), dtype=np.float32)**1.5
    U = X * cells; V = Y * cells; cx = np.floor(U).astype(np.int32); cy = np.floor(V).astype(np.int32)
    h = np.zeros(X.shape, np.float32)
    for j in range(-1, 2):
        for i in range(-1, 2):
            a = (cx + i) % cells; b = (cy + j) % cells
            d2 = (cx + i + px[b, a] - U)**2 + (cy + j + py[b, a] - V)**2; R = pr[b, a]
            h = np.maximum(h, R * np.sqrt(np.maximum(1 - d2 / (R * R), 0)) )
    return h


def churn(n=512, seed=80):
    g = (np.arange(n, dtype=np.float32) + .5) / n; X, Y = np.meshgrid(g, g)
    W = [field(n, band(k, .5), seed + s) for s, k in enumerate((4, 4, 11, 11, 30, 30))]
    x = X + .012 * W[0] + .0032 * W[2]; y = Y + .012 * W[1] + .0032 * W[3]; x2 = x + .0011 * W[4]; y2 = y + .0011 * W[5]
    a = heaps(n, 6, seed + 20, x, y); b = heaps(n, 14, seed + 21, x, y); c = heaps(n, 31, seed + 22, x2, y2); d = heaps(n, 66, seed + 23, x2, y2); e = heaps(n, 120, seed + 24, x2, y2)
    big = field(n, band(3, .6), seed + 30)
    # Each heap is creased by smaller ones, and where the creases run together they show as a dark net.
    w = [field(n, band(k, .5), seed + 40 + i) for i, k in enumerate((7, 7, 20, 20))]
    px = X + .020 * w[0] + .007 * w[2]; py = Y + .020 * w[1] + .007 * w[3]
    def crease(k, sd): return np.minimum(np.abs(sample(field(n, band(k, .38), seed + sd), px - .5 / n, py - .5 / n)) * 1.5, 1)**.7
    r1, r2, r3, r4 = crease(7, 60), crease(16, 61), crease(36, 62), crease(74, 63)
    h = .13 * big + a * .50 + b * .34 * (.5 + .7 * a) + c * .24 * (.4 + .8 * b) + d * .16 * (.5 + .7 * c) + e * .10 + .42 * r1 + .34 * r2 * (.5 + .5 * r1) + .22 * r3 * (.4 + .6 * r2) + .13 * r4
    h = blur(h, .0009, .0009); lo, hi = np.percentile(h, [.5, 99.8]); return np.clip((h - lo) / (hi - lo), 0, 1)


def spray(a, kind, seed, n=256):
    r = np.random.default_rng(seed); g = (np.arange(n, dtype=np.float32) + .5) / n; X, Y = np.meshgrid(g * 2 - 1, g)   # Y up from the foot
    X = X * .5
    ox = (r.random() - .5) * .1; dy = Y + .10; R = np.hypot(X - ox, dy); th = np.arctan2(X - ox, dy)
    w = {'jet': .50, 'fan': .95, 'puff': 1.25}[kind]
    f1 = field(n, band(6, .6), seed + 1); f2 = field(n, band(17, .6), seed + 2)
    u = th / w
    # how far each finger of it has got
    line = np.linspace(-1.6, 1.6, 512); rr = np.random.default_rng(seed + 5)
    reach = np.zeros(512); 
    for q, amp in ((4, .22), (9, .17), (21, .12), (47, .05)): 
        p = rr.random(q + 3); reach += amp * (np.interp(np.linspace(0, q, 512), np.arange(q + 3), p) - .5) * 2
    reach = np.interp(u, line, reach)
    top = {'jet': .86, 'fan': .74, 'puff': .78}[kind] * np.cos(np.clip(u, -1.5, 1.5) * {'jet': 1.2, 'fan': 1.0, 'puff': 1.15}[kind]).clip(0, 1)**{'jet': .5, 'fan': .6, 'puff': .5}[kind]
    top = top * (1 + reach * {'jet': .9, 'fan': .8, 'puff': .35}[kind])
    q = R / np.maximum(top, .05)
    # heads outward: the fall's own arrowheads, going away from the middle
    tx = sample(a, (th * .42 + seed * .173) % 1, (1 - R * .78 + .006 * f1 + seed * .291) % 1)
    tx2 = sample(a, (th * .9 + seed * .37) % 1, (1 - R * 1.5 + seed * .11) % 1)
    env = np.clip((1 - q) / .42, 0, 1)**1.1 * np.clip(R / .10, 0, 1)
    thick = np.exp(-q * 1.6) * 2.2 + .45
    d = (tx * .62 + tx2 * .5) * env * thick
    if kind == 'puff': d = d * .35 + np.clip(1 - q * .96, 0, 1)**1.3 * (1.15 + .55 * f1 + .30 * f2).clip(0) * 1.25
    # drops that have left it
    N = {'jet': 420, 'fan': 620, 'puff': 260}[kind]; px = np.zeros((n, n), np.float32)
    ang = rr.normal(0, w * .55, N); rad = np.interp(ang / w, line, np.zeros(512)) + {'jet': .86, 'fan': .76, 'puff': .75}[kind] * np.cos(np.clip(ang / w, -1.3, 1.3)).clip(.2, 1)**.5 * (0.55 + .62 * rr.random(N)**.8); size = .0016 + .0055 * rr.random(N)**4
    for t, e, z in zip(ang, rad, size):
        cx = ox + np.sin(t) * e; cy = np.cos(t) * e - .10; i = int((cx / .5 + 1) * n / 2); j = int(cy * n)
        if not (4 < i < n - 5 and 4 < j < n - 5): continue
        b = slice(j - 4, j + 5), slice(i - 4, i + 5); ax = (X[b] - cx); ay = (Y[b] - cy); al = ax * np.sin(t) + ay * np.cos(t); ac = ax * np.cos(t) - ay * np.sin(t)
        px[b] = np.maximum(px[b], np.exp(-(al / (z * 1.9))**2 - (ac / z)**2) * (.5 + .5 * rr.random()))
    o = 1 - np.exp(-d * 1.15); o = 1 - (1 - o) * (1 - px * .9)
    edge = np.clip(np.minimum(np.minimum(.5 - np.abs(X), 1 - Y), Y + .0) / .07, 0, 1); return (o * edge * edge * (3 - 2 * edge)).astype(np.float32)


def clot(seed, n=256, shape='heap'):
    """Thrown water going to pieces: heavy in the middle, drawn into threads, and the threads into drops."""
    m = 256; r = np.random.default_rng(seed); a = np.zeros((n, n), np.float32)
    gr = lambda f: ((np.roll(f, -1, 1) - np.roll(f, 1, 1)), (np.roll(f, -1, 0) - np.roll(f, 1, 0)))
    for part in range(7):
        u = np.zeros((m, m), np.float32); v = u.copy(); q0 = seed * 7 + part * 31
        for k0, conv, turn, s in ((3, .012, .055, 0), (7, .016, .030, 1), (16, .015, .012, 2), (36, .0095, .005, 3), (70, .0050, .003, 4)):
            gx, gy = gr(field(m, band(k0, .45), q0 + s)); q = np.sqrt((gx**2).mean()); u += gx / q * conv; v += gy / q * conv
            gx, gy = gr(field(m, band(k0, .45), q0 + 20 + s)); q = np.sqrt((gx**2).mean()); u += gy / q * turn; v -= gx / q * turn
        N = 170000; z = r.standard_normal((2, N)).astype(np.float32); sp = [.055, .075, .095, .115, .135, .155, .17][part]
        up = r.random(N, dtype=np.float32)
        if shape == 'heap': X = .5 + z[0] * sp * (1.35 - .55 * up); Y = .16 + np.abs(z[1]) * sp * 1.3 + up * .18
        else: X = .5 + z[0] * sp * (.40 + .40 * up); Y = .12 + up**1.1 * (.36 + .05 * part) + z[1] * sp * .45
        for s in range(6):
            k = (.7 + .13 * part) / 6 * (.55 + 1.5 * np.clip(Y, 0, 1)); X, Y = X + sample(u, X % 1, Y * .6 % 1) * k * .62, Y + sample(v, X % 1, Y * .6 % 1) * k * 1.5
        j = .0009 + .011 * np.maximum(r.random(N, dtype=np.float32) - .82, 0); X = X + r.standard_normal(N, dtype=np.float32) * j; Y = Y + r.standard_normal(N, dtype=np.float32) * j
        ok = (X > .01) & (X < .99) & (Y > .01) & (Y < .99); a += deposit(X[ok], Y[ok], np.full(ok.sum(), [1.2, 1.1, 1.0, .9, .8, .7, .6][part], np.float32), n)
    a /= np.percentile(a, 98.5); g = (np.arange(n, dtype=np.float32) + .5) / n; X, Y = np.meshgrid(g, g)
    o = 1 - np.exp(-blur(a, .0012, .0012) * 3.4); pr = r
    for _ in range(300):
        t = pr.normal(0, .95); d = .22 + .30 * pr.random()**.8; cx, cy = .5 + np.sin(t) * d * .95, .30 + np.cos(t) * d * 1.15; s = .0020 + .0045 * pr.random()**3
        if not (.03 < cx < .97 and .03 < cy < .97): continue
        i, j = int(cx * n), int(cy * n); b = slice(max(j - 5, 0), j + 6), slice(max(i - 5, 0), i + 6); o[b] = np.maximum(o[b], np.exp(-((X[b] - cx)**2 + (Y[b] - cy)**2) / (s * s)) * (.5 + .5 * pr.random()))
    e = np.clip(np.minimum(np.minimum(X, 1 - X), np.minimum(1 - Y, Y + .02)) / .08, 0, 1); return (o * e * e * (3 - 2 * e)).astype(np.float32)


def main(out):
    a, _ = fall(per=6)
    l, _ = lace(per=10)
    c = churn()
    # Thin spray is smooth, thick water keeps its grain.
    s1 = blur(a, .0016, .0026); s0 = blur(a, .0005, .0007); k = np.clip((s1 - .35) / 1.1, 0, 1)
    a = s1 * (1 - k) + s0 * k
    jets = [spray(a, k, s) for k, s in (('jet', 31), ('jet', 47), ('fan', 62), ('puff', 93))]
    clots = [clot(11), clot(23), clot(37, shape='tall'), clot(41, shape='tall')]
    right = np.vstack([np.hstack([l, c]), np.hstack(jets), np.hstack(clots)])
    page = np.hstack([1 - np.exp(-a * .62), right])
    im = Image.fromarray((np.clip(page, 0, 1) * 255 + .5).astype(np.uint8)).convert('RGB')
    b = io.BytesIO()
    im.save(b, 'WEBP', quality=70, method=6)
    open(out, 'wb').write(b.getvalue())
    print(out, len(b.getvalue()), 'bytes')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'falls.webp')
