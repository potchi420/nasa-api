import { Color, CustomBlending, Euler, FogExp2, LinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three'
import type { Mark } from '../ground/ground'
import { SKY_FRAGMENT, SKY_VERTEX } from '../ground/shaders'
import { frameAt, type LandingSite } from '../ground/sites'
import type { Vec } from '../space/ephemeris'
import { axesOf, clamp, farApart, fromEarth, HANDOVER, horizonFrom, levelFor, moved, RADIUS, seenFrom, smooth, tiltFor, toEarth, wrapped, type Spot, type V3 } from './geo'
import type { EarthMap } from './map'
import { OpenMap } from './openmap'
import { Photo3D } from './photo3d'
import { wake } from './picture'

const CLOSEST = 5
/** Closer than this a drag looks around instead of moving the map. */
export const LOOKING = 45
/** Google's Earth is asked for once you come closer than this, because every visit counts towards a monthly share. */
const ASKING = 450_000
/** One pass for Google's Earth lasts three hours. */
const PASS = 2.8 * 3_600_000
const HALF = Math.PI / 2
type Hit = Spot & { height: number; solid: boolean }
type Hop = { done: number; sinking: boolean; duration: number; from: Spot; to: Spot; low: number; end: number; peak: number; push: number; then?: () => void }

/**
 * The Earth up close, down to the streets. It answers to the same calls as the other places you can stand on.
 * There is one map at a time: Google's photographed Earth when there is a pass for it, and otherwise the open one. Google does not allow the two to be mixed.
 */
export class Streets {
  readonly plan: { route?: undefined } = {}
  readonly layers = { aim() { /* The map follows the camera by itself. */ }, settled: () => true }
  readonly ready = Promise.resolve()
  readonly closed = false
  readonly riding = false
  readonly away = false
  /** Turned the way the engine wants it: x east, y up, z south. */
  readonly camera = new PerspectiveCamera(40, 1, 0.5, 1e8)
  /** The same view in the map's own directions. */
  private eye = new PerspectiveCamera(40, 1, 0.5, 1e8)
  /** Stands where a flight is going to end, so that the map there is fetched on the way. */
  private scout = new PerspectiveCamera(40, 1, 0.5, 1e8)
  private ahead: (Spot & { dist: number }) | null = null
  private aheadFloor = 0
  site: LandingSite
  above = HANDOVER
  veil = 1
  hidesGlobe = false
  lens = 0
  onUp: (() => void) | null = null
  names: { name: string; kind: string; x: number; y: number; show: boolean }[] = []

  private at: Spot = { lat: 0, lon: 0 }
  private want: Spot = { lat: 0, lon: 0 }
  dist = HANDOVER
  private goal = HANDOVER
  private yaw = 0
  /** Null while the view tilts by itself. */
  private tilt: number | null = null
  private pitch = HALF
  private spin = [0, 0]
  private slip = [0, 0]
  private hop: Hop | null = null
  private floor = 0
  private wantFloor = 0
  private known = false
  private lift = 0
  private here = { lat: 0, lon: 0, height: HANDOVER }
  private time = 0
  private place: V3 = [0, 0, 0]
  private look: { yaw: number; pitch: number } | null = null
  private photo: Photo3D | null = null
  private open: OpenMap | null = null
  /** From 0 to 1: how much of the map covers the globe. */
  private shown = 0
  private fog = new FogExp2('#89a', 1e-6)
  private skyScene = new Scene()
  private sky: Mesh<PlaneGeometry, ShaderMaterial>
  private sheet: Mesh<PlaneGeometry, ShaderMaterial>
  private sheetScene = new Scene()
  private target: WebGLRenderTarget | null = null
  private busy = 0
  private size: [number, number] = [1, 1]
  active = false
  /** Google's Earth could not be had, so this is the open map instead. */
  noPhotos = false

  constructor(private renderer: WebGLRenderer, private sharp: boolean, private calm: boolean, private photos: boolean) {
    this.site = this.siteAt(this.at)
    this.sky = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { uUnproject: { value: new Matrix4() }, uThick: { value: 1 }, uSun: { value: new Vector3(0, 1, 0) }, uKey: { value: new Vector3(0, 1, 0) }, uAir: { value: new Color(1, 1, 1) }, uTint: { value: new Color(1, 1, 1) }, uDay: { value: 1 }, uLow: { value: 0 }, uGain: { value: 1 }, uCloud: { value: 0 }, uKind: { value: 3 } },
    }))
    this.sky.frustumCulled = false
    this.skyScene.add(this.sky)
    this.sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: SKY_VERTEX, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      fragmentShader: `uniform sampler2D uPicture; uniform float uShow; varying vec2 vAt;
        void main() { vec4 c = texture2D(uPicture, vAt * 0.5 + 0.5); gl_FragColor = c;
          #include <colorspace_fragment>
          gl_FragColor *= uShow; }`,
      uniforms: { uPicture: { value: null }, uShow: { value: 0 } },
    }))
    this.sheet.frustumCulled = false
    this.sheetScene.add(this.sheet)
    for (const scene of [this.skyScene, this.sheetScene]) void renderer.compileAsync(scene, this.camera)
  }

  // ---- The map in use ----

  private get map(): EarthMap | null { return this.photo ?? this.open }
  private put(map: EarthMap) {
    map.scene.fog = this.fog
    map.tiles.setCamera(this.eye)
    if (this.ahead) map.tiles.setCamera(this.scout)
    this.shown = 0
    this.known = false
    this.feelers = []
  }
  /** Starts with a map once you are close enough, and swaps Google's for the open one when it fails. */
  private choose() {
    const p = this.photo
    if (p?.state === 'failed') {
      // After three hours the pass is simply used up, and a new one will do.
      if (performance.now() - p.since < PASS) { this.photos = false; this.noPhotos = true }
      this.photo = null
      p.dispose()
    }
    if (this.map) return
    if (!this.photos) { wake(this.ahead ?? this.at); this.put((this.open = new OpenMap(this.renderer, this.eye, this.sharp))) }
    else if (this.dist < ASKING || this.ahead) this.put((this.photo = new Photo3D(this.sharp)))
  }
  /** Which map is on the screen. */
  get kind() { return this.shown > 0 ? this.map?.kind ?? null : null }
  get logos() { return this.photo?.logos ?? [] }
  /** Who made the photos in view. */
  get makers() { return this.photo?.names ?? '' }
  get noStreets() { return this.open?.noStreets ?? false }
  get loading() { return this.busy > 0 }

  private siteAt(s: Spot): LandingSite { return { id: 'streets', pin: 'Earth up close', name: 'Earth up close', where: '', body: 'earth', lat: s.lat, lon: s.lon, about: '', tint: [1, 1, 1], landmarks: [], credit: '' } }
  get spotNow(): Spot { return this.at }
  spot(): [number, number] { return [0, 0] }
  get lively() { return this.moving || this.busy > 0 || this.unsure > 0 || (this.active && this.shown < 1) }
  get moving() {
    const [e, s] = [this.want.lat - this.at.lat, wrapped(this.want.lon - this.at.lon)]
    return this.hop !== null || this.look !== null || Math.abs(this.goal / this.dist - 1) > 1e-3 || (Math.abs(e) + Math.abs(s)) * 111_320 > this.dist * 1e-3 || Math.abs(this.wantFloor - this.floor) > 0.05 || Math.abs(this.spin[0]) + Math.abs(this.spin[1]) > 1e-5 || Math.abs(this.slip[0]) + Math.abs(this.slip[1]) > 0.05
  }

  // ---- Coming and going ----

  /** Looks at a place from high up without showing it yet, so that its pictures are there in time. */
  prepare(s: Spot, dist: number) {
    if (this.active) return
    this.at = this.want = { lat: clamp(s.lat, -84.9, 84.9), lon: s.lon }
    this.dist = this.goal = Math.max(dist, HANDOVER * 0.9)
    this.pitch = HALF
    this.yaw = 0
    this.tilt = this.grip = null
    this.over = 0
    this.known = false
  }
  /** Tells the map where a flight is going to end, or that there is none. */
  expect(place: (Spot & { dist: number }) | null) {
    const tiles = this.map?.tiles
    if (place && !this.ahead) tiles?.setCamera(this.scout)
    if (!place && this.ahead) tiles?.deleteCamera(this.scout)
    if (place?.lat !== this.ahead?.lat || place?.lon !== this.ahead?.lon) this.aheadFloor = 0
    this.ahead = place
  }
  /** From 0 to 1: how sharp the middle of the view is. Half means you can tell that it is still loading. */
  private get clear() {
    const m = this.map
    if (!m || !m.tiles.visibleTiles.size) return 0
    const [dot, share] = this.photo ? [this.blur < 2 ? 0 : this.blur, 0.04] : [this.open!.dotAt(this.at), 0.008]
    return clamp((share * this.dist) / dot, 0, 1)
  }
  /** Metres that the photos in the middle of the view are off by. */
  private blur = Infinity
  private pace = 1
  private waited = 0
  /** The height of the spot you pointed at, such as a roof. Null while the view follows the streets. */
  private grip: number | null = null
  /** How much further down you look than usual, to see over what stands in the way. */
  private over = 0
  /** Takes over from the globe. `goal` is where the scrolling was heading, and `toward` what it was aimed at. */
  enter(s: Spot, dist: number, goal = dist, toward: Spot | null = null) {
    this.active = false
    this.prepare(s, dist)
    this.dist = Math.min(dist, HANDOVER)
    this.goal = clamp(goal, CLOSEST, HANDOVER)
    if (toward) { const k = 1 - this.goal / this.dist; this.want = { lat: this.at.lat + (toward.lat - this.at.lat) * k, lon: wrapped(this.at.lon + wrapped(toward.lon - this.at.lon) * k) } }
    this.active = true
    this.shown = 0
    this.waited = 0
    this.pace = 1
    this.spin = [0, 0]
    this.slip = [0, 0]
    this.hop = this.look = null
  }
  descend() { /* Scrolling does this here. */ }
  ascend(_clock: number, _yaw: number, then: () => void) { then() }
  /** Goes straight up until the globe can take over. */
  climb(_clock: number, then: () => void, quick: boolean) {
    this.expect(null)
    if (this.calm) return then()
    const top = HANDOVER * 0.985
    this.look = null
    this.tilt = null
    this.hop = { done: 0, sinking: false, duration: clamp(900 + Math.log(top / this.dist) * (quick ? 260 : 420), 900, 5500), from: this.at, to: this.at, low: this.dist, end: top, peak: top, push: 0, then }
  }
  /** Flies to another place on the map, up over what lies between and down again. `pace` is how fast the height was changing already, in e-folds a millisecond. */
  goTo(to: Spot & { whole?: boolean }, end: number, _clock: number, pace = 0) {
    const far = farApart(this.at, to), low = this.dist
    this.look = null
    this.slip = [0, 0]
    this.tilt = this.grip = null
    this.whole = !!to.whole
    if (this.calm) { this.expect(null); this.at = this.want = to; this.dist = this.goal = end; this.known = false; this.unsure = 30; return }
    const peak = clamp(Math.max(low, end, far * 0.75), 5, HANDOVER * 0.95), way = Math.abs(Math.log(peak / low)) + Math.abs(Math.log(peak / end)), duration = clamp(1500 + way * 700, 2500, 10_000)
    this.hop = { done: 0, sinking: low >= peak * 0.999, duration, from: this.at, to, low, end, peak, push: clamp((pace * duration) / Math.max(way, 0.1), 0, 2.4) }
    this.expect({ ...to, dist: end })
  }

  // ---- Moving around ----

  drag(dx: number, dy: number, held: boolean, turn = false) {
    if (this.hop) return
    this.look = null
    this.whole = false
    if (turn || this.dist < LOOKING) {
      const k = this.dist < LOOKING && !turn ? -1 : 1
      this.yaw += dx * 0.0042 * k
      this.tilt = clamp((this.tilt ?? this.pitch) + dy * 0.0036, this.lowest, HALF)
      this.spin = held ? [dx * 0.0025 * k, dy * 0.0021] : [0, 0]
      this.slip = [0, 0]
      return
    }
    this.push(dx, dy)
    this.slip = held ? [dx * 0.6, dy * 0.6] : [0, 0]
  }
  /** You can look up from a street, but not from under the ground. */
  private get lowest() { return this.dist < LOOKING ? -0.5 : 0.12 }
  private pushed = 0
  /** Slides the map by dots on the screen. */
  private push(dx: number, dy: number) {
    this.pushed = performance.now()
    const m = (this.dist * 2 * Math.tan((this.eye.fov * Math.PI) / 360)) / Math.max(1, this.size[1]), right = -dx * m, back = (-dy * m) / Math.max(0.3, Math.sin(this.pitch)), yaw = this.heading, s = Math.sin(yaw), c = Math.cos(yaw)
    this.at = this.want = moved(this.at, right * c + back * s, back * c - right * s)
  }
  halt() { this.spin = [0, 0]; this.slip = [0, 0] }
  private pinned: { x: number; y: number; at: number; hit: Hit | null } | null = null
  /** What you point at while you zoom. The view tilts on the way down, so the spot stays the one you started with for as long as the pointer rests. */
  private aimed(at?: [number, number]): Hit | null {
    const now = performance.now(), [x, y] = at ?? this.middle(), p = this.pinned, same = !!at && !!p && now - p.at < 700 && Math.hypot(p.x - x, p.y - y) < 0.025, hit = same ? p.hit : this.under(x, y)
    if (hit && !hit.solid && this.photo && this.dist < 3000) { const top = this.photo.heightAt(hit); if (top !== null && this.photo.rough < this.dist * 0.06) { hit.height = top; hit.solid = true } }
    this.pinned = { x: same ? p.x : x, y: same ? p.y : y, at: now, hit }
    return hit
  }
  /** Zooms towards what is under the pointer. */
  zoom(factor: number, at?: [number, number]) {
    if (this.hop) return
    this.whole = false
    if (factor > 1 && this.goal * factor > HANDOVER * 0.97) return this.onUp?.()
    const next = clamp(this.goal * factor, CLOSEST, HANDOVER), k = 1 - next / this.goal, hit = k > 0 ? this.aimed(at) : null
    this.goal = next
    if (hit && farApart(hit, this.want) < Math.max(this.dist * 2.5, 25)) {
      this.want = { lat: clamp(this.want.lat + (hit.lat - this.want.lat) * k, -84.9, 84.9), lon: wrapped(this.want.lon + wrapped(hit.lon - this.want.lon) * k) }
      // Pointing at a roof takes you to the roof, and not into the house.
      if (hit.solid) { const g = this.grip ?? this.wantFloor; this.grip = g + (hit.height - g) * k }
    }
    if (factor <= 1) return
    if (this.goal > 1500) this.grip = null
    // From higher up you look down again, whatever you did close by.
    if (this.tilt !== null && this.goal > LOOKING && (this.goal > 60_000 || this.tilt < tiltFor(this.goal))) this.tilt = null
  }
  walk(ahead: number, right: number) {
    if (this.hop) return
    // A key that is held down repeats many times a second.
    const now = performance.now(), since = now - this.walked, step = clamp(this.goal * 0.9, 7, 80_000) * (since < 200 ? since / 1000 : 0.2), yaw = this.heading, s = Math.sin(yaw), c = Math.cos(yaw)
    this.walked = now
    this.whole = false
    const next = moved(this.want, right * step * c - ahead * step * s, -ahead * step * c - right * step * s)
    if (this.dist > LOOKING || !this.walled(next)) this.want = next
  }
  private walked = 0
  /** Whether a wall stands between here and there. */
  private walled(next: Spot): boolean {
    if (!this.photo) return (this.open?.roofAt(next) ?? -1e9) > this.floor + 2
    const from = new Vector3(...toEarth(this.want, this.floor + 1.5)), way = new Vector3(...toEarth(next, this.floor + 1.5)).sub(from), far = way.length() + 0.8
    return !!this.photo.hit(from, way.normalize(), far)
  }
  tap(x: number, y: number) {
    if (this.hop || this.dist > 3000) return
    const hit = this.under(x, y)
    if (!hit || farApart(hit, this.at) > 5000) return
    this.whole = false
    this.want = { lat: hit.lat, lon: hit.lon }
    if (hit.solid) this.grip = hit.height
  }
  home() { /* There is no one place here to go back to. */ }
  lookAt(v: Vec) { this.look = { yaw: Math.atan2(-v[0], -v[2]), pitch: clamp(-Math.asin(clamp(v[1], -1, 1)) + 0.12, -1.2, 1.2) } }
  /** Turns north up again. */
  north() { this.look = { yaw: 0, pitch: tiltFor(this.dist) } }
  get heading() { return this.yaw * (1 - levelFor(this.dist)) + this.level * levelFor(this.dist) }
  private level = 0
  /** The way space is held, for the last stretch before the globe. */
  hold(yaw: number) { this.level = yaw }

  /** Where the spot you look at is on the screen, from -1 to 1. */
  private middle(): [number, number] { const p = new Vector3(...toEarth(this.at, this.floor + 1.7)).project(this.eye); return [p.x, p.y] }
  /** What place is under a point of the screen, from -1 to 1. It is solid when it was found on the map itself and not just on the ball. */
  private under(x: number, y: number): Hit | null {
    const from = this.eye.position, way = new Vector3(x, y, 0.5).unproject(this.eye).sub(from).normalize()
    // Close by, a roof or a wall can be in front of the ground.
    const wall = this.photo && this.dist < 3000 ? this.photo.hit(from, way) : null
    if (wall) return { ...fromEarth([wall.x, wall.y, wall.z]), solid: true }
    // A ball that touches the ground here is close enough to the real shape.
    const r = RADIUS + this.floor, up = new Vector3(...axesOf(this.at).up), middle = new Vector3(...toEarth(this.at, this.floor)).addScaledVector(up, -r), rel = from.clone().sub(middle), b = rel.dot(way), q = b * b - rel.lengthSq() + r * r
    if (q < 0 || b > 0) return null
    const far = -b - Math.sqrt(q), house = this.open && this.dist < 3000 ? this.open.houseAlong(from, way, Math.min(far, this.dist * 3)) : null, hit = from.clone().addScaledVector(way, house === null ? far : house + 1)
    return { ...fromEarth([hit.x, hit.y, hit.z]), solid: false }
  }

  // ---- The ground ----

  private feelers: (Spot & { height: number })[] = []
  private felt = 0
  /** How many more times to feel around after arriving somewhere, even when nothing else moves. */
  private unsure = 0
  private turn = 0
  /** What is right at the spot, and right under the eye, seen from above. */
  private top: number | null = null
  private below: number | null = null
  /** How steeply you have to look down to see the spot over what stands around it, for eight distances. */
  private walls: number[] = Array(8).fill(-HALF)
  private wall(j: number, topAt: (s: Spot) => number | null) {
    const share = 0.15 + 0.115 * j, away = this.dist * share, h = topAt(moved(this.at, Math.sin(this.heading) * away, Math.cos(this.heading) * away))
    // You can look over it, or stand on this side of it.
    this.walls[j] = h === null ? -HALF : Math.min(Math.atan2(h - this.floor, away), Math.acos(share))
  }
  /** Finds the ground under the point you look at. */
  private feel(clock: number) {
    const m = this.map
    if (!m || clock - this.felt < (m.kind === 'drawn' ? 30 : this.lively || this.feelers.length < 9 ? 12 : 120)) return
    this.felt = clock
    this.unsure = Math.max(0, this.unsure - 1)
    if (m.kind === 'drawn') {
      if (this.dist < 4000) this.wall(this.turn++ % 8, (s) => this.open!.roofAt(s))
      const low = this.dist < 60_000 ? m.heightAt(this.at) : null
      if (low !== null) this.stand((this.whole ? this.fit(low, this.tip(low)) : null) ?? this.footing(low, this.open!.roofAt(this.at) ?? low))
      return
    }
    // The photos hold roofs and trees as well as streets. It takes several lines straight down to tell them apart, and those are slow, so there is one in each frame.
    const n = this.turn++, near = this.dist < 4000
    // Down in the street you may stand under a tree or a bridge. From higher up you always stay above the roofs.
    if (near && n % 4 === 1) { this.below = m.heightAt(this.here, this.dist > LOOKING ? undefined : this.here.height + 2.5); return }
    if (near && n % 4 === 3) return this.wall((n >> 2) % 8, (s) => m.heightAt(s))
    const i = (near ? n >> 1 : n) % 9, r = clamp(this.dist * 0.12, 5, 400), out = i ? r * (i % 2 ? 1 : 0.55) : 0, s = moved(this.at, Math.cos(i * 2.4) * out, Math.sin(i * 2.4) * out), height = m.heightAt(s)
    if (height === null) return
    this.blur = m.rough
    // From far away the pieces are so coarse that they can be kilometres off.
    if (this.dist > 60_000 || m.rough > this.dist * 0.06 || height < -500 || height > 9000) return
    this.feelers = [{ ...s, height }, ...this.feelers.slice(0, 8)]
    if (!i) this.top = height
    const all = this.feelers.filter((f) => farApart(f, this.at) < r * 3).map((f) => f.height).sort((a, b) => a - b)
    if (all.length <= (this.known ? 3 : 0)) return
    const low = all[Math.floor((all.length - 1) * 0.25)], top = Math.max(low, this.top ?? low)
    if (this.grip !== null && (this.grip < low + 3 || this.grip - top > this.dist * 1.5)) this.grip = null
    this.stand(this.fit(all[0], top) ?? this.grip ?? this.footing(low, top))
  }
  /** Something that is taller than you are far away is something to stand on. */
  private footing(low: number, top: number) { return top > low + this.dist * 0.6 ? top : low }
  /** The highest roof at the spot or a few steps from it, because the highest part of a tower is not always in its middle. */
  private tip(low: number) {
    let top = this.open!.roofAt(this.at) ?? low
    for (const out of [8, 18]) for (let i = 0; i < 6; i++) top = Math.max(top, this.open!.roofAt(moved(this.at, Math.cos(i * 1.05) * out, Math.sin(i * 1.05) * out)) ?? low)
    return top
  }
  /** Someone who looked up a tower wants to see all of it, and not stand on its tip. */
  private whole = false
  private fit(low: number, top: number): number | null {
    if (!this.whole || this.hop) return null
    // The foot and the top both have to stay clear of what covers the view: the menu above, and as much below the middle.
    const free = 1 + this.eye.projectionMatrix.elements[9] - (2 * (this.size[0] < 768 ? 96 : 72)) / this.size[1], tall = Math.max(0.1, free) * Math.tan((this.eye.fov * Math.PI) / 360)
    const across = Math.cos(this.pitch) / tall, room = Math.min((top - low) * (across - Math.sin(this.pitch) ** 2 / across) * 0.56, 5000)
    if (room > this.goal) this.goal = room
    return low + (top - low) * (0.5 + Math.sin(this.pitch) / across / 2)
  }
  private stand(height: number) {
    this.wantFloor = height
    if (!this.known) { this.floor = height; this.known = true }
  }
  /** What is right under the eye, and how much room the eye needs above it. */
  private least(here: Spot): number {
    if (this.photo) return ((this.dist < 4000 ? this.below : null) ?? this.floor) + 1.5
    return Math.max((this.open?.heightAt(here) ?? this.floor) + 1.6, (this.open?.roofAt(here) ?? -1e9) + 1.8)
  }

  update(clock: number, dt: number, time: number) {
    this.time = time
    this.choose()
    const slide = Math.min(1, dt * 0.0055), h = this.hop
    // Going down waits for the map to get sharp. Going up there is nothing to wait for.
    this.pace += (((h ? h.sinking : this.goal < this.dist * 0.999) ? 0.12 + 0.88 * smooth(0.15, 0.6, this.clear) : 1) - this.pace) * Math.min(1, dt * 0.006)
    if (h) {
      h.done = Math.min(1, h.done + (dt / h.duration) * this.pace)
      const f = h.done, up = Math.abs(Math.log(h.peak / h.low)), way = up + Math.abs(Math.log(h.peak / h.end)) || 1, turn = up / way
      // It starts as fast as you were already falling, and always ends softly.
      const s = h.push ? f * f * (3 - 2 * f) + h.push * f * (1 - f) * (1 - f) : f * f * f * (f * (f * 6 - 15) + 10)
      h.sinking = s >= turn && !h.then
      this.dist = s < turn ? h.low * (h.peak / h.low) ** (s / Math.max(turn, 1e-6)) : h.peak * (h.end / h.peak) ** ((s - turn) / Math.max(1 - turn, 1e-6))
      // Most of the way is covered while you are high up.
      const go = smooth(turn * 0.55, turn + (1 - turn) * 0.4, s)
      this.at = this.want = { lat: h.from.lat + (h.to.lat - h.from.lat) * go, lon: wrapped(h.from.lon + wrapped(h.to.lon - h.from.lon) * go) }
      this.goal = this.dist
      this.yaw *= 1 - slide
      if (f === 1) { this.hop = null; this.at = this.want = h.to; this.dist = this.goal = h.end; this.unsure = 30; this.expect(null); h.then?.() }
    } else {
      const go = Math.min(1, dt * 0.009 * this.pace)
      this.dist *= (this.goal / this.dist) ** go
      this.at = { lat: this.at.lat + (this.want.lat - this.at.lat) * go, lon: wrapped(this.at.lon + wrapped(this.want.lon - this.at.lon) * go) }
      const keep = 0.92 ** (dt / 16)
      if (Math.abs(this.slip[0]) + Math.abs(this.slip[1]) > 0.05) { this.push(...(this.slip as [number, number])); this.slip = [this.slip[0] * keep, this.slip[1] * keep] }
      this.yaw += this.spin[0]
      if (this.tilt !== null) this.tilt = clamp(this.tilt + this.spin[1], this.lowest, HALF)
      this.spin = [this.spin[0] * keep, this.spin[1] * keep]
      if (this.look) {
        const turn = this.look.yaw - this.yaw, by = turn - Math.round(turn / (2 * Math.PI)) * 2 * Math.PI
        this.yaw += by * slide
        this.tilt = (this.tilt ?? this.pitch) + (this.look.pitch - (this.tilt ?? this.pitch)) * slide
        if (Math.abs(by) + Math.abs(this.look.pitch - this.tilt) < 0.002) this.look = null
      }
    }
    // What was turned comes back the short way round.
    this.yaw -= Math.round((this.yaw - this.level) / (2 * Math.PI)) * 2 * Math.PI
    // Looks down more steeply when something hides the spot. Not while you hold the map, because it would slip away.
    const base = tiltFor(this.dist), over = this.dist < 4000 && this.tilt === null ? clamp(Math.max(...this.walls) + 0.04 - base, 0, 1.3 - base) : 0
    if (performance.now() - this.pushed > 250) this.over += (over - this.over) * Math.min(1, dt * (over > this.over ? 0.004 : 0.0015))
    const l = levelFor(this.dist), wish = (this.tilt ?? base + this.over) * (1 - l) + HALF * l
    this.pitch += (wish - this.pitch) * (this.spin[1] || this.tilt !== null ? 1 : Math.min(1, dt * 0.012))

    this.feel(clock)
    this.floor += (this.wantFloor - this.floor) * Math.min(1, dt * 0.006)
    const yaw = this.heading
    this.place = seenFrom(this.at, this.floor + 1.7, this.dist, yaw, this.pitch)
    const here = fromEarth(this.place)
    let low = this.floor
    if (this.dist < 20_000) {
      // Never inside a hill, and never inside a house that the open map knows of.
      const least = this.least(here)
      low = least - 1.5
      this.lift += (Math.max(0, least - here.height) - this.lift) * Math.min(1, dt * (this.photo && this.dist > LOOKING ? 0.005 : 0.012))
      if (here.height + this.lift < this.floor + 1.2 && least > here.height) this.lift = Math.max(this.lift, this.floor + 1.2 - here.height)
    } else this.lift = 0
    if (this.lift > 0) { const a = axesOf(here).up; this.place = [0, 1, 2].map((i) => this.place[i] + a[i] * this.lift) as V3 }
    this.above = Math.max(1, here.height + this.lift - Math.min(low, this.floor + this.dist))
    this.here = { lat: here.lat, lon: here.lon, height: here.height + this.lift }
    this.camera.quaternion.setFromEuler(new Euler(-this.pitch, yaw, 0, 'YXZ'))
    this.site = this.siteAt(this.at)
    this.lens = 1 - smooth(Math.log(3000), Math.log(120_000), Math.log(this.above))
  }

  pose(): { east: Vec; up: Vec; south: Vec; at: Vec } {
    const f = frameAt(this.site, this.time), { up } = frameAt(this.siteAt(this.here), this.time), r = 6371 + this.here.height / 1000
    return { ...f, at: [up[0] * r, up[1] * r, up[2] * r] }
  }

  // ---- Drawing ----

  /** Holds a camera at a place on the map, turned the way it would be in the engine's own directions. */
  private seat(camera: PerspectiveCamera, at: Spot, place: V3, facing: Quaternion, projection: Matrix4) {
    const { east, up, south } = axesOf(at)
    camera.position.set(...place)
    camera.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...east), new Vector3(...up), new Vector3(...south))).multiply(facing)
    camera.projectionMatrix.copy(projection)
    camera.projectionMatrixInverse.copy(projection).invert()
    camera.fov = (Math.atan(1 / projection.elements[5]) * 360) / Math.PI
    camera.updateMatrixWorld()
  }
  private scouted = 0
  /** Puts the map's camera where the view is, and lets it fetch what is missing. */
  private aim(projection: Matrix4) {
    const { eye, scout, ahead, map } = this, [w, h] = this.size
    this.seat(eye, this.at, this.place, this.camera.quaternion, projection)
    if (!map) return
    // On the way to a place, what rushes past may be coarse, and the view at the end gets its last details after you arrive. That way it is there sooner.
    const [near, far] = ahead && this.open ? [0.4, 0.6] : [1, 1]
    map.tiles.setResolution(eye, w * near, h * near)
    if (this.open) this.open.views = [{ ...this.here, above: this.above }, ...(ahead ? [{ ...ahead, above: ahead.dist }] : [])]
    if (ahead) {
      const pitch = tiltFor(ahead.dist)
      if (this.scouted++ % 12 === 0) this.aheadFloor = map.heightAt(ahead) ?? this.aheadFloor
      this.seat(scout, ahead, seenFrom(ahead, this.aheadFloor + 1.7, ahead.dist, 0, pitch), new Quaternion().setFromEuler(new Euler(-pitch, 0, 0, 'YXZ')), projection)
      map.tiles.setResolution(scout, w * far, h * far)
    }
    map.tiles.errorFalloffDensity = 1 / ((ahead?.dist ?? this.dist) * 4 + 2500)
    map.update()
    const { downloading, parsing, queued } = (map.tiles as unknown as { stats: Record<string, number> }).stats
    this.busy = downloading + parsing + queued + (this.open?.building ?? 0) > 0 ? 40 : Math.max(0, this.busy - 1)
  }

  /** Before arriving: keeps fetching what will be in view. */
  warm(projection: Matrix4, clock: number, time: number, size: [number, number]) {
    this.size = size
    this.update(clock, 16, time)
    this.aim(projection)
  }
  /** The map that is ready to be seen, and the one that is being made ready. */
  private rehearsed: EarthMap | null = null
  private rehearsing: EarthMap | null = null
  /**
   * Without this, the picture would stand still for most of a second when the map comes into view, while its shaders are made and all of its pictures go to the graphics card.
   * The shaders are made in the background instead, for drawing it see-through and for drawing it on the screen, and then a few pieces at a time are drawn where nobody sees them.
   */
  private async rehearse(map: EarthMap) {
    if (this.rehearsing === map) return
    this.rehearsing = map
    const { renderer, eye } = this, { children } = map.tiles.group
    const shaders = (on: WebGLRenderTarget | null) => { renderer.setRenderTarget(on); const made = renderer.compileAsync(map.scene, eye); renderer.setRenderTarget(null); return made }
    await Promise.all([shaders(this.sheer()), shaders(null)])
    for (const pieces = new Set(children); pieces.size && map === this.map; await new Promise(requestAnimationFrame)) {
      const some = new Set([...pieces].slice(0, 3)), hidden = children.filter((c) => c.visible && !some.has(c))
      for (const piece of some) pieces.delete(piece)
      for (const piece of hidden) piece.visible = false
      renderer.setRenderTarget(this.sheer())
      renderer.render(map.scene, eye)
      renderer.setRenderTarget(null)
      for (const piece of hidden) piece.visible = true
    }
    this.rehearsed = map
  }

  /** What the map is drawn on while it is see-through. */
  private sheer() {
    const full = this.renderer.getDrawingBufferSize(new Vector2())
    if (this.target?.width !== full.x || this.target.height !== full.y) { this.target?.dispose(); this.target = new WebGLRenderTarget(full.x, full.y, { samples: this.sharp ? 4 : 0, minFilter: LinearFilter, magFilter: LinearFilter, colorSpace: SRGBColorSpace }) }
    return this.target
  }
  /** Draws the map, see-through while it arrives. */
  private lay(scene: Scene, share: number) {
    const { renderer } = this
    if (share >= 0.999) { renderer.clearDepth(); renderer.render(scene, this.eye); return }
    const a = renderer.getClearAlpha()
    const target = this.sheer()
    renderer.setRenderTarget(target)
    renderer.setClearAlpha(0)
    renderer.clear()
    renderer.render(scene, this.eye)
    renderer.setRenderTarget(null)
    renderer.setClearAlpha(a)
    this.sheet.material.uniforms.uPicture.value = target.texture
    this.sheet.material.uniforms.uShow.value = share
    renderer.render(this.sheetScene, this.eye)
  }

  private before = 0
  draw(sun: Vec, _lamp: Vec | null, projection: Matrix4) {
    const { renderer } = this, now = performance.now(), dt = Math.min(60, now - this.before), s = new Vector3(...sun).normalize()
    this.before = now
    this.aim(projection)
    const { map } = this
    this.waited += dt
    if (map && map.tiles.visibleTiles.size && (this.shown > 0 || this.clear > 0.45 || this.waited > 6000 || this.above < HANDOVER * 0.35)) {
      if (this.rehearsed === map || this.waited > 9000) this.shown = Math.min(1, this.shown + (this.calm ? 1 : dt / 700))
      else this.rehearse(map).catch(() => { this.rehearsed = map })
    }
    this.hidesGlobe = this.shown === 1

    const day = smooth(-0.21, 0.2, s.y) ** 1.6, thick = Math.exp(-this.above / 8500), dusk = 1 - smooth(0.02, 0.35, s.y)
    const u = this.sky.material.uniforms, { east, up, south } = axesOf(this.at)
    map?.shine({
      up: new Vector3(...up), sun: new Vector3(...([0, 1, 2].map((i) => east[i] * s.x + up[i] * s.y + south[i] * s.z) as V3)),
      // At night a street would be black, so some light stays on.
      direct: smooth(-0.02, 0.12, s.y), dusk, dark: 1 - smooth(-0.1, 0.06, s.y), bright: 0.2 + 0.8 * day,
    })
    // Haze takes on the colour of the sky at the horizon.
    const horizon = horizonFrom(this.above), hue = [0.56 + dusk * 0.12, 0.70 - dusk * 0.1, 0.88 - dusk * 0.2].map((c) => 1 - Math.exp(-c * (0.0025 + day) * 1.15))
    this.fog.color.setRGB(hue[0], hue[1], hue[2])
    this.fog.density = 1.4 / horizon
    ;(u.uSun.value as Vector3).copy(s)
    u.uDay.value = day
    u.uThick.value = thick
    this.camera.projectionMatrix.copy(projection)
    this.camera.projectionMatrixInverse.copy(projection).invert()
    this.camera.updateMatrixWorld()
    ;(u.uUnproject.value as Matrix4).copy(this.camera.matrixWorld).multiply(this.camera.projectionMatrixInverse)
    this.veil = 1 - 0.97 * day * smooth(0.1, 0.7, thick) * this.shown

    renderer.autoClear = false
    if (thick > 0.002 && this.shown > 0.5) renderer.render(this.skyScene, this.camera)
    if (map && this.shown > 0) this.lay(map.scene, this.shown)
    renderer.autoClear = true
  }

  /** Names of towns and quarters, where they are on the screen. */
  placeMarks(width: number, height: number): Mark[] {
    this.size = [width, height]
    this.names = []
    const p = new Vector3()
    if (this.kind === 'drawn') for (const n of this.open!.guide.names) {
      p.set(n.position.x, n.position.y, n.position.z)
      const far = p.distanceTo(this.eye.position)
      p.project(this.eye)
      this.names.push({ name: String(n.properties['name:en'] ?? n.properties['name:latin'] ?? n.properties.name ?? ''), kind: String(n.properties.class ?? ''), x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height, show: this.shown > 0.6 && p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 && far > 80 })
    }
    return []
  }
  /** Whether names are drawn on the map. */
  label(on: boolean) { this.open?.label(on) }

  /** Leaving keeps the map, because asking for it again is slow and counts towards a share. */
  dispose() { this.active = false; this.expect(null); this.shown = 0; this.hidesGlobe = false; this.names = [] }
  end() { this.open?.dispose(); this.photo?.dispose(); this.target?.dispose() }
}
