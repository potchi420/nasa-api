"""Builds the pictures and shapes that turn galaxies and nebulae into 3D clouds.

  python scripts/build-deep-views.py <folder> <cache folder>

Run build-deep-sky.py first; <folder> is the same one, and also needs supernovae.xml (HEASARC's asiagosn table, the Asiago
Supernova Catalogue, as VOTable). Needs Pillow and numpy. Asks the CDS HiPS service for the same
patch of sky in visible light (SDSS, else DSS2 or Pan-STARRS), infrared (WISE) and ultraviolet (GALEX), keeping answers in the cache folder.
NASA's photos can be turned any way, so each is matched against the survey picture to find how it lies on the sky.

Writes public/textures/deep/<id>-<view>.webp, north up, and public/data/deep-shapes.json:
  id: { mode, tilt (degrees from face-on), turn (long axis, degrees from north towards east),
        views: [[key, half its width in units of the object's radius, degrees it is turned, shift west, shift north]], spots: [[name, x west, y north, about, look, day]],
        band: tilt, long axis and radius of a disc of dust across a round galaxy }
"""
import concurrent.futures
import io
import json
import math
import os
import sys
import urllib.parse
import urllib.request

import numpy as np
from PIL import Image, ImageFilter

from votable import read_votable

src, cache = sys.argv[1].rstrip('/') + '/', sys.argv[2].rstrip('/') + '/'
HIPS = {'sdss': 'CDS/P/SDSS9/color', 'dss': 'CDS/P/DSS2/color', 'infrared': 'CDS/P/allWISE/color', 'ultraviolet': 'CDS/P/GALEXGR6_7/color',
        'panstarrs': 'CDS/P/PanSTARRS/DR1/color-z-zg-g', 'hydrogen': 'CDS/P/PanSTARRS/DR1/color-i-r-g'}
SIZE = 320
rows = {r[0]: r for r in json.load(open('public/data/deep-sky.json', encoding='utf8'))}
GALAXY = ('spiral', 'elliptical', 'galaxy', 'dwarf')
GAS = ('nebula', 'planetary', 'remnant')

# Degrees from face-on and the direction of the long axis, where measuring its outline would mislead. The side 90 degrees clockwise
# from that direction is the far one, so adding 180 swaps near and far: Andromeda's north-west side is known to be nearer.
KNOWN = {'m31': (77, 218), 'm33': (54, 23), 'm51': (22, 170), 'm81': (59, 157), 'm101': (18, 39), 'm104': (84, 90), 'm82': (80, 65), 'cartwheel': (41, 120), 'm74': (9, 25), 'm64': (60, 115), 'm83': (24, 45), 'm63': (57, 105), 'm106': (68, 150), 'm77': (40, 70), 'lmc': (35, 130)}
MODE = {'m82': 'edge', 'm104': 'ball', 'smc': 'cloud', 'antennae': 'cloud', 'stephans-quintet': 'cloud', 'centaurus-a': 'ball', 'm57': 'shell', 'm27': 'shell', 'm97': 'shell', 'm76': 'shell', 'helix': 'shell', 'southern-ring': 'shell', 'cassiopeia-a': 'shell', 'm1': 'cloud'}
# A disc of dust across a round galaxy: tilt, long axis and radius. The Sombrero has a ring, so there the hole's share of it comes too.
BAND = {'centaurus-a': (78, 122, 0.5), 'm104': (84, 90, 0.8, 0.72)}
# Width of the field for things whose listed size is only part of them, in degrees.
FIELD = {'m31': 3.6, 'm43': 0.2, 'm78': 0.2, 'm16': 0.55, 'm17': 0.5, 'm20': 0.4, 'lmc': 9, 'm57': 0.045, 'm27': 0.16, 'm76': 0.06, 'm97': 0.07}

# Pictures with gaps in them, or with nothing to see but the telescope's own glare.
HOLES = [('m77', 'infrared'), ('lmc', 'ultraviolet'), ('smc', 'ultraviolet'), ('smc', 'infrared'), ('cartwheel', 'infrared')]

