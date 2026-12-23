"""Builds the ground you can land on.

    python -X utf8 -I scripts/build-landings.py <cache folder> [site ...]

Pictures and heights come in square tiles of five sizes, from half a metre to 128 metres a pixel. Every size
takes its broad shapes and colours from the next larger one and adds only the finer detail of its own source,
so nothing jumps where one map ends and another begins. What is downloaded stays in the cache folder.

Sources, all public:
  Jezero     colour mosaic of the Mars 2020 map site (HiRISE, CTX), HRSC colour (ESA/DLR/FU Berlin), Viking colour,
             heights from the Mars 2020 landing maps (USGS: HiRISE 1 m, CTX 20 m) and the HRSC and MOLA blend
  Gale       colour mosaic of the MSL map site (HiRISE), CTX mosaic, Viking colour, HiRISE heights, HRSC and MOLA blend
  Apollo     LROC narrow and wide angle mosaics (NASA/GSFC/Arizona State University) through Moon Trek,
             LROC narrow angle heights, LOLA and Kaguya heights
  Rovers     NASA's own record of where each rover stood after every drive
Needs numpy, scipy, pillow and rasterio.
"""
import concurrent.futures as cf, http.client, io, json, math, os, struct, sys, threading, time, urllib.parse, urllib.request, zlib
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, median_filter, uniform_filter, zoom

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_USERAGENT='sky-app-build/1.0', GDAL_HTTP_MAX_RETRY='4', GDAL_HTTP_RETRY_DELAY='1')
import rasterio
from rasterio.enums import Resampling
from rasterio.windows import Window

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(sys.argv[1])
AGENT = {'User-Agent': 'sky-app-build/1.0'}
MARS, MOON = 3396190.0, 1737400.0
PX, POSTS, LEVELS = 512, 128, 5
SIZE = [256 * 4 ** k for k in range(LEVELS)]
MMGIS = 'https://mars.nasa.gov/mmgis-maps/'
USGS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/'
LROC = 'https://pds.mcp.nasa.gov/data/store/img/lunar_reconnaissance_orbiter/pds4/lroc/lro-l-lroc-5-rdr/LROLRC_2001/DATA/SDP/NAC_DTM/'


# ---- Fetching ----

def fetch(url: str, name: str) -> bytes | None:
    """One small file, kept. None when the server has nothing there."""
    path = CACHE / name
    for _ in range(20):
        try:
            if path.exists():
                return path.read_bytes() or None
            break
        except PermissionError:
            time.sleep(0.05)  # Someone else is just putting it there.
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40) as r:
                data = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                data = b''
                break
            time.sleep(1.5 * (attempt + 1))
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    else:
        raise RuntimeError(f'gave up on {url}')
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(f'.{threading.get_ident()}.part')
    part.write_bytes(data)
    try:
        part.replace(path)
    except PermissionError:
        part.unlink()
    return data or None


NET = cf.ThreadPoolExecutor(12)


def bilinear(a: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """a[y, x(, c)] between its pixels; coordinates count from the centre of the first one."""
    h, w = a.shape[:2]
    x, y = np.clip(x, 0, w - 1.001), np.clip(y, 0, h - 1.001)
    i, j = x.astype(np.int32), y.astype(np.int32)
    fx, fy = (x - i).astype(np.float32), (y - j).astype(np.float32)
    if a.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    return (a[j, i] * (1 - fx) + a[j, i + 1] * fx) * (1 - fy) + (a[j + 1, i] * (1 - fx) + a[j + 1, i + 1] * fx) * fy


class Tiles:
    """A web map in square tiles. 'mercator' counts its rows from the south, 'plain' is even degrees from the north west."""

    def __init__(self, name, url, kind, radius, zooms):
        self.name, self.url, self.kind, self.radius, self.zooms = name, url, kind, radius, zooms

    def scale(self, z, lat):
        if self.kind == 'mercator':
            return 2 * math.pi * self.radius * math.cos(math.radians(lat)) / 256 / 2 ** z
        return math.pi * self.radius / 256 / 2 ** z

    def spot(self, lat, lon, z):
        n = 256 * 2 ** z
        if self.kind == 'mercator':
            return (lon + 180) / 360 * n - 0.5, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - 0.5
        return (lon + 180) / 180 * n - 0.5, (90 - lat) / 180 * n - 0.5

    def tile(self, z, x, y):
        row = 2 ** z - 1 - y if self.kind == 'mercator' else y
        data = fetch(self.url.format(z=z, x=x, y=row), f'{self.name}/{z}/{x}_{row}.png')
        if not data:
            return None
        return np.asarray(Image.open(io.BytesIO(data)).convert('RGBA'))

    def sample(self, lat, lon, res):
        """Colour 0..255 and how much of it is really there, 0..1."""
        z = self.zooms[0]
        while z < self.zooms[1] and self.scale(z, float(lat.mean())) > res * 0.75:
            z += 1
        x, y = self.spot(lat, lon, z)
        x0, x1, y0, y1 = int(x.min() // 256), int((x.max() + 1) // 256), int(y.min() // 256), int((y.max() + 1) // 256)
        whole = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256, 4), np.uint8)
        spots = [(i, j) for i in range(x0, x1 + 1) for j in range(y0, y1 + 1)]
        for (i, j), t in zip(spots, NET.map(lambda s: self.tile(z, *s), spots)):
            if t is not None:
                whole[(j - y0) * 256:(j - y0 + 1) * 256, (i - x0) * 256:(i - x0 + 1) * 256] = t
        a = whole.astype(np.float32)
        a[..., 3] = np.where(a[..., :3].max(axis=2) > 2, a[..., 3] / 255, 0)
        a[..., :3] *= a[..., 3:]
        x, y = x - x0 * 256, y - y0 * 256
        gx, gy = np.gradient(x), np.gradient(y)
        out = sum(bilinear(a, x + u * gx[1] + v * gx[0], y + u * gy[1] + v * gy[0]) for u in (-0.25, 0.25) for v in (-0.25, 0.25)) / 4
        w = out[..., 3]
        return out[..., :3] / np.maximum(w, 1e-3)[..., None], np.where(w > 0.97, 1.0, 0.0).astype(np.float32)


