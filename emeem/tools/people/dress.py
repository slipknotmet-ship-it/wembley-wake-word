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
    cap(D); short_hair(D, dark=True)
    return low


def fq(fine): T = fine[1]; n = len(T) // 2; return np.stack([T[:n, 0], T[:n, 1], T[:n, 2], T[n:, 2]], 1)
def fine_quads(X, fine): return fq(fine)


BRIM = .092                        # how far it reaches out, metres: a real one is .07, and nobody sees a real one at ten metres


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
    a = np.linspace(-1.16, 1.16, 17); base = np.stack([np.interp(a % (2 * np.pi), az, R) * np.sin(a), np.interp(a % (2 * np.pi), az, rim) + .002, cz + np.interp(a % (2 * np.pi), az, R) * np.cos(a)], 1); prof = []
    for o, lift in ((-.06, .004), (.25, .001), (.55, 0), (.85, 0), (1, -.0015), (.985, -.0045), (.55, -.0040), (-.06, .0005)):
        # It leaves the cap nearly level in the middle, turns down at the sides, and drops a little as it goes out.
        L = BRIM * np.maximum(np.cos(a * 1.27), 0) ** .50; out = np.stack([np.sin(a) * .30, a * 0, np.ones(len(a))], 1); X = base + out * (L * o)[:, None]; X[:, 1] += lift - .20 * L * max(o, 0) - .80 * L * max(o, 0) * np.abs(a) ** 2; prof.append(X)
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


def hairline(D, front=.066, side=.02, nape=-.072):
    """Above 0 where hair grows: up the forehead, round the ears, down to the nape."""
    e = D.face.eye; k = D.w['height'] / 1.75 if D.kind != 'kid' else .93; cz = D.J['head'][2]
    def line(P):
        z = P[:, 2] - cz; x = np.abs(P[:, 0]); a = np.arctan2(x, z); y = np.interp(a, [0, .5, .95, 1.25, 1.50, 1.75, 2.0, 2.5, 3.2], np.array([front, front - .002, front - .016, side - .004, -.012, .012, -.022, nape + .01, nape]) * k); return P[:, 1] - e[1] - y
    return line


