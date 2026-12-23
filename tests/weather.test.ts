import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cloudNote, cloudsOn, CLOUD_MAPS, windAt } from '../src/space/weather'

describe('weather on the giant planets', () => {
  it('has every map it names, oldest first', () => {
    for (const maps of Object.values(CLOUD_MAPS)) {
      expect(maps.map((m) => m.day)).toEqual(maps.map((m) => m.day).toSorted())
      for (const m of maps) if (m.file) expect(existsSync(`public/textures/${m.file}.jpg`), m.file).toBe(true)
    }
    expect(existsSync('public/textures/jupiter-hi.jpg')).toBe(true)
  })
  it('picks the map nearest to the day', () => {
    expect(cloudsOn('jupiter', '1900-01-01')?.file).toBe('jupiter-1995')
    expect(cloudsOn('jupiter', '2017-05-01')?.file).toBe('jupiter-2017')
    expect(cloudsOn('neptune', '1989-08-25')?.by).toBe('Voyager 2')
    expect(cloudsOn('uranus', '1986-01-24')?.file).toBeUndefined()
    expect(cloudsOn('mars', '2020-01-01')).toBeUndefined()
  })
  it('says how close the map is', () => {
    expect(cloudNote('jupiter', '2017-04-03')).toContain('These are its real clouds from 3 April 2017')
    expect(cloudNote('jupiter', '1950-04-03')).toContain('The nearest real map')
    expect(cloudNote('mars', '2017-04-03')).toBeUndefined()
  })
  it('blows the right way', () => {
    expect(windAt('jupiter', 24)).toBeGreaterThan(90)
    expect(windAt('jupiter', -20)).toBeLessThan(-30)
    expect(windAt('saturn', 0)).toBeGreaterThan(300)
    expect(windAt('neptune', 0)).toBeLessThan(-350)
    for (const p of ['jupiter', 'saturn', 'uranus', 'neptune']) for (let lat = -90; lat <= 90; lat += 3) expect(Math.abs(windAt(p, lat))).toBeLessThan(450)
  })
})
