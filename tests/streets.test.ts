import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import app from '../server/app'
import { toCredit, toPass } from '../server/sources/cities'
import { toPlaces } from '../server/sources/places'
import { farApart, fromEarth, HANDOVER, horizonFrom, moved, reach, readPlace, seenFrom, tiltFor, toEarth, writePlace } from '../src/streets/geo'
import { mend } from '../src/streets/heights'
import { paint, type VectorTile } from '../src/streets/paint'
import { fetchPicture, parentOf } from '../src/streets/picture'
import { STARTS } from '../src/streets/starts'

describe('places on the map', () => {
  it('gets the same place back from its position in space', () => {
    for (const s of [{ lat: 40.7484, lon: -73.9857 }, { lat: -22.9519, lon: -43.2105 }, { lat: 78.2, lon: 15.6 }, { lat: 0, lon: 179.9 }]) {
      const back = fromEarth(toEarth(s, 443))
      expect(back.lat).toBeCloseTo(s.lat, 7)
      expect(back.lon).toBeCloseTo(s.lon, 7)
      expect(back.height).toBeCloseTo(443, 3)
    }
  })
  it('knows how far places are apart, also across the date line', () => {
    expect(farApart({ lat: 48.8583, lon: 2.2945 }, { lat: 51.5007, lon: -0.1246 }) / 1000).toBeCloseTo(341, 0)
    const next = moved({ lat: 60, lon: 179.9999 }, 50, 0)
    expect(next.lon).toBeLessThan(-179.999)
    expect(farApart({ lat: 60, lon: 179.9999 }, next)).toBeCloseTo(50, 0)
  })
  it('stands back by the distance asked for, above the ground', () => {
    const at = { lat: 35.6595, lon: 139.7005 }, eye = seenFrom(at, 40, 300, 0.7, 0.5), spot = toEarth(at, 40)
    expect(Math.hypot(...eye.map((x, i) => x - spot[i]))).toBeCloseTo(300, 4)
    expect(fromEarth(eye).height).toBeCloseTo(40 + 300 * Math.sin(0.5), 1)
  })
  it('looks straight down from high up, and along the street at the end', () => {
    expect(tiltFor(HANDOVER)).toBeCloseTo(Math.PI / 2, 5)
    expect(tiltFor(5)).toBeLessThan(0.1)
    for (let d = 5; d < HANDOVER; d *= 1.3) expect(tiltFor(d * 1.3)).toBeGreaterThanOrEqual(tiltFor(d))
  })
  it('knows how near a square of the map comes, from any side', () => {
    const square = (w: number, s: number, e: number, n: number) => [w, s, e, n].map((x) => (x * Math.PI) / 180)
    expect(reach({ lat: 45, lon: 5 }, square(0, 40, 10, 50))).toBe(0)
    expect(reach({ lat: 38, lon: 5 }, square(0, 40, 10, 50)) / 1000).toBeCloseTo(222.4, 0)
    expect(reach({ lat: 50, lon: 179 }, square(-180, 45, -170, 55)) / 1000).toBeCloseTo(71.5, 0)
    // Every point on the edge has to be further away than the answer, and one of them only just.
    const from = { lat: 52, lon: -30 }, near = reach(from, square(20, 10, 60, 70)), all = Array.from({ length: 601 }, (_, i) => farApart(from, { lat: 10 + i / 10, lon: 20 }))
    expect(Math.min(...all)).toBeGreaterThanOrEqual(near - 1)
    expect(Math.min(...all)).toBeLessThan(near + 500)
    expect(horizonFrom(400) / 1000).toBeCloseTo(71.4, 0)
  })
  it('keeps a place in the address, and ignores nonsense', () => {
    expect(readPlace(writePlace({ lat: 40.705, lon: -74.011 }, 900))).toEqual({ lat: 40.705, lon: -74.011, dist: 900 })
    expect(readPlace('48.85,2.29')).toMatchObject({ dist: 1200 })
    for (const bad of [null, '', 'here', '91,0', '10,181', '10,20,30,40', '1e3,5', '<b>1</b>,2']) expect(readPlace(bad)).toBeNull()
  })
  it('starts at places that a link can point at', () => {
    for (const s of STARTS) expect(readPlace(writePlace(s, s.dist))).toMatchObject({ dist: s.dist })
  })
})

