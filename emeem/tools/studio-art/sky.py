"""
The front part of the skies for the Studio level, cut out of the 8192x4096
originals: the same 150 by 56 degrees as public/assets/sky/*_front.webp, pixel
for pixel, so that one can take the other's place while you are looking at it.

    python3 -I tools/studio-art/sky.py ORIGINALS OUT [name,name]

ORIGINALS holds Poly Haven's own tonemapped .jpg of each sky, by its name there.

The two skies over the city are not in here. What stands under those is the game's own
houses: tools/bake-sky.mjs and tools/bake-sky.py make them, large ones too.

Two things are not as they were photographed. Dust in the camera, the sun in its lens
and a pole for the snow plough are painted over. And what lies under the horizon is melted away: the dome never shows it (see skyAt in
engine/atmosphere.js), and nobody should download what nobody can see.
"""
import os
import sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SKY = [('forest', 'misty_pines', .335), ('mountain', 'lago_disola', .635), ('beach', 'spiaggia_di_mondello', .965)]
AZ, EL0, EL1 = 150, -8, 48
HORIZON = 1092                # the row that looks straight ahead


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


def heal(a, x, y, w, h, sx, sy):
    """A piece from somewhere else, with its light bent until it meets what is round the hole."""
    src = a[sy - 1:sy + h + 1, sx - 1:sx + w + 1].copy()
    d = a[y - 1:y + h + 1, x - 1:x + w + 1] - src
    d[1:-1, 1:-1] = np.nan
    a[y:y + h, x:x + w] = (src + skin(d))[1:-1, 1:-1]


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
