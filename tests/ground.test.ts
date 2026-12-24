import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { GRID, Layers, POSTS, SIZE, unfold, type Plan } from '../src/ground/layers'
import { choose, REACH, SMALLEST } from '../src/ground/patches'
import { AIR, airAt, floorOf, heightAt, layerAt } from '../src/ground/air'
import { cloudNoise } from '../src/ground/noise'
import { airOf, arrivalOn, clockOf, frameAt, landingFor, LANDINGS, landingOf, metresTo, nextMorning, solOf, standing, stopAt, sunAt } from '../src/ground/sites'
import { dot } from '../src/space/ephemeris'

const site = (id: string) => landingOf(id)!
const plan = (id: string): Plan => JSON.parse(readFileSync(`public/ground/${id}.json`, 'utf8'))
const tile = (id: string, k: number, i: number, j: number) => {
  const b = readFileSync(`public/ground/${id}/${k}_${i}_${j}.bin`), long = b.readUInt32LE(0)
  return { webp: b.subarray(12, 16).toString() + b.subarray(20, 24).toString(), heights: unfold(inflateRawSync(b.subarray(12 + long)), b.readInt32LE(4), b.readFloatLE(8)) }
}

describe('landing sites', () => {
  it('has the Sun where it was for the Apollo crews', () => {
    // From the mission reports: 10.8, 12.2 and 13.3 degrees.
    for (const [id, height] of [['apollo-11', 10.8], ['apollo-15', 12.2], ['apollo-17', 13.3]] as const) {
      const sun = sunAt(site(id), site(id).landed!)
      expect(Math.abs(sun.height - height)).toBeLessThan(0.7)
      expect(sun.sinking).toBe(false)
    }
  })
  it('counts Mars days the way the rovers do', () => {
    expect(Math.floor(solOf(site('gale'), Date.UTC(2021, 5, 10, 16, 30)))).toBe(3144)
    expect(Math.floor(solOf(site('jezero'), Date.UTC(2021, 3, 19, 7, 34)))).toBe(58)
    expect(clockOf(site('jezero'), site('jezero').landed!)).toBe('15:54')
  })
  it('arrives in daylight on Mars and at touchdown on landing days', () => {
    for (const day of ['2021-06-10', '2023-01-05', '2024-09-20']) for (const id of ['gale', 'jezero']) {
      const at = arrivalOn(site(id), day)
      expect(new Date(at).toISOString().slice(0, 10)).toBe(day)
      expect(sunAt(site(id), at).height).toBeGreaterThan(15)
    }
    expect(arrivalOn(site('apollo-11'), '1969-07-20')).toBe(site('apollo-11').landed! + 60_000)
    expect(arrivalOn(site('apollo-11'), '1950-01-01')).toBe(site('apollo-11').landed! + 60_000)
  })
  it('knows what stands there', () => {
    const s = site('apollo-17')
    expect([s.landed! - 1, s.landed! + 1, s.left! + 1].map((t) => standing(s, t))).toEqual(['nothing', 'all', 'half'])
    expect(standing(site('gale'), Date.now())).toBe('all')
  })
  it('has directions at right angles, with east to the right of north', () => {
    for (const s of LANDINGS) {
      const { up, east, south } = frameAt(s, s.landed ?? 0)
      for (const [a, b] of [[up, east], [east, south], [south, up]] as const) expect(Math.abs(dot(a, b))).toBeLessThan(1e-6)
      const [x, z] = metresTo(s, s.lat + 0.01, s.lon + 0.01)
      expect(x).toBeGreaterThan(0)
      expect(z).toBeLessThan(0)
    }
  })
  it('offers to stand where the day happened', () => {
    expect(landingFor({ id: 'milestone-x', title: 'People land on the Moon', focus: 'moon' }, '1969-07-20')?.id).toBe('apollo-11')
    expect(landingFor({ id: 'mars', title: 'Perseverance and Curiosity were taking photos on Mars', focus: 'mars' }, '2023-06-10')?.id).toBe('jezero')
    expect(landingFor({ id: 'mars', title: 'Curiosity was taking photos on Mars', focus: 'mars' }, '2015-06-10')?.id).toBe('gale')
    expect(landingFor({ id: 'milestone-y', title: 'Earthrise', focus: 'moon' }, '1968-12-24')).toBeUndefined()
  })
  it('moves the rover along its route', () => {
    const route = [[0, 0, 0, 0, 0, 0], [10, 300, 400, 90, 0, 0], [20, 300, 1400, 0, 0, 0]]
    expect(stopAt(route, 9.9).stop[0]).toBe(0)
    expect(stopAt(route, 10).km).toBeCloseTo(0.5)
    expect(stopAt(route, 999)).toMatchObject({ index: 2, km: 1.5 })
  })
})

