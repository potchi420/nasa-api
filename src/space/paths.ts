import { AU, fromEcliptic, J2000, type Vec } from './ephemeris'

interface Entry { offset: number; count: number; from: number; to: number }
let index: Record<string, Entry> = {}
let bytes = new DataView(new ArrayBuffer(0))
const hint = new Map<string, number>()

export async function loadPaths(): Promise<void> {
  const [list, bin] = await Promise.all([
    fetch('/data/paths.json').then((r) => r.json()),
    fetch('/data/paths.bin').then((r) => r.arrayBuffer()),
  ])
  index = list
  bytes = new DataView(bin)
}

export const pathSpan = (id: string): { from: number; to: number } | null => index[id] ?? null

const RECORD = 28
const minutes = (e: Entry, i: number) => bytes.getInt32(e.offset + i * RECORD, true)
const value = (e: Entry, i: number, k: number) => bytes.getFloat32(e.offset + i * RECORD + 4 + k * 4, true)

/** Where a spacecraft, comet or asteroid was, in km from the Sun, or null outside its recorded path. */
export function pathAt(id: string, time: number): Vec | null {
  const e = index[id]
  if (!e || time < e.from || time > e.to) return null
  const now = (time - J2000) / 60_000
  let i = hint.get(id) ?? 0
  if (!(i < e.count - 1 && minutes(e, i) <= now && minutes(e, i + 1) >= now)) {
    let lo = 0, hi = e.count - 1
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (minutes(e, mid) <= now) lo = mid; else hi = mid }
    hint.set(id, (i = lo))
  }
  const a = minutes(e, i), b = minutes(e, i + 1)
  const h = (b - a) / 1440, s = (now - a) / (b - a), s2 = s * s, s3 = s2 * s
  const at = (k: number) =>
    (2 * s3 - 3 * s2 + 1) * value(e, i, k) + (s3 - 2 * s2 + s) * h * value(e, i, k + 3) +
    (3 * s2 - 2 * s3) * value(e, i + 1, k) + (s3 - s2) * h * value(e, i + 1, k + 3)
  return fromEcliptic(at(0), at(1), at(2), AU)
}
