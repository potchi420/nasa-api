import type { Spot } from './geo'

/** NASA's own picture of the whole Earth, for the view from high up. It goes to level 8, which is 600 metres to a dot. */
const NASA = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg'
// The 2016 picture is the free one that may be used for anything, as long as it is credited.
const CLOSER = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'
const DEEP = 8
const fill = (url: string, z: number, x: number, y: number) => url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))

/** The template the map asks with. `fetchPicture` works out where the picture really comes from. */
export const PICTURE = 'https://gibs.earthdata.nasa.gov/{z}/{y}/{x}.jpeg'
/** Which part of a level 8 picture stands in for a finer one: the picture, and where in it, from 0 to 1. */
export function parentOf(z: number, x: number, y: number) {
  const by = 2 ** Math.max(0, z - DEEP), px = Math.floor(x / by), py = Math.floor(y / by)
  return { z: Math.min(z, DEEP), x: px, y: py, left: x / by - px, top: y / by - py, share: 1 / by }
}

/** The coarse pictures, ready to be cut up. Up close, dozens of squares share the same one. */
const kept = new Map<string, Promise<ImageBitmap>>()
function coarse(z: number, x: number, y: number): Promise<ImageBitmap> {
  const key = `${z}/${x}/${y}`, old = kept.get(key)
  if (old) return old
  const picture = fetch(fill(NASA, z, x, y)).then(async (res) => { if (!res.ok) throw new Error('No picture'); return createImageBitmap(await res.blob()) })
  kept.set(key, picture)
  picture.catch(() => kept.delete(key))
  if (kept.size > 24) kept.delete(kept.keys().next().value!)
  return picture
}

/** How long a square of ground may keep the map waiting, in ms: the one that everyone waits for, and the others. */
const PATIENCE = [2200, 3000]
let quiet = 0, pause = 10_000, answered = -Infinity, first: Promise<Blob | null> | null = null
/** The closer pictures come from a free service that turns away callers in a hurry and is sometimes too busy to answer. While nobody knows if it is awake, one square asks and the others wait for that. */
async function closer(z: number, x: number, y: number, signal?: AbortSignal | null): Promise<Blob | null> {
  if (Date.now() < quiet) return null
  const ask = async (patience: number) => {
    try {
      const limit = AbortSignal.timeout(patience), res = await fetch(fill(CLOSER, z, x, y), { signal: signal ? AbortSignal.any([signal, limit]) : limit })
      if (res.ok) { const picture = await res.blob(); answered = Date.now(); pause = 10_000; return picture }
    } catch (error) { if (signal?.aborted) throw error }
    // Each time in a row it is left alone for longer.
    if (Date.now() > quiet) { quiet = Date.now() + pause; pause = Math.min(pause * 2, 300_000) }
    return null
  }
  if (Date.now() - answered < 60_000) return ask(PATIENCE[1])
  if (first) { await first.catch(() => null); return closer(z, x, y, signal) }
  first = ask(PATIENCE[0]).finally(() => { first = null })
  return first
}
/** Finds out if the service is awake, before the first square needs it. */
export function wake({ lat, lon }: Spot) {
  const n = 2 ** 10, y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2
  closer(10, Math.floor(((lon + 180) / 360) * n) % n, Math.floor(y * n)).catch(() => null)
}

/** Gets one square of the ground: the closer picture where there is one, or else a part of NASA's coarser one. */
export async function fetchPicture(url: string, options: RequestInit = {}): Promise<Response> {
  const [z, y, x] = url.match(/(\d+)\/(\d+)\/(\d+)\.jpeg$/)!.slice(1).map(Number), p = parentOf(z, x, y), jpeg = { headers: { 'Content-Type': 'image/jpeg' } }
  if (p.share === 1) return fetch(fill(NASA, z, x, y), options)
  const picture = await closer(z, x, y, options.signal)
  if (picture) return new Response(picture, jpeg)
  const whole = await coarse(p.z, p.x, p.y).catch(() => null)
  if (!whole) return new Response(null, { status: 502 })
  const c = new OffscreenCanvas(256, 256), n = whole.width, ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(whole, p.left * n, p.top * n, p.share * n, p.share * n, 0, 0, 256, 256)
  return new Response(await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), jpeg)
}
