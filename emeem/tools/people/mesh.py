"""
tools/people/mesh.py  -  the small geometry library behind tools/bake-people.py.

numpy and nothing else: welding, subdividing, skinning, a rasteriser that works
in texture space, an occlusion baker and a simplifier. None of it knows anything
about people.
"""
import heapq
import numpy as np


def unit(v, axis=-1):
    return v / np.maximum(np.linalg.norm(v, axis=axis, keepdims=True), 1e-12)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def frame(y, z):
    """A rotation whose second axis is y and whose third is as near z as it can be."""
    y = unit(np.asarray(y, float)); z = np.asarray(z, float)
    z = unit(z - y * (z @ y)); x = np.cross(y, z)
    return np.stack([x, y, z], 1)


def axis_angle(axis, a):
    x, y, z = unit(np.asarray(axis, float)); c, s = np.cos(a), np.sin(a); t = 1 - c
    return np.array([[t*x*x+c, t*x*y-s*z, t*x*z+s*y], [t*x*y+s*z, t*y*y+c, t*y*z-s*x], [t*x*z-s*y, t*y*z+s*x, t*z*z+c]])


def half(R, k=0.5):
    """Part of the way from no rotation to R."""
    a = np.arccos(np.clip((np.trace(R) - 1) / 2, -1, 1))
    if a < 1e-6: return np.eye(3)
    v = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]])
    return axis_angle(v, a * k)


def tris_of(quads):
    """Quads to triangles, cut along the shorter diagonal order given; rows of 4 (or 3, padded with -1)."""
    q = np.asarray(quads); four = q[:, 3] >= 0
    return np.concatenate([q[:, [0, 1, 2]], q[four][:, [0, 2, 3]]])


def normals(P, T, n=None):
    """Smooth normals weighted by area and corner."""
    n = len(P) if n is None else n
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    f = np.cross(b - a, c - a); N = np.zeros((n, 3))
    for k in range(3):
        for x in range(3): N[:, x] += np.bincount(T[:, k], f[:, x], n)
    return unit(N)


def edges_of(quads):
    """Unique edges of rows of four corners, and how many faces each has."""
    q = np.asarray(quads); E = []
    for k in range(4):
        a, b = q[:, k], q[:, (k + 1) % 4]
        tri = q[:, 3] < 0
        if tri.any():
            b = np.where(tri & (k == 2), q[:, 0], b); keep = ~(tri & (k == 3)); a, b = a[keep], b[keep]
        E.append(np.stack([np.minimum(a, b), np.maximum(a, b)], 1))
    return np.unique(np.concatenate(E), axis=0, return_counts=True)


