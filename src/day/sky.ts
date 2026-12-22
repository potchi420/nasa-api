import { AngleBetween, Body, GeoVector, Illumination, MoonPhase } from 'astronomy-engine'
import { noon } from '../../shared/dates'

const OTHERS = [Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn, Body.Uranus, Body.Neptune]
const DAY_MS = 86_400_000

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
  const others = OTHERS.map((body) => {
    const vector = GeoVector(body, date, true)
    return { name: String(body), au: vector.Length(), vector }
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
