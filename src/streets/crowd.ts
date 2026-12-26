import { Box3, BufferAttribute, Color, Frustum, Matrix4, ShapeUtils, Sphere, type BatchedMesh, type BufferGeometry, type Camera } from 'three'
import type { Feature, Point, VectorTile } from './paint'

/** A house on the open map. It is shown once it is ready, which is when the height of the ground below it is known. */
export interface House { id: string; tileKey: string; lot: number; lat: number; lon: number; baseHeight: number; ready: boolean; properties: Record<string, unknown>; geometry: BufferGeometry }

/** The parts inside three's BatchedMesh that say what it draws next. */
interface Inside {
  _instanceInfo: { visible: boolean; geometryIndex: number }[]
  _geometryInfo: { start: number; count: number }[]
  _multiDrawStarts: Int32Array
  _multiDrawCounts: Int32Array
  _multiDrawCount: number
}

export const hash = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x) }

/** A map tile while the library reads it. */
interface Job { vectorTile: VectorTile; info: { annotations: object[] }; resolve(info: object): void }
export type Reader = (job: Job, late: () => boolean) => Generator<void, void>

/** The shapes in one entry of the map, each with its courtyards. The first ring is an outline, and so is every other one that goes round the same way. */
export function shapesOf(rings: Point[][]): Point[][][] {
  const shapes: Point[][][] = []
  let way = 0
  for (const ring of rings) {
    const round = Math.sign(ShapeUtils.area(ring))
    way ||= round
    if (round === 0) continue
    if (round === way) shapes.push([ring])
    else shapes[shapes.length - 1].push(ring)
  }
  return shapes
}

/** Houses are built in lots of this many. */
export const LOT = 3000
let named = 0
/**
 * Reads the houses of a map tile one at a time. The map packs houses that look the same into one entry with one number, up to twenty thousand of them.
 * Left alone, the library reads all of those at once, which freezes the picture. It also takes them for the parts of one house, and puts them all at the height of the lowest one, so that a city sinks into its hills.
 */
export const oneByOne = (read: Reader, wanted: (entry: Feature) => boolean): Reader => function* (job, late) {
  const { building, ...others } = job.vectorTile.layers, houses: House[] = []
  const part = function* (layers: VectorTile['layers']) {
    const info = { annotations: [] as object[] }
    yield* read({ ...job, vectorTile: { layers }, info, resolve() {} }, late)
    return info.annotations
  }
  const names = yield* part(others)
  for (let i = 0; i < (building?.length ?? 0); i++) {
    const entry = building.feature(i)
    if (!wanted(entry)) continue
    const { id, type, extent, properties } = entry, shapes = shapesOf(entry.loadGeometry())
    const found = yield* part({ building: { length: shapes.length, feature: (k) => ({ id: shapes.length > 1 ? `${id}#${named++}` : id, type, extent, properties, loadGeometry: () => shapes[k] }) } })
    for (const house of found as House[]) { if (late()) yield; pack(house.geometry); houses.push(house) }
  }
  job.info.annotations = names.concat(inOrder(houses).map((house, i) => Object.assign(house, { lot: Math.floor(i / LOT) })))
  job.resolve(job.info)
}

/** Houses that look the same on the map get a shade of their own, which stays with the place they stand. */
export function shadeOf({ lat, lon }: Pick<House, 'lat' | 'lon'>, to = new Color()) {
  const light = 0.7 + 0.42 * hash(lat * 9.1e5 + lon * 3.7e5), warm = hash(lat * 2.3e5 - lon * 8.3e5)
  return to.setRGB(light * (1 + 0.08 * warm), light * (1 - 0.06 * warm), light * (1 - 0.3 * warm))
}

const comb = (n: number) => { n = (n | (n << 8)) & 0xff00ff; n = (n | (n << 4)) & 0xf0f0f0f; n = (n | (n << 2)) & 0x33333333; return (n | (n << 1)) & 0x55555555 }
/** Puts neighbours next to each other, along a line that winds through a city in squares of about 20 metres. */
export function inOrder<T extends { lat: number; lon: number }>(all: Iterable<T>): T[] {
  return Array.from(all, (one) => ({ one, at: comb(Math.floor(one.lon * 3.2e5) & 4095) | (comb(Math.floor(one.lat * 3.2e5) & 4095) << 1) })).sort((a, b) => a.at - b.at).map(({ one }) => one)
}

