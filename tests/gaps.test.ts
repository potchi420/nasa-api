import { describe, expect, it } from 'vitest'
import { filledText, sparesFor } from '../src/day/images'
import { keepMask } from '../src/space/gaps'

const TERRA = 'MODIS_Terra_CorrectedReflectance_TrueColor', AQUA = 'MODIS_Aqua_CorrectedReflectance_TrueColor'

describe('strips the satellite missed', () => {
  it('cuts out a gap with a soft edge and leaves the rest alone', () => {
    const w = 60, h = 20, rgba = new Uint8ClampedArray(w * h * 4).fill(120)
    for (let y = 0; y < h; y++) for (let x = 25; x < 35; x++) rgba.fill(2, (y * w + x) * 4, (y * w + x) * 4 + 3)
    const row = [...keepMask(rgba, w, h)].slice(10 * w, 11 * w)
    expect(row.slice(25, 35).every((v) => v === 0)).toBe(true)
    expect(row[5]).toBe(255)
    expect(row[0]).toBe(255)
    expect(row.some((v) => v > 0 && v < 255)).toBe(true)
  })
  it('catches a sliver one pixel wide', () => {
    const rgba = new Uint8ClampedArray(40 * 20 * 4).fill(120)
    for (let y = 0; y < 20; y++) rgba.fill(0, (y * 40 + 20) * 4, (y * 40 + 20) * 4 + 3)
    expect(keepMask(rgba, 40, 20)[10 * 40 + 20]).toBe(0)
  })
  it('asks another satellite first, then the days around', () => {
    expect(sparesFor('2010-01-01', TERRA, '2026-12-23')[0]).toEqual({ layer: AQUA, day: '2010-01-01' })
    expect(sparesFor('2001-03-10', TERRA, '2026-12-23').map((s) => s.day)).toEqual(['2001-03-09', '2001-03-11', '2001-03-08', '2001-03-12'])
  })
  it('never asks for days without pictures', () => {
    expect(sparesFor('2000-02-24', TERRA, '2026-12-23').every((s) => s.day > '2000-02-24')).toBe(true)
    expect(sparesFor('2026-12-23', TERRA, '2026-12-23').every((s) => s.day <= '2026-12-23')).toBe(true)
  })
  it('says where the filling came from', () => {
    expect(filledText('2010-01-01', [])).toBe(null)
    expect(filledText('2010-01-01', [{ layer: AQUA, day: '2010-01-01' }, { layer: TERRA, day: '2009-12-31' }])).toBe('Aqua on the same day, and from pictures taken a day before or after')
  })
})
