import type { Place } from '../../shared/types.js'
import { getJson } from '../lib/http.js'

interface Feature { geometry: { coordinates: [number, number] }; properties: Record<string, string | number[] | undefined> }

/** How far away to stand, so that the whole of a place fits, in metres. */
export function distanceFor(p: Feature['properties'], lat: number): number {
  const e = p.extent as number[] | undefined
  const size = e ? Math.max(Math.abs(e[1] - e[3]), Math.abs(e[2] - e[0]) * Math.cos((lat * Math.PI) / 180)) * 111_320 : 0
  // A mountain is seen best from a few kilometres off.
  if (/^(peak|volcano|mountain_range|ridge)$/.test(String(p.osm_value))) return Math.round(Math.max(4500, Math.min(60_000, size * 1.1)))
  const least: Record<string, number> = { country: 150_000, state: 120_000, county: 40_000, city: 6000, district: 2500, locality: 1200, street: 350, house: 220, other: 600 }
  const kind = String(p.type ?? 'other')
  // A city is best seen from close enough to make out its buildings.
  return Math.round(Math.min(150_000, kind === 'city' || kind === 'district' ? least[kind] : Math.max(least[kind] ?? 600, size * 1.1)))
}

/** Long bridges and roads come in pieces, one for each side of the water, and again as a structure. This makes one place of those with the same name when they are close. */
const SINGLE = /^(highway|railway|waterway|man_made|natural|historic)$/
function whole(features: Feature[]): Feature[] {
  const out: Feature[] = []
  for (const f of features) {
    const { name, osm_key: key } = f.properties, [lon, lat] = f.geometry.coordinates, box = (f.properties.extent as number[] | undefined) ?? [lon, lat, lon, lat]
    const at = SINGLE.test(String(key)) ? out.findIndex((o) => o.properties.name === name && SINGLE.test(String(o.properties.osm_key)) && Math.hypot(o.geometry.coordinates[1] - lat, (o.geometry.coordinates[0] - lon) * Math.cos((lat * Math.PI) / 180)) < 0.055) : -1
    if (at < 0) { out.push(f); continue }
    const o = out[at], b = (o.properties.extent as number[] | undefined) ?? [...o.geometry.coordinates, ...o.geometry.coordinates]
    const extent = [Math.min(b[0], box[0]), Math.max(b[1], box[1]), Math.max(b[2], box[2]), Math.min(b[3], box[3])]
    out[at] = { geometry: { coordinates: [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2] }, properties: { ...o.properties, extent } }
  }
  return out
}

export function toPlaces(body: unknown): Place[] {
  const seen = new Set<string>()
  return whole((body as { features?: Feature[] }).features ?? []).flatMap(({ geometry, properties: p }) => {
    const [lon, lat] = geometry.coordinates, name = String(p.name ?? [p.housenumber, p.street].filter(Boolean).join(' '))
    const where = [...new Set([p.street, p.district, p.city, p.state, p.country].filter((x) => typeof x === 'string' && x !== name))].slice(-3).join(', ')
    if (!name || Math.abs(lat) > 84.9 || seen.has(name + where)) return []
    seen.add(name + where)
    return [{ name, where, lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)), dist: distanceFor(p, lat) }]
  }).slice(0, 6)
}

/** Places from OpenStreetMap, through the free search that Komoot runs. Its host asks for fair use, so answers are kept for a day. */
const kept = new Map<string, Promise<Place[]>>()
export function getPlaces(text: string): Promise<Place[]> {
  const q = text.trim().toLowerCase().replace(/\s+/g, ' '), old = kept.get(q)
  if (old) return old
  const found = getJson('The place search', `https://photon.komoot.io/api/?limit=10&lang=en&q=${encodeURIComponent(q)}`, 8000).then(toPlaces)
  kept.set(q, found)
  found.catch(() => kept.delete(q))
  if (kept.size > 500) kept.delete(kept.keys().next().value!)
  return found
}