HOLE = 'A giant black hole, about {} times as heavy as the Sun.'
# What each place looks like up close: hole, nova (an exploded star), stars (a young cluster), pulsar, star, pulse (a pulsing star) or planet.
SPOTS = {
    'm31': [('Black hole', None, HOLE.format('100 million'), 'hole'), ("Hubble's star", (10.3638, 41.1696), 'The pulsing star that showed Edwin Hubble, in 1923, that Andromeda is a galaxy of its own.', 'pulse', '1923-10-06'), ('NGC 206', (10.13, 40.74), 'The brightest cloud of young stars in Andromeda.', 'stars')],
    'm33': [('NGC 604', (23.638, 30.785), 'One of the largest star nurseries known anywhere near us, about 1,500 light-years wide.', 'stars'), ('M33 X-7', (23.3922, 30.5365), 'A black hole more than ten times as heavy as the Sun, feeding on a huge star.', 'hole'), ('The middle', None, 'Unlike most big galaxies, this one seems to have no giant black hole.')],
    'm51': [('Black hole', None, HOLE.format('a million'), 'hole'), ('Its small neighbour', (202.4983, 47.2661), 'NGC 5195, a smaller galaxy passing behind. Its pull helps draw the spiral arms.'),
            ('Maybe a planet', (202.4304, 47.1930), 'In 2012 something the size of Saturn seems to have passed in front of an X-ray source here. If it is a planet, it is the first one found in another galaxy.', 'planet', '2012-09-20')],
    'm81': [('Black hole', None, HOLE.format('70 million'), 'hole')],
    'm82': [('Starburst', None, 'New stars form here many times faster than in our whole galaxy.', 'stars'), ('Brightest pulsar', (148.9625, 69.6792), 'M82 X-2, a dead star that shines in X-rays with the power of about ten million Suns.', 'pulsar')],
    'm101': [('The middle', None, 'If there is a giant black hole here, it is a small one.'), ('NGC 5461', (210.922, 54.318), 'A giant star nursery in one of the arms.', 'stars'), ('NGC 5471', (211.121, 54.397), 'One of the biggest star nurseries in this galaxy, far out near its edge.', 'stars')],
    'm104': [('Black hole', None, HOLE.format('a billion'), 'hole')], 'm87': [('Black hole', None, 'The first black hole ever pictured, in 2019. It weighs as much as 6.5 billion Suns and shoots out a jet thousands of light-years long.', 'hole', '2019-04-10')],
    'm106': [('Black hole', None, HOLE.format('40 million'), 'hole')], 'm32': [('Black hole', None, HOLE.format('2.5 million'), 'hole')], 'm60': [('Black hole', None, HOLE.format('4.5 billion'), 'hole')],
    'm77': [('Black hole', None, 'A giant black hole that is feeding, hidden behind a thick ring of dust.', 'hole')], 'm84': [('Black hole', None, HOLE.format('a billion'), 'hole')],
    'centaurus-a': [('Black hole', None, HOLE.format('55 million') + ' It throws out jets far longer than the galaxy.', 'hole')],
    'm42': [('Trapezium', (83.8186, -5.3897), 'Four young, hot stars that light up most of this cloud.', 'stars')], 'm1': [('Pulsar', (83.6331, 22.0145), 'The crushed core of the star that exploded. It is about 20 km wide and spins 30 times a second.', 'pulsar')],
    'm57': [('Dying star', (283.39624, 33.02913), 'What is left of the star that threw off this gas.', 'star')], 'helix': [('Dying star', (337.41061, -20.83715), 'What is left of the star that threw off this gas.', 'star')], 'm27': [('Dying star', (299.90158, 22.72104), 'What is left of the star that threw off this gas.', 'star')],
    'm16': [('Pillars of Creation', (274.706, -13.843), 'The towers of gas in the famous Hubble photo. The tallest is about four light-years high.', 'stars')], 'lmc': [('Tarantula Nebula', (84.68, -69.1), 'The biggest star nursery near us.', 'stars')],
}
# Stories for the best-known supernovae, and the day they were found where the catalogue gives their brightest day.
KNOWN_NOVAE = {
    'SN 1885A': ('The only supernova ever seen in Andromeda. People could just see it by eye in August 1885, long before anyone knew that this was another galaxy.', None),
    'SN 1987A': ('The first supernova bright enough to see easily by eye since 1604.', '1987-02-23'), 'SN 1993J': ('One of the brightest supernovae of the 20th century.', '1993-03-28'),
    'SN 2014J': ('Spotted by a teacher and four students during a lesson in London.', '2014-01-21'), 'SN 2011fe': ('Caught within hours of the explosion.', '2011-08-24'), 'SN 2005cs': ('Hubble had already photographed the star before it blew up.', '2005-06-28'),
    'SN 2011dh': ('First seen by amateur astronomers.', '2011-05-31'), 'SN 1979C': ('What it left behind may be a very young black hole.', '1979-04-19'),
}
# After the catalogue ends.
LATER = [{'name': 'SN 2023ixf', 'ra': 210.9107, 'dec': 54.3117, 'sn_type': 'II', 'max_epoch': '2023-05-19', 'max_epoch_flag': 'D', 'parent': 'm101', 'about': 'Found by Koichi Itagaki in Japan.'}]
MONTHS = 'January February March April May June July August September October November December'.split()


