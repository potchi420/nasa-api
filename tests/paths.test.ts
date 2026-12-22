import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { BODIES } from '../src/space/bodies'
import { AU, length, planetAt, sub } from '../src/space/ephemeris'
import { loadPaths, pathAt, pathSpan } from '../src/space/paths'

const at = (iso: string) => Date.parse(iso)
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(await readFile(`public${url}`)))
  await loadPaths()
})
const gap = (id: string, planet: string, when: string) => length(sub(pathAt(id, at(when))!, planetAt(planet, at(when))))

describe('flight paths', () => {
  it('has one for everything that needs it', () => {
    for (const b of BODIES) if (['craft', 'comet', 'asteroid'].includes(b.kind) || b.id === 'ceres') {
      const span = pathSpan(b.id)
      expect(span, b.id).not.toBeNull()
      if (b.best) expect(pathAt(b.id, at(`${b.best}T12:00:00Z`)), `${b.id} on ${b.best}`).not.toBeNull()
    }
  })
  it('puts spacecraft where history says they were', () => {
    // Voyager 2 at Neptune, New Horizons at Pluto, Webb at its post, Apophis in 2029, Parker at its closest.
    expect(gap('voyager-2', 'neptune', '1989-08-25T04:00:00Z')).toBeLessThan(120_000)
    expect(gap('new-horizons', 'pluto', '2015-07-14T12:00:00Z')).toBeLessThan(80_000)
    expect(gap('webb', 'earth', '2024-06-01T00:00:00Z')).toBeGreaterThan(1e6)
    expect(gap('webb', 'earth', '2024-06-01T00:00:00Z')).toBeLessThan(2e6)
    expect(gap('apophis', 'earth', '2029-04-13T21:46:00Z')).toBeLessThan(250_000)
    expect(length(pathAt('parker', at('2024-12-24T11:53:00Z'))!) / 1e6).toBeLessThan(9)
    expect(length(pathAt('voyager-1', at('2026-12-22T00:00:00Z'))!) / AU).toBeCloseTo(172.7, 0)
  })
  it('is empty before launch and after the end', () => {
    expect(pathAt('cassini', at('1990-01-01'))).toBeNull()
    expect(pathAt('cassini', at('2020-01-01'))).toBeNull()
  })
})
