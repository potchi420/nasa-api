import { AngleBetween, Body, Ecliptic, GeoMoon, GeoVector, HelioVector, Illumination, MoonPhase, type Vector } from 'astronomy-engine'
import { noon } from '../../shared/dates'

export interface PlanetSpec {
  body: Body
  name: string
  periodDays: number
  /** Drawn radius. Real sizes would make every planet invisible at this scale. */
  radius: number
  colors: [string, string, string]
  bands: number
}

export const PLANETS: PlanetSpec[] = [
  { body: Body.Mercury, name: 'Mercury', periodDays: 87.97, radius: 0.13, colors: ['#5f5852', '#9b9086', '#c9bdb0'], bands: 0 },
  { body: Body.Venus, name: 'Venus', periodDays: 224.7, radius: 0.24, colors: ['#b98a4e', '#e3c48b', '#f6e6bf'], bands: 2.5 },
  { body: Body.Earth, name: 'Earth', periodDays: 365.256, radius: 0.26, colors: ['#1c4a86', '#3d7a5a', '#ffffff'], bands: 0 },
  { body: Body.Mars, name: 'Mars', periodDays: 686.98, radius: 0.18, colors: ['#6f2f1c', '#b9552f', '#e0a077'], bands: 0 },
  { body: Body.Jupiter, name: 'Jupiter', periodDays: 4332.6, radius: 0.95, colors: ['#8d5b3d', '#d4ab82', '#f3e6d0'], bands: 9 },
  { body: Body.Saturn, name: 'Saturn', periodDays: 10759, radius: 0.78, colors: ['#a98a5a', '#dcc38f', '#f4e7c4'], bands: 7 },
  { body: Body.Uranus, name: 'Uranus', periodDays: 30687, radius: 0.5, colors: ['#6fb3bd', '#9ad5d9', '#c9eeee'], bands: 1.5 },
  { body: Body.Neptune, name: 'Neptune', periodDays: 60190, radius: 0.48, colors: ['#23439b', '#3f6bd0', '#86a9ee'], bands: 2.5 },
]

export const DAY_MS = 86_400_000

type XYZ = [number, number, number]

/** Ecliptic direction in the world's axes (y points up, out of the plane of the planets). */
function toWorld(vector: Vector, scale: (au: number) => number): XYZ {
  const { vec } = Ecliptic(vector)
  const au = Math.hypot(vec.x, vec.y, vec.z)
  const k = scale(au) / au
  return [vec.x * k, vec.z * k, -vec.y * k]
}

/** True directions, squeezed distances: Neptune is 30 times farther out than Earth, here about 5. */
export const planetAt = (body: Body, time: number): XYZ =>
  toWorld(HelioVector(body, new Date(time)), (au) => 6 * Math.sqrt(au))

export const moonOffset = (time: number, distance: number): XYZ => toWorld(GeoMoon(new Date(time)), () => distance)

export function moonPhaseName(angle: number): string {
  const names = ['new moon', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full moon', 'waning gibbous', 'last quarter', 'waning crescent']
  // The four named moments last about a day; the phases between them fill the rest.
  for (const [i, exact] of [0, 90, 180, 270].entries()) {
    const off = Math.abs(((angle - exact + 540) % 360) - 180)
    if (off < 6.5) return names[i * 2]
  }
  return names[Math.floor(angle / 90) * 2 + 1]
}

export interface DayFacts {
  moon: string
  moonLit: number
  nearest: string
  nearestMillionKm: number
  lightMinutes: number
  /** Laps Earth has made around the Sun from that day to now. */
  laps: number
  /** Planets well clear of the Sun in the sky, so they could be seen by eye. */
  visible: string[]
}

export function dayFacts(day: string, now = Date.now()): DayFacts {
  const date = noon(day)
  const others = PLANETS.filter((p) => p.body !== Body.Earth).map((p) => {
    const vector = GeoVector(p.body, date, true)
    return { ...p, au: vector.Length(), vector }
  })
  const nearest = others.reduce((a, b) => (b.au < a.au ? b : a))
  const sun = GeoVector(Body.Sun, date, true)
  const eyeVisible = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']
  return {
    moon: moonPhaseName(MoonPhase(date)),
    moonLit: Math.round(Illumination(Body.Moon, date).phase_fraction * 100),
    nearest: nearest.name,
    nearestMillionKm: Math.round(nearest.au * 149.5978707),
    lightMinutes: nearest.au * 8.316746,
    laps: (now - date.getTime()) / DAY_MS / 365.25636,
    visible: others.filter((p) => eyeVisible.includes(p.name) && AngleBetween(p.vector, sun) > 18).map((p) => p.name),
  }
}
