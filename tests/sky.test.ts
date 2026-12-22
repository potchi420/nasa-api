import { describe, expect, it } from 'vitest'
import { Body } from 'astronomy-engine'
import { dayFacts, moonPhaseName, PLANETS, planetAt } from '../src/lib/sky'

const at = (iso: string) => new Date(iso).getTime()

describe('sky', () => {
  it('puts Earth, the Moon and planets where they really were', () => {
    // Total solar eclipse of 11 August 1999, and the full moon of 21 January 2000.
    expect(dayFacts('1999-08-11').moon).toBe('new moon')
    expect(dayFacts('2000-01-21').moon).toBe('full moon')
    // Mars' record close approach: 55.76 million km on 27 August 2003.
    expect(dayFacts('2003-08-27')).toMatchObject({ nearest: 'Mars', nearestMillionKm: 56 })
    // At the March equinox Earth is seen from the Sun at ecliptic longitude 180.
    const [x, y, z] = planetAt(Body.Earth, at('2000-03-20T07:35:00Z'))
    expect(x).toBeLessThan(-5.9)
    expect(Math.abs(y)).toBeLessThan(0.02)
    expect(Math.abs(z)).toBeLessThan(0.05)
  })
  it('moves planets counterclockwise seen from the north', () => {
    const [x0, , z0] = planetAt(Body.Earth, at('2000-01-01T00:00:00Z'))
    const [x1, , z1] = planetAt(Body.Earth, at('2000-01-10T00:00:00Z'))
    expect(x0 * -z1 - -z0 * x1).toBeGreaterThan(0)
  })
  it('returns finite positions across every supported year', () => {
    for (const { body } of PLANETS)
      for (const year of [1900, 1950, 2026]) expect(planetAt(body, at(`${year}-01-01T00:00:00Z`)).every(Number.isFinite)).toBe(true)
  })
  it('names phases between the four exact ones', () => {
    expect(moonPhaseName(45)).toBe('waxing crescent')
    expect(moonPhaseName(135)).toBe('waxing gibbous')
    expect(moonPhaseName(225)).toBe('waning gibbous')
    expect(moonPhaseName(315)).toBe('waning crescent')
    expect(moonPhaseName(358)).toBe('new moon')
    expect(moonPhaseName(270)).toBe('last quarter')
  })
})
