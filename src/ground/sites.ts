import { axesAt, dot, moonAt, planetAt, scale, surfacePoint, unit, add, type Vec } from '../space/ephemeris'
import type { SoundId } from '../sound/library'
import { AIR, type Giant } from './air'
import { LOOKS, type Rocky } from './looks'

/** A place with a name: metres east and south of the site's own zero point, or where the rover was on a sol. */
export type Landmark = { name: string; about?: string } & ({ x: number; z: number } | { sol: number })

export interface LandingSite {
  id: string
  /** The name of its pin on the globe, or a few words about the place. */
  pin: string
  name: string
  where: string
  body: Rocky | Giant
  lat: number
  lon: number
  /** Touchdown, if anything ever landed, and for the Apollo crews lift-off. */
  landed?: number
  left?: number
  /** Mars hours after midnight at touchdown. */
  hour?: number
  craft?: 'curiosity' | 'perseverance' | 'lunar-module' | 'venera'
  /** Which way you look on arrival, in degrees from north to the east. Otherwise the Sun decides. */
  faces?: number
  /** Where the lander stands, in metres east and south, when the picture is a little off. */
  stands?: [number, number]
  about: string
  /** Brings the colours of its map in line with what the cameras on the ground see. */
  tint: [number, number, number]
  landmarks: Landmark[]
  /** What was measured here, and what had to be made up. */
  real?: string
  credit: string
}

/** A Mars day in milliseconds. */
export const SOL_MS = 88_775_244

const LROC = 'Pictures: NASA/GSFC/Arizona State University through Moon Trek. Heights: LROC and LOLA/Kaguya.'