# Photos to match against a survey picture, and which light to compare in. All of these were checked by eye.
MATCH = {'m31': 'ultraviolet', 'm33': 'ultraviolet', 'm81': 'ultraviolet', 'm51': '', 'm101': '', 'm104': '', 'm1': '', 'horsehead': '', 'helix': '', 'cartwheel': '', 'antennae': '', 'm57': 'hydrogen'}
# Placed by hand: width, turn, shift west and north, in degrees. Orion is too bright for the survey, so that went by its Trapezium stars and
# the small nebula M43. The photo of M82 shows so much gas that matching made it too big.
PLACED = {'m42': (0.5, 0, 0.056, 0.027), 'm82': (0.243, 354, 0.0035, -0.009)}


def ask(key, survey, ra, dec, fov):
    path = f'{cache}{key}-{survey}-{fov:.4f}-{ra:.4f}{dec:+.4f}.jpg'
    if not os.path.exists(path):
        q = urllib.parse.urlencode({'hips': HIPS[survey], 'width': SIZE, 'height': SIZE, 'fov': fov, 'projection': 'TAN', 'coordsys': 'icrs', 'ra': ra, 'dec': dec, 'format': 'jpg'})
        try:
            data = urllib.request.urlopen(urllib.request.Request('https://alasky.cds.unistra.fr/hips-image-services/hips2fits?' + q, headers={'User-Agent': 'sky-app-build/1.0'}), timeout=45).read()
        except Exception as e:
            print('  no answer for', key, survey, str(e)[:60])
            return None
        open(path, 'wb').write(data)
    im = np.asarray(Image.open(path).convert('RGB')).astype(float)
    # White means the survey never looked there.
    return None if (im.min(axis=2) > 250).mean() > 0.12 else im


def blur(a, r):
    k = np.exp(-np.linspace(-2, 2, 2 * r + 1) ** 2)
    k /= k.sum()
    for _ in range(2):
        wide = np.pad(a, ((r, r), (0, 0)), mode='edge')
        a = sum(w * wide[i:i + a.shape[0]] for i, w in enumerate(k)).T
    return a


