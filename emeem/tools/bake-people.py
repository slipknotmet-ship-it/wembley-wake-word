#!/usr/bin/env python3
"""
tools/bake-people.py  -  makes the three people in public/assets/people.

    python3 -I tools/bake-people.py --mh <makehuman-data npm package, unpacked> \
        --out public/assets/people --json src/entities/people.json [--who grownup,redhead,kid] [--work <cache dir>]

It needs numpy and Pillow and about a minute and a half for each of them. Bodies come from
MakeHuman's CC0 data (see public/assets/CREDITS.md); the clothes are the team's
CC0 suits, recut and hung again by tools/people/cloth.py; the hair, caps, collar,
belt and everything painted are made here.

What comes out, per person: a .bin with the body as phones need it (three levels
of detail sharing one list of points), a .fine.bin with the extra points and the
one richer level for computers, and two sheets: colour with cover in its alpha,
and slope with shade, each at two sizes. people.json says where everything is in
them and where the joints are; it goes into the game itself.
"""
import argparse
import hashlib
import json
import os
import pickle
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np                                                       # noqa: E402
from PIL import Image                                                    # noqa: E402
from people.mesh import unit, ss, normals, scatter, occlusion, simplify, nearest   # noqa: E402
from people.human import Library, BONES, four                          # noqa: E402
from people.wardrobe import Dresser, LAYER, BOX                           # noqa: E402
from people.dress import MAKE, HAIR, LINE, under                                         # noqa: E402
from people.part import Sheet, W, H                                       # noqa: E402
from people.paint import Painter                                         # noqa: E402

SHAPE = ('smile', 'open', 'blink', 'fear')
# Triangles for each distance: a computer close to, a phone close to, across the street, and his shadow.
MOST = (19800, 5950, 2700, 860)


def landmarks(D):
    """The few places on a face and a hand that the painter has to know about."""
    h, lib, f = D.h, D.lib, D.face; P = f.P; e = f.eye; L = {}
    lip = np.linalg.norm(h.shape('mouth/mouth-upperlip-volume-inflate') + h.shape('mouth/mouth-lowerlip-volume-inflate'), axis=1)[f.used]; lip /= lip.max(); D.lips = lip
    m = (lip * P[:, 2].clip(0))[:, None]; L['mouth'] = (P * m).sum(0) / m.sum(); L['mouth'][2] = P[lip > .4][:, 2].max(); L['mouthw'] = np.abs(P[lip > .15][:, 0]).max()
    mid = np.abs(P[:, 0] - 0) < .012; n = mid & (P[:, 1] < e[1] - .01) & (P[:, 1] > L['mouth'][1] + .008); L['nose'] = P[n][P[n][:, 2].argmax()]; c = mid & (P[:, 1] < L['mouth'][1] - .020) & (P[:, 1] > L['mouth'][1] - .050); L['chin'] = P[c][P[c][:, 2].argmax()]
    lash = next(p for p in D.parts if p.name == 'lashes'); d, _ = nearest(lash.P, P); L['lashroot'] = lash.P[d[:, 0] < np.quantile(d, .42)]
    b, _ = h.fit(lib.proxy('eyebrows', 'eyebrow001'), h.size); b = b - e; L['brow'] = {}
    for s in (1, -1):
        q = b[b[:, 0] * s > 0]; x = np.abs(q[:, 0]); bins = np.linspace(x.min(), x.max(), 8); R = []
        for i in range(7): k = (x >= bins[i] - 1e-6) & (x <= bins[i + 1] + 1e-6); R.append([0, q[k][:, 1].mean(), np.ptp(q[k][:, 1]) / 2, (bins[i] + bins[i + 1]) / 2])
        R = np.array(R); R[:, 0] = np.linspace(0, 1, 7); L['brow'][s] = R
    J = D.J; dors = unit(np.cross(J['idxL'] - h.J('finger5-1.L'), J['fingL'] - J['handL'])); dors = dors * np.sign(dors[0]); T, N, U = [], [], []
    for k in range(1, 6):
        a, t = h.J(f'finger{k}-3.L'), h.J(f'finger{k}-3.L', 'tail'); u = unit(t - a); n = dors if k > 1 else unit(dors * .45 + np.array([0, .1, .9])); T.append(t); U.append(u); N.append(unit(n - u * (n @ u)))
    L['tips'], L['tipn'], L['tipd'] = np.array(T), np.array(N), np.array(U); D.landmarks = L
    my, cy = L['mouth'][1], L['chin'][1]; cz = J['head'][2]

    def beard(X):
        x = np.abs(X[:, 0]); az = np.arctan2(x, X[:, 2] - cz); y = X[:, 1]
        top = np.interp(az, [0, .30, .42, .62, .95, 1.22, 1.45, 1.62], [my - .016, my - .012, my + .004, my + .006, my + .014, e[1] - .022, e[1] + .02, e[1] + .02]); low = np.interp(az, [0, .5, 1.0, 1.35, 1.6], [cy - .034, cy - .030, cy - .012, my - .002, my + .03])
        side = ss(top + .012, top - .018, y) ** 1.2 * ss(low - .012, low + .012, y) * ss(1.64, 1.46, az); tash = ss(my + .0045, my + .0080, y) * ss(L['nose'][1] - .0045, L['nose'][1] - .0165, y + .10 * np.abs(x - .010)) * ss(.037, .026, x); corner = np.exp(-((x - .032) / .0085) ** 4) * ss(my - .024, my - .012, y) * ss(my + .018, my + .009, y); patch = np.exp(-(X[:, 0] / .010) ** 2) * ss(my - .010, my - .014, y) * ss(my - .030, my - .018, y)
        under = ss(my - .0135, my - .019, y) * ss(.05, .02, x); m = np.maximum.reduce([side * np.maximum(ss(.30, .42, az), under), tash, corner, patch]); return m * (X[:, 2] > cz - .01)
    D.beard = beard


