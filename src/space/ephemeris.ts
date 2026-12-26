import { Body as Star, GeoMoon, HelioVector, JupiterMoons, KM_PER_AU, RotationAxis, Rotation_EQD_EQJ, SiderealTime } from 'astronomy-engine'
import type { Asteroid, Orbit } from '../../shared/types'

export type Vec = [number, number, number]
export const DAY_MS = 86_400_000
export const J2000 = Date.UTC(2000, 0, 1, 12)
export const AU = KM_PER_AU

const OBLIQUITY = (23.4392911 * Math.PI) / 180
const COS = Math.cos(OBLIQUITY), SIN = Math.sin(OBLIQUITY)

/** Fixed equatorial axes (J2000) to the world's: x to the March equinox, y up out of the plane of the planets. */
export function fromEquator(x: number, y: number, z: number, scale = 1): Vec {
  return [x * scale, (COS * z - SIN * y) * scale, -(COS * y + SIN * z) * scale]
}
export const fromEcliptic = (x: number, y: number, z: number, scale = 1): Vec => [x * scale, z * scale, -y * scale]
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const scale = (v: Vec, k: number): Vec => [v[0] * k, v[1] * k, v[2] * k]
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const length = (a: Vec) => Math.hypot(a[0], a[1], a[2])
export const unit = (a: Vec): Vec => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const mix = (a: Vec, b: Vec, f: number): Vec => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]

export const PLANETS: Record<string, { star: Star; period: number }> = {
  mercury: { star: Star.Mercury, period: 87.97 }, venus: { star: Star.Venus, period: 224.7 }, earth: { star: Star.Earth, period: 365.256 },
  mars: { star: Star.Mars, period: 686.98 }, jupiter: { star: Star.Jupiter, period: 4332.6 }, saturn: { star: Star.Saturn, period: 10_759 },
  uranus: { star: Star.Uranus, period: 30_687 }, neptune: { star: Star.Neptune, period: 60_190 }, pluto: { star: Star.Pluto, period: 90_560 },
}

/** Circular orbits fitted to JPL Horizons for 1960 to 2040: size (km), pole (ecliptic), rate (rad/day), angle at J2000. */
const FITTED: Record<string, { a: number; n: Vec; w: number; p: number }> = {
  phobos: { a: 9373, n: [0.44611, -0.05565, 0.89325], w: 19.70205772, p: 2.9163 },
  deimos: { a: 23_458, n: [0.42622, -0.05521, 0.90293], w: 4.977013804, p: 3.6623 },
  enceladus: { a: 238_063, n: [0.08548, 0.46242, 0.88253], w: 4.585536686, p: 3.8925 },
  rhea: { a: 527_079, n: [0.08606, 0.46222, 0.88258], w: 1.390853683, p: 1.6222 },
  titan: { a: 1_221_843, n: [0.08708, 0.45689, 0.88525], w: 0.394042559, p: 0.8433 },
  iapetus: { a: 3_536_029, n: [0.19233, 0.22637, 0.95486], w: 0.07920215, p: 2.2458 },
  titania: { a: 436_303, n: [0.21213, 0.96773, -0.13601], w: 0.721718373, p: 0.1432 },
  oberon: { a: 583_461, n: [0.21037, 0.96799, -0.13688], w: 0.466692012, p: 1.3826 },
  triton: { a: 354_758, n: [-0.44578, 0.61303, -0.65229], w: 1.069142843, p: 2.4325 },
  charon: { a: 19_596, n: [-0.67805, 0.62367, -0.38896], w: 0.983711727, p: 0.4945 },
}
const GALILEAN = ['io', 'europa', 'ganymede', 'callisto'] as const
export const MOON_PERIOD: Record<string, number> = {
  moon: 27.32, io: 1.769, europa: 3.551, ganymede: 7.155, callisto: 16.69,
  ...Object.fromEntries(Object.entries(FITTED).map(([id, o]) => [id, (2 * Math.PI) / o.w])),
}

let joviansAt = NaN
let jovians: ReturnType<typeof JupiterMoons>

/** A moon's place relative to its planet, km. */
export function moonAt(id: string, time: number): Vec {
  if (id === 'moon') { const v = GeoMoon(new Date(time)); return fromEquator(v.x, v.y, v.z, AU) }
  if (GALILEAN.includes(id as never)) {
    if (joviansAt !== time) { jovians = JupiterMoons(new Date(time)); joviansAt = time }
    const v = jovians[id as (typeof GALILEAN)[number]]
    return fromEquator(v.x, v.y, v.z, AU)
  }
  const { a, n, w, p } = FITTED[id]
  const u = unit(cross(n, [1, 0, 0])), v = cross(n, u)
  const angle = p + w * ((time - J2000) / DAY_MS)
  const c = Math.cos(angle) * a, s = Math.sin(angle) * a
  return fromEcliptic(u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s)
}

export function planetAt(id: string, time: number): Vec {
  const v = HelioVector(PLANETS[id].star, new Date(time))
  return fromEquator(v.x, v.y, v.z, AU)
}