def subdivide(quads, n, smooth=True):
    """
    One step of Catmull-Clark, as the matrix that does it. Returns the new quads
    and (rows, cols, weights) so that it can be used on positions, and a second
    plain one for everything that must not be smoothed (weights, textures).
    """
    q = np.asarray(quads); E, cnt = edges_of(q); ne, nf = len(E), len(q)
    key = E[:, 0].astype(np.int64) * n + E[:, 1]; order = np.argsort(key); skey = key[order]
    eid = np.zeros((nf, 4), int)
    for k in range(4):
        a, b = q[:, k], q[:, (k + 1) % 4]
        eid[:, k] = order[np.searchsorted(skey, np.minimum(a, b).astype(np.int64) * n + np.maximum(a, b))]
    fv = n + ne + np.arange(nf); ev = n + eid
    Q = np.concatenate([np.stack([q[:, k], ev[:, k], fv, ev[:, (k + 3) % 4]], 1) for k in range(4)])
    N = n + ne + nf
    def plain(X):
        X = np.asarray(X, float)
        return np.concatenate([X, (X[E[:, 0]] + X[E[:, 1]]) / 2, X[q].mean(1)])
    edge = cnt == 1
    def cc(X):
        X = np.asarray(X, float); F = X[q].mean(1); mid = (X[E[:, 0]] + X[E[:, 1]]) / 2
        acc = np.zeros((ne, X.shape[1])); num = np.zeros(ne)
        for k in range(4): np.add.at(acc, eid[:, k], F); np.add.at(num, eid[:, k], 1)
        Ev = np.where(edge[:, None], mid, (mid * 2 + acc / np.maximum(num, 1)[:, None] * 2) / 4)
        # Vertices: inside by the usual rule, on an edge of the cloth along that edge only.
        val = np.zeros(n); Fs = np.zeros((n, X.shape[1])); Ms = np.zeros((n, X.shape[1])); ve = np.zeros(n); be = np.zeros(n); Bs = np.zeros((n, X.shape[1]))
        for k in range(4): np.add.at(Fs, q[:, k], F); np.add.at(val, q[:, k], 1)
        for k in range(2):
            np.add.at(Ms, E[:, k], mid); np.add.at(ve, E[:, k], 1)
            np.add.at(Bs, E[edge][:, k], mid[edge]); np.add.at(be, E[edge][:, k], 1)
        m = np.maximum(val, 1)[:, None]
        inner = (Fs / m + 2 * Ms / np.maximum(ve, 1)[:, None] + (m - 3) * X) / m
        rim = (Bs / np.maximum(be, 1)[:, None] + X) / 2
        Vv = np.where((be > 1)[:, None], np.where((be == 2)[:, None], rim, X), np.where((val > 0)[:, None], inner, X))
        return np.concatenate([Vv, Ev, F])
    return Q, N, (cc if smooth else plain), plain


def nearest(A, B, k=1, chunk=1500):
    """For every point of A the k nearest of B: distances and indices. Bucketed, so that it need not be clever."""
    if k == 1 and len(B) > 4000: return grid_nearest(A, B)
    D = np.zeros((len(A), k)); I = np.zeros((len(A), k), int); bb = (B * B).sum(1)
    for i in range(0, len(A), chunk):
        a = A[i:i + chunk]; d = (a * a).sum(1)[:, None] + bb[None] - 2 * a @ B.T
        j = np.argpartition(d, k - 1, 1)[:, :k] if k > 1 else d.argmin(1)[:, None]
        e = np.take_along_axis(d, j, 1); o = np.argsort(e, 1)
        I[i:i + chunk] = np.take_along_axis(j, o, 1); D[i:i + chunk] = np.sqrt(np.maximum(np.take_along_axis(e, o, 1), 0))
    return D, I


def grid_nearest(A, B):
    chunk = 1200; order = np.argsort(A[:, 1]); D = np.zeros((len(A), 1)); I = np.zeros((len(A), 1), int)
    bo = np.argsort(B[:, 1]); By = B[bo, 1]
    for i in range(0, len(A), chunk):
        w = order[i:i + chunk]; a = A[w]; lo, hi = a[:, 1].min(), a[:, 1].max(); r = 0.05
        while True:
            s, e = np.searchsorted(By, lo - r), np.searchsorted(By, hi + r)
            if e > s:
                c = B[bo[s:e]]; d = ((a * a).sum(1)[:, None] + (c * c).sum(1)[None] - 2 * a @ c.T); j = d.argmin(1); m = np.sqrt(np.maximum(d[np.arange(len(a)), j], 0))
                if m.max() <= r or r > 4: break
            r *= 2
        D[w, 0] = m; I[w, 0] = bo[s:e][j]
    return D, I