describe('broken heights', () => {
  const W = 40, grid = (at: (x: number, y: number) => number) => Float32Array.from({ length: W * W }, (_, i) => at(i % W, Math.floor(i / W)))
  it('fills a thin broken line from the ground beside it', () => {
    const h = grid((x, y) => (y === 20 && x > 4 && x < 30 ? -60 * x : 5 + x * 0.1))
    expect(mend(h, W)).toBe(25)
    for (let x = 0; x < W; x++) expect(Math.abs(h[20 * W + x] - (5 + x * 0.1))).toBeLessThan(0.6)
  })
  it('fills a broken block, however deep it is', () => {
    const h = grid((x, y) => (x > 9 && x < 21 && y > 9 && y < 19 ? -24000 + 900 * x : 3))
    expect(mend(h, W)).toBe(99)
    expect(Math.min(...h)).toBeCloseTo(3, 4)
  })
  it('fills a single dot that is far too low, but leaves a small dip alone', () => {
    const h = grid((x, y) => (x === 5 && y === 5 ? -70 : x === 30 && y === 30 ? -25 : 2))
    expect(mend(h, W)).toBe(1)
    expect(h[5 * W + 5]).toBeCloseTo(2, 4)
    expect(h[30 * W + 30]).toBe(-25)
  })
  it('leaves the sea floor, the Dead Sea, mountains and cliffs as they are', () => {
    for (const real of [grid((x) => 10 - x * 30), grid((x) => (x < 12 ? 300 - x * 60 : -430)), grid((x) => (x < 20 ? 1200 : 300)), grid(() => -4000)]) {
      const before = real.slice()
      expect(mend(real, W)).toBe(0)
      expect(real).toEqual(before)
    }
  })
})

describe('the open map', () => {
  it('takes the right corner of a coarse picture', () => {
    expect(parentOf(8, 75, 96)).toEqual({ z: 8, x: 75, y: 96, left: 0, top: 0, share: 1 })
    expect(parentOf(10, 301, 385)).toEqual({ z: 8, x: 75, y: 96, left: 0.25, top: 0.25, share: 0.25 })
  })
  it('asks a sleepy picture service once, and not for every square', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => { asked.push(new URL(url).host); return new Response(null, { status: 503 }) })
    const all = await Promise.all([1, 2, 3, 4].map((x) => fetchPicture(`https://gibs.earthdata.nasa.gov/12/1500/${1200 + x}.jpeg`)))
    vi.unstubAllGlobals()
    expect(asked.filter((h) => h === 'tiles.maps.eox.at')).toHaveLength(1)
    // All four are parts of the same coarse picture.
    expect(asked.filter((h) => h === 'gibs.earthdata.nasa.gov')).toHaveLength(1)
    expect(all.every((r) => !r.ok)).toBe(true)
  })
  it('draws roads as wide as they are, and leaves out tunnels and far-off paths', () => {
    const line = [[{ x: 0, y: 2048 }, { x: 4096, y: 2048 }]]
    const road = (properties: Record<string, unknown>) => ({ properties, type: 2, loadGeometry: () => line })
    const all = [road({ class: 'primary' }), road({ class: 'motorway', brunnel: 'tunnel' }), road({ class: 'path' })]
    const tile = { layers: { transportation: { length: all.length, feature: (i: number) => all[i] } } } as unknown as VectorTile
    const strokes: number[] = [], ctx = { beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, fillRect() {}, setLineDash() {}, stroke() { strokes.push(this.lineWidth) }, lineWidth: 0 }
    paint(ctx as unknown as CanvasRenderingContext2D, tile, 0.5, 4)
    // Thirteen metres, at half a metre for each step of the tile.
    expect(strokes).toEqual([26])
  })
  it('goes through the houses in view only, even when a whole city is one shape', () => {
    const house = (x: number, y: number) => [[0, 0], [20, 0], [20, 20], [0, 20]].map(([a, b]) => ({ x: x + a, y: y + b }))
    const city = { properties: {}, type: 3, loadGeometry: () => [house(100, 100), house(3000, 3000), house(3900, 200)] }
    const tile = { layers: { building: { length: 1, feature: () => city } } } as unknown as VectorTile
    const begun: number[] = [], ctx = { beginPath() {}, moveTo(x: number) { begun.push(x) }, lineTo() {}, closePath() { throw new Error('This is what makes it slow') }, fill() {}, fillRect() {}, stroke() {} }
    paint(ctx as unknown as CanvasRenderingContext2D, tile, 0.5, 1, [0, 0, 1024, 1024])
    expect(begun).toEqual([100])
  })
})

describe('place search', () => {
  const thing = (name: string, lon: number, lat: number, more: object) => ({ geometry: { coordinates: [lon, lat] as [number, number] }, properties: { name, country: 'United States', ...more } })
  it('makes one bridge out of its pieces, and stands back far enough to see it', () => {
    const out = toPlaces({ features: [
      thing('Golden Gate Bridge', -122.4764, 37.8079, { type: 'street', osm_key: 'highway', city: 'San Francisco', extent: [-122.47657, 37.80805, -122.47626, 37.80773] }),
      thing('Golden Gate Bridge', -122.4808, 37.8322, { type: 'street', osm_key: 'highway', extent: [-122.48085, 37.83231, -122.48065, 37.83212] }),
    ] })
    expect(out).toHaveLength(1)
    expect(out[0].lat).toBeCloseTo(37.82, 2)
    expect(out[0].where).toBe('San Francisco, United States')
    expect(out[0].dist).toBeGreaterThan(2500)
  })
  it('keeps towns apart that share a name, and drops places at the poles', () => {
    const out = toPlaces({ features: [
      thing('Niagara Falls', -79.0615, 43.0844, { type: 'city', osm_key: 'place', state: 'New York' }), { ...thing('Niagara Falls', -79.0639, 43.1066, { type: 'city', osm_key: 'place', state: 'Ontario' }) },
      thing('South Pole', 0, -90, { type: 'other' }), thing('Mount Everest', 86.9252, 27.9881, { type: 'other', osm_key: 'natural', osm_value: 'peak' }),
    ] })
    expect(out.map((p) => p.where)).toEqual(['New York, United States', 'Ontario, United States', 'United States'])
    expect(out[0].dist).toBe(6000)
    expect(out[2].dist).toBe(4500)
  })
  it('makes do with an empty answer', () => { expect(toPlaces({})).toEqual([]) })
})

