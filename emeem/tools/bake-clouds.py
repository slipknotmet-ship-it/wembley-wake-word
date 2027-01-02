#!/usr/bin/env python3
"""
tools/bake-clouds.py public/assets/cloud.webp [--size 1] [--only 0,3] [--look DIR]

The one picture the bank of cloud over the falls is made of (public/assets/cloud.webp).

Nothing in it was photographed or downloaded: it is all worked out here, and comes out
the same every time. Each piece is a real volume of cloud, a few hundred slices deep:
a heap of soft shapes whose skin is pushed out in billows, those billows in smaller
billows, and so on down to the size of a hand (cellular noise, five sizes of it, bent by
a smooth one so that no cell stays round). Light is then sent THROUGH it, slice by slice,
and what reaches the eye is added up along the way.

What is kept of a piece is not a picture of it but how it answers light:
   sun    lit by the sun of the game, which stands high behind your left shoulder
   other  lit by the same sun from the other side, for the piece turned left for right
   sky    lit by the open sky over it: dark in the folds and underneath
   thick  how much cloud there is from front to back, so that an edge can be worn away

One grey page of 4096 x 2048, the four of them as quarters, and the same at half the size
(OUT_s.webp) for phones. Needs numpy and Pillow, and about ten minutes of one core.
--size 0.5 is quick and good enough to look at.
"""
import argparse
import io
import os
import sys
import time
import numpy as np
from PIL import Image

F = np.float32
ATLAS = (2048, 1024)
# x, y, w, h on the atlas; what it is; seed
PIECES = [
    dict(at=(0, 0, 704, 560), kind='heap', seed=11, big=[(0.42, 0.16, 0.26), (0.66, 0.15, 0.20), (0.46, 0.38, 0.21), (0.57, 0.53, 0.14), (0.22, 0.13, 0.15)]),
    dict(at=(704, 0, 704, 560), kind='heap', seed=23, big=[(0.30, 0.16, 0.22), (0.56, 0.17, 0.23), (0.34, 0.40, 0.17), (0.80, 0.13, 0.15), (0.62, 0.33, 0.14), (0.27, 0.55, 0.10)]),
    dict(at=(1408, 0, 640, 560), kind='heap', seed=37, big=[(0.50, 0.18, 0.27), (0.60, 0.42, 0.22), (0.64, 0.64, 0.15), (0.28, 0.22, 0.18), (0.78, 0.22, 0.17)]),
    dict(at=(0, 560, 832, 464), kind='bank', seed=41, big=[(0.18, 0.12, 0.13), (0.38, 0.15, 0.17), (0.60, 0.13, 0.15), (0.80, 0.12, 0.13), (0.43, 0.29, 0.11), (0.68, 0.25, 0.09)]),
    dict(at=(832, 560, 704, 464), kind='bank', seed=59, big=[(0.24, 0.15, 0.17), (0.50, 0.14, 0.18), (0.76, 0.16, 0.16), (0.72, 0.32, 0.12), (0.30, 0.30, 0.10)]),
    dict(at=(1536, 560, 512, 464), kind='wisp', seed=74, big=[]),
]
TO_SUN = np.array([-0.56, 0.68, 0.47])
TO_SUN = TO_SUN / np.linalg.norm(TO_SUN)


def cells(n, c, seed):
    """Distance to the nearest of c*c*c scattered points, in cells; it repeats."""
    r = np.random.default_rng(seed)
    p = r.random((c, c, c, 3)).astype(F)
    g = (np.arange(n, dtype=F) + 0.5) * c / n
    best = np.full((n, n, n), 9, F)
    i = np.floor(g).astype(int); f = g - i
    for dz in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                q = p[np.ix_((i + dz) % c, (i + dy) % c, (i + dx) % c)]
                d = (q[..., 0] + dx - f[None, None, :])**2 + (q[..., 1] + dy - f[None, :, None])**2 + (q[..., 2] + dz - f[:, None, None])**2
                np.minimum(best, d, out=best)
    return best          # squared: a round top and a sharp crease


def smooth3(n, c, seed):
    """Soft noise that repeats, mean 0, about -1..1."""
    r = np.random.default_rng(seed)
    w = np.fft.rfftn(r.standard_normal((n, n, n)))
    k = np.fft.fftfreq(n) * n; kz = np.fft.rfftfreq(n) * n
    q = np.sqrt(k[:, None, None]**2 + k[None, :, None]**2 + kz[None, None, :]**2)
    f = np.fft.irfftn(w * np.exp(-((q - c) / (c * 0.55))**2), (n, n, n), axes=(0, 1, 2))
    return (f / f.std() / 2).astype(F)


