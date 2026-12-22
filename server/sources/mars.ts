import type { RoverPhoto, SourceResult } from '../../shared/types.js'
import { getJson } from '../lib/http.js'

const CURIOSITY_LANDED = '2012-08-06'
const PERSEVERANCE_LANDED = Date.parse('2021-02-18T20:55:00Z')
const SOL_MS = 88_775_244

interface Raw { https_url?: string; image_files?: { medium?: string }; instrument?: string; camera?: { instrument?: string }; sol: number; extended?: { sample_type?: string }; sample_type?: string }

/** Spreads the pick over the whole day instead of twelve near-identical frames. */
export function spread<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items
  return Array.from({ length: count }, (_, i) => items[Math.floor((i * items.length) / count)])
}
const camera = (id = '') => id.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

async function curiosity(day: string): Promise<RoverPhoto[]> {
  if (day < CURIOSITY_LANDED) return []
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const url = `https://mars.nasa.gov/api/v1/raw_image_items/?order=sol+asc&per_page=100&page=0&condition_1=msl:mission&condition_2=${day}:date_taken:gte&condition_3=${next}:date_taken:lt`
  const body = (await getJson('Curiosity photos', url, 20_000)) as { items?: Raw[] }
  const full = (body.items ?? []).filter((i) => i.https_url && i.extended?.sample_type === 'full')
  return spread(full, 8).map((i) => ({ rover: 'Curiosity', url: i.https_url!, camera: camera(i.instrument), sol: i.sol }))
}

async function perseverance(day: string): Promise<RoverPhoto[]> {
  const sol = Math.floor((Date.parse(`${day}T12:00:00Z`) - PERSEVERANCE_LANDED) / SOL_MS)
  if (sol < 0) return []
  const url = `https://mars.nasa.gov/rss/api/?feed=raw_images&category=mars2020&feedtype=json&num=100&page=0&order=sol+asc&condition_2=${sol}:sol:gte&condition_3=${sol}:sol:lte`
  const body = (await getJson('Perseverance photos', url, 20_000)) as { images?: Raw[] }
  const full = (body.images ?? []).filter((i) => i.image_files?.medium && i.sample_type === 'Full')
  return spread(full, 8).map((i) => ({ rover: 'Perseverance', url: i.image_files!.medium!, camera: camera(i.camera?.instrument), sol: i.sol }))
}

export async function getMars(day: string): Promise<SourceResult<RoverPhoto[]>> {
  if (day < CURIOSITY_LANDED) return { status: 'none', reason: "Daily rover photos start with Curiosity's landing in August 2012." }
  const [a, b] = await Promise.allSettled([curiosity(day), perseverance(day)])
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason
  const data = [...(b.status === 'fulfilled' ? b.value : []), ...(a.status === 'fulfilled' ? a.value : [])]
  return data.length ? { status: 'exact', day, data } : { status: 'none', reason: 'The rovers sent no full-size photos from this day.' }
}
