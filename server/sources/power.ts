import type { SourceResult, Weather } from '../../shared/types.js'
import { getJson } from '../lib/http.js'

const FIELDS = { mean: 'T2M', max: 'T2M_MAX', min: 'T2M_MIN', rainMm: 'PRECTOTCORR', windMs: 'WS10M', cloud: 'CLOUD_AMT' } as const

export function toWeather(body: unknown, compact: string): Weather | null {
  const p = (body as { properties: { parameter: Record<string, Record<string, number>> } }).properties.parameter
  const read = (id: string) => { const v = p[id]?.[compact]; return v === undefined || v <= -900 ? null : v }
  const mean = read(FIELDS.mean), max = read(FIELDS.max), min = read(FIELDS.min)
  if (mean === null || max === null || min === null) return null
  return { mean, max, min, rainMm: read(FIELDS.rainMm) ?? 0, windMs: read(FIELDS.windMs) ?? 0, cloud: read(FIELDS.cloud) }
}

export async function getWeather(day: string, lat: number, lon: number): Promise<SourceResult<Weather>> {
  if (day < '1981-01-01') return { status: 'none', reason: "NASA's daily weather record starts in 1981." }
  const compact = day.replaceAll('-', '')
  const url = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=${Object.values(FIELDS).join(',')}&community=RE&longitude=${lon}&latitude=${lat}&start=${compact}&end=${compact}&format=JSON`
  const data = toWeather(await getJson('Weather', url, 20_000), compact)
  return data ? { status: 'exact', day, data } : { status: 'none', reason: 'The weather for this day has not been processed yet.' }
}
