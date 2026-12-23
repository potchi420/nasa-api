import type { Vec } from './ephemeris'

/** How a flat picture is lifted into space. */
export type Mode = 'disc' | 'edge' | 'ball' | 'shell' | 'cloud'
/** One picture of it: which light, half its width (the object's radius is 1), degrees turned, and shift west and north. */
export type View = [light: Light, half: number, turned: number, west: number, north: number]
export type Light = 'photo' | 'visible' | 'infrared' | 'ultraviolet'
/** What a spot looks like up close. */
export type SpotLook = 'hole' | 'nova' | 'stars' | 'pulsar' | 'star' | 'pulse' | 'planet'
export type Spot = [name: string, west: number, north: number, about: string, look?: SpotLook, day?: string | null]
/** band: tilt, long axis and radius of a disc of dust across a round galaxy. If it is a ring, also how much of that is its hole. */
export interface Shape { mode: Mode; tilt: number; turn: number; views: View[]; spots: Spot[]; band?: [number, number, number, number?] }

const RAD = Math.PI / 180
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v))
const ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
/** Random numbers that are the same every time. */
export function dice(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

/** Smooth random hills between about -1 and 1, for clouds whose depth nobody has measured. */
function hills(roll: () => number) {
  const n = 16, table = Float32Array.from({ length: n * n }, () => roll() * 2 - 1), soft = (t: number) => t * t * (3 - 2 * t)
  const at = (x: number, y: number) => table[((y & 15) << 4) | (x & 15)]
  const one = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), u = soft(x - i), v = soft(y - j)
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
  }
  return (x: number, y: number) => one(x * 1.7 + 7, y * 1.7 + 3) + one(x * 4.3 + 1, y * 4.3 + 9) * 0.45 + one(x * 10, y * 10) * 0.18
}

/** Where a place on the picture sits in depth, towards us being positive. */
export function depthOf(shape: Shape, x: number, y: number): number {
  if (shape.mode !== 'disc') return 0
  return -(x * Math.cos(shape.turn * RAD) + y * Math.sin(shape.turn * RAD)) * Math.tan(shape.tilt * RAD)
}
export const spotAt = (shape: Shape, spot: Spot): Vec => [spot[1], spot[2], depthOf(shape, spot[1], spot[2])]

/** Axes to measure along: for a disc its long axis, across it, and straight up out of it. */
export function frameOf({ mode, tilt, turn }: Shape): [Vec, Vec, Vec] {
  if (mode !== 'disc' && mode !== 'edge') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const c = Math.cos(turn * RAD), s = Math.sin(turn * RAD), flat = Math.cos(tilt * RAD), lean = Math.sin(tilt * RAD)
  return [[-s, c, 0], [c * flat, s * flat, -lean], [c * lean, s * lean, flat]]
}
/** The best side to arrive from: far enough round from Earth to show the depth, and above a disc. */
export function asideOf(shape: Shape): Vec {
  // A ring of dust looks best from just above it.
  if (shape.band?.[3]) return [0.419, 0.13, 0.899]
  if (shape.mode !== 'disc') return [0.512, 0.256, 0.82]
  const [a, b, n] = frameOf(shape)
  return [0, 1, 2].map((i) => (n[i] * 0.72 + a[i] * 0.52 - b[i] * 0.3) / 0.9376) as Vec
}

/** Glow puffs have 10 added to their size, and single stars a size below zero, in pixels. */
export interface Raised { at: Float32Array; colour: Float32Array; size: Float32Array; count: number; /** How much to brighten it from each of a few sides. */ gains: number[]; face: Face | null; sheets: Sheets | null }
/**
 * A disc seen from straight above, or for a ball just its colours from the middle outwards. reach is half its width, wind says how tightly its arms are wound and which way, and middle is the
 * colour and radius of the ball of stars at its centre.
 */
export interface Face { rgba: Uint8Array; wide: number; high: number; reach: number; wind: number; middle: [number, number, number, number] }

