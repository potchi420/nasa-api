import { describe, expect, it } from 'vitest'
import { depthOf, raise, spotAt, type Shape } from '../src/space/volume'

const n = 48
/** A round, evenly lit picture. */
function round() {
  const px = new Uint8ClampedArray(n * n * 4)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.hypot(i - n / 2, j - n / 2) < n * 0.45) px.set([200, 120, 60, 255], (j * n + i) * 4)
  return px
}
const shape = (mode: Shape['mode'], tilt = 0, turn = 0): Shape => ({ mode, tilt, turn, views: [['photo', 1, 0, 0, 0]], spots: [] })
const depths = (s: Shape) => { const r = raise(round(), n, s, s.views[0], 5); return Array.from({ length: r.count }, (_, i) => [r.at[i * 3], r.at[i * 3 + 1], r.at[i * 3 + 2]]) }
const deepest = (s: Shape) => Math.max(...depths(s).map((p) => Math.abs(p[2])))

describe('lifting pictures into space', () => {
  it('gives every shape real depth', () => {
    for (const mode of ['edge', 'ball', 'shell', 'cloud'] as const) expect(deepest(shape(mode))).toBeGreaterThan(0.25)
  })
  it('keeps a face-on disc thin and tilts the others', () => {
    const outer = (s: Shape) => Math.max(...depths(s).filter((p) => Math.hypot(p[0], p[1]) > 0.3).map((p) => Math.abs(p[2])))
    expect(outer(shape('disc'))).toBeLessThan(0.15)
    expect(outer(shape('disc', 60))).toBeGreaterThan(0.6)
  })
  it('puts disc points on the tilted plane', () => {
    const s = shape('disc', 45, 30)
    for (const [x, y, z] of depths(s).filter((p) => Math.hypot(p[0], p[1]) > 0.3)) expect(Math.abs(z - depthOf(s, x, y))).toBeLessThan(0.16)
  })
  it('puts clickable places on the disc too', () => {
    const s = shape('disc', 45, 0)
    expect(spotAt(s, ['a', 0.5, 0, ''])[2]).toBeCloseTo(-0.5)
  })
  it('skips the black sky and returns the same cloud every time', () => {
    const s = shape('cloud'), a = raise(round(), n, s, s.views[0], 5), b = raise(round(), n, s, s.views[0], 5)
    expect(a.count).toBeLessThan(n * n)
    expect(a.at).toEqual(b.at)
  })
})
