"""
The front part of the five skies for the Studio level, cut out of the 8192x4096
originals: the same 150 by 56 degrees as public/assets/sky/*_front.webp, pixel
for pixel, so that one can take the other's place while you are looking at it.

    python3 -I tools/studio-art/sky.py ORIGINALS OUT [name,name]

ORIGINALS holds Poly Haven's own tonemapped .jpg of each sky, by its name there.

Two things are not as they were photographed. Whatever could be read - a speed
limit, shop signs, street names, posters with somebody on them - is painted over,
because no words, numbers or people's pictures belong in this game. And what lies
under the horizon is melted away: the dome never shows it (see skyAt in
engine/atmosphere.js), and nobody should download what nobody can see.
"""
import os
import sys
import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
SKY = [('forest', 'misty_pines', .335), ('mountain', 'lago_disola', .635), ('beach', 'spiaggia_di_mondello', .965),
       ('city', 'potsdamer_platz', .6), ('dusk', 'neuer_zollhof', .25)]
AZ, EL0, EL1 = 150, -8, 48
HORIZON = 1092                # the row that looks straight ahead
rng = np.random.default_rng(7)


def cut(path, u0):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    w, h = round(W * AZ / 360), round(H * (EL1 - EL0) / 180)
    top, x0 = round(H * (90 - EL1) / 180), round(W * u0 - w / 2) % W
    c = Image.new('RGB', (w, h))
    c.paste(im.crop((x0, top, min(W, x0 + w), top + h)), (0, 0))
    if x0 + w > W:
        c.paste(im.crop((0, top, x0 + w - W, top + h)), (W - x0, 0))
    return np.asarray(c, np.float32).copy()


# ------------------------------------------------------------------- the brushes
def skin(edge):
    """A skin stretched over a hole: the smoothest thing that meets its edge. edge is NaN inside."""
    a = edge.copy()
    hole = np.isnan(a[..., 0])
    a[hole] = np.nanmean(edge.reshape(-1, 3), 0)
    for _ in range(max(a.shape) * 12):
        b = np.pad(a, ((1, 1), (1, 1), (0, 0)), 'edge')
        a[hole] = ((b[:-2, 1:-1] + b[2:, 1:-1] + b[1:-1, :-2] + b[1:-1, 2:]) / 4)[hole]
    return a


def grain(shape):
    """What the camera's own noise looks like in this picture: soft, and the same in all colours."""
    n = rng.normal(0, 1, (shape[0], shape[1], 1)).astype(np.float32)
    n = (n + np.roll(n, 1, 0) + np.roll(n, 1, 1) + np.roll(n, (1, 1), (0, 1))) / 2
    return n * 1.1


def fill(a, x, y, w, h):
    """Nothing but what is round it, drawn across."""
    b = a[y - 1:y + h + 1, x - 1:x + w + 1].copy()
    b[1:-1, 1:-1] = np.nan
    a[y:y + h, x:x + w] = skin(b)[1:-1, 1:-1] + grain((h, w))


def heal(a, x, y, w, h, sx, sy):
    """A piece from somewhere else, with its light bent until it meets what is round the hole."""
    src = a[sy - 1:sy + h + 1, sx - 1:sx + w + 1].copy()
    d = a[y - 1:y + h + 1, x - 1:x + w + 1] - src
    d[1:-1, 1:-1] = np.nan
    a[y:y + h, x:x + w] = (src + skin(d))[1:-1, 1:-1]


def graft(a, x, y, w, h, sx, sy):
    """The same post from higher up: only its upper end is matched, since what is below is what has to go."""
    src = a[sy:sy + h, sx:sx + w].copy()
    src += (a[y - 3:y, x:x + w].mean((0, 1)) - src[:3].mean((0, 1)))
    k = np.clip((np.arange(h) + 1) / 5, 0, 1)[:, None, None]
    a[y:y + h, x:x + w] += (src - a[y:y + h, x:x + w]) * k


def drag(a, x, y, w, h, fall=0):
    """What stands above the hole, carried straight down. `fall` is how much lower it ends at every step to the right."""
    row = a[y - 3:y, x:x + w].mean(0)
    for i in range(w):
        n = h + round(fall * i)
        a[y:y + n, x + i] = row[i] + grain((n, 1))[:, 0]


