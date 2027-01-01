"""
tools/people/hair.py  -  locks of hair, grown one at a time.

A lock starts on the scalp, sets off the way it was combed, and is then left to
gravity, to its own curl and to whatever is in the way: the head, the neck, the
shoulders. What goes into the game is a narrow strip of cloth along each one with
strands painted on it, and a great many of them lying over each other are what
makes it hair and not a hat.
"""
import numpy as np
from .mesh import unit, ss, nearest


class Head:
    """Something solid for hair to lie on, asked about a point at a time."""
    def __init__(self, P, N): self.P, self.N = P, N

    def down(self, X):
        """The way in toward it."""
        return -unit(self.N[nearest(X, self.P, 4)[1]].sum(1))

    def out(self, X, gap):
        D, I = nearest(X, self.P, 4 if len(self.P) <= 4000 else 1); w = np.exp(-(D - D[:, :1]) / 0.006); w /= w.sum(1, keepdims=True)
        c, n = (self.P[I] * w[..., None]).sum(1), unit((self.N[I] * w[..., None]).sum(1)); h = ((X - c) * n).sum(1)
        return X + n * np.maximum(gap - h, 0)[:, None], n, h


def grow(head, roots, normals, combed, length, rng, step=0.014, gap=0.006, fall=0.25, stiff=0.80, wave=0.0, pitch=0.12, phase=None, lift=0.0, pull=None):
    """Every lock at once, a step at a time. Returns (locks, points, 3) and the outward direction at each point."""
    n = len(roots); length = np.broadcast_to(length, n); gap = np.broadcast_to(gap, n).astype(float); m = int(np.ceil(length.max() / step)) + 1; X = roots + normals * gap[:, None] * 0.5; d = unit(combed + normals * lift); L = [X.copy()]; O = [normals.copy()]
    if phase is None: phase = rng.random(n) * 6.28
    down = np.array([0, -1.0, 0]); far = np.zeros(n)
    for i in range(1, m):
        g = np.minimum(1, fall * (1 + i * step / 0.10)); d = unit(d * stiff + down * np.reshape(g, (-1, 1)) * (1 - stiff) + (0 if pull is None else pull(X, i * step)))
        Y = X + d * step; Y, nn, h = head.out(Y, gap); d = unit(Y - X); X = X + d * step; L.append(X.copy()); O.append(np.where((h < 0.03)[:, None], nn, unit(O[-1] * 0.8 + unit(nn) * 0.2)))
    L, O = np.stack(L, 1), np.stack(O, 1); s = np.arange(m) * step
    if wave:
        # The curl comes in below the crown, where the weight of it lets go.
        t = np.gradient(L, axis=1); side = unit(np.cross(t, O)); k = ss(0.05, 0.16, s)[None] * wave; a = phase[:, None] + 2 * np.pi * s[None] / pitch
        L = L + side * (k * np.sin(a))[..., None] + O * (k * 0.55 * np.cos(a))[..., None]
        sh = L.shape; flat, _, _ = head.out(L.reshape(-1, 3), np.repeat(gap, m)); L = flat.reshape(sh)
    return L, O, s


def through(C, n):
    """A smooth line through each lock's own few places, (locks, places, 3), as n even steps."""
    m = C.shape[1]; d = np.sqrt(np.linalg.norm(np.diff(C, axis=1), axis=2)) + 1e-6; k = np.concatenate([np.zeros((len(C), 1)), np.cumsum(d, 1)], 1); E = np.concatenate([2 * C[:, :1] - C[:, 1:2], C, 2 * C[:, -1:] - C[:, -2:-1]], 1); K = np.concatenate([-d[:, :1], k, k[:, -1:] + d[:, -1:]], 1); fine = 24; out = []
    for i in range(m - 1):
        p = [E[:, i + j] for j in range(4)]; t = [K[:, i + j, None] for j in range(4)]; u = np.linspace(0, 1, fine, endpoint=i == m - 2)[None, :, None]; x = t[1][:, None] * (1 - u) + t[2][:, None] * u; f = lambda a, b, ta, tb: (a * (tb - x) + b * (x - ta)) / (tb - ta); q = [v[:, None] for v in p]; w = [v[:, None] for v in t]
        a1, a2, a3 = f(q[0], q[1], w[0], w[1]), f(q[1], q[2], w[1], w[2]), f(q[2], q[3], w[2], w[3]); out.append(f(f(a1, a2, w[0], w[2]), f(a2, a3, w[1], w[3]), w[1], w[2]))
    L = np.concatenate(out, 1); s = np.concatenate([np.zeros((len(C), 1)), np.cumsum(np.linalg.norm(np.diff(L, axis=1), axis=2), 1)], 1); G = np.stack([np.stack([np.interp(np.linspace(0, s[i, -1], n), s[i], L[i, :, a]) for a in range(3)], 1) for i in range(len(C))]); return G, s[:, -1]


