"""Builds the nebulae, clusters and galaxies.

  python scripts/build-deep-sky.py <folder>

Needs Pillow. The folder holds messier.xml (HEASARC's messier table as VOTable), wdm.csv (Messier numbers, names and
distances from Wikidata), galaxies.xml (ra, dec, ks_mag_0 and radial_velocity from HEASARC's twomassrsc table), rc3.xml (the Third Reference Catalog of
Bright Galaxies: name, ra, dec, log_d25, log_r25 and position_angle from HEASARC's rc3 table) and img/, photos from images.nasa.gov saved as <NASA id>.png.

public/data/deep-sky.json: id, name, kind, ra, dec, light-years, light-years across, picture, NASA id, about, other names.
"""
import csv
import json
import math
import re
import statistics
import struct
import sys

from PIL import Image, ImageChops, ImageFilter

from votable import read_votable

src = sys.argv[1].rstrip('/') + '/'


table = read_votable(src + 'messier.xml')
UNIT = {'light-year': 1, 'parsec': 3.26156, 'kiloparsec': 3261.56, 'megaparsec': 3261560, 'kilolight-year': 1000, 'million light years': 1e6, 'megalight-year': 1e6}
bright = read_votable(src + 'rc3.xml')
far, names = {}, {}
for r in csv.DictReader(open(src + 'wdm.csv', encoding='utf8')):
    n = int(re.sub(r'\D', '', r['m']) or 0)
    if r['unitLabel'] in UNIT and r['d']:
        far.setdefault(n, []).append(float(r['d']) * UNIT[r['unitLabel']])
    if not re.match(r'^(Messier|M|NGC|Q)\s?\d+$', r['itemLabel']):
        names.setdefault(n, r['itemLabel'])

