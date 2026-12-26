/** Everything here is worked out in metres from the middle of the Earth, on the same flattened ball that maps use. */
export const RADIUS = 6_378_137
const FLAT = 1 / 298.257223563
const E2 = FLAT * (2 - FLAT)
export type V3 = [number, number, number]
/** Latitude and longitude in degrees. */
export type Spot = { lat: number; lon: number }

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
export const smooth = (lo: number, hi: number, x: number) => { const t = clamp((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t) }
const RAD = Math.PI / 180

/** East, up and south at a place. */
export function axesOf({ lat, lon }: Spot): { east: V3; up: V3; south: V3 } {
  const a = lat * RAD, o = lon * RAD, sa = Math.sin(a), ca = Math.cos(a), so = Math.sin(o), co = Math.cos(o)
  return { east: [-so, co, 0], up: [ca * co, ca * so, sa], south: [sa * co, sa * so, -ca] }
}

export function toEarth({ lat, lon }: Spot, height: number): V3 {
  const a = lat * RAD, o = lon * RAD, s = Math.sin(a), c = Math.cos(a), n = RADIUS / Math.sqrt(1 - E2 * s * s)
  return [(n + height) * c * Math.cos(o), (n + height) * c * Math.sin(o), (n * (1 - E2) + height) * s]
}

export function fromEarth([x, y, z]: V3): Spot & { height: number } {
  const p = Math.hypot(x, y)
  let lat = Math.atan2(z, p * (1 - E2)), n = RADIUS, height = 0
  for (let i = 0; i < 5; i++) {
    const s = Math.sin(lat)
    n = RADIUS / Math.sqrt(1 - E2 * s * s)
    height = Math.abs(lat) < 1 ? p / Math.cos(lat) - n : z / s - n * (1 - E2)
    lat = Math.atan2(z, p * (1 - (E2 * n) / (n + height)))
  }
  return { lat: lat / RAD, lon: Math.atan2(y, x) / RAD, height }
}

/** Where you are when you look at a place from `dist` metres away: `pitch` is how far down you look, and `yaw` how far you have turned. */
export function seenFrom(at: Spot, height: number, dist: number, yaw: number, pitch: number): V3 {
  const { east, up, south } = axesOf(at), c = Math.cos(pitch) * dist, from = toEarth(at, height), out = [Math.sin(yaw) * c, Math.sin(pitch) * dist, Math.cos(yaw) * c]
  return [0, 1, 2].map((i) => from[i] + east[i] * out[0] + up[i] * out[1] + south[i] * out[2]) as V3
}

/** Moves a place by metres to the east and the south. Near the poles a step stays a step. */
export function moved({ lat, lon }: Spot, east: number, south: number): Spot {
  const next = clamp(lat - south / 111_320, -84.9, 84.9)
  return { lat: next, lon: wrapped(lon + east / (111_320 * Math.max(0.08, Math.cos(lat * RAD)))) }
}
export const wrapped = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180
/** Metres to the east and the south from one place to another. */
export const gapOf = (a: Spot, b: Spot): [number, number] => [wrapped(b.lon - a.lon) * 111_320 * Math.cos(((a.lat + b.lat) / 2) * RAD), (a.lat - b.lat) * 111_320]
export function farApart(a: Spot, b: Spot): number {
  const s = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, s)))
}

/** Metres from a place to the nearest point of a square of the map, given as its west, south, east and north in radians. */
export function reach({ lat, lon }: Spot, [west, south, east, north]: ArrayLike<number> & Iterable<number>): number {
  const a = lat * RAD, aside = Math.abs(wrapped(lon - (west + east) / 2 / RAD)) * RAD - (east - west) / 2
  if (aside <= 0) return Math.max(0, south - a, a - north) * 6_371_000
  // The shortest way to a line of longitude bends towards the pole.
  const near = Math.cos(aside) > 0 ? Math.atan(Math.tan(a) / Math.cos(aside)) : (Math.sign(a) * Math.PI) / 2
  return farApart({ lat, lon: 0 }, { lat: clamp(near, south, north) / RAD, lon: aside / RAD })
}
/** Metres to the horizon. Close to the ground the air is taken to be clear for this far. */
export const horizonFrom = (above: number) => Math.max(28_000, Math.sqrt(2 * 6_371_000 * Math.max(0, above)))

/** How high you are when the globe hands over to the map, in metres. The closest you can get to the globe is a little lower. */
export const HANDOVER = 230_000
/** How far down you look when nobody has tilted the view: straight down from high up, along the street at the end. */
export function tiltFor(dist: number): number {
  const l = Math.log(Math.max(1, dist))
  return 0.07 + 0.43 * smooth(Math.log(8), Math.log(400), l) + (Math.PI / 2 - 0.5) * smooth(Math.log(1500), Math.log(40_000), l)
}
/** How much of the way the globe is held comes back, from 0 near the ground to 1 at the handover. */
export const levelFor = (dist: number) => smooth(Math.log(45_000), Math.log(HANDOVER * 0.92), Math.log(Math.max(1, dist)))

/** Somewhere to go, and from how many metres away to look at it. `whole` steps back further when a tower would not fit in view. */
export type Goal = Spot & { dist: number; whole?: boolean }
/** Reads the address part that stands for a place: latitude, longitude, and how many metres away. */
export function readPlace(text: string | null): Goal | null {
  const m = text?.match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,(\d{1,6}))?$/)
  if (!m) return null
  const lat = Number(m[1]), lon = Number(m[2]), dist = clamp(Number(m[3] ?? 1200), 4, 150_000)
  return Math.abs(lat) <= 84.9 && Math.abs(lon) <= 180 ? { lat, lon, dist } : null
}
export const writePlace = (s: Spot, dist: number) => `${s.lat.toFixed(5)},${s.lon.toFixed(5)},${Math.round(clamp(dist, 4, 150_000))}`
