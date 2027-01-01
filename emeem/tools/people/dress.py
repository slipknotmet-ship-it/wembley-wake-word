"""
tools/people/dress.py  -  what each of the three puts on, in the order it goes on.
"""
import numpy as np
from .mesh import unit, ss, tris_of, normals, nearest, scatter, edges_of
from .human import B, BONES
from .wardrobe import LAYER, BOX, into, piece, cut, coarse
from .cloth import relax
from . import hair as H

ONE = (np.zeros(2), np.ones(2))


def rim_of(P, quads, pick):
    """The points along one open edge of a garment, in order."""
    E, c = edges_of(quads); E = E[c == 1]; E = E[pick(P[E[:, 0]]) & pick(P[E[:, 1]])]; nb = {}
    for a, b in E.tolist(): nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    a = min(nb, key=lambda k: len(nb[k])); out = [a]; seen = {a}
    while True:
        n = [b for b in nb[out[-1]] if b not in seen]
        if not n: return np.array(out)
        out.append(n[0]); seen.add(n[0])


def ring_radius(P, c, axis_y, az, lo, hi, width=0.35):
    """How far the surface reaches from a centre line at each bearing, between two heights."""
    m = (P[:, 1] > lo) & (P[:, 1] < hi); q = P[m] - c; a = np.arctan2(q[:, 0], q[:, 2]); r = np.hypot(q[:, 0], q[:, 2]); out = []
    for t in az: d = np.abs((a - t + np.pi) % (2 * np.pi) - np.pi); k = d < width / 2; out.append(r[k].max() if k.any() else np.nan)
    out = np.array(out); bad = np.isnan(out); out[bad] = np.nanmean(out); return out


def ride(D, P, Wo, top, low, k=.85):
    """The skirt of a jacket lies on whoever's legs are under it, and goes where they go."""
    t = [p for p in D.parts if p.name == 'trousers'][0]; d, i = nearest(P, t.P, 8); w = 1 / (d + .01); w /= w.sum(1, keepdims=True); a = (ss(top, low, P[:, 1]) * k * (1 - np.clip(D.arm(Wo) * 2, 0, 1)))[:, None]; return Wo * (1 - a) + (t.W[i] * w[..., None]).sum(1) * a


# ------------------------------------------------------------------- grown-up
def grownup(D):
    J = D.J; px, P, W = D.suit('male_casualsuit05'); uv = into(px['uv'], BOX['cloth'], bounds=ONE); q, u = px['quads'], px['uvq']
    low = D.shoes('shoes06'); hemy = lambda y: ss(.30, .12, y)
    # Trousers: a little long, so that they break over the shoe, and baggy behind the knee.
    p, w, qq, uu = piece(P, W, q, u, 1); ky = J['shinL'][1]
    light, fine, Wo, X, Wf = D.hang(p, w, qq, uu, uv, lambda P, Wo: +.012 * ss(.95, .8, P[:, 1]) + .050 * np.exp(-((P[:, 1] - ky) / .08) ** 2) * ss(.03, -.03, P[:, 2] - .03) + .10 * hemy(P[:, 1]), lambda P, Wo: .015 * ss(.95, .75, P[:, 1]), lambda P, Wo: (P[:, 1] > J['pelvis'][1] - .02).astype(float), thick=.006, puff=.003, legs=True, arms=False, bend=.3)
    t = D.add('trousers', light, Wo, qq, uu, uv, LAYER['TWILL'], rough=.88, fine=fine, count=(1712, 700, 330, 130)); t.fab = t.metres(); t.mh = ('male_casualsuit05', .9); t.suv = px['uv']; D.cover(X, fine_quads(X, fine))
    p, w, qq, uu = piece(P, W, q, u, 2); nb = np.linalg.norm(p - J['neck'], axis=1); off = H.Head(D.body, D.bN).out(p, .0065)[0]; p = np.where((nb < .15)[:, None], off, p)     # the collar stands clear of his neck all the way round
    k = D.add('shirt', p + normals(p, tris_of(qq)) * .002, D.h.ours(w), qq, uu, uv, LAYER['TWILL'], rough=.85, count=(616, 300, 110, 24)); k.mh = ('male_casualsuit05', .6); k.suv = px['uv']; D.cover(k.P, qq)
    p, w, qq, uu = piece(P, W, q, u, 0); nk = J['neck'][1]
    light, fine, Wo, X, Wf = D.hang(p, w, qq, uu, uv, lambda P, Wo: D.arm(Wo) * ss(1.0, .9, D.sleeve(P)) * (.07 + .11 * np.exp(-((D.sleeve(P) - .53) / .13) ** 2) + .08 * ss(.75, .95, D.sleeve(P))) + .02, lambda P, Wo: .07 * D.arm(Wo) + .025, lambda P, Wo: (P[:, 1] > nk - .05).astype(float), thick=.011, puff=.006, bend=.3)
    Wo = ride(D, light, Wo, J['pelvis'][1] + .09, J['pelvis'][1] - .04); j = D.add('jacket', light, Wo, qq, uu, uv, LAYER['QUILT'], rough=.74, relief=.35, fine=fine, count=(3200, 1180, 560, 220)); ax = D.axis(light, Wo); j.fab = j.metres(ax); j.mh = ('male_casualsuit05', .5); j.suv = px['uv']; D.jacket = j
    E, c = edges_of(fq(fine)); rim = np.unique(E[c == 1]); r = X[rim]; D.zip = r[(np.abs(r[:, 0]) < np.where(r[:, 1] < J['pelvis'][1] + .10, .085, .16)) & (r[:, 2] > .02) & (r[:, 1] < nk - .06) & (r[:, 1] > r[:, 1].min() + .02)]
    # The jacket's own collar and lapels lie on top of it.
    p, w, qq, uu = piece(P, W, q, u, 3); on = H.Head(X, fine[2]); p = on.out(p + normals(p, tris_of(qq)) * .003, .0045)[0]
    for _ in range(2): p = relax(p, qq, .4, 1); p = on.out(p, .0045)[0]
    k = D.add('collar', p, D.h.ours(w), qq, uu, uv, LAYER['CANVAS'], rough=.7, count=(468, 150, 60, 20)); k.mh = ('male_casualsuit05', .6); k.suv = px['uv']
    D.skin(); D.eyes(); D.lashes(); D.teeth()
    cap(D); short_hair(D)
    return low


def fq(fine): T = fine[1]; n = len(T) // 2; return np.stack([T[:n, 0], T[:n, 1], T[:n, 2], T[n:, 2]], 1)
def fine_quads(X, fine): return fq(fine)


BRIM = .076                        # how far it reaches out, metres


