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

    def lie(self, X, least, most):
        """The same, and no further off than `most` either: nothing stands up at the crown, where hair sets off every way at once."""
        Y, n, h = self.out(X, least); return Y - n * np.maximum(h - most, 0)[:, None]

    def out(self, X, gap):
        D, I = nearest(X, self.P, 4 if len(self.P) <= 4000 else 1); w = np.exp(-(D - D[:, :1]) / 0.006); w /= w.sum(1, keepdims=True)
        c, n = (self.P[I] * w[..., None]).sum(1), unit((self.N[I] * w[..., None]).sum(1)); h = ((X - c) * n).sum(1)
        return X + n * np.maximum(gap - h, 0)[:, None], n, h


def grow(head, roots, normals, combed, length, rng, step=0.014, gap=0.006, fall=0.25, stiff=0.80, wave=0.0, pitch=0.12, phase=None, lift=0.0, pull=None, curls=(0.05, 0.16)):
    """Every lock at once, a step at a time. Returns (locks, points, 3) and the outward direction at each point."""
    n = len(roots); length = np.broadcast_to(length, n); gap = np.broadcast_to(gap, n).astype(float); m = int(np.ceil(length.max() / step)) + 1; X = roots + normals * gap[:, None] * 0.5; d = unit(combed + normals * lift); L = [X.copy()]; O = [normals.copy()]
    if phase is None: phase = rng.random(n) * 6.28
    down = np.array([0, -1.0, 0]); far = np.zeros(n)
    for i in range(1, m):
        g = np.minimum(1, fall * (1 + i * step / 0.10)); d = unit(d * stiff + down * np.reshape(g, (-1, 1)) * (1 - stiff) + (0 if pull is None else pull(X, i * step)))
        Y = X + d * step; Y, nn, h = head.out(Y, gap); d = unit(Y - X); X = X + d * step; L.append(X.copy()); O.append(np.where((h < 0.03)[:, None], nn, unit(O[-1] * 0.8 + unit(nn) * 0.2)))
    L, O = np.stack(L, 1), np.stack(O, 1); s = np.arange(m) * step
    if np.any(wave):
        # The curl comes in some way out, where the weight of it lets go.
        t = np.gradient(L, axis=1); side = unit(np.cross(t, O)); k = ss(*curls, s)[None] * np.reshape(wave, (-1, 1)); a = phase[:, None] + 2 * np.pi * s[None] / pitch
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


def resample(line, out, s, length, segs, early=1.0):
    """One lock cut to its length, as segs + 1 points: closer together where it goes over the head, if `early` is more than 1, for there it bends most."""
    s = np.linspace(0, length, len(line)) if s is None else s; t = np.linspace(0, 1, segs + 1) ** early * min(length, s[-1]); return np.stack([np.interp(t, s, line[:, k]) for k in range(3)], 1), unit(np.stack([np.interp(t, s, out[:, k]) for k in range(3)], 1)), t


def ribbons(L, O, s, length, width, segs, lanes, box, rng, taper=(0.55, 1.0, 0.35), twist=0.0, round_=0.6, centre=None, early=1.0):
    """Strips along the locks: points, which way they face, quads, where on the sheet, how far along."""
    x, y, w, h = box; P, N, Q, UV, S, K = [], [], [], [], [], []; nl = 4; lw = w / nl; k = 0
    for i in range(len(L)):
        pts, out, t = resample(L[i], O[i], s, length[i], segs[i], early); tan = unit(np.gradient(pts, axis=0)); side = unit(np.cross(tan, out)); a = twist * (rng.random() - 0.5) * 2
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


def grey(P, D):
    """How grey he is there, 0 to 1: most at the temples and over the ears, least at the back of the neck."""
    e = D.face.eye; z = P[:, 2] - D.J['head'][2]; a = np.arctan2(np.abs(P[:, 0]), z); return .30 + .70 * ss(.7, 1.1, a) * ss(2.35, 1.75, a) * ss(-.055, -.015, P[:, 1] - e[1])


def inside(x):
    """A hair that would leave the strip turns back. Stopped at the edge instead, they pile up there into a dead straight line, and every lock has an outline."""
    x = .03 + np.abs(x - .03); return np.clip(.97 - np.abs(.97 - x), .03, .97)


