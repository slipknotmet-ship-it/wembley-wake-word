"""
tools/people/part.py  -  one piece of a person, and the sheet they are all drawn on.

A Part is a surface twice over: a light one that goes into the game and a fine
one whose shape is pressed into the light one's normal map. Both lie on the same
spot of the sheet, so nothing has to be searched for when one is baked into the
other: a texel is the same place on both.
"""
import numpy as np
from .mesh import unit, tris_of, normals, raster, blur

W, H = 2048, 1024


class Part:
    def __init__(self, name, P, WB, quads, uvq, uv, layer, rough=0.85, relief=1.0, flesh=0.0, fine=None, fab=None, morph=None, importance=1.0, count=None, N=None, two=False, lock=None):
        """uv in texels of the sheet; quads rows of 4 (-1 pads a triangle); uvq the same shape into uv."""
        self.name = name; self.P = np.asarray(P, float); self.W = WB; self.uv = np.asarray(uv, float); self.layer = layer; self.rough = rough; self.relief = relief; self.flesh = flesh
        q, u = np.asarray(quads), np.asarray(uvq); ok = q[:, 2] >= 0; self.quads, self.uvq = q[ok], u[ok]
        self.T = tris_of(self.quads); self.C = tris_of(self.uvq)
        self.N = normals(self.P, self.T) if N is None else N
        self.pairs()
        self.fine = fine                                      # (P, T, N, uv, C)
        self.fab = fab if fab is not None else self.metres()
        self.morph = morph; self.importance = np.broadcast_to(importance, len(self.P)).astype(float); self.count = count; self.two = two
        self.lock = lock
        self.sink = np.ones(len(self.P))

    def pairs(self):
        """Real vertices: a point of the surface together with a point of the sheet."""
        key = self.T.ravel().astype(np.int64) * (len(self.uv) + 1) + self.C.ravel(); k, inv = np.unique(key, return_inverse=True)
        self.vp = (k // (len(self.uv) + 1)).astype(int); self.vu = (k % (len(self.uv) + 1)).astype(int); self.w = inv.reshape(-1, 3)

    def drop(self, m): self.T, self.C = self.T[~m], self.C[~m]; self.pairs()

    def islands(self):
        n = len(self.uv); p = np.arange(n)
        def f(a):
            while p[a] != a: p[a] = p[p[a]]; a = p[a]
            return a
        for c in self.C: r = f(c[0]); p[f(c[1])] = r; p[f(c[2])] = r
        return np.array([f(a) for a in range(n)])

    def metres(self, axis=None):
        """
        Where each point is on the bolt of cloth it was cut from, in metres, with the
        weave running along `axis` (upward if none). The sheet's own islands are
        flattened pattern pieces already; they only need turning and scaling.
        """
        isl = self.islands(); out = np.zeros_like(self.uv); tri = isl[self.C[:, 0]]; ax = np.tile([0, 1.0, 0], (len(self.P), 1)) if axis is None else axis
        for k in np.unique(tri):
            f = tri == k; t, c = self.T[f], self.C[f]; a, b = self.P[t[:, 1]] - self.P[t[:, 0]], self.P[t[:, 2]] - self.P[t[:, 0]]
            u, v = self.uv[c[:, 1]] - self.uv[c[:, 0]], self.uv[c[:, 2]] - self.uv[c[:, 0]]; area = np.linalg.norm(np.cross(a, b), axis=1); auv = np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0])
            s = np.sqrt(area.sum() / max(auv.sum(), 1e-9)); A = ax[t[:, 0]]; da, db = (a * A).sum(1), (b * A).sum(1); det = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]; ok = np.abs(det) > 1e-9
            g = np.stack([(da * v[:, 1] - db * u[:, 1])[ok] / det[ok], (db * u[:, 0] - da * v[:, 0])[ok] / det[ok]], 1); g = unit((g * area[ok][:, None]).sum(0))
            m = np.zeros(len(self.uv), bool); m[np.unique(c)] = True; q = self.uv[m]; mid = q.mean(0); out[m] = np.stack([(q - mid) @ [g[1], -g[0]], (q - mid) @ g], 1) * s
        return out


