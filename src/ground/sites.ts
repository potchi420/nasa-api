import { axesAt, dot, moonAt, planetAt, scale, surfacePoint, unit, add, type Vec } from '../space/ephemeris'
import type { SoundId } from '../sound/library'

/** A place with a name: metres east and south of the site's own zero point, or where the rover was on a sol. */
export type Landmark = { name: string; about?: string } & ({ x: number; z: number } | { sol: number })

export interface LandingSite {
  id: string
  /** The name of its pin on the globe. */
  pin: string
  name: string
  where: string
  body: 'moon' | 'mars'
  lat: number
  lon: number
  /** Touchdown and, for the Apollo crews, lift-off. */
  landed: number
  left?: number
  /** Mars hours after midnight at touchdown. */
  hour?: number
  craft: 'curiosity' | 'perseverance' | 'lunar-module'
  /** Where the lander stands, in metres east and south, when the picture is a little off. */
  stands?: [number, number]
  about: string
  /** Brings the colours of its map in line with what the cameras on the ground see. */
  tint: [number, number, number]
  landmarks: Landmark[]
  credit: string
}

/** A Mars day in milliseconds. */
export const SOL_MS = 88_775_244

const LROC = 'Pictures: NASA/GSFC/Arizona State University through Moon Trek. Heights: LROC and LOLA/Kaguya.'

export const LANDINGS: LandingSite[] = [
  {
    id: 'apollo-11', tint: [1, 1, 1], pin: 'Apollo 11', name: 'Tranquility Base', where: 'Sea of Tranquility, the Moon', body: 'moon', lat: 0.67416, lon: 23.47314,
    landed: Date.UTC(1969, 6, 20, 20, 17, 40), left: Date.UTC(1969, 6, 21, 17, 54, 0), craft: 'lunar-module',
    about: 'Neil Armstrong and Buzz Aldrin set the Eagle down here and stayed for 21 hours and 36 minutes. The lower half of the lander is still standing.',
    // Its two experiments show in the picture, and they stand 21 and 28 metres south of it.
    stands: [6, -9],
    landmarks: [{ name: 'Little West crater', x: 77, z: 20 }, { name: 'West crater', x: 590, z: 100 }], credit: LROC,
  },
  {
    id: 'apollo-15', tint: [1, 1, 1], pin: 'Apollo 15', name: 'Hadley Base', where: 'At the foot of the Apennine mountains, the Moon', body: 'moon', lat: 26.13239, lon: 3.6333,
    landed: Date.UTC(1971, 6, 30, 22, 16, 29), left: Date.UTC(1971, 7, 2, 17, 11, 23), craft: 'lunar-module',
    about: 'David Scott and James Irwin landed between a winding canyon and mountains several kilometres high, and brought the first car on the Moon.',
    // The Falcon itself shows in the picture.
    stands: [20.5, 5],
    landmarks: [{ name: 'Hadley Rille', x: -2100, z: 900 }, { name: 'Mons Hadley', x: 13260, z: -16900 }, { name: 'Mons Hadley Delta', x: 2100, z: 12500 }], credit: LROC,
  },
  {
    id: 'apollo-17', tint: [1, 1, 1], pin: 'Apollo 17', name: 'Taurus-Littrow', where: 'A valley deeper than the Grand Canyon, the Moon', body: 'moon', lat: 20.19106, lon: 30.77226,
    landed: Date.UTC(1972, 11, 11, 19, 54, 57), left: Date.UTC(1972, 11, 14, 22, 54, 37), craft: 'lunar-module',
    about: 'Eugene Cernan and Harrison Schmitt spent three days here in December 1972. Nobody has walked on the Moon since.',
    landmarks: [{ name: 'North Massif', x: -2800, z: -6800 }, { name: 'South Massif', x: -7600, z: 6600 }, { name: 'Camelot crater', x: -1150, z: -140 }, { name: 'Lee-Lincoln scarp', x: -5850, z: -2190 }],
    credit: LROC,
  },
  {
    id: 'jezero', tint: [1.04, 0.97, 0.94], pin: 'Perseverance', name: 'Jezero Crater', where: 'An old lake with a river delta, Mars', body: 'mars', lat: 18.44462715, lon: 77.45088572,
    landed: Date.UTC(2021, 1, 18, 20, 55), hour: 15.9, craft: 'perseverance',
    about: 'Billions of years ago a river ran into a lake here. Perseverance collects rocks from its delta, and a small helicopter called Ingenuity flew ahead of it 72 times.',
    landmarks: [{ name: 'Kodiak', x: -2373, z: 305 }, { name: 'Belva crater', x: -4020, z: -2290 }, { name: 'Neretva Vallis', x: -9440, z: -2720 }, { name: 'Edge of the delta', x: -1500, z: -1900 }, { name: 'Landing place', x: 0, z: 0 }],
    credit: 'Pictures: NASA/JPL-Caltech/University of Arizona, MSSS and ESA/DLR/FU Berlin. Heights: USGS and MOLA.',
  },
  {
    id: 'gale', tint: [1.03, 0.96, 0.75], pin: 'Curiosity', name: 'Gale Crater', where: 'The foot of Mount Sharp, Mars', body: 'mars', lat: -4.589467, lon: 137.441633,
    landed: Date.UTC(2012, 7, 6, 5, 17, 57), hour: 15.1, craft: 'curiosity',
    about: 'Curiosity landed on the flat floor and has been climbing Mount Sharp ever since. The higher it gets, the younger the rock it drives over.',
    landmarks: [{ name: 'Landing place', x: 0, z: 0 }, { name: 'Yellowknife Bay', sol: 200 }, { name: 'Murray Buttes', sol: 1440 }, { name: 'Vera Rubin Ridge', sol: 2000 }],
    credit: 'Pictures: NASA/JPL-Caltech/University of Arizona, MSSS and Viking. Heights: USGS, HRSC and MOLA.',
  },
]
export const landingOf = (pin: string | undefined) => LANDINGS.find((s) => s.pin === pin || s.id === pin)

