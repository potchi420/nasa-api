import { Color, DirectionalLight, HemisphereLight, Scene, ShapeUtils, Vector3, WebGLRenderTarget, type BatchedMesh, type Camera, type Group, type Vector2, type WebGLRenderer } from 'three'
import { DownloadPriorityQueue, PriorityQueue, TilesRenderer } from '3d-tiles-renderer'
import * as plugins from '3d-tiles-renderer/plugins'
import { crowd, hash, oneByOne, shadeOf, type House, type Reader } from './crowd'
import { DARK, Facade } from './facade'
import { fromEarth, horizonFrom, reach, type Spot } from './geo'
import { mend } from './heights'
import type { EarthMap, Light, MapState } from './map'
import { fetchPicture, PICTURE } from './picture'
import { paint, type VectorTile } from './paint'

/** All of these are the same files. A browser opens six lines to each address, so using four of them is four times as quick. */
const HEIGHTS = ['https://s3.amazonaws.com/elevation-tiles-prod/', 'https://elevation-tiles-prod.s3.amazonaws.com/', 'https://s3.us-east-1.amazonaws.com/elevation-tiles-prod/', 'https://elevation-tiles-prod.s3.us-east-1.amazonaws.com/']
const spread = (url: string) => { const at = url.match(/(\d+)\/(\d+)\.png$/); return at ? url.replace(HEIGHTS[0], HEIGHTS[(Number(at[1]) % 2) * 2 + (Number(at[2]) % 2)]) : url }
const MAP = 'https://tiles.openfreemap.org/planet'
/** Metres around the equator. */
const AROUND = 40_075_016.7
/** The smallest piece of ground that gets its own painting, as a map level. */
const FINEST = 18

/** A square of the ground. Its region is west, south, east and north in radians, and then its lowest and highest metres. */
interface Piece { boundingVolume: { region?: number[] }; geometricError: number; children: unknown[]; internal?: { isVirtual?: boolean } }
// These two are in the library but not in its list of types.
const { TerrariumMeshPlugin, MVTOverlay } = plugins as unknown as {
  TerrariumMeshPlugin: new (o: object) => { sampleCartographicElevation(lat: number, lon: number): number | null }
  MVTOverlay: new (o: object) => plugins.ImageOverlay & { imageSource: Source; setResolution(n: number): void; shouldSplit(range: number[]): boolean }
}
interface Painter { setFrame(ctx: CanvasRenderingContext2D, tile: number[], region: number[]): void; _ctx: CanvasRenderingContext2D }
interface Source { resolution: number; _canvasRenderer: Painter; _renderVectorTile(tile: VectorTile): void }

// A courtyard cut off at the edge of a map tile can shrink to nothing, and one of those would lose every building around it.
const cut = ShapeUtils.triangulateShape
ShapeUtils.triangulateShape = (outline: Vector2[], holes: Vector2[][]) => { try { return cut(outline, holes) } catch { try { return cut(outline, []) } catch { return [] } } }

/** Lets many jobs wait for the network at once, but starts only a few in each frame, so that the picture keeps moving. */
class Paced extends PriorityQueue {
  constructor(jobs: number, private each: number) { super(); this.maxJobs = jobs }
  override tryRunJobs() {
    const all = this.maxJobs, q = this as unknown as { currJobs: number; items: unknown[] }
    this.maxJobs = Math.min(all, q.currJobs + this.each)
    super.tryRunJobs()
    this.maxJobs = all
    if (q.items.length && q.currJobs < all) this.scheduleJobRun()
  }
}

export interface PlaceName { properties: Record<string, unknown>; lat: number; lon: number; position: { x: number; y: number; z: number } }
const nameOf = (p: Record<string, unknown>) => String(p['name:en'] ?? p['name:latin'] ?? p.name ?? '')
/** The colour someone wrote down for a building, softened a little, since nothing outdoors is pure black or white. */
const paints = new Map<string, string | null>()
function paintOf(written: unknown): string | null {
  if (typeof written !== 'string') return null
  let paint = paints.get(written)
  if (paint === undefined) {
    const c = written.toLowerCase().replace(/[\s_-]/g, '')
    paint = /^#([\da-f]{3}|[\da-f]{6})$/.test(c) || c in Color.NAMES ? `#${new Color(c).lerp(new Color('#8f8a82'), 0.22).getHexString()}` : null
    paints.set(written, paint)
  }
  return paint
}
const WALLS = [['#cfc6b8', '#a79c8d'], ['#bdb6ac', '#958d83'], ['#d8d0c2', '#ada390'], ['#b9a797', '#907e70'], ['#c4c7c8', '#969a9d'], ['#c9b8a1', '#9d8b74']]

