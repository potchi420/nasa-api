"""Cuts, levels and packs the sounds of the app.

Everything here is a recording or a piece of music somebody made. This script only shortens, fades and evens out the loudness.
It writes public/audio/*.mp3 and src/sound/library.json (names, credits and lengths for the app).

  python scripts/build-audio.py <download folder> [ids...]

Needs ffmpeg on the path. Sources are downloaded once and kept in the folder you name.
"""
import concurrent.futures as cf
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'audio'
KEEP = Path(sys.argv[1])
ONLY = set(sys.argv[2:])

BUCKLEY = ('Scott Buckley', 'CC BY 4.0')
STELLAR = ('Stellardrone', 'CC BY 3.0')
CHANDRA = ('NASA/CXC/SAO/K. Arcand, SYSTEM Sounds (M. Russo, A. Santaguida)', '')
IOWA = ('NASA and the University of Iowa', 'CC BY 4.0')
MIC = 'NASA/JPL-Caltech/LANL/CNES/CNRS/ISAE-Supaéro'
REELS = 'https://archive.org/details/NasaAudioHighlightReels'
REEL = 'https://archive.org/download/NasaAudioHighlightReels/'
KSC = 'https://images-assets.nasa.gov/audio/{0}/{0}~128k.mp3'
CH = 'https://chandra.si.edu/photo/'
SB = 'https://www.scottbuckley.com.au/library/'
SD = 'https://archive.org/download/'
IA = 'https://archive.org/details/'
BEYOND = 'https://www.nasa.gov/sounds-from-beyond/'
UP = 'https://www.nasa.gov/wp-content/uploads/'

# id: kind, source, cut from and to in s, name, about, (by, licence), page, then options:
#   fade (in, out) in s; lufs; ch; q (LAME VBR quality); filt (extra ffmpeg filters); loop (crossfade in s, makes it repeat without a seam)
S = {}


def add(id, kind, src, cut, name, about, credit, page, **more):
    S[id] = dict(kind=kind, src=src, cut=cut, name=name, about=about, by=credit[0], licence=credit[1], page=page, **more)


def music(id, src, cut, title, credit, page, **more):
    add(id, 'music', src, cut, title, '', credit, page, **{'fade': (2.5, 6), 'lufs': -20, 'ch': 2, 'q': 7, **more})


music('titan', SB + 'wp-content/uploads/2018/06/sb_titan.mp3', (5, 176.4), 'Titan', BUCKLEY, SB + 'titan/', lufs=-16, q=5, fade=(0.6, 1.5),
      # Its opening is so quiet that small speakers lose it, so that part is lifted. From 68 s on it is as it was made.
      filt="volume='pow(10,if(lt(t,6),11,if(lt(t,9.5),11-2*(t-6),if(lt(t,50),4-0.037*(t-9.5),if(lt(t,68),2.5-0.139*(t-50),0))))/20)':eval=frame")
