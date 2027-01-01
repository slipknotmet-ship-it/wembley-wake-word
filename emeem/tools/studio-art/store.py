"""
Puts the baked grounds and the cut skies into the files the Studio level loads.

    python3 -I tools/studio-art/store.py BAKED OUT [name,name]

BAKED   what ground.py (.npz) and sky.py (.png) wrote
OUT     public/assets/studio

Everything is AVIF with full colour: a normal map keeps its slopes in what an
ordinary photo format halves. And nothing has an alpha channel. A browser mixes
alpha into the colours when it unpacks a picture, and takes it out again with a
rounding error; so what belongs in the alpha (the height, the baked sun) lies
underneath the picture, in a file twice as tall, and engine/studio/unpack.js
puts the two together.
"""
import os
import sys
import time
import numpy as np
from PIL import Image

B, O = sys.argv[1:3]
only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
COLOUR, NORMAL, SKY = 72, 70, 86


def write(im, path, q):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    t = time.time()
    im.save(path, 'AVIF', quality=q, subsampling='4:4:4', speed=6, max_threads=2)
    a = np.asarray(im, np.float32)
    d = np.asarray(Image.open(path).convert('RGB'), np.float32) - a
    h = len(d) // 2 if im.height > im.width else len(d)
    print(os.path.relpath(path, O), os.path.getsize(path) // 1024, 'KB', 'off by', *('%.1f' % np.sqrt((p ** 2).mean()) for p in (d[:h], d[h:]) if p.size), '%.0f s' % (time.time() - t), flush=True)


def tall(rgb, under):
    return Image.fromarray(np.vstack([rgb, np.repeat(under[..., None], 3, 2)]))


for f in sorted(os.listdir(B)):
    name, kind = os.path.splitext(f)
    if (only and name not in only) or kind not in ('.npz', '.png'):
        continue
    if kind == '.png':
        write(Image.open(f'{B}/{f}').convert('RGB'), f'{O}/sky/{name}.avif', SKY)
    else:
        z = np.load(f'{B}/{f}')
        write(tall(z['c'], z['h']), f'{O}/ground/{name}_c.avif', COLOUR)
        write(tall(z['n'], z['s']), f'{O}/ground/{name}_n.avif', NORMAL)