interface RoadName { text: string; getActiveReference(): { line: { cumulativeLen: number[]; screenPositions: { x: number }[]; totalTextWidth: number }; i0: number; i1: number; alpha: number } }
/** Whether a street name has to be written the other way round. The library looks at the wrong end of a road that turns back on itself, and then writes the name upside down. */
function backwards(this: RoadName) {
  const { line: { cumulativeLen: far, screenPositions: at, totalTextWidth: wide }, i0, i1, alpha } = this.getActiveReference(), middle = far[i0] + (far[i1] - far[i0]) * alpha
  const x = (d: number) => {
    let i = 0
    while (i < far.length - 2 && far[i + 1] < d) i++
    const t = Math.min(1, Math.max(0, (d - far[i]) / (far[i + 1] - far[i] || 1)))
    return at[i].x + (at[i + 1].x - at[i].x) * t
  }
  return x(middle + wide / 2) < x(middle - wide / 2)
}

/** Which names and buildings to show, and how. */
class Guide extends plugins.MVTAnnotationsDriver {
  readonly names = new Set<PlaceName>()
  shown = true
  private roads = new plugins.MVTLabelGlyphs({ fontFamily: 'Hanken Grotesk Variable, sans-serif', strokeStyle: 'rgba(7,8,15,0.7)', strokeWidth: 3 * Math.min(2, devicePixelRatio), size: 13 })
  constructor() { super(); this.group.add(this.roads as never) }
  override filterAnnotation(layer: string, p: Record<string, unknown>, type: number) {
    // From far away the map joins the houses of a block together and leaves out how tall they are.
    return layer === 'building' ? type === 3 && !p.hide_3d && p.render_height !== undefined : layer === 'transportation_name' ? type === 2 && !!nameOf(p) && /^(motorway|trunk|primary|secondary|tertiary|minor)/.test(String(p.class)) : layer === 'place' && type === 1 && !/continent|country|state|province/.test(String(p.class))
  }
  override isAnnotationEnabled(layer: string) { return this.shown || layer === 'building' }
  override getAnnotationRank(a: { layer?: string; properties?: Record<string, unknown> }) { return a.layer === 'place' ? Number(a.properties?.rank ?? 20) : 100 }
  override measureChar(char: string) { return this.roads.measureChar(char) }
  override getText(p: Record<string, unknown>) { return nameOf(p) }
  override getStyle(_layer: string, p: Record<string, unknown>) {
    const height = Math.max(3, Number(p.render_height ?? 6)), n = hash(height * 7.31 + Number(p.render_min_height ?? 0)), [fill, baseFill] = WALLS[Math.floor(n * WALLS.length)]
    const own = paintOf(p.colour)
    return { height, minHeight: Number(p.render_min_height ?? 0), fill: own ?? fill, baseFill: own ?? baseFill }
  }
  override onPointsUpdate(added: object[], removed: object[]) { for (const a of removed) this.names.delete(a as PlaceName); for (const a of added) this.names.add(a as PlaceName) }
  /** Every label there is room for, by its name. A street comes in many parts, so only the first of each is drawn. */
  private streets = new Map<string, RoadName[]>()
  override onLabelsUpdate(added: RoadName[], removed: RoadName[]) {
    if (!added.length && !removed.length) return
    if (!this.turned && added.length) { this.turned = true; Object.getPrototypeOf(added[0])._getTextDirection = backwards }
    const show: RoadName[] = [], hide: RoadName[] = []
    for (const a of removed) {
      const all = this.streets.get(a.text) ?? [], i = all.indexOf(a)
      if (i < 0) continue
      all.splice(i, 1)
      if (i === 0) { hide.push(a); if (all.length) show.push(all[0]) }
      if (!all.length) this.streets.delete(a.text)
    }
    for (const a of added) {
      const all = this.streets.get(a.text)
      if (all) all.push(a); else { this.streets.set(a.text, [a]); show.push(a) }
    }
    ;(this.roads as unknown as { update(a: object[], b: object[]): void }).update(show, hide)
  }
  private turned = false
  override dispose() { this.roads.dispose() }
}

