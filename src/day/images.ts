import { fillGaps, type Source } from '../space/gaps'
import { daysBetween, noon, today } from '../../shared/dates'

const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&SRS=EPSG:4326&BBOX=-180,-90,180,90'

const SATELLITES = [
  { layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', name: 'NOAA-20', from: '2018-01-05' },
  { layer: 'VIIRS_SNPP_CorrectedReflectance_TrueColor', name: 'Suomi NPP', from: '2015-11-24' },
  { layer: 'MODIS_Terra_CorrectedReflectance_TrueColor', name: 'Terra', from: '2000-02-24' },
  { layer: 'MODIS_Aqua_CorrectedReflectance_TrueColor', name: 'Aqua', from: '2002-07-03' },
]
export const FIRST_IMAGE = '2000-02-24'

export interface EarthImage {
  image: HTMLImageElement | HTMLCanvasElement
  /** The day it shows. Today's picture is still being taken, so that one falls back to the last full day. */
  day: string
  satellite: string
  layer: string
  /** Pictures that fill the strips this satellite missed, best first. */
  spares: Source[]
  /** Which of those show, in words. */
  filled: string | null
}

const nextTo = (day: string, days: number) => new Date(noon(day).getTime() + days * 86_400_000).toISOString().slice(0, 10)
/** Other satellites on the same day first, then the same places a day or two either side. */
export function sparesFor(day: string, layer: string, last = today()): Source[] {
  const on = (d: string) => (d > last ? [] : SATELLITES.filter((s) => d >= s.from).map((s) => ({ layer: s.layer, day: d })))
  return [...on(day).filter((s) => s.layer !== layer), ...[-1, 1, -2, 2].flatMap((d) => on(nextTo(day, d)).slice(0, 2))].slice(0, 6)
}
export function filledText(day: string, used: Source[]): string | null {
  const same = used.filter((s) => s.day === day).map((s) => SATELLITES.find((x) => x.layer === s.layer)!.name)
  const far = Math.max(0, ...used.map((s) => Math.abs(daysBetween(day, s.day))))
  const parts = [...(same.length ? [`${same.join(' and ')} on the same day`] : []), ...(far ? [far === 1 ? 'pictures taken a day before or after' : `pictures taken up to ${far} days before or after`] : [])]
  return parts.length ? parts.join(', and from ') : null
}

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const timer = setTimeout(() => stop('timed out'), 20_000)
    const stop = (why: string) => {
      clearTimeout(timer)
      image.onload = image.onerror = null
      image.src = ''
      reject(new Error(why))
    }
    signal.addEventListener('abort', () => stop('cancelled'), { once: true })
    image.crossOrigin = 'anonymous'
    image.onload = () => { clearTimeout(timer); resolve(image) }
    image.onerror = () => stop('failed')
    image.src = url
  })
}

/** NASA answers with black pixels where a satellite saw nothing, so measure how much of the map is filled in. */
function coverage(image: CanvasImageSource): number {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 64
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, 128, 64)
  // Skip the poles: they are dark for months in winter.
  const { data } = ctx.getImageData(0, 12, 128, 40)
  let filled = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 24) filled++
  return filled / (data.length / 4)
}

const TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best'
/** Tile columns and rows of the whole world at the two sizes used: 2560 and 5120 pixels wide. */
const GRID = { 2: [5, 3], 3: [10, 5] } as const
type Size = keyof typeof GRID

/** The whole world on one day. NASA keeps it cut into tiles, and fetching those side by side takes one second where one large picture takes six. */
async function world(s: Source, size: Size, signal: AbortSignal): Promise<HTMLCanvasElement> {
  const [columns, rows] = GRID[size], full = Object.assign(document.createElement('canvas'), { width: 640 * 2 ** size, height: 320 * 2 ** size }), ctx = full.getContext('2d')!
  const tile = async (x: number, y: number, tries = daysBetween(s.day, today()) < 2 ? 1 : 2): Promise<void> => {
    try {
      const res = await fetch(`${TILES}/${s.layer}/default/${s.day}/250m/${size}/${y}/${x}.jpg`, { signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) })
      if (!res.ok) throw new Error(String(res.status))
      const picture = await createImageBitmap(await res.blob())
      ctx.drawImage(picture, x * 512, y * 512)
      picture.close()
    } catch (e) {
      if (signal.aborted || tries === 1) throw e
      await tile(x, y, tries - 1)
    }
  }
  await Promise.all(Array.from({ length: columns * rows }, (_, i) => tile(i % columns, Math.floor(i / columns))))
  // Graphics cards like sizes that are powers of two, and 2048 or 4096 is as much as a screen shows.
  const out = Object.assign(document.createElement('canvas'), { width: 512 * 2 ** size, height: 256 * 2 ** size }), to = out.getContext('2d')!
  to.imageSmoothingQuality = 'high'
  to.drawImage(full, 0, 0, out.width, out.height)
  full.width = full.height = 0
  return out
}

