import type { Discovery, Flyby, SourceResult } from '../../shared/types.js'
import { getJpl } from '../lib/http.js'

const KINDS: Record<string, string> = {
  MBA: 'main belt', IMB: 'inner belt', OMB: 'outer belt', AMO: 'near-Earth', APO: 'near-Earth', ATE: 'near-Earth', IEO: 'near-Earth',
  TJN: 'Jupiter Trojan', TNO: 'beyond Neptune', CEN: 'among the giant planets', MCA: 'Mars-crossing',
}
const table = (body: unknown) => {
  const { fields = [], data = [] } = body as { fields?: string[]; data?: (string | null)[][] }
  return data.map((row) => (name: string) => row[fields.indexOf(name)] ?? null)
}

/** Asteroids and comets first seen by anyone on this day. */
export async function getDiscoveries(day: string): Promise<SourceResult<{ total: number; list: Discovery[] }>> {
  const url = new URL('https://ssd-api.jpl.nasa.gov/sbdb_query.api')
  url.search = new URLSearchParams({
    fields: 'full_name,H,diameter,class,per_y', sort: 'H', limit: '12', 'sb-cdata': JSON.stringify({ AND: [`first_obs|EQ|${day}`] }),
  }).toString()
  const body = await getJpl('Asteroid database', url, 40_000)
  const list = table(body).map((get) => ({
    name: (get('full_name') ?? '').trim(), diameterKm: get('diameter') ? Number(get('diameter')) : null,
    kind: KINDS[get('class') ?? ''] ?? 'other', years: Number(get('per_y')),
  }))
  const total = Number((body as { count?: number | string }).count ?? list.length)
  return list.length
    ? { status: 'exact', day, data: { total, list } }
    : { status: 'none', reason: 'No known asteroid was first seen on this day.' }
}

/** Asteroids known to pass closer than the Moon from now on. */
export async function getFlybys(from: string): Promise<Flyby[]> {
  const body = await getJpl('Close approaches', `https://ssd-api.jpl.nasa.gov/cad.api?date-min=${from}&date-max=2100-01-01&dist-max=1LD&h-max=26&sort=date&fullname=true`, 20_000)
  return table(body).map((get) => ({
    name: (get('fullname') ?? get('des') ?? '').trim().replace(/^\((.*)\)$/, '$1'), time: get('cd')!,
    lunar: Number((Number(get('dist')) * 149_597_870.7 / 384_400).toFixed(2)), speedKms: Number(Number(get('v_rel')).toFixed(1)), h: Number(get('h')),
  }))
}
