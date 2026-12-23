import type { Stop } from './sites'

/** The ground comes in square tiles of five sizes, each four times as wide as the one before. */
export const LEVELS = 5
export const SIZE = [256, 1024, 4096, 16_384, 65_536]
/** Heights along one side of a tile, and pixels of its picture. */
export const POSTS = 128
export const PIXELS = 512
/** Tiles along one side of the window that is kept of each size. */
export const SPAN = 4
export const GRID = POSTS * SPAN
/** Cells along one side of the map that says how much of a size is there. */
export const MASK = 64
const PER = MASK / SPAN

export interface Plan { body: string; lat: number; lon: number; elevation: number; tiles: [number, number][][]; route?: Stop[] }
export interface Arrival { level: number; i: number; j: number; picture: ImageBitmap }

const wrap = (n: number, by: number) => ((n % by) + by) % by
const smooth = (lo: number, hi: number, x: number) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t) }

/** Heights were stored as what is left after guessing each one from its neighbours: all low bytes, then all high bytes. */
export function unfold(bytes: Uint8Array, middle: number, step: number): Float32Array {
  const n = POSTS * POSTS, whole = new Int32Array(n), out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const folded = bytes[i] + bytes[n + i] * 256, rest = folded & 1 ? -(folded + 1) / 2 : folded / 2
    const x = i % POSTS
    whole[i] = rest + (x ? whole[i - 1] : 0) + (i >= POSTS ? whole[i - POSTS] : 0) - (x && i >= POSTS ? whole[i - POSTS - 1] : 0)
    out[i] = (whole[i] + middle) * step
  }
  return out
}

