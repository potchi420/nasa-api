"""Builds the sharper planet maps and the terrain of the Moon and Mars from NASA's originals.

  python scripts/build-maps.py <folder with the originals>

Needs numpy and Pillow. The originals, all free to use:
  moonA.tif    https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_8k.tif
  mars8.png    Mars_Viking_MDIM21_ClrMosaic_global_232m tiles from trek.nasa.gov, zoom 4, joined
  ldem16.img   https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_16.img
  mola16.img   https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img
  PIA07782.jpg, rings.jpg (PIA08389)  https://images-assets.nasa.gov/image/<id>/<id>~orig.jpg
  viirs.jpg    VIIRS_NOAA20_CorrectedReflectance_TrueColor of 2020-03-20 from NASA GIBS, 4096 wide
  base8.jpg, night8.jpg  BlueMarble_NextGeneration and VIIRS_Black_Marble from NASA GIBS, 8192 wide
"""
import json
import sys

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1].rstrip('/') + '/', 'public/textures/'


def colour(name, to, width, quality=84, fix=None):
    im = Image.open(src + name).convert('RGB').resize((width, width // 2), Image.LANCZOS)
    if fix:
        im = fix(im)
    im.save(out + to, quality=quality, optimize=True, progressive=True)
    print(to, im.size)


colour('moonA.tif', 'moon-hi.jpg', 4096)
colour('moonA.tif', 'moon.jpg', 2048)
def less_blue(im):
    # Viking's mosaic is pinkish with blue plains. Rovers and orbiters show butterscotch and greyish brown.
    a = np.asarray(im).astype('f4')
    r = a[..., 0]
    a[..., 2] = np.minimum(a[..., 2], r * np.interp(r, [90, 210], [0.6, 0.88]))
    a[..., 1] = np.minimum(a[..., 1], r * np.interp(r, [90, 210], [0.76, 0.95]))
    return Image.fromarray(np.clip(a, 0, 255).astype('u1'))


colour('mars8.png', 'mars-hi.jpg', 4096, fix=less_blue)
colour('mars8.png', 'mars.jpg', 2048, fix=less_blue)
colour('PIA07782.jpg', 'jupiter-hi.jpg', 3600, 88)
colour('night8.jpg', 'earth-night-hi.jpg', 4096, 80)

# Clouds for days no satellite photographed: what NOAA-20 saw on 20 March 2020, minus the ground below.
seen = np.asarray(Image.open(src + 'viirs.jpg').convert('RGB').resize((2048, 1024), Image.LANCZOS)).astype('f4')
bare = np.asarray(Image.open(src + 'base8.jpg').convert('RGB').resize((2048, 1024), Image.LANCZOS)).astype('f4')
# The Sun's glare on the sea shows up as smooth grey stripes, one per orbit, so take away whatever is smooth.
grey = seen.min(2)
haze = Image.fromarray(np.clip(grey, 0, 255).astype('u1')).resize((512, 256), Image.BOX).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(7)).resize((2048, 1024), Image.BICUBIC)
small = np.asarray(Image.fromarray(np.clip(grey, 0, 255).astype('u1')).resize((512, 256), Image.BOX)).astype('f4')
tall = np.percentile(np.stack([np.roll(small, k, 0) for k in range(-16, 17, 2)]), 40, axis=0)
stripe = np.asarray(Image.fromarray(np.clip(tall, 0, 255).astype('u1')).filter(ImageFilter.GaussianBlur(2)).resize((2048, 1024), Image.BICUBIC)).astype('f4')
stripe *= np.interp(np.abs(np.arange(1024) - 512) * 180 / 1024, [0, 38, 50], [1, 1, 0])[:, None]
floor = np.maximum(np.maximum(bare.min(2) * 1.15, 45), np.asarray(haze).astype('f4') * 0.85 + 28)
floor = np.maximum(floor, stripe * 0.95 + 12)
cloud = np.clip((grey - floor) / 125, 0, 1) ** 1.15
cloud *= np.interp(np.abs(90 - (np.arange(1024) + 0.5) * 180 / 1024), [0, 62, 78, 90], [1, 1, 0.25, 0])[:, None]
Image.fromarray((cloud * 255).astype('u1')).save(out + 'earth-clouds.jpg', quality=82)

terrain = {}
for name, file, dtype, unit, radius_km in [('moon', 'ldem16.img', '<i2', 0.5, 1737.4), ('mars', 'mola16.img', '>i2', 1.0, 3389.5)]:
    # Both start at longitude 0, so turn them half way to put it in the middle like the colour maps.
    metres = np.roll(np.fromfile(src + file, dtype=dtype).reshape(2880, 5760).astype('f4') * unit, 2880, axis=1)
    def size(w):
        return np.asarray(Image.fromarray(metres).resize((w, w // 2), Image.LANCZOS))
    # Slopes to the east and to the north, in metres per metre.
    w = 4096
    m = size(w)
    lat = (90 - (np.arange(w // 2) + 0.5) * 180 / (w // 2)) * np.pi / 180
    step = 2 * np.pi * radius_km * 1000 / w
    east = (np.roll(m, -1, 1) - np.roll(m, 1, 1)) / (2 * step * np.maximum(np.cos(lat), 0.03))[:, None]
    north = -np.gradient(m, step, axis=0)
    # A square root keeps the gentle plains as crisp as the crater walls.
    pack = lambda s: np.round(127.5 + 127.5 * np.sign(s) * np.sqrt(np.clip(np.abs(s), 0, 1))).astype('u1')
    rgb = np.dstack([pack(east), pack(north), np.full(m.shape, 128, 'u1')])
    Image.fromarray(rgb).save(out + f'{name}-slope.webp', quality=80, method=6, use_sharp_yuv=True)
    h = size(2048)
    low, high = float(h.min()), float(h.max())
    Image.fromarray(np.round((h - low) / (high - low) * 255).astype('u1')).save(out + f'{name}-height.webp', lossless=True, method=6)
    terrain[name] = [round(low / 1000, 3), round(high / 1000, 3)]
print('height range in km', json.dumps(terrain))

# Saturn's rings as Cassini saw them in natural colour, from 74,565 to 136,780 km out.
strip = np.asarray(Image.open(src + 'rings.jpg').convert('RGB')).astype('f4')
strip = np.median(strip[strip.shape[0] // 4: strip.shape[0] * 3 // 4], axis=0)
line = np.asarray(Image.fromarray(strip[None].astype('u1')).resize((4096, 1), Image.BOX))
Image.fromarray(np.repeat(line, 4, axis=0)).save(out + 'saturn-rings.webp', quality=92)
