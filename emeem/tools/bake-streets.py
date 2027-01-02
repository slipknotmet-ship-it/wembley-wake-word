#!/usr/bin/env python3
"""
bake-streets.py - what the streets of the city are paved with: three more grounds.

  python3 -I tools/bake-streets.py <scans> <out> [size]

  brick    running bond, herring  herringbone, both of the same old bricks: every brick is cut
           out of a scan of a worn brick floor and laid again, 24 by 24 half bricks to the tile.
           So every tile slides along its own bond (see gSlide in world/ground.js) and no seam
           can be seen: (1,1) and (2,0) half bricks for the running bond, (1,1) and (4,0) for the
           herringbone.
  cobble   round cobbles, as scanned.

<scans> holds short_bricks_floor_*_1k.jpg and cobblestone_floor_08_*_1k.jpg (diff, nor_gl, rough,
disp) from Poly Haven, CC0. Written like the other grounds: <name>_diff.webp is colour and height
(0.5..1), <name>_nor.webp slope x and y, roughness, and whether the sun gets there (0.4..1).
"""
import os
import sys
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 768
SUN = np.array([-0.56, 0.68, 0.47])          # as everywhere: see GROUNDS in world/ground.js
rnd = np.random.default_rng(1773)


def read(name, kind, mode):
    a = np.asarray(Image.open(f'{SRC}/{name}_{kind}_1k.jpg').convert(mode)).astype(np.float32) / 255
    return a


def blur(a, k, wrap=True):
    for ax in (0, 1):
        o = np.zeros_like(a)
        for i in range(-k, k + 1):
            o += np.roll(a, i, ax)
        a = o / (2 * k + 1)
    return a


def noise(n, cells, seed):
    """Soft noise that closes on itself."""
    r = np.random.default_rng(seed).random((cells, cells), dtype=np.float32)
    im = Image.fromarray(np.tile(r, (3, 3)) * 255).resize((3 * n, 3 * n), Image.BICUBIC)
    return np.asarray(im)[n:2 * n, n:2 * n] / 255


def sunlit(h, metres, soft=2.0):
    """Marches from every spot toward the sun. h in metres, `metres` to a pixel."""
    flat = np.hypot(SUN[0], SUN[2])
    dx, dy, up = SUN[0] / flat, SUN[2] / flat, SUN[1] / flat       # down the picture is +z
    lit = np.ones_like(h)
    steps = int((h.max() - h.min()) / up / metres) + 2
    for s in range(1, min(steps, 60)):
        o = np.roll(h, (-int(round(dy * s)), -int(round(dx * s))), (0, 1))
        over = o - (h + s * metres * up)
        lit = np.minimum(lit, np.clip(1 - over / (metres * soft), 0, 1))
    return blur(lit, 1)


def save(name, rgb, high, nx, ny, rough, lit):
    d = np.dstack([rgb, 0.5 + 0.5 * np.clip(high, 0, 1)])
    n = np.dstack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, rough, 0.4 + 0.6 * lit])
    for kind, a, q, aq in (('diff', d, 60, 50), ('nor', n, 56, 40)):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').resize((SIZE, SIZE), Image.LANCZOS)
        p = f'{OUT}/{name}_{kind}.webp'
        im.save(p, quality=q, alpha_quality=aq, method=6, exact=True)
        print(name, kind, im.size, os.path.getsize(p))


# --------------------------------------------------------------- the bricks

B = 'short_bricks_floor'
diff, nor, rough, disp = read(B, 'diff', 'RGB'), read(B, 'nor_gl', 'RGB') * 2 - 1, read(B, 'rough', 'L'), read(B, 'disp', 'L')


def peaks(v, apart):
    v, out, least = v.copy(), [], np.median(v) + 0.55 * v.std()
    while v.max() >= least:
        i = int(v.argmax())
        out.append(i)
        v[np.arange(i - apart, i + apart + 1) % len(v)] = -1
    return sorted(out)