describe('ground tiles', () => {
  const built = LANDINGS.filter((s) => !airOf(s))
  it('has every tile it promises, for every site', () => {
    expect(built.length).toBe(10)
    for (const s of built) {
      const files = new Set(readdirSync(`public/ground/${s.id}`)), p = plan(s.id), names = p.tiles.flatMap((list, k) => list.map(([i, j]) => `${k}_${i}_${j}.bin`))
      expect(names.filter((n) => !files.has(n))).toEqual([])
      expect(files.size).toBe(names.length)
      expect([p.lat, p.lon]).toEqual([s.lat, s.lon])
    }
  })
  it('unpacks heights that carry on into the next tile', () => {
    for (const s of built) {
      const a = tile(s.id, 1, -1, 0), b = tile(s.id, 1, 0, 0)
      expect(a.webp).toBe('RIFFWEBP')
      let most = 0
      for (let row = 0; row < POSTS; row++) most = Math.max(most, Math.abs(a.heights[row * POSTS + POSTS - 1] - b.heights[row * POSTS]))
      // Cliffs in the canyon drop further than that from one point to the next.
      expect(most, s.id).toBeLessThan(s.body === 'earth' ? 40 : 9)
    }
  })
  it('gives nearly the same height from fine and coarse tiles', () => {
    const p = plan('apollo-17'), layers = new Layers(p, '')
    layers.from.forEach((f) => { f[0] = f[1] = -2 })
    for (let k = 0; k < 5; k++) for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) { layers.put(k, i, j, tile('apollo-17', k, i, j).heights); layers.show(k, i, j, 1) }
    expect(Math.abs(layers.heightAt(0, 0))).toBeLessThan(1)
    for (const [x, z] of [[40, 60], [-90, 20], [333, -210], [900, 1500]]) expect(Math.abs(layers.heightAt(x, z) - layers.heightAt(x, z, 1))).toBeLessThan(6)
    // The mountains stand kilometres above the valley.
    expect(layers.heightAt(-2800, -8500)).toBeGreaterThan(900)
    expect(layers.heights.length).toBe(GRID * GRID * 5)
  })
})

describe('patches', () => {
  it('covers the ground once, finer up close', () => {
    const out = new Float32Array(4000 * 3), n = choose([-2, -2], [130, -77], 2, () => true, out)
    let area = 0, least = Infinity
    for (let i = 0; i < n; i++) { area += out[i * 3 + 2] ** 2; least = Math.min(least, out[i * 3 + 2]) }
    expect(area).toBe((SIZE[4] * 4) ** 2)
    expect(least).toBe(SMALLEST)
    // A patch next to one half its size must be far enough away to have taken on its shape.
    for (let i = 0; i < n; i++) { const [x, z, s] = out.subarray(i * 3, i * 3 + 3); if (s > SMALLEST) expect(Math.hypot(Math.max(x, -(x + s), 0), Math.max(z, -(z + s), 0), 2)).toBeGreaterThanOrEqual((REACH * s) / 2 - 1) }
  })
})