/** A nebula as three curved sheets of gas: how deep each lies at every place on the picture, as half floats, and its share of the light. */
export interface Sheets { n: number; depth: Uint16Array; m: number; share: Uint8Array }

/** A number the way graphics cards store it in 16 bits. */
export function half16(v: number): number {
  const sign = v < 0 ? 0x8000 : 0, a = Math.abs(v)
  if (a < 6.2e-5) return sign
  const e = Math.floor(Math.log2(a))
  return sign + ((e + 15) << 10) + Math.round((a / 2 ** e - 1) * 1024)
}
/** Makes a coarse square map times finer without corners in it, or a sheet of gas would look folded from paper up close. */
export function smoothUp(map: Float32Array, m: number, times: number): Float32Array {
  const n = m * times, bands = map.length / (m * m), side = new Float32Array(n * m * bands), out = new Float32Array(n * n * bands)
  const steps = Array.from({ length: n }, (_, i) => {
    const p = (i + 0.5) / times - 0.5, k = Math.floor(p), t = p - k
    return { from: [k - 1, k, k + 1, k + 2].map((q) => clamp(q, 0, m - 1)), w: [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (3 * (1 - t) ** 3 - 6 * (1 - t) ** 2 + 4) / 6, t ** 3 / 6] }
  })
  steps.forEach(({ from, w }, i) => { for (let j = 0; j < m; j++) for (let b = 0; b < bands; b++) for (let q = 0; q < 4; q++) side[(j * n + i) * bands + b] += map[(j * m + from[q]) * bands + b] * w[q] })
  steps.forEach(({ from, w }, j) => { for (let i = 0; i < n; i++) for (let b = 0; b < bands; b++) for (let q = 0; q < 4; q++) out[(j * n + i) * bands + b] += side[(from[q] * n + i) * bands + b] * w[q] })
  return out
}

/** Colours of a picture that can be read at any place, black outside. */
class Plate {
  constructor(readonly n: number, readonly rgb = new Float32Array(n * n * 3)) {}
  read(u: number, v: number, out: number[]) {
    const { n, rgb } = this, x = u * n - 0.5, y = v * n - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j
    out[0] = out[1] = out[2] = 0
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return
    const k = (j * n + i) * 3, w = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b]
    for (let c = 0; c < 3; c++) out[c] = rgb[k + c] * w[0] + rgb[k + 3 + c] * w[1] + rgb[k + n * 3 + c] * w[2] + rgb[k + n * 3 + 3 + c] * w[3]
  }
}

/** Slides a window over rows and then columns, keeping the least or the average. */
function slide(a: Float32Array, n: number, r: number, least: boolean) {
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let v = least ? 9 : 0
      for (let d = -r; d <= r; d++) { const w = a[j * n + clamp(i + d, 0, n - 1)]; v = least ? Math.min(v, w) : v + w / (2 * r + 1) }
      out[i * n + j] = v
    }
    a = out
  }
  return a
}

/** Splits a picture into its smooth glow, kept small, and the fine detail on top. Together they are the picture again. */
function split(rgba: Uint8ClampedArray, n: number, step: number, most: number): [Plate, Plate] {
  const light = new Float32Array(n * n), fine = new Plate(n), m = Math.floor(n / step), glow = new Plate(m)
  for (let i = 0; i < n * n; i++) light[i] = Math.max(0, Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) / 255 - 0.02)
  const smooth = slide(slide(light, n, 2, true), n, 3, false)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i
    if (!light[k]) continue
    const part = Math.min(most, smooth[k] / light[k]), cell = (Math.min(m - 1, Math.floor(j / step)) * m + Math.min(m - 1, Math.floor(i / step))) * 3
    for (let c = 0; c < 3; c++) { const v = (rgba[k * 4 + c] / 255) * (light[k] / (light[k] + 0.02)); fine.rgb[k * 3 + c] = v * (1 - part); glow.rgb[cell + c] += (v * part) / (step * step) }
  }
  return [glow, fine]
}

