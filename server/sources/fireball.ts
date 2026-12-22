import type { Fireball, SourceResult } from '../../shared/types.js'
import { daysBetween } from '../../shared/dates.js'
import saved from '../data/fireballs.js'
import { getJpl } from '../lib/http.js'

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

let kept: { at: number; body: Promise<unknown> } | null = null
/** The whole record is about a thousand rows, so one request a day answers every date. */
function record(): Promise<unknown> {
  if (!kept || Date.now() - kept.at > 86_400_000) {
    const body = getJpl('Fireballs', 'https://ssd-api.jpl.nasa.gov/fireball.api?req-loc=true', 20_000)
      // JPL allows ten requests in ten minutes. Past that, use the saved copy and ask again in a quarter of an hour.
      .catch(() => { kept!.at = Date.now() - 86_400_000 + 900_000; return saved })
    kept = { at: Date.now(), body }
  }
  return kept.body
}

/** The closest in time; on a day with several, the strongest. */
export const nearestFireball = (all: Fireball[]): Fireball | undefined =>
  [...all].sort((a, b) => Math.abs(a.daysAway) - Math.abs(b.daysAway) || b.energyKt - a.energyKt)[0]

export async function getFireball(day: string): Promise<SourceResult<Fireball>> {
  if (day < FIRST_FIREBALL) return { status: 'none', reason: 'The fireball record starts in April 1988.' }
  const nearest = nearestFireball(toFireballs(await record(), day))
  if (!nearest) return { status: 'none', reason: 'No fireball is on record near this date.' }
  return { status: nearest.daysAway === 0 ? 'exact' : 'nearby', day: nearest.time.slice(0, 10), data: nearest }
}
