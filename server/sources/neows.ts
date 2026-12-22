import type { Asteroid, Orbit, SourceResult } from '../../shared/types.js'
import { getJson, SourceError } from '../lib/http.js'

interface Neo {
  name: string
  is_potentially_hazardous_asteroid: boolean
  estimated_diameter: { meters: { estimated_diameter_min: number; estimated_diameter_max: number } }
  orbital_data?: Record<string, string>
  close_approach_data: {
    epoch_date_close_approach: number
    miss_distance: { kilometers: string; lunar: string }
    relative_velocity: { kilometers_per_second: string }
  }[]
}

function toOrbit(o?: Record<string, string>): Orbit | null {
  if (!o) return null
  const orbit = {
    a: Number(o.semi_major_axis), e: Number(o.eccentricity), i: Number(o.inclination), node: Number(o.ascending_node_longitude),
    peri: Number(o.perihelion_argument), mean: Number(o.mean_anomaly), epoch: Number(o.epoch_osculation),
  }
  return Object.values(orbit).every(Number.isFinite) && orbit.e < 1 ? orbit : null
}

/** Picks fields one by one: NASA's raw response repeats our API key in its links. */
export function toAsteroids(body: unknown, day: string): Asteroid[] {
  const neos = (body as { near_earth_objects?: Record<string, Neo[]> }).near_earth_objects?.[day] ?? []
  return neos
    .filter((neo) => neo.close_approach_data.length > 0)
    .map((neo) => {
      const pass = neo.close_approach_data[0]
      return {
        name: neo.name.replace(/^\((.*)\)$/, '$1'),
        diameterMinM: Math.round(neo.estimated_diameter.meters.estimated_diameter_min),
        diameterMaxM: Math.round(neo.estimated_diameter.meters.estimated_diameter_max),
        missKm: Math.round(Number(pass.miss_distance.kilometers)),
        missLunar: Number(Number(pass.miss_distance.lunar).toFixed(1)),
        speedKms: Number(Number(pass.relative_velocity.kilometers_per_second).toFixed(1)),
        hazardous: neo.is_potentially_hazardous_asteroid,
        time: pass.epoch_date_close_approach,
        orbit: toOrbit(neo.orbital_data),
      }
    })
    .sort((a, b) => a.missKm - b.missKm)
}

export async function getAsteroids(day: string): Promise<SourceResult<Asteroid[]>> {
  const key = process.env.NASA_API_KEY
  if (!key) throw new SourceError('NASA_API_KEY is not set')
  const url = new URL('https://api.nasa.gov/neo/rest/v1/feed')
  url.search = new URLSearchParams({ start_date: day, end_date: day, detailed: 'true', api_key: key }).toString()
  const data = toAsteroids(await getJson('NeoWs', url), day)
  return data.length
    ? { status: 'exact', day, data }
    : { status: 'none', reason: 'No known asteroid passed close to Earth on this day.' }
}
