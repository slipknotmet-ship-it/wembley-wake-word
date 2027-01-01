"""
The nine grounds for the Studio level, baked again at twice the size.

    python3 -I tools/studio-art/ground.py SCANS SHIPPED OUT [name,name]

SCANS    Poly Haven's 4k .jpg maps: <scan>_diffuse_4k.jpg, _nor_gl_, _arm_, _displacement_
SHIPPED  public/assets/ground, whose colours are met to the last part in a hundred
OUT      one .npz for each ground and a picture of it in the sun to look at; store.py makes the files

It is the bake the phones' pictures came out of, with the same sun, the same
relief and the same colours, because one is put in the other's place while the
game is running. What is new:

SCALE. Three of the phones' grounds lie at a size they never had: the beach is
thirty metres of sea shore seen from the air squeezed into 3.4, the moss fifteen
into 3.2, and the scree one point eight pulled out to 2.8. The first two have to
be other scans. But the shader is told how many metres a tile covers, and that
number must not change with the picture, or the phones' pictures would lie wrong
until ours arrive. So a scan is not stretched to the tile any more, it is SEWN to
it: see quilt(). METRES below is what each scan really shows.

NO REPEATS. A sewn tile holds many pieces of its scan, turned and turned over, so
nothing in it is seen twice in the same way.
"""
import os
import sys
import numpy as np
from PIL import Image

T, SHIPPED, O = sys.argv[1:4]
only = sys.argv[4].split(',') if len(sys.argv) > 4 else None
os.makedirs(O, exist_ok=True)
N = 2048
K = N / 1024                                   # every length below was tuned in texels of the phones' size
SUN = np.array([-0.56, 0.68, 0.47])
SUN /= np.linalg.norm(SUN)
GREY = np.array([.3, .6, .1], np.float32)

# What each scan shows, from side to side.
METRES = {
    'dry_decay_leaves': 2.0, 'rock_ground_02': 3.0, 'asphalt_02': 3.0, 'mud_forest': 2.35, 'gray_rocks': 1.8,
    'ganges_river_pebbles': 2.16, 'mossy_cobblestone': 2.0, 'aerial_beach_01': 30.0, 'sand_03': 2.0,
    'forrest_ground_01': 2.0,
}
# name: scan, metres in a tile (GROUNDS in world/ground.js), relief in metres, how much of the broad height stays,
# how much higher it stands for the shadow, saturation, contrast, tint. As the phones', but for the scans.
TABLE = {
    'forest': ('dry_decay_leaves', 2.3, .085, .45, 1.3, .62, 1.15, (1.0, .97, .78)),
    'mountain': ('rock_ground_02', 3.2, .060, .25, 1.6, 1.0, 1.14, (1.08, 1.0, .90)),
    'beach': ('aerial_beach_01', 3.4, .034, 1.0, 1.5, 1.0, 1.00, (1.12, 1.0, .80)),
    'city': ('asphalt_02', 3.6, .018, .10, 1.6, .80, 1.12, (1.0, 1.0, 1.0)),
    'moss': ('forrest_ground_01', 3.2, .085, 1.0, 1.3, 1.10, 1.10, (1.0, 1.0, 1.0)),
    'mud': ('mud_forest', 2.6, .050, .6, 1.4, .85, 1.05, (1.0, .97, .95)),
    'scree': ('gray_rocks', 2.8, .100, .6, 1.1, 1.0, 1.18, (1.07, 1.0, .92)),
    'shingle': ('ganges_river_pebbles', 2.6, .100, .7, 1.1, 1.0, 1.10, (1.05, 1.0, .93)),
    'setts': ('mossy_cobblestone', 2.3, .045, .55, 1.5, .80, 1.12, (1.0, 1.0, 1.0)),
}
# How deep the shader thinks these are. They were twelve and thirteen centimetres when they showed something larger.
DEEP = {'moss': .120, 'scree': .130}
# The one that may come in with another colour: half of the phones' moss is bare rock, and all of ours grows.
LEAN = {'moss': np.array([.88, 1.08, .88])}
# How the sewn ones are sewn: how much what stands higher wins, and how wide a seam is.
SEWN = {'moss': (.9, .10), 'scree': (1.1, .06)}


