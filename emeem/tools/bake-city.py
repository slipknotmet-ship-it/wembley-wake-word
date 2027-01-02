#!/usr/bin/env python3
"""Bakes public/assets/city/ from Poly Haven scans (all CC0).

    python3 -I tools/bake-city.py DOWNLOADS OUT walls|bits|shops|all [wall ...]

DOWNLOADS holds  tex/<asset>/{d,n,arm}.jpg   1k wall textures
            and  gltf/<asset>/<asset>.gltf   1k models, as their API serves them.

walls  fourteen tiling surfaces: six bricks, clapboard, shingle, slate, granite, ashlar
       and so on. Each is levelled, so that no stain in the scan marks the repeat, and
       brought to one brightness and to grey, so that the table of colours in
       src/world/buildingStyles.js decides what colour a wall is. The normal map carries
       roughness in its blue and occlusion in its alpha, as everywhere in this game.
bits   one picture with everything that is a THING and not a surface: doors, shutters,
       ironwork, ivy, flower boxes, the signs of eleven trades, and the rooms you see
       through the windows. Each is a real model looked at straight on, or drawn here.
       Whatever carried lettering was left out or painted over.
shops  eight shops: the wall behind and what is set out in the window. The alpha says how
       near each thing stands to the glass; setOut() in buildingSkin.js walks through it.

Looking at a model costs memory. It is done in slices, and wants about 2 GB.

The rectangles of the bits are written here and read in src/world/buildingKit.js (BITS).
"""
import json
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# name, asset, how much of its own colour differences it keeps, levelling, normal strength
# (how many metres a tile covers is in src/world/buildingSkin.js, SIZES)
WALLS = [
    ('red', 'medieval_red_brick', 1.0, 0.75, 1.0),
    ('stock', 'yellow_brick', 1.0, 0.7, 1.0),
    ('dark', 'brick_wall_10', 1.0, 0.7, 1.0),
    ('clink', 'brick_wall_001', 0.9, 0.7, 0.9),
    ('ashlar', 'sandstone_blocks_08', 0.55, 0.8, 1.3),
    ('plaster', 'painted_plaster_wall', 0.25, 0.75, 1.2),
    ('clap', 'exterior_wall_cladding_03', 0.3, 0.9, 1.0),
    ('shingle', 'roof_slates_02', 0.5, 0.6, 1.0),
    ('concrete', 'concrete_wall_008', 0.35, 0.7, 1.2),
    ('metal', 'box_profile_metal_sheet', 0.0, 0.8, 1.0),
    ('worn', 'painted_worn_brick', 0.5, 0.7, 1.2),
    ('slate', 'roof_slates_03', 0.7, 0.6, 1.1),
    ('block', 'stone_brick_wall_001', 0.45, 0.75, 1.0),
    ('wash', 'brick_wall_09', 1.0, 0.6, 1.2),
]
MEAN = 0.25          # linear brightness every wall is brought to; the shader multiplies by 4 x tint
D_SIZE, N_SIZE, D_Q, N_Q = 1024, 512, 74, 82

lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
LUM = np.array([0.2126, 0.7152, 0.0722])


def load(path, size=None, mode='RGB'):
    im = Image.open(path).convert(mode)
    if size and im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float64) / 255


def low(a, cut):
    """The slow part of a tiling picture: everything broader than 1/cut of a tile."""
    F = np.fft.fft2(a, axes=(0, 1))
    fy = np.fft.fftfreq(a.shape[0]) * a.shape[0]
    fx = np.fft.fftfreq(a.shape[1]) * a.shape[1]
    k = np.exp(-(fy[:, None] ** 2 + fx[None] ** 2) / (2 * cut * cut))
    return np.fft.ifft2(F * (k[..., None] if a.ndim == 3 else k), axes=(0, 1)).real


def save(a, path, q):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(path, 'WEBP', quality=q, method=6, exact=True, alpha_quality=70)
    return im


# Pieces of a scan that would tell on every repeat - the ridge of a roof, a sticker, holes -
# and where in the same scan to take something better from: x0, y0, x1, y1, dx, dy in tiles.
MEND = {
    'slate': [(0, 0, 1, 0.0655, 0, 0.4830)],
    'block': [(0.398, 0.672, 0.452, 0.737, 0.06, -0.085), (0.0, 0.008, 0.112, 0.062, 0.325, 0.0), (0.460, 0.203, 0.566, 0.264, 0.06, 0.066), (0.872, 0.008, 1.0, 0.062, -0.37, 0.0)],
}


def mend(name, a):
    n = a.shape[0]
    was = a.copy()
    for x0, y0, x1, y1, dx, dy in MEND.get(name, []):
        x, y = np.arange(n), np.arange(n)
        f = 0.005 * n                                         # how soft the edge of the patch is
        kx = np.ones(n) if x1 - x0 > 0.999 else np.clip(np.minimum(x - x0 * n, x1 * n - x) / f, 0, 1) * ((x > x0 * n) & (x < x1 * n))
        # At the edge of the tile the patch goes on round the back.
        ky = np.clip(np.minimum(y - y0 * n + (f if y0 <= 0 else 0), y1 * n - y) / f, 0, 1)
        k = (ky[:, None] * kx[None])[..., None]
        src = np.roll(was, (-int(round(dy * n)), -int(round(dx * n))), (0, 1))
        a = a * (1 - k) + src * k
    return a


def clapboard(src):
    """Boards eleven centimetres apart, each lapping over the one below: eighteen to a
    tile of two metres. No scan had them; the grain of the wood and its stains are one's."""
    D, N = D_SIZE, N_SIZE
    k = 18
    g = lin(load(f'{src}/tex/white_planks_clean/d.jpg', D)) @ LUM
    g = np.rot90(g / low(g, 6.0))                          # grain runs along the board
    w = lin(load(f'{src}/tex/exterior_wall_cladding_03/d.jpg', D)) @ LUM
    w = w / w.mean()
    rng = np.random.default_rng(3)
    y = np.arange(D) / D * k
    i, f = np.floor(y).astype(int), y % 1.0                 # f: 0 at the head of a board, 1 at its thick foot
    c = np.tile((1.0 - 0.58 * np.exp(-f / 0.055) - 0.10 * np.exp(-f / 0.22))[:, None], (1, D))
    c *= rng.uniform(0.93, 1.05, k)[i][:, None]
    c *= 1 + 0.9 * (np.roll(g, 211, 1) - 1) + 0.35 * (w - 1)
    for j in range(k):                                      # where two lengths of board meet
        for x in rng.integers(0, D, 1 + j % 2):
            c[(i == j), x:x + 2] *= 0.62
    y = np.arange(N) / N * k
    f = y % 1.0
    ny = np.where(f > 0.93, -0.55, 0.16)
    n = np.dstack([np.zeros((N, N)), np.tile(ny[:, None], (1, N)), np.ones((N, N))])
    gg = np.asarray(Image.fromarray(g.astype(np.float32), 'F').resize((N, N), Image.BOX))
    n[..., 1] += np.gradient(gg, axis=0) * 2.0
    ao = np.tile((1 - 0.55 * np.exp(-f / 0.07))[:, None], (1, N))
    return c[..., None] * np.array([1.0, 1.0, 1.0]), n, ao


def walls(src, out, only=None):
    for name, asset, keep, level, bump in WALLS:
        if only and name not in only:
            continue
        if name == 'clap':
            c, n, ao = clapboard(src)
            save(srgb(c * (MEAN / c.mean())), f'{out}/{name}_d.webp', D_Q)
            n[..., :2] *= bump
            save(np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.full(ao.shape, 0.62), 0.25 + 0.75 * ao]), f'{out}/{name}_n.webp', N_Q)
            continue
        c = lin(load(f'{src}/tex/{asset}/d.jpg', D_SIZE))
        y = c @ LUM
        s = low(y, 3.0)
        c *= (1 - level + level * y.mean() / np.maximum(s, 1e-3))[..., None]
        y = c @ LUM
        hue = c / np.maximum(y, 1e-4)[..., None]
        mean = (c.mean((0, 1)) / y.mean())
        hue = hue / mean                                    # neutral on average
        hue = hue ** (0.35 + 0.65 * keep) if keep < 1 else hue
        # Neutral on average, so that the colour in the table is the colour of the wall
        # and the mortar keeps its distance from the brick whatever that is.
        c = y[..., None] * hue * (MEAN / y.mean())
        save(srgb(mend(name, c)), f'{out}/{name}_d.webp', D_Q)
        n = load(f'{src}/tex/{asset}/n.jpg', N_SIZE) * 2 - 1
        arm = load(f'{src}/tex/{asset}/arm.jpg', N_SIZE)
        n[..., :2] *= bump
        p = np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, arm[..., 1], 0.25 + 0.75 * arm[..., 0]])
        save(mend(name, p), f'{out}/{name}_n.webp', N_Q)
        print(name, 'rough %.2f' % arm[..., 1].mean(), 'ao %.2f' % arm[..., 0].mean(), 'mean colour', np.round(mean, 2))


