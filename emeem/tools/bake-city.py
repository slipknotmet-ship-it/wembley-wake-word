#!/usr/bin/env python3
"""Bakes public/assets/city/ from Poly Haven scans (all CC0).

    python3 -I tools/bake-city.py DOWNLOADS OUT walls|bits|all

DOWNLOADS holds  tex/<asset>/{d,n,arm}.jpg   1k wall textures
            and  gltf/<asset>/<asset>.gltf   1k models, as their API serves them.

walls  fourteen tiling surfaces. Each is levelled, so that no stain in the scan
       marks the repeat, and brought to one brightness, so that a single tint per
       house decides how light its wall is. The normal map carries roughness in
       its blue and occlusion in its alpha, as everywhere in this game.
bits   one picture with everything that is a THING and not a surface: doors,
       shutters, an air conditioner, railings, washing, and the rooms and shop
       shelves you see through the windows. Each is a real model looked at
       straight on. Whatever carried lettering was left out or painted over.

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
    ('pale', 'whitewashed_brick', 0.9, 0.7, 1.0),
    ('ashlar', 'sandstone_blocks_08', 0.55, 0.8, 1.3),
    ('plaster', 'painted_plaster_wall', 0.25, 0.75, 1.2),
    ('peel', 'worn_plaster_wall', 0.6, 0.5, 1.0),
    ('patch', 'red_brick_plaster_patch_02', 1.0, 0.45, 1.0),
    ('concrete', 'concrete_wall_008', 0.35, 0.7, 1.2),
    ('metal', 'box_profile_metal_sheet', 0.0, 0.8, 1.0),
    ('tiles', 'clay_roof_tiles_03', 1.0, 0.6, 1.0),
    ('slate', 'grey_roof_tiles', 0.5, 0.6, 1.0),
    ('block', 'large_sandstone_blocks_01', 0.35, 0.8, 1.2),
    ('glazed', 'long_white_tiles', 0.5, 0.7, 1.0),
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


def walls(src, out):
    for name, asset, keep, level, bump in WALLS:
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
        c = y[..., None] * hue * mean ** (0.4 if name == 'patch' else 0.0) * (MEAN / y.mean())
        save(srgb(c), f'{out}/{name}_d.webp', D_Q)
        n = load(f'{src}/tex/{asset}/n.jpg', N_SIZE) * 2 - 1
        arm = load(f'{src}/tex/{asset}/arm.jpg', N_SIZE)
        n[..., :2] *= bump
        p = np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, arm[..., 1], 0.25 + 0.75 * arm[..., 0]])
        save(p, f'{out}/{name}_n.webp', N_Q)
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
    acc = [[] for _ in range(5)]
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
        t = np.repeat(np.arange(len(I)), n)
        q = rng.random((len(t), 2))
        k = q.sum(1) > 1
        q[k] = 1 - q[k]
        l = np.stack([1 - q.sum(1), q[:, 0], q[:, 1]], 1)
        T = I[t]
        ip = lambda V: (V[T] * (l[..., None] if V.ndim > 1 else l)).sum(1)
        x, y, z = ip(X), ip(Y), ip(P[:, 2])
        ok = (x >= 0) & (x < w) & (y >= 0) & (y < h)
        T, l, x, y, z = T[ok], l[ok], x[ok], y[ok], z[ok]
        uv, nv = ip(U), ip(N)
        col = s.tex(m, 'c')
        cc = look(col, uv) / 255 if col is not None else np.tile(np.array(s.g['materials'][m].get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1]), float), (len(x), 1))
        arm = s.tex(m, 'a')
        ar = look(arm, uv) / 255 if arm is not None else np.tile([1, 0.6, 0.0], (len(x), 1))
        nt = s.tex(m, 'n')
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
        k = cc[:, 3] > 0.5
        for L, v in zip(acc, [(y.astype(int) * w + x.astype(int))[k], z[k], lin(cc[k, :3]), nv[k], ar[k]]):
            L.append(v)
    px, zz, C, Nn, Ar = [np.concatenate(v) for v in acc]
    o = np.argsort(zz, kind='stable')
    idx = np.full(w * h, -1)
    idx[px[o]] = o
    cov = idx >= 0

    def grid(V, bg):
        g = np.tile(np.array(bg, float), (w * h, 1))
        g[cov] = V[idx[cov]]
        return g.reshape(H, ss, W, ss, -1)
    cv = cov.reshape(H, ss, W, ss, 1).astype(float)
    k = np.maximum(cv.mean((1, 3)), 1e-6)
    dn = lambda V, bg: (grid(V, bg) * cv).mean((1, 3)) / k
    n = dn(Nn, [0, 0, 1])
    ar = dn(Ar, [1, 0.6, 0])
    return {'rgb': dn(C, [0, 0, 0]), 'a': cv.mean((1, 3))[..., 0], 'n': n / (np.linalg.norm(n, axis=2, keepdims=True) + 1e-9), 'rough': ar[..., 1], 'ao': ar[..., 0], 'z': dn(zz[:, None], [0])[..., 0]}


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
GOODS = [(0.55, 0.10, 0.07), (0.06, 0.22, 0.42), (0.75, 0.52, 0.12), (0.10, 0.34, 0.16), (0.80, 0.76, 0.66), (0.42, 0.16, 0.30), (0.16, 0.42, 0.46), (0.86, 0.36, 0.14), (0.20, 0.13, 0.09), (0.66, 0.66, 0.64)]


def goods(img, x0, x1, yb, hmax, kind, px):
    """Fills a shelf from left to right: books, cartons, jars. px = pixels per metre."""
    d = ImageDraw.Draw(img, 'RGBA')
    x = x0
    while x < x1 - 2:
        c = np.array(GOODS[rngp.integers(len(GOODS))]) * rngp.uniform(0.55, 1.1)
        col = tuple(int(v * 255) for v in srgb(np.clip(c, 0, 1)))
        dark = tuple(int(v * 0.62) for v in col)
        lite = tuple(min(255, int(v * 1.18 + 12)) for v in col)
        if kind == 'books':
            w = rngp.uniform(0.018, 0.05) * px
            h = rngp.uniform(0.62, 0.95) * hmax
            d.rectangle([x, yb - h, x + w, yb], fill=col + (255,))
            d.line([x, yb - h, x, yb], fill=dark + (255,))
            d.line([x + 1, yb - h * 0.78, x + w - 1, yb - h * 0.78], fill=lite + (255,))
            x += w + (rngp.uniform(0, 3) if rngp.random() < 0.06 else 0)
            if rngp.random() < 0.03:
                x += rngp.uniform(0.05, 0.2) * px
        elif kind == 'boxes':
            w = rngp.uniform(0.09, 0.26) * px
            h = min(hmax * 0.92, rngp.uniform(0.5, 1.0) * hmax)
            n = 1 + int(rngp.random() < 0.6) + int(rngp.random() < 0.3)
            for _ in range(n):
                if x + w > x1:
                    break
                d.rectangle([x, yb - h, x + w - 1, yb], fill=col + (255,))
                d.rectangle([x, yb - h, x + w - 1, yb - h * 0.88], fill=lite + (255,))
                d.rectangle([x + w * 0.16, yb - h * 0.66, x + w * 0.84, yb - h * 0.3], fill=tuple(int(v) for v in np.array(lite) * 0.4 + 150) + (255,))
                d.line([x + w - 1, yb - h, x + w - 1, yb], fill=dark + (255,))
                x += w + 1
            x += rngp.uniform(0, 0.04) * px
        else:
            w = rngp.uniform(0.07, 0.12) * px
            h = rngp.uniform(0.55, 0.9) * hmax
            n = 2 + int(rngp.integers(4))
            for _ in range(n):
                if x + w > x1:
                    break
                d.rounded_rectangle([x, yb - h * 0.8, x + w, yb], radius=w * 0.2, fill=col + (255,))
                d.rectangle([x + w * 0.25, yb - h, x + w * 0.75, yb - h * 0.78], fill=dark + (255,))
                d.line([x + w * 0.28, yb - h * 0.72, x + w * 0.28, yb - 2], fill=lite + (255,), width=max(1, int(w * 0.12)))
                d.rectangle([x, yb - h * 0.5, x + w, yb - h * 0.22], fill=(214, 206, 186, 255))
                x += w + 1
            x += rngp.uniform(0, 0.03) * px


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


def garment(d, x, y, w, h, kind, col, fold=True):
    c = tuple(int(v * 255) for v in srgb(np.array(col)))
    k = tuple(int(v * 0.72) for v in c)
    if kind == 'shirt':
        d.polygon([(x + w * 0.3, y), (x + w * 0.7, y), (x + w, y + h * 0.22), (x + w * 0.9, y + h * 0.42), (x + w * 0.78, y + h * 0.34), (x + w * 0.8, y + h), (x + w * 0.2, y + h), (x + w * 0.22, y + h * 0.34), (x + w * 0.1, y + h * 0.42), (x, y + h * 0.22)], fill=c + (255,))
    elif kind == 'trousers':
        d.polygon([(x + w * 0.15, y), (x + w * 0.85, y), (x + w * 0.95, y + h), (x + w * 0.58, y + h), (x + w * 0.5, y + h * 0.35), (x + w * 0.42, y + h), (x + w * 0.05, y + h)], fill=c + (255,))
    elif kind == 'dress':
        d.polygon([(x + w * 0.35, y), (x + w * 0.65, y), (x + w * 0.68, y + h * 0.35), (x + w, y + h), (x, y + h), (x + w * 0.32, y + h * 0.35)], fill=c + (255,))
    else:
        d.rectangle([x, y, x + w, y + h], fill=c + (255,))
    if fold:
        for i in range(5):
            q = x + w * (0.22 + 0.14 * i)
            d.polygon([(q, y + h * 0.15), (q + w * 0.05, y + h * 0.98), (q - w * 0.03, y + h * 0.98)], fill=k + (46,))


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


def bits(src, out):
    S = Sheet(2048, 1024)
    A = lambda n, only=None: Scan(src, n, only)

    def whole(name, x, y, w, h, s, box=None, neutral=False):
        lo, hi = s.box() if box is None else box
        o = ortho(s.parts, lo[0], hi[0], lo[1], hi[1], w, h, 3)
        if neutral:
            # Taken out of its own paint, so that every house can paint it again. What
            # is much brighter than the rest is brass or glass and stays as it was.
            l = o['rgb'] @ LUM
            m = np.median(l[o['a'] > 0.9])
            k = np.clip((l / m - 4) / 3, 0, 1)[..., None]
            o['rgb'] = np.clip(l / m * 0.52, 0, 0.9)[..., None] * (1 - k) + np.clip(o['rgb'] * 1.6, 0, 1) * k
        S.put(name, x, y, o['rgb'] * (0.55 + 0.45 * o['ao'][..., None]), np.where(o['a'] > 0.02, np.maximum(o['a'], 0.0), 0), o['n'], o['rough'], o['ao'])
        return o
    # -- doors and shutters
    whole('castle', 0, 0, 256, 380, A('large_castle_door'))
    for nm, part, x, w in (('town', 'door_centered_small_01', 256, 176), ('double', 'door_centered_large_01', 432, 272)):
        s = A('modular_urban_apartments_facade', lambda n, part=part: n == part)
        lo, hi = s.box()
        fr = [p for p in s.parts]
        # The wall round the door is ours to build, so only the dark joinery is kept.
        o = ortho(fr, lo[0], hi[0], lo[1], hi[1], 750, 750, 2)
        dk = (o['rgb'] @ LUM < 0.075) | (o['z'] > lo[2] + (hi[2] - lo[2]) * 0.9)
        ys, xs = np.where((o['rgb'] @ LUM < 0.05) & (o['a'] > 0.9))
        bx = np.percentile(xs, [0.6, 99.4]); by = np.percentile(ys, [0.3, 99.9])
        m = (hi[0] - lo[0]) / 750
        b0 = [lo[0] + bx[0] * m, hi[1] - by[1] * m, 0]
        b1 = [lo[0] + bx[1] * m, hi[1] - by[0] * m, 0]
        print(nm, 'door', np.round(b1[0] - b0[0], 2), np.round(b1[1] - b0[1], 2))
        whole(nm, x, 0, w, 380, s, (b0, b1), True)
    s = A('modular_factory_facade', lambda n: n.startswith('door_') and 'small' in n)
    names = sorted({n.get('name', '') for n in s.g['nodes'] if n.get('name', '').startswith('door_')})
    print('factory doors', names)
    d0 = A('modular_factory_facade', lambda n: n == 'door_centered_small_01' or n == 'dado_door_centered_small_01')
    lo, hi = d0.box()
    o = ortho(d0.parts, lo[0], hi[0], lo[1], hi[1], 600, 600, 2)
    lum = o['rgb'] @ LUM
    ys, xs = np.where((lum > 0.28) & (o['a'] > 0.9) & (np.abs(o['rgb'][..., 0] - o['rgb'][..., 2]) < 0.16))
    bx = np.percentile(xs, [4, 96]); by = np.percentile(ys, [2, 99.5])
    m = (hi[0] - lo[0]) / 600
    print('steel door', (bx[1] - bx[0]) * m, (by[1] - by[0]) * m)
    whole('steel', 704, 0, 176, 380, d0, ([lo[0] + bx[0] * m, hi[1] - by[1] * m, 0], [lo[0] + bx[1] * m, hi[1] - by[0] * m, 0]))
    s = A('rollershutter_door')
    lo, hi = s.box()
    s.crop(lo[0], lo[0] + 1.3)
    a = np.concatenate([p[0][p[3].ravel()] for p in s.parts])
    lo, hi = a.min(0), a.max(0)
    print('roller', hi - lo)
    whole('roller', 880, 0, 400, 380, s, ([lo[0] + 0.12, lo[1] + 0.02, 0], [hi[0] - 0.12, hi[1] - 0.28, 0]))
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
    S.put('louvre', 1282, 0, lum[..., None] * np.ones(3), np.ones((380, 124)), n, np.full((380, 124), 0.55), np.where(frame, 1, 0.45 + 0.55 * f))
    s = A('exterior_aircon_unit')
    lo, hi = s.box()
    s.crop(lo[0], lo[0] + 0.8)
    a = np.concatenate([p[0][p[3].ravel()] for p in s.parts if len(p[3])])
    lo, hi = a.min(0), a.max(0)
    lo[1] = hi[1] - 0.52
    whole('aircon', 1408, 0, 250, 188, s, (lo, hi))
    print('aircon', hi - lo)
    # -- iron, cut out
    for nm, x, w, orn in (('scroll', 1664, 192, True), ('bars', 1856, 192, False)):
        a = iron(w, 188, orn)
        S.put(nm, x, 0, np.ones((188, w, 3)) * 0.9, a, None, np.full((188, w), 0.5), np.ones((188, w)))
    # -- washing
    W, H, K = 380, 188, 4
    im = Image.new('RGBA', (W * K, H * K), (0, 0, 0, 0))
    d = ImageDraw.Draw(im, 'RGBA')
    d.line([0, 3 * K, W * K, 3 * K], fill=(60, 58, 54, 255), width=K)
    x = 10 * K
    for kind, w, h, c in [('sheet', 88, 150, (0.72, 0.74, 0.78)), ('shirt', 62, 84, (0.55, 0.12, 0.10)), ('trousers', 40, 120, (0.05, 0.08, 0.17)), ('towel', 40, 78, (0.80, 0.55, 0.16)), ('dress', 50, 112, (0.13, 0.36, 0.33)), ('shirt', 58, 80, (0.80, 0.80, 0.76))]:
        garment(d, x, 3 * K, w * K, h * K, kind, c)
        for q in (0.3, 0.7):
            d.rectangle([x + w * K * q, 1 * K, x + w * K * q + K * 1.5, 7 * K], fill=(150, 110, 60, 255))
        x += (w + 7) * K
    v = np.asarray(im.resize((W, H), Image.LANCZOS)).astype(float) / 255
    S.put('washing', 1408, 190, lin(v[..., :3]), v[..., 3], None, np.full((H, W), 0.9), np.ones((H, W)))
    # -- a planter with something growing in it
    P = A('planter_box_02').at(0, 0, 0.1)
    for i, q in enumerate((-0.42, -0.12, 0.2, 0.46)):
        P += A('calathea_orbifolia_01').crop(-9, 9).at(q * 0.9, 0.34, 0.1, k=0.16, yaw=i * 1.3) if i % 2 == 0 else A('potted_plant_01').at(q, -0.12, 0.05, h=0.95, yaw=i * 1.1)
    o = ortho(P, -0.66, 0.66, 0, 0.95, 256, 184, 3)
    S.put('planter', 1792, 190, shade(o), np.clip(o['a'] * 1.2, 0, 1), o['n'], o['rough'], o['ao'])

    # -- rooms, 4 x 3 m
    sofa, sofa2, plant = A('Sofa_01'), A('sofa_02'), A('potted_plant_01')
    lamp, chand = A('modern_ceiling_lamp_01'), A('Chandelier_02')
    table, chair, lounge = A('dining_table'), A('modern_arm_chair_01'), A('mid_century_lounge_chair')
    gothic, chin, drawer = A('GothicCabinet_01'), A('chinese_cabinet'), A('drawer_cabinet')
    shelf, steel, desk = A('wooden_bookshelf_worn'), A('steel_frame_shelves_01'), A('metal_office_desk')
    low_, paint_, side = A('modern_wooden_cabinet'), A('painted_wooden_cabinet'), A('side_table_01')
    px = lambda im, wm: im.width / wm

    def books(x0, x1, ys, hm, kind='books'):
        def f(im, p, H):
            for i, y in enumerate(ys):
                goods(im, im.width / 2 + x0 * p, im.width / 2 + x1 * p, H - y * p, hm * p, kind if isinstance(kind, str) else kind[i % len(kind)], p)
        return f
    both = lambda *fs: lambda im, p, H: [f(im, p, H) for f in fs]
    R = [
        (sofa.at(-0.25, 0, 0) + plant.at(1.45, 0, 0.1), lambda im, p, H: frames(im, p, H, [(-0.7, 1.75, 0.55, 0.7), (0.15, 1.8, 0.75, 0.55)]), None),
        (gothic.at(-0.9, 0, -0.6) + table.at(0.75, 0, 0.3) + chair.at(0.5, 0, -0.4), lambda im, p, H: frames(im, p, H, [(0.9, 1.75, 0.9, 0.65)]), None),
        (chin.at(-1.2, 0, 0, 2.3) + lounge.at(0.55, 0, 0.2, yaw=-0.5) + plant.at(1.6, 0, 0), lambda im, p, H: frames(im, p, H, [(0.5, 1.8, 0.5, 0.62)]), None),
        (shelf.at(-1.0, 0, -0.1) + shelf.at(0.42, 0, -0.1) + chair.at(1.35, 0, 0.8, yaw=-0.7), None, books(-1.62, 1.04, (0.14, 0.50, 0.77, 1.06, 1.38, 1.70), 0.25)),
        (table.at(0, 0, 0) + chair.at(-0.8, 0, -0.7) + chair.at(0.7, 0, -0.7) + paint_.at(-1.35, 0, -1.2), lambda im, p, H: frames(im, p, H, [(0.6, 1.8, 0.5, 0.6), (1.25, 1.8, 0.5, 0.6)]), None),
        (desk.at(-0.3, 0, 0) + drawer.at(1.35, 0, -0.5) + chair.at(-0.4, 0, -0.7), None, books(0.85, 1.85, (1.24, 1.55), 0.25)),
        (low_.at(-0.2, 0, 0) + plant.at(-1.6, 0, 0), lambda im, p, H: frames(im, p, H, [(-0.2, 1.65, 1.5, 0.9)]), None),
        (sofa2.at(0.35, 0, 0) + side.at(-1.0, 0, 0) + plant.at(-1.0, 0.5, 0, 0.8), lambda im, p, H: frames(im, p, H, [(0.35, 1.7, 0.6, 0.45), (1.1, 1.7, 0.45, 0.6), (-0.4, 1.7, 0.45, 0.6)]), None),
    ]
    for i, (parts, ov, un) in enumerate(R):
        rgb, a, o = scene(parts, 4.0, 3.0, 252, 188, ov, un)
        S.put(f'room{i}', 2 + i * 256, 386, rgb, np.clip(a, 0, 1), o['n'], o['rough'])
    # -- shops, 6 x 2.6 m of shelves along the back wall
    vases = [A('ceramic_vase_01'), A('ceramic_vase_03'), A('brass_vase_01')]
    st = lambda xs: sum([steel.at(x, 0, -0.1, 2.3) for x in xs], [])
    ys5 = (0.13, 0.64, 1.14, 1.64, 2.13)
    row = lambda xs, y, h: sum([vases[(j + int(y * 7)) % 3].at(x, y, 0.05, h * (0.8 + 0.25 * ((j * 7) % 3) / 2)) for j, x in enumerate(xs)], [])
    Q = [
        (st((-2.4, -1.22, -0.04, 1.14, 2.32)), None, books(-2.95, 2.9, ys5, 0.40, ('boxes', 'jars', 'boxes', 'jars', 'boxes'))),
        (st((-2.0, 2.0)) + paint_.at(0, 0, 0, 1.0) + row((-2.3, -2.0, -1.7, 1.7, 2.0, 2.3), 0.66, 0.36) + row((-2.3, -1.9, 1.75, 2.15), 1.16, 0.4) + row((-2.1, -1.75, 1.8, 2.25), 1.67, 0.38) + row((-0.35, 0.0, 0.35), 1.0, 0.5), lambda im, p, H: frames(im, p, H, [(0, 2.0, 0.9, 0.6)]), None),
        (shelf.at(-2.2, 0, 0, 2.3) + shelf.at(-0.7, 0, 0, 2.3) + shelf.at(0.8, 0, 0, 2.3) + shelf.at(2.3, 0, 0, 2.3), None, books(-2.9, 2.95, (0.16, 0.56, 0.86, 1.19, 1.55, 1.90), 0.27)),
        (drawer.at(-2.4, 0, 0) + lounge.at(2.35, 0, 0, yaw=-0.5) + low_.at(0.2, 0, -0.3, k=0.8), None, None),
    ]

    def rail(im, p, H):
        d = ImageDraw.Draw(im, 'RGBA')
        for x0, x1, y in ((-1.7, 1.7, 2.15),):
            d.line([im.width / 2 + x0 * p, H - y * p, im.width / 2 + x1 * p, H - y * p], fill=(40, 40, 42, 255), width=int(0.03 * p))
            x = x0 + 0.05
            while x < x1 - 0.1:
                w = rngp.uniform(0.30, 0.42)
                h = rngp.uniform(0.75, 1.15)
                garment(d, im.width / 2 + x * p, H - (y - 0.04) * p, w * p, h * p, ('shirt', 'dress', 'shirt')[rngp.integers(3)], np.array(GOODS[rngp.integers(len(GOODS))]) * 0.8)
                x += rngp.uniform(0.11, 0.2)
    Q[3] = (Q[3][0], rail, None)
    for i, (parts, ov, un) in enumerate(Q):
        rgb, a, o = scene(parts, 6.0, 2.6, 508, 220, ov, un)
        S.put(f'shop{i}', 2 + i * 512, 578, rgb, np.clip(a, 0, 1), o['n'], o['rough'])
    # -- what stands in the shop window itself, 4 x 1.25 m
    crate, apple, lime, banana = A('plastic_crate_01'), A('food_apple_01'), A('food_lime_01'), A('bananas')
    basket, bottles = A('wicker_basket_01'), A('wine_bottles_01')
    fruit = []
    for j, x in enumerate(np.linspace(-1.7, 1.7, 8)):
        fruit += crate.at(x, 0.30 + 0.0 * j, 0.0, k=1.05, yaw=np.pi / 2)
        f = (apple, lime, banana)[j % 3]
        for q in range(9 if j % 3 < 2 else 3):
            fruit += f.at(x - 0.16 + 0.04 * (q if j % 3 < 2 else q * 3.5), 0.52 + 0.035 * (q % 3), 0.1 - 0.02 * (q % 2), yaw=q * 1.1, k=1.0)
    V = [
        (fruit, None),
        (sum([vases[j % 3].at(x, 0.30, 0, 0.35 + 0.18 * ((j * 5) % 4)) for j, x in enumerate(np.linspace(-1.75, 1.75, 9))], []), None),
        (sum([plant.at(x, 0.1 + 0.2 * (j % 2), 0, 0.85 + 0.12 * (j % 3), yaw=j) for j, x in enumerate(np.linspace(-1.7, 1.7, 7))], []), None),
        (basket.at(-1.4, 0.3, 0, 0.42) + bottles.at(-0.5, 0.3, 0, 0.36) + chair.at(0.75, 0.05, 0, 0.95, yaw=0.5) + vases[0].at(1.65, 0.3, 0, 0.55), None),
    ]
    for i, (parts, ov) in enumerate(V):
        rgb, a, o = scene(parts, 4.0, 1.25, 508, 156, ov, None)
        S.put(f'show{i}', 2 + i * 512, 802, rgb, np.clip(a, 0, 1), o['n'], o['rough'])
    # -- small change: letter boxes, a grille, a bell panel, posters that say nothing
    K = 8
    im = Image.new('RGB', (1024 * K // 2, 60 * K), (90, 92, 94))
    d = ImageDraw.Draw(im)
    for i in range(4):                                        # 128 x 60: eight letter boxes
        for j in range(2):
            x, y = i * 32 * K, j * 30 * K
            d.rectangle([x + K, y + K, x + 31 * K, y + 29 * K], fill=(118, 121, 124))
            d.rectangle([x + 6 * K, y + 5 * K, x + 26 * K, y + 8 * K], fill=(26, 26, 28))
            d.rectangle([x + 9 * K, y + 14 * K, x + 23 * K, y + 18 * K], fill=(206, 202, 190))
            d.ellipse([x + 14 * K, y + 22 * K, x + 18 * K, y + 26 * K], fill=(52, 50, 48))
    for j in range(9):                                        # 64 x 60: a grille
        y = (3 + j * 6.2) * K
        d.rectangle([(130) * K, y, 190 * K, y + 2.4 * K], fill=(20, 20, 21))
        d.rectangle([(130) * K, y + 2.4 * K, 190 * K, y + 4.0 * K], fill=(140, 142, 144))
    for i in range(6):                                        # 32 x 60: bells
        d.rectangle([(200) * K, (6 + i * 8) * K, 212 * K, (11 + i * 8) * K], fill=(210, 206, 196))
        d.ellipse([(214) * K, (6 + i * 8) * K, 219 * K, (11 + i * 8) * K], fill=(188, 160, 92))
    for i in range(5):                                        # 48 x 60: posters
        x = (226 + i * 50) * K
        cs = [tuple(int(v * 255) for v in srgb(np.array(GOODS[q]) * 1.0)) for q in rngp.choice(len(GOODS), 4, replace=False)]
        d.rectangle([x, 0, x + 48 * K, 60 * K], fill=cs[0])
        d.ellipse([x + 8 * K, 8 * K, x + 40 * K, 40 * K], fill=cs[1])
        d.polygon([(x, 60 * K), (x + 30 * K, 22 * K), (x + 48 * K, 60 * K)], fill=cs[2])
        d.rectangle([x + 6 * K, 48 * K, x + 42 * K, 51 * K], fill=cs[3])
    v = lin(np.asarray(im.resize((512, 60), Image.LANCZOS)).astype(float) / 255)
    for nm, x, w in [('letters', 0, 128), ('grille', 130, 60), ('bells', 196, 26)] + [(f'poster{i}', 226 + i * 50, 48) for i in range(5)]:
        S.put(nm, x, 962, v[:, x:x + w], np.ones((60, w)), None, np.full((60, w), 0.45 if x < 226 else 0.8))
    save(S.d, f'{out}/bits_d.webp', 84)
    save(S.n, f'{out}/bits_n.webp', 78)
    print(json.dumps(S.rects))


if __name__ == '__main__':
    src, out, what = sys.argv[1:4]
    if what in ('walls', 'all'):
        walls(src, out)
    if what in ('bits', 'all'):
        bits(src, out)