def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def scan(n, m, size, mode='RGB'):
    im = Image.open(f'{T}/{n}_{m}_4k.jpg').convert(mode).resize((size, size), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255


def maps(n, size):
    """Colour in light, slope x and y, occlusion, roughness, height: one picture with eight channels."""
    arm = scan(n, 'arm', size)
    nor = scan(n, 'nor_gl', size) * 2 - 1
    return np.dstack([lin(scan(n, 'diffuse', size)), nor[..., :2], arm[..., :2], scan(n, 'displacement', size, 'L')]).astype(np.float32)


def blur(a, s):
    if a.ndim == 3:
        return np.stack([blur(a[..., i], s) for i in range(a.shape[2])], -1)
    fy = np.fft.fftfreq(a.shape[0])[:, None]
    fx = np.fft.rfftfreq(a.shape[1])[None, :]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy)), s=a.shape).astype(np.float32)


def unit(h, lo=1, hi=99):
    a, b = np.percentile(h, [lo, hi])
    return np.clip((h - a) / (b - a), 0, 1).astype(np.float32)


def even(h, r, keep):
    low = blur(h, r)
    return h - low + (low - low.mean()) * keep


def shift(h, dx, dy):
    """The height a little way off, smoothly, round the edges."""
    ix, iy = int(np.floor(dx)), int(np.floor(dy))
    u, v = np.float32(dx - ix), np.float32(dy - iy)
    r = lambda a, b: np.roll(h, (-b, -a), (0, 1))
    return (r(ix, iy) * (1 - u) + r(ix + 1, iy) * u) * (1 - v) + (r(ix, iy + 1) * (1 - u) + r(ix + 1, iy + 1) * u) * v


def sunlit(h, px):
    """Walks towards the sun from every texel; an edge further off gives a softer shadow."""
    d = np.array([SUN[0], SUN[2]])
    k = np.linalg.norm(d)
    d /= k
    slope = SUN[1] / k
    s = np.ones_like(h)
    t = 1.0
    while t < px:
        over = (shift(h, d[0] * t, d[1] * t) - h - t * slope) / (0.20 * t + 0.6 * K)
        s = np.minimum(s, np.clip(0.5 - over, 0, 1))
        t *= 1.15
    return s


def shone(c, nx, ny, s):
    """How light a ground is, all in all, where the sun of the game falls on it."""
    nz = np.sqrt(np.maximum(1 - nx * nx - ny * ny, .01))
    return float(((c @ GREY) * np.clip(nx * SUN[0] + nz * SUN[1] - ny * SUN[2], 0, 1) * s).mean())


def hollow(h):
    o = np.ones_like(h)
    for r in (3 * K, 8 * K, 20 * K):
        o *= np.clip(1 - np.maximum(blur(h, r) - h, 0) / (r * 0.55), 0.15, 1)
    return o


def turned(a, q, over):
    """A piece turned by quarters and turned over, and its slopes with it."""
    if over:
        a = a[:, ::-1].copy()
        a[..., 3] *= -1
    for _ in range(q):
        a = np.rot90(a).copy()
        a[..., 3], a[..., 4] = -a[..., 4], a[..., 3].copy()
    return a


