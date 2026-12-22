import type { Study } from '../../shared/types.js'
import { getJson, plainText } from '../lib/http.js'

/** Experiments on plants, animals and cells flown in space, from NASA's Open Science Data Repository. */
export async function getStudies(term: string): Promise<Study[]> {
  const url = `https://osdr.nasa.gov/osdr/data/search?term=${encodeURIComponent(term || 'spaceflight')}&type=cgene&size=40`
  const body = (await getJson('Space biology', url, 20_000)) as { hits?: { hits?: { _source: Record<string, unknown> }[] } }
  return (body.hits?.hits ?? []).map(({ _source: s }) => {
    const summary = plainText(String(s['Study Description'] ?? '').replace(/\s?x[0-9a-f]{2}\b/g, ''))
    return {
      title: plainText(String(s['Study Title'] ?? s.Accession ?? 'Untitled study')),
      summary: summary.length > 260 ? `${summary.slice(0, 260).replace(/\s+\S*$/, '')}…` : summary,
      url: `https://osdr.nasa.gov/bio/repo/data/studies/${s.Accession}`,
    }
  })
}
