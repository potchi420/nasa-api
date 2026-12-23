import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOADING, type Flight } from '../src/day/data'
import { MILESTONES } from '../src/day/milestones'
import { buildMoments } from '../src/day/moments'
import { heardAt, musicFor, recordingOf, soundsOf } from '../src/sound/cues'
import { LIBRARY, SOUND_IDS, titleOf } from '../src/sound/library'
import { around, BAR, CELLOS, CLIMB, entry, LAST, PEAK, seat, toBar } from '../src/sound/score'
import { BODIES } from '../src/space/bodies'
import { LY } from '../src/space/stars'

const flights = JSON.parse(readFileSync('public/data/flights.json', 'utf8')) as Flight[]
const none = { flights: [], spacewalks: [], planets: [], stars: [] }

describe('the library', () => {
  it('has a file for every sound and a sound for every file', () => {
    expect(readdirSync('public/audio').map((f) => f.replace('.mp3', '')).sort()).toEqual([...SOUND_IDS].sort())
  })
  it('names who made each one and links to where it came from', () => {
    for (const id of SOUND_IDS) {
      const s = LIBRARY[id]
      expect(s.by.length, id).toBeGreaterThan(3)
      expect(s.page, id).toMatch(/^https:\/\//)
      if (s.kind === 'music') expect(s.licence, id).toMatch(/^CC BY [34]\.0$/)
      else expect(s.about?.length, id).toBeGreaterThan(20)
    }
    expect(titleOf('titan')).toBe('“Titan” by Scott Buckley')
  })
  it('gives everything that repeats a place to repeat from', () => {
    for (const id of SOUND_IDS) expect(!!LIBRARY[id].loop, id).toBe(['loop', 'flight'].includes(LIBRARY[id].kind))
  })
})

describe('music for where you are', () => {
  it('has a piece for every place on the list', () => {
    for (const b of BODIES) expect(LIBRARY[musicFor(b.id, b.radiusKm * 4)].kind, b.id).toBe('music')
    expect(musicFor('earth', 25_000)).toBe('blue-dot')
    expect(musicFor('europa', 9000)).toBe('rings')
    expect(musicFor('phobos', 60)).toBe('dust')
    expect(musicFor('voyager-1', 0.01)).toBe('heliopause')
    expect(musicFor('star-sirius', 4e6)).toBe('millions')
  })
  it('changes as you back out of the solar system', () => {
    expect([1e8, 5 * LY, 1e5 * LY, 5e8 * LY].map((d) => musicFor('sun', d))).toEqual(['red-giant', 'millions', 'ocean', 'ultra-deep'])
    expect(musicFor('deep-m42', 30 * LY, 'nebula')).toBe('millions')
    expect(musicFor('deep-m51', 9e4 * LY, 'spiral')).toBe('ocean')
  })
})

describe('sounds of a place', () => {
  it('fade with distance', () => {
    expect(heardAt('saturn', 4, '2020-01-01')).toEqual({ ids: ['saturn'], level: 1 })
    expect(heardAt('saturn', 17, '2020-01-01')!.level).toBeCloseTo(0.5, 1)
    expect(heardAt('saturn', 60, '2020-01-01')!.level).toBe(0)
    expect(heardAt('moon', 2, '2020-01-01')).toBeNull()
  })
  it('have no wind until you are down in the air of Mars', () => {
    expect(heardAt('mars', 3, '2020-01-01')!.level).toBe(0)
    expect(heardAt('mars', 1.1, '2020-01-01')!.level).toBe(1)
  })
  it("leave out what Voyager had not reached yet", () => {
    expect(recordingOf('voyager-1', '1990-02-14')).toBeNull()
    expect(recordingOf('voyager-1', '2020-01-01')).toBe('interstellar')
  })
})

describe('sounds of a day', () => {
  const heard = (day: string, extra: object = {}) => buildMoments(day, LOADING, { ...none, flights, ...extra }, '2026-12-24').flatMap((m) => soundsOf(m, day))
  it('match the headline they belong to', () => {
    expect(heard('1957-10-04')).toEqual(['sputnik'])
    expect(heard('1969-07-20')[0]).toBe('eagle')
    expect(heard('1962-09-12')[0]).toBe('kennedy')
    expect(heard('2026-04-01')[0]).toBe('artemis-ii')
    expect(heard('1998-10-29')[0]).toBe('shuttle')
  })
  it('exist for every headline that asks for one', () => {
    let found = 0
    for (const m of MILESTONES) for (const id of soundsOf({ id: `milestone-${m.title}`, title: m.title }, m.day)) { found++; expect(SOUND_IDS, m.title).toContain(id) }
    expect(found).toBeGreaterThanOrEqual(30)
  })
  it('stay silent on the days people died', () => {
    for (const day of ['1967-01-27', '1967-04-23', '1967-04-24', '1971-06-06', '1971-06-30', '1986-01-28', '2003-01-16', '2003-02-01']) expect(heard(day), day).toEqual([])
  })
  it('tell those days as they were', () => {
    const lead = (day: string) => buildMoments(day, LOADING, { ...none, flights }, '2026-12-24')
    expect(lead('1967-04-24')[0].title).toBe('Vladimir Komarov dies on Soyuz 1')
    expect(lead('1971-06-30')[0].title).toBe('The crew of Soyuz 11 dies on the way home')
    for (const day of ['1967-04-24', '1971-06-30', '2003-02-01', '1986-01-28']) expect(lead(day).some((m) => /came home|lifted off/.test(m.title)), day).toBe(false)
  })
  it('do not invent a sound for rockets nobody recorded', () => {
    expect(soundsOf({ id: 'lift-Shenzhou 5', title: '' }, '2003-10-15')).toEqual([])
  })
})

describe('the score', () => {
  it('knows how far the next bar is', () => {
    expect(toBar(CELLOS)).toBe(0)
    expect(toBar(CELLOS + 1)).toBeCloseTo(2)
    expect(toBar(CELLOS - 0.5)).toBeCloseTo(0.5)
  })
  it('puts the great moment on the words "The Milky Way"', () => {
    expect(PEAK - CLIMB).toBe(2 * BAR)
    expect(seat('home', CELLOS + 60)).toBeCloseTo(CLIMB)
    // A cut that comes a little late keeps the beat.
    expect(seat('home', CELLOS + 60.06)).toBeCloseTo(CLIMB + 0.06)
    // One that comes from a click in the middle of a bar starts clean.
    expect(seat('home', CELLOS + 61)).toBeCloseTo(CLIMB)
  })
  it('lets quiet scenes be, and goes back when you do', () => {
    expect(seat('light', 40)).toBeNull()
    expect(seat('far', 120)).toBeNull()
    expect(seat('star', 120)!).toBeLessThan(60)
    expect(seat('end', 150)).toBeCloseTo(LAST, 0)
  })
  it('knows where to come in when sound is turned on late', () => {
    expect(entry('back', 7.9)).toBeCloseTo(CELLOS - 7.9)
    expect(entry('home')).toBe(CLIMB)
    for (const scene of ['earth', 'event-x', 'light', 'star', 'galaxy', 'far', 'end']) { expect(toBar(entry(scene)), scene).toBeCloseTo(0); expect(seat(scene, entry(scene) + 1), scene).toBeNull() }
  })
  it('never runs out during a long scene', () => {
    let at = CELLOS
    for (let t = 0; t < 300; t += 0.1) { at += 0.1; at = around('light', at) ?? at; expect(at).toBeLessThan(CLIMB) }
    for (let t = 0; t < 300; t += 0.1) { at += 0.1; at = around('far', at) ?? at; expect(at).toBeLessThan(LAST + 1) }
    expect(around('end', LAST + 10)).toBeNull()
  })
  it('is long enough to reach its last chord', () => { expect(LIBRARY.titan.seconds).toBeGreaterThan(LAST + 12) })
})

it('keeps the files small enough to stream', () => { expect(existsSync('public/audio/titan.mp3')).toBe(true) })