def cap(D):
    """A baseball cap: six panels, a button, and a brim long enough to say so from across a street. Nothing on the front of it.

    What tells it from a knitted hat at ten metres is two things, and both are here on purpose: the front panels
    are stiff and stand straight up before they turn over, and the brim reaches well out over the brow, so that
    from in front there is a dark arc under it and from the side a beak."""
    b = D.body[D.chart_points('head')]; e = D.face.eye; top = b[:, 1].max(); cz = D.J['head'][2] + .010; c = np.array([0, 0, cz]); n = 30; az = np.linspace(0, 2 * np.pi, n + 1); f = np.cos(az); front = ss(.10, .85, f)
    rim = e[1] + .040 + .018 * f - .016 * (1 - np.abs(f)); R = ring_radius(b, c, 1, az, e[1] + .03, top, .5) + .0085; R = (R + np.roll(R[:-1], 1)[np.r_[0:n, 0]] + np.roll(R[:-1], -1)[np.r_[0:n, 0]]) / 3 + .002
    rows = []; ts = np.linspace(0, 1, 9)
    for t in ts:
        a = t * np.pi / 2; r = np.cos(a) ** (.78 - .30 * front); y = np.sin(a) ** (1.04 - .08 * front); rows.append(np.stack([R * r * np.sin(az), rim + (top + .026 - rim) * y + .010 * front * np.sin(2 * a) ** 2, cz + R * r * np.cos(az) - .006 * t], 1))
    G = np.array(rows).transpose(1, 0, 2); W1 = np.zeros((G.shape[0] * G.shape[1], len(BONES))); W1[:, B['head']] = 1; x, y, w, h = BOX['extra']
    D.strap('cap', G, (x, y, 180, 92), LAYER['CANVAS'], Wo=W1, rough=.86, count=(520, 350, 104, 52))
    a = np.linspace(-1.20, 1.20, 17); ring = lambda q, v: np.interp(q % (2 * np.pi), az, v); base = np.stack([ring(a, R) * np.sin(a), ring(a, rim) + .002, cz + ring(a, R) * np.cos(a)], 1); prof = []
    # Seen from above its edge is half an oval, a little wider than the cap is, so that from in front it stands out on both sides of the forehead;
    # and it is bent over like a roof tile, highest in the middle.
    f = a / a[-1] * np.pi / 2; s2 = np.sin(2 * np.abs(f)); edge = np.stack([np.sign(f) * (np.abs(base[0, 0]) * np.abs(np.sin(f)) ** .90 + .012 * s2), base[:, 1] - .010 * np.maximum(np.cos(f), 0) ** .5 - .019 * np.sin(f) ** 2 * ss(1.57, .70, np.abs(f)), base[0, 2] + .002 + (base[8, 2] + BRIM - base[0, 2]) * np.maximum(np.cos(f), 0) ** .62], 1)
    for o, lift in ((-.08, .004), (.25, .002), (.55, .0015), (.85, .0005), (1, -.0012), (.985, -.0042), (.55, -.0035), (-.08, .0005)):
        X = base + (edge - base) * o; X[:, 1] += lift; prof.append(X)
    G = np.array(prof).transpose(1, 0, 2); W1 = np.zeros((G.shape[0] * G.shape[1], len(BONES))); W1[:, B['head']] = 1
    # Four millimetres thick and bent: thinned out, its underside comes through the top. So close to it is left whole, and further off it is the top alone.
    p = D.strap('brim', G, (x, y + 96, 180, 68), LAYER['CANVAS'], Wo=W1, rough=.86, closed=True); p.levels = [p.T, p.T, coarse(p, G.shape[:2], range(0, 17, 2), (0, 2, 4)), coarse(p, G.shape[:2], (0, 4, 8, 12, 16), (0, 4))]


# -------------------------------------------------------------------- redhead
def redhead(D):
    J = D.J; low = D.shoes('shoes03'); px, P, W = D.suit('male_casualsuit02', .55); uv = into(px['uv'], BOX['cloth'], bounds=ONE); q, u = px['quads'], px['uvq']; ky = J['shinL'][1]
    p, w, qq, uu = piece(P, W, q, u, 1)
    light, fine, Wo, X, Wf = D.hang(p, w, qq, uu, uv, lambda P, Wo: .03 * ss(.9, .8, P[:, 1]) + .06 * np.exp(-((P[:, 1] - ky) / .06) ** 2) * ss(.05, 0, P[:, 2] - .04) + .07 * ss(.26, .10, P[:, 1]), lambda P, Wo: .0 * P[:, 1] - .03, lambda P, Wo: (P[:, 1] > J['pelvis'][1] - .01).astype(float), thick=.0035, puff=0, legs=True, arms=False, bend=.25, tether=.02)
    t = D.add('trousers', light, Wo, qq, uu, uv, LAYER['TWILL'], rough=.8, fine=fine, count=(1712, 640, 300, 120)); t.mh = ('male_casualsuit02', .5); t.suv = px['uv']; D.cover(X, fq(fine))
    px, P, W = D.suit('male_casualsuit02', 1.0); p, w, qq, uu = piece(P, W, q, u, 0); nk = J['neck'][1]; hem = p[:, 1].min(); D.hem = hem
    def chunky(P, Wo, N):
        s = D.sleeve(P); a = D.arm(Wo); t = ss(hem, hem + .07, P[:, 1]); P = P + N * (.006 + .006 * a * ss(1, .85, s) + .005 * t * (1 - a))[:, None]; P[:, 1] -= .035 * ss(hem + .25, hem, P[:, 1]) * (1 - a); return P
    light, fine, Wo, X, Wf = D.hang(p, w, qq, uu, uv, lambda P, Wo: D.arm(Wo) * ss(1.0, .93, D.sleeve(P)) * (.05 + .07 * np.exp(-((D.sleeve(P) - .53) / .14) ** 2) + .12 * ss(.70, .92, D.sleeve(P))) + .06 * (1 - D.arm(Wo)) * ss(hem + .22, hem + .05, P[:, 1]), lambda P, Wo: .05 * D.arm(Wo) + .02, lambda P, Wo: (P[:, 1] > nk - .045).astype(float), thick=.010, bend=.7, shape=chunky, wobble=.002)
    Wo = ride(D, light, Wo, J['pelvis'][1] + .07, J['pelvis'][1] - .05); j = D.add('jumper', light, Wo, qq, uu, uv, LAYER['KNIT'], rough=.96, fine=fine, count=(2408, 1060, 520, 210)); j.fab = j.metres(D.axis(light, Wo)); D.jumper = j; D.cover(X, fq(fine)); D.top = X; D.topW = Wf
    polo(D, light, qq, X, Wf, fine)
    D.skin(); D.eyes(); D.lashes(); D.teeth(); long_hair(D)
    return low