def quilt(src, size, cells, seed, win, seam, keep, turns=(0, 1, 2, 3)):
    """
    A tile of any size out of a scan that is smaller or larger than it. Pieces of it, each
    from another corner and turned, lie over each other like drifts of the same stuff, and
    where two meet whatever stands higher wins, so that no stone or leaf is ever cut in half.
    """
    rng = np.random.default_rng(seed)
    src = src.copy()
    S = src.shape[0]
    src[..., 7] = unit(even(src[..., 7], 40 * K, keep))
    # Lightness that changes across the scan would show every piece as a patch.
    l = src[..., :3] @ GREY
    slow = blur(l, S / 9)
    src[..., :3] *= (slow.mean() / np.maximum(slow, 1e-4))[..., None] ** .8
    C = size / cells
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    jobs = []
    for j in range(cells):
        for i in range(cells):
            jobs.append(((i + .5 + rng.uniform(-.22, .22)) * C, (j + .5 + rng.uniform(-.22, .22)) * C, int(rng.choice(turns)), bool(rng.integers(2)), int(rng.integers(S)), int(rng.integers(S))))
    wob = [blur(rng.normal(0, 1, (size, size)).astype(np.float32), C / 9) for _ in range(2)]
    wob = [w / w.std() * C * .07 for w in wob]
    jobs.sort(key=lambda p: p[2:4])              # one way round at a time: eight would be a gigabyte
    held = {}

    def face(q, o):
        if (q, o) not in held:
            held.clear()
            held[q, o] = turned(src, q, o)
        return held[q, o]

    def rank(p):
        cx, cy, q, o, ox, oy = p
        dx = (x + wob[0] - cx + size / 2) % size - size / 2
        dy = (y + wob[1] - cy + size / 2) % size - size / 2
        d = np.sqrt(dx * dx + dy * dy) / C
        return 1 - d

    def piece(p):
        cx, cy, q, o, ox, oy = p
        f = face(q, o)
        iy = ((np.arange(size) - int(cy) + size // 2) % size - size // 2 + oy) % S
        ix = ((np.arange(size) - int(cx) + size // 2) % size - size // 2 + ox) % S
        return f, iy, ix

    best = np.full((size, size), -9, np.float32)
    for p in jobs:
        f, iy, ix = piece(p)
        best = np.maximum(best, rank(p) * 1.6 + f[..., 7][iy][:, ix] * win)
    out = np.zeros((size, size, src.shape[2]), np.float32)
    tot = np.zeros((size, size), np.float32)
    for p in jobs:
        f, iy, ix = piece(p)
        v = rank(p) * 1.6 + f[..., 7][iy][:, ix] * win
        w = np.clip(1 - (best - v) / seam, 0, 1)
        w = w * w * (3 - 2 * w)
        yy, xx = np.nonzero(w > 0)
        g = w[yy, xx][:, None]
        out[yy, xx] += f[iy[yy], ix[xx]] * g
        tot[yy, xx] += g[:, 0]
    return out / tot[..., None]


def clouds(size, n, seed):
    """A slow noise that comes round: n waves to a side, 0..1."""
    rng = np.random.default_rng(seed)
    return unit(blur(rng.normal(0, 1, (size, size)).astype(np.float32), size / n / 3.2), 3, 97)


def beach(tile):
    """
    The phones' own beach and the sand it is made of. Its ripples are a picture from the
    air, with every ridge a metre from the next, laid a hand apart; that is the distance
    they have on a real beach, only there is no sand in them. So the grain of a scan of dry
    sand, in its real size, is put into the colour, the height and the slopes.
    """
    out = maps('aerial_beach_01', N)
    # Ridges a metre from each other are cut by the wind. These are a hand apart, and sand that
    # fine runs: no sharp edge stays. And they are not everywhere, or the beach is baked clay:
    # where somebody has walked or the wind has dropped some more there is next to nothing of them.
    there = clouds(N, 6, 31)[..., None]
    there = .26 + .50 * there * there * (3 - 2 * there)
    light = (out[..., :3] @ GREY)[..., None]
    out[..., :3] *= blur(light, 60 * K) * (blur(light, 2.6 * K) / blur(light, 60 * K)) ** there / light
    out[..., 3:5] = blur(out[..., 3:5], 2.6 * K) * there
    out[..., 5:6] = blur(out[..., 5:6], 2.6 * K) ** there
    out[..., 7:8] = blur(out[..., 7:8] - blur(out[..., 7:8], 60 * K), 2.6 * K) * there
    # Sand that lies in waves itself is turned by halves only: waves across waves look like cloth.
    a = quilt(maps('sand_03', round(METRES['sand_03'] / tile * N)), N, 4, 11, .5, .5, .8, (0, 2))
    light = a[..., :3] @ GREY
    out[..., :3] *= np.clip(light / blur(light, 5 * K), .4, 2.2)[..., None] ** 1.1
    out[..., 3:5] += a[..., 3:5] - blur(a[..., 3:5], 5 * K)
    grain = a[..., 7] - blur(a[..., 7], 7 * K)
    lumps = blur(a[..., 7], 7 * K) - blur(a[..., 7], 60 * K)
    out[..., 7] = out[..., 7] + lumps * .42 + grain * .24
    return out


def cushions(a):
    """
    Moss grows in cushions, a hand across, each in a green of its own, and between them it
    is dark and brown with old leaves. Seen from where you run, that is all there is of it:
    without the gaps and the two greens it was a lawn.
    """
    rng = np.random.default_rng(8)
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    wob = [blur(rng.normal(0, 1, (N, N)).astype(np.float32), 9 * K) for _ in range(2)]
    x, y = (q + w / w.std() * 12 * K for q, w in zip((x, y), wob))
    top = np.zeros((N, N), np.float32)
    kind = np.zeros((N, N), np.float32)
    n = 17
    for j in range(n):
        for i in range(n):
            if rng.random() < .10:
                continue
            r = N / n * rng.uniform(.45, 1.0)
            dx = (x - (i + rng.uniform(0, 1)) * N / n + N / 2) % N - N / 2
            dy = (y - (j + rng.uniform(0, 1)) * N / n + N / 2) % N - N / 2
            t = np.sqrt(np.clip(1 - (dx * dx + dy * dy) / (r * r), 0, 1)) * rng.uniform(.6, 1)
            kind = np.where(t > top, rng.uniform(0, 1), kind)
            top = np.maximum(top, t)
    top = .5 * blur(top, 4 * K) + .5 * blur(top, 9 * K)
    kind = blur(kind, 6 * K)[..., None]
    k = np.clip((top - .16) * 1.7, 0, 1)
    c = a[..., :3]
    l = c @ GREY
    # What is green already is moss, and it grows over most of what is not. But what lies on
    # it, a pale twig or a leaf, lies on it: that is where the picture is much lighter than round it.
    green = np.clip((c[..., 1] - c[..., 0]) / np.maximum(l, 1e-4) * 3 + .35, 0, 1)
    lies = np.clip(l / blur(l, 10 * K) - 1.25, 0, .5) * 2
    on = (k * blur(np.maximum(green, .60) * (1 - lies), .8))[..., None]
    deep, pale = np.array([.60, 1.20, .30], np.float32), np.array([.92, 1.10, .28], np.float32)
    c = c * (1 - on) + l[..., None] * (deep * (1 - kind) + pale * kind) * (.86 + .28 * kind) * on
    a[..., :3] = c * (.46 + .66 * k)[..., None]
    a[..., 7] = a[..., 7] * .42 + top * .58
    a[..., 5] *= .45 + .55 * np.clip(top * 1.5, 0, 1)
    return a


def bake(name):
    src, tile, relief, keep, ex, sat, gam, tint = TABLE[name]
    if name == 'beach':
        a = beach(tile)
    elif name in SEWN:
        a = quilt(maps(src, round(METRES[src] / tile * N)), N, 4, 21 + len(name), *SEWN[name], keep)
        if name == 'moss':
            a = cushions(a)
    else:
        a = maps(src, N)
    c, nx, ny, ao, rough, h = a[..., :3], a[..., 3], a[..., 4], a[..., 5], a[..., 6], a[..., 7]
    h = unit(even(h, 40 * K, keep))
    if name in ('mountain', 'forest', 'city', 'mud'):      # their height maps are smooth where the picture is not: put the grit back
        l = c @ GREY
        g = l - blur(l, 6 * K)
        g = (g + blur(g, .8)) / 2                          # half the height for the half as wide: as steep as theirs, and no steeper
        g /= g.std() * 6
        h = unit(h + g * (.05 if name == 'city' else .16))
    px = relief / tile * N                                 # the relief in texels
    sky = hollow(h * px * ex) * ao ** 1.2
    l = (c @ GREY)[..., None]
    c = np.maximum(l + (c - l) * sat, 0) * np.array(tint, np.float32)
    mean = c.mean()
    c = mean * (c / mean) ** gam
    c = c * (.35 + .65 * np.clip(sky, 0, 1))[..., None]
    # As light and as warm as what it takes the place of, channel by channel.
    was = lin(np.asarray(Image.open(f'{SHIPPED}/{name}_diff.webp').convert('RGB'), np.float32) / 255)
    want = was.mean((0, 1)) * LEAN.get(name, 1.0)
    want *= (was.mean((0, 1)) @ GREY) / (want @ GREY)
    c *= want / c.mean((0, 1))
    dx = blur((np.roll(h, 1, 1) - np.roll(h, -1, 1)) * px * .5, .7)
    dy = blur((np.roll(h, -1, 0) - np.roll(h, 1, 0)) * px * .5, .7)
    nx = np.clip(nx * .85 + dx * .45, -.94, .94)
    ny = np.clip(ny * .85 + dy * .45, -.94, .94)
    k = np.minimum(1, .93 / np.maximum(np.sqrt(nx * nx + ny * ny), 1e-6))
    nx, ny = nx * k, ny * k
    # The finest octave is calmed here as well, by the same number of texels: that is half as many millimetres.
    c = np.dstack([blur(c[..., i], .5) for i in range(3)])
    nx, ny = blur(nx, .5) * 1.04, blur(ny, .5) * 1.04
    # Finer stones throw more shadows and lean more ways, and the whole place would darken as
    # they came in. So the stones stand as high, for the shadow, as leaves as much of the
    # ground in the sun as before: that is what is seen of it far off. And the slopes are as
    # steep as makes it as light as before near by.
    old = np.asarray(Image.open(f'{SHIPPED}/{name}_nor.webp').convert('RGBA'), np.float32) / 255
    sun0 = np.clip((old[..., 3] - .4) / .6, 0, 1)
    want = shone(was, old[..., 0] * 2 - 1, old[..., 1] * 2 - 1, sun0)

    def nearest(f, lo, hi, goal, n):
        """f falls as its number rises: the number at which it is nearest the goal."""
        for _ in range(n):
            m = (lo * hi) ** .5
            if f(m) > goal:
                lo = m
            else:
                hi = m
        return m
    shade = lambda e: np.clip(blur(sunlit(h * px * e, 90 * K), .5), 0, 1)
    # Except for sand: with as many shadows as the phones' its soft ridges would stand like walls.
    ex = nearest(lambda e: shade(e).mean(), ex * .25, ex * (.8 if name == 'beach' else 1.4), sun0.mean(), 5)
    s = shade(ex)
    p = nearest(lambda e: (s ** e).mean(), .5, 1.2 if name == 'beach' else 2.0, sun0.mean(), 12)
    s = s ** p
    q = nearest(lambda e: shone(c, nx * e, ny * e, s), .7, 1.05 if name == 'beach' else 1.3, want, 12)
    nx, ny = nx * q, ny * q
    c *= np.clip(want / shone(c, nx, ny, s), .94, 1.06)    # and what is still missing, if anything, in the colour
    a8 = lambda v: np.clip(np.round(v * 255), 0, 255).astype(np.uint8)
    np.savez(f'{O}/{name}.npz', c=a8(srgb(np.clip(c, 0, 1))), n=np.dstack([a8(nx * .5 + .5), a8(ny * .5 + .5), a8(np.clip(rough, .12, 1))]), h=a8(.5 + .5 * (.5 + (h - .5) * relief / DEEP.get(name, relief))), s=a8(.4 + .6 * s))
    l = c @ GREY
    print(name, f'px {px:.0f} light {l.mean():.3f} was {(was @ GREY).mean():.3f} spread {l.std():.3f} was {(was @ GREY).std():.3f} sun {s.mean():.2f} was {sun0.mean():.2f} (as if {ex:.2f} high, to the {p:.2f}, slopes by {q:.2f}) lit {shone(c, nx, ny, s):.4f} was {want:.4f} sky {sky.mean():.2f} rough {rough.mean():.2f} slope {nx.std():.2f} height {h.mean():.2f}', flush=True)
    nz = np.sqrt(np.maximum(1 - nx * nx - ny * ny, .01))
    lit = np.clip(nx * SUN[0] + nz * SUN[1] - ny * SUN[2], 0, 1) * s
    img = srgb(np.clip(c * (lit[..., None] * np.array([3.2, 3.0, 2.7]) * .9 + np.array([.45, .5, .6])), 0, 1))
    Image.fromarray(a8(img)).save(f'{O}/lit_{name}.jpg', quality=92)


for name in TABLE:
    if not only or name in only:
        bake(name)
