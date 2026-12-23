"""Builds the stars you can fly to: everything bright enough to see by eye, and everything within 130 light-years.

  python scripts/build-stars.py <folder with the lists>

Needs numpy. The lists, fetched as CSV from ESA's Gaia archive (https://gea.esac.esa.int/tap-server/tap/sync):
  gaia.csv     gaiadr3.gaia_source where parallax>24 and parallax_over_error>20 and phot_g_mean_mag<15 and ruwe<3
  hip.csv      public.hipparcos_newreduction where hp_mag<6.8 or plx>24, for stars too bright for Gaia
  hipgaia.csv  gaiadr3.hipparcos2_best_neighbour joined to gaia_source, for the same Hipparcos stars
and from Wikidata (https://query.wikidata.org), names.csv: English labels of everything with a Hipparcos number.

public/data/stars.bin: 16 bytes a star. Place in light-years as three float32 (equatorial), absolute magnitude x100 (int16), colour index x100 (int16).
public/data/stars.json: names and details for the ones worth naming, by their row in stars.bin.
"""
import csv
import json
import re
import sys

import numpy as np

src = sys.argv[1].rstrip('/') + '/'
LY = 3261.5638  # light-years for a parallax of one milliarcsecond
num = lambda s: float(s) if s not in ('', 'null', None) else float('nan')
rows = lambda f: list(csv.DictReader(open(src + f, encoding='utf8')))

best = {}
for r in rows('hipgaia.csv'):
    hip = int(r['hip'])
    if num(r['parallax']) > 0 and (hip not in best or num(r['parallax_error']) < num(best[hip]['parallax_error'])):
        best[hip] = r

names = {}
for r in rows('names.csv'):
    hip = re.fullmatch(r'HIP (\d+)', r['hip'])
    if hip:
        label = re.sub(r' (A|Aa)$', '', r['label'])
        old = names.get(int(hip[1]))
        # Several entries can share a number, so prefer the plainest name.
        if not old or (len(label), label) < (len(old), old):
            names[int(hip[1])] = label

# Close neighbours that Wikidata knows without a Hipparcos number, or only by a number.
names.update({114046: 'Lacaille 9352', 57548: 'Ross 128'})
GAIA_NAMES = {'3864972938605115520': 'Wolf 359', '1926461164913660160': 'Ross 248', '2947050466531873024': 'Sirius B'}

stars, used = [], set()
for r in rows('hip.csv'):
    hip = int(r['hip'])
    plx, err, by = num(r['plx']), num(r['e_plx']), 'Hipparcos'
    g = best.get(hip)
    # Gaia is far sharper, except for the very brightest stars, which dazzle it.
    if g and num(g['parallax_error']) < err and num(g['phot_g_mean_mag']) > 4:
        plx, err, by = num(g['parallax']), num(g['parallax_error']), 'Gaia'
    if g:
        used.add(g['source_id'])
    # Faint stars with a shaky Hipparcos distance are mostly mistakes that Gaia has since put right.
    if by == 'Hipparcos' and num(r['hp_mag']) > 7 and plx / err < 25:
        continue
    known = plx > 0 and plx / err > 4
    bv = num(r['b_v'])
    stars.append(dict(hip=hip, ra=num(r['ra']), dec=num(r['dec']), mag=num(r['hp_mag']) - 0.1, bv=0.6 if np.isnan(bv) else bv,
                      ly=LY / plx if known else 2500.0, err=LY / plx * err / plx if known else None, by=by))
for r in rows('gaia.csv'):
    if r['source_id'] in used:
        continue
    plx, err, colour, g = num(r['parallax']), num(r['parallax_error']), num(r['bp_rp']), num(r['phot_g_mean_mag'])
    colour = 1.5 if np.isnan(colour) else colour
    stars.append(dict(hip=None, ra=num(r['ra']), dec=num(r['dec']), mag=g + 0.02 + 0.2 * max(colour, 0) ** 1.4, bv=min(2.0, colour * 0.82), ly=LY / plx, err=LY / plx * err / plx, by='Gaia'))
    stars[-1]['gaia'] = r['source_id']

# The pair next door is too bright and too close together for either survey: distance from Akeson et al. 2021.
for s in stars:
    if s['hip'] in (71681, 71683):
        s.update(ly=LY / 750.81, err=LY / 750.81 * 0.38 / 750.81)
# The cross-match misses some fast movers, which would then appear twice.
bright = [s for s in stars if s['hip'] and s['ly'] < 131]
where = lambda s: (np.radians(s['ra']), np.radians(s['dec']))
bra, bdec = np.array([where(s) for s in bright]).T
bly, bmag = np.array([s['ly'] for s in bright]), np.array([s['mag'] for s in bright])
def twin(s):
    ra, dec = where(s)
    off = np.hypot((bra - ra) * np.cos(dec), bdec - dec)
    return bool(np.any((off < np.radians(0.05)) & (np.abs(bly / s['ly'] - 1) < 0.06) & (np.abs(bmag - s['mag']) < 1)))
stars = [s for s in stars if s['hip'] or not twin(s)]

keep = [s for s in stars if s['mag'] < 6.6 or s['ly'] < 131]
keep.sort(key=lambda s: s['ly'])
out = np.zeros(len(keep), dtype=[('at', '<f4', 3), ('mag', '<i2'), ('bv', '<i2')])
listed = {}
for i, s in enumerate(keep):
    ra, dec = np.radians(s['ra']), np.radians(s['dec'])
    out[i]['at'] = np.array([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)]) * s['ly']
    absolute = s['mag'] - 5 * np.log10(s['ly'] / 32.61564)
    out[i]['mag'], out[i]['bv'] = round(absolute * 100), round(s['bv'] * 100)
    name = names.get(s['hip']) or GAIA_NAMES.get(s.get('gaia'))
    if s['err'] is None or (s['mag'] > 6.6 and s['ly'] > 131):
        continue
    if name:
        listed[i] = [name, round(s['mag'], 1), round(s['ly'], 2), round(s['err'], 3), s['by'][0], s['hip'] or 0]
out.tofile('public/data/stars.bin')
json.dump(listed, open('public/data/stars.json', 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(keep), 'stars', len(listed), 'named')
print([v for v in listed.values() if v[2] < 16])