# id: photo, share of it to keep (left, top, right, bottom), degrees across the longer side of what is kept
PHOTO = {
    'm42': ('PIA01322', (0, 0, 1, 1), 0.5), 'm1': ('PIA03606', (0, 0, 1, 1), 0.11), 'm31': ('PIA15416', (0, 0, 1, 1), 3.9), 'm33': ('PIA11970', (0.17, 0.17, 0.83, 0.83), 0.85),
    'm51': ('PIA10200', (0, 0, 1, 1), 0.19), 'm104': ('PIA15226', (0, 0, 1, 1), 0.17), 'm101': ('PIA15630', (0, 0, 1, 1), 0.42), 'm82': ('PIA23010', (0, 0, 1, 1), 0.22), 'm81': ('PIA09579', (0, 0, 1, 1), 0.42),
    'm8': ('GSFC_20171208_Archive_e001955', (0, 0, 1, 1), 0.06), 'horsehead': ('PIA16008', (0, 0, 1, 1), 0.11), 'cosmic-cliffs': ('carina_nebula', (0, 0, 1, 1), 0.122), 'helix': ('PIA07902', (0.12, 0, 0.88, 0.8), 0.9),
    'rosette': ('PIA13126', (0, 0, 1, 1), 1.9), 'cassiopeia-a': ('PIA03519', (0, 0, 1, 1), 0.13), 'southern-ring': ('southern_ring_nebula', (0.02, 0.02, 0.485, 0.98), 0.03), 'tarantula': ('GSFC_20171208_Archive_e002020', (0, 0, 1, 1), 0.5),
    'smc': ('PIA25164', (0, 0, 1, 1), 5.2), 'cartwheel': ('PIA03296', (0.33, 0.1, 0.92, 0.72), 0.024), 'antennae': ('GSFC_20171208_Archive_e001327', (0, 0, 1, 1), 0.055),
    'stephans-quintet': ('PIA04201', (0.21, 0.03, 0.78, 0.84), 0.045), 'veil': ('GSFC_20171208_Archive_e000607', (0, 0, 1, 1), 0.05), 'm57': ('PIA14443', (0.03, 0, 0.96, 0.92), 0.0315),
}
ABOUT = {
    'm42': 'The nearest big nursery of stars. You can see it by eye as a fuzzy patch below Orion\'s belt.', 'm1': 'The wreck of a star that people saw explode in 1054.', 'm31': 'The nearest large galaxy. It is heading our way and may merge with ours in several billion years.',
    'm33': 'The third largest galaxy near us, after Andromeda and our own.', 'm51': 'A spiral galaxy pulling at a smaller neighbour.', 'm104': 'A galaxy seen almost edge-on, with a dark rim of dust.', 'm101': 'A spiral galaxy that we see face-on.', 'm82': 'A galaxy making stars so fast that the gas is blown out of it.',
    'm81': 'A near-perfect spiral, close enough to see with binoculars.', 'm45': 'The Seven Sisters. A young family of hot blue stars.', 'm13': 'A ball of several hundred thousand old stars. In 1974 people beamed a radio message at it.', 'm87': 'A giant galaxy. The black hole in its middle was the first ever pictured, in 2019.',
    'm16': 'Home of the Pillars of Creation, made famous by Hubble.', 'm57': 'Gas thrown off by a dying star like the Sun.', 'm8': 'A huge cloud where stars are being born. This is a close view of its heart.', 'm44': 'A loose swarm of stars, easy to see by eye.',
}
# Not in Messier's list: name, kind, ra, dec, light-years, degrees across, about, other names
MORE = {
    'milky-way': ('Milky Way', 'home', 266.417, -29.008, 26_670, None, 'Our own galaxy, seen from outside. No spacecraft has ever been this far, so this is a model built from what we can measure from inside.', 'galaxy sagittarius'),
    'horsehead': ('Horsehead Nebula', 'nebula', 85.25, -2.46, 1375, None, 'A cloud of cold dust, lit from behind.', 'barnard 33'),
    'cosmic-cliffs': ('Cosmic Cliffs', 'nebula', 159.2, -58.62, 7600, None, 'The edge of a young star nursery in the Carina Nebula. One of Webb\'s first pictures, from July 2022.', 'carina ngc 3324'),
    'helix': ('Helix Nebula', 'nebula', 337.41, -20.84, 655, None, 'What a star like the Sun leaves behind. One of the nearest of its kind.', 'ngc 7293'),
    'rosette': ('Rosette Nebula', 'nebula', 97.98, 4.94, 5200, None, 'A ring of gas around a cluster of young stars.', 'ngc 2237'),
    'veil': ('Veil Nebula', 'remnant', 312.75, 30.67, 2400, None, 'Shreds of a star that exploded thousands of years ago. The picture shows one small piece.', 'cygnus loop'),
    'cassiopeia-a': ('Cassiopeia A', 'remnant', 350.85, 58.815, 11_000, None, 'A star that blew up about 350 years ago, as seen from Earth.', 'supernova'),
    'southern-ring': ('Southern Ring Nebula', 'nebula', 151.757, -40.436, 2000, None, 'Shells of gas from a dying star. One of Webb\'s first pictures.', 'ngc 3132'),
    'tarantula': ('Tarantula Nebula', 'nebula', 84.68, -69.1, 160_000, None, 'The biggest star nursery near us, in a galaxy next door.', '30 doradus'),
    'lmc': ('Large Magellanic Cloud', 'dwarf', 80.89, -69.76, 160_000, 9.5, 'A small galaxy next to ours, easy to see by eye from the south.', 'lmc'),
    'smc': ('Small Magellanic Cloud', 'galaxy', 13.19, -72.83, 200_000, None, 'A dwarf galaxy near ours. This picture shows its dust.', 'smc'),
    'omega-centauri': ('Omega Centauri', 'globular', 201.697, -47.48, 17_000, 0.6, 'The biggest globular cluster around our galaxy, with about ten million stars.', 'ngc 5139'),
    '47-tucanae': ('47 Tucanae', 'globular', 6.02, -72.08, 14_500, 0.52, 'A tight ball of old stars, visible by eye from the south.', 'ngc 104'),
    'centaurus-a': ('Centaurus A', 'galaxy', 201.36506, -43.01911, 12_000_000, 0.29, 'A galaxy crossed by thick dust, left from a collision.', 'ngc 5128'),
    'cartwheel': ('Cartwheel Galaxy', 'galaxy', 9.4178, -33.7165, 500_000_000, None, 'A smaller galaxy shot through its centre and sent out a ring of new stars.', 'collision'),
    'antennae': ('Antennae Galaxies', 'galaxy', 180.4717, -18.8772, 65_000_000, None, 'Two galaxies in the middle of a collision.', 'ngc 4038 collision'),
    'stephans-quintet': ("Stephan's Quintet", 'galaxy', 338.99, 33.96, 290_000_000, None, 'A tight group of galaxies. One of them only looks like a member and is much nearer.', 'hickson 92'),
}
GENERIC = {
    'globular': 'A ball of very old stars that circles our galaxy.', 'open': 'A loose family of stars that were born together.', 'nebula': 'A cloud of glowing gas.', 'planetary': 'Gas thrown off by a dying star.',
    'galaxy': 'A galaxy with billions of stars of its own.', 'spiral': 'A spiral galaxy with billions of stars of its own.', 'elliptical': 'A smooth, round galaxy of mostly old stars.', 'remnant': 'What is left of an exploded star.', 'cloud': 'A window through the dust into millions of distant stars.', 'pair': 'Not really a cloud or cluster, just stars that happen to look close together.',
}