def polo(D, light, quads, X, Wf, fine):
    """The wide knitted collar, lying open, and the short button placket under it."""
    J = D.J; nk = J['neck'][1]; loop = rim_of(light, quads, lambda p: (p[:, 1] > nk - .09) & (np.abs(p[:, 0]) < .13)); r = light[loop]; c = r.mean(0); a = np.arctan2(r[:, 0] - c[0], r[:, 2] - c[2]); o = np.argsort(a); a, r = a[o], r[o]; n = 30
    az = np.linspace(.30, 2 * np.pi - .30, n); at = lambda k: np.interp((az + np.pi) % (2 * np.pi) - np.pi, a, r[:, k], period=2 * np.pi); base = np.stack([at(0), at(1), at(2)], 1); out = unit((base - c) * [1, 0, 1]); front = np.exp(-((np.minimum(az, 2 * np.pi - az) - .30) / .42) ** 2)[:, None]; up = np.array([0, 1.0, 0]); back = ss(1.2, 2.6, np.minimum(az, 2 * np.pi - az))[:, None]
    rows = [base - up * .012 - out * .002, base + up * (.014 + .006 * back) - out * .008, base + up * (.022 + .016 * back) - out * .004, base + up * (.020 + .014 * back) + out * .010, base + up * .002 + out * .030, base - up * (.020 + .010 * front) + out * (.050 + .004 * front), base - up * (.036 + .026 * front) + out * (.060 + .010 * front)]
    G = np.array(rows).transpose(1, 0, 2); sh = G.shape; F = G[:, 4:].reshape(-1, 3)
    solid = H.Head(X, fine[2])
    for _ in range(3): F, _, _ = solid.out(F, .006)
    G[:, 4:] = F.reshape(sh[0], 3, 3); x, y, w, h = BOX['extra']; near = (X, Wf); D.strap('polo', G, (x, y, 286, 84), LAYER['KNIT'], near=near, rough=.95, count=(348, 190, 96, 40))
    f = X[(np.abs(X[:, 0]) < .03) & (X[:, 2] > 0)]; top = r[:, 1].min() + .012; rows = []
    for t in np.linspace(0, 1, 7):
        yy = top - .125 * t; row = []
        for s in (-1, -.35, .35, 1): d = np.abs(f - [0, yy, 0])[:, :2] @ [.6, 1]; z = f[np.argsort(d)[:8], 2].mean(); row.append([s * .0165, yy, z + .0065 - .003 * abs(s) ** 3])
        rows.append(row)
    D.strap('placket', np.array(rows), (x, y + 90, 150, 44), LAYER['KNIT'], near=near, rough=.92, count=(36, 20, 8, 0))


def scalp(D, line, step, rng, need=None):
    """Places for hair to grow: points on the head above the hairline."""
    f = D.face; P, N = scatter(f.P, f.T, step, rng); n2 = f.N; _, I = nearest(P, f.P); N = n2[I[:, 0]]; h = line(P); return P[h > 0], N[h > 0], h[h > 0]


def hairline(D, front=.066, side=.02, nape=-.072, ear=(-.012, .012, -.022)):
    """Above 0 where hair grows: up the forehead, round the ears, down to the nape."""
    e = D.face.eye; k = D.w['height'] / 1.75 if D.kind != 'kid' else .93; cz = D.J['head'][2]
    def line(P):
        z = P[:, 2] - cz; x = np.abs(P[:, 0]); a = np.arctan2(x, z); y = np.interp(a, [0, .5, .95, 1.25, 1.50, 1.72, 1.90, 2.15, 2.6, 3.2], np.array([front, front - .002, front - .016, side - .004, *ear, nape + .014, nape + .004, nape]) * k); return P[:, 1] - e[1] - y
    return line


def short_hair(D):
    """What shows of his hair under the cap: the sides, the sideburns and the back of the neck. Greyest at the temples."""
    rng = D.rng = np.random.default_rng(21); f = D.face; line = D.line = LINE['grownup'](D); e = f.eye; solid = H.Head(f.P, f.N); c = np.array([0, e[1] + .03, D.J['head'][2]])
    P, N, h = scalp(D, line, .0052, rng); keep = (P[:, 1] < e[1] + .052) & (h > .009); P, N, h = P[keep], N[keep], h[keep]; n = len(P); az = np.arctan2(np.abs(P[:, 0]), P[:, 2] - c[2]); comb = unit(np.stack([P[:, 0] * 0, -np.ones(n), -.60 * ss(2.4, 1.2, az)], 1) + rng.normal(0, .07, (n, 3))); ln = np.clip(.006 + .20 * h, .007, .019) * rng.uniform(.8, 1.15, n)
    L, O, s = H.grow(solid, P, N, comb, ln, rng, step=.005, gap=.0012 + .050 * np.clip(h, 0, .045) + .0012 * rng.random(n), fall=.3, stiff=.8); wd = np.minimum(rng.uniform(.0050, .0085, n), .55 * ln); segs = np.full(n, 2)
    lanes = np.clip(np.round(3.2 * H.grey(P, D) - .5 + rng.normal(0, .8, n)), 0, 3).astype(int); order = np.argsort(rng.random(n) - 6 * h)
    hair_part(D, 'hair', L, O, s, ln, wd, segs, lanes, order, [(2600, 1), (620, 2), (240, 2), (0, 1)], lambda P, S: head_only(len(P)), centre=c, root=.022, twist=.3, taper=(.80, 1.0, .40), edge=.15)