def cut():
    """Every whole brick of the scan, lying down: 128 long, 64 wide."""
    n, out = diff.shape[0], []
    xs = peaks((lambda c: (np.roll(c, 1) + c + np.roll(c, -1)) / 3)(np.abs(nor[..., 0]).mean(0)), 60)
    for a, b in zip(xs, xs[1:] + [xs[0] + n]):
        r = np.abs(nor[:, np.arange(a + 14, b - 14) % n, 1]).mean(1)
        ys = peaks((np.roll(r, 1) + r + np.roll(r, -1)) / 3, 70)
        for y0, y1 in zip(ys, ys[1:] + [ys[0] + n]):
            if y1 - y0 > 118:
                continue
            ix, iy = np.arange(a, b) % n, np.arange(y0, y1) % n
            look = np.dstack([diff, nor[..., :2], rough, disp])[np.ix_(iy, ix)]
            # They are short ones. A Boston brick is twice as long as it is wide: the middle of each comes out.
            w, half = look.shape[1], 30
            t = np.clip((np.arange(-4, 4) + 4.5) / 8, 0, 1)[None, :, None]
            left, right = look[:, :half + 4], look[:, w - half - 4:]
            strip = np.concatenate([left[:, :-8], left[:, -8:] * (1 - t) + right[:, :8] * t, right[:, 8:]], 1)
            c = [np.asarray(Image.fromarray(strip[..., i]).resize((64, 128), Image.BICUBIC)) for i in range(7)]
            s = np.dstack(c)
            # Somebody had swept it, but not everywhere: a brick with a leaf on it stays in the scan.
            l = s[6:-6, 6:-6, :3]
            pale = (l.max(2) > 0.62).sum() + ((l[..., 1] > l[..., 0] * 1.02) & (l[..., 1] > l[..., 2] * 1.25)).sum() * 2
            if pale > 5:
                continue
            s = np.rot90(s, 1).copy()                       # long side across; what was +x is now up
            s[..., 3], s[..., 4] = -s[..., 4].copy(), s[..., 3].copy()
            out.append(s)
    return out


BRICKS = cut()
print(len(BRICKS), 'bricks')
U, N = 64, 24                  # pixels to half a brick, half bricks to the tile
FULL = U * N
METRES = 2.40 / FULL


