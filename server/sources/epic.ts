import type { EpicPhoto, SourceResult } from '../../shared/types.js'
import { getJson } from '../lib/http.js'

interface Raw { image: string; date: string; centroid_coordinates: { lat: number; lon: number } }

export async function getEpic(day: string): Promise<SourceResult<EpicPhoto[]>> {
  if (day < '2015-06-13') return { status: 'none', reason: 'Whole-Earth photos from deep space start in June 2015.' }
  const body = (await getJson('EPIC', `https://epic.gsfc.nasa.gov/api/natural/date/${day}`, 15_000)) as Raw[]
  const data = body.map((p) => ({
    url: `https://epic.gsfc.nasa.gov/archive/natural/${day.replaceAll('-', '/')}/jpg/${p.image}.jpg`,
    time: `${p.date.replace(' ', 'T')}Z`, lat: p.centroid_coordinates.lat, lon: p.centroid_coordinates.lon,
  }))
  return data.length ? { status: 'exact', day, data } : { status: 'none', reason: 'The camera took no photos of Earth on this day.' }
}