music('blue-dot', SD + 'Stellardrone-InventTheUniverse-CC-BY/Stellardrone-06-PaleBlueDot.mp3', (4, 167.5), 'Pale Blue Dot', STELLAR, IA + 'Stellardrone-InventTheUniverse-CC-BY')
music('spaces', SB + 'wp-content/uploads/2019/07/sb_monomyth_6_thespacesbetween.mp3', (1, 177), 'The Spaces Between', BUCKLEY, SB + 'the-spaces-between/', lufs=-21)
music('red-giant', SD + 'jamendo-122870/01-1043433-Stellardrone-Red%20Giant.mp3', (7, 186), 'Red Giant', STELLAR, IA + 'jamendo-122870')
music('dust', SB + 'wp-content/uploads/2023/11/ShadowsAndDust.mp3', (1, 168), 'Shadows and Dust', BUCKLEY, SB + 'shadows-and-dust/')
music('rings', SD + 'jamendo-175965/05-1537143-Stellardrone-Stellardrone%20-%2005%20-%20Between%20The%20Rings.mp3', (2, 150), 'Between the Rings', STELLAR, IA + 'jamendo-175965')
music('heliopause', SD + 'Stellardrone-InventTheUniverse-CC-BY/Stellardrone-04-ApproachingTheHeliopause.mp3', (6, 164), 'Approaching the Heliopause', STELLAR, IA + 'Stellardrone-InventTheUniverse-CC-BY')
music('millions', SD + 'Stellardrone-InventTheUniverse-CC-BY/Stellardrone-05-MillionsOfStars.mp3', (6, 150), 'Millions of Stars', STELLAR, IA + 'Stellardrone-InventTheUniverse-CC-BY')
music('ocean', SD + 'Stellardrone-InventTheUniverse-CC-BY/Stellardrone-07-AnOceanOfGalaxies.mp3', (8, 131), 'An Ocean of Galaxies', STELLAR, IA + 'Stellardrone-InventTheUniverse-CC-BY')
music('ultra-deep', SD + 'jamendo-122870/08-1043436-Stellardrone-Ultra%20Deep%20Field.mp3', (12, 172), 'Ultra Deep Field', STELLAR, IA + 'jamendo-122870')