def resample(line, out, s, length, segs):
    """One lock cut to its length, as segs + 1 points."""
    s = np.linspace(0, length, len(line)) if s is None else s; t = np.linspace(0, min(length, s[-1]), segs + 1); return np.stack([np.interp(t, s, line[:, k]) for k in range(3)], 1), unit(np.stack([np.interp(t, s, out[:, k]) for k in range(3)], 1)), t


def ribbons(L, O, s, length, width, segs, lanes, box, rng, taper=(0.55, 1.0, 0.35), twist=0.0, round_=0.6, centre=None):
    """Strips along the locks: points, which way they face, quads, where on the sheet, how far along."""
    x, y, w, h = box; P, N, Q, UV, S, K = [], [], [], [], [], []; nl = 4; lw = w / nl; k = 0
    for i in range(len(L)):
        pts, out, t = resample(L[i], O[i], s, length[i], segs[i]); tan = unit(np.gradient(pts, axis=0)); side = unit(np.cross(tan, out)); a = twist * (rng.random() - 0.5) * 2
        side = side * np.cos(a) + np.cross(tan, side) * np.sin(a); f = t / t[-1]; wd = width[i] * np.interp(f, [0, 0.35, 1], taper); lane = lanes[i]; flip = rng.random() < 0.5
        u0, u1 = x + lane * lw + 1.5, x + (lane + 1) * lw - 1.5
        if flip: u0, u1 = u1, u0
        face = unit(np.cross(side, tan)); face *= np.sign((face * out).sum(1, keepdims=True) + 1e-9)
        for j in range(len(pts)):
            # Each edge faces a little its own way, so that a strip shades like a lock and not like a board.
            n0 = face[j] if centre is None else unit(face[j] * 0.08 + unit(pts[j] - (centre(pts[j]) if callable(centre) else centre)) * 0.92)
            for sgn, u in ((-1, u0), (1, u1)): P.append(pts[j] + side[j] * sgn * wd[j] / 2); N.append(unit(n0 + side[j] * sgn * round_)); UV.append([u, y + 2 + (h - 4) * f[j]]); S.append(t[j]); K.append(i)
        for j in range(len(pts) - 1): b = k + j * 2; Q.append([b, b + 2, b + 3, b + 1])
        k += len(pts) * 2
    return np.array(P), np.array(N), np.array(Q), np.array(UV), np.array(S), np.array(K)


def strands(w, h, rng, dense, tips, fine=1.0, shade=0.0, gather=0.0, ragged=0.13, late=0.13):
    """One lane of the sheet: hundreds of fine strands, each a little lighter or darker, running out unevenly at the tip. Returns tone and cover."""
    tone = np.zeros((h, w), np.float32); cover = np.zeros((h, w), np.float32); Y = np.arange(h) / h; X = np.arange(w)
    for i in range(dense):
        c = rng.normal(0.5, 0.20) if i % 3 else rng.random(); c = np.clip(c, 0.12, 0.88); end = np.clip(rng.normal(tips, ragged), 0.35, 1.02); amp = rng.normal(0, 0.05); ph = rng.random() * 6.28; fr = rng.uniform(0.4, 1.4)
        x = np.clip(c + amp * np.sin(Y * 6.28 * fr + ph) * ss(0, .3, Y) + (c - 0.5) * (0.22 * (0.5 - Y) - gather * Y ** 1.5), .05, .95) * w; r = rng.uniform(0.55, 1.15) * fine; t = np.clip(rng.normal(0.5 + shade, 0.14), 0.05, 1); on = rng.uniform(0, late); a = ss(end, end - 0.10, Y) * ss(on - .2 * late, on + .08 * late, Y)     # nor do they all start in one line, or every strip would show where it begins
        d = np.clip(1.25 - np.abs(X[None] + 0.5 - x[:, None]) / r, 0, 1) * a[:, None]; tone = tone * (1 - d) + t * d; cover = np.maximum(cover, d)
    return tone, cover
