"""Builds the cloud maps of the giant planets, one for each year the Hubble telescope mapped them, and sharper maps of Venus and Mercury.

  python scripts/build-giants.py <folder with the originals> [jupiter saturn uranus neptune venus mercury]

Needs numpy, scipy and Pillow. The originals:
  opal/<planet>-<year><a|b|c>.tif  colour maps (_f…-f…-f…_v1_globalmap.tif) from https://archive.stsci.edu/hlsp/opal (doi 10.17909/T9G593, CC BY 4.0)
  jtps/<epoch>-<filter>.tif        1995a, 1995b and 1996a in single colours from https://archive.stsci.edu/prepds/jtps (doi 10.17909/t9-cfke-ps60)
  voyager.jpg                      https://images-assets.nasa.gov/image/PIA01492/PIA01492~orig.jpg
  venus.tif                        https://planetarymaps.usgs.gov/mosaic/Venus_Magellan_C3-MDIR_Colorized_Global_Mosaic_4641m.tif
  Mercury_MESSENGER_MDIS_Basemap_MD3Color_Mosaic_Global_665m.tif and Mercury_Messenger_USGS_DEM_Global_665m_v2.tif from the same place
Jupiter's polar caps, which Hubble sees too much from the side, come from public/textures/jupiter-hi.jpg (Cassini).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, gaussian_filter1d, map_coordinates

Image.MAX_IMAGE_PIXELS = None
SRC, OUT = Path(sys.argv[1]), Path('public/textures')
WANTED = sys.argv[2:] or ['jupiter', 'saturn', 'uranus', 'neptune', 'venus', 'mercury']


def load(path):
    im = Image.open(path)
    return np.asarray(im.convert('L' if im.mode == 'L' else 'RGB')).astype(np.float32)


def save(a, name, width=None, quality=82):
    im = Image.fromarray(np.clip(a + 0.5, 0, 255).astype(np.uint8))
    if width and im.width != width:
        im = im.resize((width, width // 2), Image.LANCZOS)
    im.save(OUT / name, quality=quality, optimize=True, progressive=True)
    print(name, im.size, (OUT / name).stat().st_size // 1000, 'KB', flush=True)


def turned(a):
    """Hubble's maps run from 360 to 0 degrees west. The globe wants 0 in the middle."""
    return np.roll(a, a.shape[1] // 2, axis=1)


def latitudes(a):
    return 90 - (np.arange(a.shape[0]) + 0.5) * 180 / a.shape[0]


def seen(a, margin):
    """Where the planet was in view, from 0 to 1, leaving out the ragged edge."""
    empty = a.min(2) < 6
    empty = binary_dilation(empty, iterations=2) & ~np.zeros_like(empty)
    wide = np.concatenate([empty] * 3, axis=1)
    away = distance_transform_edt(~wide)[:, a.shape[1]:2 * a.shape[1]]
    return np.clip((away - margin) / margin, 0, 1).astype(np.float32)


def crisp(a, much, radius):
    return a + much * (a - np.stack([gaussian_filter(a[..., c], radius, mode=('nearest', 'wrap')) for c in range(3)], 2))


def jupiter():
    cassini = np.asarray(Image.open(OUT / 'jupiter-hi.jpg').convert('RGB')).astype(np.float32)
    lat = latitudes(cassini)
    middle, area = np.abs(lat) < 60, np.cos(np.radians(lat))[:, None, None]

    def level(a):
        w = area[middle] / area[middle].mean()
        mean = (a[middle] * w).mean((0, 1))
        return mean, np.sqrt((((a[middle] - mean) ** 2) * w).mean((0, 1)))

    mean, spread = level(cassini)
    single = lambda epoch, names: np.stack([load(SRC / f'jtps/{epoch}-{n}.tif') if isinstance(n, str) else sum(load(SRC / f'jtps/{epoch}-{m}.tif') for m in n) / 2 for n in names], 2)
    maps = {'1995': lambda: single('1995a', ['f673n', 'f555w', 'f410m']), '1996': lambda: single('1996a', ['f673n', ('f673n', 'f410m'), 'f410m'])}
    # Where one of the two turns has a moon's shadow or a gap, the other is used.
    cassini_small = Image.fromarray(cassini.astype(np.uint8)).resize((1440, 720), Image.LANCZOS)
    save(np.asarray(cassini_small).astype(np.float32), 'jupiter.jpg', quality=86)
    for take in '2015a 2016a 2017b 2018a 2019b 2020a 2021b 2022b 2024a 2024c 2025a'.split():
        maps[take.rstrip('a') if take != '2024c' else '2024c'] = lambda take=take: load(SRC / f'opal/jupiter-{take}.tif')
    for name, get in maps.items():
        a = turned(get())
        m, s = level(a)
        # The same white and the same contrast every year, so that what is left is what the planet did.
        a = (a - m) / s * spread + mean
        keep = seen(turned(get()), 20) * np.clip((70 - np.abs(lat)) / 10, 0, 1)[:, None]
        # The caps take on the brightness this map has where they meet it.
        for side in (lat > 0, lat <= 0):
            ring = side & (np.abs(np.abs(lat) - 62) < 4)
            cap = side & (np.abs(lat) > 58)
            a[cap] = a[cap] * keep[cap][..., None] + (cassini[cap] + (a[ring].mean((0, 1)) - cassini[ring].mean((0, 1))) * np.clip((90 - np.abs(lat[cap])) / 28, 0, 1)[:, None, None]) * (1 - keep[cap][..., None])
        save(crisp(a, 0.35, 1.6), f'jupiter-{name.rstrip("b")}.jpg', quality=80)


def painted(rows, storms):
    """A map from a colour for each latitude and the clouds on it: above 0 whiter, below 0 darker."""
    base, up, down = rows[:, None], np.clip(storms, 0, 1)[..., None], np.clip(-storms, 0, 0.6)[..., None]
    return (base + (np.array([244, 247, 250], np.float32) - base) * up) * (1 - down)


def saturn():
    names = '2018a 2019a 2020a 2021b 2022b 2023b 2024b 2025b 2026b'.split()
    raw = [turned(load(SRC / f'opal/saturn-{n}.tif')) for n in names]
    lat = latitudes(raw[0])
    masks = [seen(a, 14) for a in raw]
    # Natural colours, from Cassini's portraits: pale gold, greyer towards the poles.
    gold = np.array([221, 201, 162], np.float32)
    even = []
    for a, k in zip(raw, masks):
        w = k * np.cos(np.radians(lat))[:, None]
        even.append(a / ((a * w[..., None]).sum((0, 1)) / w.sum()))
    count = sum(k.sum(1) for k in masks)
    row = sum((a * k[..., None]).sum(1) for a, k in zip(even, masks)) / np.maximum(count, 1)[:, None]
    good = np.flatnonzero(count > 200)
    row = np.stack([np.interp(np.arange(len(row)), good, row[good, c]) for c in range(3)], 1)
    grey = row.mean(1, keepdims=True)
    row = (grey ** 0.75) * (row / grey) ** 0.45 * gold
    # The bands stay much the same, so there is one map. The white specks near the north pole are the storms of June 2018.
    light, k = even[0].mean(2), masks[0]
    rest = (light - (light * k).sum(1, keepdims=True) / np.maximum(k.sum(1, keepdims=True), 1)) * k * (np.abs(lat - 62) < 14)[:, None]
    rest -= gaussian_filter1d(rest, 60, axis=1, mode='wrap')
    save(painted(row, np.clip(rest * 2.4, -0.1, 0.6)), 'saturn.jpg', quality=88)


def ice(planet, names, colour, contrast, storms):
    raw = [turned(load(SRC / f'opal/{planet}-{n}.tif')) for n in names]
    lat, colour = latitudes(raw[0]), np.array(colour, np.float32)
    for n, a in zip(names, raw):
        k = seen(a, 30)
        # Red light shows the clouds best. Blue and green only show the air above them.
        red = a[..., 0]
        w = k * (np.cos(np.radians(lat)) * (np.abs(lat) < 45))[:, None]
        red = red / np.median(red[w > 0.3])
        good = np.flatnonzero((k > 0.9).sum(1) > k.shape[1] * 0.5)
        own = np.array([np.median(red[y][k[y] > 0.9]) for y in good])
        # No sunlight reaches the far side for years, so it takes the shade of the last strip in view.
        own = gaussian_filter1d(np.interp(np.arange(len(lat)), good, own), 3) - 1
        rest = (red - 1 - own[:, None]) * k
        wide = gaussian_filter1d(gaussian_filter1d(np.minimum(rest, 0.05), 50, axis=1, mode='wrap'), 8, axis=0)
        rest = gaussian_filter(rest - wide, 0.8, mode=('nearest', 'wrap'))
        rest = np.sign(rest) * np.maximum(np.abs(rest) - 0.03, 0)
        rows = painted(np.repeat(colour[None], len(lat), 0), np.clip(own * contrast, -0.06, 0.75)[:, None])[:, 0]
        save(painted(rows, np.clip(rest * storms, 0, 0.85)), f'{planet}-{n[:4]}.jpg', width=1440, quality=88)


# Where Neptune is in that portrait: middle and radius in pixels, lean, and the latitude facing the camera. Fitted to its edge, its bands and the Great Dark Spot at 20 degrees south.
VIEW = (1078, 1120, 954, -4, -27)


def unwrapped(a, cx, cy, r, tilt, below, size=(1024, 2048)):
    tilt, below = np.radians(tilt), np.radians(below)
    lat = np.radians(90 - (np.arange(size[0]) + 0.5) * 180 / size[0])[:, None]
    lon = np.radians((np.arange(size[1]) + 0.5) * 360 / size[1] - 180)[None]
    x, y = np.cos(lat) * np.sin(lon), np.sin(lat) * np.cos(below) - np.cos(lat) * np.cos(lon) * np.sin(below)
    facing = np.sin(lat) * np.sin(below) + np.cos(lat) * np.cos(lon) * np.cos(below)
    dx, dy = x * np.cos(tilt) - y * np.sin(tilt), y * np.cos(tilt) + x * np.sin(tilt)
    disc = map_coordinates(a, [cy - r * dy, cx + r * dx], order=1, mode='nearest')
    use = (facing > 0.3) & (disc > 24)
    # A smooth surface fitted to the whole disc is the shading. What differs from it is cloud.
    terms = lambda u, v: np.stack([u ** i * v ** j for i in range(6) for j in range(6 - i)], -1)
    some = np.flatnonzero(use.ravel())[::37]
    fit, *_ = np.linalg.lstsq(terms(dx.ravel()[some], dy.ravel()[some]), np.log(disc.ravel()[some]), rcond=None)
    smooth = np.exp(np.clip(terms(dx, dy) @ fit, 0, 6))
    keep = np.clip((facing - 0.32) / 0.25, 0, 1) * np.clip((smooth - 26) / 26, 0, 1)
    return np.where(use, disc / smooth - 1, 0) * keep, keep.astype(np.float32)


def neptune():
    colour = [112, 164, 220]
    ice('neptune', '2015a 2016b 2017a 2018c 2019a 2020b 2021a 2023b 2025c 2026b'.split(), colour, 0.35, 1.5)
    # 1989: Voyager 2's portrait, wrapped back onto the globe. It shows one side, and only that side has clouds here.
    im = Image.open(SRC / 'voyager.jpg').convert('RGB')
    a = gaussian_filter(np.asarray(im).astype(np.float32).mean(2), 1.2)
    detail, keep = unwrapped(a, *VIEW)
    own = gaussian_filter1d((detail * keep).sum(1) / np.maximum(keep.sum(1), 1), 5) * np.clip(keep.sum(1) / 200, 0, 1)
    rows = painted(np.repeat(np.array(colour, np.float32)[None], 1024, 0), np.clip(own, -0.3, 0.4)[:, None])[:, 0]
    save(painted(rows, np.clip((detail - own[:, None]) * keep * 1.4, -0.38, 0.9)), 'neptune.jpg', quality=88)


def uranus():
    ice('uranus', '2014b 2015b 2016b 2017a 2018a 2019a 2020b 2021b 2022b 2023b 2024b 2025b 2026b'.split(), [142, 192, 202], 0.7, 1.2)


def venus():
    a = load(SRC / 'venus.tif')
    for width, name in ((4096, 'venus-hi.jpg'), (2048, 'venus.jpg')):
        save(a, name, width, 80 if width > 3000 else 84)


def mercury():
    a = Image.open(SRC / 'Mercury_MESSENGER_MDIS_Basemap_MD3Color_Mosaic_Global_665m.tif').convert('RGB')
    a = np.asarray(a.resize((4096, 2048), Image.BOX)).astype(np.float32)
    lat = latitudes(a)
    # The mosaic is empty in places at the poles, and its colours are stretched. Eyes would see a brownish grey.
    gone = binary_dilation(a.mean(2) < 9, iterations=3) & (np.abs(lat) > 70)[:, None]
    near = distance_transform_edt(gone, return_distances=False, return_indices=True)
    filled = a[near[0], near[1]]
    a = np.where(gone[..., None], np.stack([gaussian_filter(filled[..., c], (4, 60), mode=('nearest', 'wrap')) for c in range(3)], 2), a)
    grey = a.mean(2, keepdims=True)
    a = (grey + (a - grey) * 0.45) * np.array([1.1, 1.0, 0.9]) * 0.95 + 18
    save(a, 'mercury-hi.jpg', quality=82)
    save(a, 'mercury.jpg', 2048, 84)


for name in WANTED:
    globals()[name]()