def strands(w, h, rng, clumps=5, each=26, tips=.90, ragged=.10, late=.16, fine=.8, sway=.05, stray=8, shade=0.0, point=2.2, root=.35, soft=.07, mixed=.085, other=0.0, thick=.26, apart=.085):
    """
    One lane of the sheet. Hair does not hang as a comb of separate lines: it keeps
    together in little bundles, each thick in the middle and drawn out to a point,
    with dark between them. So that is what is drawn, back bundles first; and a few
    hairs that will not be told. Returns tone, cover, and how much of it is hair of the
    other colour (grey among dark, copper among brown), which `other` is the share of:
    a head goes grey one hair at a time, and never as a whole.
    """
    tone = np.full((h, w), .36, np.float32); cover = np.zeros((h, w), np.float32); odd = np.zeros((h, w), np.float32); Y = np.arange(h) / h; X = np.arange(w)[None] + .5
    def draw(x, r, t, a):
        nonlocal tone, cover, odd
        d = np.clip(1.25 - np.abs(X - x[:, None]) / r, 0, 1) * a[:, None]; tone = tone * (1 - d) + t * d; odd = odd * (1 - d) + (rng.random() < other) * d; cover = np.maximum(cover, d)
    for k in rng.permutation(clumps):
        c = (k + .5 + rng.normal(0, .16)) / clumps; wide = .5 / clumps * rng.uniform(1.05, 1.75); end = np.clip(rng.normal(tips, ragged), .45, 1.0); on = rng.uniform(0, late); light = rng.normal(0, mixed); f = np.clip((Y - on) / (end - on), 0, 1)
        # A spindle: narrow where it starts, or every strip would show where it begins; and a point at the end.
        girth = (root + (1 - root) * ss(0, .22, f)) * (1 - f ** point) ** .75; mid = c + sway * np.sin(Y * 6.28 * rng.uniform(.5, 1.3) + rng.random() * 6.28) * ss(0, .35, Y) + rng.normal(0, .05) * f ** 2
        off = np.sort(rng.uniform(-1, 1, each))[rng.permutation(each)]
        for i, o in enumerate(off):
            deep = i / each; e = end * (1 - .16 * rng.random() * abs(o)) - .02 * rng.random(); s0 = on * (1 - .5 * rng.random()); a = ss(e, e - .07, Y) * ss(s0 - .3 * soft, s0 + soft, Y)
            # Round, and lit from outside: its middle is the lightest, and what was drawn first lies at the back.
            t = np.clip(.50 + shade + light + .20 * (deep - .5) - thick * o * o + rng.normal(0, apart), .03, 1); x = inside(mid + o * wide * girth + .012 * np.sin(Y * 9 + o * 7)) * w; draw(x, rng.uniform(.6, 1.1) * fine, t, a)
    for _ in range(stray):
        c = rng.uniform(.06, .94); e = np.clip(rng.normal(tips + .04, ragged), .4, 1.0); on = rng.uniform(0, .4); x = inside(c + rng.normal(0, .07) * np.sin(Y * 6.28 * rng.uniform(.4, 1.1) + rng.random() * 6.28)) * w; draw(x, .55 * fine, np.clip(rng.normal(.62 + shade, .12), .05, 1), ss(e, e - .2, Y) * ss(on, on + .1, Y) * .85)
    # Frayed down both sides. One hair that keeps to the edge all the way, with a gap beside it, is an outline round every lock.
    for side in (X, w - X):
        m = np.interp(np.arange(h), np.linspace(0, h, h // 26), rng.uniform(.5, w * .17, h // 26))[:, None]; cover = cover * ss(m - 1.2, m + 1.2, side)
    return tone, cover, odd


def locks(key, rng, many):
    """Who keeps company with whom: `many` leaders, as far from each other as they can be, and the nearest of them to every strip."""
    n = len(key); many = min(many, n); lead = [int(rng.integers(n))]; d = np.linalg.norm(key - key[lead[0]], axis=1)
    for _ in range(many - 1): j = int(d.argmax()); lead.append(j); d = np.minimum(d, np.linalg.norm(key - key[j], axis=1))
    lead = np.array(lead); return lead, np.argmin(np.linalg.norm(key[:, None] - key[lead][None], axis=2), 1)


def gather(L, key, rng, many, k=.55, late=1.6, given=None):
    """
    Locks. Every strip finds the nearest of `many` leaders and leans toward its line,
    more and more the further out it gets, so that the ends come together in points.
    """
    lead, mine = given or locks(key, rng, many); f = np.linspace(0, 1, L.shape[1])[None, :, None] ** late * np.reshape(k, (-1, 1, 1))
    return L + (L[lead[mine]] - L) * f, mine
