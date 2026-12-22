import { today } from '../../shared/dates'

const WMS =
  'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&SRS=EPSG:4326&BBOX=-180,-90,180,90&FORMAT=image/jpeg'

const SATELLITES = [
  { layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', name: 'NOAA-20', from: '2018-01-05' },
  { layer: 'MODIS_Terra_CorrectedReflectance_TrueColor', name: 'Terra', from: '2000-02-24' },
  { layer: 'MODIS_Aqua_CorrectedReflectance_TrueColor', name: 'Aqua', from: '2002-07-03' },
]
export const FIRST_IMAGE = '2000-02-24'

export interface EarthImage {
  image: HTMLImageElement
  satellite: string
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
function coverage(image: HTMLImageElement): number {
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

export async function loadEarthImage(day: string, width: number, signal: AbortSignal): Promise<EarthImage | null> {
  if (day < FIRST_IMAGE || day > today()) return null
  for (const satellite of SATELLITES.filter((s) => day >= s.from)) {
    try {
      const url = `${WMS}&WIDTH=${width}&HEIGHT=${width / 2}&LAYERS=${satellite.layer}&TIME=${day}`
      const image = await loadImage(url, signal)
      if (coverage(image) > 0.6) return { image, satellite: satellite.name }
    } catch {
      if (signal.aborted) return null
    }
  }
  return null
}