/** Earth on a day. The quick picture is handed over as soon as it is whole, and the sharper one is what this returns. */
export async function loadEarthImage(wanted: string, sharp: boolean, signal: AbortSignal, quick: (photo: EarthImage) => void): Promise<EarthImage | null> {
  if (wanted < FIRST_IMAGE || wanted > today()) return null
  for (let back = 0; back < (daysBetween(wanted, today()) < 2 ? 3 : 1) && !signal.aborted; back++) {
    const found = await tryDay(new Date(noon(wanted).getTime() - back * 86_400_000).toISOString().slice(0, 10), sharp, signal, quick)
    if (found) return found
  }
  return null
}

async function tryDay(day: string, sharp: boolean, signal: AbortSignal, quick: (photo: EarthImage) => void): Promise<EarthImage | null> {
  const kept = new Map<string, Promise<HTMLCanvasElement>>()
  const small = (s: Source) => {
    const key = s.layer + s.day, picture = kept.get(key) ?? world(s, 2, signal)
    kept.set(key, picture)
    picture.catch(() => {})
    return picture
  }
  const satellites = SATELLITES.filter((s) => day >= s.from)
  // All of that day's satellites at once, since the strips one missed nearly always come from another.
  // The newest pictures may not be there yet, so those are asked for one after the other.
  if (daysBetween(day, today()) >= 2) for (const s of satellites) void small({ layer: s.layer, day })
  for (const satellite of satellites) {
    try {
      const own: Source = { layer: satellite.layer, day }, first = await small(own)
      if (coverage(first) <= 0.75) continue
      const spares = sparesFor(day, satellite.layer)
      // Judged between 54 degrees north and south, because nothing can fill the polar night.
      const whole = async (picture: HTMLCanvasElement): Promise<EarthImage> => {
        const done = await fillGaps(picture, spares, small, [0.2, 0.8])
        return { image: done.image, day, satellite: satellite.name, layer: satellite.layer, spares: done.used, filled: filledText(day, done.used) }
      }
      const found = await whole(first)
      if (!sharp || signal.aborted) return signal.aborted ? null : found
      quick(found)
      return await world(own, 3, signal).then(whole).catch(() => found)
    } catch {
      if (signal.aborted) return null
    }
  }
  return null
}

export interface Overlay { id: string; name: string; layer: string; from: string; to?: string; about: string }
/** Measurements that can be laid over the globe. The first one that covers the date is used for each id. */
export const OVERLAYS: Overlay[] = [
  { id: 'fires', name: 'Fires', layer: 'VIIRS_SNPP_Thermal_Anomalies_375m_All', from: '2012-01-20', about: 'Each dot is a fire or another hot spot seen from orbit.' },
  { id: 'fires', name: 'Fires', layer: 'MODIS_Terra_Thermal_Anomalies_All', from: '2000-11-11', to: '2012-01-19', about: 'Each dot is a fire or another hot spot seen from orbit.' },
  { id: 'sea', name: 'Sea temperature', layer: 'GHRSST_L4_MUR_Sea_Surface_Temperature', from: '2002-06-01', about: 'How warm the surface of the sea was. Red is warm, purple is cold.' },
  { id: 'sea', name: 'Sea temperature', layer: 'GHRSST_L4_AVHRR-OI_Sea_Surface_Temperature', from: '1981-08-31', to: '2002-05-31', about: 'How warm the surface of the sea was. Red is warm, purple is cold.' },
  { id: 'rain', name: 'Rain and snow', layer: 'IMERG_Precipitation_Rate', from: '2000-06-01', about: 'Where it was raining or snowing, seen by satellites.' },
  { id: 'land', name: 'Land temperature', layer: 'MODIS_Terra_Land_Surface_Temp_Day', from: '2000-02-24', about: 'How hot the ground got in daytime. Gaps are cloud.' },
  { id: 'snow', name: 'Snow cover', layer: 'MODIS_Terra_NDSI_Snow_Cover', from: '2000-02-24', about: 'Where snow lay on the ground.' },
  { id: 'ice', name: 'Sea ice', layer: 'AMSRU2_Sea_Ice_Concentration_12km', from: '2012-07-02', about: 'How much of the sea was frozen over.' },
  { id: 'dust', name: 'Dust and smoke', layer: 'MODIS_Combined_Value_Added_AOD', from: '2002-07-04', about: 'Haze in the air from dust, smoke and pollution.' },
  { id: 'ozone', name: 'Ozone', layer: 'OMPS_Ozone_Total_Column', from: '2012-01-20', about: 'The gas that shields us from ultraviolet light. Look for the hole over the South Pole in September and October.' },
  { id: 'night', name: 'City lights', layer: 'VIIRS_SNPP_DayNightBand_ENCC', from: '2016-11-30', about: 'The world at night, with moonlit clouds.' },
]
export const overlayFor = (id: string, day: string) => OVERLAYS.find((o) => o.id === id && day >= o.from && day <= (o.to ?? '9999'))
export const overlayNames = [...new Map(OVERLAYS.map((o) => [o.id, o.name]))]