# ------------------------------------------------------------- looking at models
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def rot(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


class Scan:
    def __init__(s, root, name, only=None):
        s.dir = f'{root}/gltf/{name}'
        g = s.g = json.load(open(f'{s.dir}/{name}.gltf'))
        for b in g['buffers'] + g.get('images', []):
            assert '..' not in b['uri'] and not b['uri'].startswith('/')
        s.buf = [np.fromfile(f"{s.dir}/{b['uri']}", np.uint8) for b in g['buffers']]
        s.im = {}
        s.parts = []

        def walk(i, M):
            n = g['nodes'][i]
            T = np.eye(4)
            if 'matrix' in n:
                T = np.array(n['matrix'], float).reshape(4, 4).T
            else:
                T[:3, :3] = rot(n.get('rotation', [0, 0, 0, 1])) * np.array(n.get('scale', [1, 1, 1]))
                T[:3, 3] = n.get('translation', [0, 0, 0])
            M = M @ T
            if 'mesh' in n and (only is None or only(n.get('name', ''))):
                for p in g['meshes'][n['mesh']]['primitives']:
                    a = p['attributes']
                    P = s.acc(a['POSITION']).astype(float) @ M[:3, :3].T + M[:3, 3]
                    N = s.acc(a['NORMAL']).astype(float) @ np.linalg.inv(M[:3, :3])
                    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
                    s.parts.append([P, N, s.acc(a['TEXCOORD_0']).astype(float), s.acc(p['indices']).reshape(-1, 3).astype(int), p.get('material', 0), s])
            for c in n.get('children', []):
                walk(c, M)
        for r in g['scenes'][g.get('scene', 0)]['nodes']:
            walk(r, np.eye(4))

    def acc(s, i):
        a = s.g['accessors'][i]
        v = s.g['bufferViews'][a['bufferView']]
        t = CT[a['componentType']]
        c = NC[a['type']]
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        sz = np.dtype(t).itemsize * c
        b = s.buf[v['buffer']]
        st = v.get('byteStride', 0)
        if st and st != sz:
            return np.lib.stride_tricks.as_strided(b[o:], (a['count'], sz), (st, 1)).copy().view(t).reshape(-1, c)
        return b[o:o + a['count'] * sz].view(t).reshape(-1, c)

    def tex(s, m, kind):
        if (m, kind) not in s.im:
            M = s.g['materials'][m]
            p = M.get('pbrMetallicRoughness', {})
            r = {'c': p.get('baseColorTexture'), 'a': p.get('metallicRoughnessTexture'), 'n': M.get('normalTexture')}[kind]
            v = None
            if r is not None:
                u = s.g['images'][s.g['textures'][r['index']]['source']]['uri']
                v = np.asarray(Image.open(f'{s.dir}/{u}').convert('RGBA' if kind == 'c' else 'RGB'))
            s.im[(m, kind)] = v
        return s.im[(m, kind)]

    def box(s):
        a = np.concatenate([p[0] for p in s.parts])
        return a.min(0), a.max(0)

    def crop(s, x0, x1):
        """Only the pieces whose middle lies between x0 and x1: some files hold several things in a row."""
        out = []
        for P, N, U, I, m, q in s.parts:
            c = P[I][:, :, 0].mean(1)
            out.append([P, N, U, I[(c >= x0) & (c <= x1)], m, q])
        s.parts = out
        return s

    def at(s, x, y=0.0, z=0.0, h=None, yaw=0.0, k=None):
        """Stood with its foot at (x, y, z), scaled to height h, turned by yaw."""
        c, n = np.cos(yaw), np.sin(yaw)
        R = np.array([[c, 0, n], [0, 1, 0], [-n, 0, c]])
        ps = [[p[0] @ R.T, p[1] @ R.T] + p[2:] for p in s.parts]
        a = np.concatenate([p[0][p[3].ravel()] for p in ps if len(p[3])])
        lo, hi = a.min(0), a.max(0)
        f = k or ((h / (hi[1] - lo[1])) if h else 1.0)
        o = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
        return [[(p[0] - o) * f + [x, y, z]] + p[1:] for p in ps]


def look(t, uv):
    h, w = t.shape[:2]
    return t[np.floor(uv[:, 1] * h).astype(int) % h, np.floor(uv[:, 0] * w).astype(int) % w]


def ortho(parts, x0, x1, y0, y1, W, H, ss=2, density=5):
    """Seen straight on from +z: enough points scattered over every triangle that the
    nearest one in each pixel is the picture. Returns rgb (linear), a, n, rough, ao, z."""
    w, h = W * ss, H * ss
    rng = np.random.default_rng(7)
    # One depth buffer, and the points in slices: a door alone is ten million of them, and
    # kept all at once they take more memory than a shared machine has to give.
    Z = np.full(w * h, -np.inf)
    C, Nn, Ar = np.zeros((w * h, 3), np.float32), np.zeros((w * h, 3), np.float32), np.zeros((w * h, 3), np.float32)
    for P, N, U, I, m, s in parts:
        if not len(I):
            continue
        X = (P[:, 0] - x0) / (x1 - x0) * w
        Y = (y1 - P[:, 1]) / (y1 - y0) * h
        a, b, c = I.T
        A = np.abs((X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a])) / 2
        n = np.ceil(A * density + 1).astype(int)
        mn = lambda V: np.minimum(np.minimum(V[a], V[b]), V[c])
        mx = lambda V: np.maximum(np.maximum(V[a], V[b]), V[c])
        n *= (mn(X) < w) & (mx(X) >= 0) & (mn(Y) < h) & (mx(Y) >= 0)
        col, arm, nt = s.tex(m, 'c'), s.tex(m, 'a'), s.tex(m, 'n')
        whole = np.repeat(np.arange(len(I), dtype=np.int32), n)
        for at in range(0, len(whole), 400000):
            T = I[whole[at:at + 400000]]
            q = rng.random((len(T), 2))
            k = q.sum(1) > 1
            q[k] = 1 - q[k]
            l = np.stack([1 - q.sum(1), q[:, 0], q[:, 1]], 1)
            ip = lambda V: (V[T] * (l[..., None] if V.ndim > 1 else l)).sum(1)
            x, y, z = ip(X), ip(Y), ip(P[:, 2])
            ok = (x >= 0) & (x < w) & (y >= 0) & (y < h)
            T, l, x, y, z = T[ok], l[ok], x[ok], y[ok], z[ok]
            uv, nv = ip(U), ip(N)
            cc = look(col, uv) / 255 if col is not None else np.tile(np.array(s.g['materials'][m].get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1]), float), (len(x), 1))
            ar = look(arm, uv) / 255 if arm is not None else np.tile([1, 0.6, 0.0], (len(x), 1))
            if nt is not None:
                p0, p1, p2 = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
                d1, d2 = U[T[:, 1]] - U[T[:, 0]], U[T[:, 2]] - U[T[:, 0]]
                det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
                det = np.where(np.abs(det) < 1e-12, 1e-12, det)[:, None]
                tg = ((p1 - p0) * d2[:, 1:2] - (p2 - p0) * d1[:, 1:2]) / det
                bt = (-(p1 - p0) * d2[:, 0:1] + (p2 - p0) * d1[:, 0:1]) / det
                tg /= np.linalg.norm(tg, axis=1, keepdims=True) + 1e-9
                bt /= np.linalg.norm(bt, axis=1, keepdims=True) + 1e-9
                g = look(nt, uv) / 127.5 - 1
                nv = nv * g[:, 2:3] + tg * g[:, 0:1] - bt * g[:, 1:2]
                nv /= np.linalg.norm(nv, axis=1, keepdims=True) + 1e-9
            px = y.astype(int) * w + x.astype(int)
            k = np.where((cc[:, 3] > 0.5) & (z >= Z[px]))[0]
            k = k[np.argsort(z[k], kind='stable')]
            best = np.full(w * h, -1, np.int32); best[px[k]] = k
            hit = np.where(best >= 0)[0]; k = best[hit]
            Z[hit], C[hit], Nn[hit], Ar[hit] = z[k], lin(cc[k, :3]), nv[k], ar[k]
    cov = Z > -np.inf

    def grid(V, bg):
        g = np.where(cov[:, None], V, np.array(bg, np.float32))
        return g.reshape(H, ss, W, ss, -1)
    cv = cov.reshape(H, ss, W, ss, 1).astype(float)
    k = np.maximum(cv.mean((1, 3)), 1e-6)
    dn = lambda V, bg: (grid(V, bg) * cv).mean((1, 3)) / k
    n = dn(Nn, [0, 0, 1])
    ar = dn(Ar, [1, 0.6, 0])
    return {'rgb': dn(C, [0, 0, 0]), 'a': cv.mean((1, 3))[..., 0], 'n': n / (np.linalg.norm(n, axis=2, keepdims=True) + 1e-9), 'rough': ar[..., 1], 'ao': ar[..., 0], 'z': dn(Z[:, None], [0])[..., 0]}


def shade(o):
    """Light from the ceiling and the window, and the dark where one thing stands close to another."""
    l = 0.62 + 0.38 * np.clip(o['n'] @ np.array([0.15, 0.75, 0.64]), 0, 1)
    z = np.where(o['a'] > 0.3, o['z'], -1.0)
    im = Image.fromarray(((z + 1.5) * 80).clip(0, 255).astype(np.uint8))
    soft = np.asarray(im.filter(ImageFilter.GaussianBlur(4))).astype(float) / 80 - 1.5
    l = l * (1 - 0.55 * np.clip((soft - z) * 1.6, 0, 0.9)) * (0.5 + 0.5 * o['ao'])
    return o['rgb'] * l[..., None]


