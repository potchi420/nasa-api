import { Raycaster, Scene, Vector3, type Material, type Mesh, type MeshBasicMaterial, type Object3D } from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { TilesRenderer } from '3d-tiles-renderer'
import { GLTFExtensionsPlugin, GoogleCloudAuthPlugin, TilesFadePlugin } from '3d-tiles-renderer/plugins'
import type { CityPass, Credit } from '../../shared/types'
import { axesOf, toEarth, type Spot } from './geo'
import type { EarthMap, Light, MapState } from './map'

/** Google's photographed Earth, through Cesium. Asking for the first file is what counts towards the monthly share, so one of these is kept for as long as the page is open. */
export class Photo3D implements EarthMap {
  readonly kind = 'photos'
  readonly scene = new Scene()
  readonly tiles = new TilesRenderer()
  state: MapState = 'loading'
  /** Who wants to be named with a logo, next to the names that come with the photos. */
  logos: Credit[] = []
  /** Google lets one pass be used for three hours. */
  readonly since = performance.now()
  private open = false
  private gone = false
  private paints = new Set<MeshBasicMaterial>()
  private light = 1
  private draco = new DRACOLoader()
  private ray = Object.assign(new Raycaster(), { firstHitOnly: true })

  constructor(sharp: boolean) {
    const { tiles } = this
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: this.draco }))
    tiles.registerPlugin(new TilesFadePlugin({ fadeDuration: 250 }))
    this.scene.add(tiles.group)
    let bad = 0
    tiles.addEventListener('load-error', ({ tile }) => { if (!tile || ++bad > 12) this.state = 'failed' })
    tiles.addEventListener('load-model', ({ scene }) => {
      bad = 0
      this.state = 'ready'
      this.each(scene, (m) => { this.paints.add(m); this.tint(m) })
    })
    tiles.addEventListener('dispose-model', ({ scene }) => this.each(scene, (m) => this.paints.delete(m)))
    this.ask(sharp).catch(() => { this.state = 'failed' })
  }

  private async ask(sharp: boolean) {
    const res = await fetch('/api/streets/pass')
    if (!res.ok) throw new Error('No pass for the photographed Earth')
    const { url, credits } = await res.json() as CityPass, { tiles } = this
    if (this.gone) return
    this.logos = credits
    ;(tiles as unknown as { rootURL: string }).rootURL = url
    // No asking for a new pass by itself: with a used-up share that would go on for every single tile.
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: new URL(url).searchParams.get('key')!, autoRefreshToken: false }))
    tiles.errorTarget = sharp ? 18 : 30
    // Far away, less will do.
    tiles.errorFalloff = sharp ? 14 : 24
    tiles.lruCache.maxBytesSize = (sharp ? 0.8 : 0.4) * 2 ** 30
    tiles.lruCache.minBytesSize = tiles.lruCache.maxBytesSize * 0.75
    this.open = true
  }

  update() { if (this.open) this.tiles.update() }

  private each(scene: Object3D, fn: (m: MeshBasicMaterial) => void) {
    scene.traverse((o) => { const m = (o as Mesh).material as Material | Material[] | undefined; for (const x of m ? [m].flat() : []) if ('color' in x) fn(x as MeshBasicMaterial) })
  }
  private tint(m: MeshBasicMaterial) { const l = this.light; m.color.setRGB(l, l, l + (1 - l) * l * 0.35) }
  /** The photos were taken by day, so at night they are dimmed. */
  shine({ bright }: Light) {
    const light = 0.3 + 0.7 * bright
    if (Math.abs(light - this.light) < 0.01) return
    this.light = light
    for (const m of this.paints) this.tint(m)
  }

  rough = Infinity
  heightAt(s: Spot, top = 9500) {
    const { up } = axesOf(s)
    this.ray.set(new Vector3(...toEarth(s, top)), new Vector3(-up[0], -up[1], -up[2]))
    const hit = this.ray.intersectObject(this.tiles.group, true)[0]
    if (!hit) return null
    // Out at sea and in the countryside the last piece is a large one, and nothing finer is coming.
    const piece = hit.object.userData.tile as { geometricError: number; children: unknown[] } | undefined
    this.rough = piece?.children.length ? piece.geometricError : 0
    return top - hit.distance
  }
  /** What a line hits first. With a limit in metres it is much quicker, because most pieces can be left out. */
  hit(from: Vector3, way: Vector3, far = Infinity): Vector3 | null {
    this.ray.set(from, way)
    if (far === Infinity) return this.ray.intersectObject(this.tiles.group, true)[0]?.point ?? null
    this.ray.far = far
    let first: { distance: number; point: Vector3 } | undefined
    for (const tile of this.tiles.visibleTiles) {
      const { boundingVolume, scene } = (tile as unknown as { engineData: { boundingVolume: { distanceToPoint(p: Vector3): number }; scene: Object3D } }).engineData
      if (boundingVolume.distanceToPoint(from) > far) continue
      const [h] = this.ray.intersectObject(scene, true)
      if (h && (!first || h.distance < first.distance)) first = h
    }
    this.ray.far = Infinity
    return first?.point ?? null
  }

  /** Who made the photos in view. These names have to be shown word for word. */
  get names(): string { return this.tiles.getAttributions([]).filter((a) => a.type === 'string').map((a) => String(a.value)).filter(Boolean).join('; ') }
  dispose() { this.gone = true; this.open = false; this.tiles.dispose(); this.draco.dispose() }
}
