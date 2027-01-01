"""
tools/people/wardrobe.py  -  who the three of them are, and what they have on.

Invented people, with invented faces: a few of MakeHuman's own sliders moved a
little, both sides of the face not quite the same. Each is assembled DRESSED, and
skin that the clothes cover is taken out before anything is looked at or saved.
"""
import hashlib
import os
import numpy as np
from .mesh import unit, ss, tris_of, normals, subdivide, nearest, scatter, occlusion
from .human import Human, B, BONES
from .cloth import drape, relax
from .part import Part

LAYER = {'SKIN': 0, 'QUILT': 1, 'WEAVE': 2, 'CABLE': 3, 'RIB': 4, 'TWILL': 5, 'HAIR': 6, 'KNIT': 7, 'LEATHER': 8, 'CANVAS': 9, 'EYE': 10, 'MOUTH': 11}

#        where on the sheet: x, y, width, height
BOX = {'cloth': (2, 2, 1020, 1020), 'head': (1026, 2, 538, 1020), 'hand': (1568, 4, 288, 280), 'neck': (1568, 290, 288, 120), 'mouth': (1568, 414, 120, 92), 'teeth': (1692, 414, 80, 42),
       'lash': (1776, 414, 82, 80), 'tongue': (1778, 498, 76, 44), 'iris': (1692, 462, 80, 80), 'shoe': (1568, 548, 288, 300), 'extra': (1568, 854, 288, 166), 'hair': (1864, 4, 180, 1016)}