def picture(key):
    if key not in PHOTO:
        return None, None, None
    nasa, box, degrees = PHOTO[key]
    im = Image.open(f'{src}img/{nasa}.png').convert('RGB')
    w, h = im.size
    im = im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))
    im.thumbnail((1024, 1024), Image.LANCZOS)
    # Lay it in a black square and fade the edges, so it glows in space instead of hanging there like a poster.
    im = im.point(lambda v: max(0, int((v - 10) * 255 / 245)))
    w, h = im.size
    fade = Image.new('L', (w, h), 0)
    soft = int(min(w, h) * 0.13)
    fade.paste(255, (soft, soft, w - soft, h - soft))
    fade = fade.filter(ImageFilter.GaussianBlur(soft * 0.45))
    im = ImageChops.multiply(im, Image.merge('RGB', (fade,) * 3))
    side = max(w, h)
    out = Image.new('RGB', (side, side))
    out.paste(im, ((side - w) // 2, (side - h) // 2))
    out.save(f'public/textures/deep/{key}.webp', quality=78, method=6)
    return key, nasa, degrees


# HEASARC gives the types as bare codes, so here they are by Messier number. Whatever is left is a spiral galaxy.
KINDS = {
    'globular': [2, 3, 4, 5, 9, 10, 12, 13, 14, 15, 19, 22, 28, 30, 53, 54, 55, 56, 62, 68, 69, 70, 71, 72, 75, 79, 80, 92, 107],
    'open': [6, 7, 11, 18, 21, 23, 25, 26, 29, 34, 35, 36, 37, 38, 39, 41, 44, 45, 46, 47, 48, 50, 52, 67, 93, 103],
    'nebula': [8, 16, 17, 20, 42, 43, 78], 'planetary': [27, 57, 76, 97], 'remnant': [1], 'cloud': [24], 'pair': [40, 73],
    'elliptical': [32, 49, 59, 60, 84, 85, 86, 87, 89, 105, 110], 'galaxy': [82],
}
kind_of = lambda n: next((k for k, all in KINDS.items() if n in all), 'spiral')


# In minutes of arc, where the list gives the size of the star cluster and not of the cloud around it, or only its bright middle.
CLOUD_SIZE = {16: 35, 76: 2.7, 97: 3.4}
across = lambda ly, degrees: ly * degrees * 0.0174533
out, missing = [], []
for r in table:
    n = int(re.sub(r'\D', '', r['name']))
    if n not in far:
        missing.append(n)
        continue
    ly, key, kind = statistics.median(far[n]), f'm{n}', kind_of(n)
    size = [float(x) for x in re.findall(r'[\d.]+', r['dimension'])]
    pic, nasa, degrees = picture(key)
    # A photo often shows only part of a nebula, so its own width counts.
    degrees = degrees or CLOUD_SIZE.get(n, max(size) if size else 6) / 60
    ra, dec = float(r['ra']), float(r['dec'])
    if kind in ('spiral', 'galaxy', 'elliptical'):
        # Messier's table rounds its places, and a galaxy has to be centred well to be turned into a disc.
        g = min(bright, key=lambda g: math.hypot((g['ra'] - ra) * math.cos(math.radians(dec)), g['dec'] - dec))
        ra, dec, degrees = round(g['ra'], 5), round(g['dec'], 5), 10 ** g['log_d25'] / 600
    name = names.get(n, f'Messier {n}')
    out.append([key, name[0].upper() + name[1:], kind, ra, dec, float(f'{ly:.3g}'), float(f'{across(ly, degrees):.3g}'), pic, nasa, ABOUT.get(key) or GENERIC[kind], f"messier {n} m{n} {r['alt_name'].lower()}".strip()])
for key, (name, kind, ra, dec, ly, degrees, about, alias) in MORE.items():
    # The map of our own galaxy is made by build-milky-way.py.
    pic, nasa, seen = ('milky-way', 'PIA10748', None) if key == 'milky-way' else picture(key)
    out.append([key, name, kind, ra, dec, ly, 105_000 if key == 'milky-way' else float(f'{across(ly, degrees or seen):.3g}'), pic, nasa, about, alias])
json.dump(out, open('public/data/deep-sky.json', 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(out), 'objects; no distance for', missing)

# The 2MASS Redshift Survey. How fast a galaxy recedes says how far it is: about 70 km/s for every megaparsec.
rows = []
for r in read_votable(src + 'galaxies.xml'):
    mpc = r['radial_velocity'] / 70
    if not 1 < mpc < 390:
        continue
    mly, ra, dec = mpc * 3.26156, math.radians(r['ra']), math.radians(r['dec'])
    x, y, z = math.cos(dec) * math.cos(ra) * mly, math.cos(dec) * math.sin(ra) * mly, math.sin(dec) * mly
    tilt = math.radians(23.4392911)
    y, z = y * math.cos(tilt) + z * math.sin(tilt), z * math.cos(tilt) - y * math.sin(tilt)
    light = 10 ** (-0.2 * (r['ks_mag_0'] - 5 * math.log10(mpc * 1e5) + 24))
    rows.append(struct.pack('<4h', round(x * 25), round(z * 25), round(-y * 25), min(32000, round(light * 1000))))
open('public/data/galaxies.bin', 'wb').write(b''.join(rows))
print(len(rows), 'galaxies')