def boy_hair(D):
    """
    Short at the sides and the back, with his ears out; longer on top and never combed; and a loose fringe pushed
    over to one side, with a gap in it where the forehead shows.

    What makes it untidy, and not a cap with a rough edge, is that hair is untidy by the LOCK: which way one goes,
    how far it stands off and where it bends is drawn once for all the strips in it, and its neighbour does something else.
    """
    rng = D.rng = np.random.default_rng(23); f = D.face; e = f.eye; line = D.line = LINE['kid'](D); solid = H.Head(f.P, f.N); hz = D.J['head'][2]; c = np.array([0, e[1] + .03, hz]); part = .032
    P, N, h = scalp(D, line, .0066, rng)
    # It all runs away from the crown, a little behind the top and to one side. At the crown itself there would be a bald spot, so a few more start just beyond it and cross over.
    swirl, up, _ = solid.out(np.array([[.012, e[1] + .140, hz - .046]]), 0); swirl, up = swirl - up * (up * (swirl - solid.P[nearest(swirl, solid.P)[1][:, 0]])).sum(), up[0]; swirl = swirl[0]
    m = 26; a = np.arange(m) * 2.4; ring = np.stack([np.cos(a), np.zeros(m), np.sin(a)], 1); ring = unit(ring - up * (ring @ up)[:, None]); R = solid.lie(swirl - ring * np.linspace(.002, .012, m)[:, None], 0, 0)
    # And the fringe is thicker than the rest: it is the one place where it all comes together.
    near = np.nonzero((P[:, 2] > hz + .030) & (h < .034) & (np.abs(P[:, 0]) < .060))[0]; more = rng.choice(near, min(150, len(near)), replace=False); n0 = len(P)
    P, N, h, way = np.concatenate([P, P[more], R]), np.concatenate([N, N[more], np.tile(up, (m, 1))]), np.concatenate([h, h[more], line(R)]), np.concatenate([P - swirl, P[more] - swirl, ring * .03]); n = len(P); high = P[:, 1] - e[1]; far = np.linalg.norm(P - swirl, axis=1); r = unit(way - N * (way * N).sum(1)[:, None])
    top = np.maximum(ss(.050, .076, high), ss(.030, .046, P[:, 2] - hz) * ss(.030, .050, high)); fr = ss(.022, .050, P[:, 2] - hz) * ss(.046, .016, h) * top; s_ = np.where(P[:, 0] < part, -1.0, 1.0)
    flow = unit(r + .55 * np.cross(N, r) * ss(.06, .01, far)[:, None]); over = np.stack([np.full(n, -.62), np.full(n, .05), np.full(n, .62)], 1); front = np.stack([np.full(n, -.84), np.full(n, -.10), np.full(n, .52)], 1)
    front[s_ > 0] = (.60, .30, .42)      # (and what starts on the far side of the gap goes up and away from it)
    comb = flow * (1 - .5 * top * (1 - fr) - fr)[:, None] + over * (.5 * top * (1 - fr))[:, None] + front * fr[:, None]
    # The locks, and what each of them has in mind.
    key = P + np.stack([s_ * fr * .02, top * .05, fr * 0], 1); lead, mine = H.locks(key, rng, 210); g = len(lead); turn = rng.normal(0, 1, g)[mine] * (.14 + .34 * top * (1 - fr) + .10 * fr); up_ = rng.random(g)[mine]; t_ = unit(comb - N * (comb * N).sum(1)[:, None]); comb = t_ * np.cos(turn)[:, None] + np.cross(N, t_) * np.sin(turn)[:, None] + rng.normal(0, .06, (n, 3)); each = rng.uniform(.80, 1.22, g)[mine] * rng.uniform(.88, 1.10, n)
    az = np.arctan2(np.abs(P[:, 0]), P[:, 2] - hz); side = np.clip(.009 + .24 * h, .009, .024); ln = (side * (1 - top) + (.044 + .008 * ss(.10, .03, far)) * top * (1 - fr) + np.where(s_ < 0, .058, .028) * fr) * each * np.where(fr > .4, rng.uniform(.74, 1.08, n), 1)
    deep = rng.random(n); gap = .0016 + .0016 * deep + top * (.0016 + .0042 * up_ + .0040 * deep) + .0035 * ss(.10, .03, far); lift = (top * (.07 + .36 * up_ ** 2))[:, None]
    L, O, s = H.grow(solid, P, N, comb, ln, rng, step=.006, gap=gap, fall=np.where((s_ > 0) & (fr > .2), .15, .75), stiff=.84, lift=lift, pull=lambda X, d: .15 * solid.down(X), wave=top * (.0016 + .0040 * rng.random(g)[mine]), pitch=.062, phase=rng.random(g)[mine] * 6.28 + rng.normal(0, .25, n), curls=(.008, .040))
    L, _ = H.gather(L, key, rng, 0, .18 + .22 * top * (1 - .7 * fr), 1.2, (lead, mine)); M = L.shape[1]; q = np.repeat(gap, M); hi = np.tile(s, n); loose = .0015 + np.repeat(top, M) * (.003 + .011 * ss(.012, .050, hi)) * np.repeat(.45 + .9 * up_, M); L = solid.lie(L.reshape(-1, 3), q * .7, q + loose).reshape(L.shape)
    # A strip as wide as it is long is a dab of paint: the short ones are narrow, and right at the edge, where it is clipped closest, there are none and the skin is painted.
    wd = np.minimum(rng.uniform(.0052, .0090, n) * (1 + .15 * top) * (1 - .30 * fr), .30 * ln + .0012); segs = np.round(2 + 3 * top + fr).astype(int); lanes = rng.integers(0, 4, n); score = rng.random(n) + .45 * top + .25 * fr - 9 * ((top < .5) & (h < np.where(P[:, 1] < e[1] + .004, .014, .007))); score[-8:] = 9; order = np.argsort(-score); order = order[score[order] > -5]      # (the last few cover the crown, and are there from however far away)
    hair_part(D, 'hair', L, O, s, ln, wd, segs, lanes, order, [(7200, 1), (1480, 2), (460, 3), (60, 4)], lambda P, S: head_only(len(P)), centre=c, root=.016, twist=.36, taper=(.75, 1.0, .20), edge=.12)


def head_only(n): W = np.zeros((n, len(BONES))); W[:, B['head']] = 1; return W


