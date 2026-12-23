/** Satellite pictures have black gaps where the satellite never looked. This finds them and lays other pictures underneath. */
export interface Source { layer: string; day: string }
const DARK = 9
/** Down to this share a gap is a few pixels at most. Slivers show, so it has to be small. */
const CLEAN = 0.00005

/** Average over a square around each pixel, or with `all`, 1 only where the whole square is 1. Running sums keep it quick at any size. */
function box(from: Float32Array, width: number, height: number, reach: number, all: boolean): Float32Array {
  const full = reach * 2 + 1
  for (const [lines, length, line, step] of [[height, width, width, 1], [width, height, 1, width]]) {
    const to = new Float32Array(from.length)
    for (let l = 0; l < lines; l++) {
      const start = l * line, at = (i: number) => from[start + Math.min(length - 1, Math.max(0, i)) * step]
      let sum = 0
      for (let d = -reach; d <= reach; d++) sum += at(d)
      for (let i = 0; i < length; i++) {
        to[start + i * step] = all ? Number(sum > full - 0.5) : sum / full
        sum += at(i + reach + 1) - at(i - reach)
      }
    }
    from = to
  }
  return from
}

/** How much of each pixel to keep, 0 to 255: nothing in the gaps, and a soft edge a few pixels into the picture. */
export function keepMask(rgba: Uint8ClampedArray, width: number, height: number, trim = 2, soft = 3): Uint8ClampedArray {
  const seen = new Float32Array(width * height)
  for (let i = 0; i < seen.length; i++) seen[i] = Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) > DARK ? 1 : 0
  return Uint8ClampedArray.from(box(box(seen, width, height, trim + soft, true), width, height, soft, false), (v) => Math.round(v * 255))
}

const canvasOf = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height })

/** Big canvases hold tens of megabytes until the browser gets round to them, so hand it back at once. */
const free = (canvas: HTMLCanvasElement) => { canvas.width = canvas.height = 0 }

/** The picture with its gaps cut out. */
function cut(image: HTMLImageElement | HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = image, k = Math.min(1, 1024 / Math.max(w, h))
  const small = canvasOf(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), s = small.getContext('2d', { willReadFrequently: true })!
  s.drawImage(image, 0, 0, small.width, small.height)
  const pixels = s.getImageData(0, 0, small.width, small.height), mask = keepMask(pixels.data, small.width, small.height, 2, 3)
  for (let i = 0; i < mask.length; i++) pixels.data[i * 4 + 3] = mask[i]
  s.putImageData(pixels, 0, 0)
  const out = canvasOf(w, h), ctx = out.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(small, 0, 0, w, h)
  free(small)
  return out
}

/** Share of the picture still empty, leaving out the polar night when the rows it may cover are given. */
function empty(canvas: HTMLCanvasElement, from: number, to: number): number {
  const probe = canvasOf(1024, 512), ctx = probe.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(canvas, 0, 0, 1024, 512)
  const top = Math.floor(from * 512), { data } = ctx.getImageData(0, top, 1024, Math.max(1, Math.ceil(to * 512) - top))
  free(probe)
  let sum = 0
  for (let i = 3; i < data.length; i += 4) sum += 255 - data[i]
  return sum / 255 / (data.length / 4)
}

/** Lays the spares under a picture until its gaps are gone. Says which of them ended up showing. */
export async function fillGaps(image: HTMLImageElement | HTMLCanvasElement, spares: Source[], load: (s: Source) => Promise<HTMLImageElement | HTMLCanvasElement>, rows: [number, number] = [0, 1]): Promise<{ image: HTMLImageElement | HTMLCanvasElement; used: Source[] }> {
  const base = cut(image), ctx = base.getContext('2d')!, used: Source[] = []
  let left = empty(base, ...rows)
  if (left < CLEAN) { free(base); return { image, used } }
  ctx.globalCompositeOperation = 'destination-over'
  // Three at a time, because one is rarely enough and waiting for each in turn is slow.
  for (let i = 0; i < spares.length && left > CLEAN; i += 3) {
    const pair = spares.slice(i, i + 3), got = await Promise.allSettled(pair.map(load)), before = left
    for (const [k, r] of got.entries()) {
      if (r.status === 'rejected' || left <= CLEAN) continue
      const spare = cut(r.value)
      ctx.drawImage(spare, 0, 0, base.width, base.height)
      free(spare)
      const now = empty(base, ...rows)
      if (left - now > 0.0004) used.push(pair[k])
      left = now
    }
    // What stays dark in every picture is a deep lake or a shadow, and the plain map covers that.
    if (left < 0.005 && left > before * 0.8 && got.some((r) => r.status === 'fulfilled')) break
  }
  if (import.meta.env?.DEV) console.debug(`gaps left ${(left * 100).toFixed(4)}% after ${spares.length} spares`)
  return { image: base, used }
}
