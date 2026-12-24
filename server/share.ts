import { readFileSync } from 'node:fs'
import opentype, { type Font } from 'opentype.js'
import sharp from 'sharp'
import { daysBetween, formatDay, noon, today } from '../shared/dates.js'
import type { SourceResult } from '../shared/types.js'
import { MILESTONES } from '../src/day/milestones.js'
import { getPicture } from './sources/apod.js'
import { getSun } from './sources/donki.js'
import { getAsteroids } from './sources/neows.js'

/** What someone sees of a link before they open it. */
export interface Headline { title: string; text: string; body: string; lat?: number; lon?: number }

const asset = (name: string) => readFileSync(new URL(`./assets/${name}`, import.meta.url))
const BODIES = ['earth', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']
const LANDINGS: Record<string, { title: string; body: string; lat: number; lon: number }> = {
  'apollo-11': { title: 'Stand where Apollo 11 landed', body: 'moon', lat: 0.67, lon: 23.47 },
  'apollo-15': { title: 'Stand where Apollo 15 landed', body: 'moon', lat: 26.13, lon: 3.63 },
  'apollo-17': { title: 'Stand where Apollo 17 landed', body: 'moon', lat: 20.19, lon: 30.77 },
  jezero: { title: 'Stand in Jezero Crater on Mars', body: 'mars', lat: 18.44, lon: 77.45 },
  gale: { title: 'Stand in Gale Crater on Mars', body: 'mars', lat: -4.59, lon: 137.44 },
  cunningham: { title: 'Stand on the edge of a crater on Mercury', body: 'mercury', lat: 30, lon: 157.07 },
  catullus: { title: 'Look into a volcanic pit on Mercury', body: 'mercury', lat: 21.65, lon: -67.41 },
  'venera-13': { title: 'Stand where Venera 13 landed on Venus', body: 'venus', lat: -7.5, lon: -57 },
  'diana-chasma': { title: 'Stand over a canyon on Venus', body: 'venus', lat: -14.16, lon: 155.12 },
  'grand-canyon': { title: 'Stand over the Colorado in the Grand Canyon', body: 'earth', lat: 36.09, lon: -112.12 },
  'jupiter-clouds': { title: 'Fall into the clouds of Jupiter', body: 'jupiter', lat: 6.5, lon: -4.5 },
  'saturn-clouds': { title: 'Fall into the clouds of Saturn', body: 'saturn', lat: 9.4, lon: -53 },
  'uranus-clouds': { title: 'Fall into the clouds of Uranus', body: 'uranus', lat: 5, lon: 0 },
  'neptune-clouds': { title: 'Fall into the clouds of Neptune', body: 'neptune', lat: -22, lon: 0 },
}

let flights: { t: string; d: string; c: string[] }[] | undefined
const flightsOf = (day: string) => (flights ??= JSON.parse(readFileSync(new URL('../public/data/flights.json', import.meta.url), 'utf8')) as NonNullable<typeof flights>).filter((f) => f.d === day)

/** A preview that comes late is not shown at all, so nothing here may take long. */
const soon = <T>(work: Promise<SourceResult<T>>): Promise<T | null> =>
  Promise.race([work.then((r) => (r.status === 'exact' ? r.data : null)).catch(() => null), new Promise<null>((r) => setTimeout(r, 3500, null).unref())])

/** The biggest thing about a day, by the same order the app uses, from the sources that answer quickly. */
export async function headlineOf(day: string, at?: string, land?: string): Promise<Headline> {
  const site = land && Object.hasOwn(LANDINGS, land) ? LANDINGS[land] : undefined
  if (site) return { ...site, text: land!.endsWith('-clouds') ? `There is no ground, only clouds, pressure and heat. The sky is that of ${formatDay(day)}.` : `Real ground, mapped from ${site.body === 'earth' ? 'the air' : 'orbit'}, under the sky of ${formatDay(day)}.` }
  const found = await biggest(day)
  return at && BODIES.includes(at) && at !== found.body ? { title: found.title, text: found.text, body: at } : found
}

/** The page and its picture are asked for one after the other, so remember the last few. */
const told = new Map<string, Promise<Headline>>()
function biggest(day: string): Promise<Headline> {
  const found = told.get(day) ?? choose(day)
  told.set(day, found)
  if (told.size > 50) told.delete(told.keys().next().value!)
  return found
}
async function choose(day: string): Promise<Headline> {
  const known = MILESTONES.find((m) => m.day === day)
  if (known) return { title: known.title, text: known.text, body: BODIES.includes(known.focus) ? known.focus : 'earth', lat: known.lat, lon: known.lon }
  const [lift] = flightsOf(day)
  if (lift) return { title: `${lift.t} lifted off`, text: `On its crew list: ${new Intl.ListFormat('en-GB').format(lift.c)}.`, body: 'earth' }
  const [sun, asteroids, picture] = await Promise.all([soon(getSun(day)), soon(getAsteroids(day)), soon(getPicture(day))])
  const kp = Math.max(0, ...(sun?.storms ?? []).map((s) => s.maxKp)), flare = sun?.flares.map((f) => f.classType).filter((c) => c[0] === 'X').sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))[0]
  if (kp >= 8) return { title: 'A severe solar storm hit Earth', text: `It reached ${kp} on a scale that stops at 9.`, body: 'earth' }
  if (flare) return { title: 'The Sun let off one of its biggest flares', text: `The strongest that day was class ${flare}, the top class.`, body: 'earth' }
  const near = asteroids?.[0]
  if (near && near.missLunar < 1) return { title: 'An asteroid passed closer than the Moon', text: `${near.name}, a rock ${near.diameterMinM} to ${near.diameterMaxM} metres wide, missed Earth by ${near.missKm.toLocaleString('en')} km.`, body: 'earth' }
  if (picture?.title) return { title: `NASA's picture of the day: ${picture.title}`, text: 'See where every planet was and what NASA recorded that day.', body: 'earth' }
  const same = MILESTONES.find((m) => m.day.slice(5) === day.slice(5))
  return { title: 'See the sky on this day', text: `Fly through space as it was, planet by planet.${same ? ` Same date in ${same.day.slice(0, 4)}: ${same.title}.` : ''}`, body: 'earth' }
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The page given to link previews only. People get the app itself. */
export function sharePage(origin: string, day: string, query: string, h: Headline): string {
  const title = escape(`${formatDay(day)}: ${h.title}`), text = escape(h.text), url = escape(`${origin}/day/${day}${query}`), image = escape(`${origin}/api/share/${day}/card.jpg${query}`)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="${text}">
<meta property="og:type" content="website"><meta property="og:site_name" content="The Sky on Your Day"><meta property="og:title" content="${title}"><meta property="og:description" content="${text}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${image}"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="${W}"><meta property="og:image:height" content="${H}"><meta property="og:image:alt" content="${escape(`${h.body === 'moon' ? 'The Moon' : h.body[0].toUpperCase() + h.body.slice(1)} on ${formatDay(day)}`)}">
<meta name="twitter:card" content="summary_large_image"><link rel="canonical" href="${url}"></head><body><h1>${title}</h1><p>${text}</p><p><a href="${url}">Open The Sky on Your Day</a></p></body></html>`
}

const W = 1200, H = 630, NAME = 'The Sky on Your Day', SIZE = 60
interface Pixels { data: Buffer; width: number; height: number }
const decode = async (jpeg: Buffer): Promise<Pixels> => {
  const { data, info } = await sharp(jpeg).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&SRS=EPSG:4326&BBOX=-180,-90,180,90&FORMAT=image/jpeg&STYLES=&WIDTH=1024&HEIGHT=512'
/** The real Earth of that day, best satellite first. Where one saw nothing the next shows, and the plain map under all. */
async function earthMaps(day: string): Promise<Pixels[]> {
  if (day < '2000-02-24') return []
  const near = (days: number) => new Date(noon(day).getTime() + days * 86_400_000).toISOString().slice(0, 10)
  // Terra and Aqua leave gaps near the equator that the day before and after fill.
  const wide = day >= '2015-11-24', sources = [...(wide ? [['VIIRS_SNPP', day]] : []), ['MODIS_Terra', day], ...(day >= '2002-07-03' ? [['MODIS_Aqua', day]] : []), ...(wide ? [] : [['MODIS_Terra', near(1)], ['MODIS_Terra', near(-1)]])]
  // Today's picture is still being taken.
  if (daysBetween(day, today()) < 1) sources.push(['VIIRS_SNPP', near(-1)], ['MODIS_Terra', near(-1)])
  const got = await Promise.allSettled(sources.map(async ([layer, on]) => {
    const res = await fetch(`${WMS}&LAYERS=${layer}_CorrectedReflectance_TrueColor&TIME=${on}`, { signal: AbortSignal.timeout(6000) })
    if (!res.ok) throw new Error(String(res.status))
    return decode(Buffer.from(await res.arrayBuffer()))
  }))
  return got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
}

/** A globe seen from far away, with soft edges, as raw RGBA. */
function globe(maps: Pixels[], size: number, lat: number, lon: number, body: string): Buffer {
  const out = Buffer.alloc(size * size * 4), r = size / 2 - 1, rad = Math.PI / 180, sinLat = Math.sin(lat * rad), cosLat = Math.cos(lat * rad)
  const sun = [-0.52, 0.3, 0.8], air = body === 'earth', tint = body === 'mars' ? [1.4, 1.12, 0.86] : [1, 1, 1]
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px + 0.5 - size / 2) / r, y = (size / 2 - py - 0.5) / r, far = Math.hypot(x, y)
    if (far > 1 + 1 / r) continue
    const z = Math.sqrt(Math.max(0, 1 - far * far)), north = Math.asin(Math.max(-1, Math.min(1, y * cosLat + z * sinLat))), east = lon * rad + Math.atan2(x, z * cosLat - y * sinLat)
    const light = Math.max(0, x * sun[0] + y * sun[1] + z * sun[2]) ** 0.7 * 1.12, at = (py * size + px) * 4
    let u = east / (2 * Math.PI) + 0.5
    u -= Math.floor(u)
    for (const map of maps) {
      const fx = u * map.width - 0.5, fy = Math.min(map.height - 1.001, Math.max(0, (0.5 - north / Math.PI) * map.height - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), a = fx - x0, b = fy - y0
      const spot = (dx: number, dy: number) => ((y0 + dy) * map.width + ((x0 + dx + map.width) % map.width)) * 3
      const [p, q, s, t] = [spot(0, 0), spot(1, 0), spot(0, 1), spot(1, 1)]
      const seen = (i: number) => Math.max(map.data[i], map.data[i + 1], map.data[i + 2]) > 20
      if (map !== maps.at(-1) && !(seen(p) && seen(q) && seen(s) && seen(t))) continue
      const rim = air ? 0.5 * (1 - z) ** 3 : 0
      for (let c = 0; c < 3; c++) {
        const v = (map.data[p + c] * (1 - a) + map.data[q + c] * a) * (1 - b) + (map.data[s + c] * (1 - a) + map.data[t + c] * a) * b
        out[at + c] = Math.min(255, (v * (1 - rim) + [110, 165, 255][c] * rim) * light * tint[c])
      }
      break
    }
    out[at + 3] = Math.round(255 * Math.min(1, Math.max(0, (1 - far) * r + 0.5)))
  }
  return out
}

let fonts: { display: Font; text: Font } | undefined
const open = (name: string) => { const file = asset(name); return opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer) }

/** Breaks words into lines no wider than given. The last allowed line ends in … if there is more. */
export function wrap(words: string, width: number, most: number, measure: (s: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of words.split(/\s+/)) {
    if (!line || measure(`${line} ${word}`) <= width) { line = line ? `${line} ${word}` : word; continue }
    if (lines.length === most - 1) {
      while (line.includes(' ') && measure(`${line}…`) > width) line = line.replace(/\s\S*$/, '')
      return [...lines, `${line.replace(/[\s,.:;]+$/, '')}…`]
    }
    lines.push(line)
    line = word
  }
  return [...lines, line]
}

/** The preview picture. Letters become shapes here, so it does not matter which fonts the server has. */
export async function shareCard(day: string, headline: Headline | Promise<Headline>, heading = formatDay(day)): Promise<Buffer> {
  const earth = earthMaps(day), h = await headline
  const { display, text } = (fonts ??= { display: open('display.ttf'), text: open('text.ttf') })
  const lines = (font: Font, words: string, size: number, most: number, width = 560) => wrap(words, width, most, (s) => font.getAdvanceWidth(s, size))
  const draw = (font: Font, all: string[], size: number, y: number, step: number, colour: string) => all.map((l, i) => `<path fill="${colour}" d="${font.getPath(l, 64, y + i * step, size).toPathData(1)}"/>`).join('')
  const date = lines(display, heading, SIZE, 2), title = lines(text, h.title, 42, 4), top = 118
  const under = top + (date.length - 1) * 66 + 78, end = under + title.length * 50
  const more = title.length < 4 ? lines(text, h.text, 25, Math.max(1, Math.min(4, Math.floor((530 - end) / 35)))) : []
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const stars = Array.from({ length: 130 }, () => `<circle cx="${(next() * W).toFixed(1)}" cy="${(next() * H).toFixed(1)}" r="${(0.5 + next() ** 4 * 1.3).toFixed(2)}" fill="#fff" opacity="${(0.15 + next() * 0.5).toFixed(2)}"/>`).join('')
  const back = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#07080f"/>${stars}</svg>`
  const front = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${draw(display, date, SIZE, top, 66, '#f4f1ea')}${draw(text, title, 42, under, 50, '#f4f1ea')}${draw(text, more, 25, end + 6, 35, '#b9b8c2')}${heading === NAME ? '' : `<circle cx="73" cy="567" r="9" fill="#ffb43a"/><path fill="#f4f1ea" d="${display.getPath(NAME, 94, 575, 22).toPathData(1)}"/>`}</svg>`
  const size = 700, maps = [...(h.body === 'earth' ? await earth : []), await decode(asset(`${h.body}.jpg`))]
  const ball = await sharp(globe(maps, size, Math.max(-55, Math.min(55, h.lat ?? 12)), h.lon ?? (h.body === 'earth' ? 15 : 0), h.body), { raw: { width: size, height: size, channels: 4 } }).extract({ left: 0, top: 0, width: 560, height: H - 25 }).png().toBuffer()
  return sharp(Buffer.from(back)).composite([{ input: ball, left: W - 560, top: 25 }, { input: Buffer.from(front) }]).jpeg({ quality: 84, mozjpeg: true }).toBuffer()
}
