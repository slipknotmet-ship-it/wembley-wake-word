"""
tools/people/paint.py  -  the colour and the small relief of everything on them.

Nothing here is a photograph of anybody. MakeHuman's own skin gives the slow
changes of colour across a face; pores, lashes, brows, freckles, stubble and
every thread of cloth are drawn by rule, at their real size, from where on the
body a texel lies. Colours are sRGB, 0 to 1, as the sheet stores them.
"""
import numpy as np
from PIL import Image
from .mesh import unit, ss, blur, nearest, sample, raster
from .wardrobe import LAYER, BOX
from . import hair as H

TAU = 2 * np.pi
hexc = lambda h: np.array([(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255])


def noise(P, freq, seed=0):
    """Smooth random numbers through space, 0 to 1. freq in lumps to the metre, one number or one for each axis."""
    X = np.asarray(P, float) * freq + 1000.0; d = X.shape[1]; i = np.floor(X).astype(np.int64); f = X - i; f = f * f * (3 - 2 * f); out = np.zeros(len(X))
    for c in range(1 << d):
        h = np.full(len(X), seed * 7919 + 13, np.int64); w = np.ones(len(X))
        for k in range(d): b = c >> k & 1; h = (h * 1000003) ^ (i[:, k] + b) * (73856093, 19349663, 83492791)[k]; w = w * (f[:, k] if b else 1 - f[:, k])
        h = (h ^ (h >> 13)) * 1274126177 & 0x7fffffff; h = (h ^ (h >> 16)) * 1103515245 & 0x7fffffff; out += w * (h & 0xffff) / 65535
    return out


def fbm(P, freq, seed=0, n=4):
    o = 0; a = 1; t = 0
    for k in range(n): o = o + a * noise(P, np.asarray(freq) * 2 ** k, seed + k); t += a; a *= .5
    return o / t


def picture(path): return np.asarray(Image.open(path).convert('RGB'), np.float32) / 255


def mix(a, b, t): return a + (b - a) * np.reshape(t, (-1, 1))


def tint(rgb, t): return rgb * np.reshape(t, (-1, 1))


class Painter:
    def __init__(self, D, sheet, lib):
        self.D, self.S, self.lib = D, sheet, lib; self.clothes = lib.data + 'proxies/clothes/'

    def run(self):
        for p in self.D.parts:
            if p.name in ('handR', 'shoeR', 'eyeR') or p.layer == LAYER['HAIR']: continue
            g = self.S.lay(p); slope = self.S.press(g, p.fine, {'trousers': .8, 'jacket': .9 if self.D.kind == 'kid' else .5}.get(p.name, .9)) if p.fine else np.zeros((len(g['P']), 2)); fn = getattr(self, 'do_' + {'handL': 'hand', 'neck': 'neck', 'calfL': 'neck', 'calfR': 'neck', 'shoeL': 'shoe', 'eyeL': 'eye', 'teethupper': 'teeth', 'teethlower': 'teeth', 'endL': 'belt', 'endR': 'belt', 'knot': 'belt', 'lapel0': 'lapel', 'lapel1': 'lapel', 'lapelback': 'lapel', 'collar': 'jacket'}.get(p.name, p.name))
            self.gloss = None; rgb, h, extra = fn(g, p); slope = slope + (self.S.height(g, h) if h is not None else 0) + (extra if extra is not None else 0); self.S.put(g, rgb=rgb, slope=np.clip(slope, -1, 1), ao=self.ao(g, p), a=self.gloss)
        self.hair(); self.lash()

    def ao(self, g, p):
        if getattr(p, 'fine_ao', None) is None: return (p.ao[g['t']] * g['b'][..., 0]).sum(1)
        x0, y0, x1, y1 = g['box']; P, T, N, uv, C = p.fine; tid, b = raster(uv - [x0, y0], C, x1 - x0, y1 - y0, pad=2.5); m = g['m']; base = (p.ao[g['t']] * g['b'][..., 0]).sum(1); has = tid[m] >= 0; q = tid[m][has]; base[has] = (p.fine_ao[T[q]] * b[m][has]).sum(1); return base

    # ------------------------------------------------------------------ skin
    def photo(self, g, p, file, tone, keep=.85):
        """MakeHuman's skin for its blotches and its warmth, brought to the colour wanted."""
        im = picture(self.lib.data + 'skins/' + file); hh, ww = im.shape[:2]; c = p.suv[g['cor']]; uv = (c * g['b']).sum(1); px = np.stack([uv[:, 0] * ww, (1 - uv[:, 1]) * hh], 1); col = sample(im, px); ref = np.median(col, 0); self.skinref = ref if p.name == 'head' or not hasattr(self, 'skinref') else self.skinref; return tone * (col / ref) ** keep

    def skinbits(self, g, scale=1.0):
        P = g['P']; h = -.00006 * scale * (1 - np.abs(noise(P, 900, 3) * 2 - 1)) + .00004 * noise(P, 2200, 5); mott = .975 + .05 * fbm(P, 160, 9, 3); self.gloss = np.full(len(P), .5); red = (fbm(P, 60, 21, 3) - .5); return h, mott, red

    def strokes(self, g, i, way, long, rng, wander=.25):
        """
        Short hairs drawn on the skin one at a time: from texel i, each its own way and its
        own length in metres, thinner toward its end. Returns how much hair every texel has on it.
        """
        m = g['m']; lut = np.full(m.shape, -1); lut[m] = np.arange(m.sum()); ys, xs = np.nonzero(m); p = np.stack([xs[i], ys[i]], 1) + rng.random((len(i), 2)); out = np.zeros(m.shape, np.float32); gone = np.zeros(len(i)); way = unit(way + rng.normal(0, wander, way.shape)); ink = rng.uniform(.55, 1, len(i)); step = .6
        for _ in range(60):
            q = np.floor(p).astype(int); ok = (q >= 0).all(1) & (q[:, 0] < m.shape[1] - 1) & (q[:, 1] < m.shape[0] - 1); k = np.where(ok, lut[q[:, 1].clip(0, m.shape[0] - 1), q[:, 0].clip(0, m.shape[1] - 1)], -1); on = (k >= 0) & (gone < long)
            if not on.any(): break
            p, q, k, gone, long, way, ink = p[on], q[on], k[on], gone[on], long[on], way[on], ink[on]; f = p - q; a = ink * (1 - .7 * (gone / long) ** 2)
            for dx in (0, 1):
                for dy in (0, 1): np.maximum.at(out, (q[:, 1] + dy, q[:, 0] + dx), a * (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * 1.5)
            d = np.stack([(way * g['Tu'][k]).sum(1), (way * g['Tv'][k]).sum(1)], 1); p = p + unit(d) * step; gone = gone + step * g['size'][k]
        return np.minimum(out[m], 1)

    TONE = {'grownup': hexc(0xb68d6b), 'redhead': hexc(0xb7876d), 'kid': hexc(0xbe8b6e)}
    FILE = {'grownup': 'middleage_caucasian_male/textures/middleage_lightskinned_male_diffuse.png', 'redhead': 'young_caucasian_female/textures/young_lightskinned_female_diffuse2.png', 'kid': 'young_caucasian_male/textures/young_lightskinned_male_diffuse.png'}

    def do_head(self, g, p):
        D, k = self.D, self.D.kind; P, N = g['P'], g['N']; e = p.eye; X = P - e; ax = np.abs(X[:, 0]); col = self.photo(g, p, self.FILE[k], self.TONE[k]); h, mott, red = self.skinbits(g); col = tint(col, mott); col = col * (1 + red[:, None] * np.array([.03, -.05, -.05]))
        L = D.landmarks; nose, mouth, chin = L['nose'] - e, L['mouth'] - e, L['chin'] - e; G = lambda c, s: np.exp(-(((X - c) / s) ** 2).sum(1)); sd = np.array([1, 1, 1.0])
        # Blood near the surface: cheeks, the tip of the nose, ears, chin.
        cheek = sum(G(np.array([s * .040, nose[1] - .002, nose[2] - .030]), [.018, .016, .03]) for s in (1, -1)); ear = ss(.066, .076, ax) * ss(-.03, -.01, X[:, 1] + .03) * ss(-.06, -.035, X[:, 2]) * (X[:, 2] < -.02); tip = G(nose, [.013, .012, .02]); ch = G(chin, [.02, .012, .03]); bl = {'grownup': .45, 'redhead': .46, 'kid': .64}[k]
        for m, a in ((cheek, 1), (tip, .55 if k == 'kid' else .8), (ear, .9), (ch, .35)): col = col * (1 + (m * a * bl)[:, None] * np.array([.05, -.26, -.24]))
        # And where a face turns away from the sky it is browner: temples, beside the nose, under the cheekbones and the lower lip. In flat light nothing else shows that it is round.
        sky = self.ao(g, p); col = col * (1 - ((1 - ss(.45, .95, sky)) * .22)[:, None] * np.array([.75, 1.0, 1.1])); hollow = sum(G(np.array([s * .054, mouth[1] + .012, -.030]), [.014, .020, .03]) + .8 * G(np.array([s * .060, .020, -.030]), [.012, .022, .03]) for s in (1, -1)); col = col * (1 - (hollow * {'grownup': .12, 'redhead': .11, 'kid': .05}[k])[:, None] * np.array([.8, 1.0, 1.05]))
        under = sum(G(np.array([s * .031, -.018, .0]), [.014, .006, .03]) for s in (1, -1)); col = col * (1 - (under * {'grownup': .16, 'redhead': .07, 'kid': .03}[k])[:, None] * np.array([.8, 1.0, .75]))
        for s in (1, -1):
            w = G(np.array([s * abs(D.J['eyeL'][0]), .004, .0]), [.026, .020, .035]); lum = (col @ np.array([.3, .59, .11]))[:, None]; col = mix(col, self.TONE[k] * (lum / (self.TONE[k] @ np.array([.3, .59, .11]))) ** .6, np.clip(w * 1.2, 0, 1) * .75)
        # Lips.
        lip = (D.lips[g['t']] * g['b'][..., 0]).sum(1); lip = ss(.22, .50, lip); lc = {'grownup': hexc(0xb07062), 'redhead': hexc(0xbd746a), 'kid': hexc(0xc08074)}[k]; lines = noise(np.stack([X[:, 0], X[:, 1] * .15, X[:, 2] * 0], 1), 900, 7); col = mix(col, lc * (.90 + .2 * lines[:, None]) * (col / col.mean(0)) ** .5, lip * {'grownup': .55, 'redhead': .58, 'kid': .40}[k]); h = h + lip * (lines - .5) * .00028
        # Lid line: lashes from two metres are a dark edge and nothing more.
        d, _ = nearest(P, L['lashroot']); d = d[:, 0]; dark = np.exp(-(d / .0022) ** 2) * {'grownup': .24, 'redhead': .18, 'kid': .14}[k]; fold = np.exp(-(d / .006) ** 2) * {'grownup': .10, 'redhead': .03, 'kid': .03}[k]; m = np.linalg.norm(p.morph[2], axis=1); lid = (ss(.30, .75, m / m.max())[g['t']] * g['b'][..., 0]).sum(1); fold = fold * (1 - lid); dark = dark * (1 - .6 * lid); col = col * (1 - (dark + fold)[:, None] * np.array([.75, .88, .95])); wet = np.exp(-(d / .0012) ** 2)
        if k == 'redhead': col = self.freckles(col, P, X, nose, 1.5)
        if k == 'grownup':
            # Forty summers: crow's feet and two faint lines across the forehead.
            for s in (1, -1):
                q = X - np.array([s * .050, -.002, -.012]); a = np.arctan2(q[:, 1], s * q[:, 0] - q[:, 2] * .5); r = np.linalg.norm(q, axis=1); w = np.cos(a * 11) ** 8 * ss(.003, .007, r) * ss(.020, .012, r) * (np.abs(a) < .8); h = h - w * .00030; col = tint(col, 1 - .05 * w)
            for y in (.040, .050): w = np.exp(-((X[:, 1] - y - .0015 * np.sin(X[:, 0] * 120 + y * 900)) / .0011) ** 2) * ss(.035, .02, ax) * (X[:, 2] > 0); h = h - w * .00022
            col = col * (1 - (.52 * ss(-.006, .030, X[:, 1]) * ss(-.06, -.02, X[:, 2]))[:, None] * np.array([.92, 1.0, 1.0]))      # the shade of the peak, down to the eyes
            bare = col; col, h = self.beard(col, h, g, X, P, L, e, lip)
        oil = .10 * sum(G(c, r) for c, r in ((nose, [.014, .030, .03]), (np.array([0, .052, .0]), [.030, .018, .05]))); gl = .50 + oil * {'grownup': 1.5, 'redhead': 1.1, 'kid': .6}[k] + .34 * lip + .45 * wet
        if k == 'grownup': gl = gl * (1 - .45 * self.beardmask)
        col, h = self.brows(col, h, g, X, L); col, h = self.scalp(col, h, g, P, X); self.gloss = np.clip(gl * (1 - .6 * ss(0, .01, D.line(P))), .05, 1); self.head = g, bare if k == 'grownup' else col; return col, h, None      # (the neck takes its colour from here, and it has no beard)

    def freckles(self, col, P, X, nose, much):
        """Thickest over the nose and the tops of the cheeks, some on the forehead, none on the lids. Small, soft and many: a faint warmth, and hardly one that could be counted."""
        rng = np.random.default_rng(5); w = np.exp(-((X[:, 1] - nose[1] - .014) / .024) ** 2) * ss(-.03, .0, X[:, 2]) + .30 * np.exp(-((X[:, 1] - .042) / .020) ** 2) * ss(-.03, .0, X[:, 2]) + .12; w = w * (1 - .92 * sum(np.exp(-(((X - [s * .031, .002, 0]) / [.017, .010, .04]) ** 2).sum(1)) for s in (1, -1))); w = w * (.35 + 1.3 * fbm(P, 90, 52, 2)); f = np.zeros(len(P)); o = np.argsort(P[:, 1]); Q = P[o]
        for n, lo_r, hi_r, lo_a, hi_a in ((5600, .0003, .0008, .05, .18), (700, .0005, .0010, .10, .22)):
            i = rng.choice(len(P), n, replace=False, p=w / w.sum()); c = P[i]; r = rng.uniform(lo_r, hi_r, n); a = rng.uniform(lo_a, hi_a, n) * much; lo, hi = np.searchsorted(Q[:, 1], c[:, 1] - r * 1.9), np.searchsorted(Q[:, 1], c[:, 1] + r * 1.9); sq = rng.uniform(.7, 1.4, (n, 3))
            for q in range(n):
                d = np.linalg.norm((Q[lo[q]:hi[q]] - c[q]) * sq[q], axis=1); k = np.nonzero(d < r[q] * 1.7)[0]; v = o[lo[q] + k]; f[v] = np.maximum(f[v], a[q] * ss(1.7, .3, d[k] / r[q]))
        return col * (1 - f[:, None] * np.array([.32, .55, .68]))

    def beard(self, col, h, g, X, P, L, e, lip):
        """
        Ten days of it, every hair drawn, and short enough that the skin shows between them. Thickest on the chin, on
        the lip and along the jaw; up the cheek there are fewer and fewer until there are none, which is the only edge
        it has. Dark brown, some of it warmer, and a little grey on the chin.
        """
        D = self.D; rng = np.random.default_rng(31); b = D.beard(P); az = np.abs(np.arctan2(X[:, 0], X[:, 2] + .07)); rag = fbm(P, 150, 36, 4) - .5; chin = np.exp(-((X[:, 0] / .024) ** 2 + ((X[:, 1] - L['chin'][1] + e[1] - .002) / .018) ** 2)); jaw = ss(L['mouth'][1] - e[1] - .004, L['mouth'][1] - e[1] - .026, X[:, 1]); tash = lambda q: (q[:, 1] > L['mouth'][1] - e[1] + .002) & (np.abs(q[:, 0]) < .036)
        full = np.maximum.reduce([jaw, .9 * tash(X), chin]); thick = np.clip(b * (1 + rag * 1.5 * (1 - .5 * full)), 0, 1) * (.34 + .66 * full); self.beardmask = thick
        sky = np.array([.95, .12]); under = lambda q: ss(-.10, -.125, q[:, 1])
        def way(q): t, u = tash(q), under(q); return np.stack([np.sign(q[:, 0]) * np.where(t, *sky), -np.where(t, .55, 1 - .5 * u), -np.where(t, .2, .30 + .8 * u)], 1)
        # The shadow of what is still inside the skin, and then the hairs: most of them dark, some warm, a few grey.
        col = mix(col, col * np.array([.50, .49, .50]), ss(.04, .95, thick) * .62)
        for c, n, w, a in ((0x35261c, 8600, 1, .74), (0x6a4c36, 2400, 1, .60), (0xaea69c, 620, .05 + 2.4 * chin + .4 * ss(1.15, 1.45, az), .60)):
            p = thick ** 1.15 * w + 1e-9; i = rng.choice(len(P), n, p=p / p.sum()); q = X[i]; hair = self.strokes(g, i, way(q), rng.uniform(.0015, .0031, n) * (1 + .40 * tash(q)), rng, .38)
            col = mix(col, hexc(c) * (.72 + .6 * noise(P, 700, 39)[:, None]), hair * a); h = h + .00022 * hair
        return col, h

    def brows(self, col, h, g, X, L):
        D = self.D; rng = np.random.default_rng(17); c = {'grownup': hexc(0x1e1611), 'redhead': hexc(0x6c4332), 'kid': hexc(0x523b2a)}[D.kind]; n = {'grownup': 380, 'redhead': 210, 'kid': 190}[D.kind]; reach = {'grownup': .90, 'redhead': .90, 'kid': .84}[D.kind]; near = (X[:, 2] > -.03) & (X[:, 1] > .002) & (X[:, 1] < .045) & (np.abs(X[:, 0]) < .066); i = np.nonzero(near)[0]; cov = np.zeros(len(i)); pale = np.zeros(len(i)); Q = X[i]
        for s in (1, -1):
            # His are nearly a straight line; hers have a little more of an arch than they came with.
            B = L['brow'][s].copy(); line = np.polyval(np.polyfit(B[:, 3], B[:, 1], 1), B[:, 3]); B[:, 1] = line + (B[:, 1] - line) * {'grownup': .55, 'redhead': 1.40, 'kid': 1.15}[D.kind] + (.0020 if D.kind == 'kid' else 0); B[:, 3] = B[0, 3] + (B[:, 3] - B[0, 3]) * reach; xs = np.linspace(0, 1, 9); mid = np.array([np.interp(t, B[:, 0], B[:, 1]) for t in xs]); side = Q[:, 0] * s > 0; q = Q[side]; t = rng.beta(1.15, 1.25, n); cx = np.interp(t, B[:, 0], B[:, 3]); cy = np.interp(t, B[:, 0], B[:, 1]); th = np.interp(t, B[:, 0], B[:, 2]) * (1 - .55 * t) * {'grownup': 1.02, 'redhead': .58, 'kid': .58}[D.kind]; y0 = cy + rng.uniform(-.5, .5, n) * th; ang = np.interp(t, [0, .2, .55, 1], [1.25, .75, .12, -.32] if D.kind == 'grownup' else [.85, .50, .10, -.40]) + rng.normal(0, .16, n) - .9 * (y0 - cy) / np.maximum(th, 1e-4) * (t > .2); ln = rng.uniform(.0042, .0078, n) * (1 - .35 * t) * (.8 if D.kind == 'kid' else 1); a = np.stack([cx * s, y0], 1); d = np.stack([np.cos(ang) * s, np.sin(ang)], 1); best = np.zeros(len(q))
            for j in range(n):
                r = q[:, :2] - a[j]; u = np.clip((r @ d[j]) / ln[j], 0, 1); off = np.linalg.norm(r - u[:, None] * d[j] * ln[j], axis=1); best = np.maximum(best, np.clip(1.35 - off / (.00042 * (1.15 - .7 * u)), 0, 1) * (.6 + .4 * ((j * 7) % 10) / 10))
            w = np.interp(np.clip((q[:, 0] * s - B[0, 3]) / (B[-1, 3] - B[0, 3]), 0, 1), B[:, 0], B[:, 1]); soft = np.exp(-((q[:, 1] - w) / (np.interp(np.clip((q[:, 0] * s - B[0, 3]) / (B[-1, 3] - B[0, 3]), 0, 1), B[:, 0], B[:, 2]) * .55)) ** 2) * ss(-.004, .004, q[:, 0] * s - B[0, 3]) * ss(.004, -.004, q[:, 0] * s - B[-1, 3]); cov[side] = best; pale[side] = soft
        sub = mix(col[i], col[i] * (c / .55) ** .5, pale * {'grownup': .55, 'redhead': .46, 'kid': .36}[D.kind]); col = col.copy(); col[i] = mix(sub, np.broadcast_to(c, sub.shape), cov * {'grownup': .80, 'redhead': .66, 'kid': .58}[D.kind]); h = h.copy(); h[i] += cov * .0004; return col, h

    def scalp(self, col, h, g, P, X):
        """Under the hair, its own colour: whatever shows between two locks is more hair."""
        D = self.D; l = D.line(P) - (.007 if D.kind == 'redhead' else 0); c = {'grownup': hexc(0x281e18), 'redhead': hexc(0x4a2317), 'kid': hexc(0x3b291d)}[D.kind]; edge = l + .012 * (fbm(P, 120, 41, 3) - .5); m = ss(-.002, .017, edge) * (.96 if D.kind != 'redhead' else .93); s = noise(np.stack([np.arctan2(X[:, 0], X[:, 2] + .07) * .1, X[:, 1], X[:, 2] * .2], 1), (1300, 120, 120), 44)
        if D.kind == 'redhead': w = .0008 + .0009 * noise(P, 160, 45); m = m * (1 - .34 * np.exp(-((P[:, 0] - D.parting) / w) ** 2) * (P[:, 1] > D.face.eye[1] + .06) * ss(-.045, -.02, P[:, 2] - D.J['head'][2]))     # a parting is a thread of bare skin
        c = np.broadcast_to(c, col.shape); c = c if D.kind != 'grownup' else mix(c, hexc(0x7c7771), H.grey(P, D) * (.30 + .45 * s)); col = mix(col, c * (.72 + .55 * s[:, None]), m)
        # The edge of it is not a line: fine short hairs, each starting where it likes and lying back with the rest.
        rng = np.random.default_rng(46); w = np.exp(-((l - .003) / .0060) ** 2) * (X[:, 2] > -.085); n = 3000; i = rng.choice(len(P), n, p=w / w.sum()); r = P[i] - [0, D.face.eye[1] + .09, D.J['head'][2] - .04]; way = unit(-r * np.array([.4, 1, 1])) + np.array([0, .2, -.3]); hers = D.kind == 'redhead'; way = way if not hers else way * .5 + np.stack([np.sign(P[i, 0] - D.parting) * .9, np.zeros(n) + .1, np.zeros(n) - .3], 1); fuzz = self.strokes(g, i, way, rng.uniform(.005, .013, n), rng, .2); col = mix(col, c * 1.15, fuzz * .62)
        return col, h + m * .0005 * s

    def do_neck(self, g, p):
        k = self.D.kind; col = np.broadcast_to(self.TONE[k] * .97, (len(g['P']), 3)); h, mott, red = self.skinbits(g); col = tint(col, mott); y = self.D.J['neck'][1]
        if k == 'redhead': col = self.freckles(col, g['P'], g['P'] - self.D.face.eye, self.D.landmarks['nose'] - self.D.face.eye, .5)
        # Where it meets the face it is the face's colour: they are one skin, painted in two places.
        if hasattr(self, 'head'): hg, hc = self.head; d, i = nearest(g['P'], hg['P'][::5]); near = ss(.030, .0, d[:, 0]); col = mix(col, hc[::5][i[:, 0]], near * (d[:, 0] < .03))
        return col, h, None

    def do_hand(self, g, p):
        k = self.D.kind; P, N = g['P'], g['N']; col = self.photo(g, p, self.FILE[k], self.TONE[k], .9); h, mott, red = self.skinbits(g); col = tint(col, mott); J = self.D.J
        # Redder at the knuckles and the fingertips, paler in the palm, and nails.
        for n in ('idxL', 'fingL', 'idyL', 'tipL'): col = col * (1 + (np.exp(-(((P - J[n]) / .009) ** 2).sum(1)) * .30)[:, None] * np.array([.06, -.20, -.18]))
        tips, tn = self.D.landmarks['tips'], self.D.landmarks['tipn']; d, i = nearest(P, tips); red = np.exp(-(d[:, 0] / .012) ** 2); col = col * (1 + (red * .25)[:, None] * np.array([.05, -.16, -.13])); wr = fbm(P, 420, 51, 2); h = h - .00022 * ss(.60, .75, wr)
        for q in range(len(tips)):
            r = P - tips[q]; n = tn[q]; u = self.D.landmarks['tipd'][q]; w = np.cross(u, n); a, b, c = r @ u, r @ w, r @ n; s = self.D.w['height'] / 1.75; rr = np.sqrt((np.maximum(np.abs(a + .0065 * s), 0) / (.0066 * s)) ** 4 + (b / (.0054 * s)) ** 4) ** .5; m = ss(1.06, .92, rr) * (N @ n > .25); col = mix(col, col * np.array([1.08, 1.02, 1.03]) + .03, m * .8); edge = np.exp(-((rr - 1.02) / .10) ** 2) * (N @ n > .15); col = tint(col, 1 - .22 * edge); h = h * (1 - m) - .00025 * edge
        return col, h, None

    def do_mouth(self, g, p): X = g['P'] - self.D.landmarks['mouth']; d = ss(0, -.035, X[:, 2]); return mix(np.broadcast_to(hexc(0x9c4c48), (len(X), 3)), hexc(0x2a0d0c), d), None, None
    def do_tongue(self, g, p): x, y, w, h = BOX['tongue']; a = np.abs((g['uv'][:, 0] - x) / w * 2 - 1); b = (g['uv'][:, 1] - y) / h; b = b if g['P'][np.argmin(b)][2] > g['P'][np.argmax(b)][2] else 1 - b; return mix(hexc(0xb4625a) * (1 - .30 * np.exp(-(a / .10) ** 2) - .25 * a ** 4)[:, None], hexc(0x3a1614), ss(.25, 1, b) * .85), None, None
    def do_lids(self, g, p): return np.broadcast_to(hexc(0xc08478), (len(g['P']), 3)), None, None

    def do_teeth(self, g, p):
        x, y, w, h = BOX['teeth']; u = (g['uv'][:, 0] - x) / w; up = p.name == 'teethupper'; v = (g['uv'][:, 1] - y - (0 if up else h // 2 + 1)) / (h // 2 - 1); v = v if up else 1 - v; half = .026; xm = np.abs(np.sin((u * 2 - 1) * 1.35)) * half; edges = np.array([0, .0086, .0152, .0226, .030, .038]) * (1 if up else .78); gap = np.min(np.abs(xm[:, None] - edges[None]), 1); gum = v < .34 + .09 * np.exp(-(gap / .0015) ** 2); c = np.broadcast_to(hexc(0xe0d6c5), (len(u), 3)) * (1 - .26 * np.exp(-(gap / .00030) ** 2))[:, None] * (1 - .50 * ss(.35, 1, np.abs(u * 2 - 1)))[:, None]; c = np.where(gum[:, None], hexc(0xb0605a), c); return c, None, None

    def do_eye(self, g, p):
        x, y, w, h = BOX['iris']; d = (g['uv'] - [x + w / 2, y + h / 2]) / [w, h]; r = np.hypot(*d.T); a = np.arctan2(d[:, 1], d[:, 0]); R = p.iris; rng = np.random.default_rng(3); c = np.array(self.D.w['eye']) * 1.25; st = np.zeros(len(r))
        for f in (23, 41, 67): st += np.cos(a * f + rng.random() * 6 + 2 * np.sin(a * 5 + f)) / 3
        t = r / R; ir = np.clip(c[None] * (.75 + .40 * st[:, None] * ss(.3, .6, t)[:, None] + .55 * ss(.95, .45, t)[:, None]), 0, 1); warm = ss(.62, .40, t); ir = mix(ir, ir * .5 + hexc({'grownup': 0x52321c, 'redhead': 0x77756a, 'kid': 0x5c381e}[self.D.kind]) * .5, warm * .45); ir = ir * (1 - .72 * ss(.80, 1.0, t))[:, None]; ir = ir * (1 - ss(.40, .345, t))[:, None] + .008; wh = np.broadcast_to(hexc(0xe4dcd4), ir.shape) * (1 - .22 * ss(.26, .5, r))[:, None]; wh = mix(wh, hexc(0xd8968a), ss(.30, .5, r) * .45); return mix(ir, wh, ss(.96, 1.07, t)), None, None

    def lash(self):
        """The two top rows off their sheet, a little thicker than life, or none of them would be as wide as a pixel; and the dark wet line they grow out of."""
        x, y, w, h = BOX['lash']; k = w / .75; im = Image.open(self.lib.data + 'proxies/eyelashes/Eyelashes01/textures/eyelashes01.png').convert('RGBA'); n = im.size[0]; tall = min(h, int(round(k * .6)))
        a = np.asarray(im.crop((0, 0, int(n * .75), int(n * tall / k))).resize((w, tall), Image.LANCZOS), np.float32)[..., 3] / 255; a = np.clip(a, 0, 1) ** .85 * {'grownup': .70, 'redhead': .85, 'kid': .62}[self.D.kind]
        for lo, hi in ((0, tall * .375), (tall * .375, tall * .74)):
            q = a[int(lo):int(hi)] > .3; cols = np.nonzero(q.any(0))[0]; foot = np.array([np.nonzero(q[:, c])[0].max() for c in cols]) + int(lo); stop = int(foot.argmax()); cols, foot = cols[:stop + 1], np.maximum.accumulate(np.convolve(np.pad(foot[:stop + 1], 3, 'edge'), np.ones(7) / 7, 'valid'))
            for c, f in zip(cols, foot): a[max(int(round(f)) - 1, 0):int(round(f)) + 2, c] = np.maximum(a[max(int(round(f)) - 1, 0):int(round(f)) + 2, c], .9)
        S = self.S; S.a[y:y + h, x:x + w] = 0; S.a[y:y + tall, x:x + w] = a; S.rgb[y:y + h, x:x + w] = {'grownup': hexc(0x17100c), 'redhead': hexc(0x26140d), 'kid': hexc(0x20140d)}[self.D.kind]; S.full[y:y + h, x:x + w] = True; S.ao[y:y + h, x:x + w] = 1; S.slope[y:y + h, x:x + w] = 0

    # Dark, middling and light: a head of hair is never one colour, and least of all a red one.
    HAIR = {'grownup': (0x261d17, 0x41342a, 0x665749), 'redhead': (0x2e1811, 0x5a2e1e, 0x84472c), 'kid': (0x20150f, 0x4b3325, 0x7c5a42)}
    # And single hairs of another colour all through it, more of them from one kind of lock to the next: grey, copper, and brown where the sun has been.
    OTHER = {'grownup': (0x908880, (.12, .24, .38, .52)), 'redhead': (0x7c432b, (.01, .03, .05, .07)), 'kid': (0x80603f, (.02, .05, .09, .14))}

    def hair(self):
        """Four kinds of lock, from thick and dark, which belongs underneath, to thin and light."""
        x, y, w, h = BOX['hair']; long = self.D.kind == 'redhead'; rng = np.random.default_rng(5 if long else 4); lw = w // 4; S = self.S; a, b, c = (hexc(v) for v in self.HAIR[self.D.kind]); oc, much = self.OTHER[self.D.kind]; oc = hexc(oc)
        for l in range(4):
            k = dict(clumps=(5, 5, 4, 3)[l], each=(58, 50, 42, 32)[l], tips=(.97, .95, .93, .90)[l], ragged=.05, late=.045, fine=.60, sway=.045, stray=(6, 8, 10, 12)[l], shade=(-.09, -.02, .04, .08)[l], point=5, root=.5, soft=.015, mixed=.035, thick=.10, apart=.065) if long else dict(clumps=(6, 5, 5, 4)[l], each=(34, 30, 25, 20)[l], tips=(.92, .88, .84, .80)[l], ragged=.14, late=.16, fine=.62, sway=.03, stray=(5, 7, 9, 10)[l], shade=(-.05, -.015, .015, .05)[l], soft=.05)
            # Three clear pixels down each side: further off the sheet is a smaller one, and a strip would catch the edge of its neighbour.
            tone, cov, odd = (np.pad(v, ((0, 0), (3, 3)), mode=m) for v, m in zip(H.strands(lw - 6, h, rng, other=much[l], **k), ('edge', 'constant', 'edge'))); t = tone.ravel(); col = np.where(t[:, None] < .5, mix(np.broadcast_to(a, (len(t), 3)), b, t * 2), mix(np.broadcast_to(b, (len(t), 3)), c, t * 2 - 1)); col = mix(col, oc * (.55 + .8 * t[:, None]), odd.ravel()).reshape(h, lw, 3); empty = cov < .05; col[empty] = a * .5 + b * .5
            sl = (slice(y, y + h), slice(x + l * lw, x + (l + 1) * lw)); S.rgb[sl] = col; S.a[sl] = cov; S.full[sl] = True; S.ao[sl] = 1; gx = np.zeros_like(tone); gx[:, 1:-1] = (tone[:, :-2] - tone[:, 2:]) * .5; S.slope[sl] = np.stack([np.clip(gx * 1.6, -.7, .7), gx * 0], -1)

    # ----------------------------------------------------------------- cloth
    def pattern(self, p, g, k=1.0):
        """The seams, pockets and folds the team drew for this suit: how light it is there, and how it slopes."""
        n, a = p.mh; uv = (p.suv[g['cor']] * g['b']).sum(1); d = picture(f'{self.clothes}{n}/textures/{n}_diffuse.png'); nm = picture(f'{self.clothes}{n}/textures/{n}_normal.png'); hh, ww = d.shape[:2]; px = np.stack([uv[:, 0] * ww, (1 - uv[:, 1]) * hh], 1); L = d @ np.array([.3, .59, .11]); lo = blur(L, 9); f = sample((L / np.maximum(lo, .04))[..., None], px)[:, 0]; wide = sample(blur(L, 14)[..., None], px)[:, 0]; n3 = sample(nm, px) * 2 - 1; z = np.maximum(n3[:, 2], .4); return f, wide, np.stack([n3[:, 0] / z, -n3[:, 1] / z], 1) * a * k

    def do_trousers(self, g, p):
        P = g['P']; fab = g['fab']; k = self.D.kind
        if k == 'kid': return self.gi(g, p)
        f, wide, sl = self.pattern(p, g); f = np.clip(f, .55, 1.5); base = hexc(0x574233) if k == 'grownup' else hexc(0x29292e); n = fbm(P, 25, 3, 3); fade = np.clip((wide - .33) * 1.2, -.2, .3) if k == 'grownup' else np.clip((wide - .33) * .5, -.1, .15)
        col = base * ((.86 + .22 * n + fade * .3) * (1 + (f - 1) * (.40 if k == 'grownup' else .3)))[:, None]; col = mix(col, col * np.array([1.06, 1, .92]), np.clip(fade * 2, 0, 1)); hemline = ss(.014, .004, P[:, 1] - self.D.hemy); return tint(col, 1 - .18 * hemline), None, sl

    def do_shirt(self, g, p): f, w, sl = self.pattern(p, g); P = g['P']; x = P[:, 0]; but = np.zeros(len(P)); return hexc(0x6c6d4a) * (.84 + .3 * fbm(P, 40, 8, 3))[:, None] * (1 - .5 * np.exp(-((np.abs(x + .012)) / .0012) ** 2) * (P[:, 2] > 0))[:, None], None, sl * .6

    def quilt(self, fab, a=.074):
        u, v = fab[:, 0] / a, fab[:, 1] / (a * 1.12); s, t = u + v, u - v; da, db = np.abs(s - np.round(s)), np.abs(t - np.round(t)); d = np.minimum(da, db); pad = (1 - np.exp(-da / .13)) * (1 - np.exp(-db / .13)); return pad, d

    def do_jacket(self, g, p):
        D = self.D
        if D.kind == 'kid': return self.gi(g, p)
        P, fab = g['P'], g['fab']; f, w, sl = self.pattern(p, g, .4); pad, d = self.quilt(fab); col = hexc(0x1d273b) * (.84 + .12 * fbm(P, 30, 3, 3) + .14 * pad)[:, None]; n3 = np.zeros(len(P)); h = .0052 * pad
        if p.name == 'collar': h = h * 0; col = hexc(0x1a2233) * (.84 + .25 * fbm(P, 60, 5, 3))[:, None]
        zd, _ = nearest(P, D.zip); zd = zd[:, 0]
        if p.name == 'jacket':
            tape = ss(.0165, .0145, zd) * ss(.0005, .0015, zd); teeth = (np.sin(P[:, 1] * TAU / .0044) > 0) * ss(.006, .005, zd) * ss(.0015, .0025, zd); col = mix(col, hexc(0xe86a12) * (.86 + .14 * np.cos(P[:, 1] * 1800))[:, None], tape); col = mix(col, hexc(0xb9a27c) * .8, teeth * .6); h = h * ss(.02, .032, zd) + teeth * .0008; st = np.exp(-((zd - .0195) / .0009) ** 2); col = tint(col, 1 - .25 * st); h = h - st * .0008
            low = P[:, 1].min(); hem = np.exp(-((P[:, 1] - low - .030) / .0012) ** 2) * (np.abs(P[:, 0]) < .24); col = tint(col, 1 - .3 * hem); h = h - hem * .0012
        edge = np.clip(f - 1, -.4, .4); col = tint(col, 1 + edge * .5); return col, h, sl

    def cable(self, u, v):
        """Two fat ropes of wool taking turns to go over each other, a gutter either side, a thin chain between. Height 0 to 1, and how deep in shadow."""
        U, V = .104, .098; a = u / U - np.floor(u / U); b = v / V; top = np.zeros(len(u)); over = np.zeros(len(u))
        for s in (1, -1): x = a - .5 - s * .125 * np.cos(TAU * b); k = 1 - (x / .185) ** 2; z = np.sqrt(np.maximum(k, 0)) * (.78 + .30 * s * np.sin(TAU * b)); over = np.where(z > top, x / .185, over); top = np.maximum(top, z)
        gt = np.minimum(a, 1 - a) / .065; chain = np.where(gt < 1, np.sqrt(np.maximum(1 - gt * gt, 0)) * (.50 + .16 * np.sin(TAU * (b * 3))), 0); return np.maximum(top, chain), over

    def do_jumper(self, g, p):
        D = self.D; P, fab = g['P'], g['fab']; s = D.sleeve(P); arm = (D.armw[g['t']] * g['b'][..., 0]).sum(1); low = D.hemy2; cuff = ss(.868, .885, s) * (arm > .5); hem = ss(low + .062, low + .050, P[:, 1]) * (arm < .5); rib = np.maximum(cuff, hem); c, over = self.cable(fab[:, 0] + .052, fab[:, 1]); r = np.cos(TAU * fab[:, 0] / .0125); H_ = c * .0062 * (1 - rib) + rib * (.0022 * r); marl = noise(np.stack([fab[:, 0], fab[:, 1]], 1), (420, 1500), 3); shade = (1 - rib) * (.80 + .24 * np.power(c, .8)) + rib * (.90 + .12 * r); col = hexc(0x838180) * (shade * (.86 + .28 * marl) * (.96 + .08 * fbm(P, 20, 4, 2)))[:, None]; stitch = np.cos(TAU * (fab[:, 1] / .0068 + np.abs(over) * .8)); return tint(col, 1 + .05 * stitch * (1 - rib)), H_, None

    def do_polo(self, g, p): fab = g['fab']; r = np.cos(TAU * fab[:, 0] / .0075); return hexc(0xe2d6bd) * (.90 + .08 * r + .05 * noise(fab, 900, 3))[:, None], .0011 * r, None

    def do_placket(self, g, p):
        x, y, w, h = BOX['extra']; u = (g['uv'][:, 0] - x) / 150 * .125; v = ((g['uv'][:, 1] - y - 90) / 44 - .5) * .034; col = np.broadcast_to(hexc(0xe2d6bd), (len(u), 3)) * (.94 + .06 * np.cos(TAU * u / .0042))[:, None]; hh = .0004 * np.cos(TAU * u / .0042); st = np.exp(-((np.abs(v) - .0125) / .0006) ** 2); col = tint(col, 1 - .22 * st); hh = hh - st * .0006
        for c in (.030, .066, .102): d = np.hypot(u - c, v); m = ss(.0058, .0050, d); holes = (np.hypot(np.abs(u - c) - .0014, np.abs(v) - .0014) < .0007); col = mix(col, hexc(0xa89478) * (1 - .6 * holes)[:, None], m); hh = hh * (1 - m) + m * (.0016 - .0006 * (d < .0038)); col = tint(col, 1 - .3 * np.exp(-((d - .0064) / .0009) ** 2))
        return col, hh, None

    def gi(self, g, p):
        P = g['P']; n = fbm(P, 30, 3, 3); return hexc(0x232328) * (.86 + .28 * n)[:, None], None, None

    def do_lapel(self, g, p):
        x0, y0, x1, y1 = g['box']; v = (g['uv'][:, 1] - p.uv[:, 1].min()) / np.ptp(p.uv[:, 1]); rows = np.abs(v * 6 - np.round(v * 6)); st = np.exp(-(rows / .09) ** 2) * (v > .06) * (v < .94); col = hexc(0x28282e) * (.9 + .2 * noise(g['P'], 120, 4) - .22 * st)[:, None]; return col, -.0006 * st, None

    def do_belt(self, g, p):
        v = (g['uv'][:, 1] - p.uv[:, 1].min()) / np.ptp(p.uv[:, 1]); k = 7 if p.name != 'belt' else 14; rows = np.abs(v * k - np.round(v * k)); st = np.exp(-(rows / .10) ** 2); col = hexc(0xb8141c) * (.88 + .2 * noise(g['P'], 90, 4) - .20 * st)[:, None]; return col, -.0005 * st, None

    def do_cap(self, g, p):
        x, y, w, h = BOX['extra']; u = (g['uv'][:, 0] - x) / 180; v = (g['uv'][:, 1] - y) / 92; s = np.abs(u * 6 - np.round(u * 6)) / 6 * .58 * np.cos(v * 1.45); seam = np.exp(-(s / .0013) ** 2); st = np.exp(-((s - .0044) / .0009) ** 2); col = self.BRICK * (.92 + .16 * fbm(g['P'], 60, 3, 3))[:, None] * (1 - .30 * seam + .10 * st)[:, None]; col = tint(col, 1 - .10 * ss(.10, .03, v)); col = tint(col, 1 - .22 * np.exp(-(v / .05) ** 2) * ss(.55, .85, np.cos(TAU * u))); eye = np.hypot((np.abs(u * 6 - np.floor(u * 6) - .5)) * .095, (v - .60) * .14); col = tint(col, 1 - .5 * ss(.0034, .0022, eye))
        # Behind: the arch they all have, with the strap across the bottom of it and his hair in it.
        du = (u - .5) * .58 / .034; dv = (v - .055) * .20 / .040; arch = np.hypot(du, np.maximum(dv, 0)); hole = ss(1.02, .94, arch) * (v > .075); edge = np.exp(-((arch - 1.10) / .06) ** 2) * (v > .04); col = tint(col, 1 + .28 * edge); col = col * (1 - hole)[:, None] + mix(np.broadcast_to(hexc(0x1a120d), col.shape), hexc(0x5d5852), ss(.45, .8, noise(g['P'], (700, 110, 700), 6)) * .5) * (.7 + .6 * noise(g['P'], 500, 5))[:, None] * hole[:, None]
        return col, -.0012 * seam - .0005 * st - .0006 * np.exp(-((v - .13) / .012) ** 2) - .0030 * hole, None

    BRICK = hexc(0x6b2a20)        # plain dark brick red, and the same all over it: what tells the peak from the crown is the light

    def do_brim(self, g, p):
        x, y, w, h = BOX['extra']; v = (g['uv'][:, 1] - y - 96) / 68; under = ss(.515, .535, v); rows = np.abs(v * 12 - np.round(v * 12)); st = np.exp(-(rows / .10) ** 2) * (v < .44) * (v > .10); sewn = ss(.14, .05, v)
        up = self.BRICK * (.96 + .14 * (fbm(g['P'], 60, 3, 3) - .5) - .05 * st - .30 * sewn)[:, None]
        return up * (1 - under)[:, None] + hexc(0x1d0b09) * under[:, None], -.0003 * st, None

    def do_shoe(self, g, p):
        D = self.D; P, N = g['P'], g['N']; J = D.J; low = D.floor; f = J['toeL'] - J['footL']; f = unit(np.array([f[0], 0, f[2]])); r = P - J['footL']; z = r @ f; y = P[:, 1] - low; k = D.w['height'] / 1.75; n = fbm(P, 200, 5, 2)
        sole = .021 * k + .006 * k * ss(.0, -.08, z); a = ss(sole + .0018, sole, y); bottom = ss(.006, .003, y) * (N[:, 1] < -.5)
        if D.kind == 'redhead':
            col = hexc(0x19181a) * (.9 + .25 * n)[:, None]; h = -.0008 * np.exp(-((y - sole - .004) / .0008) ** 2); return tint(col, 1 - .3 * a), h, None
        up = hexc(0x1d2638) if D.kind == 'grownup' else hexc(0x24242a); col = up * (.85 + .3 * n)[:, None]; mid = hexc(0xbfb9ad) if D.kind == 'grownup' else hexc(0xd6d2c8); groove = np.exp(-((y - sole * .55) / .0011) ** 2); col = mix(col, mid * (.84 + .2 * noise(P, 60, 6) - .25 * groove)[:, None] * (1 - .25 * ss(.012, .002, y))[:, None], a); col = mix(col, np.broadcast_to(hexc(0x2a2a2c), col.shape), bottom); h = .0016 * a - .0009 * groove * a; cap = np.exp(-((z - .135 * k - .6 * (r @ np.cross([0, 1, 0], f)) ** 2 * 20) / .0010) ** 2) * (1 - a); col = tint(col, 1 - .3 * cap); h = h - cap * .0007
        # Laces: flat rungs across the tongue, over a slightly paler panel.
        x = r @ np.cross([0, 1.0, 0], f); top = (N[:, 1] > .25) & (z > .030 * k) & (z < .118 * k) & (np.abs(x - .002) < .021 * k); t = z / (.0155 * k); rung = ss(.34, .24, np.abs(t - np.round(t))) * top; side = np.exp(-((np.abs(x - .002) - .0215 * k) / .0016) ** 2) * (N[:, 1] > .1) * (z > .025 * k) * (z < .122 * k); lace = hexc(0x8f96a3) if D.kind == 'grownup' else hexc(0xc9c6be); col = mix(col, lace * (.85 + .2 * np.cos(x * 5000))[:, None], rung * .9); h = h + rung * .0016 - side * .0008; col = tint(col, 1 - .25 * side); sock = P[:, 1] > J['footL'][1] + .034 * k
        return col, h, None