# Places. Space carries no sound, so these are radio waves, wind and light turned into something we can hear.
add('chorus', 'take', UP + '2017/07/chorus.mp3', (0, 11.5), 'Radio waves around Earth', 'Scientists call this chorus, because it sounds like birds waking up. The Van Allen Probes picked it up in the radiation belts around Earth.', ('NASA/University of Iowa', ''), 'https://www.nasa.gov/missions/mms/nasa-listens-in-as-electrons-whistle-while-they-work/', fade=(0.6, 1.2), ch=1, lufs=-23)
add('whistlers', 'take', UP + '2017/07/whistler.mp3', (0.5, 24), 'Lightning, heard from space', 'Radio waves from lightning travel out into space and arrive as falling whistles. Recorded by the Van Allen Probes.', ('NASA/University of Iowa', ''), 'https://www.nasa.gov/missions/mms/nasa-listens-in-as-electrons-whistle-while-they-work/', fade=(1, 2), ch=1, lufs=-23)
add('sun', 'loop', UP + '2018/07/sun_sonification.wav', (6, 40), 'The Sun humming', 'Waves rolling around inside the Sun, measured for 40 days by the SOHO spacecraft and played 42,000 times faster.', ('ESA, NASA, A. Kosovichev, Stanford Experimental Physics Lab', ''), 'https://www.nasa.gov/solar-system/sounds-of-the-sun/', loop=3, ch=1, lufs=-20)
add('mars-wind', 'loop', UP + '2024/05/scam-mic-sol004-run001.wav', (0.5, 39), 'Wind on Mars', 'The real thing, recorded by the microphone on Perseverance in Jezero Crater a few days after it landed.', (MIC, ''), BEYOND, loop=4, ch=1, lufs=-20)
add('dust-devil', 'take', UP + '2024/05/pia25657.wav', (7.7, 25), 'A dust devil passing over a rover', 'In 2021 a whirlwind 25 metres wide went right over Perseverance while its microphone was on. The ticks are grains of dust.', ('NASA/JPL-Caltech/LANL/CNES/CNRS/INTA-CSIC/Space Science Institute/ISAE-Supaéro', ''), BEYOND, fade=(0.8, 1.5), ch=1, lufs=-19)
add('ingenuity', 'take', UP + '2024/05/jpl-20210506-listen-to-nasas-ingenuity-helicopter-as-it-flies-on-mars.wav', (50, 80), 'A helicopter flying on Mars', "Ingenuity's blades humming in the thin air, recorded by Perseverance from 80 metres away.", (MIC, ''), BEYOND, fade=(2, 3), ch=1, lufs=-19)
add('rover', 'take', UP + '2024/05/filtered-highlights-sol16roverdrivehighlights.wav', (34, 60), 'A rover driving on Mars', 'Six metal wheels of Perseverance rolling over the rocks of Jezero Crater in March 2021.', ('NASA/JPL-Caltech', ''), BEYOND, fade=(1, 2), ch=1, lufs=-20)
add('jupiter', 'take', 'https://space-audio.org/sounds/JupiterChorus/jov-chor.mp3', (4.6, 40), 'Radio waves at Jupiter', "The chorus of Jupiter's radiation belts, picked up by Voyager as it flew past the planet in 1979.", IOWA, 'https://space-audio.org/', fade=(1.5, 3), ch=1, lufs=-22)
add('ganymede', 'take', UP + '2024/05/e2-wave-ganymede-flyby-compressed.wav', (1, 48), 'Flying past Ganymede', 'Radio waves the Juno spacecraft heard on 7 June 2021, as it passed about 1,000 km above the largest moon there is.', ('NASA/JPL-Caltech/SwRI/Univ of Iowa', ''), BEYOND, fade=(1.5, 3), ch=1, lufs=-21)
add('saturn', 'take', 'https://space.physics.uiowa.edu/cassini/rpws/audio/SKR1/SKR-03-324.wav', (5, 50), "Saturn's radio", "Radio waves from Saturn's northern and southern lights, recorded by Cassini and brought down to where we can hear them.", IOWA, 'https://space-audio.org/', fade=(1.5, 3), ch=1, lufs=-22)
add('uranus', 'take', CH + '2026/sonify11/audio/sonify11_uranus.mp3', (0, 15), 'Uranus, turned into sound', 'A cello follows the ring around the planet. The brighter the picture, the louder the note.', (CHANDRA[0] + ', cello by Johnny Mok', ''), CH + '2026/sonify11/', fade=(0.05, 1), ch=2, lufs=-20)
add('interstellar', 'take', 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia17/pia17045/PIA17045_20130906-640.mp4', (12.3, 23.7), 'Between the stars', "The thin gas outside the Sun's bubble, ringing after two outbursts from the Sun. Voyager 1 recorded it in 2012 and 2013.", ('NASA/JPL-Caltech/University of Iowa', ''), 'https://science.nasa.gov/photojournal/voyager-captures-sounds-of-interstellar-space', fade=(0.4, 1), ch=1, lufs=-21)
add('burst', 'take', 'https://space.physics.uiowa.edu/cassini/rpws/audio/typeIII/t2003_301_11.wav', (3.9, 12.4), 'A solar flare on the radio', 'The flare of 28 October 2003, one of the strongest ever measured, as the Cassini spacecraft heard it.', IOWA, 'https://space-audio.org/', fade=(0.3, 2), ch=1, lufs=-20)

# Pictures that scientists turned into notes.
def tune(id, path, cut, name, about, **more):
    add(id, 'tune', CH + path, cut, name, about, CHANDRA, CH + '/'.join(path.split('/')[:2]) + '/', **{'fade': (0.05, 2.5), 'ch': 2, 'lufs': -19, **more})


tune('milky-way', '2020/sonify/audio/galactic_sonification.mp3', (0, 62), 'The middle of our galaxy', 'A line sweeps over a picture of it from left to right. Stars become notes, and the brightest part on the right is the giant black hole.')
tune('orion', '2026/sonify12/audio/sonify12_orion.mp3', (0, 36), 'The Orion Nebula', 'A line sweeps over the picture from left to right. The nebula plays strings and its stars a harp.')
tune('carina', '2026/sonify12/audio/sonify12_carina.mp3', (0, 36), 'The Cosmic Cliffs', 'The red cliffs are the moving bass, the blue mist above them is the windy part, and the stars are plucked.')
tune('m82', '2026/sonify12/audio/sonify12_m82.mp3', (0, 32), 'The Cigar Galaxy', 'The picture is read like a radar screen, clockwise from the top. Light farther out plays higher.')
tune('m16', '2020/sonify/audio/m16_sonification.mp3', (0, 24), 'The Pillars of Creation', 'A line sweeps over the picture from left to right. You can hear the pillars as notes that slide up and down.')
tune('crab', '2020/sonify2/audio/sonify2_crab_comp.mp3', (0, 26), 'The Crab Nebula', 'Brass plays the X-rays, strings play the visible light and woodwinds play the infrared.')
tune('m51', '2021/sonify3/audio/sonify3_m51_comp.mp3', (0, 32), 'The Whirlpool Galaxy', 'The picture is read like a radar screen, clockwise from the top. Each kind of light has its own range of notes.')
tune('m104', '2023/sonify7/audio/sonify7_m104_stacked_square.mp3', (0, 22), 'The Sombrero Galaxy', 'Read from top to bottom. The brightest places are the loudest and the highest.')
tune('m87', '2022/sonify5/audio/sonify5_m87.mp3', (0, 32), 'The black hole in M87', 'The jet of the first black hole ever photographed, in X-rays, visible light and radio waves. The loud part on the left is the black hole.')
tune('m74', '2024/sonify8/audio/sonify8_m74.mp3', (0, 34), 'The Phantom Galaxy', 'The picture is read like a radar screen, clockwise from the top. Light farther out plays higher.')
tune('cas-a', '2024/sonify9/audio/sonify9_casa.mp3', (1.5, 36), 'Cassiopeia A', 'It starts at the dead star in the middle with a triangle and moves outward. Piano is X-rays, strings and brass are warm dust.')
tune('cen-a', '2025/sonify10/audio/sonify10_cena.mp3', (0, 34), 'Centaurus A', 'X-rays are wind chimes and the wind, and the stars of the galaxy are strings.')
tune('tarantula', '2024/sonify9/audio/sonify9_30dor.mp3', (0, 32), 'The Tarantula Nebula', 'The airy part is gas heated by the winds of huge stars. The rest is cooler gas that will make new ones.')
tune('stephan', '2023/sonify7/audio/sonify7_stephan_chandra_webb_spitzer.mp3', (0, 32), "Stephan's Quintet", 'Far galaxies play a glass marimba, near stars are cymbals, and the five galaxies slide up and down.')
tune('perseus', '2022/sonify5/audio/sonify5_perseus.mp3', (0, 34), 'A black hole you can hear', 'Real pressure waves that a black hole sends through the gas of the Perseus cluster, played 57 octaves higher.', lufs=-18)
add('southern-ring', 'tune', 'https://www3.nasa.gov/specials/sounds/ring-side-by-side-Aug-3.wav', (0, 30), 'The Southern Ring Nebula', "Webb's picture in near infrared, read from left to right. Brighter light is louder, and higher up is a higher note.", ('NASA, ESA, CSA, STScI, K. Arcand (CXC/SAO), M. Russo and A. Santaguida (SYSTEM Sounds)', ''), 'https://www.nasa.gov/data-sonifications/', fade=(0.05, 2.5), ch=2, lufs=-19)

# Days that made history, and what they sounded like.
NASA = ('NASA', '')
def event(id, src, cut, name, about, **more):
    add(id, 'event', src, cut, name, about, more.pop('credit', NASA), more.pop('page', REELS), **{'fade': (0.05, 0.4), 'ch': 1, 'lufs': -17, **more})


event('sputnik', 'http://nssdc.gsfc.nasa.gov/sound/sputnik.wav', (0, 9.9), "Sputnik's beep", 'The radio signal of the first satellite. Anyone with a shortwave radio could hear it pass over.', page='https://nssdc.gsfc.nasa.gov/planetary/sound/', filt='highpass=f=220', fade=(0.3, 1.2), lufs=-20)
event('kennedy', REEL + 'Sound-Bite_JFK-Rice-1961_We-choose-to-go-to-the-moon_Quote.mp3', (0, 16.2), '"We choose to go to the Moon"', 'President Kennedy at Rice University in Houston, 12 September 1962.')
event('godspeed', REEL + 'Sound-Bite_Mercury-6_God-Speed-John-Glenn_Quote.mp3', (0, 3), '"Godspeed, John Glenn"', 'Scott Carpenter on the radio, seconds before the launch.')
event('zero-g', REEL + 'Sound-Bite_Mercury-6_Zero-G-I-Feel-Fine_Quote.mp3', (0, 5.1), '"Zero G, and I feel fine"', 'John Glenn, just after reaching orbit.')
event('ed-white', REEL + 'Sound-Bite_Ed-White-First-EVA.mp3', (0, 19.3), 'The first American spacewalk', 'Ed White and Gemini 4 on the radio, 3 June 1965.')
event('apollo-11-liftoff', REEL + 'Sound-Bite_Apollo-11-Liftoff.mp3', (0, 34.5), 'Apollo 11 lifting off', 'The countdown and launch commentary from Florida, 16 July 1969.', lufs=-18)
event('eagle', REEL + 'Sound-Bite_Apollo-11_Eagle-has-Landed_Quote.mp3', (0, 6.6), '"The Eagle has landed"', 'Neil Armstrong to Houston, 20 July 1969.')
event('one-small-step', REEL + 'Sound-Bite_Apollo-11_One-Small-Step_Quote.mp3', (0.05, 8.2), '"One small step"', 'Neil Armstrong at the foot of the ladder, 21 July 1969 in UTC.')
event('peace', REEL + 'Sound-Bite_Apollo-11_We-Came-in-peace-for-all-mankind_Quote.mp3', (0, 12.7), '"We came in peace"', 'Neil Armstrong reading the plaque on the leg of the lander.')
event('problem', REEL + 'Sound-Bite_Apollo-13_Houston-weve-had-a-problem_Quote.mp3', (0.35, 3.6), '"Houston, we\'ve had a problem"', 'The crew of Apollo 13, more than 300,000 km from home.', filt='highpass=f=260')
event('mccandless', REEL + 'Sound-Bite_STS-41B_McCandless-Heck-of-a-big-leap_Quote.mp3', (0.3, 6.6), '"A heck of a big leap for me"', 'Bruce McCandless, flying free of the shuttle with nothing holding him.', filt='highpass=f=200')
event('saturn-v', REEL + 'Launch-Sound_Saturn-V.mp3', (0, 26), 'A Saturn V taking off', 'The rocket that took people to the Moon.', lufs=-18, fade=(0.6, 6), ch=2)
event('saturn-ib', REEL + 'Launch-Sound_Saturn-I-B-5_25_1973.mp3', (4, 28), 'A Saturn IB taking off', 'The launch of the first crew to Skylab, 25 May 1973.', lufs=-18, fade=(0.8, 6), ch=2)
event('titan-ii', REEL + 'Launch-Sound_Titan-II-GT-6-Launch-12_12_1965.mp3', (43.6, 68), 'A Titan II', 'The rocket of the Gemini flights, recorded in December 1965.', lufs=-18, fade=(0.4, 6), ch=2)
event('soyuz', REEL + 'Launch-Sound_Soyuz-Launch.mp3', (16.6, 44), 'A Soyuz taking off', 'This family of rockets has carried people from Baikonur since Gagarin.', lufs=-18, fade=(0.3, 7), ch=2)
event('sts-1', REEL + 'Launch-Sound_STS-1-Launch.mp3', (0, 13.6), 'The first shuttle taking off', 'Columbia leaving the ground on 12 April 1981.', lufs=-18, fade=(0.05, 1.2), ch=2)
event('shuttle', REEL + 'Launch-Sound_Shuttle-Launch-FINALIZED.mp3', (18.5, 48), 'A space shuttle taking off', 'First the three main engines, then the boosters.', lufs=-18, fade=(0.4, 7), ch=2)
event('booms', REEL + 'Launch-Sound_Sonic-Booms.mp3', (9.6, 15.5), 'A shuttle coming home', 'Two bangs, one from the nose and one from the tail, a few minutes before it lands.', lufs=-19, fade=(0.8, 1.5))
event('falcon-9', KSC.format('KSC-20250801-AU-LMM01-0001-SpaceX_Crew_11_Live_Launch_Coverage_Blast1_Blast2-M14833'), (13927.8, 13953), 'A Falcon 9 taking off', 'Recorded next to the launch pad when Crew-11 left for the space station on 1 August 2025.', lufs=-18, fade=(0.1, 5), ch=2, page='https://images.nasa.gov/details/KSC-20250801-AU-LMM01-0001-SpaceX_Crew_11_Live_Launch_Coverage_Blast1_Blast2-M14833')
event('artemis-ii', KSC.format('KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_Causeway'), (503, 541), 'Artemis II leaving for the Moon', 'The sound reaching the crowd on the causeway in Florida, 1 April 2026.', lufs=-18, fade=(1.5, 8), ch=2, page='https://images.nasa.gov/details/KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_Causeway')
LIGO = ('LIGO Scientific Collaboration, Virgo Collaboration, GWOSC', 'CC BY 4.0')
for name, what in {'GW150914': 'The first gravitational wave', 'LVT151012': 'Two black holes colliding', 'GW151226': 'Two black holes colliding', 'GW170104': 'Two black holes colliding'}.items():
    event(name.lower(), f'https://gwosc.org/{name}data/{name}_H1_shifted.wav', (0.9, 3.1), what, "The ripple itself, as LIGO's detector in Hanford measured it. Its pitch is raised so we can hear it, and it plays three times.", credit=LIGO, page='https://gwosc.org/audio/', lufs=-18, fade=(0.25, 0.35), thrice=True)

# What you hear while you fly. It follows the speed through a filter, so it needs all its high notes.
add('flight', 'flight', KSC.format('KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_South_Beach'), (512, 540), 'The roar when you fly', 'Artemis II again, recorded on the beach by the launch pads. It gets louder and clearer the faster you go.', NASA, 'https://images.nasa.gov/details/KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_South_Beach', loop=4, ch=2, lufs=-18, q=4)

PAD = 0.2  # A loop carries a bit of itself before and after, so the seam falls inside the sound and not in the gap MP3 leaves.


def run(*args, **kw):
    return subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-y', *map(str, args)], capture_output=True, check=True, **kw)


def fetch(url: str) -> Path:
    name = re.sub(r'[^A-Za-z0-9._-]+', '_', urllib.parse.unquote(url.split('//', 1)[1]))[-150:]
    path = KEEP / name
    if not path.exists():
        req = urllib.request.Request(url, headers={'User-Agent': 'sky-app-build/1.0'})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        path.with_suffix('.part').write_bytes(data)
        path.with_suffix('.part').rename(path)
    return path


def loudness(path: Path) -> tuple[float, float]:
    out = run('-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-').stderr.decode('utf8', 'replace')
    tail = out[out.rindex('Summary:'):]
    return float(re.search(r'I:\s*(-?[\d.]+|-inf)', tail)[1]), float(re.search(r'Peak:\s*(-?[\d.]+|-inf)', tail)[1])


def build(id: str) -> tuple[str, dict]:
    s = S[id]
    a, b = s['cut']
    ch, tmp = s['ch'], KEEP / f'~{id}.wav'
    filt = [f'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts={"stereo" if ch == 2 else "mono"}']
    if s.get('filt'):
        filt.append(s['filt'])
    span, x = b - a, s.get('loop')
    graph = ','.join(filt)
    if s.get('thrice'):
        i, o = s['fade']
        graph += f',afade=t=in:d={i},afade=t=out:st={span - o}:d={o},apad=pad_dur=0.5,aloop=loop=2:size={round((span + 0.5) * 44100)}'
        span = (span + 0.5) * 3
    elif x:
        # The end fades into the beginning, which makes one round of the loop. Then a little more of it on both sides.
        size = span - x
        graph += (f',asplit=3[a][b][c];[a]atrim=0:{x},asetpts=PTS-STARTPTS[head];[b]atrim={x}:{size},asetpts=PTS-STARTPTS[mid];[c]atrim={size}:{span},asetpts=PTS-STARTPTS[tail];'
                  f'[tail][head]acrossfade=d={x}:c1=qsin:c2=qsin[seam];[seam][mid]concat=n=2:v=0:a=1,asplit=3[p][q][r];'
                  f'[p]atrim={size - PAD}:{size},asetpts=PTS-STARTPTS[pre];[r]atrim=0:{PAD},asetpts=PTS-STARTPTS[post];[pre][q][post]concat=n=3:v=0:a=1')
        span = size
    else:
        i, o = s['fade']
        graph += f',afade=t=in:d={i}:curve=hsin,afade=t=out:st={span - o}:d={o}:curve=hsin'
    # Cutting is exact because the whole piece up to there is decoded.
    src = fetch(s['src'])
    seek = max(0, a - 20)
    run('-ss', seek, '-i', src, '-filter_complex', f'[0:a]atrim={a - seek}:{b - seek},asetpts=PTS-STARTPTS,{graph}', '-c:a', 'pcm_f32le', tmp)
    level, peak = loudness(tmp)
    gain = s['lufs'] - level
    out = OUT / f'{id}.mp3'
    # Turn it up or down as a whole. Only stray peaks are held back, so quiet stays quiet.
    run('-i', tmp, '-af', f'volume={gain:.2f}dB,alimiter=limit=0.84:level=false:attack=4:release=80', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', s.get('q', 6), '-write_xing', 1, out)
    after, top = loudness(out)
    tmp.unlink()
    entry = {k: s[k] for k in ('kind', 'name', 'about', 'by', 'licence', 'page') if s[k]}
    entry['seconds'] = round(span, 2)
    if x:
        entry['loop'] = [PAD, round(span, 4)]
    print(f'{id:18s} {span:6.1f} s {level:6.1f} to {after:6.1f} LUFS, peak {top:5.1f} dB, {out.stat().st_size / 1024:6.0f} kB', flush=True)
    return id, entry


if __name__ == '__main__':
    KEEP.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    listing = ROOT / 'src' / 'sound' / 'library.json'
    listing.parent.mkdir(parents=True, exist_ok=True)
    done = json.loads(listing.read_text('utf8')) if listing.exists() else {}
    failed = []
    with cf.ThreadPoolExecutor(6) as pool:
        jobs = {pool.submit(build, id): id for id in S if not ONLY or id in ONLY}
        for job in cf.as_completed(jobs):
            try:
                id, entry = job.result()
                done[id] = entry
            except subprocess.CalledProcessError as e:
                failed.append(jobs[job])
                print(jobs[job], 'failed:', e.stderr.decode('utf8', 'replace')[-600:])
            except Exception as e:
                failed.append(jobs[job])
                print(jobs[job], 'failed:', e)
    listing.write_text(json.dumps({id: done[id] for id in S if id in done}, ensure_ascii=False, indent=1) + '\n', 'utf8', newline='\n')
    for old in OUT.glob('*.mp3'):
        if old.stem not in S:
            print('no longer used:', old.name)
    print(f'{sum(f.stat().st_size for f in OUT.glob("*.mp3")) / 1e6:.1f} MB in {len(list(OUT.glob("*.mp3")))} files', f'failed: {failed}' if failed else '')