def place(photo, survey, guess, field, n=128):
    """How the photo lies on the survey picture: score, width in degrees, turn, shift right and up in degrees."""
    ready = lambda g: (lambda v: v - blur(v, 12))(np.sqrt(np.clip(g, 0, None)))
    ref = ready(np.asarray(Image.fromarray(survey.astype('uint8')).convert('L').resize((n, n), Image.LANCZOS)).astype(float))
    ref = (ref - ref.mean()) / ref.std()
    fref, best = np.conj(np.fft.fft2(ref)), (-1,)
    gray = photo.convert('L')
    def tryout(widths, turns):
        nonlocal best
        for width in widths:
            side = max(8, round(width / field * n))
            small = gray.resize((side, side), Image.LANCZOS)
            for turn in turns:
                board = Image.new('L', (max(n, side), max(n, side)))
                board.paste(small, ((board.width - side) // 2,) * 2)
                board = board.rotate(turn, Image.BICUBIC)
                off = (board.width - n) // 2
                g = ready(np.asarray(board.crop((off, off, off + n, off + n))).astype(float))
                g = (g - g.mean()) / (g.std() + 1e-9)
                c = np.fft.ifft2(np.fft.fft2(g) * fref).real / n / n
                reach = n // 5
                c[reach:-reach, :] = -1
                c[:, reach:-reach] = -1
                y, x = np.unravel_index(c.argmax(), c.shape)
                if c[y, x] > best[0]:
                    best = (float(c[y, x]), width, turn, -(x - n if x > n / 2 else x) * field / n, (y - n if y > n / 2 else y) * field / n)
    tryout(guess * np.geomspace(0.6, 1.9, 15), range(0, 360, 6))
    _, w, t, *_ = best
    tryout(w * np.linspace(0.93, 1.07, 8), np.arange(t - 6, t + 6.1, 1.5))
    return best


def pink(im):
    """SDSS shows the red light of hydrogen as green. This puts it back."""
    return np.stack([im[..., 1] * 1.05, im[..., 1] * 0.3 + im[..., 2] * 0.3, im[..., 2] * 0.62], axis=-1)


def without_stars(im, middle, yellow):
    """Takes out the stars of our own galaxy that happen to lie in front. Turned into 3D they would be smeared over the disc.
    In ultraviolet only those are yellow, while the bright dots of a galaxy itself are blue."""
    photo = Image.fromarray(im.astype('uint8'))
    calm = np.asarray(photo.filter(ImageFilter.MinFilter(13)).filter(ImageFilter.MaxFilter(13))).astype(float)
    usual = np.asarray(photo.filter(ImageFilter.MedianFilter(15)).filter(ImageFilter.GaussianBlur(2))).astype(float)
    y, x = (np.mgrid[0:SIZE, 0:SIZE] + 0.5) / SIZE * 2 - 1
    star = ((im - calm).max(axis=2) > 70) & (np.hypot(x, y) > middle) & (not yellow or im[..., 0] > im[..., 2] * 1.2)
    mask = np.asarray(Image.fromarray((star * 255).astype('uint8')).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1.5))).astype(float)[..., None] / 255
    return im * (1 - mask) + usual * mask


def teal(im):
    """In the Pan-STARRS picture of hydrogen's red light, green is hydrogen and blue is oxygen. Eyes see those as red and blue-green."""
    return np.stack([im[..., 1] * 0.95, im[..., 2] * 0.55 + im[..., 1] * 0.12, im[..., 2] * 0.85], axis=-1)


def clean(im, tilt, turn, radius, field, soft):
    """Takes the sky background away and fades to nothing outside the galaxy, so loose stars don't end up in its disc."""
    edge = np.concatenate([im[:10].reshape(-1, 3), im[-10:].reshape(-1, 3)])
    im = np.clip(im - np.percentile(edge, 60, axis=0) - 6, 0, None) * 1.12
    y, x = (np.mgrid[0:SIZE, 0:SIZE] + 0.5) / SIZE * 2 - 1
    a = math.radians(turn)
    along, over = -x * -math.sin(a) * -1 + -y * math.cos(a), x * math.cos(a) + -y * math.sin(a)
    q = max(0.3, math.cos(math.radians(tilt)))
    r = np.hypot(along, over / q) * field / 2 / radius
    return np.clip(im, 0, 255) * np.clip((soft - r) / 0.3, 0, 1)[..., None]


def axis(im):
    """Direction of the long axis and how round it looks, from where the light is."""
    g = blur(np.clip(im.mean(axis=2) - np.percentile(im.mean(axis=2), 70), 0, None) ** 0.7, 5)
    y, x = (np.mgrid[0:SIZE, 0:SIZE] + 0.5) / SIZE * 2 - 1
    g = g * (np.hypot(x, y) < 0.85)
    y, s = -y, g.sum() + 1e-9
    xx, yy, xy = (g * x * x).sum() / s, (g * y * y).sum() / s, (g * x * y).sum() / s
    long = 0.5 * math.atan2(2 * xy, xx - yy)
    big, small = (xx + yy) / 2 + math.hypot((xx - yy) / 2, xy), (xx + yy) / 2 - math.hypot((xx - yy) / 2, xy)
    return (math.degrees(long) - 90) % 180, math.sqrt(max(small, 0) / big)


