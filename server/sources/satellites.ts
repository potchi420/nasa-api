import type { SatelliteTrack, SourceResult } from '../../shared/types.js'
import { SATELLITES } from '../../shared/satellites.js'
import { SourceError } from '../lib/http.js'

/** Unwraps the service's Java-style JSON, where every object and list is a pair of [type name, value]. */
export function unwrap(value: unknown): unknown {
  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === 'string' && /^(javax?|gov)\./.test(value[0])) return unwrap(value[1])
    return value.map(unwrap)
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unwrap(v)]))
  return value
}

interface Track { Id: string; Time: string[]; Coordinates: { X: number[]; Y: number[]; Z: number[] }[] }

/** Puts a track on an even grid of minutes, so the browser needs no list of times. */
export function resample(track: Track, dayStart: number, stepMin: number): number[] | null {
  const at = track.Coordinates[0]
  const times = track.Time.map((t) => (Date.parse(t) - dayStart) / 60_000)
  if (!at || times.length < 2 || times[0] > 60 || times.at(-1)! < 1380) return null
  const km: number[] = []
  let i = 0
  for (let minute = 0; minute <= 1440; minute += stepMin) {
    while (i < times.length - 2 && times[i + 1] < minute) i++
    const f = (minute - times[i]) / (times[i + 1] - times[i])
    for (const axis of [at.X, at.Y, at.Z]) km.push(Math.round(axis[i] + (axis[i + 1] - axis[i]) * f))
  }
  return km
}

export async function getSatellites(day: string): Promise<SourceResult<SatelliteTrack[]>> {
  const ids = SATELLITES.filter((s) => day >= s.from && day <= s.to).slice(0, 9).map((s) => s.id)
  if (!ids.length) return { status: 'none', reason: 'No satellite paths are on record for this day.' }
  const start = Date.parse(`${day}T00:00:00Z`)
  const compact = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
  const url = `https://sscweb.gsfc.nasa.gov/WS/sscr/2/locations/${ids.join(',')}/${compact(start)},${compact(start + 86_400_000)}/geo/`
  let body: unknown
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(25_000) })
    if (!res.ok) throw new Error()
    body = unwrap(await res.json())
  } catch {
    throw new SourceError('The satellite tracking service did not answer')
  }
  const tracks = (body as { Result?: { Data?: Track[] } }).Result?.Data ?? []
  const data = tracks.flatMap((track) => {
    // Satellites close to Earth go round in 90 minutes, so they need a finer grid.
    const c = track.Coordinates[0]
    const near = c && Math.hypot(c.X[0], c.Y[0], c.Z[0]) < 9000
    const stepMin = near ? 4 : 15
    const km = resample(track, start, stepMin)
    return km ? [{ id: track.Id, stepMin, km }] : []
  })
  return data.length ? { status: 'exact', day, data } : { status: 'none', reason: 'No satellite paths are on record for this day.' }
}