describe("Google's cities", () => {
  const TILES = 'https://tile.googleapis.com/v1/3dtiles/root.json?key=short-lived'
  const answer = { options: { url: TILES }, attributions: [{ html: '<a href="https://cesium.com/" target="_blank"><img src="https://assets.ion.cesium.com/logo.png" alt="Cesium ion"></a>' }, { html: '' }] }
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('takes only words, a link and a logo out of the credits', () => {
    expect(toCredit(answer.attributions[0].html)).toEqual({ text: 'Cesium ion', link: 'https://cesium.com/', logo: 'https://assets.ion.cesium.com/logo.png' })
    expect(toCredit('<a href="javascript:alert(1)">Hi</a><img src="https://elsewhere.example/x.png">')).toEqual({ text: 'Hi' })
  })
  it('accepts tiles from Google only', () => {
    expect(toPass(answer)).toEqual({ url: TILES, credits: [toCredit(answer.attributions[0].html)] })
    for (const url of [undefined, 'http://tile.googleapis.com/x', 'https://tile.googleapis.com.example.com/x']) expect(() => toPass({ options: { url } })).toThrow(/no address/)
  })

  /** Runs the real server, with Cesium played by a stand-in. */
  const ask = async (path: string, reply: () => Response, headers?: (site: string) => Record<string, string>) => {
    const real = globalThis.fetch, asked: { url: string; auth?: string; from?: string }[] = []
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      if (!String(url).startsWith('https://api.cesium.com/')) return real(url, init)
      const sent = init?.headers as Record<string, string>
      asked.push({ url: String(url), auth: sent?.Authorization, from: sent?.Referer })
      return reply()
    })
    const server = app.listen(0)
    try {
      const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, res = await fetch(site + path, { headers: headers?.(site) })
      return { site, status: res.status, text: await res.text(), cache: res.headers.get('cache-control'), asked }
    } finally { server.close() }
  }
  /** What a browser sends from a page of the site itself. */
  const own = (site: string) => ({ 'Sec-Fetch-Site': 'same-origin', Referer: `${site}/day/1998-07-14?place=48.85,2.29,750` })
  it('keeps the token on the server, and the day and place of a visitor too', async () => {
    vi.stubEnv('CESIUM_ION_TOKEN', 'SECRET')
    expect((await ask('/api/streets', () => Response.json(answer))).text).toBe('{"photos":true}')
    const pass = await ask('/api/streets/pass', () => Response.json(answer), own)
    expect(pass.asked).toEqual([{ url: 'https://api.cesium.com/v1/assets/2275207/endpoint', auth: 'Bearer SECRET', from: `${pass.site}/` }])
    expect(JSON.parse(pass.text).url).toBe(TILES)
    expect(pass.cache).toBe('no-store')
    expect(pass.text).not.toContain('SECRET')
    const failed = await ask('/api/streets/pass', () => new Response('{"message":"token SECRET is not valid"}', { status: 401 }), own)
    expect(failed.status).toBe(502)
    expect(failed.text).not.toContain('SECRET')
  })
  it('works without a token, and lets nobody else use up the share', async () => {
    vi.stubEnv('CESIUM_ION_TOKEN', '')
    expect((await ask('/api/streets', () => Response.json(answer))).text).toBe('{"photos":false}')
    expect((await ask('/api/streets/pass', () => Response.json(answer), own))).toMatchObject({ status: 404, asked: [] })
    vi.stubEnv('CESIUM_ION_TOKEN', 'SECRET')
    const others = [undefined, () => ({ Referer: 'https://elsewhere.example/' }), () => ({ Referer: 'nonsense' }), (site: string) => ({ ...own(site), 'Sec-Fetch-Site': 'cross-site' })]
    for (const from of others) expect((await ask('/api/streets/pass', () => Response.json(answer), from))).toMatchObject({ status: 403, asked: [] })
    // Behind a proxy the server goes by another name, and then the word of the browser is enough.
    expect((await ask('/api/streets/pass', () => Response.json(answer), () => own('https://sky.example')))).toMatchObject({ status: 200, asked: [{ from: 'https://sky.example/' }] })
    // Older browsers only name the page they are on.
    expect((await ask('/api/streets/pass', () => Response.json(answer), (site) => ({ Referer: `${site}/` })))).toMatchObject({ status: 200 })
  })
  it('asks for at least three letters in the place search', async () => {
    expect((await ask('/api/places?q=ab', () => Response.json({}))).status).toBe(400)
  })
})
