/** Planets without ground. The air only gets thicker, hotter and darker on the way down. */
export type Giant = 'jupiter' | 'saturn' | 'uranus' | 'neptune'
type RGB = [number, number, number]

export interface Deck {
  name: string
  /** Pressure at its underside, in bar, and how tall its clouds are, in km. */
  bar: number
  tall: number
  /** How much of the sky it fills, from 0 to 1, how wide its clouds are, in km, and how solid. */
  cover: number
  wide: number
  thick: number
  top: RGB
  under: RGB
}
export interface Air {
  radius: number
  handover: number
  /** Kelvin where the pressure is 1 bar and in the cold layer above, pull in m/s², weight of a mole of its air in grams, and how fast it warms when squeezed. */
  warm: number
  cold: number
  pull: number
  mole: number
  squeeze: number
  /** Highest first. */
  decks: Deck[]
  /** The deepest you can go, in bar, and how far down anything has been measured. */
  end: number
  measured: number
  /** The colour of the air itself: high up, at each of the three depths below, and at the end. */
  murk: [RGB, RGB, RGB, RGB, RGB]
}

// Pressures and temperatures at 1 bar are from NASA's planetary fact sheets, and the depths of the clouds from the studies named in the README.
export const AIR: Record<Giant, Air> = {
  jupiter: {
    radius: 71_492_000, handover: 2_600_000, warm: 165, cold: 112, pull: 23.1, mole: 2.25, squeeze: 0.306, end: 23, measured: 23,
    decks: [
      { name: 'ammonia ice', bar: 0.7, tall: 15, cover: 0.52, wide: 19, thick: 0.74, top: [1.0, 0.92, 0.78], under: [0.52, 0.40, 0.30] },
      { name: 'ammonium hydrosulfide', bar: 2, tall: 13, cover: 0.60, wide: 25, thick: 0.94, top: [0.84, 0.55, 0.30], under: [0.36, 0.19, 0.10] },
      { name: 'water', bar: 5, tall: 24, cover: 0.55, wide: 31, thick: 0.94, top: [0.56, 0.50, 0.46], under: [0.14, 0.11, 0.10] },
    ],
    murk: [[0.30, 0.46, 0.70], [0.74, 0.66, 0.54], [0.50, 0.31, 0.16], [0.17, 0.10, 0.06], [0.040, 0.017, 0.008]],
  },
  saturn: {
    radius: 60_268_000, handover: 2_600_000, warm: 134, cold: 84, pull: 9.1, mole: 2.12, squeeze: 0.3, end: 20, measured: 1.3,
    decks: [
      { name: 'ammonia ice', bar: 1.8, tall: 30, cover: 0.62, wide: 38, thick: 0.47, top: [1.0, 0.85, 0.56], under: [0.62, 0.45, 0.23] },
      { name: 'ammonium hydrosulfide', bar: 4.5, tall: 26, cover: 0.56, wide: 46, thick: 0.54, top: [0.80, 0.56, 0.28], under: [0.33, 0.20, 0.09] },
      { name: 'water', bar: 14, tall: 44, cover: 0.55, wide: 55, thick: 0.54, top: [0.42, 0.34, 0.26], under: [0.10, 0.07, 0.05] },
    ],
    murk: [[0.46, 0.54, 0.62], [0.86, 0.70, 0.42], [0.50, 0.33, 0.14], [0.14, 0.085, 0.04], [0.030, 0.014, 0.006]],
  },
  uranus: {
    radius: 25_559_000, handover: 1_300_000, warm: 76, cold: 53, pull: 8.7, mole: 2.6, squeeze: 0.3, end: 12, measured: 2.3,
    decks: [
      { name: 'thin haze', bar: 0.5, tall: 12, cover: 0.42, wide: 34, thick: 0.07, top: [0.86, 1.0, 1.0], under: [0.60, 0.84, 0.86] },
      { name: 'methane ice', bar: 1.24, tall: 9, cover: 0.50, wide: 18, thick: 0.68, top: [0.86, 1.0, 1.0], under: [0.30, 0.60, 0.65] },
      { name: 'hydrogen sulfide', bar: 6, tall: 20, cover: 0.62, wide: 29, thick: 0.68, top: [0.26, 0.50, 0.52], under: [0.05, 0.14, 0.17] },
    ],
    murk: [[0.20, 0.50, 0.62], [0.34, 0.70, 0.76], [0.16, 0.46, 0.53], [0.035, 0.13, 0.17], [0.005, 0.016, 0.024]],
  },
  neptune: {
    radius: 24_764_000, handover: 1_300_000, warm: 72, cold: 55, pull: 11, mole: 2.65, squeeze: 0.3, end: 12, measured: 6.3,
    decks: [
      { name: 'methane ice high up', bar: 0.2, tall: 6, cover: 0.34, wide: 29, thick: 0.16, top: [1.0, 1.0, 1.0], under: [0.62, 0.76, 0.95] },
      { name: 'methane ice', bar: 1.64, tall: 9, cover: 0.48, wide: 17, thick: 0.68, top: [0.70, 0.86, 1.0], under: [0.16, 0.34, 0.66] },
      { name: 'hydrogen sulfide', bar: 6, tall: 16, cover: 0.62, wide: 25, thick: 0.68, top: [0.12, 0.27, 0.50], under: [0.02, 0.06, 0.15] },
    ],
    murk: [[0.055, 0.19, 0.50], [0.15, 0.40, 0.76], [0.06, 0.21, 0.48], [0.014, 0.055, 0.15], [0.002, 0.007, 0.020]],
  },
}

const GAS = 8.314
/** Kelvin gained for each metre down, as in any well stirred air. */
const lapse = (a: Air) => (a.pull * a.mole * a.squeeze) / 1000 / GAS
/** Metres above the height where the pressure is 1 bar, the same as at sea level on Earth. */
export function heightAt(a: Air, bar: number): number {
  const t = a.warm * bar ** a.squeeze
  if (t >= a.cold) return (a.warm - t) / lapse(a)
  const edge = (a.cold / a.warm) ** (1 / a.squeeze)
  return (a.warm - a.cold) / lapse(a) + Math.log(edge / bar) * ((GAS * a.cold * 1000) / (a.pull * a.mole))
}
export function airAt(a: Air, metres: number): { bar: number; kelvin: number } {
  const t = a.warm - metres * lapse(a)
  if (t >= a.cold) return { kelvin: t, bar: (t / a.warm) ** (1 / a.squeeze) }
  const from = (a.warm - a.cold) / lapse(a), edge = (a.cold / a.warm) ** (1 / a.squeeze)
  return { kelvin: a.cold, bar: edge * Math.exp((from - metres) / ((GAS * a.cold * 1000) / (a.pull * a.mole))) }
}
export const floorOf = (a: Air) => heightAt(a, a.end)
/** Says where you are among the clouds. */
export function layerAt(a: Air, metres: number): { inside?: Deck; next?: Deck } {
  for (const d of a.decks) {
    const under = heightAt(a, d.bar), top = under + d.tall * 1000
    if (metres > top) return { next: d }
    if (metres >= under) return { inside: d }
  }
  return {}
}
