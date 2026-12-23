"""Builds the cosmic events: gamma-ray bursts and gravitational waves by date.

  python scripts/build-cosmic.py <folder>

The folder holds fermi.xml and batse.xml (HEASARC's fermigbrst and batsegrb tables) and gw.json (the GWTC event list from
gwosc.org). Writes public/data/cosmic.json:
  bursts: [time in seconds since 1970, ra, dec, seconds it lasted, energy received in 1e-7 erg per cm2, "Fermi" or "Compton"]
  waves: [name, time in seconds since 1970, light-years, its uncertainty, first mass, second mass, mass left], masses in Suns
"""
import json
import math
import sys

from votable import read_votable

src = sys.argv[1].rstrip('/') + '/'
ok = lambda *v: all(x is not None and math.isfinite(x) for x in v)
num = lambda x: float(f'{x:.3g}') if ok(x) else None

bursts = []
for r in read_votable(src + 'fermi.xml'):
    if ok(r['ra'], r['dec'], r['trigger_time']):
        bursts.append([round((r['trigger_time'] - 40587) * 86400), round(r['ra'], 1), round(r['dec'], 1), num(r['t90']), num(r['fluence'] * 1e7), 'Fermi'])
for r in read_votable(src + 'batse.xml'):
    if ok(r['ra'], r['dec'], r['day_trigger'], r['seconds_trigger']):
        got = sum(r[f'fluence_{i}'] for i in range(1, 5) if ok(r[f'fluence_{i}']))
        bursts.append([round((r['day_trigger'] - 587) * 86400 + r['seconds_trigger']), round(r['ra'], 1), round(r['dec'], 1), num(r['t90']), num(got * 1e7) or None, 'Compton'])
bursts.sort(key=lambda b: b[0])

# The same signal appears once per catalogue. Keep the latest analysis.
latest = {}
for e in json.load(open(src + 'gw.json', encoding='utf8'))['events'].values():
    if not e.get('luminosity_distance') or not e.get('mass_1_source') or not e.get('mass_2_source') or (e.get('p_astro') or 1) < 0.9:
        continue
    old = latest.get(e['commonName'])
    if not old or (e['catalog.shortName'], e['version']) > (old['catalog.shortName'], old['version']):
        latest[e['commonName']] = e
waves = []
for name, e in latest.items():
    # Undo the stretch of space, which the "luminosity distance" includes.
    ly = lambda mpc: mpc * 3.26156e6 / (1 + (e.get('redshift') or 0))
    loose = max(abs(e.get('luminosity_distance_lower') or 0), abs(e.get('luminosity_distance_upper') or 0))
    waves.append([name, round(e['GPS'] + 315964800 - 18), num(ly(e['luminosity_distance'])), num(ly(loose)), num(e['mass_1_source']), num(e['mass_2_source']), num(e.get('final_mass_source'))])
waves.sort(key=lambda w: w[1])
json.dump({'bursts': bursts, 'waves': waves}, open('public/data/cosmic.json', 'w', newline='\n'), separators=(',', ':'))
print(len(bursts), 'bursts,', len(waves), 'waves;', waves[0], bursts[0], bursts[-1])
