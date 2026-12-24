/** Lumps for clouds, in a cube that repeats without a seam. Red has the big shapes and green the small ones. */
export async function cloudNoise(n: number, stop: () => boolean): Promise<Uint8Array<ArrayBuffer> | null> {
  let seed = 7
  const roll = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  /** Round lumps: how near the closest of `m` points per side is, from 0 to 1. */
  const lumps = (m: number) => {
    const at = Float32Array.from({ length: m * m * m * 3 }, roll)
    return (x: number, y: number, z: number) => {
      const u = x * m, v = y * m, w = z * m, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w)
      let near = 9
      for (let c = k - 1; c <= k + 1; c++) for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
        const q = ((((c + m) % m) * m + ((b + m) % m)) * m + ((a + m) % m)) * 3, dx = a + at[q] - u, dy = b + at[q + 1] - v, dz = c + at[q + 2] - w, d = dx * dx + dy * dy + dz * dz
        if (d < near) near = d
      }
      return 1 - Math.min(1, Math.sqrt(near))
    }
  }
  /** Soft hills and dips. */
  const soft = (m: number) => {
    const at = Float32Array.from({ length: m * m * m }, roll), ease = (t: number) => t * t * (3 - 2 * t)
    return (x: number, y: number, z: number) => {
      const u = x * m, v = y * m, w = z * m, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), a = ease(u - i), b = ease(v - j), c = ease(w - k)
      const g = (p: number, q: number, r: number) => at[(((k + r) % m) * m + ((j + q) % m)) * m + ((i + p) % m)], mix = (p: number, q: number, t: number) => p + (q - p) * t
      return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), a), mix(g(0, 1, 0), g(1, 1, 0), a), b), mix(mix(g(0, 0, 1), g(1, 0, 1), a), mix(g(0, 1, 1), g(1, 1, 1), a), b), c)
    }
  }
  const s4 = soft(4), s8 = soft(8), s16 = soft(16), l4 = lumps(4), l8 = lumps(8), l16 = lumps(16), out = new Uint8Array(n * n * n * 2)
  for (let z = 0; z < n; z++) {
    // A slice or two at a time, so the page keeps moving.
    if (z % 2 === 0) await new Promise((r) => setTimeout(r))
    if (stop()) return null
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = x / n, b = y / n, c = z / n, hills = s4(a, b, c) * 0.55 + s8(a, b, c) * 0.3 + s16(a, b, c) * 0.15, round = l4(a, b, c) * 0.6 + l8(a, b, c) * 0.4, q = (z * n * n + y * n + x) * 2
      out[q] = 255 * Math.min(1, Math.max(0, (hills * 0.55 + round * 0.6 - 0.22) * 1.35))
      out[q + 1] = 255 * Math.min(1, Math.max(0, (l8(a, b, c) * 0.55 + l16(a, b, c) * 0.45 - 0.15) * 1.3))
    }
  }
  return out
}
