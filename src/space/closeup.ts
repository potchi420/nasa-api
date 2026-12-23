import { fillGaps, type Source } from './gaps'
import { getState } from './store'

/** A sharp picture of the part of a globe you are looking at, fetched once you are close enough to need it. */
export interface Patch {
  image: HTMLCanvasElement | HTMLImageElement
  /** West edge and south edge, then width and height, as shares of the whole map. */
  box: [number, number, number, number]
}

/** NASA's Trek maps come in tiles: two across and one down at the first level, doubling each time. */
const TREK: Record<string, { url: string; deepest: number }> = {
  mars: { url: 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm', deepest: 7 },
  moon: { url: 'https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm', deepest: 8 },
}
const GIBS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&SRS=EPSG:4326&FORMAT=image/jpeg'
export const hasCloseUp = (id: string) => id === 'earth' || id in TREK

function load(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((done, fail) => {
    const image = new Image()
    signal.addEventListener('abort', () => { image.src = ''; fail(new Error('cancelled')) }, { once: true })
    image.crossOrigin = 'anonymous'
    image.onload = () => done(image)
    image.onerror = () => fail(new Error('failed'))
    image.src = url
  })
}

/** Which tiles cover the view: the deepest level that fits in the given number of pixels. */
export function tilesFor(lat: number, lon: number, span: number, wide: number, pixels: number, deepest: number) {
  let z = deepest
  while (z > 2 && Math.max(span, wide) / (180 / 2 ** z / 256) > pixels) z--
  const size = 180 / 2 ** z, down = 2 ** z
  const left = Math.floor((lon - wide / 2 + 180) / size), right = Math.floor((lon + wide / 2 + 180) / size)
  const top = Math.max(0, Math.floor((90 - lat - span / 2) / size)), bottom = Math.min(down - 1, Math.floor((90 - lat + span / 2) / size))
  return { z, left, top, across: Math.min(right - left + 1, down * 2), rows: bottom - top + 1, down }
}

/** `span` is how many degrees of latitude are in view; `wide` the same for longitude. */
export async function loadPatch(id: string, lat: number, lon: number, span: number, wide: number, pixels: number, signal: AbortSignal): Promise<Patch | null> {
  if (id === 'earth') {
    const photo = getState().earthPhoto
    // The picture service can't cross the date line in one go, so slide the box off it.
    const w = Math.min(wide, 360), h = Math.min(span, 180)
    const west = Math.max(-180, Math.min(180 - w, lon - w / 2)), south = Math.max(-90, Math.min(90 - h, lat - h / 2))
    const k = pixels / Math.max(w, h)
    const ask = (query: string) => load(`${GIBS}${query}&BBOX=${west.toFixed(4)},${south.toFixed(4)},${(west + w).toFixed(4)},${(south + h).toFixed(4)}&WIDTH=${Math.round(w * k)}&HEIGHT=${Math.round(h * k)}`, signal)
    const take = (s: Source) => ask(`&LAYERS=${s.layer}&TIME=${s.day}`)
    const image = photo ? (await fillGaps(await take(photo), photo.spares, take)).image : await ask('&LAYERS=BlueMarble_NextGeneration')
    return { image, box: [(west + 180) / 360, (south + 90) / 180, w / 360, h / 180] }
  }
  const trek = TREK[id]
  if (!trek) return null
  const { z, left, top, across, rows, down } = tilesFor(lat, lon, span, wide, pixels, trek.deepest)
  const canvas = document.createElement('canvas')
  canvas.width = across * 256
  canvas.height = rows * 256
  const ctx = canvas.getContext('2d')!
  const jobs: Promise<void>[] = []
  for (let y = 0; y < rows; y++) for (let x = 0; x < across; x++) {
    const column = (((left + x) % (down * 2)) + down * 2) % (down * 2)
    jobs.push(load(`${trek.url}/${z}/${top + y}/${column}.jpg`, signal).then((tile) => ctx.drawImage(tile, x * 256, y * 256)))
  }
  const failed = (await Promise.allSettled(jobs)).some((j) => j.status === 'rejected')
  if (failed || signal.aborted) return null
  const west = (((left % (down * 2)) + down * 2) % (down * 2)) / (down * 2)
  return { image: canvas, box: [west, 1 - (top + rows) / down, across / (down * 2), rows / down] }
}