export const loadOverlay = (overlay: Overlay, day: string, signal: AbortSignal) =>
  loadImage(`${WMS}&FORMAT=image/png&TRANSPARENT=true&WIDTH=2048&HEIGHT=1024&LAYERS=${overlay.layer}&TIME=${day}`, signal)

export interface SunView { id: string; name: string; about: string; sources: { id: number; from: string; to: string; by: string }[] }
const EARLY = '2010-06-02'
export const SUN_VIEWS: SunView[] = [
  { id: 'gold', name: 'Loops of hot gas', about: 'Ultraviolet light from gas at 600,000 °C.', sources: [{ id: 10, from: EARLY, to: '9999', by: 'Solar Dynamics Observatory' }, { id: 0, from: '1996-01-16', to: EARLY, by: 'SOHO' }] },
  { id: 'red', name: 'Edge of the surface', about: 'Ultraviolet light from gas at 50,000 °C. Good for spotting eruptions.', sources: [{ id: 13, from: EARLY, to: '9999', by: 'Solar Dynamics Observatory' }, { id: 3, from: '1996-01-16', to: EARLY, by: 'SOHO' }] },
  { id: 'green', name: 'Outer atmosphere', about: 'Ultraviolet light from gas at over a million degrees.', sources: [{ id: 11, from: EARLY, to: '9999', by: 'Solar Dynamics Observatory' }, { id: 1, from: '1996-01-16', to: EARLY, by: 'SOHO' }] },
  { id: 'white', name: 'Sunspots', about: 'Plain light, as your eye would see it through a safe filter.', sources: [{ id: 18, from: '2010-12-06', to: '9999', by: 'Solar Dynamics Observatory' }, { id: 7, from: '1996-05-19', to: '2010-12-06', by: 'SOHO' }] },
]
export interface SunPhoto { image: HTMLImageElement; by: string; taken: string }

const HELIOVIEWER = 'https://api.helioviewer.org/v2'
/** A photo of the whole Sun from that day, or null when none was taken within a day of it. */
export async function loadSunPhoto(day: string, view: string, signal: AbortSignal): Promise<SunPhoto | null> {
  const source = SUN_VIEWS.find((v) => v.id === view)?.sources.find((s) => day >= s.from && day < s.to)
  if (!source || day > today()) return null
  const wanted = `${day}T12:00:00Z`
  const closest = (await (await fetch(`${HELIOVIEWER}/getClosestImage/?date=${wanted}&sourceId=${source.id}`, { signal })).json()) as { date: string }
  const taken = `${closest.date.replace(' ', 'T')}Z`
  if (Math.abs(Date.parse(taken) - Date.parse(wanted)) > 1.5 * 86_400_000) return null
  const layers = encodeURIComponent(`[${source.id},1,100]`)
  const url = `${HELIOVIEWER}/takeScreenshot/?date=${wanted}&imageScale=2.6&layers=${layers}&x0=0&y0=0&width=1024&height=1024&display=true&watermark=false`
  return { image: await loadImage(url, signal), by: source.by, taken }
}

export interface LibraryItem { id: string; title: string; text: string; day: string; thumb: string; kind: string }
interface RawItem { data: { nasa_id: string; title: string; description?: string; date_created: string; media_type: string }[]; links?: { href: string; render?: string }[] }

export async function searchLibrary(query: string, options: { size?: number; kind?: string; year?: string } = {}): Promise<LibraryItem[]> {
  const params = new URLSearchParams({ media_type: options.kind ?? 'image', page_size: String(options.size ?? 24) })
  if (query) params.set('q', query)
  if (options.year) { params.set('year_start', options.year); params.set('year_end', options.year) }
  const res = await fetch(`https://images-api.nasa.gov/search?${params}`)
  if (!res.ok) throw new Error('The image library did not answer.')
  const body = (await res.json()) as { collection: { items: RawItem[] } }
  return body.collection.items.flatMap((item) => {
    const d = item.data[0], thumb = item.links?.find((l) => l.render === 'image' || /\.(jpe?g|png)$/i.test(l.href))?.href
    return d && thumb ? [{ id: d.nasa_id, title: d.title, text: d.description ?? '', day: d.date_created.slice(0, 10), thumb: thumb.replace(/^http:/, 'https:').replaceAll(' ', '%20'), kind: d.media_type }] : []
  })
}
export const libraryPage = (id: string) => `https://images.nasa.gov/details/${encodeURIComponent(id)}`