const ASU = 'Pictures and heights: NASA/Johns Hopkins APL/Arizona State University and USGS, from MESSENGER.'
const MERCURY = 'The spacecraft MESSENGER photographed this place down to about 30 metres and measured its heights about every 80 metres. The broad shape is real. Small craters, stones and anything finer than that are made up, in the way airless ground usually looks.'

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
  {
    id: 'cunningham', tint: [1.05, 1, 0.94], pin: 'A crater two kilometres deep', name: 'Cunningham Crater', where: 'Inside the Caloris basin, Mercury', body: 'mercury', lat: 29.9968, lon: 157.069, faces: 348,
    about: 'You are on the edge of a young crater 37 kilometres wide. Its floor lies two kilometres below you. Nobody has landed on Mercury. By day it reaches 430 °C here, and at night it falls to 180 below zero.',
    landmarks: [{ name: 'Central peak', x: -600, z: -17500 }],
    real: MERCURY, credit: ASU,
  },
  {
    id: 'catullus', tint: [1.05, 1, 0.94], pin: 'A volcanic pit', name: 'Catullus Crater', where: 'The other side of Mercury', body: 'mercury', lat: 21.6516, lon: 292.59, faces: 12,
    about: 'This hole was not made by an impact. Gas and lava blew it open from below, and it is more than a kilometre and a half deep.',
    landmarks: [{ name: 'Bottom of the pit', x: 600, z: -3600 }],
    real: MERCURY, credit: ASU,
  },
  {
    id: 'venera-13', tint: [1, 0.93, 0.84], pin: 'Venera 13', name: 'Venera 13', where: 'Plains east of Phoebe Regio, Venus', body: 'venus', lat: -7.5, lon: 303, landed: Date.UTC(1982, 2, 1, 3, 57, 21), craft: 'venera',
    about: 'This Soviet lander sent back the first colour photos of the ground of Venus. It was built to last 32 minutes and worked for 127, at 457 °C and under 89 times the pressure of Earth\'s air.',
    landmarks: [],
    real: 'Radar measured the broad shape of these plains through the clouds, down to 75 metres in the picture and about five kilometres in the heights. The light, the flat slabs and the dark grains follow the photos Venera 13 took. Where each slab lies is made up, and the place itself is known to within some 150 kilometres.',
    credit: 'Radar: NASA/JPL Magellan and USGS. The lander is drawn after its photos.',
  },
  {
    id: 'diana-chasma', tint: [1, 0.93, 0.84], pin: 'A canyon deeper than any on Earth', name: 'Diana Chasma', where: 'Aphrodite Terra, Venus', body: 'venus', lat: -14.188, lon: 155.119, faces: 150,
    about: 'The ground breaks off here and falls more than two kilometres, and further south it goes down several more. The crust of Venus tore open here. Nobody knows if it is still moving.',
    landmarks: [],
    real: 'Two passes of the Magellan radar from different sides gave the heights, about one every 600 metres. The picture is radar too, so its light and dark show rough and smooth ground. The colours follow the photos of the Venera landers. Slabs, stones and anything smaller than the maps are made up, and the real air may be a bit less clear than this.',
    credit: 'Radar: NASA/JPL Magellan and USGS. Heights: R. Herrick and others.',
  },
  {
    id: 'grand-canyon', tint: [1, 1, 1], pin: 'Near Plateau Point', name: 'Grand Canyon', where: 'Above the Colorado River, Arizona, Earth', body: 'earth', lat: 36.09265, lon: -112.12253, stands: [115, -10], faces: 24,
    about: 'The river is some 400 metres below you, and the South Rim behind you is a kilometre higher up. The oldest rock down there is 1.8 billion years old. Apollo astronauts hiked here in 1964 to learn how to read rocks before they went to the Moon.',
    landmarks: [['Zoroaster Temple', 6946, -2921], ['Cheops Pyramid', 217, -3076], ['Isis Temple', -1324, -5392], ['Hopi Point', -2886, 1840], ['Yavapai Point', 386, 2890], ['Buddha Temple', 2145, -6689], ['The Battleship', -1434, 1871], ['Yaki Point', 3482, 3787]].map(([name, x, z]) => ({ name, x, z }) as Landmark),
    real: 'Lasers on planes measured the heights to within a metre, and the pictures were taken from planes too, down to half a metre. They were taken in the morning, so some shadows are part of the picture. Loose stones and anything smaller are made up.',
    credit: 'Pictures: USDA and USGS, The National Map. Heights: USGS 3D Elevation Program.',
  },
  {
    id: 'jupiter-clouds', tint: [1, 1, 1], pin: 'Where a probe fell in', name: 'Clouds of Jupiter', where: 'Where Galileo\'s probe went in, Jupiter', body: 'jupiter', lat: 6.5, lon: -4.5, landed: Date.UTC(1995, 11, 7, 22, 4, 44),
    about: 'There is no ground here. In December 1995 a probe fell in at this spot under a parachute and sent back data for 58 minutes, until the heat and pressure ended it.',
    landmarks: [],
    real: 'The pressure and temperature follow what the probe measured on its way down. It happened to fall through a clear spot, so the three layers of cloud are drawn at the depths scientists expect elsewhere. Their shapes and colours are made up.',
    credit: 'Data: NASA\'s Galileo probe and planetary fact sheets.',
  },
  {
    id: 'saturn-clouds', tint: [1, 1, 1], pin: 'Where Cassini ended', name: 'Clouds of Saturn', where: 'Where Cassini burned up, Saturn', body: 'saturn', lat: 9.4, lon: -53, landed: Date.UTC(2017, 8, 15, 10, 32),
    about: 'After 13 years at Saturn, Cassini was steered into the planet here so that it could never hit a moon that might have life. It came apart far above these clouds.',
    landmarks: [],
    real: 'Nothing has measured the air below about 1.3 bar. The numbers further down are worked out from there, and the clouds are drawn at the depths scientists expect. Their shapes and colours are made up.',
    credit: 'Data: NASA\'s Cassini and Voyager, and planetary fact sheets.',
  },
  {
    id: 'uranus-clouds', tint: [1, 1, 1], pin: 'Under the methane haze', name: 'Clouds of Uranus', where: 'Near the equator, Uranus', body: 'uranus', lat: 5, lon: 0,
    about: 'Methane in the air swallows red light, which makes everything blue-green. Deeper down lie clouds of hydrogen sulfide, the gas that smells of rotten eggs.',
    landmarks: [],
    real: 'Voyager 2 measured the air down to about 2.3 bar with its radio in 1986. Below that the numbers are worked out, and the clouds are drawn at the depths scientists expect. Their shapes are made up.',
    credit: 'Data: NASA\'s Voyager 2 and planetary fact sheets. Cloud depths: Irwin and others, 2022.',
  },
  {
    id: 'neptune-clouds', tint: [1, 1, 1], pin: 'The windiest place', name: 'Clouds of Neptune', where: 'On the latitude of the Great Dark Spot, Neptune', body: 'neptune', lat: -22, lon: 0,
    about: 'The fastest winds measured on any planet blow here, against the way Neptune turns. Thin white clouds of methane ice float high above the blue, and Voyager 2 saw their shadows.',
    landmarks: [],
    real: 'Voyager 2 measured the air down to about 6.3 bar with its radio in 1989. Below that the numbers are worked out, and the clouds are drawn at the depths scientists expect. Their shapes are made up.',
    credit: 'Data: NASA\'s Voyager 2 and planetary fact sheets. Cloud depths: Irwin and others, 2022.',
  },
]
export const airOf = (site: LandingSite) => AIR[site.body as Giant] as (typeof AIR)[Giant] | undefined
/** How many metres up the flight goes over from the globe to the place itself. */
export const handoverOf = (site: LandingSite) => airOf(site)?.handover ?? LOOKS[site.body as Rocky].handover
/** Places whose day lasts for months, so the clock of one day changes nothing. */
const slow = (site: LandingSite) => site.body === 'moon' || site.body === 'mercury' || site.body === 'venus'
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
  const place = site.body === 'moon' ? add(planetAt('earth', time), moonAt('moon', time)) : planetAt(site.body, time)
  const sun = unit(scale(place, -1)), { up, east } = frameAt(site, time)
  return { height: Math.asin(dot(sun, up)) / RAD, sinking: dot(sun, east) < 0 }
}

