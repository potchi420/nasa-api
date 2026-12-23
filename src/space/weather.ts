import { formatDay } from '../../shared/dates'

/** One real map of a giant planet's clouds. */
export interface CloudMap {
  day: string
  /** In public/textures. Without one the planet is drawn as plain haze. */
  file?: string
  by: 'Hubble' | 'Cassini' | 'Voyager 2'
  /** Its great storm: place on the map from 0 to 1, and half its width and height. */
  storm?: [number, number, number, number]
}
const red = (day: string, file: string, u: number): CloudMap => ({ day, file, by: 'Hubble', storm: [u, 0.372, 0.022, 0.034] })
const year = (planet: string, day: string): CloudMap => ({ day, file: `${planet}-${day.slice(0, 4)}`, by: 'Hubble' })

/** Oldest first. The Great Red Spot was measured on each map. */
export const CLOUD_MAPS: Record<string, CloudMap[]> = {
  jupiter: [
    red('1995-02-17', 'jupiter-1995', 0.017), red('1996-10-21', 'jupiter-1996', 0.522),
    { day: '2000-12-30', file: 'jupiter', by: 'Cassini', storm: [0.364, 0.378, 0.03, 0.036] },
    red('2015-01-19', 'jupiter-2015', 0.149), red('2016-02-09', 'jupiter-2016', 0.815), red('2017-04-03', 'jupiter-2017', 0.429), red('2018-04-17', 'jupiter-2018', 0.09),
    red('2019-06-26', 'jupiter-2019', 0.703), red('2020-08-24', 'jupiter-2020', 0.312), red('2021-09-04', 'jupiter-2021', 0.975), red('2022-11-12', 'jupiter-2022', 0.585),
    red('2024-01-05', 'jupiter-2024', 0.21), red('2024-11-19', 'jupiter-2024c', 0.938), red('2025-12-11', 'jupiter-2025', 0.606),
  ],
  neptune: [
    { day: '1989-08-20', file: 'neptune', by: 'Voyager 2', storm: [0.524, 0.394, 0.045, 0.034] },
    ...['2015-09-18', '2016-10-03', '2017-10-06', '2018-11-05', '2019-09-28', '2020-08-20', '2021-09-07', '2023-09-23', '2025-08-24', '2026-08-31'].map((d) => year('neptune', d)),
  ],
  uranus: [
    { day: '1986-01-24', by: 'Voyager 2' },
    ...['2014-11-09', '2015-09-13', '2016-09-30', '2017-10-25', '2018-11-16', '2019-11-18', '2020-10-09', '2021-12-08', '2022-11-10', '2023-09-18', '2024-11-10', '2025-10-24', '2026-10-19'].map((d) => year('uranus', d)),
  ],
}

/** The map from closest to this day. */
export function cloudsOn(planet: string, day: string): CloudMap | undefined {
  const at = Date.parse(day)
  return CLOUD_MAPS[planet]?.reduce((best, m) => (Math.abs(Date.parse(m.day) - at) < Math.abs(Date.parse(best.day) - at) ? m : best))
}

const LOOK: Record<string, string> = {
  saturn: 'The bands and colours are from Hubble\'s maps of 2018 to 2026, and the white specks up north are storms it saw in June 2018. The clouds drift with its winds, sped up.',
}
/** Says when the clouds you see were really there. */
export function cloudNote(planet: string, day: string): string | undefined {
  const map = cloudsOn(planet, day)
  if (!map) return LOOK[planet]
  const years = Math.abs(Date.parse(map.day) - Date.parse(day)) / 31_557_600_000
  const when = `${years < 0.6 ? 'These are its real clouds' : 'The nearest real map of its clouds is'} from ${formatDay(map.day)}, taken by ${map.by}.`
  if (planet === 'uranus') return map.file ? `${when} The pale cap grows as its north pole turns to the Sun.` : 'Drawn as plain haze, which is close to how Voyager 2 saw it in 1986.'
  if (planet === 'neptune') return `${when} ${map.by === 'Hubble' ? 'The white patches are storms higher than the blue haze.' : 'Voyager 2 mapped one side, with the Great Dark Spot on it. The other side has only its bands.'} Its true blue is paler than in the famous photos.`
  return `${when} They drift with winds measured from Hubble maps taken ten hours apart, sped up about 600 times.`
}

/** Winds to the east in metres a second, one for each degree from 66 south to 66 north, measured by following the clouds between pairs of Hubble maps from 2015 to 2021. */
const JUPITER = [16,8,3,4,12,7,0,-7,-8,-8,-6,0,11,24,20,5,-4,-11,-12,-6,11,23,29,32,11,5,0,2,9,32,40,16,2,-11,-15,-2,7,22,29,32,29,17,7,-5,-23,-37,-44,-36,-29,-14,0,11,18,27,32,37,48,72,105,113,106,84,73,68,63,60,57,60,63,68,73,81,92,87,84,78,72,54,40,27,14,3,-7,-13,-14,-3,10,36,74,103,114,91,61,36,22,7,-9,-22,-19,-7,21,30,29,20,-2,-13,-14,-3,6,11,4,2,5,13,7,0,-5,-3,-3,-3,2,11,20,7,-2,-6,-5,-5,-2,3,11,12,8]
const JETS: Record<string, [number, number][]> = {
  // Its jet stream at the equator is the widest and fastest of any planet but Neptune's.
  saturn: [[-90, 0], [-72, 80], [-65, 5], [-58, 90], [-50, 0], [-44, 60], [-36, -15], [-28, 60], [-20, 200], [-12, 350], [0, 390], [12, 350], [20, 200], [28, 60], [36, -15], [47, 110], [55, 0], [61, 100], [69, 0], [77, 110], [90, 0]],
  uranus: [[-90, 0], [-60, 220], [-40, 120], [-20, -10], [0, -50], [20, -10], [40, 120], [60, 230], [90, 0]],
}
/** Wind to the east at a latitude, in metres a second. */
export function windAt(planet: string, lat: number): number {
  if (planet === 'neptune') return Math.abs(lat) > 80 ? 0 : -398 + 0.188 * lat ** 2 - 1.2e-5 * lat ** 4
  const line = planet === 'jupiter' ? JUPITER.map((v, i) => [i - 66, v] as [number, number]) : JETS[planet]
  if (!line || lat <= line[0][0] || lat >= line.at(-1)![0]) return 0
  const i = line.findIndex(([at]) => at > lat), [a, u] = line[i - 1], [b, v] = line[i]
  return u + ((v - u) * (lat - a)) / (b - a)
}