/** Colours and the directions of walls need fewer digits than places do. A large city has millions of corners. */
export function pack(shape: BufferGeometry) {
  for (const [name, Digits, most] of [['normal', Int8Array, 127], ['color', Uint8Array, 255]] as const) {
    const { array, count, itemSize } = shape.attributes[name]
    if (itemSize !== 3) continue
    const small = new Digits(count * 4).fill(most)
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) small[i * 4 + k] = Math.round(array[i * 3 + k] * most)
    shape.setAttribute(name, new BufferAttribute(small, 4, true))
  }
}

/** This many neighbours are looked at as one, and drawn as one. */
export const BLOCK = 32
/** A block is left out when its largest house takes up less of the view's height than this. The outlines are painted on the ground anyway. */
const TINY = 0.005

/**
 * Draws a lot of houses. Left alone, three looks at every single house for each frame and draws it by itself, and a large city has more than a hundred thousand of them.
 * This needs the houses in order, and a material that takes the number of a house from the attribute "house".
 */
export function crowd(batch: BatchedMesh) {
  const inside = batch as unknown as Inside, { _instanceInfo: houses, _geometryInfo: shapes } = inside
  const number = new Float32Array(batch.geometry.attributes.position.count)
  const ball = new Sphere(), box = new Box3(), one = new Box3(), place = new Matrix4()
  // Asking for the size of a house now keeps three from working out all of them when they come into view.
  houses.forEach(({ geometryIndex }, i) => { const { start, count } = shapes[geometryIndex]; number.fill(i, start, start + count); batch.getBoundingSphereAt(geometryIndex, ball) })
  batch.geometry.setAttribute('house', new BufferAttribute(number, 1))

  // The middle and the size of each block, and the size of its largest house.
  const blocks = new Float32Array(Math.ceil(houses.length / BLOCK) * 5), changed = new Set(Array.from({ length: blocks.length / 5 }, (_, b) => b))
  const measure = (b: number) => {
    let largest = 0
    box.makeEmpty()
    for (let i = b * BLOCK; i < Math.min(houses.length, (b + 1) * BLOCK); i++) {
      if (!houses[i].visible) continue
      batch.getBoundingSphereAt(houses[i].geometryIndex, ball)!.applyMatrix4(batch.getMatrixAt(i, place))
      largest = Math.max(largest, ball.radius)
      box.union(ball.getBoundingBox(one))
    }
    box.getBoundingSphere(ball)
    blocks.set([ball.center.x, ball.center.y, ball.center.z, ball.radius, largest], b * 5)
  }
  const { setMatrixAt, setVisibleAt } = batch
  batch.setMatrixAt = (i, to) => { changed.add(Math.floor(i / BLOCK)); return setMatrixAt.call(batch, i, to) }
  batch.setVisibleAt = (i, on) => { if (houses[i].visible !== on) changed.add(Math.floor(i / BLOCK)); return setVisibleAt.call(batch, i, on) }
  // Left alone, three measures every house again each time that one of them moves.
  batch.computeBoundingSphere = () => {
    changed.forEach(measure)
    changed.clear()
    box.makeEmpty()
    for (let o = 0; o < blocks.length; o += 5) if (blocks[o + 4] > 0) box.union(ball.set(ball.center.fromArray(blocks, o), blocks[o + 3]).getBoundingBox(one))
    box.getBoundingSphere((batch.boundingSphere ??= new Sphere()))
  }

  const view = new Matrix4(), sides = new Frustum()
  batch.onBeforeRender = (_renderer, _scene, camera: Camera) => {
    if (changed.size) batch.computeBoundingSphere()
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(batch.matrixWorld)
    sides.setFromProjectionMatrix(view, camera.coordinateSystem)
    const { _multiDrawStarts: starts, _multiDrawCounts: counts } = inside, [, , , a, , , , b, , , , c, , , , d] = view.elements, tiny = TINY / camera.projectionMatrix.elements[5]
    let n = 0, end = -1
    for (let o = 0, first = 0; o < blocks.length; o += 5, first += BLOCK) {
      ball.center.fromArray(blocks, o)
      ball.radius = blocks[o + 3]
      const { x, y, z } = ball.center, nearest = a * x + b * y + c * z + d - ball.radius, largest = blocks[o + 4]
      // Left, right, above and below. Nothing is too near or too far.
      if (largest === 0 || largest < nearest * tiny || sides.planes.some((side, k) => k < 4 && side.distanceToPoint(ball.center) < -ball.radius)) continue
      for (let i = first; i < Math.min(houses.length, first + BLOCK); i++) {
        if (!houses[i].visible) continue
        const { start, count } = shapes[houses[i].geometryIndex]
        if (start === end) counts[n - 1] += count
        else { starts[n] = start; counts[n++] = count }
        end = start + count
      }
    }
    inside._multiDrawCount = n
  }
}
