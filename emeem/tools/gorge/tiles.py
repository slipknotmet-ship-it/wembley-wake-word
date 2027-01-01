#!/usr/bin/env python3
"""
tools/gorge/tiles.py - the stone from a hand's breadth away: three kinds of it, each a tile.

    python3 -I tiles.py <dir of Poly Haven textures, NAME_diff.jpg and NAME_nor.jpg> <out dir> [quality]

Red and green are which way it faces, as in every other picture of the game; blue is how
light or dark it is against its own surroundings, so that a stain in the photograph
does not come round again every three metres.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]
q = int(sys.argv[3]) if len(sys.argv) > 3 else 60
KINDS = [('rock_a', 'marble_cliff_03', 1024, 1.0), ('rock_b', 'rock_face_03', 512, 1.5), ('rock_c', 'marble_cliff_02', 512, 1.0)]


def wrap_blur(a, r):
    h, w = a.shape
    t = np.tile(a, (3, 3)).astype(np.float32)
    im = Image.fromarray(np.clip(t * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    return np.asarray(im, np.float32)[h:2 * h, w:2 * w] / 255


for name, tex, size, k in KINDS:
    d = np.asarray(Image.open(f'{src}/{tex}_diff.jpg').convert('RGB').resize((size, size), Image.LANCZOS), np.float32) / 255
    n = np.asarray(Image.open(f'{src}/{tex}_nor.jpg').convert('RGB').resize((size, size), Image.LANCZOS), np.float32) / 255
    lum = d @ np.array([0.3, 0.6, 0.1], np.float32)
    lum = lum / (wrap_blur(lum, size / 12) + 0.02)
    lum = lum / lum.mean() * 0.5
    xy = (n[..., :2] - n[..., :2].mean((0, 1))) * k + 0.5
    im = np.clip(np.dstack([xy, lum]) * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(im).save(f'{out}/{name}.webp', quality=q, method=6)
