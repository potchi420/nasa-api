"""Makes what the preview picture of a shared link is drawn with: two fonts at fixed weights and small maps.

    python -X utf8 scripts/build-share.py

Needs fonttools, brotli and Pillow. Reads node_modules and public/textures, writes server/assets.
Anybody and Hanken Grotesk are under the SIL Open Font License.
"""
import tempfile
from pathlib import Path
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image

OUT = Path('server/assets')
FONTS = {
    'display': ('anybody', 'standard', {'wght': 760, 'wdth': 125}),
    'text': ('hanken-grotesk', 'wght', {'wght': 500}),
}
MAPS = {'earth': 'earth-base', 'moon': 'moon', 'mercury': 'mercury', 'venus': 'venus', 'mars': 'mars', 'jupiter': 'jupiter', 'saturn': 'saturn', 'uranus': 'uranus-2023', 'neptune': 'neptune', 'pluto': 'pluto'}

OUT.mkdir(exist_ok=True)
for name, (family, axes, at) in FONTS.items():
    with tempfile.TemporaryDirectory() as tmp:
        parts = []
        for part in ('latin', 'latin-ext'):
            font = TTFont(f'node_modules/@fontsource-variable/{family}/files/{family}-{part}-{axes}-normal.woff2')
            font = instantiateVariableFont(font, {a.axisTag: at.get(a.axisTag, a.defaultValue) for a in font['fvar'].axes})
            font.flavor = None
            for table in ('GSUB', 'GDEF', 'STAT', 'MVAR', 'HVAR', 'avar'):
                if table in font: del font[table]
            path = str(Path(tmp) / f'{part}.ttf')
            font.save(path)
            parts.append(path)
        Merger().merge(parts).save(OUT / f'{name}.ttf')
for name, source in MAPS.items():
    Image.open(f'public/textures/{source}.jpg').convert('RGB').resize((1024, 512), Image.LANCZOS).save(OUT / f'{name}.jpg', quality=80, optimize=True)
print(*(f'{p.name} {p.stat().st_size // 1024} KB' for p in sorted(OUT.iterdir())), sep='\n')