def short_hair(D, dark):
    """What shows of his hair under the cap: the sides, the sideburns and the back of the neck. Or for the kid, all of it."""
    rng = D.rng; f = D.face; line = hairline(D, nape=-.060) if dark else hairline(D, front=.058, nape=-.062); D.line = line; e = f.eye; solid = H.Head(f.P, f.N); c = np.array([0, e[1] + .03, D.J['head'][2]])
    if dark:
        P, N, h = scalp(D, line, .0066, rng); keep = (P[:, 1] < e[1] + .052); P, N, h = P[keep], N[keep], h[keep]; az = np.arctan2(np.abs(P[:, 0]), P[:, 2] - c[2]); comb = unit(np.stack([P[:, 0] * 0, -np.ones(len(P)), -.55 * ss(2.4, 1.2, az)], 1)); ln = np.clip(.020 + .28 * h, .014, .036) * rng.uniform(.8, 1.2, len(P))
        L, O, s = H.grow(solid, P, N, comb, ln, rng, step=.006, gap=.0024 + .025 * np.clip(h, 0, .06) + .0025 * rng.random(len(P)), fall=.3, stiff=.8); L, _ = H.gather(L, P, rng, 90, .5, 1.3); wd = rng.uniform(.0075, .0125, len(P)); segs = np.full(len(P), 2)
    else:
        # It all runs away from the crown, a little behind the top and to one side; what starts nearer the crown lies over what starts further down, like tiles.
        # At the crown itself there would be a bald spot, so a few more start just beyond it and cross over.
        P, N, h = scalp(D, line, .0076, rng); swirl, up, _ = solid.out(np.array([[.012, e[1] + .140, D.J['head'][2] - .046]]), 0); swirl, up = swirl - up * (up * (swirl - solid.P[nearest(swirl, solid.P)[1][:, 0]])).sum(), up[0]; swirl = swirl[0]
        a = np.arange(26) * 2.4; ring = np.stack([np.cos(a), np.zeros(26), np.sin(a)], 1); ring = unit(ring - up * (ring @ up)[:, None]); across = np.linspace(.002, .012, 26)[:, None]; R = solid.lie(swirl - ring * across, 0, 0); P, N, h = np.concatenate([P, R]), np.concatenate([N, np.tile(up, (26, 1))]), np.concatenate([h, line(R)]); way = np.concatenate([P[:-26] - swirl, ring * .03])
        r = way - N * (way * N).sum(1)[:, None]; far = np.linalg.norm(P - swirl, axis=1); r = unit(r); flow = unit(r + .55 * np.cross(N, r) * ss(.06, .01, far)[:, None]); fr = ss(-.01, .06, P[:, 2] - c[2]) * ss(.0, .05, P[:, 1] - e[1])
        side = np.tile([.42, -.35, .84], (len(P), 1)); comb = unit(flow * (1 - fr * .55)[:, None] + side * (fr * .55)[:, None] + np.array([0, -.25, 0]) + rng.normal(0, .085, (len(P), 3)))
        top = ss(.02, .07, P[:, 1] - e[1]); ln = (.034 + .030 * top + .006 * fr) * rng.uniform(.70, 1.25, len(P)) * np.clip(.45 + h / .03, .45, 1); over = ss(.16, .03, far); gap = .0025 + .0065 * over + .0045 * rng.random(len(P)) + .010 * np.maximum(rng.random(len(P)) - .80, 0) / .2; L, O, s = H.grow(solid, P, N, comb, ln, rng, step=.007, gap=gap, fall=.60, stiff=.82, lift=.0, pull=lambda X, d: .16 * solid.down(X))
        L, _ = H.gather(L, P, rng, 130, .62, 1.3); q = np.repeat(gap, L.shape[1]); hi = np.tile(s, len(L)); loose = (.003 + .017 * np.repeat(ss(.03, .07, far), L.shape[1])) * ss(.01, .05, hi) + np.repeat(ss(.06, .10, far), L.shape[1]) * .05; L = solid.lie(L.reshape(-1, 3), q * .8, q + .003 + loose).reshape(L.shape); wd = rng.uniform(.009, .017, len(P)); segs = np.full(len(P), 3)
    lanes = rng.integers(0, 4, len(P)); order = rng.permutation(len(P))
    if not dark: order = np.concatenate([order[order >= len(P) - 8], order[order < len(P) - 8]])      # and these few are there from however far away
    hair_part(D, 'hair', L, O, s, ln, wd, segs, lanes, order, [(2600, 1), (620, 2), (240, 2), (0, 1)] if dark else [(5600, 1), (1250, 2), (420, 3), (60, 3)], lambda P, S: head_only(len(P)), centre=c, root=.014, twist=.5 if dark else .2, taper=(.75, 1.0, .45) if dark else (.8, 1.0, .5), edge=.45 if dark else .08)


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
    Long, thick and wavy, parted on one side, over the shoulders; and one big lock
    of it that always ends up in front.

    Hair like this goes in locks: a few dozen of them, every hair in one keeping
    company with the rest all the way down. So each lock is drawn first, as the few
    places it passes through - over the head, past the ear, in toward the neck, off
    the shoulder - and then filled with strips that start where hair starts and
    come together at the tip.
    """
    rng = D.rng; f = D.face; e = f.eye; J = D.J; line = D.line = LINE['redhead'](D); px = D.parting = .024; c = np.array([0, e[1] + .028, J['head'][2] + .004]); X = D.top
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
    mine = (P[:, 0] < px) & (P[:, 0] > px - .050) & (P[:, 2] - c[2] > .030); Pb, Nb = P[mine], N[mine]; P, N, h = P[~mine], N[~mine], h[~mine]; q = P - c; az0 = np.arctan2(q[:, 0], q[:, 2]); sd = np.where((P[:, 0] > px) | ((q[:, 2] < -.03) & (P[:, 0] > 0)), 1.0, -1.0); top = ss(.02, .085, q[:, 1]); front = ss(-.02, .06, q[:, 2])
    # Where round the head it goes past the ears: the front of it goes back, to leave the face.
    az = sd * np.clip(np.maximum(np.abs(az0), 1.02 + .50 * front + rng.normal(0, .07, len(P))), 0, 3.05); az = az + np.where(np.abs(az0) > 2.35, rng.normal(0, .20, len(P)), 0); fan = 1.15 + 1.95 * ss(.085, -.07, q[:, 2]); az = az * (1 - top) + sd * (fan + rng.normal(0, .09, len(P))) * top     # what starts beside the parting fans out, neighbours together
    C, B_, kind = [], [], []; n = len(P); deep = np.clip(.78 * ss(-.055, .092, q[:, 1]) + .22 * rng.random(n), 0, 1)     # 0 next to the neck, 1 on the outside: what starts higher up lies on top
    d0 = unit(q); d3 = unit(polar(az, -.42)); out = .004 + .012 * deep
    def arc(t): w = d0 * (1 - t) + d3 * t; w = w + np.array([0, .62, -.10]) * (t * (1 - t) * 4 * np.maximum(.20 * top, .24 * front))[:, None]; w = unit(w); return c + w * (scalp_r(w) + (.004 + (out + .006 * top + .003 * front) * min(1, t * 1.6)))[:, None]
    goes = (np.abs(az) < rng.normal(1.85, .15, n)) & (rng.random(n) < .92); fr = np.where(goes, 1.0, 0.0); s = np.sign(az); spread = rng.uniform(0, 1, n)
    neck = np.stack([s * np.where(goes, .066 + .022 * deep, (.072 + .018 * deep) * np.sign(np.sin(np.abs(az))) * np.abs(np.sin(az)) ** .8), np.full(n, nk + .055) + rng.normal(0, .006, n), np.where(goes, c[2] + .012 + .020 * spread, c[2] - .030 - .058 * np.abs(np.cos(az)) - .016 * deep)], 1)
    xs = np.where(goes, .060 + .064 * spread, -.024 + .135 * spread ** .9); ys = np.where(goes, nk - .075, nk - .060); zs = np.array([surface(a * b, y, g) for a, b, y, g in zip(xs, s, ys, goes)]); sh = np.stack([s * xs, ys, zs + np.where(goes, 1, -1) * (.008 + .022 * deep)], 1)
    yt = np.where(goes, 1.215, 1.165) + rng.normal(0, .034, n) + .05 * (1 - deep) * rng.random(n); xt = xs * np.where(goes, .90, 1.0) + rng.normal(0, .006, n); zt = np.array([surface(a * b, y, g) for a, b, y, g in zip(xt, s, yt, goes)]); tip = np.stack([s * xt, yt, zt + np.where(goes, 1, -1) * (.012 + .022 * deep)], 1)
    C = np.stack([P - N * .003, arc(.28), arc(.62), arc(1.0), neck, sh, tip], 1)
    # The big one: up from beside the parting, over the end of the brow and down the front.
    i = rng.permutation(len(Pb))[:34]; m = len(i); j = rng.normal(0, 1, (m, 7, 3)) * np.array([.0055, .004, .005]); r = Pb[i]; zc = surface(-.07, nk - .09, True)
    big = np.stack([r - Nb[i] * .003, r + np.array([-.016, .007, .006]), np.tile([-.050, e[1] + .066, e[2] + .012], (m, 1)), np.tile([-.080, e[1] + .012, e[2] - .012], (m, 1)), np.tile([-.083, chin + .002, e[2] - .030], (m, 1)), np.tile([-.072, nk - .070, max(zc + .020, e[2] - .030)], (m, 1)), np.tile([-.064, 1.165, surface(-.07, 1.165, True) + .026], (m, 1)) + np.array([0, 1, 0]) * rng.normal(0, .018, (m, 1))], 1); big[:, 1:] += j[:, 1:] * np.array([.6, 1, 1.15, 1.2, 1.1, .7])[None, :, None]
    # Thirty or so locks. Every strip in one leans toward the one in the middle of it, more and more, and they all wave together.
    key = np.stack([az * .9, fr * 2.5, deep * .8], 1); mid = [int(rng.integers(n))]
    for _ in range(45): d = np.min([np.abs(key - key[k]).sum(1) for k in mid], 0); mid.append(int(d.argmax()))
    lock = np.argmin([np.abs(key - key[k]).sum(1) for k in mid], 0); K = np.array([0, .04, .14, .32, .52, .66, .72])[None, :, None]; C = C * (1 - K) + C[np.array(mid)[lock]] * K; lock = np.concatenate([lock, np.full(m, len(mid))]); C = np.concatenate([C, big]); STEPS = 52
    L, ln = H.through(C, STEPS); flat = L.reshape(-1, 3); gaps = np.repeat(np.concatenate([.004 + .012 * deep, np.full(m, .012)]), STEPS)
    for _ in range(2): flat = solid.out(flat, gaps)[0]; L = flat.reshape(L.shape); L[:, 1:-1] = (L[:, :-2] + 2 * L[:, 1:-1] + L[:, 2:]) / 4; flat = L.reshape(-1, 3)
    axis = lambda p: np.array([0, min(p[1], c[1]), c[2] - .01 if p[1] > nk else .0]); cen = np.stack([L[..., 0] * 0, np.minimum(L[..., 1], c[1]), np.where(L[..., 1] > nk, c[2] - .01, 0)], 2); O = unit(L - cen); O = unit(O * np.array([1, .6, 1.25])); T = unit(np.gradient(L, axis=1)); side = unit(np.cross(T, O)); u = np.linspace(0, 1, STEPS)[None] * ln[:, None]
    ph = rng.random(len(mid) + 1)[lock] * 6.28 + rng.normal(0, .30, len(L)); wl = (.125 + .045 * rng.random(len(mid) + 1))[lock]; am = ss(.10, .26, u) * (.0105 + .006 * rng.random(len(mid) + 1)[lock])[:, None]; a = ph[:, None] + 2 * np.pi * u / wl[:, None]; L = L + side * (am * np.sin(a))[..., None] + O * (am * .7 * np.cos(a))[..., None]
    L = solid.out(L.reshape(-1, 3), np.repeat(np.concatenate([.003 + .010 * deep, np.full(m, .010)]), STEPS))[0].reshape(L.shape)
    # Hair leaves a parting nearly flat and is at its full height only a few fingers on. Standing up at once it made a ditch of the parting, and
    # from in front of the other ear you looked along that and saw the mountain through her head.
    F = L.reshape(-1, 3); most = .0050 + .021 * ss(.004, .055, np.abs(F[:, 0] - px)) + .2 * ss(e[1] + .060, e[1] + .030, F[:, 1]); L = solid.lie(F, .0025, most).reshape(L.shape)
    # Each is given its own length along the same number of places.
    N_ = len(L); wd = rng.uniform(.013, .023, N_); segs = np.clip(np.round(ln / .029).astype(int), 5, 17); lanes = np.where(np.concatenate([deep, np.ones(m)]) > .6, rng.integers(0, 4, N_), rng.integers(0, 3, N_)); score = rng.random(N_) * .8 + np.concatenate([deep * 1.1, np.full(m, 1.4)]); order = np.argsort(-score)
    def weigh(Q, along):
        y = Q[:, 1]; t = ss(nk + .060, nk - .055, y); W = np.zeros((len(Q), len(BONES))); W[:, B['head']] = 1 - t; fr = ss(-.01, .04, Q[:, 2] - .02); L_ = (Q[:, 0] > 0) * fr; R_ = (Q[:, 0] <= 0) * fr; W[:, B['swingL']] = t * L_; W[:, B['swingR']] = t * R_; W[:, B['swing']] = t * (1 - fr); return W
    hair_part(D, 'hair', L, O, None, ln, wd, segs, lanes, order, [(9000, 1), (2500, 2), (900, 3), (150, 5)], weigh, centre=axis, twist=.16, taper=(.55, 1.0, .40), early=1.45)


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
    D.skin(calf=(an + .01, stop + .05)); D.eyes(); D.lashes(); D.teeth(); short_hair(D, dark=False)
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


LINE = {'grownup': lambda D: hairline(D, nape=-.060), 'redhead': lambda D: hairline(D, front=.055, nape=-.060), 'kid': lambda D: hairline(D, front=.058, nape=-.062)}
MAKE = {'grownup': grownup, 'redhead': redhead, 'kid': kid}
