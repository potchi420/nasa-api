import type { CityPass, Credit } from '../../shared/types.js'
import { getJson, plainText, SourceError } from '../lib/http.js'

/** Google Photorealistic 3D Tiles in Cesium's catalogue. */
const ASSET = 2_275_207
const secure = (url: string | undefined, hosts: RegExp) => { try { const u = new URL(url!); return u.protocol === 'https:' && hosts.test(u.hostname) ? u.href : undefined } catch { return undefined } }

/** Cesium sends its credits as bits of HTML. Only the words, the link and the logo are taken out of them. */
export function toCredit(html: string): Credit | null {
  const link = secure(html.match(/href="([^"]+)"/)?.[1], /(^|\.)cesium\.com$/), logo = secure(html.match(/src="([^"]+)"/)?.[1], /(^|\.)cesium\.com$/)
  const text = plainText(html) || plainText(html.match(/alt="([^"]*)"/)?.[1] ?? '')
  return text ? { text, ...(link && { link }), ...(logo && { logo }) } : null
}

export function toPass(body: unknown): CityPass {
  const { options, attributions = [] } = body as { options?: { url?: string }; attributions?: { html?: string }[] }
  const url = secure(options?.url, /^tile\.googleapis\.com$/)
  if (!url) throw new SourceError('Cesium sent no address for the cities')
  return { url, credits: attributions.flatMap((a) => toCredit(a.html ?? '') ?? []) }
}

/**
 * Google's photographed cities, by way of Cesium. The token stays on this server, and the browser only gets the address of the tiles.
 * Each visit counts towards the monthly share, so an answer is never kept for the next one. Cesium is told which site is asking, for tokens that only work on one, but not which day or place someone is looking at.
 */
export async function getPass(token: string, from: string): Promise<CityPass> {
  return toPass(await getJson('Cesium', `https://api.cesium.com/v1/assets/${ASSET}/endpoint`, 9000, { Authorization: `Bearer ${token}`, Referer: from }))
}
