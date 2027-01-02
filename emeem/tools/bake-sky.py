#!/usr/bin/env python3
"""
tools/bake-sky.py - the town beyond the town, second half: haze, clouds, files.

  python3 -I tools/bake-sky.py LAYERS SKIES [LARGE]

LAYERS is what tools/bake-sky.mjs left behind: my own houses a few hundred metres
off, in four sheets. SKIES holds two skies without any ground from Poly Haven
(CC0): kloofendal_overcast_puresky_4k.hdr for the day and
belfast_sunset_puresky_4k.hdr for dusk and night.

Writes public/assets/sky/{city,dusk}_{front,pano,light}.webp and what sky.json
says about the colour of the horizon. What sky.json says about the LIGHT stays as
it was, and the small light map keeps its brightness: the town behind has changed,
not the weather.

With LARGE, a directory, nothing of that is written but LARGE/{city,dusk}.png: the sharp
front of the same sky for the Studio level, 3413 x 1274, out of layers taken with
SIZE=1500. tools/studio-art/store.py makes the file of it that the game loads.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'assets', 'sky')
LAYERS, SKIES = sys.argv[1:3]
LARGE = sys.argv[3] if len(sys.argv) > 3 else None
AZ, EL0, EL1 = 150, -8, 48            # what the sharp picture covers; engine/atmosphere.js
PITCH, FOV, SIZE = np.radians(11.25), np.radians(32), 1500 if LARGE else 900

# How much of each sheet the air takes, from the nearest to the farthest; and at the foot of it.
AIR = {'towers': (0.70, 0.95), 'town': (0.44, 0.82), 'hill': (0.40, 0.80), 'roofs': (0.16, 0.66)}
SKY = {
    # file, turn in degrees, brightness of the sky's middle value before the film, how much of its own colour
    'city': dict(time='day', hdr='kloofendal_overcast_puresky_4k.hdr', turn=-60, mid=0.52, sat=0.85, lamp=1.0, glow=9),
    'dusk': dict(time='dusk', hdr='belfast_sunset_puresky_4k.hdr', turn=118, mid=0.17, sat=1.35, lamp=1.25, glow=0.42),
}


def hdr(path):
    """Radiance, run length coded; nothing else is asked for."""
    b = open(path, 'rb').read()
    i = b.index(b'\n\n') + 2
    j = b.index(b'\n', i)
    _, h, _, w = b[i:j].split()
    h, w = int(h), int(w)
    a = np.frombuffer(b, np.uint8, offset=j + 1)
    out = np.zeros((h, 4, w), np.uint8)
    p = 0
    for y in range(h):
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(a[p]); p += 1
                if n > 128:
                    out[y, c, x:x + n - 128] = a[p]; p += 1; x += n - 128
                else:
                    out[y, c, x:x + n] = a[p:p + n]; p += n; x += n
    e = out[:, 3].astype(np.float32)
    return out[:, :3].transpose(0, 2, 1).astype(np.float32) * np.where(e > 0, np.exp2(e - 136), 0)[..., None]


def film(x):
    """three's ACES and sRGB, 0..1: the sky is drawn without either."""
    x = x / 0.6
    m = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]], np.float32)
    n = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]], np.float32)
    v = x @ m.T
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)
    v = np.clip(v @ n.T, 0, 1)
    return np.where(v < 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


def read(img, x, y):
    """Bilinear, round the back."""
    h, w = img.shape[:2]
    x = x - 0.5
    y = np.clip(y - 0.5, 0, h - 1.001)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    f, g = (x - i)[..., None].astype(np.float32), (y - j)[..., None].astype(np.float32)
    a, b = i % w, (i + 1) % w
    return (img[j, a] * (1 - f) + img[j, b] * f) * (1 - g) + (img[j + 1, a] * (1 - f) + img[j + 1, b] * f) * g


def halve(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4


class Town:
    def __init__(self, time):
        views = [a for a in range(0, 360, 30) if not LARGE or a <= 90 or a >= 270]
        self.at = np.full(12, 0)
        self.at[[a // 30 for a in views]] = np.arange(len(views))
        self.v = {s: np.stack([np.asarray(Image.open(f'{LAYERS}/{time}_{s}_{a}.png').convert('RGBA')) for a in views]) for s in AIR}

    def sheet(self, name, az, el):
        """Colour and whether there is something, for directions in radians."""
        k = np.round(az / np.radians(30)).astype(int)
        d = az - k * np.radians(30)
        x, y, z = np.sin(d) * np.cos(el), np.sin(el), np.cos(d) * np.cos(el)
        up, on = y * np.cos(PITCH) - z * np.sin(PITCH), y * np.sin(PITCH) + z * np.cos(PITCH)
        t = np.tan(FOV / 2)
        px, py = ((x / on / t) * 0.5 + 0.5) * SIZE, (0.5 - (up / on / t) * 0.5) * SIZE
        ok = (on > 0) & (px >= 0) & (px < SIZE) & (py >= 0) & (py < SIZE)
        i, j = np.clip(px, 0, SIZE - 1).astype(int), np.clip(py, 0, SIZE - 1).astype(int)
        out = self.v[name][self.at[k % 12], j, i].astype(np.float32) / 255
        out[~ok] = 0
        return out[..., :3], out[..., 3]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def paint(sky, town, o, w, h, az0, az1, el0, el1, haze):
    """A picture of these angles, twice as fine as asked for and then halved."""
    W, H = w * 2, h * 2
    az = np.radians(az0 + (az1 - az0) * (np.arange(W) + 0.5) / W)
    el = np.radians(el1 - (el1 - el0) * (np.arange(H) + 0.5) / H)
    A, E = np.meshgrid(az, el)
    sh, sw = sky.shape[:2]
    c = read(sky, (np.degrees(A) / 360 + 0.5 + o['turn'] / 360) * sw, (0.5 - np.maximum(np.degrees(E), 0.4) / 180) * sh)
    low = np.degrees(E)[..., None]
    # Haze has the colour of the sky low down on that side.
    t = (np.degrees(A[:1]) / 360 + 0.5) * len(haze) - 0.5
    i = np.floor(t).astype(int)
    f = (t - i)[..., None].astype(np.float32)
    haze = haze[i % len(haze)] * (1 - f) + haze[(i + 1) % len(haze)] * f
    # The air is thickest at the horizon, whatever is in front of it.
    c = c + (haze - c) * (0.62 * (1 - smooth(0, 13, low)))
    for name, (far, foot) in AIR.items():
        p, on = town.sheet(name, A, E)
        # Below the first roof there is no more sky: streets and yards, all in haze.
        solid = np.maximum.accumulate(on, axis=0)
        # Lit windows carry through haze that swallows the wall round them.
        lamp = smooth(0.50, 0.85, p.max(-1)) * smooth(0.10, 0.3, p[..., 0] - p[..., 2]) if o['lamp'] > 1 else 0
        k = far + (foot - far) * (1 - smooth(0.0, 5.0, low[..., 0]))
        k = np.clip(k - 0.35 * lamp, 0, 1)[..., None]
        p = np.where(on[..., None] > 0, p + (haze - p) * k, haze * 0.97 + 0 * p)
        c = np.where(solid[..., None] > 0, p, c)
    c = np.where(low < 0, haze + 0 * c, c)
    return halve(c)


info = json.load(open(f'{OUT}/sky.json'))
for name, o in SKY.items():
    print(name, flush=True)
    raw = hdr(f"{SKIES}/{o['hdr']}")
    half = raw[:raw.shape[0] // 2]
    mid = float(np.median(half))
    lum = raw @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lit = np.maximum(lum[..., None] + (raw - lum[..., None]) * o['sat'], 0) * (o['mid'] / mid)
    # A sun that has just gone down may glow, not blind: what is brighter than `glow` is held back.
    hold = np.maximum(lum * (o['mid'] / mid) / o['glow'], 1e-6)[..., None]
    sky = film(lit * np.where(hold > 0.5, (0.5 + np.tanh(np.maximum(hold - 0.5, 0) * 1.1) / 2.2) / np.maximum(hold, 0.5), 1))
    # How the sky looks low down, direction by direction, and blurred: 45 degrees to either side.
    n, m = sky.shape[:2]
    band = np.roll(sky[int(n * 0.44):int(n * 0.49)].mean(0), -int(round(o['turn'] / 360 * m)), 0).reshape(-1, 32, 3).mean(1)
    t = np.arange(len(band))
    w = np.exp(-(((t[:, None] - t[None] + len(t) / 2) % len(t) - len(t) / 2) / (len(t) / 14)) ** 2)
    haze = ((w @ band) / w.sum(1)[:, None]).astype(np.float32)
    town = Town(o['time'])
    if LARGE:
        # In strips of the sky, one after the other: whole it wants more memory than it is worth.
        del raw, half, lum, lit, hold
        w, n = 3413, 8
        cut = [w * i // n for i in range(n + 1)]
        big = [paint(sky, town, o, b - a, 1274, AZ * (a / w - 0.5), AZ * (b / w - 0.5), EL0, EL1, haze) for a, b in zip(cut, cut[1:])]
        Image.fromarray((np.clip(np.concatenate(big, 1), 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{LARGE}/{name}.png')
        continue
    front = paint(sky, town, o, 2048, 768, -AZ / 2, AZ / 2, EL0, EL1, haze)
    pano = paint(sky, town, o, 1024, 512, -180, 180, -90, 90, haze)
    for what, a, q in (('front', front, 84), ('pano', pano, 84)):
        Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}_{what}.webp', quality=q, method=6)
    horizon = pano[int(512 * 0.47):int(512 * 0.495)].mean((0, 1))
    info['skies'][name]['horizon'] = [int(round(float(v) * 255)) for v in horizon]
    info['skies'][name]['src'] = o['hdr'].split('_puresky')[0] + '_puresky'

    # The light: the new sky as bright as the old one was, over the old ground.
    path = f'{OUT}/{name}_light.webp'
    old = np.exp2((np.asarray(Image.open(os.environ.get('OLD', OUT) + f'/{name}_light.webp').convert('RGB')).astype(np.float32) / 255 - 0.5) * 16)
    h, w = old.shape[:2]
    az, el = np.meshgrid((np.arange(w) + 0.5) / w, (0.5 - (np.arange(h) + 0.5) / h) * 180)
    k = raw.shape[1] // w
    small = raw[:h * k, :w * k].reshape(h, k, w, k, 3).mean((1, 3))
    new = read(small, (az + o['turn'] / 360) * w, (0.5 - np.maximum(el, 0.4) / 180) * h)
    cos = (np.cos(np.radians(el)) * (el > 0))[..., None]
    new = new * ((old * cos).sum((0, 1)) / (new * cos).sum((0, 1)))
    # What stands on the horizon takes light away: as dark against this sky as it is in the picture.
    dark = np.asarray(Image.fromarray((np.clip(pano, 0, 1) * 255).astype(np.uint8)).resize((w, h), Image.BOX)).astype(np.float32) / 255
    clear = film(np.maximum(new / max(1e-6, float(np.median(new[:h // 2]))) * o['mid'], 0))
    f = np.clip((dark / np.maximum(clear, 0.05)) ** 2.2, 0.05, 1)
    new = np.where((el < 16)[..., None], new * f, new)
    new = np.where((el > 0)[..., None], new, old)
    new = new * ((old * np.cos(np.radians(el))[..., None]).sum() / (new * np.cos(np.radians(el))[..., None]).sum())
    Image.fromarray(np.clip((np.log2(np.maximum(new, 1e-6)) / 16 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)).save(path, quality=90, method=6)
    print('  horizon', info['skies'][name]['horizon'], {w: os.path.getsize(f'{OUT}/{name}_{w}.webp') for w in ('front', 'pano', 'light')}, flush=True)
if not LARGE:
    json.dump(info, open(f'{OUT}/sky.json', 'w'), separators=(',', ':'))
