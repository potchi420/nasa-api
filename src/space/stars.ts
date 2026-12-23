import type { Body } from './bodies'
import { fromEquator, type Vec } from './ephemeris'

export const LY = 9.4607304725808e12 // km
const YEAR_MS = 31_557_600_000
const SUN_KM = 695_700

export interface Star {
  id: string
  name: string
  /** As bright as it looks from Earth, in magnitudes. Below about 6 you can see it by eye. */
  mag: number
  ly: number
  /** The survey's own uncertainty in the distance, in light-years. */
  err: number
  by: 'Gaia' | 'Hipparcos' | 'the Exoplanet Archive'
  /** Another name it goes by, such as 55 Cnc. */
  alias?: string
  /** Row in the star file, for its place, true brightness and colour. */
  row: number
}
export interface Catalogue {
  count: number
  /** Light-years from the Sun, along the world's axes. */
  at: Float32Array
  /** Magnitude it would have from 32.6 light-years. */
  absolute: Float32Array
  colour: Float32Array
  named: Star[]
  byId: Map<string, Star>
}

type Row = [name: string, mag: number, ly: number, err: number, by: string, hip: number]
export const starId = (name: string) => `star-${name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`

export function readStars(buffer: ArrayBuffer, names: Record<string, Row>): Catalogue {
  const view = new DataView(buffer), count = buffer.byteLength / 16
  const at = new Float32Array(count * 3), absolute = new Float32Array(count), colour = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const o = i * 16
    at.set(fromEquator(view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true)), i * 3)
    absolute[i] = view.getInt16(o + 12, true) / 100
    colour[i] = view.getInt16(o + 14, true) / 100
  }
  const byId = new Map<string, Star>()
  // Listed nearest first, so when two share a name the nearer one keeps it.
  for (const [row, [name, mag, ly, err, by]] of Object.entries(names)) {
    const id = starId(name)
    if (!byId.has(id)) byId.set(id, { id, name, mag, ly, err, by: by === 'G' ? 'Gaia' : by === 'H' ? 'Hipparcos' : 'the Exoplanet Archive', row: Number(row) })
  }
  return { count, at, absolute, colour, named: [...byId.values()], byId }
}

let asked: Promise<Catalogue | null> | null = null
export function loadStars(): Promise<Catalogue | null> {
  asked ??= Promise.all([fetch('/data/stars.bin').then((r) => r.arrayBuffer()), fetch('/data/stars.json').then((r) => r.json())])
    .then(([buffer, names]) => readStars(buffer, names)).catch(() => { asked = null; return null })
  return asked
}

export const starAt = (c: Catalogue, row: number): Vec => [c.at[row * 3] * LY, c.at[row * 3 + 1] * LY, c.at[row * 3 + 2] * LY]

/** Surface temperature from colour (Ballesteros 2012). */
export const heat = (bv: number) => 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
/** Radius in Suns, from how much light it gives off and how hot it is. An estimate, good to a few tens of percent. */
export function girth(absolute: number, bv: number): number {
  const t = Math.min(40_000, Math.max(2600, heat(bv))), x = Math.log10(t) - 4
  const unseen = -8.499 * x ** 4 + 13.421 * x ** 3 - 8.131 * x ** 2 - 3.901 * x - 0.438
  return Math.sqrt(10 ** (-0.4 * (absolute + unseen - 4.74))) * (5772 / t) ** 2
}
/** Everything it gives off in Suns, warmth included. Red dwarfs shine mostly in light we can't see. */
export const allLight = (absolute: number, bv: number) => girth(absolute, bv) ** 2 * (Math.min(40_000, Math.max(2600, heat(bv))) / 5772) ** 4
/** The colour a star's light looks to the eye, pushed a little so the differences show. */
export function glow(bv: number): string {
  const stops: [number, [number, number, number]][] = [[-0.3, [150, 182, 255]], [0, [196, 214, 255]], [0.4, [248, 246, 255]], [0.65, [255, 238, 208]], [1, [255, 208, 150]], [1.5, [255, 172, 104]], [2, [255, 138, 78]]]
  const v = Math.min(2, Math.max(-0.3, bv)), i = Math.max(1, stops.findIndex(([x]) => x >= v))
  const [a, from] = stops[i - 1], [b, to] = stops[i], f = (v - a) / (b - a)
  return `#${from.map((c, k) => Math.round(c + (to[k] - c) * f).toString(16).padStart(2, '0')).join('')}`
}