/**
 * Turns a picture into glowing points. Looking from Earth they add up to the picture again; from anywhere else you see the shape.
 * x is west, y is north and z points to Earth, with the object's radius as 1. The points are shuffled, so any first part of them is a
 * thinner version of the whole.
 */
export function raise(rgba: Uint8ClampedArray, n: number, shape: Shape, view: View, seed: number): Raised {
  const [, half, turned, west, north] = view, { mode, tilt } = shape, thin = mode === 'disc', disc = thin || mode === 'edge', STEP = thin ? 2 : 3, SPREAD = thin ? 2.08 : 3
  const roll = dice(seed), bell = () => (roll() + roll() + roll() + roll() - 2) * 0.87
  const relief = [hills(roll), hills(roll), hills(roll)], share = [hills(roll), hills(roll), hills(roll)]
  const c = Math.cos(turned * RAD), s = Math.sin(turned * RAD), ca = Math.cos(shape.turn * RAD), sa = Math.sin(shape.turn * RAD)
  const flat = Math.cos(tilt * RAD), lean = Math.sin(tilt * RAD), plates = split(rgba, n, STEP, thin ? 0.7 : 0.88), rgb = [0, 0, 0]
  const at: number[] = [], colour: number[] = [], size: number[] = [], soft: boolean[] = [], core: number[][] = []

  /** Reads both the glow and the detail at a place on the sky. */
  const read = (plate: Plate, x: number, y: number) => {
    const X = x - west, Y = y - north, px = X * c + Y * s, py = -X * s + Y * c
    plate.read((px / half + 1) / 2, (1 - py / half) / 2, rgb)
  }
  const add = (x: number, y: number, z: number, r: number, g: number, b: number, wide: number, smooth: boolean) => {
    const top = Math.max(r, g, b)
    if (top < (smooth ? 0.003 : 0.02)) return
    // A glow puff covers its neighbours too, so each is dimmer. Deep clouds need wider ones to look even from the side.
    const k = smooth ? 1 / (0.77 * SPREAD * SPREAD) : 1
    at.push(x, y, z); colour.push(r * k, g * k, b * k); size.push(wide * (smooth ? SPREAD : 1.128)); soft.push(smooth)
    if (!smooth && top > 0.22 && roll() < 0.05) { at.push(x, y, z); colour.push(0.35 + r * 0.6, 0.35 + g * 0.6, 0.35 + b * 0.6); size.push(-(0.8 + roll() * 0.8)); soft.push(false) }
  }

  // How bright a flat disc is at each distance from its middle, measured along the long axis, where nothing is stretched by the tilt.
  const RINGS = 40, ring = new Float32Array(RINGS + 1), tight = ease(35, 60, tilt)
  if (thin) for (let k = 0; k < RINGS; k++) {
    const found: number[] = []
    for (let t = -10; t <= 10; t++) for (const side of [1, -1]) {
      const far = ((k + 0.5) / RINGS) * 1.5, q = t * 3 * RAD, a = side * far * Math.cos(q), o = far * Math.sin(q) * flat
      let sum = 0
      for (const plate of plates) { read(plate, -a * sa + o * ca, a * ca + o * sa); sum += Math.max(...rgb) }
      found.push(sum)
    }
    ring[k] = found.sort((x, y) => x - y)[Math.floor(found.length * 0.6)]
  }
  // Only as wide as the light reaches, so that small galaxies get all the detail too.
  let reach = 1.4
  if (thin) {
    const glow = plates[0], found: [number, number][] = []
    let all = 0, sum = 0
    for (let i = 0; i < glow.n ** 2; i++) {
      const lum = Math.max(glow.rgb[i * 3], glow.rgb[i * 3 + 1], glow.rgb[i * 3 + 2])
      if (lum < 0.02) continue
      const px = (((i % glow.n) + 0.5) / glow.n * 2 - 1) * half, py = (1 - ((Math.floor(i / glow.n) + 0.5) / glow.n) * 2) * half, x = px * c - py * s + west, y = px * s + py * c + north
      found.push([Math.hypot(-x * sa + y * ca, (x * ca + y * sa) / flat), lum]); all += lum
    }
    for (const [far, lum] of found.sort((x, y) => x[0] - y[0])) { sum += lum; if (sum > all * 0.985) { reach = clamp(far * 1.12, 0.4, 1.4); break } }
  }
  /** Share of the light at a place that is really in the disc. The rest is the round middle, or a star or neighbour in front. */
  const inDisc = (a: number, o: number, light: number) => {
    const r = Math.hypot(a, o / flat), far = Math.hypot(a, o), k = clamp((r / 1.5) * RINGS - 0.5, 0, RINGS - 1.001), i = Math.floor(k)
    const usual = (ring[i] * (1 - k + i) + ring[i + 1] * (k - i)) * (1.5 + r * 1.5)
    const kept = light > usual ? 1 - tight * (1 - usual / light) : 1
    return kept * (1 - 0.8 * ease(0.2, 0.02, far)) * ease(1.45, 1.05, r)
  }

  /** Reads the colour of the disc at a place on the disc itself into rgb, and says how much of it counts. */
  const onDisc = (plate: Plate, smooth: boolean, a: number, b: number): number => {
    const o = b * flat, far = Math.hypot(a, b)
    if (thin) {
      read(plate, -a * sa + o * ca, a * ca + o * sa)
      const lum = Math.max(...rgb)
      return lum < 0.004 ? 0 : inDisc(a, o, lum * (smooth ? 1.25 : 2 + tight * 2))
    }
    // Edge-on we only see the rim of the disc, so what is measured along the rim goes all the way round. The arms are made up.
    const wave = 0.72 + 0.5 * Math.sin(Math.atan2(b, a) * 2 - Math.log(far + 0.05) * 5) * ease(0.1, 0.4, far)
    read(plate, -far * sa, far * ca)
    const one = [...rgb]
    read(plate, far * sa, -far * ca)
    for (let k = 0; k < 3; k++) rgb[k] = (one[k] + rgb[k]) * 0.5
    return 0.4 * wave * ease(1.15, 0.8, far)
  }

  /** Depth of a nebula's three sheets at a place, for a light of lum there, warm if it is red. e is how far it is to the edge of the photo. */
  const sheetsAt = (x: number, y: number, lum: number, warm: number, e: number): Vec => {
    if (mode === 'shell') { const deep = Math.sqrt(Math.max(0.02, 0.75 - x * x - y * y)), wave = relief[0](x, y) * 0.16; return [deep * (wave - 0.72), 0, deep * (wave + 0.72)] }
    const deep = (0.3 + 0.5 * Math.sqrt(clamp(lum))) * Math.sqrt(Math.max(0.12, 1 - e * e * 0.7))
    // Red dust tends to lie on the outside and hot blue gas inside. Not measured, but it keeps things that belong together together.
    return [0, 1, 2].map((k) => deep * ((k - 1) * 0.6 + relief[k](x, y) * 0.45 + warm * 0.25)) as Vec
  }
  const sharesAt = (u: number, v: number): Vec => { const w = share.map((f) => Math.max(0.06, 0.45 + f(u * 2.4, v * 2.4) * 0.8)), all = w[0] + w[1] + w[2]; return [w[0] / all, w[1] / all, w[2] / all] }
  let sheets: Sheets | null = null
  if (mode === 'cloud' || mode === 'shell') {
    const { n: m, rgb: glow } = plates[0]
    const FINER = 3, deep = new Float32Array(m * m * 4), part = new Uint8Array(m * m * 4)
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const u = (i + 0.5) / m, v = (j + 0.5) / m, px = (u * 2 - 1) * half, py = (1 - v * 2) * half, k = (j * m + i) * 3, o = ((m - 1 - j) * m + i) * 4, lum = Math.max(glow[k], glow[k + 1], glow[k + 2])
      const z = sheetsAt(px * c - py * s + west, px * s + py * c + north, lum * 1.6, (glow[k] - glow[k + 2]) / (lum || 1), Math.hypot(u * 2 - 1, v * 2 - 1)), w = mode === 'shell' ? [0.5, 0, 0.5] : sharesAt(u, v)
      for (let q = 0; q < 3; q++) { deep[o + q] = z[q]; part[o + q] = w[q] * 255 }
    }
    sheets = { n: m * FINER, depth: Uint16Array.from(smoothUp(deep, m, FINER), half16), m, share: part }
  }

  for (const [which, plate] of plates.entries()) {
    const smooth = which === 0, m = plate.n
    // Spread evenly over the disc itself, not over the picture, or a tilted one would come out streaky.
    if (disc) for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const a = ((i + roll()) / m) * 2 * reach - reach, b = ((j + roll()) / m) * 2 * reach - reach, o = b * flat
      if (a * a + b * b > 2.1 || (!thin && !smooth && roll() < 0.6)) continue
      const keep = onDisc(plate, smooth, a, b), up = bell() * (smooth ? 0.03 : 0.016)
      add(-a * sa + o * ca + up * lean * ca, a * ca + o * sa + up * lean * sa, -b * lean + up * flat, rgb[0] * keep, rgb[1] * keep, rgb[2] * keep, (reach * 2) / m, smooth)
    }
    // Everything that isn't a flat disc is spread along our line of sight instead, the glow in several layers so it stays even.
    const wide = (half * 2) / m, layers = !smooth ? 1 : thin ? 2 : mode === 'cloud' ? 3 : 4
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const k = (j * m + i) * 3, lum = Math.max(plate.rgb[k], plate.rgb[k + 1], plate.rgb[k + 2])
      if (lum < 0.004) continue
      const weigh = mode === 'cloud' ? sharesAt(i / m, j / m) : [1]
      for (let step = 0; step < layers; step++) {
        const u = (i + roll()) / m, v = (j + roll()) / m, px = (u * 2 - 1) * half, py = (1 - v * 2) * half
        const x = px * c - py * s + west, y = px * s + py * c + north, a = -x * sa + y * ca, o = x * ca + y * sa, far = Math.hypot(x, y)
        // Evenly spaced through the depth, from -1 to 1.
        const q = ((step + roll()) / layers) * 2 - 1
        let z = 0, keep = 1 / layers
        if (thin) {
          // Only the round middle: old stars in a ball, up to a third of the way out.
          if (far > 0.34) continue
          keep *= (1 - inDisc(a, o, lum * (smooth ? 1.25 : 2))) * ease(0.34, 0.2, far)
          z = far * Math.tan(q * Math.atan(0.3 / Math.max(far, 0.004))) * 0.85
        } else if (mode === 'ball' || mode === 'edge') {
          // Seen from the side these are as deep as they are wide, with the light gathered towards the middle.
          const near = mode === 'ball' ? far : Math.hypot(a, o * 1.7), deep = Math.sqrt(Math.max(0.01, 1.2 - near * near))
          z = near * Math.tan(q * Math.atan(deep / Math.max(near, 0.01))) + bell() * 0.02
          keep *= mode === 'ball' ? ease(1.5, 1, far) : 1 - 0.6 * Math.exp(-((o / 0.05) ** 2))
        } else {
          const e = Math.hypot(u * 2 - 1, v * 2 - 1)
          if (mode === 'shell') {
            // Thin gas around a hollow middle: more of it near the front and back than halfway.
            const deep = Math.sqrt(Math.max(0.02, 0.75 - far * far))
            z = deep * (Math.sign(q) * Math.sqrt(Math.abs(q)) * 0.9 + relief[0](x, y) * 0.16)
          } else {
            const layer = smooth ? step : weigh.indexOf(Math.max(...weigh))
            z = sheetsAt(x, y, lum * (smooth ? 1.6 : 2.4), (plate.rgb[k] - plate.rgb[k + 2]) / lum, e)[layer] + bell() * (smooth ? 0.06 : 0.03)
            if (smooth) keep = weigh[layer]
          }
          // Photos end in straight lines and clouds don't.
          keep *= ease(1.12, 0.78, e + share[0](x * 2, y * 2) * 0.12)
        }
        if (disc && far < 0.6) core.push([far, plate.rgb[k] * keep * wide * wide, plate.rgb[k + 1] * keep * wide * wide, plate.rgb[k + 2] * keep * wide * wide])
        add(x, y, z, plate.rgb[k] * keep, plate.rgb[k + 1] * keep, plate.rgb[k + 2] * keep, wide, smooth)
      }
    }
  }

  const count = size.length, out = { at: new Float32Array(count * 3), colour: new Float32Array(count * 3), size: new Float32Array(count) }
  const order = Uint32Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t }
  order.forEach((from, to) => { for (let d = 0; d < 3; d++) { out.at[to * 3 + d] = at[from * 3 + d]; out.colour[to * 3 + d] = colour[from * 3 + d] } out.size[to] = size[from] })
  const gains = exposures(out.at, out.colour, out.size, plates, half)
  order.forEach((from, to) => { if (soft[from]) out.size[to] += 10 })
  let face: Face | null = null
  if (disc) {
    const m = 512, rgba = new Uint8Array(m * m * 4)
    for (let i = 0; i < m * m; i++) {
      const a = (((i % m) + 0.5) / m) * 2 * reach - reach, b = ((Math.floor(i / m) + 0.5) / m) * 2 * reach - reach
      if (a * a + b * b > 2.1) continue
      plates.forEach((plate, which) => { const keep = onDisc(plate, which === 0, a, b); for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.min(255, rgba[i * 4 + k] + rgb[k] * keep * 255) })
      rgba[i * 4 + 3] = 255
    }
    face = { rgba, wide: m, high: m, reach, wind: thin ? windOf((a, b) => { const keep = onDisc(plates[0], true, a, b); return Math.max(...rgb) * keep }, reach) : 2.5, middle: middleOf(core) }
  }
  if (mode === 'ball') {
    // The usual colour at each distance from the middle, so that stars in front and lanes of dust don't end up all round it.
    const m = 256, rgba = new Uint8Array(m * 4)
    for (let i = 0; i < m; i++) {
      const r = ((i + 0.5) / m) * half, found: number[][] = []
      for (let k = 0; k < 90; k++) {
        const sum = [0, 0, 0]
        for (const plate of plates) { read(plate, r * Math.cos(k * 4 * RAD), r * Math.sin(k * 4 * RAD)); for (let q = 0; q < 3; q++) sum[q] += rgb[q] * 255 }
        found.push(sum)
      }
      found.sort((x, y) => x[0] + x[1] + x[2] - y[0] - y[1] - y[2])
      for (let q = 0; q < 3; q++) rgba[i * 4 + q] = found.slice(36, 58).reduce((t, v) => t + v[q], 0) / 22
    }
    face = { rgba, wide: m, high: 1, reach: half, wind: 0, middle: [0, 0, 0, 0] }
  }
  return { ...out, count, gains, face, sheets }
}