bright, blasts = read_votable(src + 'rc3.xml'), read_votable(src + 'supernovae.xml')
gap = lambda ra, dec, ra2, dec2: math.hypot((ra - ra2) * math.cos(math.radians(dec)), dec - dec2)


def measured(ra, dec):
    """Tilt and long axis from the shape of a galaxy's outline, taking a disc seen edge-on to be a fifth as thick as it is wide."""
    g = min(bright, key=lambda g: gap(ra, dec, g['ra'], g['dec']))
    if gap(ra, dec, g['ra'], g['dec']) > 0.03:
        return None, None
    q = 10 ** -g['log_r25']
    return math.degrees(math.acos(math.sqrt(max(0, min(1, (q * q - 0.04) / 0.96))))), g['position_angle'] if g['position_angle'] >= 0 else None


def novae(key, ra, dec, radius):
    """Every recorded supernova that belongs to a galaxy and whose place in it is known."""
    out = []
    for s in blasts:
        if gap(ra, dec, s['ra'], s['dec']) > radius * 1.1 or s['position_flag'] or s['unconfirmed_flag'] or not s['galaxy_ra_j2000']:
            continue
        h, d = [float(v) for v in s['galaxy_ra_j2000'].split()], s['galaxy_dec_j2000'].split()
        host = ((h[0] + h[1] / 60 + (h[2] if len(h) > 2 else 0) / 3600) * 15, (-1 if d[0][0] == '-' else 1) * (abs(float(d[0])) + float(d[1]) / 60 + (float(d[2]) if len(d) > 2 else 0) / 3600))
        if gap(ra, dec, *host) < max(0.02, radius * 0.12):
            out.append(s)
    out += [s for s in LATER if s['parent'] == key]
    spots = []
    for s in sorted(out, key=lambda s: s['max_epoch']):
        kind, (story, day), when = s['sn_type'], KNOWN_NOVAE.get(s['name'], (s.get('about'), None)), s['max_epoch'].split('-')
        about = story or ('A white dwarf star that blew itself apart.' if kind.startswith('Ia') else 'A heavy star that ran out of fuel, caved in and blew up.' if kind[:2] in ('II', 'Ib', 'Ic') else 'A star that blew up.')
        full = day or (s['max_epoch'] if len(when) == 3 else None)
        y, m, *d = (full or s['max_epoch']).split('-')
        date = f"{int(d[0])} {MONTHS[int(m) - 1]} {y}" if d else f'{MONTHS[int(m) - 1]} {y}'
        about += f" First seen on {date}." if d and (day or s['max_epoch_flag'] == 'D') else f' At its brightest around {date}.' if d else f' Seen in {date}.'
        spots.append((s['name'].replace('SN ', 'Supernova '), (s['ra'], s['dec']), about, 'nova', full if full and full >= '1900' else None))
    return spots


jobs, want = [], {}
for key, r in rows.items():
    kind = r[2]
    if kind not in GALAXY + GAS:
        continue
    ra, dec, wide = r[3], r[4], math.degrees(r[6] / r[5])
    field = FIELD.get(key) or wide * (1.5 if kind in GALAXY else 1.2)
    want[key] = (ra, dec, wide, field)
    surveys = ['sdss', 'dss', 'infrared', 'ultraviolet'] if kind in GALAXY else ['hydrogen'] if key in ('m27', 'm57') else ['dss', 'sdss'] if key in MATCH or not r[7] else []
    if key == 'm83':
        surveys.append('panstarrs')
    jobs += [(key, s, ra, dec, field) for s in surveys]
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    sky = {(j[0], j[1]): im for j, im in zip(jobs, pool.map(lambda j: ask(*j), jobs))}

shapes, total = {}, 0
def sky_view(key):
    """The best visible-light picture. SDSS has truer colours, but it is patchy on big galaxies and turns bright gas green. DSS burns out on bright things."""
    if key == 'm83':
        return sky[(key, 'panstarrs')]
    if key == 'm27':
        return teal(without_stars(sky[(key, 'hydrogen')], 0, False))
    big = rows[key][2] in GALAXY and want[key][2] > 0.8
    return sky.get((key, 'dss')) if sky.get((key, 'sdss')) is None or big or key in ('m16', 'm17', 'm20', 'm78', 'm42') else sky[(key, 'sdss')]

