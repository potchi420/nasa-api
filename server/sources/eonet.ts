import type { EarthEvent, SourceResult } from '../../shared/types.js'
import { getJson } from '../lib/http.js'

interface Raw {
  title: string
  link: string
  categories: { title: string }[]
  geometry: { date: string; type: string; coordinates: number[] | number[][][] }[]
}

/** One pin per event, at the place on record closest in time to noon that day. */
export function toEvents(body: unknown, day: string): EarthEvent[] {
  const noon = Date.parse(`${day}T12:00:00Z`)
  const off = (g: { date: string }) => Math.abs(Date.parse(g.date) - noon)
  return ((body as { events?: Raw[] }).events ?? []).flatMap((event) => {
    const spot = event.geometry.filter((g) => g.type === 'Point').sort((a, b) => off(a) - off(b))[0]
    if (!spot) return []
    const [lon, lat] = spot.coordinates as number[]
    return [{ title: event.title.replace(/\s+/g, ' '), kind: event.categories[0]?.title ?? 'Event', lat, lon, time: spot.date, link: event.link }]
  })
}

export async function getEvents(day: string): Promise<SourceResult<EarthEvent[]>> {
  if (day < '2000-01-01') return { status: 'none', reason: "NASA's natural event record starts in 2000." }
  const url = `https://eonet.gsfc.nasa.gov/api/v3/events?status=all&start=${day}&end=${day}&limit=150`
  const data = toEvents(await getJson('EONET', url, 20_000), day)
  return data.length ? { status: 'exact', day, data } : { status: 'none', reason: 'No natural events are on record for this day.' }
}
