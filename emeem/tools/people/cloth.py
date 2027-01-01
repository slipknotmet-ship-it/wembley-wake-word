"""
tools/people/cloth.py  -  hangs cloth on a body until it falls into folds.

Position-based dynamics: points, threads between them that will not stretch, and
a body they cannot go through. Nothing is pushed into folds by hand. A garment is
given more cloth than the body under it has room for - a little longer in the
sleeve, a little wider round the leg - and gravity and the threads do the rest,
which is what happens in a shop as well.
"""
import numpy as np
from .mesh import unit, normals, tris_of, nearest


def colour(E, n):
    """Sorts threads into batches in which no point appears twice."""
    used = [0] * n; C = np.zeros(len(E), int)
    for i, (a, b) in enumerate(E.tolist()):
        m = used[a] | used[b]; c = 0
        while m >> c & 1: c += 1
        C[i] = c; used[a] |= 1 << c; used[b] |= 1 << c
    return [np.nonzero(C == c)[0] for c in range(C.max() + 1)]


def threads(quads):
    q = np.asarray(quads)
    st = np.unique(np.sort(np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]]), 1), axis=0)
    sh = np.unique(np.sort(np.concatenate([q[:, [0, 2]], q[:, [1, 3]]]), 1), axis=0)
    # Across two quads that share an edge: what resists being folded sharply.
    from collections import defaultdict
    m = defaultdict(list)
    for f in q.tolist():
        for k in range(4):
            a, b = f[k], f[(k + 1) % 4]; m[(a, b) if a < b else (b, a)].append((f[(k + 3) % 4], f[(k + 2) % 4]) if a < b else (f[(k + 2) % 4], f[(k + 3) % 4]))
    be = set()
    for L in m.values():
        if len(L) == 2:
            for k in range(2): a, b = L[0][k], L[1][k]; be.add((min(a, b), max(a, b)))
    return st, sh, np.array(sorted(be))


def drape(P, quads, rest, pin, body, thick=0.004, steps=90, iters=10, dt=1 / 60, gravity=9.8, bend=0.15, shear=0.35, friction=0.35, damp=0.985, soft=None, extra=(), log=None):
    """
    P      where the cloth starts, (n, 3)
    rest   (a, b) -> how long the threads between those points want to be
    pin    (n,) 1 where it is sewn to something, 0 where it is free
    body   (points, normals) of everything underneath
    extra  further threads: (pairs, lengths, stiffness)
    """
    n = len(P); X = P.copy(); V = np.zeros_like(X); w = 1.0 - pin; home = P.copy()
    st, sh, be = threads(quads)
    groups = []
    for E, k, far in ((st, 1.0, False), (sh, shear, False), (be, bend, False)):
        L = rest(E[:, 0], E[:, 1])
        for c in colour(E, n): groups.append((E[c, 0], E[c, 1], L[c], k, False))
    for E, L, k in extra:
        for c in colour(E, n): groups.append((E[c, 0], E[c, 1], L[c], k, False))
    wa = [(w[a] / np.maximum(w[a] + w[b], 1e-9), w[b] / np.maximum(w[a] + w[b], 1e-9)) for a, b, *_ in groups]
    bp, bn = body; near = None
    T = tris_of(quads)
    for s in range(steps):
        V[:, 1] -= gravity * dt * (w > 0); V *= damp; Y = X.copy(); X = X + V * dt * w[:, None]
        if s % 6 == 0:
            d, I = nearest(X, bp, 6 if len(bp) <= 4000 else 1); near = I
            g = np.exp(-(d - d[:, :1]) / 0.012); g /= g.sum(1, keepdims=True); cp = (bp[I] * g[..., None]).sum(1); cn = unit((bn[I] * g[..., None]).sum(1))
        for it in range(iters):
            for (a, b, L, k, _), (ka, kb) in zip(groups, wa):
                d = X[a] - X[b]; l = np.sqrt((d * d).sum(1)); e = (k * (l - L) / np.maximum(l, 1e-9))[:, None] * d
                X[a] -= e * ka[:, None]; X[b] += e * kb[:, None]
            if it % 3 == 2 or it == iters - 1:
                h = ((X - cp) * cn).sum(1); deep = np.maximum(thick - h, 0) * (w > 0); X += cn * deep[:, None]
                if it == iters - 1:
                    # What rests on him does not slide over him for nothing.
                    m = (X - Y); t = m - cn * (m * cn).sum(1)[:, None]; X -= t * (friction * (h < thick * 1.5))[:, None] * w[:, None]
        if soft is not None: X += (home - X) * soft[:, None] * w[:, None]
        V = (X - Y) / dt; sp = np.linalg.norm(V, axis=1); V *= np.minimum(1, 2.0 / np.maximum(sp, 1e-9))[:, None]
    return X


def relax(P, quads, k=0.5, times=2, keep=None):
    """Takes the sharpness off without letting the edges creep."""
    from .mesh import edges_of
    E, cnt = edges_of(quads); n = len(P); X = P.copy(); rim = np.zeros(n, bool); rim[E[cnt == 1].ravel()] = True
    inner = ~(rim[E[:, 0]] ^ rim[E[:, 1]]); Ei = E
    for _ in range(times):
        S = np.zeros_like(X); c = np.zeros(n)
        for a, b in ((Ei[:, 0], Ei[:, 1]), (Ei[:, 1], Ei[:, 0])):
            use = ~rim[a] | (rim[a] & rim[b]); a, b = a[use], b[use]
            for x in range(3): S[:, x] += np.bincount(a, X[b, x], n)
            c += np.bincount(a, minlength=n)
        M = S / np.maximum(c, 1)[:, None]; kk = k * (c > 0) if keep is None else k * (c > 0) * (1 - keep)
        X = X + (M - X) * kk[:, None]
    return X