describe('every planet', () => {
  it('has somewhere to go on each of them', () => {
    for (const p of ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']) expect(LANDINGS.some((s) => s.body === p), p).toBe(true)
  })
  it('has ground files for every place with ground, all tiles there', () => {
    for (const s of LANDINGS) {
      if (airOf(s)) { expect(existsSync(`public/ground/${s.id}.json`)).toBe(false); continue }
      expect(readdirSync(`public/ground/${s.id}`).length, s.id).toBeGreaterThan(150)
      expect(tile(s.id, 0, 0, 0).webp).toBe('RIFFWEBP')
    }
  })
  it('stands above the river in the canyon, and at the edge of the drops', () => {
    // The Colorado runs a bit under 750 metres above the sea here, and each point is an average over its banks too.
    const river = Math.min(...tile('grand-canyon', 1, 0, -1).heights) + plan('grand-canyon').elevation
    expect(river).toBeGreaterThan(735)
    expect(river).toBeLessThan(760)
    expect(Math.min(...tile('cunningham', 3, -1, -1).heights)).toBeLessThan(-900)
    expect(Math.min(...tile('diana-chasma', 3, 0, 0).heights)).toBeLessThan(-1500)
  })
  it('finds the next morning on slow worlds', () => {
    for (const id of ['cunningham', 'catullus', 'venera-13', 'diana-chasma']) for (const day of ['1969-07-20', '2026-12-24']) {
      const now = Date.parse(day), then = nextMorning(site(id), now)
      expect(sunAt(site(id), then).height).toBeGreaterThan(19)
      expect(then - now).toBeLessThan(120 * 86_400_000)
    }
  })
  it('arrives in daylight over the giants', () => {
    for (const id of ['jupiter-clouds', 'saturn-clouds', 'uranus-clouds', 'neptune-clouds']) for (const day of ['1969-07-20', '1989-08-25', '2026-12-24']) expect(sunAt(site(id), arrivalOn(site(id), day)).height, `${id} ${day}`).toBeGreaterThan(4)
  })
})

describe('air of the giants', () => {
  it('agrees with what the Galileo probe measured', () => {
    // 22 bar and 152 degrees at the end, about 130 to 150 km below the 1 bar level.
    const end = airAt(AIR.jupiter, heightAt(AIR.jupiter, 22))
    expect(Math.abs(end.kelvin - 273 - 152)).toBeLessThan(12)
    expect(heightAt(AIR.jupiter, 22) / 1000).toBeGreaterThan(-150)
    expect(heightAt(AIR.jupiter, 22) / 1000).toBeLessThan(-125)
  })
  it('gives the same pressure back for every height, and warms on the way down', () => {
    for (const a of Object.values(AIR)) {
      let before = 0
      for (const bar of [0.01, 0.1, 0.4, 1, 3, a.end]) { const there = airAt(a, heightAt(a, bar)); expect(there.bar / bar).toBeCloseTo(1, 5); expect(there.kelvin).toBeGreaterThanOrEqual(before); before = there.kelvin }
      expect(airAt(a, 0).kelvin).toBeCloseTo(a.warm)
    }
  })
  it('names the clouds in order', () => {
    for (const a of Object.values(AIR)) {
      expect(layerAt(a, a.handover).next).toBe(a.decks[0])
      for (const d of a.decks) expect(layerAt(a, heightAt(a, d.bar) + 100).inside).toBe(d)
      expect(layerAt(a, floorOf(a))).toEqual({})
    }
  })
  it('makes clouds that repeat without a seam', async () => {
    const n = 16, d = (await cloudNoise(n, () => false))!, at = (x: number, y: number, z: number) => d[(z * n * n + y * n + x) * 2]
    let edge = 0, inner = 0
    for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) { edge += Math.abs(at(0, y, z) - at(n - 1, y, z)); inner += Math.abs(at(8, y, z) - at(7, y, z)) }
    expect(edge).toBeLessThan(inner * 1.7)
    expect(Math.max(...d)).toBeGreaterThan(180)
  })
})