WHO = {
    # About forty: a longish oval with a straight nose, straight brows that rest easy, and eyes that are pleased to see you.
    'grownup': dict(sex='male', years=40, height=1.80, muscle=0.56, weight=0.56, eye=(0.225, 0.135, 0.08),
        face=[('head/head-oval', .90), ('head/head-scale-horiz-less', .42), ('forehead/forehead-scale-vert-less', .1), ('nose/nose-scale-vert-incr', .15), ('nose/nose-hump-morehump', .06), ('nose/nose-width2-min', .15), ('nose/nose-point-down', .05),
              ('chin/chin-width-max', .06), ('chin/chin-height-max', .12), ('chin/chin-prominent-more', .2), ('chin/chin-bones-out', .2), ('cheek/*cheek-bones-out', .25), ('cheek/*cheek-volume-deflate', .22), ('eyes/*eye-bag-in', .15), ('eyebrows/eyebrows-trans-depth-more', .25), ('eyebrows/eyebrows-trans-vert-more', .28), ('mouth/mouth-upperlip-volume-deflate', .2), ('mouth/mouth-angles-up', .44), ('mouth/mouth-scale-horiz-incr', .12),
              ('neck/neck-scale-horiz-more', .15), ('ears/*ear-wing-out', .1), ('mouth/mouth-laugh-lines-in', .32), ('armslegs/*hand-fingers-distance-decr', .7),
              ('asym/asym-brown-1-l', .25), ('asym/asym-eye-3-r', .2), ('asym/asym-jaw-2-l', .25), ('asym/asym-cheek-1-r', .2)],
        rest=[('mouth-corner-puller', .46), ('mouth-elevation', .08), ('mouth-open', -.06), ('eye-*-slit', .25), ('eyebrows-*-inner-up', .04)]),
    # In her thirties, and it may show: a long oval, a high forehead, cheekbones, a chin, and calm eyes with the lid over the top of the iris.
    'redhead': dict(sex='female', years=38, height=1.68, muscle=0.40, weight=0.45, eye=(0.29, 0.318, 0.335),
        face=[('head/head-oval', 1.0), ('head/head-scale-horiz-less', .50), ('head/head-scale-vert-more', .18), ('forehead/forehead-scale-vert-more', .25), ('nose/nose-point-up', .08), ('nose/nose-width2-min', .2), ('nose/nose-scale-horiz-decr', .12), ('nose/nose-scale-vert-decr', .10), ('cheek/*cheek-bones-out', .32), ('cheek/*cheek-volume-deflate', .30), ('cheek/*cheek-inner-deflate', .12), ('chin/chin-width-min', .66), ('chin/chin-triangle', .22), ('chin/chin-prominent-more', .22), ('chin/chin-height-max', .06), ('mouth/mouth-laugh-lines-in', .30), ('armslegs/*hand-fingers-distance-decr', .7),
              ('eyes/*eye-bag-in', .10), ('eyes/*eye-corner2-up', .10), ('eyes/*eye-size-big', .25), ('eyes/*eye-height2-min', .20), ('mouth/mouth-lowerlip-volume-inflate', .08), ('mouth/mouth-scale-horiz-incr', .12), ('mouth/mouth-angles-up', .48), ('eyebrows/eyebrows-trans-vert-more', .35),
              ('asym/asym-brown-2-r', .2), ('asym/asym-eye-5-l', .15), ('asym/asym-jaw-1-r', .2), ('asym/asym-cheek-2-l', .2)],
        rest=[('mouth-corner-puller', .46), ('mouth-elevation', .08), ('mouth-open', -.06), ('eye-*-slit', .20), ('eye-*-closure', .07), ('eyebrows-*-inner-up', .07)]),
    # Seven. (Made at seven by these sliders he is a third a baby: heavy cheeks, a wide head and no forehead. So he is made a little older and kept as
    # small, and what makes a child of a face is put back by hand: big eyes, a short nose, a small jaw under a wide head, and round cheeks.)
    'kid': dict(sex='male', years=10.5, height=1.22, muscle=0.34, weight=0.36, eye=(0.27, 0.158, 0.082),
        face=[('head/head-round', .25), ('head/head-oval', .15), ('head/head-invertedtriangular', .28), ('head/head-scale-vert-more', .10), ('nose/nose-point-up', .28), ('nose/nose-scale-vert-decr', .32), ('nose/nose-scale-horiz-decr', .50), ('nose/nose-scale-depth-decr', .2), ('cheek/*cheek-volume-inflate', .16), ('chin/chin-height-min', .2), ('chin/chin-width-min', .70), ('chin/chin-triangle', .22), ('chin/chin-jaw-drop-less', .30), ('ears/*ear-wing-out', .18), ('mouth/mouth-trans-up', .18), ('mouth/mouth-angles-up', .62), ('mouth/mouth-scale-horiz-incr', .15), ('mouth/mouth-lowerlip-volume-deflate', .30), ('eyes/*eye-size-big', 1.0), ('eyes/*eye-corner2-up', .22), ('armslegs/*hand-fingers-distance-decr', .7), ('forehead/forehead-scale-vert-more', .32), ('neck/neck-scale-horiz-less', .1), ('eyebrows/eyebrows-trans-vert-more', .50),
              ('asym/asym-brown-1-r', .25), ('asym/asym-eye-2-l', .15), ('asym/asym-jaw-3-l', .1)],
        rest=[('mouth-corner-puller', .62), ('mouth-elevation', .10), ('mouth-open', -.06), ('eye-*-slit', .20), ('eyebrows-*-inner-up', .06)]),
}

SHAPES = {
    # A smile is mostly cheeks: they lift, and the eyes narrow over them. (Half of one is on all three of them already, at rest.)
    'smile': [('mouth-corner-puller', .55), ('mouth-elevation', .22), ('mouth-retraction', .18), ('eye-*-slit', .16), ('nose-*-dilatation', .25), ('eyebrows-*-extern-up', .12)],
    'open': [('mouth-open', 1.0), ('mouth-depression', .1)],
    'blink': [('eye-*-closure', 1.0)],
    'fear': [('eyebrows-*-up', .65), ('eyebrows-*-inner-up', .6), ('eye-*-opened-up', .50), ('mouth-retraction', .45), ('mouth-depression-retraction', .35)],
}
# What a frightened face gives up, and shut lids have no room for: whatever it was doing at rest.
GIVES_UP = {'fear': ('mouth', 1.0), 'blink': ('eye-', 1.0)}