class Tex:
    def __init__(self, a): self.n = a.shape[0]; self.a = a.ravel()

    def at(self, x, y, z):
        n = self.n
        X = x * n; Y = y * n; Z = z * n
        i = np.floor(X).astype(np.int32); j = np.floor(Y).astype(np.int32); k = np.floor(Z).astype(np.int32)
        u = X - i; v = Y - j; w = Z - k
        i %= n; j %= n; k %= n
        i1 = i + 1; i1[i1 == n] = 0
        j1 = j + 1; j1[j1 == n] = 0
        k1 = k + 1; k1[k1 == n] = 0
        j *= n; j1 *= n; k *= n * n; k1 *= n * n
        a = self.a; t = a.take
        p = t(k + j + i) * (1 - u) + t(k + j + i1) * u
        q = t(k + j1 + i) * (1 - u) + t(k + j1 + i1) * u
        r = t(k1 + j + i) * (1 - u) + t(k1 + j + i1) * u
        s = t(k1 + j1 + i) * (1 - u) + t(k1 + j1 + i1) * u
        return (p * (1 - v) + q * v) * (1 - w) + (r * (1 - v) + s * v) * w


def shift(a, dx, dy):
    """a as it is seen from (dx, dy) dots further on; nothing comes in from outside."""
    ix = int(np.floor(dx)); iy = int(np.floor(dy)); u = F(dx - ix); v = F(dy - iy)
    H, W = a.shape
    b = np.zeros((H + 1, W + 1), F)
    # b[y, x] = a[y + iy, x + ix]
    y0 = max(0, -iy); y1 = min(H + 1, H - iy); x0 = max(0, -ix); x1 = min(W + 1, W - ix)
    if y1 > y0 and x1 > x0: b[y0:y1, x0:x1] = a[y0 + iy:y1 + iy, x0 + ix:x1 + ix]
    c = b[:, :-1] * (1 - u) + b[:, 1:] * u
    return c[:-1] * (1 - v) + c[1:] * v


def blur(a):
    """A dot each way: light does not know the last grain of it."""
    b = a.copy(); b[:, 1:-1] = (a[:, :-2] + a[:, 2:]) * 0.25 + a[:, 1:-1] * 0.5
    c = b.copy(); c[1:-1] = (b[:-2] + b[2:]) * 0.25 + b[1:-1] * 0.5
    return c


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def through(tau):
    """What is left of light after so much cloud. It is scattered on rather than eaten, so some gets far."""
    return 0.62 * np.exp(-tau) + 0.26 * np.exp(-0.22 * tau) + 0.12 * np.exp(-0.05 * tau)


