import type { Fireball, SourceResult } from '../../shared/types.js'
import { daysBetween } from '../../shared/dates.js'
import { getJson } from '../lib/http.js'

const FIRST_FIREBALL = '1988-04-15'

export function toFireballs(body: unknown, day: string): Fireball[] {
  const { fields = [], data = [] } = body as { fields?: string[]; data?: (string | null)[][] }
  return data.map((row) => {
    const get = (name: string) => row[fields.indexOf(name)] ?? null
    const time = get('date')!
    return {
      time: `${time.replace(' ', 'T')}Z`,
      lat: Number(get('lat')) * (get('lat-dir') === 'S' ? -1 : 1),
      lon: Number(get('lon')) * (get('lon-dir') === 'W' ? -1 : 1),
      energyKt: Number(get('impact-e')),
      altitudeKm: get('alt') === null ? null : Number(get('alt')),
      daysAway: daysBetween(day, time.slice(0, 10)),
    }
  })
}

export async function getFireball(day: string): Promise<SourceResult<Fireball>> {
  if (day < FIRST_FIREBALL) return { status: 'none', reason: 'The fireball record starts in April 1988.' }
  const base = 'https://ssd-api.jpl.nasa.gov/fireball.api?limit=1&req-loc=true'
  const [before, after] = await Promise.all([
    getJson('Fireballs', `${base}&sort=-date&date-max=${day}T23:59:59`),
    getJson('Fireballs', `${base}&sort=date&date-min=${day}`),
  ])
  const nearest = [...toFireballs(before, day), ...toFireballs(after, day)].sort(
    (a, b) => Math.abs(a.daysAway) - Math.abs(b.daysAway),
  )[0]
  if (!nearest) return { status: 'none', reason: 'No fireball is on record near this date.' }
  return { status: nearest.daysAway === 0 ? 'exact' : 'nearby', day: nearest.time.slice(0, 10), data: nearest }
}
