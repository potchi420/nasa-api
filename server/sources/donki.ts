import type { SourceResult, SunActivity } from '../../shared/types.js'
import { getJson } from '../lib/http.js'

const ENDPOINT = 'https://ccmc.gsfc.nasa.gov/DONKI-API/get'
const FIRST_RECORDS = '2010-04-03'

interface Flare { beginTime: string; peakTime: string | null; classType: string }
interface Eruption { startTime: string; cmeAnalyses?: { speed: number | null }[] | null }
interface Storm { startTime: string; allKpIndex?: { kpIndex: number }[] | null }

export async function getSun(day: string): Promise<SourceResult<SunActivity>> {
  if (day < FIRST_RECORDS) return { status: 'none', reason: "NASA's solar event records start in April 2010." }
  const query = `startDate=${day}&endDate=${day}`
  const [flares, storms, clouds] = (await Promise.all([
    getJson('DONKI', `${ENDPOINT}/FLR?${query}`),
    getJson('DONKI', `${ENDPOINT}/GST?${query}`),
    getJson('DONKI', `${ENDPOINT}/CME?${query}`).catch(() => []),
  ])) as [Flare[], Storm[], Eruption[]]
  const eruptions = clouds.filter((c) => c.startTime.startsWith(day))
  const data: SunActivity = {
    flares: flares
      .filter((f) => f.beginTime.startsWith(day))
      .map((f) => ({ peak: f.peakTime ?? f.beginTime, classType: f.classType })),
    storms: storms
      .filter((s) => s.startTime.startsWith(day))
      .map((s) => ({ start: s.startTime, maxKp: Math.max(0, ...(s.allKpIndex ?? []).map((k) => k.kpIndex)) })),
    eruptions: {
      count: eruptions.length,
      fastestKms: Math.round(Math.max(0, ...eruptions.flatMap((c) => (c.cmeAnalyses ?? []).map((a) => a.speed ?? 0)))),
    },
  }
  return data.flares.length || data.storms.length || data.eruptions.count
    ? { status: 'exact', day, data }
    : { status: 'none', reason: 'No flares or storms were recorded on this day.' }
}
