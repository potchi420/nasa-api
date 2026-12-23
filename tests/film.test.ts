import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Moment } from '../src/day/moments'
import { Projector, type Screen } from '../src/film/projector'
import { brief, leads, reading, scenesOf, sinceThen, type Reel, type Scene } from '../src/film/script'
import type { Space } from '../src/space/engine'

beforeAll(() => { vi.stubGlobal('matchMedia', () => ({ matches: false })); vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) }) })

const moment = (id: string, rank: number, focus = 'earth'): Moment => ({ id, rank, focus, title: id, text: `${id} happened. It was a big day.`, source: 'a test' })
/** Stands in for the 3D view: a clock that the test moves, and a list of where it was told to fly. */
function stage() {
  const flights: string[] = [], nothing = () => {}
  const space = {
    clock: 0, time: 0, galaxyCount: 43_423, frames: new Set<() => void>(),
    exists: () => true, known: () => ({ radiusKm: 6371 }), starsWithin: () => 12, worldsOf: () => [], viewOf: () => [0, 0, 1], deepInfo: (id: string) => ({ name: id, ly: 4e7 }),
    ready: nothing, setFilm: nothing, setDrift: nothing, scrub: nothing, goTo: nothing, arrive: nothing, flyTo: (id: string) => flights.push(id),
  }
  const run = (ms: number) => { for (let t = 0; t < ms; t += 50) { space.clock += 50; for (const f of [...space.frames]) f() } }
  return { space: space as unknown as Space, flights, run }
}
const star = { id: 'star-x', name: 'X', mag: 4, ly: 28, err: 0.1, by: 'Gaia' as const, row: 0 }
const reel = (moments: Moment[], more: Partial<Reel> = {}): Reel => ({
  day: '1998-05-14', now: Date.UTC(2026, 11, 23), moments: () => moments, settled: () => true, photo: () => false,
  birthday: () => ({ kind: 'star', star, years: 28.6, left: Date.UTC(1998, 3, 1), others: [] }) as unknown as ReturnType<Reel['birthday']>, ...more,
})

describe('what the film says', () => {
  it('keeps whole sentences and never too many', () => {
    expect(brief('One. Two. Three.')).toBe('One. Two. Three.')
    const long = brief(`${'A sentence of some length. '.repeat(20)}`)
    expect(long.length).toBeLessThanOrEqual(170)
    expect(long.endsWith('.')).toBe(true)
    expect(brief('It weighed 6.5 tonnes. Then it fell.', 24)).toBe('It weighed 6.5 tonnes.')
    expect(brief('word '.repeat(90)).endsWith('…')).toBe(true)
  })
  it('counts laps around the Sun', () => {
    expect(sinceThen('1998-05-14', '2026-12-23')).toContain('28 times')
    expect(sinceThen('2025-12-20', '2026-12-23')).toContain('once')
    expect(sinceThen('2026-12-13', '2026-12-23')).toContain('26 million km')
    expect(sinceThen('2026-12-23', '2026-12-23')).toBe('')
  })
  it('leaves words up long enough to read, but not forever', () => {
    expect(reading({ title: 'Hi', text: '' })).toBeGreaterThan(4000)
    expect(reading({ title: 'x'.repeat(60), text: 'y'.repeat(600) })).toBeLessThan(10_000)
  })
})

describe('what the film shows', () => {
  it('leads with the biggest event and skips what has nothing to look at', () => {
    expect(leads([moment('star', 99), moment('picture', 98), moment('storm', 80, 'sun'), moment('crew', 44, 'mir')]).map((m) => m.id)).toEqual(['storm', 'crew'])
  })
  it('takes a second event only when it is somewhere else and big enough', () => {
    expect(leads([moment('landing', 100, 'moon'), moment('walk', 66, 'moon'), moment('small', 20, 'mars')]).map((m) => m.id)).toEqual(['landing'])
    expect(leads([])).toEqual([])
  })
  it('goes from Earth to the galaxies, and starts with the ride back unless it is today', () => {
    const { space } = stage(), ids = (day: string) => scenesOf(reel([moment('storm', 80, 'sun')], { day })).map((make) => make(space).id)
    expect(ids('1998-05-14')).toEqual(['back', 'earth', 'event-storm', 'none', 'light', 'star', 'home', 'galaxy', 'far'])
    expect(ids(new Date().toISOString().slice(0, 10))[0]).toBe('earth')
  })
})

describe('playing it', () => {
  const screen = () => { const seen: string[] = [], words: (string | null)[] = [], state = { ended: false }; return { seen, words, state, to: { scene: (_: number, s: Scene) => seen.push(s.id), caption: (c) => words.push(c?.title ?? null), pin: () => {}, progress: () => {}, end: () => { state.ended = true } } as Screen } }
  it('plays every scene that has something in it, then ends', () => {
    const { space, flights, run } = stage(), show = screen()
    new Projector(space, scenesOf(reel([moment('storm', 80, 'sun')])), show.to).play(0)
    run(140_000)
    expect(show.seen).toEqual(['back', 'earth', 'event-storm', 'light', 'star', 'home', 'galaxy', 'far'])
    expect(show.state.ended).toBe(true)
    expect(flights.at(-1)).toBe('deep-milky-way')
  })
  it('keeps the words up while it waits for news of the day, but not for long', () => {
    const { space, run } = stage(), show = screen()
    new Projector(space, scenesOf(reel([], { settled: () => false })), show.to).play(1)
    run(10_500)
    expect(show.seen).toEqual(['earth'])
    expect(show.words.at(-1)).toBe('Earth on your day')
    run(9000)
    expect(show.seen.length).toBeGreaterThan(1)
  })
  it('steps back over empty scenes', () => {
    const { space, run } = stage(), show = screen(), film = new Projector(space, scenesOf(reel([])), show.to)
    film.play(4)
    run(100)
    film.step(-1)
    expect(show.seen).toEqual(['light', 'earth'])
  })
})
