import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AU, DAY_MS, length } from '../src/space/ephemeris'
import { allLight, readStars } from '../src/space/stars'
import { lookOf, mildZone, readWorlds, worldAt, worldBody, worldId } from '../src/space/worlds'

const read = (f: string) => readFileSync(`public/data/${f}`)
const file = read('stars.bin')
const stars = readStars(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, JSON.parse(read('stars.json').toString()))
const systems = readWorlds(JSON.parse(read('planets.json').toString()), stars)
const all = [...systems.values()].flat()

describe('planets of other stars', () => {
  it('files nearly all of them under a star, each with its own address', () => {
    expect(all.length).toBeGreaterThan(5400)
    expect(new Set(all.map((w) => w.id)).size).toBe(all.length)
  })
  it('gives TRAPPIST-1 its seven, in order', () =>
    expect(systems.get('star-trappist-1')!.map((w) => w.name.at(-1)).join('')).toBe('bcdefgh'))
  it('keeps each on its measured orbit and brings it back after a year', () => {
    for (const w of all.filter((_, i) => i % 40 === 0)) {
      const t = Date.UTC(2020, 0, 1), far = length(worldAt(w, t)) / AU
      expect(far).toBeGreaterThan(w.au * (1 - w.e) * 0.99)
      expect(far).toBeLessThan(w.au * (1 + w.e) * 1.01)
      const a = worldAt(w, t), b = worldAt(w, t + w.days * DAY_MS)
      expect(length([a[0] - b[0], a[1] - b[1], a[2] - b[2]]) / AU).toBeLessThan(w.au * 0.01)
    }
  })
  it('never leaves a gap in a description', () => {
    for (const w of all) expect(JSON.stringify(worldBody(w, stars.byId.get(w.star)!)), w.name).not.toMatch(/NaN|Invalid|undefined|null/)
  })
  it('knows a hot giant from a frozen rock', () => {
    const by = (name: string) => all.find((w) => w.id === worldId(name))!
    expect(lookOf(by('51 Peg b'))).toBe('hot')
    expect(lookOf(by('TRAPPIST-1 h'))).toBe('ice')
    expect(lookOf(by('TRAPPIST-1 e'))).toBe('mild')
  })
  it('puts the mild zone of a red dwarf close in, around the planets known for it', () => {
    const star = stars.byId.get('star-trappist-1')!, [a, b] = mildZone(allLight(stars.absolute[star.row], stars.colour[star.row]))
    expect(a).toBeGreaterThan(0.012); expect(a).toBeLessThan(0.035); expect(b).toBeLessThan(0.07)
  })
  it('puts Earth in the mild zone of a Sun', () => { const [a, b] = mildZone(1); expect(a).toBeLessThan(1); expect(b).toBeGreaterThan(1) })
})
