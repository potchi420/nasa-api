import type { Body } from './bodies'
import { AU, cross, DAY_MS, unit, type Vec } from './ephemeris'
import type { Catalogue, Star } from './stars'

/** A planet of another star, as NASA's Exoplanet Archive has it. */
export interface World {
  id: string
  name: string
  star: string
  au: number
  days: number
  e: number
  /** In Earths. */
  radius: number | null
  mass: number | null
  /** Kelvin, if it had no air to trap warmth. */
  heat: number | null
  /** Year and month it was published, such as 2016-08. A month of 00 means only the year is known. */
  found: string
  how: string
}
type Row = [name: string, au: number | null, days: number | null, e: number, radius: number | null, mass: number | null, heat: number | null, found: string, how: string]
export type Systems = Map<string, World[]>

export const worldId = (name: string) => `exo-${name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`

/** Files the planets under their stars, nearest orbit first. Also teaches the star its other name, for search. */
export function readWorlds(rows: Record<string, [string, Row[]]>, stars: Catalogue): Systems {
  const byName = new Map(stars.named.map((s) => [s.name, s]))
  const out: Systems = new Map()
  for (const [name, [host, planets]] of Object.entries(rows)) {
    const star = byName.get(name)
    if (!star) continue
    if (host !== name) star.alias = host
    out.set(star.id, planets.filter((p) => p[1] && p[2]).map(([title, au, days, e, radius, mass, heat, found, how]) =>
      ({ id: worldId(title), name: title, star: star.id, au: au!, days: days!, e: Math.min(e, 0.95), radius, mass, heat, found, how })).sort((a, b) => a.au - b.au))
  }
  return out
}

let asked: Promise<Record<string, [string, Row[]]> | null> | null = null
export const loadWorlds = () => (asked ??= fetch('/data/planets.json').then((r) => r.json()).catch(() => { asked = null; return null }))

/** The same number every time for the same name, from 0 to 1. */
export function lot(name: string): number {
  let h = 2166136261
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

/** Nobody has measured which way most of these orbits lean, so each star gets one tilt for all its planets. */
function plane(star: string): [Vec, Vec] {
  const lean = 0.15 + lot(star) * 0.5, turn = lot(`${star}/turn`) * 2 * Math.PI
  const north: Vec = [Math.sin(lean) * Math.cos(turn), Math.cos(lean), Math.sin(lean) * Math.sin(turn)]
  const x = unit(cross(north, [0, 0, 1])), y = cross(north, x)
  return [x, y]
}

export function worldAt(w: World, time: number): Vec {
  const [x, y] = plane(w.star), lean = lot(`${w.name}/peri`) * 2 * Math.PI
  const m = ((time / DAY_MS / w.days + lot(w.name)) % 1) * 2 * Math.PI
  let E = m + w.e * Math.sin(m)
  for (let i = 0; i < 12; i++) E -= (E - w.e * Math.sin(E) - m) / (1 - w.e * Math.cos(E))
  const a = w.au * AU * (Math.cos(E) - w.e), b = w.au * AU * Math.sqrt(1 - w.e * w.e) * Math.sin(E)
  const p = a * Math.cos(lean) - b * Math.sin(lean), q = a * Math.sin(lean) + b * Math.cos(lean)
  return [x[0] * p - y[0] * q, x[1] * p - y[1] * q, x[2] * p - y[2] * q]
}
export const planeNorth = (star: string): Vec => { const [x, y] = plane(star); return cross(y, x).map((v) => -v) as Vec }

export type Look = 'lava' | 'rock' | 'mild' | 'ice' | 'haze' | 'giant' | 'hot'
export function lookOf(w: World): Look {
  const r = w.radius ?? (w.mass && w.mass > 20 ? 10 : 1.5), t = w.heat ?? 300
  if (r > 6) return t > 900 ? 'hot' : 'giant'
  if (r > 1.9) return 'haze'
  return t > 900 ? 'lava' : t > 320 ? 'rock' : t > 190 ? 'mild' : 'ice'
}
/** Two colours to paint with, and the shade of its dot and orbit. */
export const PAINT: Record<Look, [string, string, string]> = {
  lava: ['#2a1a18', '#ff6a1f', '#ff9a66'], rock: ['#6d5546', '#b58c69', '#d3ab88'], mild: ['#7a5b45', '#4f7f8c', '#8fc3c4'], ice: ['#8d9fae', '#e6eef4', '#cfe0ee'],
  haze: ['#5f8fa8', '#b9d7dd', '#9fd0dc'], giant: ['#a3805c', '#e2cfae', '#e0c199'], hot: ['#3a2338', '#c2613a', '#f0946a'],
}
const WHAT: Record<Look, string> = {
  lava: 'A small world so close to its star that rock could melt.', rock: 'A small, hot, probably rocky world.', mild: 'A small world where, with the right air, water could be liquid.',
  ice: 'A small, frozen world.', haze: 'Bigger than Earth and smaller than Neptune. Our own solar system has nothing like it.', giant: 'A gas giant.', hot: 'A scorching gas giant.',
}
const digits = (n: number, d: number) => n.toLocaleString('en', { maximumFractionDigits: d })
const some = (n: number) => digits(n, n < 1 ? 2 : n < 20 ? 1 : 0)
const HOW: Record<string, string> = {
  Transit: 'It dims its star when it passes in front', 'Radial Velocity': 'Its pull makes the star wobble', Imaging: 'It was photographed directly', Microlensing: 'Its gravity bent the light of a star behind',
  Astrometry: 'Its pull shifts the star across the sky',
}

export function worldBody(w: World, star: Star): Body {
  const look = lookOf(w), radius = w.radius ?? 1.5
  const what = look === 'haze' && radius > 3.6 ? 'A world about the size of Neptune.' : look === 'giant' && w.how === 'Imaging' ? 'A young gas giant, far from its star.' : WHAT[look]
  return {
    id: w.id, name: w.name, kind: 'exoplanet', parent: w.star, radiusKm: radius * 6371, color: PAINT[look][2], about: what,
    facts: [
      ['Star', star.name],
      ...(w.radius ? [['Across', `About ${some(w.radius)} times Earth`] as [string, string]] : []),
      ...(w.mass ? [['Mass', `About ${some(w.mass)} times Earth`] as [string, string]] : []),
      ['Year', w.days < 2 ? `${digits(w.days * 24, 0)} hours` : w.days < 1000 ? `${digits(w.days, 1)} days` : `${digits(w.days / 365.25, 0)} Earth years`],
      ['From its star', `${some(w.au)} times Earth's distance`],
      ...(w.heat ? [['Warmth', `About ${digits(w.heat - 273, 0)} °C before any air`] as [string, string]] : []),
      ['Found', `${w.found.endsWith('-00') ? w.found.slice(0, 4) : new Date(`${w.found}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}. ${HOW[w.how] ?? 'Its star gives it away'}.`],
    ],
    mapNote: 'Its size, year and distance are from NASA\'s Exoplanet Archive, and some of those are estimates. Nobody has seen its surface, so the look is imagined. So are the tilt of its orbit and where it is along it.',
  }
}

/** Where water could stay liquid, in Earth-Sun distances: a rough band that depends only on how much light the star gives. */
export const mildZone = (light: number): [number, number] => [0.95 * Math.sqrt(light), 1.67 * Math.sqrt(light)]