# ---------------------------------------------------------------- texture space
def raster(uv, T, W, H, pad=0):
    """
    Which triangle covers each texel, and where in it. uv in texels. Returns
    (H, W) triangle index (-1 for none) and (H, W, 3) barycentrics. `pad` grows
    every triangle by that many texels, without ever covering another one.
    """
    tid = np.full((H, W), -1, np.int32); bary = np.zeros((H, W, 3), np.float32); best = np.full((H, W), 1e9, np.float32)
    P = uv[T]
    for i in range(len(T)):
        a, b, c = P[i]
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9: continue
        x0 = int(max(0, np.floor(min(a[0], b[0], c[0]) - pad))); x1 = int(min(W, np.ceil(max(a[0], b[0], c[0]) + pad) + 1))
        y0 = int(max(0, np.floor(min(a[1], b[1], c[1]) - pad))); y1 = int(min(H, np.ceil(max(a[1], b[1], c[1]) + pad) + 1))
        if x1 <= x0 or y1 <= y0: continue
        X = np.arange(x0, x1) + 0.5; Y = (np.arange(y0, y1) + 0.5)[:, None]
        w0 = ((b[0] - X) * (c[1] - Y) - (b[1] - Y) * (c[0] - X)) / area
        w1 = ((c[0] - X) * (a[1] - Y) - (c[1] - Y) * (a[0] - X)) / area
        w2 = 1 - w0 - w1
        # How far outside, in texels: the barycentric shortfall times the height over that side.
        s = abs(area)
        h0, h1, h2 = s / max(np.hypot(*(c - b)), 1e-6), s / max(np.hypot(*(a - c)), 1e-6), s / max(np.hypot(*(b - a)), 1e-6)
        out = np.maximum(np.maximum(-w0 * h0, -w1 * h1), np.maximum(-w2 * h2, 0))
        sub = best[y0:y1, x0:x1]; hit = (out <= pad + 1e-4) & (out < sub)
        if not hit.any(): continue
        sub[hit] = out[hit]; tid[y0:y1, x0:x1][hit] = i
        w = np.stack(np.broadcast_arrays(w0, w1, w2), -1)
        w = np.clip(w, 0, 1); w = w / w.sum(-1, keepdims=True)
        bary[y0:y1, x0:x1][hit] = w[hit]
    return tid, bary


def sample(img, uv):
    """Bilinear; uv in texels of img, which is (H, W, C)."""
    H, W = img.shape[:2]; x = np.clip(uv[..., 0] - 0.5, 0, W - 1.001); y = np.clip(uv[..., 1] - 0.5, 0, H - 1.001)
    i, j = x.astype(int), y.astype(int); f, g = (x - i)[..., None], (y - j)[..., None]
    return (img[j, i] * (1 - f) + img[j, i + 1] * f) * (1 - g) + (img[j + 1, i] * (1 - f) + img[j + 1, i + 1] * f) * g


def blur(img, r):
    """Box blurred three times over, which is as good as a Gaussian."""
    a = np.asarray(img, np.float32); two = a.ndim == 2
    if two: a = a[..., None]
    for _ in range(3):
        for ax in (0, 1):
            n = a.shape[ax]; k = min(int(r), n - 1)
            if k < 1: continue
            p = np.concatenate([np.repeat(a.take([0], ax), k + 1, ax), a, np.repeat(a.take([n - 1], ax), k, ax)], ax)
            c = np.cumsum(p, ax, dtype=np.float64)
            a = ((c.take(range(2 * k + 1, 2 * k + 1 + n), ax) - c.take(range(0, n), ax)) / (2 * k + 1)).astype(np.float32)
    return a[..., 0] if two else a


def scatter(P, T, step, rng, N=None):
    """Points all over a surface, about `step` apart, with the normals of the faces."""
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; f = np.cross(b - a, c - a); area = np.linalg.norm(f, axis=1) / 2
    n = np.maximum(1, rng.poisson(area / (step * step))); i = np.repeat(np.arange(len(T)), n)
    u, v = rng.random(len(i)), rng.random(len(i)); flip = u + v > 1; u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
    return a[i] + (b - a)[i] * u[:, None] + (c - a)[i] * v[:, None], unit(f)[i]


