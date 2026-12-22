import { describe, expect, it } from 'vitest'
import { dayProblem, isRealDay } from '../shared/dates'
import { plainText } from '../server/lib/http'
import { candidateDays, findImage } from '../server/sources/apod'
import { toFireballs } from '../server/sources/fireball'
import { toAsteroids } from '../server/sources/neows'

describe('dates', () => {
  it('rejects days that do not exist, are too early or are in the future', () => {
    expect(isRealDay('2000-02-29')).toBe(true)
    expect(isRealDay('1900-02-29')).toBe(false)
    expect(isRealDay('1998-7-14')).toBe(false)
    expect(dayProblem('1899-12-31')).toMatch(/1900/)
    expect(dayProblem('2999-01-01')).toMatch(/happened/)
    expect(dayProblem('1998-07-14')).toBeNull()
  })
})

describe('picture', () => {
  const placeholder = 'https://assets.science.nasa.gov/content/misc/news-thumbnail.png'
  it('finds the real image behind a placeholder', () => {
    const real = 'https://assets.science.nasa.gov/content/apod/1995/june/e_lens.gif'
    expect(findImage({ date: '', hdurl: placeholder, basic_html: `<img src="${placeholder}"><a href="${real}">` })).toBe(real)
    expect(findImage({ date: '', hdurl: placeholder, basic_html: '' })).toBeNull()
  })
  it('falls back to the same day in later years', () => {
    expect(candidateDays('1950-01-01')[0]).toBe('1996-01-01')
    expect(candidateDays('1990-07-14')[0]).toBe('1995-07-14')
    expect(candidateDays('1998-07-14')[0]).toBe('1998-07-14')
    expect(candidateDays('1988-02-29')[0]).toBe('1996-02-29')
    expect(candidateDays('2026-12-22', '2026-12-22')).toEqual(['2026-12-22'])
  })
  it('turns HTML into plain text', () => {
    expect(plainText('<b>Star&#039;s</b> dust &amp; gas')).toBe("Star's dust & gas")
  })
})

describe('fireball', () => {
  it('signs south and west coordinates', () => {
    const fields = ['date', 'energy', 'impact-e', 'lat', 'lat-dir', 'lon', 'lon-dir', 'alt', 'vel']
    const data = [['1998-08-30 00:20:12', '4.1', '0.14', '61.8', 'S', '171.0', 'E', null, null]]
    expect(toFireballs({ fields, data }, '1998-07-14')[0]).toMatchObject({ lat: -61.8, lon: 171, altitudeKm: null, daysAway: 47 })
    expect(toFireballs({ count: '0' }, '1998-07-14')).toEqual([])
  })
})

describe('asteroids', () => {
  it('sorts by distance and never passes the API key on', () => {
    const neo = (name: string, km: string) => ({
      name, is_potentially_hazardous_asteroid: false,
      links: { self: 'http://api.nasa.gov/x?api_key=SECRET' },
      estimated_diameter: { meters: { estimated_diameter_min: 10, estimated_diameter_max: 22 } },
      close_approach_data: [{ miss_distance: { kilometers: km, lunar: '2.04' }, relative_velocity: { kilometers_per_second: '9.99' } }],
    })
    const out = toAsteroids({ near_earth_objects: { '1998-07-14': [neo('(2004 KG1)', '900'), neo('B', '100')] } }, '1998-07-14')
    expect(out.map((a) => a.name)).toEqual(['B', '2004 KG1'])
    expect(JSON.stringify(out)).not.toContain('SECRET')
  })
})