/** The parts of the library that keep the names and the buildings. */
interface Marks {
  buildings: { group: Group; material: unknown; _batches: Map<string, BatchedMesh>; _instanceIds: Map<House, number>; _applyColor(house: House): void; add(house: House): void; delete(house: House): void; update(): void; sampleBuildingHeight(lat: number, lon: number): number | null }
  anchorManager: { lines: Iterable<{ enabled: boolean }> }
  pointManager: { points: Iterable<{ enabled: boolean }> }
  settlingManager: { maxSettleTimeMs: number; needsUpdate: boolean; _getSettleThreshold(item: object): number }
  parseTileQueue: { maxUpdateTimeMs: number; callback: Reader }
  occupancy: { needsUpdate: boolean }
}

/** The whole Earth from open data: heights, a satellite picture, streets and buildings. */
export class OpenMap implements EarthMap {
  readonly kind = 'drawn'
  readonly state: MapState = 'ready'
  readonly scene = new Scene()
  readonly tiles = new TilesRenderer()
  private sun = new DirectionalLight('#fff', 2)
  private dome = new HemisphereLight('#fff', '#b8ad9c', 1.5)
  readonly guide = new Guide()
  private ground: InstanceType<typeof TerrariumMeshPlugin>
  /** Set when the street map did not answer, and only the ground and its picture are left. */
  noStreets = false
  private marks: Marks | undefined
  /** Where the map is looked at from, and metres above the ground there. */
  views: (Spot & { above: number })[] = []

  constructor(private renderer: WebGLRenderer, private camera: Camera, sharp: boolean) {
    const { tiles } = this
    this.scene.add(tiles.group, this.sun, this.sun.target, this.dome)
    this.ground = new TerrariumMeshPlugin({ url: `${HEIGHTS[0]}terrarium/{z}/{x}/{y}.png`, maxZoom: 14 })
    tiles.registerPlugin(this.ground)
    const heights = (this.ground as unknown as { _gridCache: { stitchNeighbors(grid: { image: { data: Float32Array; width: number } }, x: number, y: number, level: number): void } })._gridCache
    const stitch = heights.stitchNeighbors.bind(heights)
    heights.stitchNeighbors = (grid, x, y, level) => { if (level > 11) mend(grid.image.data, grid.image.width); stitch(grid, x, y, level) }
    tiles.registerPlugin({ preprocessURL: spread } as never)
    // Pieces behind the horizon would be fetched too, and they come first because they are so large. The haze hides all of them.
    tiles.registerPlugin({ calculateTileViewError: ({ boundingVolume: { region } }: Piece, target: { inView: boolean }) => {
      if (!region || !this.views.length || this.views.some((v) => reach(v, region) < horizonFrom(v.above) * 2.2)) return false
      target.inView = false
      return true
    } } as never)
    // The library cuts the ground into smaller pieces before the hills are raised, and would take every one of those to lie at sea level.
    tiles.registerPlugin({ preprocessNode: ({ internal, boundingVolume: { region } }: Piece, _folder: string, from?: Piece) => {
      const whole = from?.boundingVolume.region
      if (internal?.isVirtual && region && whole) { region[4] = whole[4]; region[5] = whole[5] }
    } } as never)
    tiles.errorTarget = sharp ? 3.2 : 5
    // Far away is hazy, so less detail will do there.
    tiles.errorFalloff = 5
    tiles.lruCache.maxBytesSize = (sharp ? 1.1 : 0.55) * 2 ** 30
    tiles.lruCache.minBytesSize = tiles.lruCache.maxBytesSize * 0.75
    const picture = new plugins.XYZTilesOverlay({ url: PICTURE, levels: 14 }) as plugins.XYZTilesOverlay & { fetch: typeof fetchPicture; setResolution(n: number): void }
    const line = new DownloadPriorityQueue()
    line.priorityCallback = picture.downloadQueue.priorityCallback
    line.maxJobsPerOrigin = 12
    picture.downloadQueue = line
    const queue = line as unknown as { add(url: string, item: unknown, job: () => Promise<Response>, signal?: AbortSignal | null): Promise<Response> }
    picture.fetch = (url, options) => queue.add(url, { priority: -performance.now() }, () => fetchPicture(url, options), options?.signal)
    // The painted map on top is finer than the picture.
    const finer = picture.setResolution.bind(picture)
    picture.setResolution = () => finer(256)
    const layers = new plugins.ImageOverlayPlugin({ renderer, overlays: [picture], resolution: 512 })
    tiles.registerPlugin(layers)
    // A piece of ground is held up until its pictures have arrived.
    const pace = <T extends { priorityCallback: PriorityQueue['priorityCallback'] }>(old: T, jobs: number, each: number) => { const q = new Paced(jobs, each); q.priorityCallback = old.priorityCallback; return q }
    tiles.parseQueue = pace(tiles.parseQueue, 48, 4)
    const own = layers as unknown as { processQueue: PriorityQueue }
    own.processQueue = pace(own.processQueue, 64, 6)
    tiles.registerPlugin(new plugins.TilesFadePlugin({ fadeDuration: 250 }))
    this.streets(layers).catch(() => { this.noStreets = true })
  }