def found(key):
    path = f'{cache}{key}-place-{want[key][0]:.4f}{want[key][1]:+.4f}.json'
    if not os.path.exists(path):
        photo = Image.open(f'public/textures/deep/{key}.webp').convert('RGB')
        json.dump([float(v) for v in place(photo, sky[(key, MATCH[key])] if MATCH[key] else sky_view(key), want[key][2], want[key][3])], open(path, 'w'))
    return json.load(open(path))

with concurrent.futures.ThreadPoolExecutor(4) as pool:
    lies = {**dict(zip(MATCH, [f[1:] for f in pool.map(found, MATCH)])), **PLACED}

def save(name, im):
    global total
    path = f'public/textures/deep/{name}.webp'
    Image.fromarray(np.clip(im, 0, 255).astype('uint8')).save(path, quality=80, method=6)
    total += os.path.getsize(path)

for key, (ra, dec, wide, field) in want.items():
    r, kind = rows[key], rows[key][2]
    galaxy = kind in GALAXY
    mode = MODE.get(key) or ('ball' if kind == 'elliptical' else 'disc' if galaxy else 'cloud')
    get = lambda s: sky.get((key, s))
    visible = sky_view(key)
    tilt = turn = 0
    if galaxy:
        turn, q = axis(get('infrared') if get('infrared') is not None else visible)
        tilt, along = measured(ra, dec)
        tilt, turn = KNOWN.get(key, (min(tilt or 0, 84), turn if along is None else along))
        # Too close to edge-on to see the face of the disc in a small picture.
        if mode == 'disc' and tilt > 75 and key != 'm31':
            mode = 'edge'
    radius, views = wide / 2, []
    if r[7]:
        half, angle, dx, dy = 1.0, 0.0, 0.0, 0.0
        if key in lies:
            width, angle, dx, dy = lies[key]
            print(f'{key}: {width:.3f} degrees wide (listed {wide:.3f}), turned {angle:.0f}, off by {dx:.3f} {dy:.3f}')
            half = width / 2 / radius
        views.append(['photo', round(half, 3), round(angle, 1), round(dx / radius, 3), round(dy / radius, 3)])
    if galaxy or not r[7]:
        for name, im in (('visible', visible), ('infrared', get('infrared')), ('ultraviolet', get('ultraviolet'))):
            if im is None or (name == 'visible' and r[7]) or (im.mean() < 1.5) or (key, name) in HOLES:
                continue
            if mode in ('disc', 'edge') and key != 'lmc' and not (key == 'm83' and name == 'visible'):
                im = without_stars(im, 0.12, name == 'ultraviolet')
            if key == 'lmc' and name == 'visible':
                # Its plates were not all exposed alike, which shows as brown patches.
                im = im * 0.45 + im.mean(axis=2, keepdims=True) * 0.55
            im = clean(im, tilt if mode == 'disc' else 0, turn, radius, field, 1.45 if mode != 'edge' else 1.2) if galaxy else clean(pink(im) if key == 'm43' else im, 0, 0, field / 2, field, 0.98)
            if galaxy and name == 'visible':
                # Bright stars leave a red halo, and nothing in these galaxies is that red.
                im[..., 0] = np.minimum(im[..., 0], im[..., 1] * 1.4 + 4)
            save(f'{key}-{name}', im)
            views.append([name, round(field / 2 / radius, 3), 0, 0, 0])
    spots = []
    for name, where, about, *more in SPOTS.get(key, []) + (novae(key, ra, dec, radius) if galaxy else []):
        x = y = 0.0
        if where:
            x, y = -(where[0] - ra) * math.cos(math.radians(dec)) / radius, (where[1] - dec) / radius
        if math.hypot(x, y) < 1.6:
            spots.append([name, round(x, 4), round(y, 4), about, *more])
    if views:
        shapes[key] = {'mode': mode, 'tilt': round(tilt), 'turn': round(turn), 'views': views, 'spots': spots, **({'band': BAND[key]} if key in BAND else {})}
json.dump(shapes, open('public/data/deep-shapes.json', 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(shapes), 'shapes,', total // 1024, 'KB of pictures')
print({k: (v['mode'], v['tilt'], v['turn'], len(v['views'])) for k, v in shapes.items()})