def occlusion(Q, Nq, cloud, dirs=96, cell=0.006, bias=0.010, seed=3, up=0.35):
    """
    How much of the sky each point Q with normal Nq can see past a cloud of
    points: one depth picture from each of `dirs` directions. `up` tips the sky
    upward, because that is where the light in a wood comes from.
    """
    k = np.arange(dirs) + 0.5; y = 1 - 2 * k / dirs; r = np.sqrt(1 - y * y); a = np.pi * (1 + 5 ** 0.5) * k
    D = np.stack([r * np.cos(a), y, r * np.sin(a)], 1); seen = np.zeros(len(Q)); total = np.zeros(len(Q))
    lo, hi = cloud.min(0) - 0.05, cloud.max(0) + 0.05; mid = (lo + hi) / 2; rad = np.linalg.norm(hi - lo) / 2 + 0.05; S = int(2 * rad / cell) + 2
    for d in D:
        w = np.maximum(Nq @ d, 0) * (1 + up * d[1])
        if not (w > 0).any(): continue
        e = np.cross(d, [0, 0, 1.0] if abs(d[2]) < 0.9 else [1.0, 0, 0]); e = unit(e); g = np.cross(d, e)
        c = cloud - mid; ix = ((c @ e + rad) / cell).astype(int); iy = ((c @ g + rad) / cell).astype(int); z = c @ d
        buf = np.full(S * S, -9.0); np.maximum.at(buf, iy * S + ix, z); buf = buf.reshape(S, S)
        q = Q - mid; jx = ((q @ e + rad) / cell); jy = ((q @ g + rad) / cell); zq = q @ d + bias
        ix, iy = np.clip((jx - 0.5).astype(int), 0, S - 2), np.clip((jy - 0.5).astype(int), 0, S - 2); fx, fy = np.clip(jx - 0.5 - ix, 0, 1), np.clip(jy - 0.5 - iy, 0, 1)
        vis = ((buf[iy, ix] < zq) * (1 - fx) + (buf[iy, ix + 1] < zq) * fx) * (1 - fy) + ((buf[iy + 1, ix] < zq) * (1 - fx) + (buf[iy + 1, ix + 1] < zq) * fx) * fy
        seen += vis * w; total += w
    return seen / np.maximum(total, 1e-6)