/** How the arms wind: how far round they go as the distance from the middle grows e times. Taken from the way the light slopes. */
export function windOf(light: (a: number, b: number) => number, reach: number): number {
  const TURNS = 72, STEPS = 24, rings: number[][] = []
  for (let i = 0; i < STEPS; i++) {
    const r = 0.12 * reach * (6 ** (i / (STEPS - 1))), ring = Array.from({ length: TURNS }, (_, j) => light(r * Math.cos((j / TURNS) * 2 * Math.PI), r * Math.sin((j / TURNS) * 2 * Math.PI)))
    const mean = ring.reduce((x, y) => x + y) / TURNS + 0.01
    rings.push(ring.map((v) => v / mean))
  }
  const out = Math.log(6) / (STEPS - 1), round = (2 * Math.PI) / TURNS
  let rr = 0, tt = 0, rt = 0
  for (let i = 1; i < STEPS - 1; i++) for (let j = 0; j < TURNS; j++) {
    const r = (rings[i + 1][j] - rings[i - 1][j]) / (2 * out), t = (rings[i][(j + 1) % TURNS] - rings[i][(j + TURNS - 1) % TURNS]) / (2 * round)
    rr += r * r; tt += t * t; rt += r * t
  }
  // The light changes fastest straight across the arms.
  const across = 0.5 * Math.atan2(2 * rt, rr - tt), wind = -Math.cos(across) / (Math.sin(across) || 1e-6)
  return Math.sign(wind || 1) * clamp(Math.abs(wind), 1.2, 3)
}
/** Colour and radius of a ball of stars that gives off as much light, half of it as close in. */
function middleOf(core: number[][]): Face['middle'] {
  const all = [0, 0, 0]
  for (const [, ...c] of core) for (let k = 0; k < 3; k++) all[k] += c[k]
  let sum = 0, radius = 0
  for (const [far, ...c] of core.sort((x, y) => x[0] - y[0])) { sum += Math.max(...c); if (sum * 2 >= Math.max(...all)) { radius = far; break } }
  if (radius < 0.004) return [0, 0, 0, 0]
  // Never brighter than a photo can be, so spread very small ones out.
  const a = Math.max(0.02, radius / 1.73, Math.sqrt(Math.max(...all) / (2 * Math.PI * 0.9)))
  return [...all.map((v) => v / (2 * Math.PI * a * a)), a] as Face['middle']
}