async function open(url: string, pixels: number, signal: AbortSignal): Promise<{ picture: ImageBitmap; heights: Float32Array }> {
  const answer = await fetch(url, { signal })
  if (!answer.ok) throw new Error(`${answer.status}`)
  const data = await answer.arrayBuffer(), head = new DataView(data), long = head.getUint32(0, true)
  const [picture, bytes] = await Promise.all([
    createImageBitmap(new Blob([new Uint8Array(data, 12, long)], { type: 'image/webp' }), pixels === PIXELS ? {} : { resizeWidth: pixels, resizeHeight: pixels, resizeQuality: 'high' }),
    new Response(new Blob([new Uint8Array(data, 12 + long)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(),
  ])
  return { picture, heights: unfold(new Uint8Array(bytes), head.getInt32(4, true), head.getFloat32(8, true)) }
}

/** Keeps a window of tiles of every size around one point, and answers how high the ground is anywhere. */
export class Layers {
  readonly heights = new Float32Array(GRID * GRID * LEVELS)
  readonly mask = new Uint8Array(MASK * MASK * LEVELS)
  /** First tile of the window of each size. */
  readonly from: [number, number][] = SIZE.map(() => [NaN, NaN])
  /** Sizes whose heights changed since they were last copied to the graphics card. */
  readonly fresh = new Set<number>()
  readonly arrivals: Arrival[] = []
  maskFresh = true
  failed = 0
  private known: Set<string>[]
  /** How far each tile has faded in, from 0 to 1. */
  private there = new Map<string, number>()
  private asked = new Map<string, AbortController>()
  private queue: { key: string; level: number; i: number; j: number; far: number }[] = []

  constructor(readonly plan: Plan, private base: string, private pixels = PIXELS) {
    this.known = plan.tiles.map((list) => new Set(list.map(([i, j]) => `${i}_${j}`)))
  }

  /** Slides the windows so that this point is in the middle of each. */
  aim(x: number, z: number) {
    let moved = false
    for (let k = 0; k < LEVELS; k++) {
      const from = this.from[k], size = SIZE[k]
      if (Math.abs(x / size - from[0] - 2) < 0.7 && Math.abs(z / size - from[1] - 2) < 0.7) continue
      from[0] = Math.round(x / size) - 2
      from[1] = Math.round(z / size) - 2
      moved = true
    }
    if (!moved) return
    const inside = (key: string) => { const [k, i, j] = key.split('_').map(Number); return i >= this.from[k][0] && i < this.from[k][0] + SPAN && j >= this.from[k][1] && j < this.from[k][1] + SPAN }
    for (const key of this.there.keys()) if (!inside(key)) this.there.delete(key)
    for (const [key, abort] of this.asked) if (!inside(key)) { abort.abort(); this.asked.delete(key) }
    this.queue = []
    for (let k = LEVELS - 1; k >= 0; k--) for (let a = 0; a < SPAN; a++) for (let b = 0; b < SPAN; b++) {
      const i = this.from[k][0] + a, j = this.from[k][1] + b, key = `${k}_${i}_${j}`
      if (this.known[k].has(`${i}_${j}`) && !this.there.has(key) && !this.asked.has(key)) this.queue.push({ key, level: k, i, j, far: Math.hypot((i + 0.5) * SIZE[k] - x, (j + 0.5) * SIZE[k] - z) })
    }
    this.queue.sort((p, q) => q.level - p.level || p.far - q.far)
    this.paint()
    this.pump()
  }

  /** Is everything there of this size and the larger ones? */
  settled(level: number) { return !this.queue.some((q) => q.level >= level) && ![...this.asked.keys()].some((key) => Number(key[0]) >= level) }

  private pump() {
    while (this.asked.size < 8 && this.queue.length) {
      const { key, level, i, j } = this.queue.shift()!, abort = new AbortController()
      this.asked.set(key, abort)
      open(`${this.base}/${key}.bin`, this.pixels, abort.signal).then(({ picture, heights }) => {
        if (abort.signal.aborted) return picture.close()
        this.put(level, i, j, heights)
        this.arrivals.push({ level, i, j, picture })
      }).catch(() => { if (!abort.signal.aborted) this.failed++ }).finally(() => {
        if (this.asked.get(key) === abort) this.asked.delete(key)
        if (!this.stopped) this.pump()
      })
    }
  }

  put(level: number, i: number, j: number, heights: Float32Array) {
    const x = wrap(i, SPAN) * POSTS, z = wrap(j, SPAN) * POSTS, start = level * GRID * GRID
    for (let row = 0; row < POSTS; row++) this.heights.set(heights.subarray(row * POSTS, (row + 1) * POSTS), start + (z + row) * GRID + x)
    this.fresh.add(level)
  }
  /** The picture has reached the graphics card, so the tile may show. */
  show(level: number, i: number, j: number, at = 0) {
    if (i < this.from[level][0] || i >= this.from[level][0] + SPAN || j < this.from[level][1] || j >= this.from[level][1] + SPAN) return
    this.there.set(`${level}_${i}_${j}`, at)
    this.paint()
  }

  /** Lets new tiles come up softly. True while any still does. */
  fade(ms: number): boolean {
    let busy = false
    for (const [key, v] of this.there) if (v < 1) { this.there.set(key, Math.min(1, v + ms / 700)); busy = true }
    if (busy) this.paint()
    return busy
  }

  /** How much of each size counts where: all of it well inside its tiles and none at their outer edge. */
  private paint() {
    const reach = 0.32
    for (let k = 0; k < LEVELS; k++) {
      const [fi, fj] = this.from[k], full: number[] = []
      for (let b = -1; b <= SPAN; b++) for (let a = -1; a <= SPAN; a++) full.push(a < 0 || b < 0 || a >= SPAN || b >= SPAN ? 0 : this.there.get(`${k}_${fi + a}_${fj + b}`) ?? 0)
      for (let y = 0; y < MASK; y++) for (let x = 0; x < MASK; x++) {
        const u = (x + 0.5) / PER, v = (y + 0.5) / PER, a = Math.floor(u), b = Math.floor(v)
        let w = 1
        for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
          const f = full[(b + q + 1) * (SPAN + 2) + a + p + 1]
          if (f === 1) continue
          const dx = p < 0 ? u - a : p > 0 ? a + 1 - u : 0, dy = q < 0 ? v - b : q > 0 ? b + 1 - v : 0
          w = Math.min(w, Math.max(f, smooth(0.05, reach, Math.hypot(dx, dy))))
        }
        this.mask[(k * MASK + y) * MASK + x] = Math.round(w * 255)
      }
    }
    this.maskFresh = true
  }

  private share(k: number, x: number, z: number): number {
    if (k === LEVELS - 1) return 1
    const u = (x / SIZE[k] - this.from[k][0]) * PER - 0.5, v = (z / SIZE[k] - this.from[k][1]) * PER - 0.5
    if (!(u > 0 && v > 0 && u < MASK - 1 && v < MASK - 1)) return 0
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, at = (k * MASK + j) * MASK + i, m = this.mask
    return ((m[at] * (1 - f) + m[at + 1] * f) * (1 - g) + (m[at + MASK] * (1 - f) + m[at + MASK + 1] * f) * g) / 255
  }

  private post(k: number, x: number, z: number): number {
    const per = SIZE[k] / POSTS, u = x / per - 0.5, v = z / per - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j
    const h = (a: number, b: number) => this.heights[(k * GRID + wrap(b, GRID)) * GRID + wrap(a, GRID)]
    return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g
  }

  /** Metres above the zero point, the same way the graphics card works it out. */
  heightAt(x: number, z: number, start = 0): number {
    let left = 1, sum = 0
    for (let k = start; k < LEVELS && left > 0.002; k++) { const w = this.share(k, x, z); if (w > 0) { sum += left * w * this.post(k, x, z); left *= 1 - w } }
    return sum
  }

  private stopped = false
  dispose() {
    this.stopped = true
    this.queue = []
    for (const abort of this.asked.values()) abort.abort()
    this.asked.clear()
    for (const a of this.arrivals) a.picture.close()
    this.arrivals.length = 0
  }
}