# ------------------------------------------------------------------ simplifying
def simplify(P, T, wedge, targets, importance=None, locked=None, smooth=None):
    """
    Folds edges away, cheapest first, until each of `targets` triangle counts is
    reached. A point only ever moves onto another that is already there, so every
    version of the body shares one list of vertices and everything that hangs on
    them. `wedge[t]` are the real vertices (split at texture seams) of triangle t,
    `T` the welded ones. Returns one wedge array per target.
    """
    n = len(P); T = T.copy(); wedge = wedge.copy(); alive = np.ones(len(T), bool)
    good = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2]); alive &= good
    imp = np.ones(n) if importance is None else importance
    Q = np.zeros((n, 4, 4)); a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; f = np.cross(b - a, c - a); area = np.linalg.norm(f, axis=1); fn = f / np.maximum(area, 1e-20)[:, None]
    pl = np.concatenate([fn, -(fn * a).sum(1)[:, None]], 1); K = pl[:, :, None] * pl[:, None, :] * area[:, None, None]
    for k in range(3): np.add.at(Q, T[alive, k], K[alive])
    # An edge of the cloth, and a seam in the texture, hold on to where they are.
    from collections import defaultdict
    em = defaultdict(list)
    for t in np.nonzero(alive)[0]:
        for k in range(3):
            i, j = T[t, k], T[t, (k + 1) % 3]; em[(min(i, j), max(i, j))].append((t, wedge[t, k], wedge[t, (k + 1) % 3]) if i < j else (t, wedge[t, (k + 1) % 3], wedge[t, k]))
    border = np.zeros(n, bool)
    for (i, j), L in em.items():
        open_ = len(L) == 1; seam = len(L) == 2 and (L[0][1] != L[1][1] or L[0][2] != L[1][2])
        if open_ or seam:
            e = P[j] - P[i]; l = np.linalg.norm(e)
            if l < 1e-9: continue
            m = np.cross(e / l, fn[L[0][0]]); p = np.append(m, -(m @ P[i])); k = np.outer(p, p) * l * l * (6.0 if open_ else 1.0)
            Q[i] += k; Q[j] += k
            if open_: border[i] = border[j] = True
    vt = [set() for _ in range(n)]
    for t in np.nonzero(alive)[0]:
        for k in range(3): vt[T[t, k]].add(int(t))
    lock = np.zeros(n, bool) if locked is None else locked
    stamp = np.zeros(n, int); P1 = np.concatenate([P, np.ones((n, 1))], 1)
    def cost(u, v):
        p = P1[v]; q = Q[u] + Q[v]; e = p @ q @ p; l = ((P[u] - P[v]) ** 2).sum()
        s = 0.0 if smooth is None else 1 - float(smooth[u] @ smooth[v])
        return (max(e, 0) + l * l * 2e-3 + s * l * l * 0.5) * max(imp[u], 0.3 * imp[v])
    heap = []
    def push(u, v):
        if not lock[u]: heapq.heappush(heap, (cost(u, v), u, v, stamp[u], stamp[v]))
    for i, j in em: push(i, j); push(j, i)
    count = int(alive.sum()); out = []; Tl = T.tolist(); Wl = wedge.tolist(); Pl = P
    targets = sorted(targets, reverse=True); gone = np.zeros(n, bool)
    while targets and heap:
        if count <= targets[0]:
            out.append(np.array([Wl[t] for t in range(len(Wl)) if alive[t]])); targets.pop(0); continue
        c0, u, v, su, sv = heapq.heappop(heap)
        if gone[u] or gone[v] or su != stamp[u] or sv != stamp[v]: continue
        shared = vt[u] & vt[v]
        if not shared: continue
        if border[u] and (not border[v] or len(shared) != 1): continue
        nu = set(x for t in vt[u] for x in Tl[t]) - {u, v}; nv = set(x for t in vt[v] for x in Tl[t]) - {u, v}
        if len(nu & nv) > len(shared): continue
        # Every copy of u along a seam must have a copy of v to become.
        m = {}
        bad = False
        for t in shared:
            a_, b_ = Wl[t][Tl[t].index(u)], Wl[t][Tl[t].index(v)]
            if m.get(a_, b_) != b_: bad = True
            m[a_] = b_
        if bad: continue
        for t in vt[u]:
            if Wl[t][Tl[t].index(u)] not in m: bad = True; break
        if bad: continue
        for t in vt[u]:
            if t in shared: continue
            tri = Tl[t]; p = [Pl[x] for x in tri]; n0 = np.cross(p[1] - p[0], p[2] - p[0]); p[tri.index(u)] = Pl[v]; n1 = np.cross(p[1] - p[0], p[2] - p[0])
            l0, l1 = np.sqrt(n0 @ n0), np.sqrt(n1 @ n1)
            if l1 < 1e-12 or (n0 @ n1) < 0.25 * l0 * l1: bad = True; break
            e = max(((p[0] - p[1]) ** 2).sum(), ((p[1] - p[2]) ** 2).sum(), ((p[2] - p[0]) ** 2).sum())
            if l1 < 0.03 * e: bad = True; break
        if bad: continue
        for t in shared:
            alive[t] = False; count -= 1
            for x in Tl[t]: vt[x].discard(t)
        for t in list(vt[u]):
            k = Tl[t].index(u); Tl[t][k] = v; Wl[t][k] = m[Wl[t][k]]; vt[v].add(t)
        vt[u] = set(); gone[u] = True; Q[v] += Q[u]; stamp[v] += 1
        ring = set(x for t in vt[v] for x in Tl[t]) - {v}
        for x in ring: push(x, v); push(v, x)
    for _ in targets: out.append(np.array([Wl[t] for t in range(len(Wl)) if alive[t]]))
    return out
