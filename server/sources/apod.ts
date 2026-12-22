import type { Picture, SourceResult } from '../../shared/types.js'
import { isRealDay, today } from '../../shared/dates.js'
import { getJson, plainText } from '../lib/http.js'

const ENDPOINT = 'https://science.nasa.gov/wp-json/wp/v2/apod-basic'
const FIRST_PICTURE = '1995-06-16'

interface Entry {
  date: string
  title?: string
  explanation?: string
  credit?: string
  media_type?: string
  hdurl?: string
  permalink?: string
  basic_html?: string
}

const isPlaceholder = (url?: string) => !url || url.includes('news-thumbnail')

/** Many entries before 2005 carry a placeholder image; the real one is still in their HTML. */
export function findImage(entry: Entry): string | null {
  if (!isPlaceholder(entry.hdurl)) return entry.hdurl!
  const urls = entry.basic_html?.match(/https:\/\/assets\.science\.nasa\.gov\/[^"'\s?]+\.(?:gif|jpe?g|png)/gi) ?? []
  return urls.find((url) => !isPlaceholder(url)) ?? null
}

export function toPicture(entry: Entry): Picture {
  return {
    title: plainText(entry.title ?? ''),
    explanation: plainText(entry.explanation ?? '').replace(/^\W*(?:Explanation\s*:\s*)+/i, ''),
    credit: plainText(entry.credit ?? '').replace(/^(Image )?Credit:\s*/i, ''),
    mediaType: entry.media_type ?? 'image',
    imageUrl: findImage(entry),
    pageUrl: entry.permalink ?? 'https://science.nasa.gov/apod/',
  }
}

/** The day itself, then the same day in later years. */
export function candidateDays(day: string, last = today()): string[] {
  const days = day >= FIRST_PICTURE ? [day] : []
  const firstYear = Math.max(Number(day.slice(0, 4)) + 1, 1995)
  for (let year = firstYear; days.length < 4 && year <= firstYear + 12; year++) {
    const other = `${year}${day.slice(4)}`
    if (isRealDay(other) && other >= FIRST_PICTURE && other <= last) days.push(other)
  }
  return days
}

export async function getPicture(day: string): Promise<SourceResult<Picture>> {
  for (const candidate of candidateDays(day)) {
    const compact = candidate.slice(2).replaceAll('-', '')
    const body = await getJson('APOD', `${ENDPOINT}?date_from=${compact}&date_to=${compact}`)
    const entry = (Array.isArray(body) ? body : [body])[0] as Entry | undefined
    if (entry?.date === candidate) {
      return { status: candidate === day ? 'exact' : 'nearby', day: candidate, data: toPicture(entry) }
    }
  }
  return { status: 'none', reason: 'NASA has no picture for this date yet.' }
}