class Sheet:
    def __init__(self):
        self.rgb = np.zeros((H, W, 3), np.float32); self.a = np.ones((H, W), np.float32); self.slope = np.zeros((H, W, 2), np.float32); self.ao = np.ones((H, W), np.float32); self.full = np.zeros((H, W), bool)

    def lay(self, part, box=None):
        """Finds where every texel of this part is on him. Returns what the painters need."""
        uv = part.uv[part.C]; x0, y0 = np.floor(uv.min((0, 1)) - 3).astype(int); x1, y1 = np.ceil(uv.max((0, 1)) + 3).astype(int)
        x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(W, x1), min(H, y1); o = np.array([x0, y0])
        tid, b = raster(part.uv - o, part.C, x1 - x0, y1 - y0, pad=2.5); m = tid >= 0; t = part.T[tid[m]]; bb = b[m][..., None]
        g = {'tri': tid[m], 'cor': part.C[tid[m]], 'box': (x0, y0, x1, y1), 'm': m, 'part': part, 't': t, 'b': bb, 'P': (part.P[t] * bb).sum(1), 'N': unit((part.N[t] * bb).sum(1))}
        # The frame the game will work out for itself from how the sheet lies on him.
        c = part.C[tid[m]]; e1, e2 = part.P[t[:, 1]] - part.P[t[:, 0]], part.P[t[:, 2]] - part.P[t[:, 0]]; u1, u2 = part.uv[c[:, 1]] - part.uv[c[:, 0]], part.uv[c[:, 2]] - part.uv[c[:, 0]]
        det = u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0]; det = np.where(np.abs(det) < 1e-9, 1e-9, det)[:, None]
        g['Tu'] = unit((e1 * u2[:, 1:] - e2 * u1[:, 1:]) / det); g['Tv'] = unit((e2 * u1[:, :1] - e1 * u2[:, :1]) / det)
        g['size'] = np.sqrt(np.linalg.norm(np.cross(e1, e2), axis=1) / np.abs(det[:, 0]))          # metres to a texel
        g['fab'] = (part.fab[c] * bb).sum(1); g['uv'] = (part.uv[c] * bb).sum(1)
        return g

    def press(self, g, fine, k=1.0):
        """The fine surface's own normals, seen from the light one: slopes along the sheet."""
        P, T, N, uv, C = fine; x0, y0, x1, y1 = g['box']; tid, b = raster(uv - [x0, y0], C, x1 - x0, y1 - y0, pad=2.5); m = g['m']; has = tid[m] >= 0
        n = np.array(g['N']); q = tid[m][has]; n[has] = unit((N[T[q]] * b[m][has][..., None]).sum(1))
        A = np.stack([g['Tu'], g['Tv'], g['N']], 2); s = np.linalg.solve(A + np.eye(3) * 1e-6, n[..., None])[..., 0]
        z = np.maximum(s[:, 2], 0.25); return np.clip(s[:, :2] / z[:, None], -1.6, 1.6) * k

    def put(self, g, rgb=None, slope=None, ao=None, a=None):
        x0, y0, x1, y1 = g['box']; m = g['m']; sub = (slice(y0, y1), slice(x0, x1))
        if rgb is not None: self.rgb[sub][m] = np.clip(rgb, 0, 1)
        if slope is not None: self.slope[sub][m] = slope
        if ao is not None: self.ao[sub][m] = ao
        if a is not None: self.a[sub][m] = a
        self.full[sub] |= m

    def grid(self, g, v):
        """A painter's list of texels back as a picture, holes filled, so that it can be blurred."""
        m = g['m']; out = np.zeros(m.shape + np.shape(v)[1:], np.float32); out[m] = v; return out

    def height(self, g, h, k=1.0):
        """Slopes of a height in metres painted on the sheet."""
        m = g['m']; G = self.grid(g, h); w = m.astype(np.float32); s = blur(w, 2); Gf = np.where(m, G, blur(G * w, 2) / np.maximum(s, 1e-3))
        dx = np.zeros_like(Gf); dy = np.zeros_like(Gf); dx[:, 1:-1] = (Gf[:, 2:] - Gf[:, :-2]) / 2; dy[1:-1] = (Gf[2:] - Gf[:-2]) / 2
        return -np.stack([dx[m], dy[m]], 1) / g['size'][:, None] * k

    def fill(self):
        """Colour runs a little way out past the edges of every piece, or the small versions of the sheet would show the gaps."""
        # Every box of the sheet by itself first: the cap lies next to the neck there, and its red came out on his skin along a seam.
        from .wardrobe import BOX          # (which is built out of this file, so not before now)
        self._run(slice(None), slice(None), self.full.copy())
        for x, y, w, h in BOX.values():
            rows, cols = slice(y - 2, y + h + 2), slice(x - 2, x + w + 2); mine = np.zeros((h + 4, w + 4), bool); mine[2:-2, 2:-2] = self.full[y:y + h, x:x + w]
            if mine.any(): self._run(rows, cols, mine)

    def _run(self, rows, cols, full):
        for name in ('rgb', 'slope', 'ao'):
            X = getattr(self, name)[rows, cols]; two = X.ndim == 2; A = X[..., None].copy() if two else X.copy(); A[~full] = 0; w = full.astype(np.float32)[..., None]; out = A.copy(); done = w.copy()
            for r in (2, 4, 8, 16, 40, 120):
                k = blur(w, r)[..., None] if w.ndim == 2 else blur(w, r); b = blur(A, r); hit = (done[..., 0] == 0) & (k[..., 0] > 2e-3); out[hit] = (b / np.maximum(k, 1e-6))[hit]; done[hit] = 1
            out[done[..., 0] == 0] = A[full].mean(0) if name != 'slope' else 0
            getattr(self, name)[rows, cols] = np.where(full if two else full[..., None], X, out[..., 0] if two else out)