def plate(a, x, y, w, h, pct=80):
    """A board with nothing on it, in the colour the board has where nothing is written."""
    b = a[y:y + h, x:x + w]
    l = b.mean(-1)
    near = np.abs(l - np.percentile(l, pct)) < 14
    a[y:y + h, x:x + w] = b[near].mean(0) + grain((h, w))


def thin(a, x, y, w, h, r, dark=True):
    """Strokes thinner than 2r go and the thing they are written on keeps its shape."""
    p = r * 3
    c = Image.fromarray(np.clip(a[y - p:y + h + p, x - p:x + w + p], 0, 255).astype(np.uint8))
    one, two = (ImageFilter.MaxFilter, ImageFilter.MinFilter) if dark else (ImageFilter.MinFilter, ImageFilter.MaxFilter)
    c = c.filter(one(2 * r + 1)).filter(two(2 * r + 1)).filter(ImageFilter.GaussianBlur(.8))
    a[y:y + h, x:x + w] = np.asarray(c, np.float32)[p:-p, p:-p] + grain((h, w))


def blur(a, x, y, w, h, s):
    p = int(s * 3)
    c = Image.fromarray(np.clip(a[y - p:y + h + p, x - p:x + w + p], 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(s))
    u = np.clip(np.minimum(np.arange(w) + 1, w - np.arange(w)) / 4, 0, 1)[None, :, None]
    v = np.clip(np.minimum(np.arange(h) + 1, h - np.arange(h)) / 4, 0, 1)[:, None, None]
    a[y:y + h, x:x + w] += (np.asarray(c, np.float32)[p:-p, p:-p] - a[y:y + h, x:x + w]) * u * v


def disc(a, cx, cy, inner, outer):
    """A round sign without its number, every ring of it in the colour that ring has in its clean upper left."""
    r0 = int(outer + 2)
    yy, xx = np.mgrid[int(cy) - r0:int(cy) + r0 + 1, int(cx) - r0:int(cx) + r0 + 1]
    r = np.hypot(xx - cx, yy - cy)
    way = np.arctan2(yy - cy, xx - cx)
    b = a[int(cy) - r0:int(cy) + r0 + 1, int(cx) - r0:int(cx) + r0 + 1]
    clean = (way < -.2) | (way > 2.6)
    face = np.percentile(b[r < inner - 2].reshape(-1, 3), 72, axis=0)
    out = b.copy()
    at = np.arange(0, outer + 1, .5)
    ring = np.array([face if k < inner - 2 else np.median(b[(np.abs(r - k) < .75) & clean], 0) for k in at])
    for c in range(3):
        out[..., c] = np.interp(r, at, ring[:, c])
    lit = 1 + .05 * (-(yy - cy) / outer)[..., None]
    n = grain(r.shape)
    keep = r >= outer - 2
    out = np.where(keep[..., None], b, out * lit + n)
    a[int(cy) - r0:int(cy) + r0 + 1, int(cx) - r0:int(cx) + r0 + 1] = out


# ------------------------------------------------------------- what is painted over
PAINT = {
    'beach': [
        # dust in the camera: dark spots that stand still in the blue
        (heal, 1611, 134, 24, 24, 1645, 134), (heal, 1020, 840, 27, 27, 1060, 840),
    ],
    'mountain': [
        # the sun in the lens: three coloured spots on the wood. And a red pole for the snow plough
        (heal, 2580, 942, 20, 20, 2610, 938), (heal, 2609, 982, 17, 18, 2640, 978), (heal, 1927, 1019, 10, 60, 1941, 1019),
    ],
    'city': [
        # the station's roof, its red letter, the pancake stall
        (fill, 45, 961, 26, 16), (fill, 92, 961, 11, 15), (fill, 40, 1004, 15, 15), (fill, 115, 1008, 28, 17), (fill, 37, 1049, 14, 13),
        (fill, 257, 1043, 7, 11), (fill, 272, 1041, 10, 11), (fill, 257, 1057, 8, 12), (fill, 272, 1057, 10, 12),
        # zone sign, street names, lit names over the arcade, small boards
        (plate, 583, 1046, 15, 23), (thin, 644, 1024, 26, 9, 2), (thin, 642, 1031, 20, 10, 2), (thin, 620, 1056, 28, 13, 2), (thin, 651, 1056, 34, 14, 2),
        (fill, 785, 1042, 24, 17), (fill, 821, 1037, 18, 24), (fill, 838, 1046, 14, 13), (plate, 807, 1059, 9, 11), (plate, 893, 1047, 14, 16),
        (heal, 1000, 1019, 51, 19, 1000, 999),
        (thin, 1102, 1012, 40, 20, 3), (thin, 1142, 1014, 34, 22, 3),
        # the post with the torn bills and the concert poster: the same post, higher up
        (graft, 1386, 846, 50, 196, 1386, 648), (graft, 1386, 1036, 50, 96, 1386, 746),
        (plate, 1457, 1031, 16, 24, 30),
        (graft, 1576, 908, 11, 38, 1576, 950), (graft, 1576, 1034, 12, 64, 1576, 962),
        (fill, 1530, 1029, 14, 16), (drag, 1613, 1047, 17, 18), (fill, 1655, 1050, 11, 15), (blur, 1709, 1051, 30, 20, 3), (blur, 1741, 1061, 24, 13, 3),
        (drag, 1865, 1035, 21, 18, .25), (thin, 1941, 1022, 12, 34, 2, False), (heal, 1950, 1068, 48, 15, 1950, 1044), (blur, 1810, 1066, 16, 16, 3), (blur, 1786, 1068, 16, 22, 3),
        # names on the fronts across the street
        (heal, 2191, 908, 13, 17, 2191, 930), (thin, 2225, 939, 18, 26, 3, False), (heal, 2366, 889, 26, 66, 2366, 822), (heal, 2285, 1012, 24, 28, 2321, 1001),
        # two speed limits become two roads closed to all traffic, which has no number in it
        (disc, 2548.5, 992, 26, 37), (disc, 2985, 1052.5, 12.5, 17.5),
        (drag, 2500, 1036, 68, 56), (fill, 2493, 924, 15, 11),
        (thin, 2588, 1012, 48, 38, 3, False), (thin, 2566, 1028, 24, 20, 3, False), (plate, 2646, 1026, 15, 23), (thin, 2700, 1050, 52, 18, 2),
        (blur, 2866, 1056, 46, 70, 7), (fill, 2987, 1071, 26, 6), (fill, 2987, 1081, 24, 8), (blur, 3148, 1056, 28, 24, 3), (blur, 3362, 1050, 20, 30, 3),
    ],
    'dusk': [
        (fill, 2459, 937, 11, 38), (plate, 2720, 1024, 11, 26), (blur, 2750, 1000, 14, 24, 2.5), (blur, 2182, 1040, 22, 20, 3), (blur, 2166, 1054, 16, 16, 3),
        (blur, 2536, 1016, 15, 66, 2.5),
    ],
}


def melt(a):
    """Everything under the horizon becomes its own slow average, which costs no bytes."""
    low = Image.fromarray(np.clip(a[HORIZON - 30:], 0, 255).astype(np.uint8))
    w, h = low.size
    low = np.asarray(low.resize((w // 64, h // 24), Image.BOX).resize((w, h), Image.BICUBIC), np.float32)
    k = np.clip((np.arange(30 - 13, len(low)) - 17) / 11, 0, 1)[:, None, None]
    a[HORIZON - 13:] += (low[17:] - a[HORIZON - 13:]) * k


if __name__ == '__main__':
    src, out = sys.argv[1:3]
    only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
    os.makedirs(out, exist_ok=True)
    for name, file, u0 in SKY:
        if only and name not in only:
            continue
        a = cut(f'{src}/{file}.jpg', u0)
        for brush, *at in PAINT.get(name, []):
            brush(a, *at)
        melt(a)
        im = Image.fromarray(np.clip(np.round(a), 0, 255).astype(np.uint8))
        im.save(f'{out}/{name}.png', compress_level=1)
        print(name, im.size, flush=True)
