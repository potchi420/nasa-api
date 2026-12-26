export class SourceError extends Error {}

/** Fetches JSON with a timeout. Errors never contain the URL, because it can hold the API key. */
export async function getJson(source: string, url: URL | string, timeoutMs = 9000, headers?: Record<string, string>): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    throw new SourceError(`${source} did not answer in time`)
  }
  if (!res.ok) throw new SourceError(`${source} answered ${res.status}`)
  try {
    return await res.json()
  } catch {
    throw new SourceError(`${source} sent something that isn't JSON`)
  }
}

let line: Promise<unknown> = Promise.resolve()
/** JPL turns away callers with more than one open request, so these wait their turn. A 429 means its limit is used up, so that one is not tried again. */
export function getJpl(source: string, url: URL | string, timeoutMs = 40_000): Promise<unknown> {
  const ask = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await getJson(source, url, timeoutMs)
      } catch (error) {
        if (attempt === 2 || !/503/.test((error as Error).message)) throw error
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
      }
    }
  }
  const mine = line.then(ask, ask)
  line = mine.catch(() => {})
  return mine
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export const plainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, n) => ENTITIES[n.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:!?)])/g, '$1')
    .trim()
