"""Prepares the picture that the 3D model of our own galaxy is raised from.

  python scripts/build-milky-way.py <PIA10748.jpg>

Nobody can photograph the Milky Way from outside. This is NASA's map of it, painted by Robert Hurt from what telescopes measured from
inside: https://images.nasa.gov/details/PIA10748. It looks straight down on the disc from its north side, with the Sun below the middle.
In the version with labels the Sun sits 212/1100 of the picture's width from the centre, which sets the scale.

Writes public/textures/deep/milky-way.webp and the entry for it in public/data/deep-shapes.json. Run it after build-deep-views.py.
"""
import json
import sys

import numpy as np
from PIL import Image

rows = json.load(open('public/data/deep-sky.json', encoding='utf8'))
row = next(r for r in rows if r[0] == 'milky-way')
to_centre, radius = row[5], row[6] / 2
half = to_centre / (212 / 1100) / 2 / radius

im = np.asarray(Image.open(sys.argv[1]).convert('RGB').resize((1280, 1280), Image.LANCZOS)).astype(float) / 255
light = im.max(axis=2, keepdims=True)
# The smooth haze between the arms is painted as bright as the arms are. Turned into fog it would hide them, so it is held back.
im = im * (0.30 + 0.70 * np.clip((light - 0.16) / 0.42, 0, 1)) * 1.12
y, x = (np.mgrid[0:1280, 0:1280] + 0.5) / 640 - 1
im *= np.clip((0.97 - np.hypot(x, y)) / 0.12, 0, 1)[..., None]
Image.fromarray((np.clip(im, 0, 1) * 255).astype('uint8')).save('public/textures/deep/milky-way.webp', quality=84, method=6)

shapes = json.load(open('public/data/deep-shapes.json', encoding='utf8'))
shapes['milky-way'] = {'mode': 'disc', 'tilt': 0, 'turn': 0, 'views': [['photo', round(half, 3), 0, 0, 0]], 'spots': [
    ['You are here', 0, round(-to_centre / radius, 4), f'The Sun, its planets and every star you can see by eye. The middle of the galaxy is about {round(to_centre, -2):,} light-years away.'],
    ['Sagittarius A*', 0, 0, 'The giant black hole in the middle of our galaxy, about 4 million times as heavy as the Sun. Its first picture came out in May 2022.', 'hole', '2022-05-12'],
]}
json.dump(shapes, open('public/data/deep-shapes.json', 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
for r in rows:
    if r[0] == 'milky-way':
        r[7], r[8] = 'milky-way', 'PIA10748'
json.dump(rows, open('public/data/deep-sky.json', 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print('half its width is', round(half, 3), 'radii')