def hair_part(D, name, L, O, s, ln, wd, segs, lanes, order, levels, weigh, centre=None, twist=.5, taper=(.75, 1.0, .45), edge=.45, root=0.0, early=1.0):
    """
    Hair is thinned out with distance, not simplified: fewer locks, each of them
    wider, with fewer bends. Every level gets its own points, because a strip made
    wider is not the same strip.
    """
    Ps, Ns, Qs, Us, Ss, off, lev = [], [], [], [], [], 0, []
    st = D.rng.bit_generator.state
    for k, (most, skip) in enumerate(levels):
        each = np.maximum(1, segs[order] // skip) * 2; n = int((np.cumsum(each) <= most).sum())
        if n == 0: lev.append(np.zeros((0, 3), int)); continue
        wide = min((len(order) / n) ** .62, 3.4)
        D.rng.bit_generator.state = st; i = order[:n]; P, N, Q, U, S, K = H.ribbons(L[i], O[i], s, ln[i], wd[i] * wide, np.maximum(1, segs[i] // skip), lanes[i], BOX['hair'], D.rng, twist=twist, taper=taper, centre=centre, round_=edge, early=early)
        Ps.append(P); Ns.append(N); Qs.append(Q + off); Us.append(U); Ss.append(S); off += len(P); t = tris_of(Q + off - len(P)); lev.append(t)
    P, N, Q, U, S = (np.concatenate(v) for v in (Ps, Ns, Qs, Us, Ss)); p = D.add(name, P, weigh(P, S), Q, Q, U, LAYER['HAIR'], rough=.5, N=N, two=True, count=None); p.levels = lev
    # A lock of hair is dark for its first few centimetres. Of short hair that is all of it, and every lock would
    # run from dark to light and lie on the next like a roof tile: so short hair is told it is already some way out.
    p.along = S + root; return p


def long_hair(D):
    """
    Long, thick and wavy, parted well over to one side. From the parting it sweeps across the forehead and down
    past the other cheek; most of the rest lies on her back, and a loose mass of it comes forward over that shoulder.

    Hair like this goes in locks: a few dozen of them, every hair in one keeping
    company with the rest all the way down. So each lock is drawn first, as the few
    places it passes through - over the head, past the ear, in toward the neck, off
    the shoulder - and then filled with strips that start where hair starts and
    come together at the tip, though never quite: pulled right in they were two ropes.
    """
    rng = D.rng = np.random.default_rng(22); f = D.face; e = f.eye; J = D.J; line = D.line = LINE['redhead'](D); px = D.parting = PARTING; c = np.array([0, e[1] + .028, J['head'][2] + .004]); X = D.top
    polo_ = [p for p in D.parts if p.name == 'polo'][0]; jn = normals(X, [p for p in D.parts if p.name == 'jumper'][0].fine[1]); solid = H.Head(np.concatenate([f.P, X[::2], polo_.P]), np.concatenate([f.N, jn[::2], polo_.N])); nk, chin = J['neck'][1], e[1] - .105
    hp = f.P; hd = unit(hp - c); hr = np.linalg.norm(hp - c, axis=1)
    def scalp_r(d): a = np.maximum(d @ hd.T, 0) ** 90; return (a * hr).sum(-1) / np.maximum(a.sum(-1), 1e-9)
    polar = lambda az, y: np.stack([np.sin(az), np.full(np.shape(az), y), np.cos(az)], -1)
    def surface(x, y, front):
        """How far forward, or back, she is at a place, clothes and all."""
        m = (np.abs(X[:, 0] - x) < .03) & (np.abs(X[:, 1] - y) < .02) & ((X[:, 2] > 0) == front); return (X[m, 2].max() if front else X[m, 2].min()) if m.any() else (.10 if front else -.10)
    P, N, h = scalp(D, line, .0092, rng)
    # Two close rows along the parting, one going each way, or the head shows through a seam two fingers wide.
    t = np.repeat(np.linspace(.75, 2.35, 40), 2) + rng.normal(0, .015, 80); w = unit(np.stack([np.tile([-.0030, .0030], 40) + px, np.sin(t) * .1, np.cos(t) * .1], 1)); R = c + w * scalp_r(w)[:, None]; keep = line(R) > .002; R, w = R[keep], w[keep]; P, N = np.concatenate([P, R]), np.concatenate([N, w]); h = np.concatenate([h, line(R)])
    mine = (P[:, 0] < px) & (P[:, 0] > px - .052) & (P[:, 2] - c[2] > .030); Pb, Nb = P[mine], N[mine]; P, N, h = P[~mine], N[~mine], h[~mine]; q = P - c; az0 = np.arctan2(q[:, 0], q[:, 2]); sd = np.where((P[:, 0] > px) | ((q[:, 2] < -.03) & (P[:, 0] > 0)), 1.0, -1.0); top = ss(.02, .085, q[:, 1]); front = ss(-.02, .06, q[:, 2])
    # A parting stops at the crown. Behind that the two sides cross over each other, or from in front there is a notch in the top of her head.
    over = (np.abs(P[:, 0] - px) < .026) & (q[:, 2] < .022) & (q[:, 1] > .05) & (rng.random(len(P)) < .55); sd = np.where(over, -sd, sd)
    # Where round the head it goes past the ears: the front of it goes back, to leave the face.
    az = sd * np.clip(np.maximum(np.abs(az0), 1.02 + .50 * front + rng.normal(0, .07, len(P))), 0, 3.05); az = az + np.where(np.abs(az0) > 2.35, rng.normal(0, .20, len(P)), 0); fan = 1.15 + 1.95 * ss(.085, -.07, q[:, 2]); az = az * (1 - top) + sd * (fan + rng.normal(0, .09, len(P))) * top     # what starts beside the parting fans out, neighbours together
    n = len(P); deep = np.clip(.78 * ss(-.055, .092, q[:, 1]) + .22 * rng.random(n), 0, 1)     # 0 next to the neck, 1 on the outside: what starts higher up lies on top
    d0 = unit(q); d3 = unit(polar(az, -.42)); out = .004 + .014 * deep
    def arc(t): w = d0 * (1 - t) + d3 * t; w = w + np.array([0, .62, -.10]) * (t * (1 - t) * 4 * np.maximum(.20 * top, .24 * front))[:, None]; w = unit(w); return c + w * (scalp_r(w) + (.004 + (out * (1 - .25 * top) + .004 * top + .003 * front) * min(1, t * 1.6) + .008 * top * np.where(sd < 0, 1.0, .5) * np.sin(np.pi * min(1, t * 1.25))))[:, None]
    # Over the one shoulder nearly everything that starts in front of the ear and some from behind it; over the other, a lock or two.
    s = np.sign(az); goes = np.where(s < 0, (np.abs(az) < rng.normal(1.95, .22, n)) & (rng.random(n) < .88), np.zeros(n, bool)); fr = np.where(goes, 1.0, 0.0)
    # Neighbours stay neighbours all the way down: what goes past her ear nearest the face hangs innermost. Dealt out by chance they crossed over each other at the shoulder like a dropped box of pencils.
    spread = np.clip(np.where(goes, (np.abs(az) - 1.0) / .95, (3.05 - np.abs(az)) / 1.45) + rng.normal(0, .085, n), 0, 1)
    neck = np.stack([s * np.where(goes, .064 + .034 * deep + .012 * (spread - .5), (.072 + .026 * deep) * np.sign(np.sin(np.abs(az))) * np.abs(np.sin(az)) ** .8), np.full(n, nk + .050) + rng.normal(0, .010, n), np.where(goes, c[2] + .026 - .040 * spread, c[2] - .030 - .058 * np.abs(np.cos(az)) - .022 * deep)], 1)
    xs = np.where(goes, .046 + .092 * spread, -.030 + .165 * spread ** .9); ys = np.where(goes, nk - .075, nk - .060); zs = np.array([surface(a * b, y, g) for a, b, y, g in zip(xs, s, ys, goes)]); sh = np.stack([s * xs, ys, zs + np.where(goes, 1, -1) * (.008 + .026 * deep)], 1)
    yt = np.where(goes, 1.190, 1.150) + rng.normal(0, .040, n) + .06 * (1 - deep) * rng.random(n); xt = xs * np.where(goes, .94, 1.0) + rng.normal(0, .007, n); zt = np.array([surface(a * b, y, g) for a, b, y, g in zip(xt, s, yt, goes)]); tip = np.stack([s * xt, yt, zt + np.where(goes, 1, -1) * (.012 + .026 * deep)], 1)
    C = np.stack([P - N * .003, arc(.28), arc(.62), arc(1.0), neck, sh, tip], 1)
    # What falls across the forehead: a sheet of it, its near edge over the end of the brow and its far edge up where the rest begins.
    i = rng.permutation(len(Pb))[:78]; m = len(i); r = Pb[i]; v = ss(.085, .030, r[:, 2] - c[2]) * .75 + .25 * rng.random(m); one = np.ones(m); zc = surface(-.07, nk - .09, True); wide = np.clip(.10 + .75 * v + rng.normal(0, .10, m), 0, 1)
    # It stands up off the parting first, two fingers high, comes over in a curve, and is well clear of her cheek by the time it is beside it.
    big = np.stack([r - Nb[i] * .003, r + np.stack([-.020 * one, .004 + .013 * v, .012 * (1 - v) + .004], 1), np.stack([-.036 - .008 * v, e[1] + .050 + .046 * v, e[2] + .018 - .036 * v], 1), np.stack([-.071 - .012 * v, e[1] + .014 + .038 * v, e[2] - .004 - .042 * v], 1), np.stack([-.094 - .010 * v, chin + .050 + .004 * v, e[2] - .026 - .036 * v], 1), np.stack([-.056 - .070 * wide, (nk - .060) * one, max(zc + .012, e[2] - .038) + .010 * v], 1), np.stack([-.046 - .078 * wide, 1.175 * one, surface(-.07, 1.175, True) + .020 + .010 * v], 1)], 1)
    big[:, 1:] += (rng.normal(0, 1, (m, 7, 3)) * np.array([.0050, .0060, .0045]))[:, 1:] * np.array([.5, .8, 1, 1.2, 1.3, 1.0])[None, :, None]; big[:, -1, 1] += rng.normal(0, .034, m)
    C = np.concatenate([C, big]); key = np.concatenate([np.stack([az * .9, fr * 2.5, deep * .8, spread * .7], 1), np.stack([9 + 0 * v, 0 * v, v * .9, wide * 1.1], 1)]); deep = np.concatenate([deep, .75 + .25 * v])
    # Sixty or so locks. Every strip in one leans toward the one in the middle of it, more and more, and lets go of it again at the end; and they all wave together.
    lead, lock = H.locks(key, rng, 72); K = np.array([0, .04, .10, .18, .28, .34, .40])[None, :, None]; C = C * (1 - K) + C[lead[lock]] * K; STEPS = 52; g = len(lead)
    L, ln = H.through(C, STEPS); flat = L.reshape(-1, 3); gaps = np.repeat(.004 + .012 * deep, STEPS)
    for _ in range(2): flat = solid.out(flat, gaps)[0]; L = flat.reshape(L.shape); L[:, 1:-1] = (L[:, :-2] + 2 * L[:, 1:-1] + L[:, 2:]) / 4; flat = L.reshape(-1, 3)
    axis = lambda p: np.array([0, min(p[1], c[1]), c[2] - .01 if p[1] > nk else .0]); cen = np.stack([L[..., 0] * 0, np.minimum(L[..., 1], c[1]), np.where(L[..., 1] > nk, c[2] - .01, 0)], 2); O = unit(L - cen); O = unit(O * np.array([1, .6, 1.25])); T = unit(np.gradient(L, axis=1)); side = unit(np.cross(T, O)); u = np.linspace(0, 1, STEPS)[None] * ln[:, None]
    # Waves: hardly any over the head, and big loose ones by the time it is past the shoulder.
    # (Her whole head of hair waves together, each lock only a little before or after the next: dealt out by chance they cancel each other and it hangs straight.)
    ph = 2.2 * ss(-.10, .10, L[:, -1, 0]) + (rng.normal(0, .45, g))[lock] + rng.normal(0, .08, len(L)); wl = (.158 + .026 * rng.random(g))[lock]; am = (ss(.09, .20, u) * .55 + ss(.20, .36, u) * .45) * (.0210 + .0090 * rng.random(g)[lock])[:, None]; a = ph[:, None] + 2 * np.pi * u / wl[:, None]; L = L + side * (am * np.sin(a))[..., None] + O * (am * (.30 + (.30 + .60 * np.abs(O[..., 0])) * ss(.03, -.05, L[..., 1] - e[1])) * np.cos(a))[..., None]
    L = solid.out(L.reshape(-1, 3), np.repeat(.003 + .010 * deep, STEPS))[0].reshape(L.shape)
    # Hair leaves a parting nearly flat and is at its full height only a few fingers on. Standing up at once it made a ditch of the parting, and
    # from in front of the other ear you looked along that and saw the mountain through her head.
    F = L.reshape(-1, 3); most = .0050 + .036 * ss(.003, .046, np.abs(F[:, 0] - px)) + .002 * ss(.030, .004, F[:, 2] - c[2]) + .2 * ss(e[1] + .060, e[1] + .030, F[:, 1]); L = solid.lie(F, .0025, most).reshape(L.shape)
    # Each is given its own length along the same number of places. Those at the near edge of what crosses her forehead are fine ones, and no two of them lie along the same line.
    N_ = len(L); wd = rng.uniform(.011, .019, N_); wd[:n] *= (.45 + .55 * ss(.003, .020, h)) * np.where(over, .8, 1); wd[n:] *= .42 + .58 * ss(.10, .45, v); segs = np.clip(np.round(ln / .025).astype(int), 5, 20); lanes = np.clip(np.floor(deep * 2.6 + rng.random(N_) * 1.6), 0, 3).astype(int); score = rng.random(N_) * .8 + deep * 1.1 + np.r_[.40 * over, np.full(m, .45)]; order = np.argsort(-score)
    # And the ones that will not lie down: a few fine hairs over the top of her head, that you see when the light is behind them.
    # (Each goes the way the hair under it goes, a finger's breadth above it, and comes away a little more toward its end.)
    k = 26; i = rng.choice(np.nonzero(P[:, 1] > e[1] + .085)[0], k); t = np.linspace(0, 1, STEPS)[None, :, None]; Lf = L[i] * 1.0; cut_ = rng.uniform(.16, .34, k); Lf = np.stack([np.stack([np.interp(np.linspace(0, cut_[a] * (STEPS - 1), STEPS), np.arange(STEPS), Lf[a, :, b]) for b in range(3)], 1) for a in range(k)]); up_ = unit(Lf - c); bow = rng.uniform(.003, .008, k)[:, None, None]; Lf = Lf + up_ * (.002 + bow * np.sin(t * rng.uniform(1.6, 2.9, k)[:, None, None])) + rng.normal(0, .010, (k, 1, 3)) * t ** 2; Of = up_; lf = np.linalg.norm(np.diff(Lf, axis=1), axis=2).sum(1); L, O = np.concatenate([L, Lf]), np.concatenate([O, Of])
    ln = np.r_[ln, lf]; wd = np.r_[wd, rng.uniform(.0030, .0050, k)]; segs = np.r_[segs, np.full(k, 5)]; lanes = np.r_[lanes, np.full(k, 3)]; at = int((np.cumsum(segs[order] * 2) <= 10000 - k * 10).sum()); order = np.r_[order[:at], np.arange(N_, N_ + k), order[at:]]
    def weigh(Q, along):
        y = Q[:, 1]; t = ss(nk + .060, nk - .055, y); W = np.zeros((len(Q), len(BONES))); W[:, B['head']] = 1 - t; fr = ss(-.01, .04, Q[:, 2] - .02); L_ = (Q[:, 0] > 0) * fr; R_ = (Q[:, 0] <= 0) * fr; W[:, B['swingL']] = t * L_; W[:, B['swingR']] = t * R_; W[:, B['swing']] = t * (1 - fr); return W
    hair_part(D, 'hair', L, O, None, ln, wd, segs, lanes, order, [(10000, 1), (2500, 2), (900, 3), (150, 5)], weigh, centre=axis, twist=.12, taper=(.55, 1.0, .22), early=1.45, edge=.14)


PARTING = .034                     # how far over to one side it is, metres


# ------------------------------------------------------------------------ kid
def kid(D):
    J = D.J; low = D.shoes('shoes06', count=(760, 220, 100, 34)); px, P, W = D.suit('male_casualsuit02', 1.0); uv = into(px['uv'], BOX['cloth'], bounds=ONE); q, u = px['quads'], px['uvq']; hip, kn, an = J['pelvis'][1], J['shinL'][1], J['footL'][1]
    # Wide trousers that stop at the calf.
    p, w, qq, uu = piece(P, W, q, u, 1); stop = an + .085; c = p[qq].mean(1); p, w, qq, uu, _ = cut(p, w, qq, uu, c[:, 1] > stop)
    def wide(P, Wo, N):
        k = ss(hip - .02, kn + .05, P[:, 1]); P = P.copy()
        for s, sg in (('L', 1), ('R', -1)):
            m = P[:, 0] * sg > 0; a, b = J['thigh' + s], J['foot' + s]; t = np.clip((a[1] - P[m, 1]) / (a[1] - b[1]), 0, 1)[:, None]; o = a + (b - a) * t; d = (P[m] - o) * [1, 0, 1]; r = np.linalg.norm(d, axis=1, keepdims=True); R = np.maximum(r, .046 + .026 * k[m][:, None]); P[m] = o + d / np.maximum(r, 1e-6) * (r + (R - r) * k[m][:, None]) + np.array([sg * .006, 0, 0]) * k[m][:, None]
        return P
    light, fine, Wo, X, Wf = D.hang(p, w, qq, uu, uv, lambda P, Wo: .035 * ss(hip, hip - .1, P[:, 1]) + .05 * np.exp(-((P[:, 1] - kn) / .05) ** 2), lambda P, Wo: .05 * ss(hip, kn, P[:, 1]), lambda P, Wo: (P[:, 1] > hip - .01).astype(float), thick=.007, puff=.003, legs=True, arms=False, shape=wide, bend=.35, reach=1.0, wobble=.002, tether=.02)
    t = D.add('trousers', light, Wo, qq, uu, uv, LAYER['CANVAS'], rough=.93, fine=fine, count=(1400, 620, 300, 120)); D.cover(X, fq(fine))
    # The jacket: cut wide, drawn in by the belt, open below it.
    p, w, qq, uu = piece(P, W, q, u, 0); nk = J['neck'][1]; hem = p[:, 1].min(); by = hip + .075; D.belty = by; D.hem = hem
    def loose(P, Wo, N):
        a = D.arm(Wo); s = D.sleeve(P); P = P + N * (.006 + .016 * a * ss(.15, .9, s) + .004 * (1 - a))[:, None]; d = ss(by, hem, P[:, 1]) * (1 - a); P[:, 1] -= .085 * d; P[:, 0] *= 1 + .16 * d; P[:, 2] = .01 + (P[:, 2] - .01) * (1 + .18 * d); return P
    light, fine, Wo, X, Wf = D.hang(p, w, qq, uu, uv, lambda P, Wo: .05 * D.arm(Wo) + .05 * (1 - D.arm(Wo)) * np.exp(-((P[:, 1] - by - .05) / .06) ** 2) + .05 * D.arm(Wo) * np.exp(-((D.sleeve(P) - .53) / .15) ** 2), lambda P, Wo: .04 - .18 * (1 - D.arm(Wo)) * np.exp(-((P[:, 1] - by) / .022) ** 2) + .05 * (1 - D.arm(Wo)) * ss(by - .03, by - .08, P[:, 1]), lambda P, Wo: (P[:, 1] > nk - .03).astype(float), thick=.007, shape=loose, bend=.45, reach=1.05, tether=.02, wobble=.0025, steps=55)
    Wo = ride(D, light, Wo, by - .03, by - .11, .92); j = D.add('jacket', light, Wo, qq, uu, uv, LAYER['CANVAS'], rough=.93, fine=fine, count=(2408, 980, 500, 200)); j.fab = j.metres(D.axis(light, Wo)); D.jacket = j; D.cover(X, fq(fine)); D.top, D.topW = X, Wf
    lapels(D, X, Wf, fine); belt(D, X, Wf, fine)
    D.skin(calf=(an + .01, stop + .05)); D.eyes(); D.lashes(); D.teeth(); boy_hair(D)
    return low


def onto(X, N, p, d, gap):
    """Slides points along d until they rest on a surface: the farthest of it that is anywhere near the line."""
    out = []
    for a in p:
        r = X - a; t = r @ d; off = np.linalg.norm(r - t[:, None] * d, axis=1); k = off < .012; k = k if k.any() else off < .03; out.append(a + d * ((t[k] - off[k] * .2).max() + gap if k.any() else 0))
    return np.array(out)


def lapels(D, X, Wf, fine):
    """One long band: round the back of the neck, down both sides, his left side over his right."""
    J = D.J; nk = J['neck'][1]; x, y, w, h = BOX['extra']; cz = J['neck'][2]; r = ring_radius(X, np.array([0, 0, cz]), 1, [0, 1.57, 3.14], nk - .03, nk + .02); cross = np.array([0, nk - .105]); end = D.belty - .115
    for k, sg in ((0, -1), (1, 1)):                          # the one underneath first
        # Seen from the front, the middle line of the band: shoulder, breastbone, far hip, and straight down.
        pts = np.array([[sg * .052, nk + .012], [sg * .047, nk - .030], [sg * .022, nk - .080], [-sg * .016, nk - .140], [-sg * .052, D.belty + .01], [-sg * .060, D.belty - .03], [-sg * .062, end]]); t = np.linspace(0, 1, 15); tt = np.linspace(0, 1, len(pts)); mid = np.stack([np.interp(t, tt, pts[:, 0]), np.interp(t, tt, pts[:, 1])], 1)
        for _ in range(2): mid[1:-1] = (mid[:-2] + 2 * mid[1:-1] + mid[2:]) / 4
        tan = unit(np.gradient(mid, axis=0)); side = np.stack([tan[:, 1], -tan[:, 0]], 1); rows = []
        for s, g in ((-1, .0), (-.9, .005), (0, .0062), (.9, .005), (1, .0)):
            a = mid + side * s * .0175; A = np.stack([a[:, 0], a[:, 1], np.zeros(len(a))], 1); rows.append(onto(X, None, A, np.array([0, 0, 1.0]), g + .003 * k + .001))
        G = np.array(rows).transpose(1, 0, 2)
        for _ in range(2): G[1:-1, :, 2] = (G[:-2, :, 2] + 2 * G[1:-1, :, 2] + G[2:, :, 2]) / 4
        D.strap('lapel%d' % k, G, (x + 146 * k, y, 142, 34), LAYER['CANVAS'], near=(X, Wf), rough=.9, count=(112, 76, 36, 14))
    # Round the back it goes from the top of one to the top of the other, standing up against his neck.
    P_, N_ = D.face_under(); solid = H.Head(P_, N_); ends = [[p for p in D.parts if p.name == 'lapel%d' % k][0].P.reshape(15, 5, 3) for k in (1, 0)]; tl, tr = ends[0][0], ends[1][0]; tr = tr[::-1]
    way = np.array([[.058, nk + .012, cz + .010], [.050, nk + .022, cz - .026], [.028, nk + .028, cz - .048], [0, nk + .030, cz - .054], [-.028, nk + .028, cz - .048], [-.050, nk + .022, cz - .026], [-.058, nk + .012, cz + .010]]); mid = H.through(np.concatenate([tl[2:3], way, tr[2:3]])[None], 19)[0][0]; rows = []
    for j, p in enumerate(mid):
        o = unit((p - [0, p[1], cz]) * [1, 0, 1]); w = min(j, 18 - j) / 18 * 2; row = [p - [0, .046, 0] + o * .020 * w, p - [0, .030, 0] + o * .019 * w, p + o * .005 * w, p + [0, .016, 0] + o * .003 * w, p + [0, .018, 0] - o * .002 * w]; e_ = tl if j < 9 else tr; k = ss(.0, .35, w); rows.append(np.array(row) * k + e_ * (1 - k))
    G = np.array(rows); sh = G.shape; G = solid.out(G.reshape(-1, 3), .0045)[0].reshape(sh); D.strap('lapelback', G, (x, y + 38, 142, 34), LAYER['CANVAS'], near=(X, Wf), rough=.9, count=(144, 90, 44, 12))


def belt(D, X, Wf, fine):
    """Red, twice round, a flat knot in front and two ends that swing."""
    by = D.belty; x, y, w, h = BOX['extra']; n = 28; az = np.linspace(0, 2 * np.pi, n + 1); c = np.array([0, 0, .012]); trunk = X[D.arm(Wf) < .2]; R = ring_radius(trunk, c, 1, az, by - .016, by + .016, .32); R[-1] = R[0]
    for _ in range(3): R[:-1] = (np.roll(R[:-1], 1) + 2 * R[:-1] + np.roll(R[:-1], -1)) / 4; R[-1] = R[0]
    rows = []
    for dy, g in ((-.0190, .0), (-.0175, .0065), (-.001, .0075), (.0005, .0058), (.002, .0075), (.0175, .0065), (.0190, .0)): r = R + g; rows.append(np.stack([c[0] + r * np.sin(az), np.full(n + 1, by + dy) - .004 * np.cos(az), c[2] + r * np.cos(az)], 1))
    G = np.array(rows).transpose(1, 0, 2); D.strap('belt', G, (x, y + 76, 286, 34), LAYER['WEAVE'], near=(X, Wf), rough=.75, count=(336, 168, 84, 28))
    z = c[2] + R[0] + .007; W1 = np.zeros((1, len(BONES))); W1[0, B['pelvis']] = .6; W1[0, B['spine']] = .4
    # The knot: a flat bundle, wider than it is tall, one band over the front of it.
    th = np.linspace(0, 2 * np.pi, 9); rows = []
    for s, r, d in ((-1, .30, .6), (-.8, .85, .9), (-.35, 1.0, 1), (.35, 1.0, 1), (.8, .85, .9), (1, .30, .6)): rows.append(np.stack([np.full(9, s * .0235) + .004 * np.cos(th) * s, by - .003 + .019 * r * np.cos(th) - .005 * s, z + .004 + .0125 * d * np.sin(th)], 1))
    D.strap('knot', np.array(rows), (x, y + 114, 92, 46), LAYER['WEAVE'], closed=True, Wo=np.repeat(W1, 54, 0), rough=.75, count=(80, 44, 20, 8))
    for s, k, L, lean in ((1, 'L', .185, .18), (-1, 'R', .165, .26)):
        t = np.linspace(0, 1, 7); rows = []
        for e in (-1, 0, 1): rows.append(np.stack([s * (.010 + lean * L * t) + e * .0175 * (1 - .15 * (1 - t)), by - .012 - L * t, z + .004 + .010 * np.sin(t * 2.6) + .0035 * (1 - abs(e))], 1))
        G = np.array(rows).transpose(1, 0, 2); W2 = np.zeros((21, len(BONES))); W2[:, B['swing' + k]] = 1; D.strap('end' + k, G, (x + 96 + (95 if s > 0 else 0), y + 114, 92, 46), LAYER['WEAVE'], Wo=W2, rough=.75, two=True, count=(24, 12, 8, 4))
    D.J['swingL'] = np.array([.010, by - .012, z]); D.J['swingR'] = np.array([-.010, by - .012, z])


LINE = {'grownup': lambda D: hairline(D, side=.016, nape=-.046, ear=(-.014, .013, -.010)), 'redhead': lambda D: hairline(D, front=.066, side=.016, nape=-.060), 'kid': lambda D: hairline(D, front=.064, side=.024, nape=-.054, ear=(-.004, .020, -.012))}
def under(D, P):
    """
    What is under the hair, as hair: the scalp itself, painted like it, and standing off the skull as far as the undermost hair does.
    A strip seen along its edge is nothing, so over the top of a head that had only strips on it the sky came through in patches.
    """
    most = {'grownup': 0, 'redhead': .0040, 'kid': .0070}[D.kind]
    if not most: return P
    e = D.face.eye; c = np.array([0, e[1] + .03, D.J['head'][2]]); k = ss(.006, .034, D.line(P)) * ss(.020, .070, P[:, 1] - e[1])
    if D.kind == 'redhead': k = k * ss(.012, .045, np.abs(P[:, 0] - D.parting))
    return P + unit(P - c) * (most * k)[:, None]


MAKE = {'grownup': grownup, 'redhead': redhead, 'kid': kid}
HAIR = {'grownup': short_hair, 'redhead': long_hair, 'kid': boy_hair}