export interface Axes { prime: Vec; north: Vec; east: Vec }

/** Which way a globe is turned: where its north pole and its 0° and 90° east meridians point. */
export function axesAt(id: string, time: number): Axes {
  if (id === 'earth') return earthAxes(new Date(time))
  const axis = RotationAxis(id === 'sun' ? Star.Sun : id === 'moon' ? Star.Moon : PLANETS[id].star, new Date(time))
  const n: Vec = [axis.north.x, axis.north.y, axis.north.z]
  const node = unit([-n[1], n[0], 0])
  const side = cross(n, node)
  const w = (axis.spin * Math.PI) / 180
  const c = Math.cos(w), s = Math.sin(w)
  const prime: Vec = [node[0] * c + side[0] * s, node[1] * c + side[1] * s, node[2] * c + side[2] * s]
  const east = cross(n, prime)
  return { prime: fromEquator(...prime), north: fromEquator(...n), east: fromEquator(...east) }
}

/** The Earth's pole points almost exactly along the pole of the fixed axes, so the way it leans says nothing about how far the globe has turned. The time by the stars does. */
function earthAxes(date: Date): Axes {
  const { rot } = Rotation_EQD_EQJ(date), w = (SiderealTime(date) * Math.PI) / 12, c = Math.cos(w), s = Math.sin(w)
  const fixed = (x: number, y: number, z: number) => fromEquator(rot[0][0] * x + rot[1][0] * y + rot[2][0] * z, rot[0][1] * x + rot[1][1] * y + rot[2][1] * z, rot[0][2] * x + rot[1][2] * y + rot[2][2] * z)
  return { prime: fixed(c, s, 0), north: fixed(0, 0, 1), east: fixed(-s, c, 0) }
}

/** Moons other than ours keep one face to their planet. */
export function lockedAxes(id: string, place: Vec): Axes {
  const n = FITTED[id]?.n
  const north = n ? fromEcliptic(...n) : unit([0, 1, 0])
  const prime = unit([-place[0], -place[1], -place[2]])
  const east = unit(cross(north, prime))
  return { prime, north: cross(prime, east), east }
}

export function surfacePoint({ prime, north, east }: Axes, lat: number, lon: number): Vec {
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180
  const a = Math.cos(la) * Math.cos(lo), b = Math.cos(la) * Math.sin(lo), c = Math.sin(la)
  return [prime[0] * a + east[0] * b + north[0] * c, prime[1] * a + east[1] * b + north[1] * c, prime[2] * a + east[2] * b + north[2] * c]
}

export function latLon({ prime, north, east }: Axes, direction: Vec): { lat: number; lon: number } {
  const d = unit(direction)
  return { lat: (Math.asin(Math.max(-1, Math.min(1, dot(d, north)))) * 180) / Math.PI, lon: (Math.atan2(dot(d, east), dot(d, prime)) * 180) / Math.PI }
}

export function orbitAt(o: Orbit, time: number): Vec {
  const rad = Math.PI / 180
  const days = (time - J2000) / DAY_MS + 2451545 - o.epoch
  const m = o.mean * rad + (0.01720209895 / o.a ** 1.5) * days
  let E = m
  for (let i = 0; i < 12; i++) E -= (E - o.e * Math.sin(E) - m) / (1 - o.e * Math.cos(E))
  const x = o.a * (Math.cos(E) - o.e), y = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E)
  const cw = Math.cos(o.peri * rad), sw = Math.sin(o.peri * rad), cn = Math.cos(o.node * rad), sn = Math.sin(o.node * rad), ci = Math.cos(o.i * rad), si = Math.sin(o.i * rad)
  return fromEcliptic(
    (cw * cn - sw * sn * ci) * x + (-sw * cn - cw * sn * ci) * y,
    (cw * sn + sw * cn * ci) * x + (-sw * sn + cw * cn * ci) * y,
    sw * si * x + cw * si * y, AU)
}

export interface Pass { closest: Vec; velocity: Vec; time: number }

/**
 * An asteroid's flight past Earth. Time, distance and speed are JPL's figures. The direction comes from its
 * orbit without the pull of the planets, so it is approximate.
 */
export function passOf(a: Asteroid): Pass {
  let velocity: Vec = [1, 0, 0], closest: Vec = [0, 1, 0]
  if (a.orbit) {
    const relative = (t: number) => sub(orbitAt(a.orbit!, t), planetAt('earth', t))
    velocity = unit(sub(relative(a.time + DAY_MS / 2), relative(a.time - DAY_MS / 2)))
    closest = relative(a.time)
  }
  const along = dot(closest, velocity)
  const sideways = unit(sub(closest, [velocity[0] * along, velocity[1] * along, velocity[2] * along]))
  return { closest: scale(sideways, a.missKm), velocity: scale(velocity, a.speedKms / 1000), time: a.time }
}
export const passAt = (p: Pass, time: number): Vec => {
  const ms = time - p.time
  return [p.closest[0] + p.velocity[0] * ms, p.closest[1] + p.velocity[1] * ms, p.closest[2] + p.velocity[2] * ms]
}