def heap(piece, w, h):
    """
    A cumulus grows out of itself: on every dome sit smaller ones, and on those smaller ones again,
    more of them on top, where it is growing, than down the sides. Gives how far inside a point is,
    on a grid a quarter as fine as the picture.
    """
    r = np.random.default_rng(piece['seed'])
    puffs = [(x, y, 0.0 + (r.random() - 0.5) * 0.10, q, q * 0.92, q * 0.85) for x, y, q in piece['big']]
    last = puffs
    for n, lo, hi in ((11, 0.34, 0.60), (8, 0.30, 0.58)):
        made = []
        for cx, cy, cz, rx, ry, rz in last:
            for _ in range(n):
                v = r.standard_normal(3); v[1] = v[1] * 0.8 + 0.55; v[2] = abs(v[2]) * 0.9; v /= np.linalg.norm(v)
                q = ry * (lo + (hi - lo) * r.random()**1.4) * (0.86 + 0.22 * v[1])
                if q < 0.010: continue
                sink = 0.25 + 0.30 * r.random()
                made.append((cx + v[0] * (rx - q * sink), cy + v[1] * (ry - q * sink), cz + v[2] * (rz - q * sink), q * (0.9 + 0.35 * r.random()), q * (0.82 + 0.25 * r.random()), q))
        puffs = puffs + made; last = made
    p = np.array(puffs, F)
    # Whatever came out: into its tile, with air all round it.
    top = h / w
    x0, x1 = (p[:, 0] - p[:, 3]).min(), (p[:, 0] + p[:, 3]).max(); y1 = (p[:, 1] + p[:, 4]).max()
    k = min(0.90 / (x1 - x0), (top - 0.055) / y1)
    p[:, 0] = (p[:, 0] - (x0 + x1) / 2) * k + 0.5; p[:, 1] *= k; p[:, 2] *= k; p[:, 3:] *= k
    G = 4
    gx = ((np.arange(w // G + 2, dtype=F)) * G) / w; gy = ((np.arange(h // G + 2, dtype=F)) * G) / w
    gz = np.arange(-0.16, 0.42, G / w, dtype=F)
    d = np.zeros((len(gz), len(gy), len(gx)), F); soft = F(0.010)
    for cx, cy, cz, rx, ry, rz in p:
        m = min(rx, ry, rz); far = 0.09
        ix = np.flatnonzero(np.abs(gx - cx) < rx + far); iy = np.flatnonzero(np.abs(gy - cy) < ry + far); iz = np.flatnonzero(np.abs(gz - cz) < rz + far)
        if not (len(ix) and len(iy) and len(iz)): continue
        cut = np.s_[iz[0]:iz[-1] + 1, iy[0]:iy[-1] + 1, ix[0]:ix[-1] + 1]
        q = np.sqrt(((gx[ix] - cx) / rx)[None, None, :]**2 + ((gy[iy] - cy) / ry)[None, :, None]**2 + ((gz[iz] - cz) / rz)[:, None, None]**2)
        d[cut] += np.exp(np.minimum((1 - q) * m / soft, 40))
    return soft * np.log(np.maximum(d, 1e-6)), gz, G


def grow(piece, size, N):
    """One piece: its four answers to light, h x w each, top row first."""
    _, _, w, h = piece['at']
    w = int(round(w * size)); h = int(round(h * size))
    seed = piece['seed']; r = np.random.default_rng(seed + 1000); kind = piece['kind']
    off = r.random((9, 3)) * 7
    X, Y = np.meshgrid((np.arange(w, dtype=F) + 0.5) / w, (h - np.arange(h, dtype=F) - 0.5) / w)
    top = h / w
    front, back = (0.40, -0.14) if kind != 'wisp' else (0.17, -0.17)
    dot = 1.0 / w; dz = dot * 1.5; D = int(round((front - back) / dz))
    # The light that has come in from the front so far: how much cloud it has met, one for each way it comes.
    ways = [TO_SUN, TO_SUN * [-1, 1, 1]]
    sky = [((0.0, 0.94, 0.34), 1.0), ((0.72, 0.58, 0.38), 0.7), ((-0.72, 0.58, 0.38), 0.7), ((0.0, 0.55, 0.83), 0.8), ((0.88, 0.12, 0.45), 0.35), ((-0.88, 0.12, 0.45), 0.35), ((0.0, 0.1, 1.0), 0.45), ((0.0, -0.45, 0.89), 0.12)]
    ways += [np.array(d) / np.linalg.norm(d) for d, _ in sky]
    weigh = np.array([k for _, k in sky], F); weigh /= weigh.sum()
    tau = [np.zeros((h, w), F) for _ in ways]
    seen = np.zeros((h, w), F)                     # cloud between here and the eye
    sumA = np.zeros((h, w), F); S = [np.zeros((h, w), F) for _ in range(3)]
    sigma = F({'heap': 120, 'bank': 110, 'wisp': 17}[kind])      # optical depth of a whole tile's width of thick cloud
    if kind != 'wisp':
        big, gz, G = heap(piece, w, h)
        up_x = np.clip(X * w / G, 0, big.shape[2] - 1.001); up_y = np.clip(Y * w / G, 0, big.shape[1] - 1.001)
        ix = up_x.astype(np.int32); fx = up_x - ix; iy = up_y.astype(np.int32); fy = up_y - iy
    was = None
    for s in range(D):
        z = front - (s + 0.5) * dz              # from the front to the back
        zz = np.full_like(X, z)
        up = None
        if kind == 'wisp':
            wx, wy, wz = (N['soft'].at(X * 0.9 + off[i, 0], Y * 0.9 + off[i, 1], zz * 0.9 + off[i, 2]) for i in range(3))
            rho = wisps(X, Y, zz, wx, wy, wz, N, off, top)
        else:
            t = np.clip((z - gz[0]) / (gz[1] - gz[0]), 0, len(gz) - 1.001); iz = int(t); f = F(t - iz)
            g = big[iz] * (1 - f) + big[iz + 1] * f
            body = (g[iy, ix] * (1 - fx) + g[iy, ix + 1] * fx) * (1 - fy) + (g[iy + 1, ix] * (1 - fx) + g[iy + 1, ix + 1] * fx) * fy
            e = np.where(body > 0, F(0.2), F(-0.2)) + body
            near = np.abs(body) < 0.075
            if near.any():
                x = X[near]; y = Y[near]; zq = zz[near]; bd = body[near]
                # Bent a little, or a dome would be a ball; but never so far that the small ones are drawn out into hairs.
                wx = N['soft'].at(x * 1.7 + off[0, 0], y * 1.7 + off[0, 1], zq * 1.7 + off[0, 2])
                wy = N['soft'].at(x * 1.7 + off[1, 0], y * 1.7 + off[1, 1], zq * 1.7 + off[1, 2])
                x = x + wx * 0.011; y = y + wy * 0.011; zq = zq + wx * 0.006 - wy * 0.006
                # Here it boils and there it is smooth: the same grain all over is what a sponge has.
                lively = np.clip(0.95 + 0.55 * N['soft'].at(x * 1.3 + off[7, 0], y * 1.3 + off[7, 1], zq * 1.3 + off[7, 2]), 0.35, 1.5)
                up = np.zeros_like(x); f = 7.3; amp = 0.0225
                for o in range(5):
                    if f > 0.45 / dot: break
                    T = N['cellA'] if o % 2 == 0 else N['cellB']
                    c = T.at(x * f / 6 + off[3, 0] + o * 0.37, y * f / 6 + off[3, 1] + o * 0.71, zq * f / 6 + off[3, 2] + o * 0.13)
                    up += amp * (0.60 - np.minimum(c * 1.35, 1.25))
                    f *= 2.13; amp *= 0.46
                fray = N['soft'].at(x * 6 + off[4, 0], y * 6 + off[4, 1], zq * 6 + off[4, 2]) * 0.8 + N['soft'].at(x * 12 + off[5, 0], y * 12 + off[5, 1], zq * 12 + off[5, 2]) * 0.2
                # Crisp on top, where it is growing; low down and on the lee side it is going to pieces.
                old = ss(0.34, 0.03, y) + 0.5 * ss(0.45, 1.0, x)
                e[near] = bd + up * lively + fray * (0.002 + 0.016 * old)
                soft = (0.0050 + 0.030 * old)
                den = np.clip(e[near] / soft, 0, 1)
            rho = np.clip(e * 60, 0, 1)
            if near.any(): rho[near] = den * den * (3 - 2 * den)
            # Flat hazy feet with no line under them.
            low = N['soft'].at(X * 2.2 + off[6, 0], Y * 2.2 + off[6, 1], zz * 2.2 + off[6, 2]) * 0.035
            rho *= ss(0.015, 0.17, Y + low) * ss(0.0, 0.02, Y)
            rim = 0.03
            rho *= ss(0.004, rim, X) * ss(0.004, rim, 1 - X) * ss(0.006, rim, top - Y)
        d = rho * sigma * F(dz)
        a = np.exp(-seen) * (1 - np.exp(-d))
        if a.max() > 1e-4:
            # Which way the skin faces here. Light wanders about in a cloud and comes out where it went in: so a
            # slope turned to the sun is bright, and one turned away is not, although both are white.
            if kind != 'wisp':
                ex = np.zeros_like(e); ey = np.zeros_like(e)
                ex[:, 1:-1] = e[:, 2:] - e[:, :-2]; ey[1:-1] = e[2:] - e[:-2]
                ez = (e - was) * F(2 * dot / dz) if was is not None else np.full_like(e, 0.01)
                for _ in range(max(1, round(4 * size * size))): ex, ey, ez = blur(ex), blur(ey), blur(ez)
                l = np.sqrt(ex * ex + ey * ey + ez * ez) + 1e-5
                nx, ny, nz = -ex / l, ey / l, ez / l
                face = [0.24 + 0.76 * np.clip((nx * v[0] + ny * v[1] + nz * v[2]) * 0.72 + 0.28, 0, 1) for v in ways[:2]]
                openly = 0.55 + 0.45 * np.clip(ny * 0.5 + 0.5 + nz * 0.15, 0, 1)
            else: face = [F(0.62), F(0.62)]; openly = F(0.85)
            for i in range(2): S[i] += a * through(tau[i] + d * 0.5) * face[i]
            u = np.zeros_like(X)
            for i, kk in enumerate(weigh): u += kk * (0.72 * np.exp(-0.50 * tau[2 + i]) + 0.28 * np.exp(-0.08 * tau[2 + i]))
            S[2] += a * u * openly
            sumA += a
        if kind != 'wisp': was = e
        seen += d
        for i, v in enumerate(ways):
            step = dz / v[2]
            # Going one slice back, the light that gets there was this much nearer the sun one slice ago.
            tau[i] = shift(tau[i] + rho * sigma * F(step), v[0] * step / dot, -v[1] * step / dot)
    return [s / np.maximum(sumA, 1e-5) for s in S], seen, sumA


def wisps(X, Y, Z, wx, wy, wz, N, off, top):
    """What the wind has pulled off: a low torn rag of it, its top in tufts, drawn out to the lee. No ring and no curl."""
    x = X + wx * 0.02; y = Y + wy * 0.02 - 0.06 * (X - 0.5); z = Z + wz * 0.05
    v = np.zeros_like(X); f = 1.0; amp = 0.5; bend = np.zeros_like(X)
    for o in range(5):
        n = N['soft'].at(x * 1.1 * f + off[3 + o % 4, 0] + bend * 0.03, y * 2.3 * f + off[3 + o % 4, 1], z * 2.0 * f + off[3 + o % 4, 2])
        v += n * amp; bend = n; f *= 2.05; amp *= 0.56
    # Thick and blunt where the wind comes from, and thin where it goes.
    r = np.sqrt(((X - 0.46) / np.where(X < 0.46, 0.40, 0.50))**2 + ((Y - top * 0.42) / (top * 0.40 * (1.0 - 0.35 * X)))**2)
    edge = ss(0.0, 0.10, X) * ss(0.0, 0.10, 1 - X) * ss(0.0, 0.08, Y) * ss(0.0, 0.08, top - Y)
    return ss(-0.10, 0.95, v + 0.62 - 1.05 * r) * edge


def spread(a, k):
    """Carry what is known out over what is not, or a smaller copy of the picture has a dark rim."""
    lo = [(a * k, k)]
    while min(lo[-1][0].shape) > 2:
        p, q = lo[-1]
        H, W = (p.shape[0] + 1) // 2 * 2, (p.shape[1] + 1) // 2 * 2
        pad = ((0, H - p.shape[0]), (0, W - p.shape[1]))
        p = np.pad(p, pad); q = np.pad(q, pad)
        lo.append(tuple(t.reshape(H // 2, 2, W // 2, 2).mean((1, 3)) for t in (p, q)))
    p, q = lo[-1]; v = p / np.maximum(q, 1e-9)
    for p, q in reversed(lo[:-1]):
        H, W = p.shape
        up = np.asarray(Image.fromarray(v).resize((((W + 1) // 2) * 2, ((H + 1) // 2) * 2), Image.BILINEAR))[:H, :W]
        m = np.clip(q * 6, 0, 1); v = np.where(q > 1e-6, p / np.maximum(q, 1e-9), up) * m + up * (1 - m)
    return v


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out'); ap.add_argument('--size', type=float, default=1.0); ap.add_argument('--only', default=''); ap.add_argument('--look', default=''); ap.add_argument('--quality', type=int, default=72)
    ap.add_argument('--keep', default='')
    o = ap.parse_args()
    t0 = time.time()
    N = {'cellA': Tex(cells(96, 6, 5)), 'cellB': Tex(cells(96, 6, 6)), 'soft': Tex(smooth3(64, 2.6, 7))}
    print(f'noise {time.time() - t0:.0f} s', flush=True)
    W, H = int(ATLAS[0] * o.size), int(ATLAS[1] * o.size)
    page = np.zeros((4, H, W), F)
    only = [int(i) for i in o.only.split(',')] if o.only else range(len(PIECES))
    for i in only:
        p = PIECES[i]; t = time.time()
        kept = f'{o.keep}/{i}-{o.size}.npz' if o.keep else ''
        if kept and os.path.exists(kept): d = np.load(kept); lit = list(d['lit']); tau = d['tau']
        else:
            lit, tau, a = grow(p, o.size, N)
            lit = [spread(s, np.minimum(a, 1)) for s in lit]
            if kept: np.savez(kept, lit=np.array(lit), tau=tau)
        x, y = [int(round(v * o.size)) for v in p['at'][:2]]
        h = min(tau.shape[0], H - y); w = min(tau.shape[1], W - x); tau = tau[:h, :w]; lit = [s[:h, :w] for s in lit]
        page[0:3, y:y + h, x:x + w] = lit
        page[3, y:y + h, x:x + w] = tau
        print(f'{i} {p["kind"]} {w}x{h}: {time.time() - t:.0f} s, sun {np.percentile(lit[0][tau > 1], [2, 50, 98]).round(3) if (tau > 1).any() else "-"}, sky {np.percentile(lit[2][tau > 1], [2, 50, 98]).round(3) if (tau > 1).any() else "-"}, tau {tau.max():.1f}', flush=True)
    # Into bytes, by the root, so that the dark has as many steps as the light. The shader takes them as they are:
    # what 1 stands for there is said in entities/fallsClouds.js, by the hour (light()).
    SUN_MAX, SKY_MAX = 0.62, 0.95
    g = np.stack([np.sqrt(np.clip(page[0] / SUN_MAX, 0, 1)), np.sqrt(np.clip(page[1] / SUN_MAX, 0, 1)), np.sqrt(np.clip(page[2] / SKY_MAX, 0, 1)), 1 - np.exp(-page[3] / 2.5)])
    if o.look: look(g, o.look)
    for i in only:
        x, y, w, h = [int(round(v * o.size)) for v in PIECES[i]['at']]
        print(f'  {outline(g[3][y:y + h, x:x + w])},')
    sheet = np.vstack([np.hstack([g[0], g[1]]), np.hstack([g[2], g[3]])])
    img = Image.fromarray((sheet * 255 + 0.5).astype(np.uint8))
    # And half as large again, for a phone that cannot hold this one.
    for name, page, q in ((o.out, img, o.quality), (o.out.replace('.webp', '_s.webp'), img.resize((img.width // 2, img.height // 2), Image.BOX), o.quality + 6)):
        page.convert('RGB').save(name, 'WEBP', quality=q, method=6)
        print(f'{name}: {os.path.getsize(name)} bytes, {time.time() - t0:.0f} s')


def outline(t):
    """
    A card with its corners cut off: nobody should pay for the empty sky round a cloud. Nine straight
    cuts round what there is, and a little air for it to move in. This is what OUTLINE in
    src/entities/fallsClouds.js is, so copy it there when a piece has changed its shape.
    """
    h, w = t.shape
    y, x = np.nonzero(t > 0.03)
    x = (x + 0.5) / w; y = 1 - (y + 0.5) / h
    lines = []
    for deg in (0, 30, 55, 80, 100, 125, 150, 180, 270):
        n = np.array([np.cos(np.radians(deg)), np.sin(np.radians(deg))])
        lines.append((n, min((x * n[0] + y * n[1]).max() + 0.022, n.clip(0).sum())))
    out = []
    for i, (n, d) in enumerate(lines):
        m, e = lines[i - 1]
        q = np.linalg.solve(np.array([m, n]), np.array([e, d]))
        out.append([round(float(v), 3) for v in np.clip(q, 0, 1)])
    return out


def look(g, where):
    """What it would look like at noon, over a blue sky. For the eye only."""
    a = 1 - (1 - g[3])**2.5
    sun = (g[0]**2)[..., None] * np.array([0.60, 0.53, 0.44]); sky = (g[2]**2)[..., None] * np.array([0.42, 0.49, 0.60]) + np.array([0.14, 0.17, 0.21])
    back = np.array([0.40, 0.58, 0.78])
    c = np.clip((sun + sky) * a[..., None] + back * (1 - a[..., None]), 0, 1)
    Image.fromarray((c * 255).astype(np.uint8)).save(os.path.join(where, 'look.png'))
    Image.fromarray((g[0] * 255).astype(np.uint8)).save(os.path.join(where, 'sun.png'))
    Image.fromarray((g[2] * 255).astype(np.uint8)).save(os.path.join(where, 'sky.png'))
    Image.fromarray((g[3] * 255).astype(np.uint8)).save(os.path.join(where, 'thick.png'))


if __name__ == '__main__':
    main()
