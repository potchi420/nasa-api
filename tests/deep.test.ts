import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Cosmic } from '../src/day/data'
import { LOADING } from '../src/day/data'
import { buildMoments } from '../src/day/moments'
import { GALAXY_CENTRE, GALAXY_NORTH, burstOf, deepBody, readDeep, readGalaxies, scatter, vast } from '../src/space/deep'
import { dot, length, unit } from '../src/space/ephemeris'
import { LY } from '../src/space/stars'

const read = (f: string) => readFileSync(`public/data/${f}`)
const all = readDeep(JSON.parse(read('deep-sky.json').toString()))
const at = (id: string) => all.find((d) => d.id === `deep-${id}`)!
const cosmic = JSON.parse(read('cosmic.json').toString()) as Cosmic
const none = { flights: [], spacewalks: [], planets: [], stars: [], cosmic }

describe('deep sky', () => {
  it('has the Messier list and gives each its own address', () => {
    expect(all.filter((d) => /-m\d+$/.test(d.id)).length).toBe(108) // M102 is M101 again, and nobody lists a distance for M73
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length)
    for (const d of all) { expect(length(d.at) / LY / d.ly, d.name).toBeCloseTo(1, 6); expect(d.across, d.name).toBeGreaterThan(0) }
  })
  it('puts things where they are', () => {
    expect(at('m31').ly / 1e6).toBeCloseTo(2.5, 0)
    expect(at('m42').ly).toBeGreaterThan(1200)
    expect(length(at('m32').at.map((v, i) => v - at('m31').at[i]) as [number, number, number]) / LY).toBeLessThan(2e5)
    expect(dot(unit(at('milky-way').at), GALAXY_CENTRE)).toBeGreaterThan(0.9999)
    expect(Math.abs(dot(GALAXY_NORTH, GALAXY_CENTRE))).toBeLessThan(0.01)
  })
  it('has a file for every picture', () => { for (const d of all) if (d.picture) expect(read(`../textures/deep/${d.picture}.webp`).length).toBeGreaterThan(5000) })
  it('describes all of them without gaps', () => { for (const d of all) expect(JSON.stringify(deepBody(d)), d.name).not.toMatch(/NaN|undefined|Infinity/) })
  it('scatters the same stars every time, inside the ball', () => {
    const a = scatter('home', 3000, 5), b = scatter('home', 3000, 5)
    expect(a.at).toEqual(b.at)
    for (let i = 0; i < a.at.length; i++) expect(Math.abs(a.at[i])).toBeLessThan(1.05)
  })
  it('reads the galaxy survey', () => {
    const f = read('galaxies.bin'), g = readGalaxies(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer)
    expect(g.count).toBeGreaterThan(43_000)
    expect(g.light.every((l) => l >= 0 && l < 33)).toBe(true)
  })
  it('says big numbers plainly', () => { expect([vast(2_540_000), vast(1490), vast(1.39e9), vast(7.2)]).toEqual(['2.5 million', '1,500', '1.4 billion', '7.2']) })
})

describe('cosmic events', () => {
  it('tells the first gravitational wave on its day', () => {
    const list = buildMoments('2015-09-14', LOADING, none, '2026-12-23')
    expect(list[0].title).toBe('The first gravitational wave')
    expect(list.find((m) => m.id === 'wave')!.text).toMatch(/09:50 UTC.*35 and 30 times.*1.4 billion light-years.*GW150914/)
  })
  it('shows a burst where it came from', () => {
    const m = buildMoments('2022-10-09', LOADING, none, '2026-12-23').find((x) => x.id === 'burst')!
    expect(m.focus).toMatch(/^deep-burst-\d+$/)
    expect(m.text).toMatch(/13:1\d UTC/)
  })
  it('never leaves gaps in a burst', () => { for (const b of cosmic.bursts) expect(JSON.stringify(burstOf(b, 0).body)).not.toMatch(/NaN|undefined|null/) })
  it('stays quiet before anyone was listening', () => expect(buildMoments('1950-05-05', LOADING, none, '2026-12-23').some((m) => m.id === 'burst' || m.id === 'wave')).toBe(false))
})