class Even:
    """A mosaic of strips that are not equally bright, set right with the help of a coarser but even map."""

    def __init__(self, fine, wide):
        self.fine, self.wide, self.field = fine, wide, None

    def prepare(self, site, reach=13000, cell=16):
        n = 2 * reach // cell
        x = (np.arange(n) + 0.5) * cell - reach
        lat, lon = site.place(*np.meshgrid(x, x))
        r, w = self.off(lat, lon, cell)
        # A median keeps the sharp step between two strips where it is.
        half = median_filter(np.where(w > 0, r, 0)[::2, ::2], 15)
        self.site, self.reach, self.cell, self.field = site, reach, cell * 2, half

    def off(self, lat, lon, res):
        (f, w), (g, v) = self.fine.sample(lat, lon, res), self.wide.sample(lat, lon, res)
        return np.log((f[..., 0] + 3) / (g[..., 0] + 3)) * w, w * v

    def sample(self, lat, lon, res):
        f, w = self.fine.sample(lat, lon, res)
        if self.field is None or res > 40:
            return f, w
        x, z = self.site.back(lat, lon)
        u, v = (x + self.reach) / self.cell - 0.5, (z + self.reach) / self.cell - 0.5
        # It ends slowly, over three kilometres, because a sudden end shows as a square on the ground.
        last = self.field.shape[0] - 2
        inside = np.clip((np.minimum(np.minimum(u, v), np.minimum(last - u, last - v)) - 1) * self.cell / 3000, 0, 1)
        g, _ = self.wide.sample(lat, lon, res)
        here = gaussian_filter(np.log((f[..., 0] + 3) / (g[..., 0] + 3)) * w, max(2, 7 / res))
        best, miss = np.zeros_like(here), np.full_like(here, 9)
        for a, b in ((0, 0), (1.6, 0), (-1.6, 0), (0, 1.6), (0, -1.6)):
            c = bilinear(self.field, u + a, v + b)
            far = np.abs(here - c) + (0.02 if a or b else 0)
            best, miss = np.where(far < miss, c, best), np.minimum(miss, far)
        best = median_filter(best, 5) * inside
        return np.clip((f + 3) * np.exp(-best)[..., None] - 3, 0, 255), w