def up_the_arm(D, p):
    """Which of a hand's points are past the wrist, in the sleeve. (A hand hanging at somebody's side is right up against the jumper, and is not under it.)"""
    if not p.name.startswith('hand'): return np.ones(len(p.P), bool)
    w, e = D.J[p.name], D.J['fore' + p.name[-1]]; return (p.P - w) @ unit(e - w) > .012


def tuck(D):
    """
    What goes in under a hem is let in a little and moves with whatever is over it,
    so that it stays there whatever he does. Only as far in as nobody can see.
    """
    over = [p for p in D.parts if not p.flesh and p.layer not in (LAYER['HAIR'], LAYER['EYE'], LAYER['MOUTH']) and not p.name.startswith('shoe')]; top = [p for p in over if p.name in ('jacket', 'jumper')]
    for p in D.parts:
        if p.name not in ('neck', 'handL', 'handR', 'calfL', 'calfR', 'shirt', 'trousers'): continue
        on = top if p.name in ('shirt', 'trousers') else [q for q in over if q.name != 'shirt' or D.kind != 'kid']; C, N, Wc = (np.concatenate([x(q) for q in on]) for x in (lambda q: q.P, lambda q: q.N, lambda q: q.W)); d, i = nearest(p.P, C, 6); c = C[i[:, 0]]; n = N[i[:, 0]]; h = ((p.P - c) * n).sum(1); wide = p.name in ('shirt', 'trousers')
        a = up_the_arm(D, p) * ss(0, -.006, h) * (d[:, 0] < (.09 if wide else .045)) * (ss(top[0].P[:, 1].min() - .010, top[0].P[:, 1].min() + .035, p.P[:, 1]) if p.name == 'trousers' else 1); w = 1 / (d + .01); w /= w.sum(1, keepdims=True); k = (a * {'neck': .95, 'trousers': .9}.get(p.name, .88))[:, None]
        p.W = p.W * (1 - k) + (Wc[i] * w[..., None]).sum(1) * k; p.P = p.P - p.N * (a * np.clip((.016 if wide else .008) - .5 * np.maximum(-h - .01, 0), 0, 1))[:, None]