def into(uv, box, flip=True, bounds=None):
    """MakeHuman's sheet to ours: v runs up in theirs and down in ours."""
    x, y, w, h = box; lo, hi = (uv.min(0), uv.max(0)) if bounds is None else bounds; k = min(w / (hi[0] - lo[0]), h / (hi[1] - lo[1]))
    return np.stack([x + (uv[:, 0] - lo[0]) * k, y + ((hi[1] - uv[:, 1]) if flip else (uv[:, 1] - lo[1])) * k], 1)


def group(quads, n):
    p = np.arange(n)
    def f(a):
        while p[a] != a: p[a] = p[p[a]]; a = p[a]
        return a
    for v in quads:
        r = f(v[0])
        for x in v[1:]:
            if x >= 0: p[f(x)] = r
    return np.array([f(a) for a in range(n)])


def piece(P, W, quads, uvq, k):
    """The k-th largest separate piece of a suit."""
    c = group(quads, len(P)); ids, cnt = np.unique(c, return_counts=True); r = ids[np.argsort(-cnt)[k]]; keep = c == r; new = np.cumsum(keep) - 1; f = keep[quads[:, 0]]
    return P[keep], W[keep], new[quads[f]], uvq[f]


def cut(P, W, quads, uvq, keep_face):
    q, u = quads[keep_face], uvq[keep_face]; used = np.unique(q[q >= 0]); new = np.full(len(P) + 1, -1); new[used] = np.arange(len(used)); return P[used], W[used], new[q], u, used


def coarse(p, shape, rows, cols):
    """A strap again, through only some of its points, facing the way it did."""
    i = np.arange(shape[0] * shape[1]).reshape(shape)[list(rows)][:, list(cols)]; t = tris_of(np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)); a, b, c = (p.P[t[:, k]] for k in range(3))
    return t if (np.cross(b - a, c - a) * p.N[t[:, 0]]).sum() > 0 else t[:, ::-1]


def refine(P, W, quads, uvq, uv, n):
    for _ in range(n):
        q2, N, cc, plain = subdivide(quads, len(P)); u2, M, _, pu = subdivide(uvq, len(uv)); P, W, uv = cc(P), plain(W), pu(uv); quads, uvq = q2, u2
    return P, W, quads, uvq, uv