  private async streets(layers: plugins.ImageOverlayPlugin) {
    // The address of the map changes with every weekly update.
    const res = await fetch(MAP)
    if (!res.ok) throw new Error('No street map')
    const { tiles: [url], maxzoom } = await res.json() as { tiles: string[]; maxzoom: number }
    if (this.gone) return
    const overlay = new MVTOverlay({ url, levels: maxzoom + 1, resolution: 512 }), { imageSource } = overlay, painter = imageSource._canvasRenderer
    // Left alone, the library cuts the ground into smaller and smaller pieces for ever. This stops at about 25 cm to a dot.
    overlay.shouldSplit = ([a, b, c, d]) => Math.max(c - a, d - b) > 1.5 / 2 ** FINEST
    let unit = 1, dot = 1, view: [number, number, number, number] = [0, 0, 4096, 4096]
    const frame = painter.setFrame.bind(painter)
    painter.setFrame = (ctx, tile, region) => {
      frame(ctx, tile, region)
      // A map tile is drawn larger towards the poles than it really is.
      const wide = AROUND / Math.cosh(Math.PI * (1 - (tile[1] + tile[3])))
      unit = ((tile[2] - tile[0]) * wide) / 4096
      dot = ((region[2] - region[0]) * wide) / imageSource.resolution
      const k = 4096 / (tile[2] - tile[0])
      view = [(region[0] - tile[0]) * k, (tile[3] - region[3]) * k, (region[2] - tile[0]) * k, (tile[3] - region[1]) * k]
    }
    imageSource._renderVectorTile = (tile) => paint(painter._ctx, tile, unit, dot, view)
    layers.addOverlay(overlay)
    const names = new plugins.MVTAnnotationsPlugin({ overlay, camera: this.camera, driver: this.guide, resolution: 300 })
    this.tiles.registerPlugin(names)
    const marks = names as unknown as Marks
    marks.buildings.material = new Facade()
    this.houses(marks)
    // A city has tens of thousands of houses. The library would take its time over them.
    marks.parseTileQueue.maxUpdateTimeMs = 5
    marks.settlingManager.maxSettleTimeMs = 3
    this.marks = marks
  }

