import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOADING, type DayData } from '../src/day/data'
import { buildMoments, daylightAt, tourOf } from '../src/day/moments'
import { MILESTONES } from '../src/day/milestones'
import { overlayFor } from '../src/day/images'
import { BODY } from '../src/space/bodies'
import { isRealDay } from '../shared/dates'

const none = { flights: [], spacewalks: [], planets: [], stars: [] }
const asteroid = { name: '2000 AA', diameterMinM: 10, diameterMaxM: 20, missKm: 100_000, missLunar: 0.3, speedKms: 9, hazardous: false, time: Date.parse('1998-07-14T04:00:00Z'), orbit: null }

const places = new Set((JSON.parse(readFileSync('public/data/deep-sky.json', 'utf8')) as string[][]).map((d) => `deep-${d[0]}`))

describe('moments', () => {
  it('leads with history when there is some', () => {
    expect(buildMoments('1969-07-20', LOADING, none, '2026-12-22')[0].title).toBe('People land on the Moon')
  })
  it('always has something to show for an ordinary day', () => {
    const list = buildMoments('1931-05-05', LOADING, none, '2026-12-22')
    expect(list.length).toBeGreaterThanOrEqual(2)
    expect(list.every((m) => m.title && m.text && BODY.has(m.focus))).toBe(true)
  })
  it('ranks a very close asteroid above routine facts', () => {
    const data = { ...LOADING, asteroids: { status: 'exact', day: '1998-07-14', data: [asteroid] } } as DayData
    expect(buildMoments('1998-07-14', data, none, '2026-12-22')[0]).toMatchObject({ id: 'flyby', focus: 'flyby:2000 AA' })
  })
  it('sends you to the Moon for the walks that were there', () => {
    const walk = (t: string, d: string, v: string, h: string, s = '') => ({ t, d, v, h, s })
    const spacewalks = [walk('David Scott, James Irwin', '1971-08-02', 'Apollo 15', '4:49'), walk('David Scott, James Irwin', '1971-08-02', 'Apollo 15', '0:05', 'Jettison suit backpacks'), walk('Al Worden', '1971-08-05', 'Apollo 15', '0:39', 'First transearth EVA'), walk('Ed White', '1965-06-03', 'Gemini IV', '0:36')]
    const on = (day: string) => buildMoments(day, LOADING, { ...none, spacewalks }, '2026-12-22').filter((m) => m.id.startsWith('walk'))
    expect(on('1971-08-02')).toMatchObject([{ focus: 'moon', title: 'Two people walked on the Moon', text: 'David Scott and James Irwin of Apollo 15 were outside for 4 h 49 min.' }])
    expect(on('1971-08-05')).toMatchObject([{ focus: 'earth', title: 'Someone was outside', text: 'Al Worden went on a spacewalk that lasted 39 min from Apollo 15.' }])
  })
  it('ignores a fireball from another day', () => {
    const fire = { time: '1998-08-30T00:20:12Z', lat: 1, lon: 1, energyKt: 50, altitudeKm: null, daysAway: 47 }
    const data = { ...LOADING, fireball: { status: 'nearby', day: '1998-08-30', data: fire } } as DayData
    expect(buildMoments('1998-07-14', data, none, '2026-12-22').some((m) => m.id === 'fireball')).toBe(false)
  })
  it('says who was up there and finds the star for an age', () => {
    const extra = { flights: [{ t: 'STS-1', d: '1981-04-12', e: '1981-04-14', c: ['John Young', 'Robert Crippen'] }], spacewalks: [], planets: [], stars: [{ id: 'star-x', name: 'X', mag: 4, ly: 45.6, err: 0.1, by: 'Gaia' as const, row: 0 }] }
    const list = buildMoments('1981-04-13', LOADING, extra, '2026-12-22')
    expect(list.find((m) => m.id === 'crew')?.title).toBe('At least 2 people were in space')
    expect(list.find((m) => m.id === 'star')?.title).toContain('X')
  })
  it('does not describe the future as if it had happened', () => {
    expect(buildMoments('2031-03-03', LOADING, none, '2026-12-22').filter((m) => m.id !== 'also')).toEqual([])
  })
  it('keeps the biggest stop first and does not repeat a stop', () => {
    const list = buildMoments('1998-07-14', LOADING, none, '2026-12-22'), tour = tourOf(list)
    expect(tour[0]).toBe(list[0])
    expect(new Set(tour.map((m) => m.id)).size).toBe(tour.length)
  })
  it('puts a place in daylight', () => {
    expect(new Date(daylightAt('2020-01-05', 121)).getUTCHours()).toBe(3)
    expect(new Date(daylightAt('2020-01-05', -90)).getUTCHours()).toBe(18)
  })
  it('has real dates and places for every milestone', () => {
    for (const m of MILESTONES) { expect(isRealDay(m.day), m.day).toBe(true); expect(BODY.has(m.focus) || places.has(m.focus), m.focus).toBe(true) }
  })
  it('picks the overlay that covers the date', () => {
    expect(overlayFor('sea', '1998-07-14')?.layer).toContain('AVHRR')
    expect(overlayFor('sea', '2020-01-05')?.layer).toContain('MUR')
    expect(overlayFor('fires', '1998-07-14')).toBeUndefined()
  })
})