class Dresser:
    memo = None

    def __init__(self, lib, kind, log=print):
        self.lib, self.kind, self.log = lib, kind, log; w = WHO[kind]; self.w = w
        self.h = Human(lib, w['sex'], w['years'], w['height'], w['muscle'], w['weight'], w['face'], w['rest']); self.J = self.h.joints()
        self.body = self.h.V[:13380]; self.bq = lib.quads[lib.mat == 0]; self.buv = lib.uvq[lib.mat == 0]; self.bN = normals(self.body, tris_of(self.bq)); self.bW = self.h.ours(lib.W)
        self.under = (self.body.copy(), self.bN.copy()); self.parts = []; self.rng = np.random.default_rng({'grownup': 11, 'redhead': 12, 'kid': 13}[kind])
        self.chart = group(self.buv, len(lib.uv))[self.buv[:, 0]]
        less = {k: [(n, -a * much) for n, a in w['rest'] if n.startswith(what)] for k, (what, much) in GIVES_UP.items()}
        self.shapes = {k: sum(self.h.shape('expression/units/caucasian/' + n, a) for n, a in v + less.get(k, [])) for k, v in SHAPES.items()}

    def chart_points(self, which):
        ids, cnt = np.unique(self.chart, return_counts=True); return np.unique(self.bq[self.chart == ids[np.argsort(-cnt)[1]]]) if which == 'head' else None

    def face_under(self): m = self.body[:, 1] > self.J['chest'][1]; return self.body[m], self.bN[m]

    # -------------------------------------------------------------- cloth
    def axis(self, P, Wo, arms=True, legs=False):
        J = self.J; ax = np.tile([0, 1.0, 0], (len(P), 1))
        for s in 'LR':
            if arms:
                a = Wo[:, [B[k + s] for k in ('arm', 'shol')]].sum(1)[:, None]; ax = ax * (1 - a) + unit(J['arm' + s] - J['fore' + s]) * a
                a = Wo[:, [B[k + s] for k in ('fore', 'twist', 'hand')]].sum(1)[:, None]; ax = ax * (1 - a) + unit(J['fore' + s] - J['hand' + s]) * a
            if legs: a = Wo[:, [B[k + s] for k in ('thigh', 'hip', 'knee', 'shin', 'foot')]].sum(1)[:, None]; ax = ax * (1 - a) + unit(J['thigh' + s] - J['foot' + s]) * a
        return unit(ax)

    def sleeve(self, P):
        """0 at the shoulder, 1 at the wrist, on the side the point is on."""
        o = np.zeros(len(P))
        for s, k in (('L', 1), ('R', -1)):
            a, e, h = self.J['arm' + s], self.J['fore' + s], self.J['hand' + s]; l1, l2 = np.linalg.norm(e - a), np.linalg.norm(h - e)
            t1 = (P - a) @ unit(e - a); t2 = l1 + (P - e) @ unit(h - e); t = np.where(t1 < l1, t1, np.maximum(l1, t2)) / (l1 + l2); m = P[:, 0] * k > 0; o[m] = t[m]
        return o

    def arm(self, Wo): return sum(Wo[:, B[k + s]] for s in 'LR' for k in ('arm', 'elb', 'fore', 'twist', 'hand')) + 0.5 * (Wo[:, B['sholL']] + Wo[:, B['sholR']])

    def hang(self, P, W163, quads, uvq, uv, long, wide, pin, n=2, puff=0.0, thick=0.008, legs=False, arms=True, wobble=0.0015, tether=0.03, gravity=0.7, bend=0.2, steps=45, iters=8, shape=None, reach=1.58, sharp=0.45):
        """A garment: refined, given its ease, hung, and given back both fine and light."""
        n0 = len(P); Pf, Wf, qf, uqf, uvf = refine(P, W163, quads, uvq, uv, n); Wo = self.h.ours(Wf); N = normals(Pf, tris_of(qf)); Pf = Pf + N * puff
        if shape is not None: Pf = shape(Pf, Wo, N)
        ax = self.axis(Pf, Wo, arms, legs); lo, wi = long(Pf, Wo), wide(Pf, Wo)
        def rest(a, b):
            d = Pf[a] - Pf[b]; l = np.linalg.norm(d, axis=1); c = ((d * ax[a]).sum(1) / np.maximum(l, 1e-9)) ** 2; return l * (1 + c * (lo[a] + lo[b]) / 2 + (1 - c) * (wi[a] + wi[b]) / 2)
        t = tris_of(qf); z = self.rng.normal(size=len(Pf)); cnt = np.maximum(np.bincount(t.ravel(), minlength=len(Pf)), 1)
        for _ in range(7): z = np.bincount(t.ravel(), z[np.roll(t, 1, 1)].ravel(), len(Pf)) / cnt
        p = pin(Pf, Wo); start = Pf + N * (z / z.std() * wobble * (1 - p))[:, None]
        bp, bn = self.under; near = bp[:, 1] < reach
        # Hanging is the slow part, and most changes to somebody do not touch it.
        key = self.memo and os.path.join(self.memo, 'hung-' + hashlib.sha1(np.concatenate([start.ravel(), lo, wi, p, bp[near][::7].ravel(), [thick, steps, iters, bend, gravity, tether]]).astype(np.float32).tobytes()).hexdigest()[:20] + '.npy')
        if key and os.path.exists(key): X = np.load(key)
        else:
            X = drape(start, qf, rest, p, (bp[near], bn[near]), thick=thick, steps=steps, iters=iters, bend=bend, gravity=gravity, soft=np.full(len(Pf), tether))
            if key: np.save(key, X)
        light = relax(X, qf, 0.5, 2)[:n0]; fine = (X, t, normals(X, t), uvf, tris_of(uqf)); self.log(f'    hung {len(X)} points')
        return light, fine, Wo[:n0], X, Wo

    def cover(self, X, quads):
        """From now on this is underneath whatever goes on next."""
        t = tris_of(quads); N = normals(X, t); self.under = (np.concatenate([self.under[0], X]), np.concatenate([self.under[1], N]))

    def add(self, *a, **k): p = Part(*a, **k); self.parts.append(p); return p

    def strap(self, name, rows, box, layer, Wo=None, near=None, fine=0, closed=False, **kw):
        """A strip or sheet given as a grid of points, (n, m, 3), laid in a box of the sheet; weighted like what is nearest to it."""
        G = np.asarray(rows, float); n, m = G.shape[:2]; P = G.reshape(-1, 3); x, y, w, h = box; idx = np.arange(n * m).reshape(n, m)
        q = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 4)
        # Whichever way round the grid was written, its outside faces out.
        t = tris_of(q); a, b, c = (P[t[:, k]] for k in range(3)); mid = (a + b + c) / 3; o = P.mean(0) if closed else np.stack([mid[:, 0] * 0, mid[:, 1], mid[:, 2] * 0 + self.J['neck'][2] * 0.5], 1)
        if ((mid - o) * np.cross(b - a, c - a)).sum() < 0: q = q[:, ::-1]
        lu = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G, axis=0), axis=2).mean(1))]); lv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G, axis=1), axis=2).mean(0))])
        uv = np.stack(np.meshgrid(x + w * lu / lu[-1], y + h * lv / max(lv[-1], 1e-9), indexing='ij'), -1).reshape(-1, 2); fab = np.stack(np.meshgrid(lu, -lv, indexing='ij'), -1).reshape(-1, 2)
        if Wo is None:
            Xs, Ws = near; D, I = nearest(P, Xs); Wo = Ws[I[:, 0]]
        return self.add(name, P, Wo, q, q, uv, layer, fab=fab, **kw)

    # --------------------------------------------------------------- flesh
    def flesh(self, name, mask, box, bounds=None, warp=None, rough=0.52, count=None, importance=1.0, mirror=None):
        """Some of the body's own skin, with the shapes of the face on it."""
        q, u = self.bq[mask], self.buv[mask]; used = np.unique(q); new = np.full(13380, -1); new[used] = np.arange(len(used)); ui = np.unique(u); un = np.full(len(self.lib.uv), -1); un[ui] = np.arange(len(ui)); uv = self.lib.uv[ui]
        if mirror is not None: uv = mirror(uv)
        if warp: uv = warp(uv)
        uv = into(uv, box, bounds=bounds); P = self.body[used]; Q = new[q]; U = un[u]; W163 = self.lib.W[used]; imp = importance(P) if callable(importance) else importance
        Pf, _, qf, uqf, uvf = refine(P, W163, Q, U, uv, 1); t = tris_of(qf); fine = (Pf, t, normals(Pf, t), uvf, tris_of(uqf))
        m = np.stack([self.shapes[k][used] for k in ('smile', 'open', 'blink', 'fear')])
        # The normals come from the whole body, so a cut edge does not show.
        p = self.add(name, P, self.bW[used], Q, U, uv, LAYER['SKIN'], rough=rough, flesh=1.0, fine=fine, morph=m, count=count, importance=imp, N=self.bN[used]); p.used = used; p.suv = self.lib.uv[ui]
        return p

    def skin(self, calf=None):
        """Head, neck, hands - and for the kid what is between his trousers and his socks. Only what can be seen."""
        ch = self.chart; ids, cnt = np.unique(ch, return_counts=True); byn = ids[np.argsort(-cnt)]; c = self.body[self.bq].mean(1); n = unit(self.bN[self.bq].mean(1))
        cloud = np.concatenate([scatter(p.P, p.T, 0.006, self.rng)[0] for p in self.parts] + [scatter(self.body, tris_of(self.bq), 0.006, self.rng)[0]])
        seen = occlusion(c, n, cloud, dirs=72, cell=0.007, bias=0.012) > 0.012
        for _ in range(3): v = np.zeros(13380, bool); v[self.bq[seen]] = True; seen = v[self.bq].any(1)
        J = self.J; head = ch == byn[1]; hr, hl = ch == byn[2], ch == byn[3]; mouth = ch == byn[6]; sock = (ch == byn[7]) | (ch == byn[8]); lo, hi = self.lib.uv[self.buv[head]].min((0, 1)), self.lib.uv[self.buv[head]].max((0, 1))
        # The back of a head needs fewer texels than the front of it. u runs from crown to chin, v round it.
        def warp(uv):
            t = (uv - lo) / (hi - lo); vx = np.interp(t[:, 0], [0, .30, .48, .62, .86, 1], [0, .13, .30, .55, .93, 1]); vy = np.interp(t[:, 1], [0, .28, .38, .5, .62, .72, 1], [0, .15, .27, .5, .73, .85, 1]); return np.stack([vx, vy], 1) * (hi - lo) + lo
        e = (J['eyeL'] + J['eyeR']) / 2
        def face(P):
            f = np.exp(-((P - e - [0, -0.03, 0]) ** 2 / np.array([0.055, 0.06, 0.055]) ** 2).sum(1)); ear = np.exp(-((np.abs(P[:, 0]) - 0.078) / 0.018) ** 2) * 0.5; back = ss(0.03, -0.02, P[:, 2] - J['head'][2]); return 0.5 + 5 * f + ear - 0.35 * back
        self.face = self.flesh('head', head & seen, BOX['head'], bounds=(lo, hi), warp=warp, count=(4600, 1900, 900, 210), importance=face)
        self.face.eye = e
        k = self.flesh('mouth', mouth, BOX['mouth'], count=(260, 70, 30, 0)); k.rough = 0.95; k.layer = LAYER['MOUTH']      # wet, but there is no sky in there for it to shine with
        # The rim behind the lids, or a narrow gap shows beside the eyeball.
        near = np.zeros(13380, bool); near[np.unique(self.bq[head])] = True; r1 = sock & near[self.bq].any(1)
        self.flesh('lids', r1, (1692, 546 - 84, 1, 1), count=(120, 60, 0, 0))
        b2 = self.lib.uv[self.buv[hl]]; mid = (self.lib.uv[self.buv[hr]].min((0, 1))[0] + b2.max((0, 1))[0]); bounds = (b2.min((0, 1)), b2.max((0, 1)))
        # The two hands share one glove's worth of sheet.
        nail = lambda P: 1.0
        self.flesh('handL', hl & seen, BOX['hand'], bounds=bounds, count=(1100, 430, 190, 50), importance=nail); self.flesh('handR', hr & seen, BOX['hand'], bounds=bounds, mirror=lambda uv: np.stack([mid - uv[:, 0], uv[:, 1]], 1), count=(1100, 430, 190, 50), importance=nail)
        rest = (ch == byn[0]) & seen; deep = J['neck'][1] - (.16 if self.kind == 'grownup' else .045); neck = rest & (c[:, 1] > deep) & (np.abs(c[:, 0]) < .085 * self.w['height'] / 1.75); wr = rest & ~neck & (c[:, 1] > J['pelvis'][1] - 0.2) & (np.abs(c[:, 0]) > abs(J['foreL'][0]))
        x, y, w, h = BOX['neck']
        if neck.any(): self.flesh('neck', neck, (x, y, w, h), count=(240, 90, 40, 12))
        if calf is not None:
            for s in (1, -1): m = (ch == byn[0]) & seen & (c[:, 0] * s > 0) & (c[:, 1] > calf[0]) & (c[:, 1] < calf[1]); self.flesh('calf' + ('L' if s > 0 else 'R'), m, (x + (150 if s > 0 else 0), y + 62, 138, 56), count=(220, 90, 40, 12))

    def moved(self, px):
        """What the shapes of the face do to something that hangs on it."""
        return np.stack([(self.shapes[k][px['ref']] * px['w'][:, :, None]).sum(1) for k in ('smile', 'open', 'blink', 'fear')])

    def eyes(self):
        px = self.lib.proxy('eyes', 'Low-Poly'); P, W = self.h.fit(px, self.h.size); x, y, w, h = BOX['iris']
        for s, k in (('L', 1), ('R', -1)):
            m = P[:, 0] * k > 0; c = (P[m].min(0) + P[m].max(0)) / 2; r = np.ptp(P[m], axis=0)[:2].mean() / 2; c[2] = P[m][:, 2].max() - r
            self.J['eye' + s] = c; self.eyeR = r; n, M = 9, 20; th = np.array([0, .16, .33, .47, .56, .72, .95, 1.25, 1.62]); rows = []; uvr = []
            ir = 0.50                                          # the iris as an angle
            for i, t in enumerate(th):
                bulge = r * 0.10 * np.exp(-(t / 0.42) ** 4)
                for j in range(M):
                    a = 2 * np.pi * j / M; d = np.array([np.sin(t) * np.cos(a), np.sin(t) * np.sin(a), np.cos(t)]); rows.append(c + d * (r + bulge)); q = 0.5 * t / 1.62; uvr.append([x + w * (0.5 + q * np.cos(a)), y + h * (0.5 - q * np.sin(a))])
            q = []
            for i in range(n - 1):
                for j in range(M):
                    a, b, c_, d = i * M + j, i * M + (j + 1) % M, (i + 1) * M + (j + 1) % M, (i + 1) * M + j; q.append([a, d, c_, b] if i else [j, d, c_, -1])
            q = np.array(q); tr = q[:, 3] < 0; q[tr, 0] = 0
            W1 = np.zeros((n * M, len(BONES))); W1[:, B['eye' + s]] = 1; Q = np.array(rows)
            # An eye draws back into the head a little as the lids come down over it, and here it has to: a lid is made of flat pieces and the eye bulges,
            # so half way through a blink the pupil looked out through the skin.
            back = np.zeros((4, len(Q), 3)); back[2, :, 2] = -r * .17
            p = self.add('eye' + s, Q, W1, q, q, np.array(uvr), LAYER['EYE'], rough=0.06, flesh=0.0, count=(300, 110, 40, 0), N=unit(Q - c), morph=back); p.iris = ir / 1.62 * 0.5; p.centre = c; p.r = r

    def lashes(self):
        px = self.lib.proxy('eyelashes', 'Eyelashes01'); P, W = self.h.fit(px, self.h.size); m = self.moved(px)
        # The top ones only. The bottom ones are finer than a pixel of the sheet, and come out as a row of dots.
        q = px['quads']; dy = m[2][q].mean(1)[:, 1]; top = dy < dy.min() * .35; px = {**px, 'quads': q[top], 'uvq': px['uvq'][top]}
        p = self.add('lashes', P + np.array([0, 0, 0.0004]), self.h.ours(W), px['quads'], px['uvq'], into(px['uv'], BOX['lash'], bounds=(np.array([0, .4]), np.array([.75, 1]))), LAYER['HAIR'], rough=0.6, morph=m, count=(368, 90, 0, 0), two=True); p.px = px

    def teeth(self):
        """
        Two rows, as the arcs they are, and a tongue. The lower ones go with the jaw, and
        they go further than the jaw does: an open mouth shows the edge of the TOP teeth,
        a tongue, and hardly any of the bottom ones. A slab of bottom teeth is a skull.
        """
        px = self.lib.proxy('teeth', 'Teeth_Base'); P, W = self.h.fit(px, self.h.size); x, y, w, h = BOX['teeth']; c = group(px['quads'], px['n']); ids, cnt = np.unique(c, return_counts=True); gum = ids[np.argmax(cnt)]; T = P[c != gum]; mv = self.moved(px)[:, c != gum]
        sz = np.ptp(T[:, 0]) / .062; down = mv[1][:, 1] < mv[1][:, 1].min() * 0.5
        for k, (sel, nm) in enumerate(((~down, 'upper'), (down, 'lower'))):
            S = T[sel]; half = np.abs(S[:, 0]).max(); u = np.linspace(-1, 1, 11); rows = []; back = S[:, 2].min()
            for a in u:
                X = half * np.sin(a * 1.35) / np.sin(1.35); near = np.abs(np.abs(S[:, 0]) - abs(X)) < half * 0.16; z = S[near][:, 2].max() if near.any() else back; dy = (.0005 if nm == 'upper' else -.0060) * sz; hi, lo = S[:, 1].max() + dy, S[:, 1].min() + dy; r = [[X, hi, z - 0.0012], [X, (hi + lo) / 2, z], [X, lo, z - 0.0014]]; rows.append([[X, hi + .007, z - .0035]] + r + [[X, lo + .0045 * sz, z + .0052 * sz], [X, lo - .0026 * sz, z + .0052 * sz]] if nm == 'upper' else r + [[X, lo - .006, z - .0045]])   # and the gum they stand in
            G = np.array(rows); n = G.shape[0] * G.shape[1]; W1 = np.zeros((n, len(BONES))); W1[:, B['head']] = 1; m = np.zeros((4, n, 3)); m[:] = mv[:, sel].mean(1)[:, None]
            if nm == 'upper': m[:] = 0; m[1, :, 1] = m[3, :, 1] = -.0016 * sz; m[0, :, 1] = -.0012 * sz
            else: m[1, :, 1] -= .0085 * sz; low = (half, hi, G[5, 0, 2], m[:, 0])
            p = self.strap('teeth' + nm, G, (x, y + k * (h // 2 + 1), w, h // 2 - 1), LAYER['MOUTH'], Wo=W1, rough=0.25, morph=m, count=(60, 26, 0, 0))
            # Thinned out like the rest of him these come down to two fangs behind a zigzag of lip and lining. So from further off they are a plain band instead, a little lower and in front of all that.
            if nm == 'upper':
                v = np.cumsum(np.r_[0, np.linalg.norm(np.diff(G[:, :4], axis=1), axis=2).mean(0)]); U = p.uv.reshape(11, 6, 2); U[:, :4, 1] = y + (h // 2 - 1) * v / v[-1]; U[:, 4:, 1] = U[:, 2:4, 1]
                p.levels = [p.T[(p.T % 6 < 4).all(1)]] * 2 + [coarse(p, (11, 6), (2, 4, 6, 8), (4, 5)), np.zeros((0, 3), int)]
        half, top, z, m = low; G = np.array([[[half * .66 * a * (1 - .25 * (b == 0)), top + (-.0035 + .0050 * np.sin(b * 1.9) - .0035 * a * a) * sz, z - (.005 + .034 * b) * sz] for b in (0, .2, .5, 1)] for a in (-1, -.6, 0, .6, 1)])
        W1 = np.zeros((20, len(BONES))); W1[:, B['head']] = 1; M = np.zeros((4, 20, 3)); M[:] = m[:, None] * np.tile([1, 1, .8, .5], 5)[None, :, None]; self.strap('tongue', G, BOX['tongue'], LAYER['MOUTH'], Wo=W1, rough=.3, morph=M, count=(24, 12, 0, 0))

    def shoes(self, name, count=(900, 260, 120, 40)):
        px = self.lib.proxy('clothes', name); P, W = self.h.fit(px, self.h.size); Wo = self.h.ours(W); low = P[:, 1].min()
        for s, k in (('L', 1), ('R', -1)):
            m = P[px['quads'][:, 0]][:, 0] * k > 0; P1, W1, q, u, used = cut(P, Wo, px['quads'], px['uvq'], m); uv = into(px['uv'], BOX['shoe'], bounds=(np.zeros(2), np.ones(2)))
            p = self.add('shoe' + s, P1, W1, q, u, uv, LAYER['LEATHER'], rough=0.6, count=count); p.px = px
        return low

    def suit(self, name, k=1.0):
        px = self.lib.proxy('clothes', name); P, W = self.h.fit(px, k * self.h.size); return px, P, W