class Sheet:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.d = np.zeros((h, w, 4))
        s.n = np.dstack([np.full((h, w), 0.5), np.full((h, w), 0.5), np.full((h, w), 0.6), np.ones((h, w))])
        s.rects = {}

    def put(s, name, x, y, rgb, a, n=None, rough=None, ao=None):
        h, w = a.shape
        s.rects[name] = [x, y, w, h]
        # What is see-through still has a colour: the one beside it, so that no
        # dark rim creeps in when the picture shrinks.
        W = a[..., None].copy()
        C = rgb * W
        for r in (2, 6, 20, 60):
            k = np.asarray(Image.fromarray((W[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(float)[..., None] / 255
            b = np.dstack([np.asarray(Image.fromarray(C[..., i].astype(np.float32), 'F').resize((max(1, w // r), max(1, h // r)), Image.BOX).resize((w, h), Image.BILINEAR)) for i in range(3)])
            kk = np.asarray(Image.fromarray(W[..., 0].astype(np.float32), 'F').resize((max(1, w // r), max(1, h // r)), Image.BOX).resize((w, h), Image.BILINEAR))[..., None]
            C = C + (1 - W) * b
            W = W + (1 - W) * kk
        C = C / np.maximum(W, 1e-3)
        s.d[y:y + h, x:x + w, :3] = srgb(np.clip(C, 0, 1))
        s.d[y:y + h, x:x + w, 3] = a
        if n is not None:
            s.n[y:y + h, x:x + w, 0] = n[..., 0] * 0.5 + 0.5
            s.n[y:y + h, x:x + w, 1] = n[..., 1] * 0.5 + 0.5
        if rough is not None:
            s.n[y:y + h, x:x + w, 2] = rough
        if ao is not None:
            s.n[y:y + h, x:x + w, 3] = 0.3 + 0.7 * ao


rngp = np.random.default_rng(5)
GOODS = [(0.30, 0.10, 0.07), (0.07, 0.14, 0.22), (0.40, 0.30, 0.14), (0.10, 0.20, 0.12), (0.60, 0.56, 0.47), (0.26, 0.14, 0.18), (0.14, 0.26, 0.28), (0.44, 0.24, 0.13), (0.16, 0.11, 0.08), (0.46, 0.45, 0.42)]


def over(rgb, a, img):
    """Lays a painted picture over a baked one."""
    v = np.asarray(img).astype(float) / 255
    k = v[..., 3:4]
    return rgb * (1 - k) + lin(v[..., :3]) * k, np.maximum(a, v[..., 3])


def under(rgb, a, img):
    v = np.asarray(img).astype(float) / 255
    k = a[..., None]
    return rgb * k + lin(v[..., :3]) * (1 - k), np.maximum(a, v[..., 3])


def scene(parts, wm, hm, W, H, paint=None, behind=None):
    o = ortho(parts, -wm / 2, wm / 2, 0, hm, W, H)
    rgb, a = shade(o), o['a']
    for f, g in ((behind, under), (paint, over)):
        if f:
            im = Image.new('RGBA', (W * 4, H * 4), (0, 0, 0, 0))
            f(im, W * 4 / wm, H * 4)
            rgb, a = g(rgb, a, im.resize((W, H), Image.LANCZOS))
    return rgb, a, o


def frames(im, px, H, spec):
    """Pictures on the wall: a few shapes in a frame, nobody's work and nothing written."""
    d = ImageDraw.Draw(im)
    W = im.width
    for x, y, w, h in spec:
        r = [W / 2 + (x - w / 2) * px, H - (y + h / 2) * px, W / 2 + (x + w / 2) * px, H - (y - h / 2) * px]
        d.rectangle(r, fill=(44, 30, 20, 255))
        e = 0.045 * px
        q = [r[0] + e, r[1] + e, r[2] - e, r[3] - e]
        a, b, c = [tuple(int(v * 255) for v in srgb(np.array(GOODS[i]) * 0.9)) for i in rngp.choice(len(GOODS), 3, replace=False)]
        d.rectangle(q, fill=a + (255,))
        d.rectangle([q[0], (q[1] + q[3]) / 2, q[2], q[3]], fill=b + (255,))
        d.ellipse([q[0] + (q[2] - q[0]) * 0.3, q[1] + (q[3] - q[1]) * 0.25, q[0] + (q[2] - q[0]) * 0.75, q[1] + (q[3] - q[1]) * 0.7], fill=c + (255,))


# ----------------------------------------------------------------- made by hand
# What no scan exists of is built here out of plain shapes and lit with the rest.

class Plain:
    """Stands in for a Scan where a thing has one colour all over."""
    def __init__(s, colour, rough=0.6):
        c = list(colour) + [1]
        s.g = {'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [srgb(np.array(v, float)) if i < 3 else v for i, v in enumerate(c)]}}]}
        s.rough = rough

    def tex(s, m, kind):
        return None


def turn(ax=0.0, ay=0.0, az=0.0):
    cx, sx, cy, sy, cz, sz = np.cos(ax), np.sin(ax), np.cos(ay), np.sin(ay), np.cos(az), np.sin(az)
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])


def block(c, size, colour, R=None):
    """A box with its middle at c."""
    v, n, f = [], [], []
    for ax in range(3):
        for sg in (-1, 1):
            e = np.zeros(3); e[ax] = sg
            u = np.roll(e, 1); w = np.cross(e, u)
            k = len(v)
            for a_, b_ in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                v.append((e + u * a_ + w * b_) / 2); n.append(e)
            f += [[k, k + 1, k + 2], [k, k + 2, k + 3]]
    v, n = np.array(v) * size, np.array(n, float)
    if R is not None:
        v, n = v @ R.T, n @ R.T
    return [[v + c, n, np.zeros((len(v), 2)), np.array(f), 0, Plain(colour)]]


def lathe(c, prof, colour, R=None, n=20, squash=1.0):
    """Turned on a lathe about y: prof is [(y, r), ...] from the foot up."""
    P = np.array(prof, float)
    d = np.gradient(P, axis=0)
    v, nn, f = [], [], []
    for i, (y, r) in enumerate(P):
        for j in range(n + 1):
            t = j / n * 2 * np.pi
            v.append([np.sin(t) * r, y, np.cos(t) * r * squash])
            m = np.array([np.sin(t) * d[i, 0], -d[i, 1], np.cos(t) * d[i, 0]])
            nn.append(m / (np.linalg.norm(m) + 1e-9))
    for i in range(len(P) - 1):
        for j in range(n):
            k = i * (n + 1) + j
            f += [[k, k + 1, k + n + 2], [k, k + n + 2, k + n + 1]]
    v, nn = np.array(v), np.array(nn)
    if R is not None:
        v, nn = v @ R.T, nn @ R.T
    return [[v + c, nn, np.zeros((len(v), 2)), np.array(f), 0, Plain(colour)]]


def ball(c, r, colour, R=None, n=10):
    r = np.ones(3) * r
    q = lathe([0, 0, 0], [(-np.cos(t), max(1e-3, np.sin(t))) for t in np.linspace(0, np.pi, n)], colour, None, n + 4)
    v, m = q[0][0] * r, q[0][1] / r
    m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-9
    if R is not None:
        v, m = v @ R.T, m @ R.T
    q[0][0], q[0][1] = v + c, m
    return q


WOODS = [(0.16, 0.085, 0.045), (0.22, 0.13, 0.07), (0.10, 0.06, 0.04), (0.30, 0.20, 0.11)]
# Nothing in a good shop window is as loud as a tin of paint.
DYES = [(0.30, 0.06, 0.05), (0.05, 0.11, 0.20), (0.36, 0.24, 0.07), (0.06, 0.16, 0.09), (0.50, 0.46, 0.38), (0.19, 0.08, 0.12), (0.09, 0.20, 0.21), (0.13, 0.09, 0.06), (0.40, 0.37, 0.33), (0.24, 0.12, 0.06)]
R0 = np.random.default_rng(11)
dye = lambda k=1.0: np.array(DYES[R0.integers(len(DYES))]) * R0.uniform(0.7, 1.15) * k


def shelves(x0, x1, ys, colour, h=2.3, z=-0.3, deep=0.3):
    o = []
    for y in ys:
        o += block([(x0 + x1) / 2, y - 0.015, z], [x1 - x0, 0.03, deep], colour)
    for x in (x0, x1):
        o += block([x, h / 2, z], [0.04, h, deep], colour)
    o += block([(x0 + x1) / 2, h / 2, z - deep / 2], [x1 - x0, h, 0.02], np.array(colour) * 0.55)
    o += block([(x0 + x1) / 2, h + 0.03, z + 0.02], [x1 - x0 + 0.1, 0.07, deep + 0.06], colour)
    return o


def tomes(x0, x1, y, hmax, z=-0.25):
    """A row of books, upright, with a gap and a leaning one now and then."""
    o, x = [], x0
    while x < x1 - 0.03:
        w, h = R0.uniform(0.018, 0.045), hmax * R0.uniform(0.62, 0.95)
        if x + w > x1:
            break
        o += block([x + w / 2, y + h / 2, z + R0.uniform(-0.01, 0.02)], [w * 0.94, h, 0.17], dye())
        if R0.random() < 0.5:
            o += block([x + w / 2, y + h * 0.76, z + 0.088], [w * 0.9, 0.012, 0.01], (0.42, 0.31, 0.12))
        x += w
        if R0.random() < 0.05:
            x += R0.uniform(0.04, 0.16)
    return o


def jars(x0, x1, y, hmax, z=-0.25, kind='jar'):
    o, x = [], x0
    while x < x1:
        r, h = R0.uniform(0.045, 0.075), hmax * R0.uniform(0.6, 0.9)
        c = dye()
        for _ in range(int(R0.integers(1, 4))):
            if x + 2 * r > x1:
                break
            if kind == 'jar':
                o += lathe([x + r, y, z], [(0, r * 0.9), (0.01, r), (h * 0.72, r), (h * 0.8, r * 0.7)], c) + lathe([x + r, y, z], [(h * 0.79, r * 0.78), (h * 0.9, r * 0.78), (h * 0.92, 0.01)], (0.20, 0.15, 0.09))
                o += block([x + r, y + h * 0.36, z + r], [r * 1.0, h * 0.26, 0.012], (0.50, 0.45, 0.34))
            elif kind == 'tin':
                o += lathe([x + r, y, z], [(0, r), (h * 0.8, r), (h * 0.82, r * 1.04), (h * 0.9, r * 1.04), (h * 0.91, 0.01)], c)
                o += lathe([x + r, y, z], [(h * 0.25, r * 1.01), (h * 0.55, r * 1.01)], c * 0.4 + 0.25)
            else:
                o += lathe([x + r, y, z], [(0, r * 0.62), (h * 0.62, r * 0.62), (h * 0.78, r * 0.22), (h, r * 0.2)], np.array([(0.05, 0.12, 0.06), (0.20, 0.10, 0.03), (0.30, 0.34, 0.30), (0.03, 0.05, 0.12)][R0.integers(4)]))
            x += 2 * r + 0.008
        x += R0.uniform(0, 0.05)
    return o


def cartons(x0, x1, y, hmax, z=-0.25):
    o, x = [], x0
    while x < x1:
        w, h = R0.uniform(0.14, 0.34), hmax * R0.uniform(0.45, 0.95)
        if x + w > x1:
            break
        c = dye(0.9)
        o += block([x + w / 2, y + h / 2, z], [w, h, 0.24], c) + block([x + w / 2, y + h * 0.5, z + 0.122], [w * 0.7, h * 0.4, 0.004], c * 0.4 + 0.2)
        x += w + R0.uniform(0.005, 0.05)
    return o


def hat(x, y, z, kind, c, band_=(0.03, 0.03, 0.03)):
    if kind == 'top':
        return lathe([x, y, z], [(0.02, 0.165), (0.0, 0.14), (0.0, 0.10), (0.01, 0.088), (0.14, 0.084), (0.17, 0.09), (0.172, 0.01)], c) + lathe([x, y, z], [(0.012, 0.09), (0.045, 0.089)], band_)
    if kind == 'bowler':
        return lathe([x, y, z], [(0.022, 0.15), (0.0, 0.135), (0.0, 0.10), (0.01, 0.092), (0.06, 0.093), (0.10, 0.075), (0.125, 0.04), (0.13, 0.005)], c) + lathe([x, y, z], [(0.012, 0.095), (0.04, 0.095)], band_)
    return lathe([x, y, z], [(0.0, 0.18), (0.008, 0.12), (0.01, 0.095), (0.085, 0.078), (0.11, 0.06), (0.095, 0.005)], c, turn(0.12), squash=1.12) + lathe([x, y, z], [(0.012, 0.098), (0.04, 0.092)], band_, turn(0.12), squash=1.12)


def stand(x, y, z, h):
    return lathe([x, y, z], [(0, 0.07), (0.012, 0.07), (0.02, 0.012), (h, 0.012), (h + 0.01, 0.05), (h + 0.02, 0.05)], WOODS[0])


def bunch(x, y, z, r, c, n=26, up=0.34):
    """Flowers in a bucket: stalks and leaves, and a cloud of heads over them."""
    o = lathe([x, y, z], [(0, r * 0.62), (0.26, r * 0.86), (0.27, r * 0.9), (0.28, r * 0.84)], (0.22, 0.235, 0.24))
    for i in range(n):
        a, q = R0.uniform(0, 6.28), np.sqrt(R0.uniform(0, 1)) * r * 1.35
        h = y + 0.26 + up * R0.uniform(0.45, 1) * (1.15 - 0.4 * (q / (r * 1.35)) ** 2)
        p = [x + np.sin(a) * q, h, z + np.cos(a) * q * 0.8]
        k = R0.uniform(0.75, 1.2)
        if i % 3:
            s = R0.uniform(0.022, 0.042)
            o += ball(p, [s, s * 0.62, s], np.clip(np.array(c) * k, 0, 0.9), turn(R0.uniform(0, 1.0), R0.uniform(0, 6)), 7) + ball([p[0], p[1] + 0.006, p[2] + s * 0.66], s * 0.3, (0.36, 0.26, 0.05), None, 5)
        else:
            s = R0.uniform(0.05, 0.1)
            o += ball([p[0], p[1] - 0.07, p[2]], [s * 0.34, s, 0.008], np.array([0.05, 0.13, 0.035]) * k, turn(R0.uniform(-0.6, 0.6), R0.uniform(0, 6), R0.uniform(-0.7, 0.7)), 6)
    return o


def fish(x, y, z, L, yaw, c=(0.42, 0.45, 0.47), back=(0.07, 0.10, 0.12)):
    R = turn(0, yaw, 0)
    f = lambda v: np.array([x, y, z]) + np.array(v) @ R.T
    return ball(f([0, 0, 0]), [L * 0.42, L * 0.085, L * 0.05], c, R, 12) + ball(f([0, L * 0.022, 0]), [L * 0.40, L * 0.07, L * 0.046], back, R, 12) + block(f([-L * 0.46, 0, 0]), [L * 0.13, L * 0.15, 0.008], back, R @ turn(0, 0, 0.0)) + ball(f([L * 0.33, L * 0.015, L * 0.036]), L * 0.013, (0.02, 0.02, 0.02), None, 5)


def lobster(x, y, z, k=1.0):
    c = (0.42, 0.05, 0.025)
    o = ball([x, y, z], np.array([0.055, 0.045, 0.10]) * k, c)
    for i in range(5):
        o += ball([x, y - 0.005, z - (0.1 + i * 0.035) * k], np.array([0.045 - i * 0.004, 0.035, 0.024]) * k, c)
    for s in (-1, 1):
        o += ball([x + s * 0.10 * k, y + 0.01, z + 0.10 * k], np.array([0.035, 0.028, 0.06]) * k, c, turn(0, s * 0.5)) + ball([x + s * 0.07 * k, y, z + 0.05 * k], np.array([0.012, 0.012, 0.05]) * k, c, turn(0, s * 0.8))
    return o


def ice(x0, x1, y, z0, z1, n):
    o = []
    for _ in range(n):
        g = R0.uniform(0.50, 0.82)
        o += block([R0.uniform(x0, x1), y + R0.uniform(-0.01, 0.025), R0.uniform(z0, z1)], R0.uniform(0.02, 0.05, 3), (g * 0.93, g * 0.98, g), turn(*R0.uniform(0, 3, 3)))
    return o


# ------------------------------------------------------------------ joinery

def joinery(W, H, raised, glass=(), knob=(), grooves=(), leaves=1, K=3):
    """
    A door with its front planed: panels with a moulding round them, panes, brass.
    Every rectangle is [x0, y0, x1, y1] in parts of the door from its upper left.
    Grey, so that it can be painted; what shines stays as it is.
    """
    w, h = W * K, H * K
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    Z = np.zeros((h, w))
    px = 170.0 * K / 1000                       # pixels to a millimetre, near enough
    mask = np.zeros((h, w))
    for g, rects in ((False, raised), (True, glass)):
        for r in rects:
            x0, y0, x1, y1 = r[0] * w, r[1] * h, r[2] * w, r[3] * h
            d = np.minimum(np.minimum(xx - x0, x1 - xx), np.minimum(yy - y0, y1 - yy)) / px
            inside = d > 0
            z = np.interp(d, [0, 6, 14, 20, 26, 60, 64], [0, 5, -9, -10, -10, 0, 0] if not g else [0, 5, -9, -10, -10, -10, -10])
            Z = np.where(inside, z, Z)
            if g:
                mask = np.maximum(mask, np.clip((d - 15) / 3, 0, 1))
    for g in grooves:
        d = np.abs(xx / w - g) * w / px
        Z -= np.interp(d, [0, 2, 5], [7, 5, 0])
    for _ in range(3):                          # the plane leaves no edge quite sharp
        Z = (np.roll(Z, 1, 0) + np.roll(Z, -1, 0) + np.roll(Z, 1, 1) + np.roll(Z, -1, 1) + 2 * Z) / 6
    gy, gx = np.gradient(Z, 1 / px)
    n = np.dstack([-gx * 1.2, gy * 1.2, np.ones_like(Z)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    lit = 0.60 + 0.40 * np.clip(n @ np.array([-0.25, 0.72, 0.64]), 0, 1) / 0.64
    soft = np.asarray(Image.fromarray(Z.astype(np.float32), 'F').resize((w // 12, h // 12), Image.BOX).resize((w, h), Image.BICUBIC))
    ao = np.clip(1 - np.clip(soft - Z, 0, 12) / 16, 0.3, 1)
    grain = np.asarray(Image.fromarray((R0.random((h // 40 + 2, w)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(float) / 255
    lum = 0.55 * lit * ao * (0.95 + 0.07 * grain) * np.interp(yy / h, [0, 0.85, 1], [1, 1, 0.84])
    rgb = lum[..., None] * np.ones(3)
    # Panes: dark, a little sky in the upper half.
    pane = (0.012 + 0.05 * np.clip(1 - yy / h * 1.4, 0, 1))[..., None] * np.array([0.9, 1.0, 1.15])
    rgb = rgb * (1 - mask[..., None]) + pane * mask[..., None]
    rough = np.where(mask > 0.5, 0.08, 0.5)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for kind, x, y in knob:
        cx, cy = x * w, y * h
        mm = lambda v: v * px
        b, lo, hi = (150, 112, 48, 255), (70, 48, 18, 255), (232, 200, 130, 255)
        if kind == 'knob':
            d.rounded_rectangle([cx - mm(22), cy - mm(60), cx + mm(22), cy + mm(90)], mm(8), fill=b, outline=lo, width=K)
            d.ellipse([cx - mm(28), cy - mm(28), cx + mm(28), cy + mm(28)], fill=b, outline=lo, width=K); d.ellipse([cx - mm(16), cy - mm(20), cx + mm(2), cy - mm(4)], fill=hi)
        elif kind == 'slot':
            d.rounded_rectangle([cx - mm(120), cy - mm(26), cx + mm(120), cy + mm(26)], mm(6), fill=b, outline=lo, width=K); d.rectangle([cx - mm(96), cy - mm(9), cx + mm(96), cy + mm(5)], fill=lo)
        elif kind == 'knock':
            d.ellipse([cx - mm(34), cy - mm(34), cx + mm(34), cy + mm(34)], fill=b, outline=lo, width=K); d.arc([cx - mm(42), cy - mm(10), cx + mm(42), cy + mm(110)], 0, 360, fill=b, width=int(mm(15))); d.ellipse([cx - mm(14), cy - mm(18), cx + mm(2), cy - mm(4)], fill=hi)
        elif kind == 'bar':
            d.rounded_rectangle([cx - mm(14), cy - mm(190), cx + mm(14), cy + mm(190)], mm(10), fill=b, outline=lo, width=K)
        elif kind == 'plate':
            d.rectangle([cx - mm(390), cy - mm(70), cx + mm(390), cy + mm(70)], fill=(122, 92, 42, 255), outline=lo, width=K)
        elif kind == 'strap':
            d.rectangle([cx - mm(30), cy - mm(26), cx + mm(700), cy + mm(26)], fill=(32, 32, 33, 255), outline=(12, 12, 12, 255), width=K)
            for i in range(6):
                d.ellipse([cx + mm(20 + i * 120), cy - mm(10), cx + mm(40 + i * 120), cy + mm(10)], fill=(80, 80, 82, 255))
    small = lambda v: np.asarray(Image.fromarray((np.clip(v, 0, 1) * 65535).astype(np.uint16).astype(np.int32), 'I').resize((W, H), Image.BOX)).astype(float) / 65535
    v = np.asarray(im.resize((W, H), Image.LANCZOS)).astype(float) / 255
    k = v[..., 3:4]
    rgb = np.dstack([small(rgb[..., i]) for i in range(3)]) * (1 - k) + lin(v[..., :3]) * k
    nn = np.dstack([small(n[..., i] * 0.5 + 0.5) * 2 - 1 for i in range(3)])
    return rgb, nn, np.where(k[..., 0] > 0.5, 0.3, small(rough)), small(ao)


SIX = [[x, y0, x + 0.31, y1] for x in (0.13, 0.56) for y0, y1 in ((0.06, 0.20), (0.245, 0.555), (0.64, 0.93))]


def iron(W, H, ornate):
    """A balcony panel, cut out of iron: bars, and scrolls between two of the rails."""
    K = 6
    im = Image.new('L', (W * K, H * K), 0)
    d = ImageDraw.Draw(im)
    w, h = im.size
    t = int(0.019 * h)
    for y in (0.02, 0.16, 0.90) if ornate else (0.02, 0.90):
        d.rectangle([0, y * h, w, y * h + t * 1.6], fill=255)
    n = 12
    for i in range(n):
        x = (i + 0.5) / n * w
        d.rectangle([x - t / 2, 0.03 * h, x + t / 2, h], fill=255)
    if ornate:
        for i in range(4):
            cx = (i + 0.5) / 4 * w
            for s in (-1, 1):
                for r0, cy in ((0.13, 0.36), (0.13, 0.70)):
                    p = []
                    for j in range(40):
                        q = j / 39
                        a = q * 4.6 * np.pi / 2
                        r = h * r0 * (1 - 0.72 * q)
                        p.append((cx + s * (h * 0.02 + r0 * h - r * np.cos(a)) * 0.9, cy * h + (1 if cy < 0.5 else -1) * r * np.sin(a)))
                    d.line(p, fill=255, width=int(t * 0.95), joint='curve')
            d.ellipse([cx - t * 1.5, 0.53 * h - t * 1.5, cx + t * 1.5, 0.53 * h + t * 1.5], fill=255)
        for i in range(n * 2):
            x = (i + 0.5) / (n * 2) * w
            d.ellipse([x - 0.028 * h, 0.065 * h, x + 0.028 * h, 0.125 * h], outline=255, width=int(t * 0.7))
    return np.asarray(im.resize((W, H), Image.LANCZOS)).astype(float) / 255


def castiron(W, H, kind):
    """What the foundries of the last but one century cast for stairs: a pattern that goes on and on."""
    K = 6
    im = Image.new('L', (W * K, H * K), 0)
    d = ImageDraw.Draw(im)
    w, h = im.size
    t = 0.020 * h

    def spiral(cx, cy, r, a0, sweep, way, width=1.0):
        p = [(cx + r * (1 - 0.80 * q) * np.cos(a0 + way * sweep * q), cy - r * (1 - 0.80 * q) * np.sin(a0 + way * sweep * q)) for q in np.linspace(0, 1, 60)]
        d.line(p, fill=255, width=int(t * width), joint='curve')
        e = p[-1]; d.ellipse([e[0] - t * 1.1, e[1] - t * 1.1, e[0] + t * 1.1, e[1] + t * 1.1], fill=255)
    d.rectangle([0, 0.93 * h, w, 0.97 * h], fill=255); d.rectangle([0, 0.0, w, 0.045 * h], fill=255)
    n = 3 if kind == 'curl' else 4
    for i in range(n):
        x0, x1 = i * w / n, (i + 1) * w / n
        m, c = (x0 + x1) / 2, x1 - x0
        d.rectangle([x0 - t * 0.45, 0, x0 + t * 0.45, h], fill=255)
        if kind == 'curl':
            # Two long S-curves back to back with a leaf between them, as on every stoop of the South End.
            for s in (-1, 1):
                spiral(m + s * c * 0.235, 0.27 * h, c * 0.20, np.pi / 2 - s * np.pi / 2 + np.pi, 5.6, s)
                spiral(m + s * c * 0.235, 0.70 * h, c * 0.20, np.pi / 2 - s * np.pi / 2 + np.pi, 5.6, -s)
                d.line([(m + s * c * 0.035, 0.20 * h), (m + s * c * 0.05, 0.48 * h), (m + s * c * 0.035, 0.78 * h)], fill=255, width=int(t))
                for y, r in ((0.13, 0.10), (0.485, 0.11), (0.85, 0.10)):
                    d.chord([m + s * c * 0.2 - c * r, y * h - c * r * 0.7, m + s * c * 0.2 + c * r, y * h + c * r * 0.7], 0, 360, outline=255, width=int(t * 0.8))
            d.ellipse([m - t * 1.9, 0.485 * h - t * 2.6, m + t * 1.9, 0.485 * h + t * 2.6], fill=255)
            d.polygon([(m, 0.06 * h), (m + c * 0.06, 0.15 * h), (m, 0.24 * h), (m - c * 0.06, 0.15 * h)], fill=255); d.polygon([(m, 0.74 * h), (m + c * 0.06, 0.83 * h), (m, 0.92 * h), (m - c * 0.06, 0.83 * h)], fill=255)
        else:
            # Lighter: ovals within ovals, a flower where they meet.
            for r in (0.46, 0.30):
                d.ellipse([m - c * r, h * 0.5 - h * r * 0.94, m + c * r, h * 0.5 + h * r * 0.94], outline=255, width=int(t * 0.85))
            for a in range(8):
                q = a * np.pi / 4
                d.ellipse([m + np.cos(q) * c * 0.12 - t * 1.3, h * 0.5 + np.sin(q) * c * 0.12 - t * 1.3, m + np.cos(q) * c * 0.12 + t * 1.3, h * 0.5 + np.sin(q) * c * 0.12 + t * 1.3], outline=255, width=int(t * 0.7))
            d.line([(m, 0.03 * h), (m, 0.22 * h)], fill=255, width=int(t)); d.line([(m, 0.78 * h), (m, 0.95 * h)], fill=255, width=int(t))
            for s in (-1, 1):
                spiral(x0 if s < 0 else x1, 0.16 * h, c * 0.17, -np.pi / 2, 4.6, -s, 0.8); spiral(x0 if s < 0 else x1, 0.84 * h, c * 0.17, np.pi / 2, 4.6, s, 0.8)
    return np.asarray(im.resize((W, H), Image.LANCZOS)).astype(float) / 255


def leaves(W, H, n, size, spread, tones, K=3):
    """Ivy: hundreds of five-pointed leaves, the ones underneath in the dark."""
    im = Image.new('RGBA', (W * K, H * K), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    nm = np.zeros((H * K, W * K, 3)); nm[..., 2] = 1
    w, h = im.size
    pts = spread(n)
    for i, (x, y) in enumerate(pts):
        k = i / n
        s = size * K * R0.uniform(0.7, 1.25)
        a = R0.normal(np.pi / 2, 0.6)
        c = np.array(tones[R0.integers(len(tones))]) * R0.uniform(0.75, 1.2) * (0.25 + 0.75 * k ** 0.7)
        p = []
        for j, r in enumerate((1.0, 0.45, 0.82, 0.40, 0.62, 0.30, 0.62, 0.40, 0.82, 0.45)):
            q = a + j / 10 * 2 * np.pi
            p.append((x * w + np.cos(q) * r * s, y * h + np.sin(q) * r * s))
        col = tuple(int(v * 255) for v in srgb(np.clip(c, 0, 1)))
        d.polygon(p, fill=col + (255,))
        e = tuple(min(255, int(v * 1.25 + 8)) for v in col)
        d.line([(x * w, y * h), p[0]], fill=e + (255,), width=max(1, K // 2))
        d.line([(x * w, y * h), p[2]], fill=e + (255,), width=1); d.line([(x * w, y * h), p[8]], fill=e + (255,), width=1)
    v = np.asarray(im.resize((W, H), Image.LANCZOS)).astype(float) / 255
    l = v[..., :3] @ LUM
    gy, gx = np.gradient(l * 3)
    nn = np.dstack([-gx, gy, np.ones_like(gx)]); nn /= np.linalg.norm(nn, axis=2, keepdims=True)
    return lin(v[..., :3]), v[..., 3], nn


def trade(i, N):
    """A gilded picture of what is sold here, on a painted board: eleven of them, and not a letter."""
    K = 8
    im = Image.new('RGBA', (N * K, N * K), (30, 30, 30, 255))
    d = ImageDraw.Draw(im)
    g, l, k = (206, 160, 74), (246, 214, 138), (120, 84, 30)
    u = N * K / 100
    P = lambda *a: [(x * u, y * u) for x, y in a]
    d.rectangle([3 * u, 3 * u, 97 * u, 97 * u], outline=g, width=int(2.2 * u)); d.rectangle([8 * u, 8 * u, 92 * u, 92 * u], outline=k, width=int(0.9 * u))
    el = lambda x0, y0, x1, y1, **o: d.ellipse([x0 * u, y0 * u, x1 * u, y1 * u], **o)
    re = lambda x0, y0, x1, y1, r=0, **o: d.rounded_rectangle([x0 * u, y0 * u, x1 * u, y1 * u], r * u, **o)
    w = lambda v: int(v * u)
    if i == 0:      # a loaf
        el(20, 34, 80, 74, fill=g); re(22, 54, 78, 74, 6, fill=g)
        for x in (32, 45, 58):
            d.line(P((x, 62), (x + 9, 42)), fill=k, width=w(3))
    elif i == 1:    # an open book
        d.polygon(P((50, 36), (24, 28), (16, 32), (16, 70), (24, 66), (50, 74)), fill=g); d.polygon(P((50, 36), (76, 28), (84, 32), (84, 70), (76, 66), (50, 74)), fill=l)
        for y in (42, 50, 58):
            d.line(P((24, y - 3), (45, y + 3)), fill=k, width=w(1.6)); d.line(P((76, y - 3), (55, y + 3)), fill=k, width=w(1.6))
    elif i == 2:    # a hat
        el(16, 60, 84, 76, fill=g); d.polygon(P((32, 66), (30, 28), (70, 28), (68, 66)), fill=g); el(30, 23, 70, 33, fill=l); re(32, 54, 68, 62, fill=k)
    elif i == 3:    # a tulip
        d.line(P((50, 84), (50, 48)), fill=g, width=w(4)); d.polygon(P((50, 80), (26, 54), (34, 74)), fill=g); d.polygon(P((50, 80), (74, 54), (66, 74)), fill=g); d.polygon(P((50, 54), (34, 44), (34, 20), (43, 32), (50, 17), (57, 32), (66, 20), (66, 44)), fill=l)
    elif i == 4:    # hammer and saw
        d.line(P((26, 82), (62, 32)), fill=g, width=w(6)); d.polygon(P((50, 20), (80, 40), (74, 48), (46, 28)), fill=l); d.polygon(P((74, 82), (40, 40), (34, 50), (62, 86)), fill=k)
    elif i == 5:    # the barber's pole
        re(40, 22, 60, 80, 3, fill=l)
        for y in range(14, 90, 14):
            d.polygon(P((40, y + 12), (60, y), (60, y + 6), (40, y + 18)), fill=k)
        el(38, 10, 62, 26, fill=g); re(36, 76, 64, 86, 3, fill=g)
    elif i == 6:    # a fish
        el(18, 34, 70, 66, fill=g); d.polygon(P((64, 50), (88, 32), (82, 50), (88, 68)), fill=g); d.arc([24 * u, 36 * u, 42 * u, 64 * u], -70, 70, fill=k, width=w(2)); el(26, 43, 31, 48, fill=k)
        for x in (44, 52, 60):
            d.arc([(x - 8) * u, 42 * u, x * u, 58 * u], -70, 70, fill=l, width=w(1.6))
    elif i == 7:    # a teapot
        el(28, 38, 70, 78, fill=g); d.arc([62 * u, 42 * u, 86 * u, 68 * u], -100, 120, fill=g, width=w(5)); d.polygon(P((32, 60), (12, 42), (18, 38), (38, 48)), fill=g); el(40, 30, 58, 42, fill=l); el(46, 24, 52, 31, fill=g)
    elif i == 8:    # a boot
        d.polygon(P((38, 18), (62, 18), (62, 54), (82, 66), (84, 78), (38, 78)), fill=g); re(36, 76, 86, 83, 1, fill=k); re(37, 16, 63, 25, 1, fill=l)
    elif i == 9:    # a key
        el(18, 34, 48, 64, outline=g, width=w(6)); re(46, 46, 84, 52, fill=g); re(72, 52, 77, 64, fill=g); re(79, 52, 84, 61, fill=g)
    else:           # a mug with a head on it
        re(28, 36, 62, 82, 3, fill=g); d.arc([54 * u, 44 * u, 80 * u, 72 * u], -90, 90, fill=g, width=w(5)); el(26, 24, 42, 42, fill=l); el(36, 20, 54, 40, fill=l); el(48, 25, 64, 42, fill=l)
        for x in (36, 45, 54):
            d.line(P((x, 48), (x, 76)), fill=k, width=w(2))
    v = np.asarray(im.resize((N, N), Image.LANCZOS)).astype(float) / 255
    return lin(v[..., :3])


def bits(src, out):
    S = Sheet(2048, 1024)
    A = lambda n, only=None: Scan(src, n, only)

    def whole(name, x, y, w, h, s, box=None):
        lo, hi = s.box() if box is None else box
        o = ortho(s.parts, lo[0], hi[0], lo[1], hi[1], w, h, 3)
        S.put(name, x, y, o['rgb'] * (0.55 + 0.45 * o['ao'][..., None]), np.where(o['a'] > 0.02, np.maximum(o['a'], 0.0), 0), o['n'], o['rough'], o['ao'])
    # -- doors, all from one bench
    one = np.ones((380, 1))
    for nm, x, w, o in [
        ('six', 0, 168, dict(raised=SIX, knob=[('knob', 0.90, 0.53), ('slot', 0.5, 0.60), ('knock', 0.5, 0.30)])),
        ('four', 170, 168, dict(raised=[[0.13, 0.66, 0.46, 0.92], [0.54, 0.66, 0.87, 0.92]], glass=[[0.13, 0.07, 0.87, 0.55]], knob=[('knob', 0.91, 0.60), ('slot', 0.5, 0.605)])),
        ('double', 340, 268, dict(raised=[[a, b, a + 0.33, c] for a in (0.085, 0.585) for b, c in ((0.60, 0.74), (0.77, 0.93))], glass=[[0.085, 0.07, 0.415, 0.56], [0.585, 0.07, 0.915, 0.56]], grooves=(0.5,), knob=[('knob', 0.455, 0.58), ('knob', 0.545, 0.58)])),
        ('shopdoor', 610, 168, dict(raised=[[0.14, 0.76, 0.86, 0.90]], glass=[[0.12, 0.05, 0.88, 0.72]], knob=[('bar', 0.90, 0.50), ('plate', 0.5, 0.955)])),
        ('board', 1386, 150, dict(raised=[], grooves=[i / 7 for i in range(1, 7)], knob=[('strap', 0.03, 0.16), ('strap', 0.03, 0.82)])),
    ]:
        rgb, n, r, ao = joinery(w, 380, **o)
        S.put(nm, x, 0, rgb, np.ones((380, w)), n, r, ao)
    d0 = A('modular_factory_facade', lambda n: n == 'door_centered_small_01' or n == 'dado_door_centered_small_01')
    lo, hi = d0.box()
    o = ortho(d0.parts, lo[0], hi[0], lo[1], hi[1], 600, 600, 2)
    lum = o['rgb'] @ LUM
    ys, xs = np.where((lum > 0.28) & (o['a'] > 0.9) & (np.abs(o['rgb'][..., 0] - o['rgb'][..., 2]) < 0.16))
    bx = np.percentile(xs, [4, 96]); by = np.percentile(ys, [2, 99.5])
    m = (hi[0] - lo[0]) / 600
    whole('steel', 780, 0, 176, 380, d0, ([lo[0] + bx[0] * m, hi[1] - by[1] * m, 0], [lo[0] + bx[1] * m, hi[1] - by[0] * m, 0]))
    s = A('rollershutter_door')
    lo, hi = s.box()
    s.crop(lo[0], lo[0] + 1.3)
    a = np.concatenate([p[0][p[3].ravel()] for p in s.parts])
    lo, hi = a.min(0), a.max(0)
    whole('roller', 958, 0, 300, 380, s, ([lo[0] + 0.12, lo[1] + 0.02, 0], [hi[0] - 0.12, hi[1] - 0.28, 0]))
    # One leaf of a window shutter: a frame, a middle rail and slats that lean. Neutral,
    # so it can be painted whatever colour the house is; the grain is a scan's.
    t = lin(load(f'{src}/tex/wood_shutter/d.jpg')) @ LUM
    g = np.asarray(Image.fromarray((np.clip(t / t.mean() * 0.5, 0, 1) * 255).astype(np.uint8)).resize((124, 380), Image.LANCZOS)).astype(float) / 127.5
    yy, xx = np.mgrid[0:380, 0:124]
    frame = (xx < 15) | (xx > 108) | (yy < 20) | (yy > 358) | (np.abs(yy - 205) < 10)
    f = (yy % 11.5) / 11.5
    lum = np.where(frame, 0.84, 0.30 + 0.60 * f) * (0.75 + 0.25 * g)
    edge = frame & ((np.abs(xx - 15) < 2) | (np.abs(xx - 108) < 2))
    lum = np.where(edge, lum * 0.7, lum)
    n = np.dstack([np.zeros((380, 124)), np.where(frame, 0, 0.45), np.ones((380, 124))])
    S.put('louvre', 1260, 0, lum[..., None] * np.ones(3), np.ones((380, 124)), n, np.full((380, 124), 0.55), np.where(frame, 1, 0.45 + 0.55 * f))
    # -- iron, cut out
    for nm, x, y, a in (('scroll', 1538, 0, iron(192, 188, True)), ('bars', 1732, 0, iron(192, 188, False)), ('curl', 1538, 190, castiron(192, 188, 'curl')), ('lace', 1732, 190, castiron(192, 188, 'lace'))):
        S.put(nm, x, y, np.ones((188, 192, 3)) * 0.9, a, None, np.full((188, 192), 0.5), np.ones((188, 192)))
    # -- small change: letter boxes, a grille, a bell panel, the slats of a machine for cold air
    K = 8
    im = Image.new('RGB', (122 * K, 190 * K), (90, 92, 94))
    d = ImageDraw.Draw(im)
    for i in range(4):
        for j in range(2):
            x, y = i * 30 * K, j * 30 * K
            d.rectangle([x + K, y + K, x + 29 * K, y + 29 * K], fill=(138, 112, 58)); d.rectangle([x + 6 * K, y + 5 * K, x + 24 * K, y + 8 * K], fill=(26, 24, 20)); d.rectangle([x + 9 * K, y + 14 * K, x + 21 * K, y + 18 * K], fill=(206, 202, 190)); d.ellipse([x + 13 * K, y + 22 * K, x + 17 * K, y + 26 * K], fill=(52, 44, 30))
    for j in range(9):
        y = (65 + j * 6.2) * K
        d.rectangle([0, y, 60 * K, y + 2.4 * K], fill=(20, 20, 21)); d.rectangle([0, y + 2.4 * K, 60 * K, y + 4.0 * K], fill=(140, 142, 144))
    d.rectangle([62 * K, 62 * K, 88 * K, 122 * K], fill=(138, 112, 58))
    for i in range(6):
        y = (66 + i * 9) * K
        d.rectangle([64 * K, y, 76 * K, y + 5 * K], fill=(214, 210, 198)); d.ellipse([79 * K, y, 85 * K, y + 6 * K], fill=(222, 196, 130), outline=(70, 52, 20), width=K // 2)
    d.rectangle([0, 124 * K, 120 * K, 184 * K], fill=(226, 222, 210))
    for j in range(8):
        d.rectangle([5 * K, (128 + j * 6) * K, 84 * K, (131 + j * 6) * K], fill=(88, 86, 80))
    for j in range(8):
        d.rectangle([(90 + j * 3.4) * K, 128 * K, (91.6 + j * 3.4) * K, 174 * K], fill=(120, 118, 110))
    v = lin(np.asarray(im.resize((122, 190), Image.LANCZOS)).astype(float) / 255)
    for nm, x, y, w, h in (('letters', 0, 0, 120, 60), ('grille', 0, 62, 60, 60), ('bells', 62, 62, 26, 60), ('vent', 0, 124, 120, 60)):
        S.put(nm, 1926 + x, y, v[y:y + h, x:x + w], np.ones((h, w)), None, np.full((h, w), 0.45))
    # -- green things
    green = [(0.055, 0.12, 0.030), (0.040, 0.095, 0.028), (0.080, 0.145, 0.035), (0.10, 0.13, 0.045)]

    def climb(n):
        # Thick about the middle, in strands toward the edge.
        o = []
        st = [(R0.uniform(0.1, 0.9), R0.uniform(-0.5, 0.5)) for _ in range(26)]
        for i in range(n):
            if i % 3 == 0:
                a, r = R0.uniform(0, 6.28), np.sqrt(R0.uniform(0, 1))
                o.append((0.5 + np.cos(a) * r * 0.38, 0.54 + np.sin(a) * r * 0.40))
            else:
                x, s = st[i % 26]; t = R0.beta(1.3, 1.0)
                o.append((np.clip(0.5 + (x - 0.5) * (0.5 + 0.5 * t) + s * 0.12 * np.sin(t * 5) + R0.normal(0, 0.022), 0.03, 0.97), np.clip(1.0 - t * 0.97, 0.03, 0.985)))
        return o
    rgb, a, n = leaves(380, 380, 2600, 8.0, climb, green)
    S.put('ivy', 0, 578, rgb, a, n, np.full(a.shape, 0.55), np.clip(rgb.mean(2) * 9, 0.35, 1))
    # A box under a window, 1.5 x 0.94 m with what hangs out of it.
    def box(name, x, y, reds, w=300, h=188, wm=1.5, pot=False):
        hm = wm * h / w
        P = []
        if pot:
            for q in (-0.28, 0.28):
                P += lathe([q * wm / 1.5, 0, 0], [(0, 0.11), (0.2, 0.15), (0.21, 0.165), (0.25, 0.165), (0.25, 0.14)], (0.30, 0.13, 0.07))
        else:
            P += block([0, 0.13, 0], [wm * 0.96, 0.24, 0.2], (0.030, 0.042, 0.034)) + block([0, 0.245, 0], [wm * 0.99, 0.03, 0.24], (0.045, 0.06, 0.05))
            for q in np.linspace(-0.4, 0.4, 5):
                P += block([q * wm, 0.13, 0.1], [0.16 * wm, 0.14, 0.012], (0.042, 0.056, 0.046))
        for i in range(330 if not pot else 240):
            u = R0.uniform(-0.48, 0.48) if not pot else R0.choice([-0.19, 0.19]) + R0.normal(0, 0.075)
            t = R0.uniform(0, 1)
            hang = R0.random() < (0.28 if not pot else 0.15)
            yb = 0.26 - t * 0.2 if hang else 0.26 + t * (0.34 if not pot else 0.42) * (0.7 + 0.3 * np.cos(u * 21))
            z = 0.13 + 0.03 * t if hang else R0.uniform(-0.1, 0.12)
            if R0.random() < (0.40 if not hang else 0.3) and (t > 0.3 or hang):
                c = np.array(reds[R0.integers(len(reds))]) * R0.uniform(0.75, 1.15); s_ = R0.uniform(0.016, 0.032)
                for _ in range(3):
                    P += ball([u * wm + R0.normal(0, 0.018), yb + R0.normal(0, 0.014), z + 0.05 + R0.uniform(0, 0.02)], [s_, s_ * 0.8, s_ * 0.7], np.clip(c, 0, 0.95), None, 6)
            else:
                s_ = R0.uniform(0.022, 0.048)
                P += ball([u * wm, yb, z], [s_, s_ * 0.85, 0.006], np.array(green[R0.integers(4)]) * R0.uniform(0.7, 1.5), turn(R0.uniform(-0.7, 0.5), R0.uniform(-0.8, 0.8), R0.uniform(0, 3)), 6)
        o = ortho(P, -wm / 2, wm / 2, 0, hm, w, h, 3)
        S.put(name, x, y, shade(o), np.clip(o['a'] * 1.25, 0, 1), o['n'], o['rough'], np.ones_like(o['a']))
    box('winbox', 382, 578, [(0.55, 0.035, 0.03), (0.62, 0.06, 0.05), (0.70, 0.62, 0.56)])
    box('winbox2', 382, 768, [(0.44, 0.10, 0.34), (0.24, 0.12, 0.46), (0.72, 0.66, 0.62), (0.62, 0.42, 0.06)])
    box('pots', 684, 578, [(0.72, 0.70, 0.64), (0.50, 0.12, 0.26)], 256, 188, 1.28, True)
    box('geranium', 684, 768, [(0.58, 0.04, 0.03), (0.46, 0.07, 0.16)], 256, 188, 1.28, True)
    # The round window of a gable.
    K = 6
    im = Image.new('RGBA', (188 * K, 188 * K), (0, 0, 0, 0)); d = ImageDraw.Draw(im); c = 94 * K
    e = lambda r, **o: d.ellipse([c - r * K, c - r * K, c + r * K, c + r * K], **o)
    e(93, fill=(200, 200, 200, 255)); e(80, fill=(18, 22, 28, 255))
    for i in range(8):
        q = i * np.pi / 4; x, y = c + np.cos(q) * 52 * K, c + np.sin(q) * 52 * K; d.ellipse([x - 22 * K, y - 22 * K, x + 22 * K, y + 22 * K], outline=(200, 200, 200, 255), width=5 * K)
    e(24, outline=(200, 200, 200, 255), width=6 * K)
    v = np.asarray(im.resize((188, 188), Image.LANCZOS)).astype(float) / 255
    S.put('rose', 942, 578, lin(v[..., :3]), v[..., 3], None, np.full((188, 188), 0.5))
    for i in range(11):
        S.put(f'sign{i}', 942 + i * 96, 768, trade(i, 96), np.ones((96, 96)), None, np.full((96, 96), 0.45))

    # -- rooms, 4 x 3 m
    sofa, sofa2, plant = A('Sofa_01'), A('sofa_02'), A('potted_plant_01')
    table, chair, lounge = A('dining_table'), A('modern_arm_chair_01'), A('mid_century_lounge_chair')
    gothic, chin, drawer = A('GothicCabinet_01'), A('chinese_cabinet'), A('drawer_cabinet')
    desk = A('metal_office_desk')
    paint_, side, clock = A('painted_wooden_cabinet'), A('side_table_01'), A('vintage_grandfather_clock_01')
    # A chimneypiece: every one of these rooms was built with one.
    fire = lambda x: block([x, 0.6, -0.3], [1.5, 1.2, 0.3], (0.42, 0.39, 0.34)) + block([x, 1.22, -0.25], [1.75, 0.07, 0.42], (0.46, 0.43, 0.38)) + block([x, 0.42, -0.14], [0.85, 0.84, 0.03], (0.02, 0.018, 0.016)) + sum([block([x + q * 0.66, 0.6, -0.12], [0.16, 1.18, 0.06], (0.50, 0.46, 0.40)) for q in (-1, 1)], [])
    case = lambda a, b: shelves(a, b, (0.1, 0.45, 0.8, 1.15, 1.5, 1.85), WOODS[0], 2.2, -0.3) + sum([tomes(a + 0.04, b - 0.04, y, 0.29, -0.26) for y in (0.1, 0.45, 0.8, 1.15, 1.5, 1.85)], [])
    R = [
        (sofa.at(0.3, 0, 0.1) + plant.at(1.6, 0, 0.1) + case(-1.95, -0.95), lambda im, p, H: frames(im, p, H, [(0.3, 1.75, 0.8, 0.6)])),
        (gothic.at(-1.1, 0, -0.6) + table.at(0.75, 0, 0.3) + chair.at(0.5, 0, -0.4), lambda im, p, H: frames(im, p, H, [(0.9, 1.75, 0.9, 0.65)])),
        (fire(-0.4) + lounge.at(1.15, 0, 0.2, yaw=-0.5) + A('ceramic_vase_01').at(-1.0, 1.25, -0.2, 0.3) + A('brass_vase_01').at(0.15, 1.25, -0.2, 0.28), lambda im, p, H: frames(im, p, H, [(-0.4, 1.95, 0.9, 0.95)])),
        (case(-1.9, -0.55) + case(-0.5, 0.85) + chair.at(1.45, 0, 0.6, yaw=-0.7), None),
        (table.at(0.1, 0, 0) + chair.at(-0.7, 0, -0.7) + chair.at(0.8, 0, -0.7) + paint_.at(-1.55, 0, -1.2), lambda im, p, H: frames(im, p, H, [(0.5, 1.85, 0.5, 0.6), (1.15, 1.85, 0.5, 0.6)])),
        (desk.at(-0.3, 0, 0) + chair.at(-0.4, 0, -0.7) + case(0.9, 1.9), None),
        (fire(0.3) + clock.at(-1.5, 0, 0, 2.1) + plant.at(1.7, 0, 0), lambda im, p, H: frames(im, p, H, [(0.3, 1.9, 1.2, 0.8)])),
        (sofa2.at(0.35, 0, 0) + side.at(-1.0, 0, 0) + A('vintage_oil_lamp').at(-1.0, 0.5, 0, 0.62), lambda im, p, H: frames(im, p, H, [(0.35, 1.7, 0.6, 0.45), (1.1, 1.7, 0.45, 0.6), (-0.4, 1.8, 0.45, 0.6)])),
    ]
    for i, (parts, ov) in enumerate(R):
        rgb, a, o = scene(parts, 4.0, 3.0, 252, 188, ov, None)
        S.put(f'room{i}', 2 + i * 256, 386, rgb, np.clip(a, 0, 1), o['n'], o['rough'])
    save(S.d, f'{out}/bits_d.webp', 84)
    save(S.n, f'{out}/bits_n.webp', 78)
    print(json.dumps(S.rects))


def shops(src, out):
    """
    Eight trades, each twice: the wall at the back of the shop, 6 x 2.6 m, and what is set
    out in the window, 3 x 1.5 m. Alpha is not how solid a thing is but how near it stands
    to the glass: 0 nothing, 0.25 at the back, 1 in front. The shader walks along the line
    of sight until it meets something (buildingSkin.js, GOODS), so goods have depth.
    """
    S = np.zeros((1024, 2048, 4))
    A = lambda n, only=None: Scan(src, n, only)
    cro, loaf, cake, bun = A('croissant'), A('carrot_cake'), A('strawberry_chocolate_cake'), A('hamburger_buns')
    basket, crate = A('wicker_basket_01'), A('wooden_crate_01')
    U = np.pi
    oak, dark = WOODS[1], WOODS[2]
    tier = lambda y, z, w=2.9, c=oak, d=0.22: block([0, y / 2, z], [w, y, d], c)
    spread = lambda n, w=2.7: np.linspace(-w / 2, w / 2, n)
    ys = (0.95, 1.3, 1.65, 2.0)
    counter = lambda c, x0=-2.9, x1=2.9: block([(x0 + x1) / 2, 0.45, 0.1], [x1 - x0, 0.9, 0.5], c) + block([(x0 + x1) / 2, 0.92, 0.1], [x1 - x0 + 0.1, 0.05, 0.6], np.array(c) * 1.7)
    wall = lambda c, n=3: sum([shelves(-2.95 + i * 5.9 / n, -2.95 + (i + 1) * 5.9 / n, ys, c, 2.4, -0.35) for i in range(n)], [])

    def bread():
        o = tier(0.42, -0.2) + tier(0.24, 0.02, c=WOODS[3]) + tier(0.08, 0.24)
        o += sum([loaf.at(x, 0.42, -0.2, 0.16, yaw=i) if i % 2 else cake.at(x, 0.42 + 0.14, -0.2, 0.11, yaw=i) + lathe([x, 0.42, -0.2], [(0, 0.07), (0.01, 0.07), (0.02, 0.015), (0.12, 0.015), (0.13, 0.15), (0.14, 0.15)], (0.6, 0.6, 0.57)) for i, x in enumerate(spread(7))], [])
        o += sum([ball([x + q * 0.11, 0.31, 0.03], [0.05, 0.05, 0.13], np.array((0.36, 0.17, 0.06)) * R0.uniform(0.7, 1.2), turn(0.2, 0.2)) for x in spread(7) for q in (-1, 0, 1)], [])
        o += sum([cro.at(x + R0.normal(0, 0.01), 0.08 + 0.06 * k, 0.24, k=1.15, yaw=R0.uniform(-0.4, 0.4)) for x in spread(10) for k in (0, 1)], [])
        o += sum([basket.at(x, 0.42, -0.02, 0.15) + sum([ball([x + q, 0.66 + R0.uniform(0, 0.16), -0.05], [0.032, 0.34, 0.032], np.array((0.40, 0.20, 0.075)) * R0.uniform(0.8, 1.2), turn(0, 0, R0.normal(0, 0.2))) for q in (-0.09, -0.03, 0.03, 0.09)], []) for x in (-1.15, 1.15)], [])
        return o

    def breadwall():
        o = wall(WOODS[3]) + counter(oak)
        for x in np.arange(-2.8, 2.8, 0.24):
            for y in ys[:3]:
                if R0.random() < 0.85:
                    o += ball([x, y + 0.08, -0.25], [R0.uniform(0.07, 0.11), 0.075, 0.1], np.array((0.36, 0.17, 0.06)) * R0.uniform(0.6, 1.25), None, 8)
        return o + sum([cake.at(x, 0.95, 0.1, 0.1) for x in (-2, -0.6, 0.9)], []) + jars(-2.8, 2.8, 2.0, 0.3)

    def bookshow():
        o = tier(0.5, -0.24, c=dark) + tier(0.26, 0.0, c=dark) + tier(0.06, 0.25, c=dark)
        for j, (y, z, n) in enumerate(((0.5, -0.24, 11), (0.26, 0.0, 10), (0.06, 0.25, 9))):
            for i, x in enumerate(spread(n, 2.65)):
                c = dye(1.1); h, w = R0.uniform(0.22, 0.32), R0.uniform(0.15, 0.21); R = turn(-0.28, R0.normal(0, 0.1))
                m = np.array([x, y + h / 2, z + 0.02])
                o += block(m, [w, h, 0.03], c, R) + block(m + R @ np.array([0, h * 0.22, 0.017]), [w * 0.72, h * 0.05, 0.004], (0.44, 0.34, 0.14), R) + block(m + R @ np.array([0, -h * 0.08, 0.017]), [w * 0.56, h * 0.34, 0.004], dye(1.2), R)
                if i % 4 == 2:
                    for k in range(4):
                        o += block([x + 0.13, y + 0.02 + k * 0.035, z + 0.04], [0.16, 0.033, 0.2], dye(), turn(0, R0.normal(0.2, 0.25)))
        return o

    def bookwall():
        o = []
        for i in range(4):
            a, b = -2.95 + i * 1.475, -1.475 + i * 1.475
            Y = (0.1, 0.43, 0.76, 1.09, 1.42, 1.75, 2.08)
            o += shelves(a, b, Y, dark, 2.45, -0.35) + sum([tomes(a + 0.03, b - 0.03, y, 0.29, -0.3) for y in Y], [])
        # The ladder that runs along a rail.
        for x in (0.55, 0.9):
            o += block([x, 1.25, 0.05], [0.05, 2.5, 0.05], oak, turn(-0.12))
        for k in range(8):
            o += block([0.72, 0.3 + k * 0.28, 0.17 - k * 0.034], [0.34, 0.03, 0.05], oak)
        return o
    HK = ('top', 'bowler', 'fedora', 'bowler', 'fedora', 'top')
    HC = [(0.03, 0.03, 0.033), (0.16, 0.09, 0.05), (0.24, 0.20, 0.14), (0.05, 0.07, 0.10), (0.30, 0.24, 0.16), (0.10, 0.055, 0.05), (0.12, 0.13, 0.11)]

    def hats():
        o = block([0, 0.03, 0], [2.9, 0.06, 0.7], dark)
        for i, x in enumerate(spread(8)):
            h = (0.5, 0.28, 0.72, 0.36)[i % 4]; z = (-0.2, 0.16, -0.22, 0.05)[i % 4]
            o += stand(x, 0.06, z, h) + hat(x, h + 0.09, z, HK[i % 6], np.array(HC[i % 7]))
        for i, x in enumerate(spread(7, 2.2)):
            o += hat(x, 0.065, 0.24, HK[(i * 2 + 1) % 6], np.array(HC[(i * 3 + 2) % 7]))
        return o + A('fishermans_hat').at(-1.25, 0.06, 0.22, k=1.0)

    def hatwall():
        o = wall(dark) + counter(oak)
        for x in np.arange(-2.72, 2.8, 0.42):
            for y in ys:
                if R0.random() < 0.88:
                    o += hat(x, y + 0.01, -0.26, HK[R0.integers(6)], np.array(HC[R0.integers(7)]))
        return o
    FL = [(0.62, 0.05, 0.10), (0.70, 0.60, 0.52), (0.66, 0.36, 0.05), (0.38, 0.12, 0.40), (0.74, 0.30, 0.36), (0.68, 0.56, 0.10), (0.20, 0.18, 0.46), (0.55, 0.03, 0.03)]

    def blooms():
        o = tier(0.34, -0.22, c=WOODS[3])
        o += sum([bunch(x, 0.34, -0.22, 0.14, FL[i % 8], 34, 0.42) for i, x in enumerate(spread(8, 2.55))], [])
        o += sum([bunch(x, 0.0, 0.14, 0.15, FL[(i * 3 + 1) % 8], 34, 0.34) for i, x in enumerate(spread(7, 2.5))], [])
        return o

    def bloomwall():
        o = counter(WOODS[3], -2.9, -0.6) + tier(0.5, -0.3, 5.8, WOODS[1], 0.5) + tier(1.0, -0.55, 5.8, WOODS[1], 0.3)
        o += sum([bunch(x, 1.0, -0.55, 0.16, FL[R0.integers(8)], 26, 0.5) for x in np.arange(-2.6, 2.7, 0.47)], []) + sum([bunch(x, 0.5, -0.25, 0.16, FL[R0.integers(8)], 26, 0.36) for x in np.arange(-0.3, 2.7, 0.47)], [])
        return o + A('potted_plant_02').at(2.2, 1.55, -0.5, 0.8) + A('potted_plant_02').at(-2.3, 0.94, 0.1, 0.7)

    def tools(x0, x1, y0, n):
        o = block([(x0 + x1) / 2, y0 + 0.36, -0.40], [x1 - x0, 1.05, 0.03], (0.20, 0.14, 0.08))
        ham, saw, wr = A('wooden_hammer_01'), A('handsaw_wood'), A('adjustable_wrench')
        for i, x in enumerate(np.linspace(x0 + 0.12, x1 - 0.12, n)):
            for j, y in enumerate((y0 + 0.02, y0 + 0.46)):
                q = (i + j * 2) % 4
                o += ham.at(x, y, -0.36, k=1.15) if q == 0 else wr.at(x, y, -0.36, k=1.2) if q == 1 else saw.at(x, y + 0.06, -0.36, k=0.85, yaw=U / 2) if q == 2 else A('wooden_broom').at(x, y - 0.3, -0.36, 0.9) if q == 3 and j == 0 else ham.at(x, y, -0.36, k=1.3)
        return o

    def iron_():
        o = tier(0.2, -0.05, c=oak, d=0.4) + tools(-1.4, 1.4, 0.45, 11)
        o += A('metal_toolbox').at(-0.95, 0.2, 0.02, 0.28) + A('wooden_bucket_01').at(1.15, 0.0, 0.22, 0.42) + A('watering_can_metal_01').at(0.35, 0.2, 0.05, 0.27, yaw=U / 2) + A('metal_toolbox').at(-1.2, 0.0, 0.26, 0.2, yaw=0.4)
        return o + jars(-0.55, 0.1, 0.2, 0.2, 0.0, 'tin') + jars(-0.7, 0.8, 0.0, 0.2, 0.26, 'tin') + jars(0.62, 1.4, 0.2, 0.22, -0.02, 'tin')

    def ironwall():
        o = shelves(-2.95, -1.0, ys, oak, 2.4, -0.35) + shelves(1.0, 2.95, ys, oak, 2.4, -0.35) + counter(oak) + tools(-0.95, 0.95, 1.1, 9)
        for a, b in ((-2.9, -1.05), (1.05, 2.9)):
            for i, y in enumerate(ys):
                o += jars(a, b, y, 0.3, -0.3, 'tin') if i % 2 else cartons(a, b, y, 0.32)
        return o

    def pole(x, y, z, h, r=0.055):
        o = []
        n = 44
        for i in range(n):
            for j in range(12):
                c = [(0.50, 0.04, 0.035), (0.62, 0.60, 0.56), (0.04, 0.08, 0.26), (0.62, 0.60, 0.56)][int((i / n * 7 + j / 12) * 4) % 4]
                a = (j + 0.5) / 12 * 2 * U
                o += block([x + np.sin(a) * r, y + (i + 0.5) / n * h, z + np.cos(a) * r], [r * 0.56, h / n * 1.05, 0.006], c, turn(0, a))
        gold = (0.42, 0.28, 0.09)
        return o + lathe([x, y - 0.1, z], [(0, 0.05), (0.02, 0.08), (0.08, 0.08), (0.1, 0.06)], gold) + lathe([x, y + h, z], [(0, 0.06), (0.03, 0.08), (0.08, 0.08), (0.1, 0.04), (0.2, 0.055), (0.24, 0.01)], gold)

    def shave():
        o = block([0, 0.1, 0.1], [2.9, 0.2, 0.4], dark) + pole(-1.25, 0.32, 0.1, 0.85) + pole(1.25, 0.32, 0.1, 0.85)
        o += A('BarberShopChair_01').at(-0.45, 0.0, -0.25, 1.38, yaw=0.5) + A('BarberShopChair_01').at(0.6, 0.0, -0.25, 1.38, yaw=-0.3)
        return o + jars(-1.05, 1.05, 0.2, 0.24, 0.2, 'bottle')

    def shavewall():
        o = block([0, 0.9, -0.3], [5.8, 0.06, 0.4], (0.5, 0.48, 0.44)) + block([0, 0.45, -0.35], [5.8, 0.9, 0.3], dark)
        o += sum([A('ornate_mirror_01').at(x, 1.08, -0.45, 1.15) for x in (-2.2, -0.75, 0.75, 2.2)], []) + jars(-2.85, 2.85, 0.93, 0.26, -0.3, 'bottle')
        return o + sum([A('BarberShopChair_01').at(x, 0, 0.35, 1.45, yaw=q) for x, q in ((-1.5, 0.4), (0.0, 0.1), (1.5, -0.3))], [])

    def catch():
        o = block([0, 0.14, 0], [2.9, 0.28, 0.7], (0.34, 0.37, 0.38)) + block([0, 0.33, -0.15], [2.9, 0.16, 0.42], (0.5, 0.53, 0.55), turn(0.35)) + block([0, 0.3, 0.33], [2.95, 0.1, 0.04], (0.10, 0.14, 0.16))
        o += ice(-1.42, 1.42, 0.32, 0.02, 0.32, 620) + ice(-1.42, 1.42, 0.45, -0.28, 0.02, 560)
        for i, x in enumerate(spread(8, 2.5)):
            o += fish(x, 0.53, -0.16, R0.uniform(0.34, 0.46), 0.5 + R0.normal(0, 0.1), *(((0.42, 0.45, 0.47), (0.07, 0.10, 0.12)) if i % 3 else ((0.46, 0.22, 0.17), (0.34, 0.10, 0.07))))
        for i, x in enumerate(spread(8, 2.5)):
            o += lobster(x, 0.40, 0.17, 1.0) if i % 2 == 0 else sum([ball([x + R0.uniform(-0.1, 0.1), 0.38 + R0.uniform(0, 0.03), 0.16 + R0.uniform(-0.1, 0.1)], [0.045, 0.02, 0.035], np.array((0.13, 0.13, 0.14)) * R0.uniform(0.6, 1.8), turn(0, R0.uniform(0, 6))) for _ in range(12)], [])
        o += sum([ball([x, 0.44, 0.26], [0.035, 0.03, 0.03], (0.66, 0.50, 0.05)) for x in spread(9, 2.6)], [])
        return o

    def catchwall():
        t = (0.44, 0.50, 0.50)
        o = block([0, 1.3, -0.5], [6, 2.6, 0.02], t) + counter((0.38, 0.41, 0.42))
        for x in np.arange(-2.9, 3.0, 0.3):
            o += block([x, 1.3, -0.487], [0.008, 2.6, 0.004], np.array(t) * 0.55)
        for y in np.arange(0.1, 2.6, 0.15):
            o += block([0, y, -0.487], [6, 0.008, 0.004], np.array(t) * 0.55)
        o += ice(-2.8, 2.8, 0.97, -0.1, 0.3, 420) + sum([fish(x, 1.05, 0.1, 0.5, 0.3) for x in spread(9, 5.0)], [])
        o += block([0, 2.05, -0.4], [5.0, 0.03, 0.03], (0.05, 0.05, 0.05)) + sum([fish(x, 1.78, -0.38, 0.5, 0.0)[0:0] + ball([x, 1.75, -0.38], [0.055, 0.24, 0.035], (0.36, 0.38, 0.40)) + ball([x + 0.02, 1.75, -0.375], [0.045, 0.23, 0.03], (0.08, 0.10, 0.12)) for x in spread(13, 4.6)], [])
        return o

    def tea():
        o = tier(0.46, -0.24, c=dark) + tier(0.22, 0.02, c=dark) + tier(0.05, 0.25, c=dark)
        o += jars(-1.4, 1.4, 0.46, 0.34, -0.24) + A('tea_set_01').at(-0.72, 0.22, 0.02, k=1.0) + A('tea_set_01').at(0.62, 0.22, 0.02, k=1.0)
        o += sum([A('brass_pot_01').at(x, 0.05, 0.25, 0.24) for x in (-1.2, 1.2)], []) + A('vintage_oil_lamp').at(0, 0.22, 0.0, 0.66)
        return o + jars(-0.95, 0.95, 0.05, 0.16, 0.25, 'tin')

    def teawall():
        o = wall(dark) + counter(oak)
        for i in range(3):
            a = -2.9 + i * 1.967
            for j, y in enumerate(ys):
                o += jars(a, a + 1.87, y, 0.32, -0.28, ('jar', 'tin', 'bottle')[(i + j) % 3])
        return o + A('CashRegister_01').at(1.9, 0.94, 0.1, 0.4) + A('tea_set_01').at(-1.2, 0.94, 0.1, k=1.2)
    Q = [(bread, breadwall), (bookshow, bookwall), (hats, hatwall), (blooms, bloomwall), (iron_, ironwall), (shave, shavewall), (catch, catchwall), (tea, teawall)]

    def lay(parts, wm, hm, W, H, x, y):
        o = ortho(parts, -wm / 2, wm / 2, 0, hm, W, H, 2, 4)
        C = shade(o)
        k = o['a']
        # The colour beside a thing is the thing's own: no dark rim when the picture shrinks.
        M = Sheet(W, H); M.put('x', 0, 0, C, k)
        S[y:y + H, x:x + W, :3] = M.d[..., :3]
        S[y:y + H, x:x + W, 3] = np.where(k > 0.35, np.clip(0.28 + 0.72 * (o['z'] + 0.45) / 0.85, 0.28, 1), 0)
    for i, (f, g) in enumerate(Q):
        lay(g(), 6.0, 2.6, 508, 220, 2 + (i % 4) * 512, 2 + (i // 4) * 224)
        lay(f(), 3.0, 1.5, 508, 254, 2 + (i % 4) * 512, 452 + (i // 4) * 258)
        print('shop', i, flush=True)
    save(S, f'{out}/shops_d.webp', 84)


if __name__ == '__main__':
    src, out, what = sys.argv[1:4]
    if what in ('walls', 'all'):
        walls(src, out, sys.argv[4:])
    if what in ('bits', 'all'):
        bits(src, out)
    if what in ('shops', 'all'):
        shops(src, out)