def cull(D):
    """
    What is further in under a hem than anybody can ever see is thrown away: it cannot
    come through what is over it if it is not there, and it costs nothing to draw.
    """
    cloth = [p for p in D.parts if not p.flesh and p.layer not in (LAYER['HAIR'], LAYER['EYE'], LAYER['MOUTH']) and not p.name.startswith('shoe')]
    for p in D.parts:
        far = {'trousers': .11 if D.kind == 'kid' else .07, 'shirt': .045, 'neck': .030, 'handL': .030, 'handR': .030, 'calfL': .05, 'calfR': .05}.get(p.name)
        if not far or (p.name == 'neck' and D.kind == 'grownup'): continue      # his collar is open: all of that neck can be seen
        on = [q for q in cloth if q.name in ('jacket', 'jumper')] if p.name in ('shirt', 'trousers') else [q for q in cloth if q.name != p.name]
        C, N = np.concatenate([q.P for q in on]), np.concatenate([q.N for q in on]); rim = []
        for q in on: e = np.sort(np.concatenate([q.T[:, [0, 1]], q.T[:, [1, 2]], q.T[:, [2, 0]]]), 1); e, c = np.unique(e, axis=0, return_counts=True); rim.append(q.P[np.unique(e[c == 1])])
        d, i = nearest(p.P, C); i = i[:, 0]; h = ((p.P - C[i]) * N[i]).sum(1); away = nearest(p.P, np.concatenate(rim))[0][:, 0]; gone = (h < -.0015) & (d[:, 0] < .10) & (away > far) & up_the_arm(D, p); m = gone[p.T].all(1)
        if p.name in ('neck', 'shirt'): m &= p.P[p.T][..., 1].max(1) < D.J['neck'][1] - (.02 if p.name == 'neck' else .12)
        if m.sum(): print('  ', D.kind, p.name, 'hidden for good', int(m.sum()), 'of', len(m)); p.drop(m)


def lids(f):
    """How much of each point of a face is eyelid: what moves furthest when the eyes shut."""
    m = np.linalg.norm(f.morph[2], axis=1); return ss(.30, .75, m / m.max())


def shade(D, only=None):
    """
    How much sky each point of every surface sees, with everything he has on in the way.
    (His mouth is shut while this is worked out, and would be a black hole when he laughs; light gets into hair; and an arm
    that hangs at his side now will be over his head in a minute, with what was the inside of the sleeve in full daylight.)
    """
    rng = np.random.default_rng(2); cloud = np.concatenate([scatter(p.P, p.levels[0] if hasattr(p, 'levels') else p.T, .0045, rng)[0] for p in D.parts]); g = np.stack([rng.uniform(-.5, .5, 9000), np.full(9000, D.floor), rng.uniform(-.5, .5, 9000)], 1); cloud = np.concatenate([cloud, g]); Q, N, at = [], [], []
    for p in D.parts:
        if only and p.name != only: continue
        Q.append(p.P); N.append(p.N); at.append((p, 'ao'))
        if p.fine: Q.append(p.fine[0]); N.append(p.fine[2]); at.append((p, 'fine_ao'))
    a = occlusion(np.concatenate(Q), np.concatenate(N), cloud, dirs=88, cell=.0052, bias=.0075); o = 0
    for (p, k), q in zip(at, Q): v = a[o:o + len(q)]; o += len(q); v = .28 + .72 * v if p.name in ('head', 'neck') else .38 + .62 * v if p.name in ('jumper', 'jacket') else .22 + .78 * v if p.name == 'trousers' else v if p.layer not in (LAYER['HAIR'], LAYER['MOUTH']) else .42 + .58 * v if p.layer == LAYER['HAIR'] else np.maximum(v, .74 if p.name.startswith('teeth') else .55); setattr(p, k, np.clip(v * 1.08, 0, 1))
    # One strip of hair in front of another is not a wall with a shadow behind it: light finds its way round. So the shade in hair is that of
    # the place and not of the strip, or light locks and dark ones lie side by side like slates.
    for p in D.parts:
        if p.layer == LAYER['HAIR'] and p.name != 'lashes' and (not only or p.name == only): d, i = nearest(p.P, p.P, 40); w = np.exp(-(d / .010) ** 2); p.ao = .25 * p.ao + .75 * (p.ao[i] * w).sum(1) / w.sum(1)
    if only: return
    # And an upper lid is folded away in the dark while the eye is open, which is how this was worked out; when it comes down it is in the light.
    f = D.face; lid = lids(f)
    for k, m in (('ao', lid), ('fine_ao', lid[nearest(f.fine[0], f.P)[1][:, 0]])): v = getattr(f, k); setattr(f, k, np.maximum(v, v + (.88 - v) * m))


def thinned(p, want, locked, memo):
    """Simplifying is the slow half of this, and somebody whose hair was cut has the same coat as before: so what was worked out once is kept."""
    key = memo and os.path.join(memo, 'thin-' + hashlib.sha1(b''.join(np.ascontiguousarray(x, np.float32).tobytes() for x in (p.P, p.T, p.w, want, p.importance, p.N, [] if locked is None else locked))).hexdigest()[:20] + '.pkl')
    if key and os.path.exists(key): return pickle.load(open(key, 'rb'))
    got = simplify(p.P, p.T, p.w, want, p.importance, locked=locked, smooth=p.N)
    if key: pickle.dump(got, open(key, 'wb'))
    return got


