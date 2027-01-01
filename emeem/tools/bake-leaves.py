#!/usr/bin/env python3
"""The falling leaves: cut, one by one, out of three photographs of a wood's floor.

  nice python3 -I tools/bake-leaves.py SCANS public/assets/ground/leaf_d.webp public/assets/ground [LOOK]

SCANS holds the 8K maps of three CC0 sets from Poly Haven, colour and normal (gl):
  forest_floor, stony_dirt_path and mud_forest   <name>_diff_8k.jpg, <name>_nor_gl_8k.jpg
LOOK, if given, gets pictures to look at: the sheets on grey, and every outline on its scan.

Out come two sheets, and the table src/world/leaves.js needs (printed):
  fall_d.webp  colour; the leaf's outline in alpha
  fall_n.webp  half the size: normal (red, green), roughness (blue), how much light
               comes THROUGH (alpha): a vein lets less through than the skin between

Every outline below was traced by hand on the scan, in pixels of the crop; within a few
pixels of it the colours decide. Leaves are turned to stand on their stalk, and the
normals are turned with them. Nothing but numpy and Pillow is used.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

Image.MAX_IMAGE_PIXELS = None
SCANS, OLD, OUT = sys.argv[1:4]
LOOK = sys.argv[4] if len(sys.argv) > 4 else None
WIDE, HIGH = 1024, 440     # the sheet
SIZE = .90                 # of every leaf on it, against the heights below
PAD = 7               # of spread colour round every leaf, so that small copies of it do not go grey

# name, scan, top left corner of the crop, size of the crop; then in pixels of the crop (after / k):
# k, outline, foot of the stalk, tip, other ends of big veins, [patches: where, how big, copied from where]
L = [
 dict(n='maple1', scan='forest_floor', at=(6961, 6411), k=1.3253, high=238, light=.50, base=(612, 583), tip=(270, 83),
   veins=[(52, 430), (710, 40), (805, 415), (400, 728)], edge=5,
   line=[(270,83),(283,100),(310,116),(350,128),(400,142),(440,152),(490,165),(505,200),(520,230),(540,262),(552,284),(560,250),(570,215),(580,190),(610,150),(650,125),(680,95),(700,58),(710,40),(722,60),(735,100),(750,140),(765,180),(770,215),(775,250),(790,290),(797,340),(795,385),(790,402),(806,415),(803,440),(790,470),(760,505),(730,530),(700,545),(670,570),(640,588),(615,585),(605,600),(595,640),(560,665),(520,690),(470,715),(430,727),(400,729),(398,690),(370,684),(330,676),(290,662),(250,642),(220,612),(195,580),(165,545),(140,520),(115,495),(90,460),(60,440),(52,430),(80,428),(130,420),(180,408),(230,400),(270,400),(310,410),(332,411),(318,395),(300,370),(280,345),(268,310),(266,270),(280,225),(287,180),(285,140),(278,105)]),
 dict(n='maple2', scan='forest_floor', at=(914, 5535), k=1.1702, high=232, light=.56, base=(470, 270), tip=(35, 463),
   veins=[(60, 108), (425, 45), (300, 685), (563, 440)], edge=0,
   line=[(470,268),(478,262),(500,235),(497,190),(500,150),(485,110),(470,75),(440,50),(425,45),(410,65),(395,95),(375,92),(355,85),(340,65),(310,52),(295,50),(275,62),(262,85),(240,75),(215,72),(180,78),(150,90),(115,100),(60,108),(80,125),(110,140),(118,170),(135,190),(155,215),(185,235),(215,248),(240,258),(225,275),(200,290),(170,305),(140,325),(120,350),(100,385),(80,405),(60,430),(35,463),(90,465),(140,480),(190,485),(235,480),(275,480),(270,520),(272,560),(285,600),(298,640),(300,685),(320,660),(350,625),(385,595),(425,565),(460,545),(490,520),(505,490),(515,465),(560,468),(565,430),(560,390),(540,350),(520,310),(500,285),(485,272)]),
 dict(n='maple3', scan='mud_forest', at=(2551, 1764), k=1.8836, high=232, light=1.55, base=(285, 590), tip=(460, 62),
   veins=[(140, 585), (45, 330), (225, 88), (588, 400), (382, 660)], edge=3,
   line=[(285,590),(215,590),(140,585),(150,555),(145,530),(115,495),(108,450),(95,410),(85,360),(75,335),(40,332),(70,302),(110,295),(130,265),(155,240),(152,200),(130,165),(118,150),(150,148),(185,125),(225,90),(235,80),(262,90),(285,115),(305,150),(325,168),(345,172),(365,155),(375,120),(385,90),(392,72),(420,78),(460,70),(500,40),(512,80),(525,110),(560,140),(545,180),(540,215),(535,260),(550,300),(562,335),(575,370),(590,400),(575,440),(560,470),(535,505),(520,540),(520,570),(470,580),(430,595),(405,610),(390,640),(380,662),(345,650),(310,635),(290,605)]),
 dict(n='oak1', scan='stony_dirt_path', at=(3169, 3481), k=2.918, high=238, light=.95, base=(657, 975), tip=(330, 110),
   veins=[(80, 350), (260, 660), (530, 130), (715, 450), (480, 810)], edge=5,
   line=[(655,970),(640,1010),(610,1018),(585,990),(570,950),(560,900),(545,870),(500,850),(470,820),(475,790),(500,760),(440,752),(390,758),(330,740),(270,710),(250,670),(265,630),(300,612),(345,605),(400,600),(380,590),(330,570),(270,550),(215,540),(180,510),(130,460),(90,410),(70,370),(80,335),(110,318),(160,315),(225,318),(230,300),(215,240),(205,180),(195,120),(230,90),(275,78),(310,95),(345,140),(380,195),(410,215),(425,180),(445,145),(490,120),(540,120),(575,160),(595,210),(600,270),(590,330),(572,390),(575,430),(585,440),(605,410),(630,395),(660,412),(690,405),(715,405),(735,460),(735,520),(715,580),(680,625),(668,670),(675,700),(715,705),(740,740),(742,800),(745,870),(740,930),(715,980),(690,985),(665,960)]),
 dict(n='oak2', scan='stony_dirt_path', at=(558, 4412), k=3.679, high=238, light=1.0, base=(130, 190), tip=(975, 940),
   veins=[(510, 200), (820, 385), (300, 690), (985, 670), (600, 600)], edge=5,
   line=[(120,190),(150,170),(165,150),(180,125),(215,110),(240,130),(290,150),(330,160),(380,145),(440,150),(490,165),(520,190),(520,230),(500,270),(487,290),(540,290),(600,285),(650,305),(690,320),(760,325),(820,345),(845,385),(835,430),(800,455),(770,465),(790,500),(850,520),(910,560),(960,600),(990,650),(990,690),(960,715),(920,718),(915,735),(945,780),(980,840),(1003,900),(985,945),(950,950),(910,920),(870,880),(840,875),(800,860),(760,810),(735,750),(725,700),(710,650),(670,600),(630,600),(600,610),(575,590),(580,545),(555,575),(515,565),(480,605),(430,600),(400,610),(375,650),(340,695),(305,705),(275,685),(265,640),(270,600),(245,560),(215,490),(195,410),(160,350),(140,305),(125,250),(105,225)]),
 dict(n='beech1', pale=1, scan='forest_floor', at=(1940, 6971), k=2.391, high=216, light=.56, base=(430, 172), tip=(330, 1019),
   veins=[], edge=5, patch=[((522, 345), (62, 70), (-150, 190))],
   line=[(425,160),(445,165),(470,180),(510,215),(550,265),(585,320),(600,380),(605,440),(615,500),(620,560),(615,620),(610,680),(585,740),(555,800),(530,860),(500,890),(460,930),(420,950),(380,980),(350,1000),(330,1020),(300,990),(270,970),(240,930),(190,880),(150,840),(130,790),(105,740),(97,690),(85,640),(95,590),(115,530),(130,480),(150,450),(185,420),(200,380),(235,330),(280,290),(330,245),(380,210),(410,190)]),
 dict(n='beech2', pale=1, scan='forest_floor', at=(6311, 2330), k=3.395, high=212, light=.50, base=(797, 252), tip=(141, 934),
   veins=[], edge=3,
   line=[(800,248),(790,250),(700,265),(600,310),(540,350),(480,385),(400,405),(335,415),(290,460),(250,490),(238,540),(235,590),(210,650),(200,690),(160,720),(150,780),(142,840),(146,890),(140,935),(190,922),(280,914),(380,908),(470,895),(540,868),(610,810),(680,770),(740,735),(760,700),(785,640),(800,560),(815,480),(818,400),(808,330)]),
 dict(n='birch', pale=1, scan='forest_floor', at=(6531, 5511), k=3.235, high=208, light=.50, base=(157, 628), tip=(946, 312),
   veins=[], edge=3, patch=[((800, 365), (84, 78), (-20, -128))],
   line=[(155,627),(140,590),(138,540),(155,495),(180,460),(210,410),(250,360),(300,335),(330,300),(370,275),(430,255),(470,215),(510,195),(580,190),(620,155),(680,165),(720,150),(760,145),(800,155),(820,152),(828,168),(856,168),(862,188),(886,192),(890,214),(912,224),(912,246),(930,256),(930,280),(947,310),(928,330),(934,352),(914,366),(918,392),(898,404),(900,430),(878,440),(880,468),(858,478),(858,506),(836,516),(832,544),(808,552),(800,580),(776,590),(764,612),(738,618),(720,638),(690,650),(640,665),(580,685),(520,690),(470,695),(440,720),(390,720),(330,715),(270,710),(230,695),(190,665),(160,635)]),
 dict(n='red', scan='forest_floor', at=(6907, 4460), k=3.274, high=196, light=.66, base=(287, 238), tip=(519, 979),
   veins=[], edge=5, patch=[((364, 638), (36, 36), (110, -120)), ((356, 716), (34, 66), (-110, -60)), ((385, 850), (80, 90), (120, -250))],
   line=[(285,240),(300,203),(350,203),(410,215),(470,235),(530,265),(590,315),(630,370),(655,430),(668,500),(675,560),(682,600),(665,650),(650,700),(635,740),(620,800),(595,860),(560,920),(520,980),(490,965),(440,945),(390,935),(340,915),(290,870),(240,825),(200,780),(185,710),(165,650),(157,590),(165,520),(175,450),(190,390),(220,330),(255,280),(275,260)]),
 dict(n='yellow', pale=1, scan='forest_floor', at=(5791, 1890), k=2.8205, high=206, light=.54, base=(116, 434), tip=(1009, 379),
   veins=[], edge=5,
   line=[(120,430),(118,410),(150,375),(175,320),(215,265),(250,235),(290,210),(340,180),(390,155),(450,135),(520,125),(600,118),(650,130),(720,140),(780,170),(795,200),(845,225),(885,270),(920,315),(960,350),(1010,378),(980,405),(960,440),(920,490),(890,520),(850,560),(820,600),(780,640),(740,665),(690,676),(640,676),(600,668),(540,676),(470,665),(420,640),(350,610),(280,580),(230,540),(190,490),(150,460),(125,445)]),
]
# The four that lie in the grass already (ground/leaf_d.webp): x0, y0, x1, y1 on that sheet.
OVALS = [('oval1', 0, 520, 126, 750), ('oval2', 129, 520, 256, 750), ('oval3', 260, 530, 384, 748), ('oval4', 384, 520, 504, 752)]
# The green one runs into its neighbour there and was cut off straight. Given its round side back.
ROUND = {'oval3': [(-9, -9), (87, -9), (87, 1), (105, 24), (115, 38), (120, 55), (123, 73), (123, 87), (122, 102), (117, 117), (107, 135), (93, 157), (74, 180), (74, 230), (-9, 230)]}
OVAL_HIGH = 170


def lin(a):
    return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)


def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)


def soft(a, r):
    """Gaussian blur of one plane of floats."""
    im = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


_open = {}


def crop(name, box):
    """Out of a scan that repeats, so a leaf on the seam is whole."""
    if name not in _open:
        _open[name] = Image.open(os.path.join(SCANS, name)).convert('RGB')
    im = _open[name]
    w, h = im.size
    out = Image.new('RGB', (box[2] - box[0], box[3] - box[1]))
    for dx in (-w, 0, w):
        for dy in (-h, 0, h):
            out.paste(im, (dx - box[0], dy - box[1])) if (box[0] - dx < w and box[2] - dx > 0 and box[1] - dy < h and box[3] - dy > 0) else None
    return out


def biggest(mask):
    """Only what hangs together with the middle of the outline."""
    im = Image.fromarray((mask * 255).astype(np.uint8)).copy()      # a copy: Pillow will not draw on numpy's own
    ys, xs = np.nonzero(mask)
    i = np.argmin((xs - xs.mean()) ** 2 + (ys - ys.mean()) ** 2)
    ImageDraw.floodfill(im, (int(xs[i]), int(ys[i])), 128)
    return np.asarray(im) == 128


def holes(mask):
    im = Image.new('L', (mask.shape[1] + 2, mask.shape[0] + 2), 0)
    im.paste(Image.fromarray((mask * 255).astype(np.uint8)), (1, 1))
    ImageDraw.floodfill(im, (0, 0), 128)
    return (np.asarray(im) != 128)[1:-1, 1:-1]


def cut(d):
    k = d['k']
    line = [(x / k, y / k) for x, y in d['line']]
    xs, ys = zip(*line)
    m = 24
    x0, y0, x1, y1 = int(min(xs)) - m, int(min(ys)) - m, int(max(xs)) + m, int(max(ys)) + m
    ox, oy = d['at']
    box = (ox + x0, oy + y0, ox + x1, oy + y1)
    col = np.asarray(crop(d['scan'] + '_diff_8k.jpg', box), np.float32) / 255
    nor = np.asarray(crop(d['scan'] + '_nor_gl_8k.jpg', box), np.float32) / 255 * 2 - 1
    h, w = col.shape[:2]
    pen = Image.new('L', (w * 4, h * 4), 0)
    ImageDraw.Draw(pen).polygon([((x - x0) * 4, (y - y0) * 4) for x, y in line], fill=255)
    hand = np.asarray(pen.resize((w, h), Image.BOX), np.float32) / 255
    mask = hand
    if d['edge']:
        # Near the traced line the picture itself decides: a leaf is colourful, the ground is grey or dark.
        r = d['edge']
        near = np.asarray(Image.fromarray((hand > .5).astype(np.uint8) * 255).filter(ImageFilter.MinFilter(2 * r + 1))) > 0
        far = np.asarray(Image.fromarray((hand > .5).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(2 * r + 1))) > 0
        top, low = col.max(2), col.min(2)
        sat = (top - low) / np.maximum(top, .02)
        if d['scan'] == 'forest_floor':
            score = (sat - .46) * 5
            if d.get('pale'):                     # no dark rim on a pale leaf: that is its shadow
                score = np.minimum(score, (top - .50) * 5)
        else:
            inner, outer = near, ~far
            a, b = np.median(col[inner], 0), np.median(col[outer], 0)
            score = (((col - (a + b) / 2) @ (a - b)) / ((a - b) @ (a - b))) * 2.2 + .15
            score = np.minimum(score, (sat - .30) * 6)     # pebbles are grey
        mask = np.where(near, 1, np.where(far, np.clip(.5 + score, 0, 1) * .75 + hand * .25, 0))
        mask = soft(mask, 2.0)
        mask = holes(biggest(mask > .5)).astype(np.float32)
    else:
        # Where leaf and ground have one colour there is only the hand's line, and no edge in nature is ruled.
        rag = np.random.default_rng(7).random(hand.shape).astype(np.float32)
        rag = soft(rag, 1.6)
        mask = (soft(hand, 2.2) + (rag - rag.mean()) / rag.std() * .11 > .5).astype(np.float32)
    mask = soft(mask.astype(np.float32), .8)
    # What lay on the leaf: a stone, a splash. Skin from beside it goes over it.
    for (cx, cy), (rx, ry), (sx, sy) in d.get('patch', []):
        yy, xx = np.mgrid[0:h, 0:w]
        q = np.sqrt(((xx + x0 - cx / k) / (rx / k)) ** 2 + ((yy + y0 - cy / k) / (ry / k)) ** 2)
        f = np.clip((1.12 - q) / .24, 0, 1)[..., None]
        sxp, syp = round(sx / k), round(sy / k)
        ring = (q > 1.0) & (q < 1.35)
        src = np.roll(col, (-syp, -sxp), (0, 1))
        gain = np.median(col[ring], 0) / np.maximum(np.median(src[ring], 0), .02)
        col = col * (1 - f) + np.clip(src * np.clip(gain, .6, 1.5), 0, 1) * f
        nor = nor * (1 - f) + np.roll(nor, (-syp, -sxp), (0, 1)) * f
    pts = {'base': d['base'], 'tip': d['tip']}
    pts = {a: (p[0] / k - x0, p[1] / k - y0) for a, p in pts.items()}
    veins = [(p[0] / k - x0, p[1] / k - y0) for p in d['veins']]
    return col, nor, mask, pts, veins, (box, line)


def turned(d):
    """Standing on its stalk, at the size it has on the sheet; the normals turned with it."""
    col, nor, mask, pts, veins, _ = cut(d)
    (bx, by), (tx, ty) = pts['base'], pts['tip']
    ang = math.atan2(tx - bx, -(ty - by))         # from straight up, clockwise
    h, w = mask.shape
    c, s = math.cos(ang), math.sin(ang)

    def put(x, y):                                # picture to the turned picture, foot of the stalk at 0
        dx, dy = x - bx, y - by
        return dx * c + dy * s, -dx * s + dy * c
    ys, xs = np.nonzero(mask > .5)
    px, py = put(xs, ys)
    high = round(d['high'] * SIZE)
    size = high / (py.max() - py.min())
    X0, Y0 = px.min(), py.min()
    W, H = int(round((px.max() - X0) * size)), high
    # Pillow wants the way back. Everything is done at three times the size and then made small.
    u = 3
    f = 1 / (size * u)
    A = (c * f, -s * f, bx + c * (X0 - PAD / size) - s * (Y0 - PAD / size), s * f, c * f, by + s * (X0 - PAD / size) + c * (Y0 - PAD / size))
    full = ((W + 2 * PAD) * u, (H + 2 * PAD) * u)

    def turn(a):
        im = Image.fromarray(a.astype(np.float32), 'F')
        # A scan far bigger than the sheet is softened first, or it would sparkle.
        t = im.transform(full, Image.AFFINE, A, Image.BICUBIC)
        return np.asarray(t.resize((full[0] // u, full[1] // u), Image.BOX))
    m = np.clip(turn(mask), 0, 1)
    body = np.clip(soft(mask, 1.0) * 3 - 2, 0, 1)         # well inside: no ground in the colour of the rim
    bm = np.maximum(turn(body), 1e-4)
    light = lin(col) * d['light'] * np.array((1.05, .91, 1.0) if d['scan'] == 'forest_floor' else (1, 1, 1), np.float32)     # that film's yellow is a lemon's
    c3 = np.stack([turn(light[..., i] * body) / bm for i in range(3)], -1)
    n3 = np.stack([turn(nor[..., i] * body) / bm for i in range(3)], -1)
    # y of a gl normal points up the picture
    nx, ny = n3[..., 0] * c - n3[..., 1] * s, n3[..., 0] * s + n3[..., 1] * c
    n3 = np.stack([nx, ny, n3[..., 2]], -1)
    lay = bm > .3
    fix = lambda p: ((put(*p)[0] - X0) * size + PAD, (put(*p)[1] - Y0) * size + PAD)
    return c3, n3, m, lay, fix(pts['base']), fix(pts['tip']), [fix(v) for v in veins]


def oval(name, x0, y0, x1, y1):
    im = Image.open(OLD).convert('RGBA').crop((x0, y0, x1, y1))
    a = np.asarray(im, np.float32) / 255
    a[..., 3] = biggest(a[..., 3] > .5)
    if name in ROUND:
        pen = Image.new('L', (im.size[0] * 4, im.size[1] * 4), 0)
        ImageDraw.Draw(pen).polygon([(x * 4, y * 4) for x, y in ROUND[name]], fill=255)
        a[..., 3] *= np.asarray(pen.resize(im.size, Image.BOX), np.float32) / 255
    ys, xs = np.nonzero(a[..., 3] > .5)
    im = Image.fromarray((a * 255).astype(np.uint8)).crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    a = np.asarray(im, np.float32) / 255
    H = round(OVAL_HIGH * SIZE)
    k = H / a.shape[0]
    W = round(a.shape[1] * k)
    body = soft(np.pad(a[..., 3], 4), 1.2)[4:-4, 4:-4]
    body = np.clip(body * 3 - 2, 0, 1)
    small = lambda p: np.asarray(Image.fromarray(p.astype(np.float32), 'F').resize((W, H), Image.LANCZOS if k > 1 else Image.BOX))
    bm = np.maximum(small(body), 1e-4)
    c3 = np.stack([small(lin(a[..., i]) * body) / bm for i in range(3)], -1) * .84
    m = np.clip(small(a[..., 3]), 0, 1)
    pad = lambda p, v=0: np.pad(p, [(PAD, PAD), (PAD, PAD)] + [(0, 0)] * (p.ndim - 2), constant_values=v)
    c3, m, bm = pad(c3), pad(m), pad(bm)
    # No normal map came with these. Relief out of the brightness of the veins, which stand up.
    lum = c3 @ np.array([.3, .6, .1], np.float32)
    hgt = soft(np.clip((lum - soft(lum, 5)) * 3 + .5, 0, 1), .8)
    gy, gx = np.gradient(hgt)
    n3 = np.stack([-gx * 2.5, gy * 2.5, np.ones_like(gx)], -1)
    n3 /= np.linalg.norm(n3, axis=-1, keepdims=True)
    foot = np.nonzero(m[PAD + H - 4] > .5)[0].mean()
    top = np.nonzero(m[PAD + 4] > .5)[0].mean()
    return c3, n3, m, bm > .3, (foot, PAD + H - 1.0), (top, PAD + 1.0), []


def spread(c, lay):
    """Colour out over the edge, so that the small copies a graphics card makes stay leaf-coloured."""
    c = np.where(lay[..., None], c, 0).astype(np.float32)
    have = lay.copy()
    for _ in range(PAD + 4):
        acc, n = np.zeros_like(c), np.zeros(have.shape, np.float32)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            acc += np.roll(c * have[..., None], (dy, dx), (0, 1))
            n += np.roll(have, (dy, dx), (0, 1))
        new = ~have & (n > 0)
        c[new] = acc[new] / n[new][:, None]
        have |= new
    return np.where(have[..., None], c, np.median(c[lay], 0))


def finish(c, n, m, lay, base, tip, veins):
    h, w = m.shape
    lum = c @ np.array([.2126, .7152, .0722], np.float32)
    L0 = np.where(lay, lum, np.median(lum[lay]))
    top = np.percentile(L0[lay], 98)
    rel = np.clip(L0 / top, 0, 1)
    fine = np.abs(soft(rel, .7) - soft(rel, 3.2))
    # The big veins are also drawn in, thin to nothing at their ends: in some of the photographs they hardly show.
    pen = Image.new('L', (w * 4, h * 4), 0)
    p = ImageDraw.Draw(pen)
    for e, wide in [(tip, 3.0)] + [(v, 2.2) for v in veins]:
        for i in range(24):
            a, b = i / 24 * .92, (i + 1) / 24 * .92
            p.line([tuple(4 * (base[j] + (e[j] - base[j]) * t) for j in (0, 1)) for t in (a, b)], fill=255, width=max(1, round(4 * wide * (1 - .8 * a))))
    rib = np.asarray(pen.resize((w, h), Image.BOX).filter(ImageFilter.GaussianBlur(.6)), np.float32) / 255
    if veins == [] and not len(veins):
        rib *= .75
    vein = np.clip(fine * 9 - .12, 0, 1) * .8
    vein = np.clip(np.maximum(soft(vein, .6), rib * .9), 0, 1)
    top3, low3 = c.max(2), np.maximum(c.min(2), 0)
    sat = (top3 - low3) / np.maximum(top3, .01)
    dead = np.clip(1.15 - rel * 1.15, 0, 1) * np.clip(1.4 - sat * .5, 0, 1)
    through = np.clip(.98 - .55 * vein - .5 * dead, .12, 1)
    rough = np.clip(.52 + .30 * dead - .06 * rib + (soft(rel, .6) - soft(rel, 2)) * .5, .34, .95)
    # The lie of the whole leaf on its stone goes; its own folds stay, halved: the mesh bends too.
    mean = n[lay].mean(0)
    n = n.copy()
    for i in (0, 1):
        wide = soft(np.where(lay, n[..., i], mean[i]) * .5 + .5, 14) * 2 - 1
        n[..., i] = (n[..., i] - wide) * 1.15 + (wide - mean[i]) * .5
    q = np.sqrt((n[..., :2] ** 2).sum(-1))
    n[..., :2] *= (np.minimum(q, .8) / np.maximum(q, 1e-4))[..., None]
    return spread(c, lay), np.where(lay[..., None], n[..., :2], 0), m, np.where(lay, rough, .6), np.where(lay, through, .8)


def main():
    got = []
    for d in L:
        c, n, m, lay, base, tip, veins = turned(d)
        got.append((d['n'], *finish(c, n, m, lay, base, tip, veins), base, tip))
    for name, *box in OVALS:
        c, n, m, lay, base, tip, veins = oval(name, *box)
        got.append((name, *finish(c, n, m, lay, base, tip, veins), base, tip))
    # On shelves, the tall ones first. Even corners, because the second sheet is half the size.
    order = sorted(range(len(got)), key=lambda i: -got[i][3].shape[0])
    x = y = shelf = 0
    at = {}
    for i in order:
        h, w = got[i][3].shape
        if x + w > WIDE:
            x, y, shelf = 0, y + shelf + (shelf & 1), 0
        at[i] = (x, y)
        x += w + (w & 1)
        shelf = max(shelf, h)
    print('shelves end at', y + shelf, 'of', HIGH)
    assert y + shelf <= HIGH
    D = np.zeros((HIGH, WIDE, 4), np.float32)
    N = np.zeros((HIGH, WIDE, 4), np.float32)
    D[..., :3] = (.18, .10, .03)
    N[...] = (.5, .5, .6, .8)
    table = []
    for i, (name, c, n, m, rough, through, base, tip) in enumerate(got):
        h, w = m.shape
        X, Y = at[i]
        D[Y:Y + h, X:X + w] = np.dstack([c, m])
        N[Y:Y + h, X:X + w] = np.dstack([n * .5 + .5, rough, through])
        cell = (X + PAD - 2, Y + PAD - 2, X + w - PAD + 2, Y + h - PAD + 2)      # two pixels of air round the leaf
        table.append([name] + [round(v, 5) for v in (cell[0] / WIDE, 1 - cell[3] / HIGH, (cell[2] - cell[0]) / WIDE, (cell[3] - cell[1]) / HIGH)]
                     + [round((cell[2] - cell[0]) / (cell[3] - cell[1]), 3)]
                     + [round((X + base[0] - cell[0]) / (cell[2] - cell[0]), 3), round((cell[3] - Y - base[1]) / (cell[3] - cell[1]), 3)]
                     + [[round(float(v), 3) for v in np.median(c[m > .9], 0)]])
    D[..., :3] = srgb(D[..., :3])
    d8 = Image.fromarray((np.clip(D, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    n8 = Image.fromarray((np.clip(N, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    n8 = Image.merge('RGBA', [b.resize((WIDE // 2, HIGH // 2), Image.BOX) for b in n8.split()])
    d8.save(os.path.join(OUT, 'fall_d.webp'), quality=70, alpha_quality=60, method=6, exact=True)
    n8.save(os.path.join(OUT, 'fall_n.webp'), quality=66, alpha_quality=40, method=6, exact=True)
    print('bytes', [os.path.getsize(os.path.join(OUT, f)) for f in ('fall_d.webp', 'fall_n.webp')])
    print('// name: left, bottom, wide, high on the sheet; its width over its height; foot of the stalk in the cell; its colour (linear)')
    for r in table:
        print('  ' + json.dumps(r) + ',')
    if LOOK:
        d = Image.open(os.path.join(OUT, 'fall_d.webp')).convert('RGBA')
        g = Image.new('RGB', d.size, (110, 120, 130))
        g.paste(d, (0, 0), d)
        g.resize((2048, 880), Image.LANCZOS).save(os.path.join(LOOK, 'sheet_d.png'))
        n = Image.open(os.path.join(OUT, 'fall_n.webp')).convert('RGBA')
        r, gg, b, a = n.split()
        s = Image.new('RGB', (WIDE, HIGH * 2))
        s.paste(Image.merge('RGB', (r, gg, Image.new('L', r.size, 255))).resize((WIDE, HIGH)), (0, 0))
        s.paste(Image.merge('RGB', (b, a, a)).resize((WIDE, HIGH)), (0, HIGH))
        s.save(os.path.join(LOOK, 'sheet_n.png'))
        for d in L:
            box, line = cut(d)[5]
            for kind in ('diff', 'nor_gl'):
                im = crop(f"{d['scan']}_{kind}_8k.jpg", box)
                z = 1000 / max(im.size)
                im = im.resize((int(im.size[0] * z), int(im.size[1] * z)), Image.LANCZOS)
                ox, oy = box[0] - d['at'][0], box[1] - d['at'][1]
                ImageDraw.Draw(im).line([((x - ox) * z, (y - oy) * z) for x, y in line + line[:1]], fill=(0, 255, 255), width=1)
                im.save(os.path.join(LOOK, f"line_{d['n']}_{kind}.jpg"), quality=88)


main()
