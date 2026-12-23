import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tilesFor } from '../src/space/closeup'
import { birthdayStar, girth, readStars, starBody, yearsSince } from '../src/space/stars'
import { buildMoments, tourOf } from '../src/day/moments'
import { LOADING } from '../src/day/data'

const file = readFileSync('public/data/stars.bin')
const stars = readStars(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, JSON.parse(readFileSync('public/data/stars.json', 'utf8')))
const now = Date.parse('2026-12-23T12:00:00Z')
const extra = { flights: [], spacewalks: [], planets: [], stars: stars.named }

describe('the star catalogue', () => {
  it('puts well-known stars where they are', () => {
    const sirius = stars.byId.get('star-sirius')!, i = sirius.row * 3
    expect(sirius.ly).toBeCloseTo(8.6, 1)
    expect(Math.hypot(stars.at[i], stars.at[i + 1], stars.at[i + 2])).toBeCloseTo(sirius.ly, 1)
    // Sirius sits about 40 degrees south of the plane of the planets.
    expect((Math.asin(stars.at[i + 1] / sirius.ly) * 180) / Math.PI).toBeCloseTo(-39.6, 0)
  })
  it('estimates sizes that make sense', () => {
    expect(girth(4.83, 0.65)).toBeGreaterThan(0.9)
    expect(girth(4.83, 0.65)).toBeLessThan(1.1)
    expect(starBody(stars, stars.byId.get('star-proxima-centauri')!).about).toMatch(/red dwarf/)
    expect(starBody(stars, stars.byId.get('star-betelgeuse')!).about).toMatch(/huge red star/)
    expect(starBody(stars, stars.byId.get('star-sirius-b')!).about).toMatch(/dead star/)
  })
})

describe('the star of a day', () => {
  it('finds one for every past date old enough, close to the right distance', () => {
    let worst = 0
    for (let y = 1900; y <= 2021; y++) for (const month of ['02', '09']) {
      const day = `${y}-${month}-10`, found = birthdayStar(day, now, stars.named)
      expect(found?.kind, day).toBe('star')
      if (found?.kind === 'star') worst = Math.max(worst, Math.abs(found.off))
    }
    expect(worst).toBeLessThan(1.6)
  })
  it('says when the light of a recent day will reach its first star', () => {
    const found = birthdayStar('2025-06-01', now, stars.named)
    expect(found).toMatchObject({ kind: 'early', next: { name: 'Proxima Centauri' } })
    if (found?.kind === 'early') expect(new Date(found.reaches).getUTCFullYear()).toBe(2029)
  })
  it('has nothing for the future', () => expect(birthdayStar('2030-01-01', now, stars.named)).toBeNull())
  it('covers the last few years without a gap', () => {
    for (let d = Date.parse('2019-01-01'); d <= now; d += 20 * 86_400_000) expect(birthdayStar(new Date(d).toISOString().slice(0, 10), now, stars.named), new Date(d).toISOString()).not.toBeNull()
  })
  it('ends the tour', () => expect(tourOf(buildMoments('1998-07-14', LOADING, extra, '2026-12-23', now)).at(-1)?.id).toBe('star'))
  it('counts years', () => expect(yearsSince('2006-12-23', now)).toBeCloseTo(20, 1))
})

describe('close-up tiles', () => {
  it('stays within the map and the pixel budget', () => {
    for (const lat of [-85, 0, 60]) for (const span of [2, 20, 90]) {
      const t = tilesFor(lat, 179, span, span, 2560, 8)
      expect(t.top).toBeGreaterThanOrEqual(0)
      expect(t.top + t.rows).toBeLessThanOrEqual(t.down)
      expect(t.across * 256).toBeLessThanOrEqual(2560 + 512)
    }
  })
})