def build(D, kind, memo=None):
    """One list of points for the whole person and a list of triangles for each level."""
    P, N, UV, FAB, SI, SW, LR, AUX, MO, levels = [], [], [], [], [], [], [], [], [], [[], [], [], []]; off = 0
    size = lambda p, k: min((p.count or (len(p.T),) * 4)[k], len(p.T)); hair = [-(-sum(len(p.levels[k]) for p in D.parts if hasattr(p, 'levels')) // 50) * 50 for k in range(4)]; rest = [sum(size(p, k) for p in D.parts if not hasattr(p, 'levels')) for k in range(4)]; fit = [min(1, (MOST[k] - hair[k]) / rest[k]) for k in range(4)]
    for at, p in enumerate(D.parts):
        I, w = four(p.W); v, u = p.vp, p.vu; n = len(v); P.append(p.P[v]); N.append(p.N[v]); UV.append(p.uv[u]); FAB.append(p.fab[u]); SI.append(I[v]); SW.append(w[v]); M = p.morph if p.morph is not None else np.zeros((4, len(p.P), 3)); MO.append(M[:, v].transpose(1, 0, 2))
        al = p.along[v] / .5 if hasattr(p, 'along') else np.zeros(n); thin = p.thin[v] if hasattr(p, 'thin') else np.zeros(n); LR.append(np.stack([np.full(n, p.layer), np.full(n, p.rough * 255), np.full(n, p.relief * 200), np.full(n, p.flesh * 255)], 1)); AUX.append(np.stack([p.ao[v] * 255, np.clip(al, 0, 1) * 255, thin * 255, np.full(n, at)], 1))
        if hasattr(p, 'levels'):
            inv = {}; lut = np.full((len(p.P),), -1); lut[p.vp] = np.arange(n)
            for k in range(4): levels[k].append(lut[p.levels[k]] + off if len(p.levels[k]) else np.zeros((0, 3), int))
        else:
            c = p.count or (len(p.T),) * 4; want = [int(min(x, len(p.T)) * (f if x > 60 else 1)) for x, f in zip(c, fit)]; real = sorted({x for x in want if x}, reverse=True); near = [x for x in real if x in want[:2]]
            # Close to, skin that was cut into two pieces keeps every point of the cut, or a crack shows; further off nobody can see one.
            got = dict(zip(near, thinned(p, near, shared(p, D), memo))); less = [x for x in real if x not in near]
            if less: got.update(zip(less, thinned(p, less, None, memo)))
            for k in range(4): levels[k].append(got[want[k]] + off if want[k] else np.zeros((0, 3), int))
        off += n
    V = [np.concatenate(x) for x in (P, N, UV, FAB, SI, SW, LR, AUX, MO)]; L = [np.concatenate(x) for x in levels]; return V, L


def shared(p, D):
    """Points that something else meets at, which have to stay where they are or it gapes."""
    if p.name == 'cap': w = weld(p.P); return np.bincount(w)[w] > 1          # where the two ends of the crown are sewn together
    if not p.flesh or p.name not in ('head', 'neck', 'mouth', 'lids'): return None
    mine = np.zeros(13380, bool)
    for o in D.parts:
        if o is not p and hasattr(o, 'used'): mine[o.used] = True
    return mine[p.used]


def order(V, L):
    """Points in the order the phone's levels want them, then the ones only a computer needs."""
    n = len(V[0]); small = np.zeros(n, bool); small[np.concatenate([L[1].ravel(), L[2].ravel(), L[3].ravel()])] = True; used = small.copy(); used[L[0].ravel()] = True; face = np.abs(V[8]).max((1, 2)) > 2e-5
    key = np.where(small, 0, np.where(used, 2, 4)) + np.where(face, 0, 1); o = np.argsort(key, kind='stable'); o = o[key[o] < 4]; new = np.full(n, -1); new[o] = np.arange(len(o)); k = key[o]
    return [v[o] for v in V], [new[t] for t in L], [int((k == i).sum()) for i in range(4)]


def pack(V, a, b, ext, mext, face):
    P, N, UV, FAB, SI, SW, LR, AUX, MO = (v[a:b] for v in V[:9]); n = b - a; z = lambda x, t: np.ascontiguousarray(x, dtype=t).tobytes()
    o = z(np.round(P / ext * 32767).clip(-32767, 32767), '<i2') + b'\0' * (n * 6 % 4)
    # What a part is made of is the same all over it, so a point only says which part it is of; only hair has a length and
    # only an ear is thin, so those share a byte; and four weights that add up to 255 are three.
    one = np.stack([AUX[:, 0], np.where(LR[:, 0] == LAYER['HAIR'], AUX[:, 1], AUX[:, 2]), AUX[:, 3]], 1)
    o += z(np.round(UV / [W, H] * 65535).clip(0, 65535), '<u2') + z(np.round(FAB / 4 * 32767).clip(-32767, 32767), '<i2') + z(np.round(unit(N) * 127), np.int8) + z(SI, np.uint8) + z(SW[:, :3], np.uint8) + z(one.clip(0, 255).round(), np.uint8); o += b'\0' * (-len(o) % 4)
    m = MO[:face]; dn = V[9][a:b][:face]
    o += z(np.concatenate([np.round(m / mext[None, :, None] * 127), np.round(dn * 127).clip(-127, 127)[:, :, None]], 2).clip(-127, 127), np.int8)
    return o


def figures(D, low):
    """The numbers the rig walks by, measured off the body itself."""
    J = D.J; s = {n: (v - [0, low, 0]) for n, v in J.items()}; sh = [p for p in D.parts if p.name == 'shoeL'][0]; f = s['footL']; f0 = J['footL']; t = J['toeL'] - f0; fw = unit(np.array([t[0], 0, t[2]])); r = (sh.P - f0) @ fw; sole = sh.P[:, 1] < low + .02
    J2 = {}
    for n in BONES:
        if n in s: J2[n] = s[n]
    nk, hd = s['neck'], s['head']
    J2.setdefault('swing', nk + [0, .03, -.05]); J2.setdefault('swingL', nk + [.07, .03, .03] if D.kind != 'grownup' else s['chest'] + [.10, .05, .10]); J2.setdefault('swingR', J2['swingL'] * [-1, 1, 1])
    return {'joints': {n: [round(float(x), 5) for x in J2[n]] for n in BONES}, 'heel': round(float(-r[sole].min()), 4), 'toe': round(float(r[sole].max()), 4), 'ball': round(float(t @ fw), 4), 'toeOut': round(float(np.arctan2(fw[0], fw[2])), 4), 'height': round(float(max(p.P[:, 1].max() for p in D.parts) - low), 3), 'eye': [round(float(x), 5) for x in (D.face.eye - [0, low, 0])], 'hemY': round(float(getattr(D, 'hemy', 0) - low), 4)}


def main():
    a = argparse.ArgumentParser(); a.add_argument('--mh', required=True); a.add_argument('--out', required=True); a.add_argument('--json', required=True); a.add_argument('--who', default='grownup,redhead,kid'); a.add_argument('--work'); a.add_argument('--again', default='', help='"paint": use the clothes as they were hung last time; "hair": the same, and grow the hair again'); a.add_argument('--png', action='store_true'); o = a.parse_args()
    lib = Library(o.mh); os.makedirs(o.out, exist_ok=True); mj = o.json; meta = json.load(open(mj)) if os.path.exists(mj) else {'bones': BONES}; meta['bones'] = BONES
    for kind in o.who.split(','):
        t = time.time(); say = lambda *x: print(f'  {kind} {time.time() - t:5.1f}s', *x, flush=True); keep = o.work and os.path.join(o.work, kind + '.dressed.pkl')
        if o.again and keep and os.path.exists(keep): D = pickle.load(open(keep, 'rb')); D.lib = lib; D.h.lib = lib; low = D.floor
        else:
            Dresser.memo = o.work; D = Dresser(lib, kind, log=lambda *x: say(*x)); low = D.floor = MAKE[kind](D); D.hemy = min(p.P[:, 1].min() for p in D.parts if p.name == 'trousers'); D.hemy2 = min([p.P[:, 1].min() for p in D.parts if p.name == 'jumper'] or [0]); J = [p for p in D.parts if p.name == 'jumper']; D.armw = D.arm(J[0].W) if J else None; say('dressed')
            landmarks(D); tuck(D); cull(D); shade(D); say('shaded')
            if keep:
                hold = (D.lib, D.h.lib, D.log, D.line, D.beard); D.lib = D.h.lib = None; D.log = print; D.line = D.beard = None; pickle.dump(D, open(keep, 'wb')); D.lib, D.h.lib, D.log, D.line, D.beard = hold
        if D.line is None:
            D.line = LINE[kind](D); landmarks(D)
        if o.again == 'hair': D.parts = [p for p in D.parts if p.name != 'hair']; HAIR[kind](D); shade(D, 'hair'); say('grown')
        S = Sheet(); Painter(D, S, lib).run(); S.fill(); say('painted')
        rgb = np.round(np.dstack([S.rgb, S.a]).clip(0, 1) * 255).astype(np.uint8); nrm = np.round(np.dstack([S.slope * .5 + .5, S.ao]).clip(0, 1) * 255).astype(np.uint8); c = os.path.join(o.out, kind + '.colour.webp'); s = os.path.join(o.out, kind + '.slope.webp')
        Image.fromarray(rgb, 'RGBA').save(c, quality=84, alpha_quality=80, method=6, exact=True); Image.fromarray(nrm).save(s, quality=80, method=6, use_sharp_yuv=True)
        # Half the size, for phones: averaged here, where a strand can be weighed by how much of it there is.
        half = lambda x: (x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2]) / 4
        w = S.a[..., None] + 1e-3; c2 = half(S.rgb * w) / half(w); a2 = half(S.a); n2 = half(nrm.astype(np.float32)); Image.fromarray(np.round(np.dstack([c2, a2]).clip(0, 1) * 255).astype(np.uint8), 'RGBA').save(c.replace('.webp', '.small.webp'), quality=84, alpha_quality=80, method=6, exact=True); Image.fromarray(np.round(n2).astype(np.uint8)).save(s.replace('.webp', '.small.webp'), quality=82, method=6, use_sharp_yuv=True)
        if o.png and o.work: Image.fromarray(rgb[..., :3]).save(os.path.join(o.work, kind + '.colour.png')); Image.fromarray(nrm).save(os.path.join(o.work, kind + '.slope.png'))
        for p in D.parts:
            if p.name in ('head', 'neck'): p.P = under(D, p.P)
        V, L = build(D, kind, o.work); V.append(np.zeros((len(V[0]), 4)))
        # The cheek turns as well as moves when it is lifted: how the normal changes, for the two shapes where it shows.
        T = L[0]; P = V[0]; base = normals(P, T); w = weld(P)
        for k, m in enumerate((0, 1)): d = weldn(normals(P + V[8][:, m], T), w) - weldn(base, w); V[9][:, k * 2:k * 2 + 2] = d[:, :2]
        V, L, cnt = order(V, L); n1, n = cnt[0] + cnt[1], len(V[0]); ext = float(np.abs(V[0] - [0, low, 0]).max() * 1.001); V[0] = V[0] - [0, low, 0]; mext = np.abs(V[8]).max((0, 2)) * 1.001
        idx = lambda t: t.astype('<u2').tobytes() + b'\0' * (t.size * 2 % 4); head = pack(V, 0, n1, ext, mext, cnt[0]); lv = [idx(L[k]) for k in (1, 2, 3)]; open(os.path.join(o.out, kind + '.bin'), 'wb').write(head + b''.join(lv)); open(os.path.join(o.out, kind + '.fine.bin'), 'wb').write(pack(V, n1, n, ext, mext, cnt[2]) + idx(L[0]))
        meta[kind] = {**figures(D, low), **({'parting': D.parting} if kind == 'redhead' else {}), 'parts': ' '.join(p.name for p in D.parts), 'stuff': [[int(p.layer), round(p.rough * 255), round(p.relief * 200), 255 if p.name == 'lashes' else round(p.flesh * 255)] for p in D.parts], 'points': n1, 'face': cnt[0], 'finePoints': n - n1, 'fineFace': cnt[2], 'triangles': [len(x) for x in L], 'ext': ext, 'shapes': [float(x) for x in mext], 'iris': [round(x, 6) for x in ((BOX['iris'][0] + BOX['iris'][2] / 2) / W, (BOX['iris'][1] + BOX['iris'][3] / 2) / H, [p for p in D.parts if p.name == 'eyeL'][0].iris * BOX['iris'][2] / W, [p for p in D.parts if p.name == 'eyeL'][0].iris * BOX['iris'][3] / H)]}
        say('points', cnt, 'triangles', [len(x) for x in L], {f: os.path.getsize(os.path.join(o.out, f)) // 1024 for f in sorted(os.listdir(o.out)) if f.startswith(kind)}, 'kB'); json.dump(meta, open(mj, 'w'), separators=(',', ':'))


def weld(P): _, i = np.unique(np.round(P * 1e5).astype(np.int64), axis=0, return_inverse=True); return i.ravel()
def weldn(N, w): S = np.stack([np.bincount(w, N[:, x]) for x in range(3)], 1); return unit(S)[w]


if __name__ == '__main__': main()