def lay(name, spots):
    """spots: [half bricks across, down, upright?]"""
    rgb, n2 = np.zeros((FULL, FULL, 3), np.float32), np.zeros((FULL, FULL, 2), np.float32)
    ro, h = np.zeros((FULL, FULL), np.float32), np.zeros((FULL, FULL), np.float32)
    wob = noise(FULL, 96, 5) - 0.5, noise(FULL, 260, 6) - 0.5
    grit = np.random.default_rng(9).random((FULL, FULL), dtype=np.float32)
    grit = blur(grit, 1)
    order, last = [], -1
    for (x, y, up) in spots:
        if not order:
            order = list(rnd.permutation(len(BRICKS)))
        b = BRICKS[order.pop()].copy()
        if rnd.random() < 0.5:
            b = b[:, ::-1].copy(); b[..., 3] *= -1
        if rnd.random() < 0.5:
            b = b[::-1].copy(); b[..., 4] *= -1
        hh, ww = b.shape[:2]
        gx, gy = (np.arange(ww) + 0.5) / ww * 2 - 1, (np.arange(hh) + 0.5) / hh * 2 - 1
        tx, ty = rnd.normal(0, 0.030, 2)                    # no two lie quite level
        d = b[..., 6] - np.median(b[..., 6])
        lift = 0.70 + rnd.normal(0, 0.055)
        # Few of each, or they are all one sees: one has sunk, one lay too near the fire and came out
        # nearly black, one too far from it and stayed pale.
        kind = rnd.random()
        sunk, burnt, pale = kind < 0.04, 0.04 <= kind < 0.105, 0.105 <= kind < 0.155
        if sunk:
            lift -= 0.20
        face = lift + np.clip(d, -0.3, 0.12) * 1.1 - tx * gx[None, :] * 1.3 + ty * gy[:, None] * 0.7
        b[..., 3] += tx * 1.6
        b[..., 4] += ty * 1.6
        b[..., :3] *= float(np.clip(rnd.normal(1.0, 0.085), 0.80, 1.17))
        if burnt:
            b[..., :3] = b[..., :3] * rnd.uniform(0.60, 0.74) * np.array([0.92, 1.0, 1.06], np.float32)
        if pale:
            b[..., :3] = b[..., :3] * 1.10 * np.array([0.98, 1.10, 1.14], np.float32)
        if sunk:
            b[..., :3] *= 0.86
        # How far it is to the edge of the brick, whose corners wore round long ago.
        ax, ay = ww / 2 - np.abs(np.arange(ww) + 0.5 - ww / 2), hh / 2 - np.abs(np.arange(hh) + 0.5 - hh / 2)
        r = 11.0
        ex, ey = np.maximum(r - ax, 0)[None, :], np.maximum(r - ay, 0)[:, None]
        edge = np.where((ex > 0) & (ey > 0), r - np.hypot(ex, ey), np.minimum(ax[None, :], ay[:, None]))
        chip = rnd.random() < 0.16
        if up:
            b = np.rot90(b, 1).copy()
            b[..., 3], b[..., 4] = -b[..., 4].copy(), b[..., 3].copy()
            face, edge = np.rot90(face, 1), np.rot90(edge, 1)
        hh, ww = b.shape[:2]
        iy, ix = (np.arange(hh) + y * U) % FULL, (np.arange(ww) + x * U) % FULL
        k = np.ix_(iy, ix)
        e = edge + wob[0][k] * (9.0 if chip else 4.5) + wob[1][k] * 2.5
        inside = np.clip((e - 2.6) / 3.0, 0, 1)
        inside = inside * inside * (3 - 2 * inside)
        # Sand and dirt between them, darkest where it is deepest.
        sand = np.array([0.335, 0.290, 0.235], np.float32) * (0.62 + 0.75 * grit[k][..., None])
        round_ = np.clip(e / 9.0, 0, 1)
        rgb[k] = sand * (1 - inside[..., None]) + b[..., :3] * (0.80 + 0.20 * round_[..., None]) * inside[..., None]
        n2[k] = b[..., 3:5] * inside[..., None] * 1.15
        ro[k] = 0.95 * (1 - inside) + b[..., 5] * inside
        h[k] = 0.16 + 0.10 * grit[k] + (face - 0.20) * inside * (0.84 + 0.16 * round_)
    # Browner than the scan, as old brick is in town, and a little less the same all over.
    grey = rgb @ np.array([0.30, 0.59, 0.11], np.float32)
    rgb = grey[..., None] + (rgb - grey[..., None]) * 0.90
    rgb *= np.array([0.930, 0.868, 0.862], np.float32)
    wide = noise(FULL, 5, 21)[..., None]
    rgb *= 0.92 + 0.16 * wide
    save(name, rgb, h, n2[..., 0], n2[..., 1], np.clip(ro * 1.02, 0, 1), sunlit(h * 0.011, METRES))


run = [(x + (y % 2), y, False) for y in range(N) for x in range(0, N, 2)]
bone = [(x, y, False) for y in range(N) for x in range(N) if (x - y) % 4 == 0]
bone += [(x, y, True) for y in range(N) for x in range(N) if (x - y) % 4 == 3]
lay('brick', run)
lay('herring', bone)

# --------------------------------------------------------------- the cobbles

C = 'cobblestone_floor_08'
rgb, nn, ro, h = read(C, 'diff', 'RGB'), read(C, 'nor_gl', 'RGB') * 2 - 1, read(C, 'rough', 'L'), read(C, 'disp', 'L')
# The scan goes up and down as a whole by more than a stone is high. That much of it is taken out.
low = blur(blur(h, 40), 40)
h = np.clip(0.5 + (h - low) * 1.25, 0, 1)
grey = rgb @ np.array([0.30, 0.59, 0.11], np.float32)
rgb = grey[..., None] + (rgb - grey[..., None]) * 0.85
gap = np.clip((0.42 - h) / 0.3, 0, 1)[..., None]
rgb = rgb * (1 - gap * 0.35)
save('cobble', rgb * 0.80, h, nn[..., 0], nn[..., 1], ro, sunlit(h * 0.055, 1.9 / 1024))
