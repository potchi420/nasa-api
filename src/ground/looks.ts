import type { Color } from 'three'

/** Worlds with ground to stand on. */
export type Rocky = 'moon' | 'mars' | 'mercury' | 'venus' | 'earth'
type RGB = [number, number, number]

/** What a place looks like from the ground: how big the world is, what its air does to light, and what lies about. */
export interface Look {
  radius: number
  /** Where the ground takes over from the globe, in metres up. */
  handover: number
  /** The shaders know four kinds: 0 no air, 1 dusty, 2 thick and orange, 3 blue. */
  kind: 0 | 1 | 2 | 3
  /** The air is this many metres thick before it is down to a third. */
  air: number
  /** How bright the ground should come out, and the longest exposure. */
  target: number
  most: number
  /** Sunlight and the light from the sky, on things that stand there. */
  sun: { colour: RGB; low: RGB; strength: number }
  sky: { above: RGB; below: RGB; strength: number }
  rocks: { colour: RGB; thick: number; largest: number; flat: number }
}

const DUSTY: RGB = [0.27, 0.265, 0.255]
const bare: Omit<Look, 'radius' | 'handover' | 'rocks'> = { kind: 0, air: 0, target: 0.5, most: 12, sun: { colour: [1, 1, 0.98], low: [1, 1, 0.98], strength: 4.1 }, sky: { above: [0.6, 0.62, 0.66], below: [0.5, 0.5, 0.48], strength: 0.42 } }
export const LOOKS: Record<Rocky, Look> = {
  moon: { ...bare, radius: 1_737_400, handover: 300_000, rocks: { colour: DUSTY, thick: 26, largest: 0.9, flat: 1 } },
  mercury: { ...bare, target: 0.36, radius: 2_439_400, handover: 380_000, rocks: { colour: [0.235, 0.215, 0.195], thick: 30, largest: 1.1, flat: 1 } },
  mars: {
    radius: 3_396_190, handover: 500_000, kind: 1, air: 11_000, target: 0.25, most: 4.6,
    sun: { colour: [1, 0.9, 0.78], low: [1, 0.78, 0.58], strength: 3.3 }, sky: { above: [0.95, 0.75, 0.55], below: [0.55, 0.33, 0.2], strength: 1.5 },
    rocks: { colour: [0.30, 0.185, 0.125], thick: 46, largest: 0.75, flat: 1 },
  },
  venus: {
    // The Sun is only a brighter side of the sky, so nothing has a shadow.
    radius: 6_051_000, handover: 600_000, kind: 2, air: 16_000, target: 0.2, most: 3,
    sun: { colour: [1, 0.62, 0.28], low: [1, 0.5, 0.2], strength: 0.35 }, sky: { above: [1, 0.6, 0.26], below: [0.4, 0.2, 0.08], strength: 2.4 },
    rocks: { colour: [0.20, 0.165, 0.13], thick: 60, largest: 1.1, flat: 0.32 },
  },
  earth: {
    radius: 6_371_000, handover: 600_000, kind: 3, air: 8500, target: 0.17, most: 2.6,
    sun: { colour: [1, 0.96, 0.88], low: [1, 0.68, 0.42], strength: 3.6 }, sky: { above: [0.55, 0.7, 1], below: [0.42, 0.33, 0.26], strength: 1.3 },
    rocks: { colour: [0.36, 0.27, 0.20], thick: 20, largest: 0.7, flat: 0.7 },
  },
}
export const tinted = (c: Color, [r, g, b]: readonly number[], by = 1) => c.setRGB(r * by, g * by, b * by)
export const mixed = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => v + (b[i] - v) * t)
