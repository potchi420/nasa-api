import { SIZE } from './layers'

/** Quads along one side of a patch. */
export const CELLS = 16
export const SMALLEST = 16
/** A patch is drawn within this many times its own width. */
export const REACH = 5
/** The largest patches are as wide as the largest tiles, four by four of them. */
const TOP = SIZE[SIZE.length - 1]

/**
 * Picks the squares to draw the ground with, smaller ones closer by. Writes x, z (from the eye) and width of each,
 * nearest first, and returns how many.
 */
export function choose(from: [number, number], eye: [number, number], above: number, seen: (x: number, z: number, size: number) => boolean, out: Float32Array): number {
  const list: number[][] = [], room = out.length / 3
  const visit = (x: number, z: number, size: number) => {
    if (!seen(x, z, size)) return
    const dx = Math.max(x, -(x + size), 0), dz = Math.max(z, -(z + size), 0), far = Math.hypot(dx, dz, above), half = size / 2
    if (size > SMALLEST && far < REACH * half) { visit(x, z, half); visit(x + half, z, half); visit(x, z + half, half); visit(x + half, z + half, half) }
    else list.push([x, z, size, far])
  }
  for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) visit((from[0] + a) * TOP - eye[0], (from[1] + b) * TOP - eye[1], TOP)
  list.sort((p, q) => p[3] - q[3])
  const n = Math.min(room, list.length)
  for (let i = 0; i < n; i++) out.set([list[i][0], list[i][1], list[i][2]], i * 3)
  return n
}