const RAD = Math.PI / 180

/** Which way up, east and south point at the zero point of a site, in the world's directions. */
export function frameAt(site: LandingSite, time: number): { up: Vec; east: Vec; south: Vec } {
  const axes = axesAt(site.body, time), lon = site.lon * RAD
  const up = surfacePoint(axes, site.lat, site.lon)
  const east = unit(add(scale(axes.prime, -Math.sin(lon)), scale(axes.east, Math.cos(lon))))
  const south: Vec = [east[1] * up[2] - east[2] * up[1], east[2] * up[0] - east[0] * up[2], east[0] * up[1] - east[1] * up[0]]
  return { up, east, south }
}

/** How high the Sun stands, in degrees, and whether it is on its way down. */
export function sunAt(site: LandingSite, time: number): { height: number; sinking: boolean } {
  const place = site.body === 'mars' ? planetAt('mars', time) : add(planetAt('earth', time), moonAt('moon', time))
  const sun = unit(scale(place, -1)), { up, east } = frameAt(site, time)
  return { height: Math.asin(dot(sun, up)) / RAD, sinking: dot(sun, east) < 0 }
}

/** Which Mars day it is for the rover, counted from its landing, with the time of day as a fraction. */
export const solOf = (site: LandingSite, time: number) => (time - site.landed) / SOL_MS + (site.hour ?? 0) / 24

/** The clock on the wall at a rover: 24 stretched hours from midnight to midnight. */
export function clockOf(site: LandingSite, time: number): string {
  const sol = solOf(site, time), minutes = Math.floor((sol - Math.floor(sol)) * 1440)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** The moment to arrive at on this day. Landing days start at touchdown; other days on Mars in good afternoon light. */
export function arrivalOn(site: LandingSite, day: string, now = Date.now()): number {
  const start = Date.parse(`${day}T00:00:00Z`), end = start + 86_400_000
  if (end <= site.landed || (site.landed >= start && site.landed < end)) return site.landed + 60_000
  const today = now >= start && now < end
  if (site.body === 'moon') return today ? now : start + 43_200_000
  let best = start, least = Infinity
  for (let t = start; t < end; t += 600_000) {
    const { height, sinking } = sunAt(site, t), off = Math.abs(height - 28) + (sinking ? 0 : 25)
    if (off < least) { least = off; best = t }
  }
  return best
}

/** `[sol, metres east, metres south, heading, pitch, roll]` at the end of each driving day. */
export type Stop = number[]
/** Where NASA's record puts the rover at a moment, and how far it had driven by then. */
export function stopAt(route: Stop[], sol: number): { stop: Stop; km: number; index: number } {
  let index = 0, km = 0
  for (let i = 1; i < route.length && route[i][0] <= sol; i++) { index = i; km += Math.hypot(route[i][1] - route[i - 1][1], route[i][2] - route[i - 1][2]) / 1000 }
  return { stop: route[index], km, index }
}

/** What stands there: nothing yet, all of it, or only the half that stayed behind. */
export const standing = (site: LandingSite, time: number): 'nothing' | 'all' | 'half' => (time < site.landed ? 'nothing' : site.left && time > site.left ? 'half' : 'all')

/** Metres east and south from the zero point to a latitude and longitude, along the round ground. */
export function metresTo(site: LandingSite, lat: number, lon: number): [number, number] {
  const r = site.body === 'mars' ? 3_396_190 : 1_737_400
  const a = site.lat * RAD, b = lat * RAD, d = (lon - site.lon) * RAD
  const c = Math.acos(Math.min(1, Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d))), k = c > 1e-9 ? (c / Math.sin(c)) * r : r
  return [k * Math.cos(b) * Math.sin(d), -k * (Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d))]
}

/** The place you can stand where something of this day happened, if there is one. */
export function landingFor(m: { id: string; title: string; text?: string; focus: string }, day: string): LandingSite | undefined {
  if (m.id === 'mars') return LANDINGS.find((s) => s.id === (/Perseverance/.test(m.title) ? 'jezero' : 'gale'))
  const about = m.id.startsWith('milestone') ? m.focus === 'moon' || m.focus === 'mars' : m.id.startsWith('walk-') && /Moon/.test(`${m.title} ${m.text ?? ''}`)
  if (!about) return undefined
  const at = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  return LANDINGS.find((s) => (m.id.startsWith('walk-') || s.body === m.focus) && day >= at(s.landed) && day <= at(s.left ?? s.landed))
}

/** What was said or heard at a place on this day. */
export function heardThere(site: LandingSite, day: string): SoundId[] {
  if (site.id === 'apollo-11') return day === '1969-07-20' ? ['eagle'] : day === '1969-07-21' ? ['one-small-step', 'peace'] : []
  if (site.id === 'jezero') return day >= '2021-04-19' && day <= '2024-01-18' ? ['rover', 'ingenuity'] : day >= '2021-03-04' ? ['rover'] : []
  return []
}