const LOOKS: Vec[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1], [1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, 1]].map((v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] })
/** Seen along their length, clouds pile up and burn out; seen flat-on, thin ones fade. This keeps them as bright as the picture is. */
function exposures(at: Float32Array, colour: Float32Array, size: Float32Array, plates: Plate[], half: number): number[] {
  const G = 44, cell = (2.8 / G) ** 2, thickness = (bins: Float32Array) => { let sum = 0, square = 0; for (const b of bins) { sum += b; square += b * b } return square / (sum || 1) }
  const wanted = new Float32Array(G * G)
  for (const { n, rgb } of plates) for (let i = 0; i < n * n; i++) {
    const x = ((((i % n) + 0.5) / n) * 2 - 1) * half, y = (((Math.floor(i / n) + 0.5) / n) * 2 - 1) * half, u = Math.floor(((x + 1.4) / 2.8) * G), v = Math.floor(((y + 1.4) / 2.8) * G)
    if (u >= 0 && v >= 0 && u < G && v < G) wanted[v * G + u] += (Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) * ((half * 2) / n) ** 2) / cell
  }
  const goal = thickness(wanted), most = Math.min(size.length, 40_000), whole = size.length / most
  return LOOKS.map((d) => {
    const side: Vec = Math.abs(d[1]) < 0.9 ? [d[2], 0, -d[0]] : [1, 0, 0], l = Math.hypot(...side), sx = side[0] / l, sy = side[1] / l, sz = side[2] / l
    const ux = d[1] * sz - d[2] * sy, uy = d[2] * sx - d[0] * sz, uz = d[0] * sy - d[1] * sx, bins = new Float32Array(G * G)
    // The points are shuffled, so the first of them stand for all.
    for (let i = 0; i < most; i++) {
      if (size[i] < 0) continue
      const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2], u = Math.floor(((x * sx + y * sy + z * sz + 1.4) / 2.8) * G), v = Math.floor(((x * ux + y * uy + z * uz + 1.4) / 2.8) * G)
      // A soft round puff holds 0.77 of its radius squared.
      if (u >= 0 && v >= 0 && u < G && v < G) bins[v * G + u] += (Math.max(colour[i * 3], colour[i * 3 + 1], colour[i * 3 + 2]) * size[i] * size[i] * 0.77 * whole) / cell
    }
    return clamp(goal / (thickness(bins) || 1), 0.05, 2.5)
  })
}
/** How much to brighten it, seen from a side between those. */
export function exposureFrom(gains: number[], toward: Vec): number {
  let sum = 0, all = 0
  LOOKS.forEach((d, i) => { const w = (d[0] * toward[0] + d[1] * toward[1] + d[2] * toward[2]) ** 8; sum += w * gains[i]; all += w })
  return sum / all
}
