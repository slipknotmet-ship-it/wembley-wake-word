#!/usr/bin/env python3
"""
tools/trees/pictures.py - the two things the baker asks somebody else to do with
pictures: open them, and pack them.

    python3 -I pictures.py open  in.jpg [cut.png] out.raw      width, height, then four bytes a dot
    python3 -I pictures.py pack  in.raw out.webp quality [alpha quality] [half.webp]
"""
import sys
import numpy as np
from PIL import Image

what = sys.argv[1]
if what == 'open':
    src, cut, out = sys.argv[2], sys.argv[3] if len(sys.argv) > 4 else None, sys.argv[-1]
    a = np.asarray(Image.open(src).convert('RGB'))
    k = np.full(a.shape[:2], 255, np.uint8)
    if cut:
        m = Image.open(cut)
        m = m.convert('RGB').convert('L') if not m.mode.startswith('I') else Image.fromarray((np.asarray(m) / 257).astype(np.uint8))
        k = np.asarray(m.resize((a.shape[1], a.shape[0])))
    with open(out, 'wb') as f:
        f.write(np.array([a.shape[1], a.shape[0]], np.uint32).tobytes())
        f.write(np.dstack([a, k]).tobytes())
else:
    with open(sys.argv[2], 'rb') as f:
        w, h = np.frombuffer(f.read(8), np.uint32)
        a = np.frombuffer(f.read(), np.uint8).reshape(h, w, 4)
    im = Image.fromarray(a) if a[..., 3].min() < 255 else Image.fromarray(a[..., :3])
    q = int(sys.argv[4]); aq = int(sys.argv[5]) if len(sys.argv) > 5 else 100
    im.save(sys.argv[3], quality=q, alpha_quality=aq, method=6, exact=True)
    if len(sys.argv) > 6:
        im.resize((w // 2, h // 2), Image.BOX).save(sys.argv[6], quality=q, alpha_quality=aq, method=6, exact=True)
