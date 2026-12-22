export class SourceError extends Error {}

/** Fetches JSON with a timeout. Errors never contain the URL, because it can hold the API key. */
export async function getJson(source: string, url: URL | string, timeoutMs = 9000): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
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

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export const plainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, n) => ENTITIES[n.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .trim()