/** Which Mars day it is for the rover, counted from its landing, with the time of day as a fraction. */
export const solOf = (site: LandingSite, time: number) => (time - (site.landed ?? 0)) / SOL_MS + (site.hour ?? 0) / 24

/** The clock on the wall at a rover: 24 stretched hours from midnight to midnight. */
export function clockOf(site: LandingSite, time: number): string {
  const sol = solOf(site, time), minutes = Math.floor((sol - Math.floor(sol)) * 1440)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** The moment to arrive at on this day. Landing days start at touchdown; other days on Mars in good afternoon light. */
export function arrivalOn(site: LandingSite, day: string, now = Date.now()): number {
  const start = Date.parse(`${day}T00:00:00Z`), end = start + 86_400_000
  // Before the landing there would be nothing to see, except in places that are worth it by themselves.
  if (site.landed && !airOf(site) && (end <= site.landed || site.landed >= start && site.landed < end)) return site.landed + 60_000
  const today = now >= start && now < end
  if (slow(site)) return today ? now : start + 43_200_000
  let best = start, least = Infinity
  for (let t = start; t < end; t += 600_000) {
    const { height, sinking } = sunAt(site, t), off = Math.abs(height - 28) + (sinking ? 0 : 25)
    if (off < least) { least = off; best = t }
  }
  return best
}

/** When the Sun is next well up at a place where the night lasts for weeks. */
export function nextMorning(site: LandingSite, time: number): number {
  let t = time
  for (let i = 0; i < 400 && sunAt(site, t).height < 20; i++) t += 43_200_000
  return t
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
export const standing = (site: LandingSite, time: number): 'nothing' | 'all' | 'half' => (!site.craft || time < site.landed! ? 'nothing' : site.left && time > site.left ? 'half' : 'all')

/** Metres east and south from the zero point to a latitude and longitude, along the round ground. */
export function metresTo(site: LandingSite, lat: number, lon: number): [number, number] {
  const r = airOf(site)?.radius ?? LOOKS[site.body as Rocky].radius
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
  return LANDINGS.find((s) => s.landed && s.craft && (m.id.startsWith('walk-') || s.body === m.focus) && day >= at(s.landed) && day <= at(s.left ?? s.landed))
}

/** What was said or heard at a place on this day. */
export function heardThere(site: LandingSite, day: string): SoundId[] {
  if (site.id === 'apollo-11') return day === '1969-07-20' ? ['eagle'] : day === '1969-07-21' ? ['one-small-step', 'peace'] : []
  if (site.id === 'jezero') return day >= '2021-04-19' && day <= '2024-01-18' ? ['rover', 'ingenuity'] : day >= '2021-03-04' ? ['rover'] : []
  return []
}
