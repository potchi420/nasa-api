import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { depthOf, half16, raise, smoothUp, spotAt, windOf, type Shape } from '../src/space/volume'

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
  it('finds which way the arms wind, and how tightly', () => {
    for (const wind of [2, -1.6]) expect(windOf((a, b) => 1 + Math.cos(2 * (Math.atan2(b, a) - wind * Math.log(Math.hypot(a, b)))), 1) / wind).toBeCloseTo(1, 0)
  })
  it('keeps foreground stars out of a round galaxy', () => {
    const px = round()
    px.set([255, 255, 255, 255], (Math.round(n / 2) * n + Math.round(n * 0.8)) * 4)
    const s = shape('ball'), { face } = raise(px, n, s, s.views[0], 5), at = Math.round(0.6 * face!.wide)
    expect(face!.rgba[at * 4 + 2]).toBeLessThan(90)
  })
  it('makes a coarse map finer without changing its heights', () => {
    const flat = smoothUp(new Float32Array(25).fill(0.7), 5, 3), slope = smoothUp(Float32Array.from({ length: 36 }, (_, i) => i % 6), 6, 4)
    for (const v of flat) expect(v).toBeCloseTo(0.7, 5)
    expect(slope[12 * 24 + 13] - slope[12 * 24 + 12]).toBeCloseTo(0.25, 5)
  })
  it('writes numbers the way graphics cards read them', () => {
    expect([0, 1, 0.5, -2, 1.3, 0.99999].map(half16)).toEqual([0, 0x3c00, 0x3800, 0xc000, 0x3d33, 0x3c00])
  })
})

describe('the shapes of real galaxies and nebulae', () => {
  const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, 'utf8'))
  const shapes: [string, Shape][] = Object.entries(read('deep-shapes')), known = new Map(read('deep-sky').map((r: string[]) => [r[0], r[7]]))
  it('has a picture for every kind of light', () => {
    for (const [id, s] of shapes) {
      expect(s.views.length, id).toBeGreaterThan(0)
      for (const [light] of s.views) expect(light === 'photo' ? known.get(id) : existsSync(`public/textures/deep/${id}-${light}.webp`), `${id} ${light}`).toBeTruthy()
    }
  })
  it('puts places inside and gives real days', () => {
    for (const [id, s] of shapes) for (const [name, west, north, about, , day] of s.spots) {
      expect(Math.hypot(west, north), `${id} ${name}`).toBeLessThan(1.6)
      expect(about.length).toBeGreaterThan(10)
      if (day) expect(day >= '1900-01-01' && !Number.isNaN(Date.parse(day)), `${id} ${name}`).toBe(true)
    }
  })
})