const HUE = (t: number) => (t > 9500 ? 'blue-white' : t > 7200 ? 'white' : t > 6000 ? 'yellow-white' : t > 5200 ? 'yellow' : t > 3900 ? 'orange' : 'red')
const digits = (n: number, d: number) => n.toLocaleString('en', { maximumFractionDigits: d })

export function starBody(c: Catalogue, star: Star): Body {
  const absolute = c.absolute[star.row], bv = c.colour[star.row], size = girth(absolute, bv), t = heat(bv), hue = HUE(t), an = hue === 'orange' ? 'An' : 'A'
  const what = size < 0.05 ? 'The dense, hot core left behind by a dead star, about the size of a planet.'
    : size > 60 ? `A huge ${hue} star, swollen to ${digits(size, 0)} times the width of the Sun.`
    : size > 6 ? `${an} ${hue} giant, about ${digits(size, 0)} times as wide as the Sun.`
    : size < 0.65 && t < 4200 ? 'A red dwarf, smaller, cooler and much dimmer than the Sun. Most stars are like this.'
    : size > 0.8 && size < 1.3 && t > 5200 && t < 6300 ? 'A star much like the Sun.'
    : `${an} ${hue} star, ${size > 1 ? `about ${digits(size, 1)} times as wide as the Sun` : `about ${digits(size * 100, 0)}% as wide as the Sun`}.`
  const light = 10 ** (0.4 * (4.83 - absolute))
  return {
    id: star.id, name: star.name, kind: 'distant', radiusKm: Math.max(0.008, size) * SUN_KM, color: glow(bv), about: what,
    facts: [
      ['Surface', `About ${digits(Math.round((t - 273) / 100) * 100, 0)} °C`],
      ['Gives off', light >= 1 ? `${digits(light, light < 10 ? 1 : 0)} times the Sun's light` : `${digits(light * 100, light < 0.01 ? 3 : 1)}% of the Sun's light`],
      ['By eye', star.mag <= 6 ? 'Visible in a dark sky' : 'Too faint without a telescope'],
    ],
    mapNote: `Its place comes from ${star.by === 'the Exoplanet Archive' ? "NASA's Exoplanet Archive" : `ESA's ${star.by} mission`}. Its size and heat are estimates from its colour and brightness, and its surface is imagined.`,
  }
}

export type Birthday =
  | { kind: 'star'; star: Star; years: number; /** How long after the date its light set out, in years. Negative is before. */ off: number; left: number }
  /** Too recent: the light has not reached the first star yet. */
  | { kind: 'early'; years: number; reaches: number; next: Star }

export const yearsSince = (day: string, now: number) => (now - Date.parse(`${day}T12:00:00Z`)) / YEAR_MS

/** The star whose light set out around that day and is reaching Earth now. */
export function birthdayStar(day: string, now: number, named: Star[]): Birthday | null {
  const years = yearsSince(day, now)
  if (years < -0.01 || !named.length) return null
  const nearest = named.reduce((a, b) => (b.ly < a.ly ? b : a))
  if (years < nearest.ly - 0.25) return { kind: 'early', years: Math.max(0, years), next: nearest, reaches: Date.parse(`${day}T12:00:00Z`) + nearest.ly * YEAR_MS }
  let best: Star | null = null, score = Infinity
  for (const star of named) {
    const off = Math.abs(star.ly - years)
    if (off > 1.6) continue
    // A close match matters most, then being able to go outside and see it, then having a proper name.
    const s = off * 2.2 + star.err * 0.7 + Math.max(0, star.mag - 2.5) * 0.28 + (star.mag > 6 ? 0.8 : 0) + (/\d{3}|^(HD|HR|HIP|G |LP|LHS)/.test(star.name) ? 0.7 : 0)
    if (s < score) { score = s; best = star }
  }
  return best && { kind: 'star', star: best, years, off: years - best.ly, left: now - best.ly * YEAR_MS }
}
