import { describe, expect, it } from 'vitest'
import { Body, Equator, Horizon, Observer } from 'astronomy-engine'
import { dayFacts, moonPhaseName } from '../src/day/sky'
import { AU, axesAt, cross, DAY_MS, dot, length, lockedAxes, moonAt, orbitAt, passAt, passOf, planetAt, PLANETS, sub, latLon, surfacePoint, unit } from '../src/space/ephemeris'

const at = (iso: string) => Date.parse(iso)

describe('planets', () => {
  it('puts Earth where it really was', () => {
    // At the March equinox of 2000 Earth is seen from the Sun at ecliptic longitude 180.
    const [x, y, z] = planetAt('earth', at('2000-03-20T07:35:00Z'))
    expect(x / AU).toBeLessThan(-0.99)
    expect(Math.abs(y / AU)).toBeLessThan(0.001)
    expect(Math.abs(z / AU)).toBeLessThan(0.002)
  })
  it('gets the record close approach of Mars right', () => {
    const t = at('2003-08-27T09:51:00Z')
    expect(length(sub(planetAt('mars', t), planetAt('earth', t))) / 1e6).toBeCloseTo(55.76, 1)
  })
  it('moves counterclockwise seen from the north and stays finite in every supported year', () => {
    for (const id in PLANETS) for (const year of [1900, 1969, 2034]) {
      const a = planetAt(id, at(`${year}-01-01T00:00:00Z`)), b = planetAt(id, at(`${year}-01-10T00:00:00Z`))
      expect(a.every(Number.isFinite)).toBe(true)
      expect(cross(a, b)[1]).toBeGreaterThan(0)
    }
  })
})

describe('globes', () => {
  it('turns the right side of Earth to the Sun', () => {
    // At noon UTC on the equinox the Sun stands over longitude 2 east (the equation of time) on the equator.
    const t = at('2020-03-20T12:00:00Z')
    const sun = latLon(axesAt('earth', t), sub([0, 0, 0], planetAt('earth', t)))
    expect(sun.lat).toBeCloseTo(0, 0)
    expect(sun.lon).toBeGreaterThan(1)
    expect(sun.lon).toBeLessThan(3)
  })
  it('has the Sun at the right height over any place, in every year', () => {
    for (const year of [1900, 1945, 1969, 1998, 1999, 2000, 2001, 2012, 2026, 2034]) for (const when of ['01-05T12:00Z', '04-20T03:20Z', '07-14T12:00Z', '10-30T19:45Z']) {
      const t = at(`${year}-${when}`), axes = axesAt('earth', t), sun = unit(sub([0, 0, 0], planetAt('earth', t)))
      for (const [lat, lon] of [[48.86, 2.29], [35.66, 139.7], [40.7, -74], [-22.95, -43.2], [14.6, 121]]) {
        const seen = new Observer(lat, lon, 0), eq = Equator(Body.Sun, new Date(t), seen, true, true)
        const height = (Math.asin(dot(sun, surfacePoint(axes, lat, lon))) * 180) / Math.PI
        expect(Math.abs(height - Horizon(new Date(t), seen, eq.ra, eq.dec).altitude), `${year}-${when} at ${lat}, ${lon}`).toBeLessThan(0.05)
      }
    }
  })
  it('drops the shadow of the 1999 eclipse on Romania', () => {
    // NASA's eclipse tables put the greatest eclipse at 11:03 UTC, 45.1 north and 24.3 east.
    const t = at('1999-08-11T11:03:00Z'), moon = moonAt('moon', t), way = unit(sub(moon, sub([0, 0, 0], planetAt('earth', t))))
    const b = dot(way, moon), shadow = latLon(axesAt('earth', t), sub(moon, way.map((x) => x * (b + Math.sqrt(b * b - length(moon) ** 2 + 6371 ** 2))) as [number, number, number]))
    expect(Math.abs(shadow.lat - 45.1)).toBeLessThan(1)
    expect(Math.abs(shadow.lon - 24.3)).toBeLessThan(1.5)
  })
  it('lights the north in June and keeps the axes at right angles', () => {
    const t = at('2020-06-21T12:00:00Z'), axes = axesAt('earth', t)
    expect(latLon(axes, sub([0, 0, 0], planetAt('earth', t))).lat).toBeCloseTo(23.4, 0)
    expect(dot(cross(axes.north, axes.prime), axes.east)).toBeCloseTo(1, 6)
    const back = latLon(axes, surfacePoint(axes, 14.6, 121))
    expect(back.lat).toBeCloseTo(14.6, 5)
    expect(back.lon).toBeCloseTo(121, 5)
  })
  it('shows the near side of the Moon to Earth', () => {
    const t = at('2020-01-10T00:00:00Z'), place = moonAt('moon', t)
    const { lat, lon } = latLon(axesAt('moon', t), sub([0, 0, 0], place))
    expect(Math.abs(lat)).toBeLessThan(8)
    expect(Math.abs(lon)).toBeLessThan(9)
  })
  it('agrees with the sky seen from Manila', () => {
    const t = at('1998-07-14T04:00:00Z')
    const seen = Equator(Body.Moon, new Date(t), new Observer(0, 0, 0), false, false)
    expect(length(moonAt('moon', t)) / AU).toBeCloseTo(seen.dist, 3)
    const io = moonAt('io', t)
    expect(length(io)).toBeGreaterThan(415_000)
    expect(length(io)).toBeLessThan(428_000)
    expect(dot(lockedAxes('titan', moonAt('titan', t)).prime, unit(moonAt('titan', t)))).toBeCloseTo(-1, 6)
  })
})

describe('asteroid flybys', () => {
  it('passes at the distance, speed and moment NASA gives', () => {
    const time = at('1998-07-14T04:01:00Z')
    const orbit = { a: 0.8301862955542877, e: 0.4072204661611313, i: 1.907762969976933, node: 242.4248603648715, peri: 214.2297402532856, mean: 261.5071293977554, epoch: 2461000.5 }
    const pass = passOf({ name: 'X', diameterMinM: 1, diameterMaxM: 2, missKm: 21_117_739, missLunar: 54.9, speedKms: 8, hazardous: false, time, orbit })
    expect(length(passAt(pass, time))).toBeCloseTo(21_117_739, -1)
    expect(length(passAt(pass, time + DAY_MS))).toBeGreaterThan(21_117_739)
    expect(length(sub(passAt(pass, time + 1000), passAt(pass, time)))).toBeCloseTo(8, 3)
    // The orbit alone, without any pull from the planets, should land in the right neighbourhood.
    expect(length(sub(orbitAt(orbit, time), planetAt('earth', time))) / AU).toBeLessThan(0.3)
  })
})

describe('day facts', () => {
  it('knows the Moon and the nearest planet', () => {
    expect(dayFacts('1999-08-11').moon).toBe('new moon')
    expect(dayFacts('2000-01-21').moon).toBe('full moon')
    expect(dayFacts('2003-08-27')).toMatchObject({ nearest: 'Mars', nearestMillionKm: 56 })
  })
  it('names phases between the four exact ones', () => {
    expect([45, 135, 225, 315, 358, 270].map(moonPhaseName)).toEqual(['waxing crescent', 'waxing gibbous', 'waning gibbous', 'waning crescent', 'new moon', 'last quarter'])
  })
})