  /** All houses stay hidden until their shaders are made. Those come out differently for the screen and for a picture that is drawn apart. */
  private async shaders(all: Group, lot: BatchedMesh) {
    this.shaded = true
    all.visible = false
    const made = [new WebGLRenderTarget(1, 1), null].map((on) => { this.renderer.setRenderTarget(on); return this.renderer.compileAsync(lot, this.camera, this.scene) })
    await Promise.allSettled(made)
    all.visible = true
  }
  private shaded = false
  /** Lots of houses that are still to be built. */
  private lots = new Map<string, Set<House>>()
  get building() { return this.lots.size }
  /** Changes how the library reads, builds and draws houses, so that it can cope with a hundred thousand of them. */
  private houses({ buildings: all, parseTileQueue: queue, settlingManager: settling }: Marks) {
    // The library sets this once the street map has answered.
    let read = queue.callback
    Object.defineProperty(queue, 'callback', { get: () => read, set: (own: Reader) => { read = oneByOne(own, ({ properties, type }) => this.guide.filterAnnotation('building', properties, type)) } })
    const { lots } = this, { _batches: built, _instanceIds: numbers } = all, add = all.add.bind(all), remove = all.delete.bind(all), build = all.update.bind(all), colour = all._applyColor.bind(all), fresh: BatchedMesh[] = []
    all.group.addEventListener('childadded', ({ child }) => fresh.push(child as BatchedMesh))
    all.add = (house) => {
      const key = (house.tileKey += `~${house.lot}`), lot = lots.get(key)
      if (lot) lot.add(house)
      else lots.set(key, new Set([house]))
    }
    all.delete = (house) => { if (!lots.get(house.tileKey)?.delete(house)) remove(house) }
    // One lot in each frame. A whole city in one go would freeze the picture for seconds.
    all.update = () => {
      for (const [key, lot] of lots) {
        lots.delete(key)
        for (const house of lot) {
          // The library does this as well, but it needs seconds to get through a large city, and the houses stay hidden until then.
          const height = this.ground.sampleCartographicElevation(house.lat, house.lon)
          if (height !== null) { house.baseHeight = height; house.ready = true }
          add(house)
        }
        if (lot.size) break
      }
      build()
      for (const lot of fresh.splice(0)) {
        crowd(lot)
        if (!this.shaded) void this.shaders(all.group, lot)
      }
    }
    // Left alone, it moves a house only if that makes a difference of almost four metres, which is a whole house.
    const enough = settling._getSettleThreshold.bind(settling)
    settling._getSettleThreshold = (item) => ('baseHeight' in item ? 0.3 : enough(item))
    // Each time that a house or a piece of ground changes, the library looks up the height of every house again. That is every frame, unless it has to wait a little.
    let due = false, last = 0
    Object.defineProperty(settling, 'needsUpdate', { get: () => due && performance.now() - last > 300, set: (is: boolean) => { if (due && !is) last = performance.now(); due = is } })
    all._applyColor = (house) => {
      if (house.id.includes('#') && !paintOf(house.properties.colour)) built.get(house.tileKey)?.setColorAt(numbers.get(house)!, shadeOf(house))
      else colour(house)
    }
  }

  readonly rough = 0
  /** Metres to a dot, for the piece of ground that is on the screen here. A piece that has no finer ones is as good as it gets. */
  dotAt(s: Spot): number {
    let dot = Infinity
    this.tiles.visibleTiles.forEach((tile) => {
      const { boundingVolume: { region }, geometricError, children } = tile as unknown as Piece
      if (region && geometricError < dot && reach(s, region) === 0) dot = children.length ? geometricError : 0
    })
    return dot
  }
  update() { this.tiles.update() }
  heightAt({ lat, lon }: Spot) { return this.ground.sampleCartographicElevation((lat * Math.PI) / 180, (lon * Math.PI) / 180) }
  /** The top of the building here, if there is one. */
  roofAt({ lat, lon }: Spot) { return this.marks?.buildings.sampleBuildingHeight((lat * Math.PI) / 180, (lon * Math.PI) / 180) ?? null }
  /** The first house that a line goes into, as metres along it. The houses are no more than outlines with a height, so this goes along step by step. */
  houseAlong(from: Vector3, way: Vector3, far: number): number | null {
    const at = new Vector3(), into = (t: number) => { at.copy(from).addScaledVector(way, t); const s = fromEarth([at.x, at.y, at.z]); return s.height < (this.roofAt(s) ?? -1e9) }
    for (let t = 0, last = 0; t < far; last = t, t += Math.max(1.5, t * 0.02)) {
      if (!into(t)) continue
      for (let i = 0; i < 6; i++) { const half = (last + t) / 2; if (into(half)) t = half; else last = half }
      return t
    }
    return null
  }
  /** Whether names are drawn. Left to the library, this would build every house again. */
  label(on: boolean) {
    if (this.guide.shown === on) return
    this.guide.shown = on
    const m = this.marks
    if (!m) return
    for (const all of [m.anchorManager.lines, m.pointManager.points]) for (const a of all) a.enabled = on
    m.settlingManager.needsUpdate = m.occupancy.needsUpdate = true
  }

  shine({ up, sun, direct, dusk, dark, bright }: Light) {
    DARK.value = dark
    this.sun.position.copy(sun).multiplyScalar(1e7)
    this.sun.color.setRGB(1, 0.96 - dusk * 0.24, 0.9 - dusk * 0.46)
    this.sun.intensity = 2 * direct
    this.dome.position.copy(up)
    this.dome.color.setRGB(0.86 - dark * 0.3, 0.93 - dark * 0.18, 1)
    this.dome.intensity = 2.1 * bright
  }

  private gone = false
  dispose() { this.gone = true; this.tiles.dispose() }
}