class Rows:
    """A huge plain raster on a server, one row after another: only the piece that is needed crosses the line."""
    wires = threading.local()
    # How far, in rows and columns, to smooth out the stripes its instrument left.
    calm = None

    def __init__(self, name, url, radius, middle=0.0, true_lat=0.0, unit='m'):
        self.name, self.kept = name, {}
        meta = CACHE / f'{name}.json'
        if not meta.exists():
            real = url
            if url.startswith('http'):
                with urllib.request.urlopen(urllib.request.Request(url, headers={**AGENT, 'Range': 'bytes=0-3'}), timeout=60) as r:
                    real = r.geturl()
            with rasterio.open('/vsicurl/' + real if real.startswith('http') else real) as d:
                first, second, last = (int(d.get_tag_item(f'BLOCK_OFFSET_0_{r}', 'TIFF', bidx=1)) for r in (0, 1, d.height - 1))
                size = np.dtype(d.dtypes[0]).itemsize
                assert d.compression is None and second - first == d.width * size and last - first == (d.height - 1) * d.width * size, f'{name} is not in plain rows'
                meta.parent.mkdir(parents=True, exist_ok=True)
                meta.write_text(json.dumps(dict(url=real, at=first, width=d.width, height=d.height, type=d.dtypes[0], t=list(d.transform)[:6], empty=d.nodata, scale=d.scales[0])))
        m = self.m = json.loads(meta.read_text())
        self.width, self.height, self.factor = m['width'], m['height'], m['scale']
        self.host, self.path = urllib.parse.urlsplit(m['url']).netloc, urllib.parse.urlsplit(m['url'])[2]
        self.wide = radius * math.cos(math.radians(true_lat)) if unit == 'm' else 180 / math.pi
        self.tall, self.middle = radius if unit == 'm' else 180 / math.pi, middle
        self.pixel = abs(m['t'][4]) if unit == 'm' else abs(m['t'][4]) * math.pi / 180 * radius

    def line(self, start, length):
        for attempt in range(6):
            wire = getattr(self.wires, self.host, None)
            try:
                if wire is None:
                    wire = http.client.HTTPSConnection(self.host, timeout=40)
                    setattr(self.wires, self.host, wire)
                wire.request('GET', self.path, headers={**AGENT, 'Range': f'bytes={start}-{start + length - 1}'})
                r = wire.getresponse()
                data = r.read()
                if r.status == 429:
                    raise SystemExit(f'{self.host} asks to wait {r.getheader("Retry-After")} seconds')
                if r.status == 206 and len(data) == length:
                    return data
            except Exception:
                pass
            setattr(self.wires, self.host, None)
            time.sleep(0.4 * (attempt + 1))
        raise RuntimeError(f'{self.name}: no answer')

    def spot(self, lat, lon):
        dx, _, x0, _, dy, y0 = self.m['t']
        far = (lon - self.middle + 540) % 360 - 180
        return (np.radians(far) * self.wide - x0) / dx - 0.5, (np.radians(lat) * self.tall - y0) / dy - 0.5

    def region(self, lat, lon, res):
        """Which rows and columns are needed, and every how many of them."""
        x, y = self.spot(lat, lon)
        step = max(1, int(res / self.pixel))
        c0, c1 = max(0, int(x.min()) - 3 * step), min(self.width, int(x.max()) + 4 * step + 1)
        r0, r1 = max(0, int(y.min()) - 3 * step), min(self.height, int(y.max()) + 4 * step + 1)
        return step, c0, r0, max(0, c1 - c0) // step, max(0, r1 - r0) // step

    def prepare(self, lat, lon, res):
        """Fetches one stretch of ground in one go, for all the tiles on it."""
        step, c0, r0, cols, rows = self.region(lat, lon, res)
        if cols < 3 or rows < 3:
            return
        key = CACHE / 'rows' / f'{self.name}_{step}_{c0}_{r0}_{cols}_{rows}.npy'
        if not key.exists():
            a = self.read(step, c0, r0, cols, rows)
            key.parent.mkdir(parents=True, exist_ok=True)
            np.save(key, np.where(np.abs(a) > 3e4, np.nan, a).astype(np.float32))
        a = np.load(key)
        there = np.isfinite(a).astype(np.float32)
        if self.calm:
            a = gaussian_filter(np.where(there > 0, a, 0), [c / step for c in self.calm])
        self.kept[step] = (c0, r0, np.where(there > 0, a, 0).astype(np.float32) * self.factor, there)

    def read(self, step, c0, r0, cols, rows):
        kind = np.dtype(self.m['type'])
        size = cols * step * kind.itemsize
        lines = NET.map(lambda r: self.line(self.m['at'] + (r * self.width + c0) * kind.itemsize, size), [r0 + step // 2 + i * step for i in range(rows)])
        out = np.empty((rows, cols), np.float32)
        for i, b in enumerate(lines):
            a = np.frombuffer(b, kind).reshape(cols, step)[:, ::max(1, step // 4)].astype(np.float32)
            bad = np.abs(a) > 3e4
            out[i] = np.where(bad.any(axis=1), np.nan, np.where(bad, 0, a).mean(axis=1))
        return out

    def sample(self, lat, lon, res):
        step = max(1, int(res / self.pixel))
        if step not in self.kept:
            return np.zeros(lat.shape, np.float32), np.zeros(lat.shape, np.float32)
        c0, r0, a, there = self.kept[step]
        x, y = self.spot(lat, lon)
        u, v = (x - c0 - (step - 1) / 2) / step, (y - r0 - step // 2) / step
        w = bilinear(there, u, v) * ((u >= 0) & (u <= a.shape[1] - 1) & (v >= 0) & (v <= a.shape[0] - 1))
        there = w > 0.99
        return np.where(there, bilinear(a, u, v), 0).astype(np.float32), there.astype(np.float32)


class Whole(Rows):
    """A smaller one, fetched as a whole, once: its server does not like being asked for many pieces."""

    def __init__(self, name, url, *more, **also):
        path = CACHE / f'{name}.tif'
        if not path.exists():
            part = path.with_suffix('.part')
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r, part.open('wb') as f:
                while block := r.read(1 << 20):
                    f.write(block)
            part.replace(path)
        super().__init__(name, str(path), *more, **also)
        self.bytes = np.memmap(path, np.uint8, 'r')

    def line(self, start, length):
        return self.bytes[start:start + length].tobytes()


class Cylinder(Rows):
    """A raster in transverse Mercator, on a cylinder that touches the globe along one meridian."""

    def spot(self, lat, lon):
        dx, _, x0, _, dy, y0 = self.m['t']
        a, b = np.radians(lat), np.radians(lon - self.middle)
        return (np.arctanh(np.cos(a) * np.sin(b)) * self.tall - x0) / dx - 0.5, (np.arctan2(np.tan(a), np.cos(b)) * self.tall - y0) / dy - 0.5


class Plate(Cylinder):
    """A grey picture kept the same way."""

    def read(self, step, c0, r0, cols, rows):
        if step > 1:
            return super().read(step, c0, r0, cols, rows)
        # Every row is needed, so whole rows come many at a time.
        out = []
        for b in NET.map(lambda r: (r, self.line(self.m['at'] + r * self.width, min(48, r0 + rows - r) * self.width)), range(r0, r0 + rows, 48)):
            out.append(np.frombuffer(b[1], np.uint8).reshape(-1, self.width)[:, c0:c0 + cols])
        return np.concatenate(out).astype(np.float32)

    def sample(self, lat, lon, res):
        f, w = super().sample(lat, lon, res)
        w = w * (f > 3)
        return np.repeat(f[..., None], 3, axis=2), w


class Squares(Rows):
    """The same for a raster cut into blocks, whose place on the map is known."""

    def __init__(self, name, url, radius, bounds):
        self.name, self.url, self.radius, self.kept, self.factor = name, url, radius, {}, 1.0
        self.x0, y0, x1, self.y1 = bounds
        with rasterio.open('/vsicurl/' + url) as d:
            self.width, self.height = d.width, d.height
        self.pixel = (x1 - self.x0) / self.width

    def spot(self, lat, lon):
        return (np.radians(lon) * self.radius - self.x0) / self.pixel - 0.5, (self.y1 - np.radians(lat) * self.radius) / self.pixel - 0.5

    def read(self, step, c0, r0, cols, rows):
        # In bands, side by side: the blocks are compressed and each connection is slow.
        band = max(1, 256 // step)
        def part(i):
            n = min(band, rows - i)
            with rasterio.open('/vsicurl/' + self.url) as d:
                return d.read(1, window=Window(c0, r0 + i * step, cols * step, n * step), out_shape=(n, cols), resampling=Resampling.nearest)
        with cf.ThreadPoolExecutor(12) as pool:
            return np.concatenate(list(pool.map(part, range(0, rows, band))))


# ---- The five places ----

def viking():
    return Tiles('viking', 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/{z}/{y}/{x}.jpg', 'plain', MARS, (2, 7))


def moon(layer, deepest):
    return Tiles(layer.replace('.', '_'), f'https://trek.nasa.gov/tiles/Moon/EQ/{layer}/1.0.0/default/default028mm/{{z}}/{{y}}/{{x}}.{"jpg" if "WAC" in layer else "png"}', 'plain', MOON, (3, deepest))


def mars_wide():
    return Rows('hrsc-mola', 'https://planetarymaps.usgs.gov/mosaic/Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif', MARS, unit='deg')


def moon_wide():
    heights = Rows('lola-kaguya', 'https://planetarymaps.usgs.gov/mosaic/LolaKaguya_Topo/Lunar_LRO_LOLAKaguya_DEMmerge_60N60S_512ppd.tif', MOON)
    heights.calm = (1.2, 3.2)
    return heights


def lroc(name, true_lat=0.0):
    return Whole(name.lower(), f'{LROC}{name}/NAC_DTM_{name}.TIF', MOON, middle=180, true_lat=true_lat)


# For every size, finest first: which pictures and which heights, best first. Each fills what those before it leave open.
def jezero():
    fine = Tiles('jezero-colour', MMGIS + 'M20/Layers/M20_HiRISE_RGB_CTX_mosaic_25cm_v7_Merge_LERC_clip/{z}/{x}/{y}.png', 'mercator', MARS, (10, 18))
    wide = Tiles('jezero-hrsc', MMGIS + 'M20/Layers/HMC_13E10_co5_colorcorrect_rect/{z}/{x}/{y}.png', 'mercator', MARS, (2, 12))
    dtm = USGS + 'mosaic/mars2020_trn/'
    hirise = Rows('jezero-1m', dtm + 'HiRISE/JEZ_hirise_soc_006_DTM_MOLAtopography_DeltaGeoid_1m_Eqc_latTs0_lon0_blend40.tif', MARS)
    ctx = Rows('jezero-20m', dtm + 'CTX/ScienceInvestigationMaps_JPL/M20_JezeroCrater_CTXDEM_20m.tif', MARS, true_lat=18.4663)
    return dict(pictures=[[fine], [fine], [fine, wide], [wide, viking()], [wide, viking()]], heights=[[hirise, ctx], [hirise, ctx], [hirise, ctx, mars_wide()], [ctx, mars_wide()], [mars_wide()]])


def gale():
    fine = Tiles('gale-colour', MMGIS + 'MSL/Layers/MSL_Gale_HiRISE-LRGB_78quads/{z}/{x}/{y}.png', 'mercator', MARS, (10, 18))
    wide = Tiles('gale-ctx', MMGIS + 'MSL/Layers/MSL_CTX_ortho_mosaic_6m/{z}/{x}/{y}.png', 'mercator', MARS, (6, 13))
    hirise = Squares('gale-4m', USGS + 'mosaic/Mars/MSL/MSL_Gale_DEM_Mosaic_1m_v3.tif.ovr', MARS, (8127993.493, -302221.075, 8160973.493, -244781.075))
    return dict(pictures=[[fine], [fine], [fine, wide], [wide, viking()], [viking()]], heights=[[hirise], [hirise], [hirise, mars_wide()], [hirise, mars_wide()], [mars_wide()]])


def apollo(close, mosaic, heights, better=None):
    # The close one was taken in the morning, like the landings, so its small craters are lit from the right side. The wide one has no shadows.
    wide = moon('LRO_WAC_Mosaic_Global_303ppd_v02', 8)
    near, fine = moon(*close), Even(moon(mosaic, 15), wide)
    middle = [better, fine] if better else [fine]
    return dict(pictures=[[near, *middle], [near, *middle], [*middle, wide], [fine, wide], [wide]], heights=[[heights, moon_wide()]] * 4 + [[moon_wide()]])


def apollo_17():
    maps = USGS + 'PDS_Derived/MAP2/images/Apollo17/'
    heights = Cylinder('apollo-17-heights', maps + 'APOLLO17_DTM_150CM.TIFF', MOON, middle=30.7)
    return apollo(('M129086118.nd.gcs', 15), 'A17_60x60km.eq', heights, Plate('apollo-17-picture', maps + 'APOLLO17_ORTHOMOSAIC_50CM.TIFF', MOON, middle=30.7))


SITES = {
    'jezero': dict(body='mars', lat=18.44462715, lon=77.45088572, make=jezero, way='M20'),
    'gale': dict(body='mars', lat=-4.589467, lon=137.441633, make=gale, way='MSL'),
    'apollo-11': dict(body='moon', lat=0.67416, lon=23.47314, make=lambda: apollo(('LRO_NAC_Apollo11_Mosaic_p', 15), 'A11_60x60km.eq', lroc('APOLLO11'))),
    'apollo-15': dict(body='moon', lat=26.13239, lon=3.6333, make=lambda: apollo(('LRO_NAC_Apollo15_Mosaic_p', 16), 'A15_60x60km.0_2.eq', lroc('APOLLO15', 26))),
    'apollo-17': dict(body='moon', lat=20.19106, lon=30.77226, make=apollo_17),
}


# ---- One site ----

class Site:
    def __init__(self, name):
        self.name, d = name, SITES[name]
        self.body, self.lat, self.lon = d['body'], d['lat'], d['lon']
        self.radius = MARS if self.body == 'mars' else MOON
        self.pictures, self.heights = (d['make']()[k] for k in ('pictures', 'heights'))
        self.route = [] if 'way' not in d else self.path(d['way'])
        self.tiles = [{} for _ in range(LEVELS)]
        self.ground = [{} for _ in range(LEVELS)]

    def place(self, x, z):
        """Latitude and longitude of a point so many metres east and south, along the round ground."""
        north, far = -z, np.hypot(x, z)
        c, lat = far / self.radius, math.radians(self.lat)
        k = np.where(far > 1e-6, np.sin(c) / np.maximum(far, 1e-6), 1 / self.radius)
        up = np.arcsin(np.clip(np.cos(c) * math.sin(lat) + north * k * math.cos(lat), -1, 1))
        return np.degrees(up), self.lon + np.degrees(np.arctan2(x * k, np.cos(c) * math.cos(lat) - north * k * math.sin(lat)))

    def back(self, lat, lon):
        """The other way round."""
        a, b, d = math.radians(self.lat), np.radians(lat), np.radians(np.asarray(lon) - self.lon)
        c = np.arccos(np.clip(math.sin(a) * np.sin(b) + math.cos(a) * np.cos(b) * np.cos(d), -1, 1))
        k = np.where(c > 1e-9, c / np.maximum(np.sin(c), 1e-12), 1) * self.radius
        return k * np.cos(b) * np.sin(d), -k * (math.cos(a) * np.sin(b) - math.sin(a) * np.cos(b) * np.cos(d))

    def path(self, mission):
        """Where the rover stood at the end of every drive: sol, metres east, metres south, heading, pitch and roll."""
        data = fetch(f'{MMGIS}{mission}/Layers/json/{mission}_waypoints.json', f'{mission}_waypoints.json')
        out = []
        for f in json.loads(data)['features']:
            p = f['properties']
            x, z = self.back(p['lat'], p['lon'])
            row = [int(p['sol']), round(float(x), 1), round(float(z), 1), round(p['yaw'] % 360), round(p['pitch'], 1), round(p['roll'], 1)]
            if out and out[-1][0] == row[0]:
                out[-1] = row
            elif not out or out[-1][1:] != row[1:]:
                out.append(row)
        return out

    def wanted(self, k):
        """Tiles of one size: a square around a landing, or a strip along a drive."""
        size = SIZE[k]
        if not self.route:
            reach = (4, 3, 3, 2, 2)[k]
            return [(i, j) for i in range(-reach, reach) for j in range(-reach, reach)]
        out = set()
        near = {0: 150, 1: 850}.get(k)
        for a, b in zip(self.route[:1] + self.route, self.route):
            n = max(1, int(math.hypot(b[1] - a[1], b[2] - a[2]) / 40))
            for s in range(n + 1):
                x, z = a[1] + (b[1] - a[1]) * s / n, a[2] + (b[2] - a[2]) * s / n
                if near is None:
                    i, j = round(x / size), round(z / size)
                    out.update((i + u, j + v) for u in range(-2, 2) for v in range(-2, 2))
                    continue
                for i in range(math.floor((x - near) / size), math.floor((x + near) / size) + 1):
                    for j in range(math.floor((z - near) / size), math.floor((z + near) / size) + 1):
                        if math.hypot(max(i * size - x, 0, x - (i + 1) * size), max(j * size - z, 0, z - (j + 1) * size)) <= near:
                            out.add((i, j))
        return sorted(out)

    def window(self, k, kind, i0, j0, n):
        """A square of n by n pixels (or heights) of one size, starting at a pixel; from the next size where it has no tile."""
        store, per = (self.tiles if kind == 'picture' else self.ground)[k], PX if kind == 'picture' else POSTS
        out = np.zeros((n, n, 3) if kind == 'picture' else (n, n), np.float32)
        for a in range(i0 // per, (i0 + n - 1) // per + 1):
            for b in range(j0 // per, (j0 + n - 1) // per + 1):
                x0, x1, y0, y1 = max(i0, a * per), min(i0 + n, (a + 1) * per), max(j0, b * per), min(j0 + n, (b + 1) * per)
                t = store.get((a, b))
                if t is not None:
                    piece = t[y0 - b * per:y1 - b * per, x0 - a * per:x1 - a * per]
                elif k + 1 < LEVELS:
                    piece = self.larger(k, kind, x0, y0, x1 - x0, y1 - y0)
                else:
                    continue
                out[y0 - j0:y1 - j0, x0 - i0:x1 - i0] = piece
        return out

    def larger(self, k, kind, x0, y0, w, h):
        """The next size up, drawn at this one's scale."""
        i0, j0 = math.floor(x0 / 4) - 3, math.floor(y0 / 4) - 3
        n = max(math.ceil((x0 + w) / 4) - i0, math.ceil((y0 + h) / 4) - j0) + 3
        a = self.window(k + 1, kind, i0, j0, n)
        bands = [a[..., c] for c in range(3)] if kind == 'picture' else [a]
        wide = [np.asarray(Image.fromarray(b).resize((n * 4, n * 4), Image.BICUBIC)) for b in bands]
        u, v = x0 - i0 * 4, y0 - j0 * 4
        cut = [b[v:v + h, u:u + w] for b in wide]
        return np.stack(cut, axis=2) if kind == 'picture' else cut[0]

    def grid(self, k, i, j, per, margin):
        px = SIZE[k] / per
        x = i * SIZE[k] + (np.arange(-margin, per + margin) + 0.5) * px
        z = j * SIZE[k] + (np.arange(-margin, per + margin) + 0.5) * px
        return self.place(*np.meshgrid(x, z)), px

    def tones(self):
        """How much brighter each further source of the widest map has to be to go with the first."""
        x = (np.arange(256) - 127.5) * 1024
        lat, lon = self.place(*np.meshgrid(x, x))
        seen = [s.sample(lat, lon, 1024) for s in self.pictures[-1]]
        f, w = seen[0]
        both = [w * v for _, v in seen]
        return [np.array([(f[..., c] * b).sum() / max(1, (g[..., c] * b).sum()) for c in range(3)], np.float32) if b.sum() > 500 else np.ones(3, np.float32) for (g, _), b in zip(seen, both)]

    @staticmethod
    def feather(there, wide):
        """1 inside, down to 0 at the edge of what is there."""
        if there.min() > 0:
            return there
        t = np.minimum(distance_transform_edt(there > 0) / wide, 1).astype(np.float32)
        return t * t * (3 - 2 * t)

    def picture(self, k, i, j):
        margin, blur = 48, 10
        (lat, lon), px = self.grid(k, i, j, PX, margin)
        inner = slice(margin, -margin)
        out, have = np.zeros((*lat.shape, 3), np.float32), np.zeros(lat.shape, np.float32)
        for n, source in enumerate(self.pictures[k]):
            f, w = source.sample(lat, lon, px)
            if k == LEVELS - 1:
                detail, soft = f * self.gain[n], self.feather(w, 40) if n + 1 < len(self.pictures[k]) else w
            else:
                # Parts of a mosaic are in colour and parts are grey: each is compared with its own surroundings.
                coloured = (uniform_filter((np.ptp(f, axis=2) > 5).astype(np.float32), 9) > 0.5).astype(np.float32)
                detail, soft = np.zeros_like(f), np.zeros_like(w)
                for part in (coloured * w, (1 - coloured) * w):
                    if part.max() == 0:
                        continue
                    g = gaussian_filter(part, blur)
                    for c in range(3):
                        around = gaussian_filter(f[..., c] * part, blur) / np.maximum(g, 1e-3)
                        detail[..., c] = np.where(part > 0, np.clip((f[..., c] + 8) / (around + 8), 0.25, 3.2) - 1, detail[..., c])
                    soft += self.feather(part, 36)
            add = soft * (1 - have)
            out += detail * add[..., None]
            have += add
            if have[inner, inner].min() > 0.995:
                break
        if k < LEVELS - 1:
            base = self.larger(k, 'picture', i * PX - margin, j * PX - margin, PX + 2 * margin, PX + 2 * margin)
            calm = np.stack([gaussian_filter(base[..., c], blur) for c in range(3)], axis=2)
            out = base + (calm - base) * have[..., None] + calm * out
        return np.clip(out, 0, 255)[inner, inner].astype(np.float16)

    def height(self, k, i, j):
        margin, blur = 24, 5
        (lat, lon), px = self.grid(k, i, j, POSTS, margin)
        inner, n = slice(margin, -margin), POSTS + 2 * margin
        if k == LEVELS - 1:
            return self.heights[k][0].sample(lat, lon, px)[0][inner, inner]
        out, have = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
        for source in self.heights[k]:
            f, w = source.sample(lat, lon, px)
            if w.max() == 0:
                continue
            g = gaussian_filter(w, blur)
            add = self.feather(w, 16) * (1 - have)
            out += (f - gaussian_filter(f * w, blur) / np.maximum(g, 1e-3)) * add
            have += add
            if have[inner, inner].min() > 0.995:
                break
        base = self.larger(k, 'height', i * POSTS - margin, j * POSTS - margin, n, n)
        return (base + (gaussian_filter(base, blur) - base) * have + out)[inner, inner]

    def prepare(self, k):
        """Heights for all tiles of one size are fetched together."""
        size, per = SIZE[k], SIZE[k] / POSTS
        xs, zs = [i for i, _ in self.wanted(k)], [j for _, j in self.wanted(k)]
        x, z = (np.linspace(min(v) * size - 26 * per, (max(v) + 1) * size + 26 * per, 40) for v in (xs, zs))
        lat, lon = self.place(*np.meshgrid(x, z))
        for source in self.heights[k]:
            source.prepare(lat, lon, per)
        for source in self.pictures[k]:
            if isinstance(source, Plate):
                source.prepare(lat, lon, size / PX)

    def build(self):
        started, folder = time.time(), ROOT / 'public' / 'ground' / self.name
        folder.mkdir(parents=True, exist_ok=True)
        lists = [None] * LEVELS
        self.gain = self.tones()
        for source in {id(p): p for ps in self.pictures for p in ps if isinstance(p, Even)}.values():
            source.prepare(self)
        with cf.ThreadPoolExecutor(5) as crew:
            for k in reversed(range(LEVELS)):
                lists[k] = self.wanted(k)
                self.prepare(k)
                print(f'{self.name}: size {k}, heights here, {time.time() - started:.0f} s', flush=True)
                made = list(crew.map(lambda t: (t, self.picture(k, *t), self.height(k, *t)), lists[k]))
                for t, p, h in made:
                    self.tiles[k][t], self.ground[k][t] = p, h
                print(f'{self.name}: size {k}, {len(made)} tiles, {time.time() - started:.0f} s', flush=True)
        zero = float(self.window(0, 'height', 0, 0, 2).mean())
        grey = self.body == 'moon'
        self.white = max(60.0, float(np.percentile(np.concatenate([t[::16, ::16, 0].ravel() for ts in self.tiles for t in ts.values()]), 99.8)) * 1.3) if grey else 0
        for old in folder.glob('*.bin'):
            old.unlink()
        total = 0
        for k in range(LEVELS):
            step = SIZE[k] / POSTS / 80
            for (i, j) in lists[k]:
                total += self.save(folder / f'{k}_{i}_{j}.bin', self.tiles[k][i, j], self.ground[k][i, j] - zero, step)
        about = dict(body=self.body, lat=self.lat, lon=self.lon, elevation=round(zero, 1), tiles=[[list(t) for t in ts] for ts in lists])
        if self.route:
            about['route'] = self.route
        (ROOT / 'public' / 'ground' / f'{self.name}.json').write_text(json.dumps(about, separators=(',', ':')), newline='\n')
        print(f'{self.name}: done, {sum(map(len, lists))} tiles, {total / 1e6:.1f} MB, ground at {zero:.0f} m, {time.time() - started:.0f} s', flush=True)

    def save(self, path, picture, heights, step):
        grey = self.white > 0
        if grey:
            # These count light evenly, and the Moon is dark: spread its greys the way screens do.
            v = np.clip(picture[..., 1] / self.white, 0, 1)
            picture = np.repeat((255 * np.where(v < 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055) + 0.5).astype(np.uint8)[..., None], 3, axis=2)
        else:
            # Whatever moved between the camera's three colours has a rainbow edge, the rover itself most of all. Colour is kept only where it is wider than that.
            picture = picture.astype(np.float32)
            light = picture @ np.array([0.3, 0.59, 0.11], np.float32)
            for c in range(3):
                tint = (picture[..., c] - light).reshape(PX // 4, 4, PX // 4, 4).mean((1, 3))
                tint = gaussian_filter(median_filter(tint, 11, mode='nearest'), 1)
                picture[..., c] = light + zoom(np.pad(tint, 1, 'edge'), 4, order=1, grid_mode=True, mode='nearest')[4:-4, 4:-4]
        image = Image.fromarray(np.clip(np.round(picture), 0, 255).astype(np.uint8))
        shot = io.BytesIO()
        image.save(shot, 'WEBP', quality=78 if grey else 62, method=6)
        q = np.round(heights / step).astype(np.int64)
        middle = int(np.median(q))
        q -= middle
        left, up = np.zeros_like(q), np.zeros_like(q)
        left[:, 1:], up[1:] = q[:, :-1], q[:-1]
        corner = np.zeros_like(q)
        corner[1:, 1:] = q[:-1, :-1]
        rest = q - (left + up - corner)
        folded = np.where(rest >= 0, rest * 2, -rest * 2 - 1).astype(np.int64)
        assert folded.max() < 65536, f'{path.name}: too steep'
        folded = folded.astype(np.uint16).ravel()
        pack = zlib.compressobj(9, zlib.DEFLATED, -15)
        packed = pack.compress((folded & 255).astype(np.uint8).tobytes() + (folded >> 8).astype(np.uint8).tobytes()) + pack.flush()
        data = struct.pack('<Iif', len(shot.getvalue()), middle, step) + shot.getvalue() + packed
        path.write_bytes(data)
        return len(data)


if __name__ == '__main__':
    for site in sys.argv[2:] or SITES:
        Site(site).build()
