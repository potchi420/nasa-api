import {
  Box2, BufferAttribute, Color, CustomBlending, DataArrayTexture, DataTexture, DirectionalLight, DynamicDrawUsage, Euler, FloatType, Group, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, RedFormat, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, SrcAlphaFactor, SRGBColorSpace,
  Texture, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4, WebGLArrayRenderTarget, type Object3D, type WebGLRenderer,
} from 'three'
import { add, dot, latLon, scale, type Axes, type Vec } from '../space/ephemeris'
import { gltf } from '../space/globes'
import { GRID, Layers, LEVELS, MASK, PIXELS, POSTS, SIZE, SPAN, type Plan } from './layers'
import { CELLS, choose } from './patches'
import { LOOKS, mixed, tinted, type Look, type Rocky } from './looks'
import { gritTexture, Rocks } from './scenery'
import { GROUND_FRAGMENT, GROUND_VERTEX, RELIEF_FRAGMENT, RELIEF_VERTEX, SKY_FRAGMENT, SKY_VERTEX } from './shaders'
import { frameAt, metresTo, solOf, standing, stopAt, type LandingSite } from './sites'
import { venera } from './venera'

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const smooth = (lo: number, hi: number, x: number) => { const t = clamp((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t) }
const wrap = (n: number, by: number) => ((n % by) + by) % by
const CLOSEST = 3.2
const HIGHEST = 45_000
/** Half the height of the view, as a tangent: wider on the ground than in space. */
export const GROUND_LENS = 0.5

type Pose = { dist: number; yaw: number; pitch: number }
interface Ride { up: boolean; start: number; duration: number; from: Pose; to: Pose; then?: () => void }
export interface Mark { name: string; x: number; y: number; show: boolean }

/** How steeply to look down from each height on the way: straight down at first, along the ground at the end. */
export function tiltAt(dist: number, last: number): number {
  const f = smooth(Math.log(last), Math.log(120_000), Math.log(Math.max(last, dist)))
  return f
}

/** Real ground to stand on: its own little world in metres, drawn over the globe. */
export class Ground {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(40, 1, 0.05, 1e6)
  readonly layers: Layers
  /** Metres above the zero point, and above the ground right below. */
  height = 0
  above = 1e9
  /** How much of the stars the daylight leaves, from 0 to 1. */
  veil = 1
  hidesGlobe = false
  /** Under clouds that never open, nothing in the sky can be seen. */
  get closed() { return this.world.kind === 2 && this.above < 70_000 }
  lens = 0
  marks: Mark[] = []
  ready: Promise<void>
  onUp: (() => void) | null = null

  private eye: Vec = [0, 0, 0]
  private target = [0, 0]
  private want = [0, 0]
  private rest = 1.2
  /** How far off to stand, so that all of it fits on the screen. */
  private stand = 9
  private dist: number
  private goal = 13
  private yaw = 0
  private pitch = Math.PI / 2
  private spin = [0, 0]
  private ride: Ride | null = null
  private stage = new Group()
  private craft = new Group()
  private parts: Object3D[] = []
  private extra = new Map<string, Object3D>()
  private rocks: Rocks
  private base: [number, number] = [0, 0]
  private place = ''
  private light = new DirectionalLight('#fff', 3)
  private fill = new HemisphereLight('#fff', '#888', 1)
  private terrain: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private sky: Mesh<PlaneGeometry, ShaderMaterial>
  private patches = new Float32Array(900 * 3)
  private colour: DataArrayTexture
  private heights: DataArrayTexture
  private mask: DataArrayTexture
  private relief = new WebGLArrayRenderTarget(GRID, GRID, LEVELS, { depthBuffer: false })
  private maker: Mesh<PlaneGeometry, ShaderMaterial>
  private makerScene = new Scene()
  private stale = new Set<number>([0, 1, 2, 3, 4])
  private shone = new Vector3()
  private pixels: number
  private uniforms: Record<string, { value: unknown }>
  private sunlit = 1
  private gain = 1
  private bright = 0.3
  private counted = 0
  private nearby = false
  private touched = true
  readonly world: Look

  constructor(private renderer: WebGLRenderer, readonly site: LandingSite, readonly plan: Plan, sharp: boolean, private calm: boolean) {
    this.pixels = sharp ? PIXELS : PIXELS / 2
    this.layers = new Layers(plan, `/ground/${site.id}`, this.pixels)
    const look = this.world = LOOKS[site.body as Rocky]
    const layered = (data: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer> | null, n: number) => new DataArrayTexture(data as never, n, n, LEVELS)
    this.colour = layered(null, this.pixels * SPAN)
    this.colour.source.dataReady = false
    this.colour.format = RGBAFormat
    this.colour.colorSpace = SRGBColorSpace
    this.colour.wrapS = this.colour.wrapT = RepeatWrapping
    this.colour.magFilter = LinearFilter
    this.colour.minFilter = LinearMipmapLinearFilter
    this.colour.generateMipmaps = true
    this.colour.mipmapsAutoUpdate = false
    this.colour.anisotropy = sharp ? 8 : 4
    this.heights = layered(this.layers.heights as Float32Array<ArrayBuffer>, GRID)
    this.heights.format = RedFormat
    this.heights.type = FloatType
    this.heights.minFilter = this.heights.magFilter = NearestFilter
    this.mask = layered(this.layers.mask as Uint8Array<ArrayBuffer>, MASK)
    this.mask.format = RedFormat
    this.mask.minFilter = this.mask.magFilter = LinearFilter
    this.mask.unpackAlignment = 1
    for (const t of [this.colour, this.heights, this.mask]) t.needsUpdate = true
    const lined = this.relief.texture
    lined.wrapS = lined.wrapT = RepeatWrapping
    lined.minFilter = lined.magFilter = LinearFilter
    lined.generateMipmaps = false

    const shared = {
      uHeights: { value: this.heights }, uMask: { value: this.mask }, uGrid: { value: SIZE.map(() => new Vector4()) }, uInv: { value: SIZE.map((s) => 1 / (s * SPAN)) },
      uSun: { value: new Vector3(0, 1, 0) }, uKey: { value: new Vector3(0, 1, 0) }, uAir: { value: new Color(0.80, 0.60, 0.42) }, uTint: { value: new Color(...site.tint) }, uKind: { value: look.kind }, uCloud: { value: 0 }, uDay: { value: 1 }, uLow: { value: 0 }, uGain: { value: 1 }, uRound: { value: look.radius },
    }
    this.uniforms = {
      ...shared, uColour: { value: this.colour }, uRelief: { value: lined }, uDetail: { value: gritTexture(look.kind) }, uNear: { value: new Vector4() }, uGrit: { value: 1 }, uShow: { value: 0 }, uEdge: { value: 1 }, uEyeY: { value: 0 }, uAbove: { value: 0 }, uMiddle: { value: new Vector2() }, logDepthBufFC: { value: 2 / Math.log2(this.camera.far + 1) },
    }
    const geometry = new InstancedBufferGeometry(), points: number[] = [], index: number[] = [], w = CELLS + 1
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) points.push(x, y, 0)
    for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) { const a = y * w + x; index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1) }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
    geometry.setAttribute('aPatch', new InstancedBufferAttribute(this.patches, 3).setUsage(DynamicDrawUsage))
    geometry.setIndex(index)
    this.terrain = new Mesh(geometry, new ShaderMaterial({ vertexShader: GROUND_VERTEX, fragmentShader: GROUND_FRAGMENT, uniforms: Object.assign(UniformsUtils.clone(UniformsLib.lights), this.uniforms), lights: true, blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor }))
    this.terrain.frustumCulled = false
    this.terrain.receiveShadow = true
    this.terrain.renderOrder = -1
    // Neither is marked as see-through, because those are drawn after everything solid, and these have to come first.
    this.sky = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { ...shared, uUnproject: { value: new Matrix4() }, uThick: { value: 0 } },
    }))
    this.sky.frustumCulled = false
    this.sky.renderOrder = -2
    this.sky.visible = look.kind > 0
    this.maker = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: RELIEF_VERTEX, fragmentShader: RELIEF_FRAGMENT, depthTest: false, depthWrite: false, uniforms: { ...shared, uLevel: { value: 0 }, uWindow: { value: new Vector4() }, uSpacing: { value: 2 } } }))
    this.maker.frustumCulled = false
    this.makerScene.add(this.maker)

    this.light.castShadow = true
    this.light.shadow.mapSize.setScalar(sharp ? 2048 : 1024)
    const c = this.light.shadow.camera
    c.left = c.bottom = -16; c.right = c.top = 16; c.near = 1; c.far = 160
    this.light.shadow.bias = -0.0006
    this.light.shadow.normalBias = 0.02
    this.rocks = new Rocks(look.rocks, site.id.length * 977 + (site.landed ?? 0) % 1000, !sharp)
    this.scene.add(this.terrain, this.sky, this.stage, this.light, this.light.target, this.fill)
    this.stage.add(this.craft, ...this.rocks.meshes)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    this.dist = look.handover
    this.ready = this.load()
  }

  // ---- What stands there ----

  private model(file: string): Promise<Group> {
    return new Promise((done, fail) => gltf.load(`/models/${file}.glb`, (g) => {
      g.scene.traverse((o) => { o.castShadow = o.receiveShadow = true })
      done(g.scene)
    }, undefined, fail))
  }

  private async load() {
    const { craft } = this.site, crewed = craft === 'lunar-module', mars = !crewed
    if (!craft) return void await this.renderer.compileAsync(this.scene, this.camera)
    if (craft === 'venera') { this.craft.add(venera()); this.place = ''; this.touched = true; return void await this.renderer.compileAsync(this.scene, this.camera) }
    const names = mars ? [craft, ...(this.site.id === 'jezero' ? ['ingenuity'] : [])] : ['lunar-module', 'astronaut']
    const [first, second] = await Promise.all(names.map((n) => this.model(n).catch(() => null)))
    if (this.gone) return
    if (first) {
      if (!mars) {
        first.scale.setScalar(1.39)
        first.updateMatrixWorld(true)
        // The top half left with the crew.
        first.traverse((o) => { if (o instanceof Mesh) { o.geometry.computeBoundingBox(); const y = o.geometry.boundingBox!.getCenter(new Vector3()).applyMatrix4(o.matrixWorld).y; if (y > 2.4 * 1.39) this.parts.push(o) } })
      }
      this.craft.add(first)
    }
    if (second) {
      if (!mars) { second.scale.setScalar(0.0254); second.rotation.y = 2.5 }
      this.extra.set(names[1], second)
      this.stage.add(second)
    }
    this.place = ''
    this.touched = true
    await this.renderer.compileAsync(this.scene, this.camera)
  }

  private route(time: number) { return this.plan.route ? stopAt(this.plan.route, solOf(this.site, time)) : null }
  /** Where the thing you came for stands, in metres. */
  spot(time: number): [number, number] { const r = this.route(time); return r ? [r.stop[1], r.stop[2]] : this.site.stands ?? [0, 0] }

  /** Puts everything where it was at this time. */
  private set(time: number) {
    const r = this.route(time), [x, z] = this.spot(time), here = standing(this.site, time)
    const key = `${x}_${z}_${here}`
    if (key !== this.place) {
      const moved = Math.hypot(x - this.want[0], z - this.want[1])
      // Go along when it drives off, unless you have wandered away yourself.
      if (this.place && !this.strayed) { if (moved > 3000) this.target = [x, z]; this.want = [x, z] }
      this.place = key
      this.base = [x, z]
      this.rocksOld = true
    }
    const y = (a: number, b: number) => this.layers.heightAt(a, b)
    this.craft.visible = here !== 'nothing'
    for (const p of this.parts) p.visible = here === 'all'
    this.craft.position.set(x - this.base[0], y(x, z), z - this.base[1])
    if (r) this.craft.quaternion.setFromEuler(new Euler(-r.stop[4] * Math.PI / 180, Math.PI - r.stop[3] * Math.PI / 180, r.stop[5] * Math.PI / 180, 'YXZ'))
    const heli = this.extra.get('ingenuity')
    if (heli) {
      // It rode under the rover until April 2021 and has stood still at its last landing place since January 2024.
      const at = this.heli(time)
      heli.visible = !!at
      if (at) heli.position.set(at[0] - this.base[0], y(...at), at[1] - this.base[1])
    }
    const man = this.extra.get('astronaut')
    if (man) { man.visible = here === 'all' && time > this.site.landed! + 3_600_000 * 2; man.position.set(x + 6.5 - this.base[0], y(x + 6.5, z + 7.5) + 0.95, z + 7.5 - this.base[1]) }
  }
  private strayed = false
  private rocksOld = true
  private heli(time: number): [number, number] | null {
    if (time < Date.UTC(2021, 3, 4)) return null
    if (time > Date.UTC(2024, 0, 18)) return metresTo(this.site, 18.49727, 77.32253)
    // While it still flew it is drawn waiting beside the rover.
    const [x, z] = this.spot(time)
    return [x + 9, z - 7]
  }

  // ---- Moving around ----

  /** Goes down from the handover height. `yaw` is which way the view is turned now. */
  descend(clock: number, yaw: number, time: number, sun: Vec, room: number) {
    const { craft, faces } = this.site, big = craft === 'lunar-module', open = !craft
    this.stand = (big ? 21 : open ? 7 : craft === 'venera' ? 7.5 : 8.5) / clamp(room, 0.45, 1)
    const [x, z] = this.spot(time)
    this.target = [x, z]; this.want = [x, z]
    this.strayed = false
    this.layers.aim(x, z)
    this.set(time)
    // End with the Sun to one side and a little behind, which is how photographers like it.
    const away = Math.atan2(sun[0], sun[2])
    let end = faces === undefined ? away + 0.95 : (-faces * Math.PI) / 180
    end -= Math.round((end - yaw) / (2 * Math.PI)) * 2 * Math.PI
    this.rest = big ? 2.6 : open ? 1.9 : 1.1
    const to = { dist: this.stand, yaw: end, pitch: open ? 0.06 : 0.15 }, from = { dist: this.dist, yaw, pitch: Math.PI / 2 }
    this.goal = to.dist
    if (this.calm) { this.dist = to.dist; this.yaw = to.yaw; this.pitch = to.pitch; return }
    this.ride = { up: false, start: clock, duration: 13_000, from, to }
  }
  ascend(clock: number, yaw: number, then: () => void, duration = 6500) {
    if (this.ride?.up) return
    if (this.calm) return then()
    this.ride = { up: true, start: clock, duration, from: { dist: this.dist, yaw: this.yaw, pitch: this.pitch }, to: { dist: this.world.handover, yaw: yaw - Math.round((yaw - this.yaw) / (2 * Math.PI)) * 2 * Math.PI, pitch: Math.PI / 2 }, then }
  }
  get riding() { return this.ride !== null }
  drag(dx: number, dy: number, held: boolean, _turn = false) {
    if (this.ride) return
    this.yaw -= dx * 0.0042
    this.pitch = clamp(this.pitch + dy * 0.0036, -0.75, 1.5)
    this.spin = held ? [-dx * 0.0025, dy * 0.0021] : [0, 0]
    this.touched = true
  }
  halt() { this.spin = [0, 0] }
  zoom(factor: number, _at?: [number, number]) {
    if (this.ride) return
    if (factor > 1 && this.goal * factor > HIGHEST) return this.onUp?.()
    this.goal = clamp(this.goal * factor, CLOSEST, HIGHEST)
    // Going up in hilly country, look down a little more, or a hill behind you gets in the way.
    if (factor > 1 && !this.site.craft) this.pitch = Math.max(this.pitch, 0.55 * smooth(Math.log(12), Math.log(1500), Math.log(this.goal)))
    this.touched = true
  }
  /** Steps along the ground, ahead and to the right, in shares of how far away you are. */
  walk(ahead: number, right: number) {
    if (this.ride) return
    const step = clamp(this.goal * 0.25, 1.5, 2500), s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    this.go(this.want[0] - (s * ahead - c * right) * step, this.want[1] - (c * ahead + s * right) * step)
  }
  go(x: number, z: number) {
    const [cx, cz] = this.spot(this.time), far = Math.hypot(x - cx, z - cz), most = this.plan.route ? 60_000 : 40_000
    if (far > most) return
    this.want = [x, z]
    this.strayed = far > 4
    this.touched = true
  }
  /** Back to the thing you came for. */
  home() { this.want = [...this.spot(this.time)]; this.strayed = false; this.goal = this.stand; this.pitch = Math.max(this.pitch, this.site.craft ? 0.15 : 0.06); this.touched = true }
  get away() { return this.strayed }
  /** Turns to look at something in the sky, given its direction here. */
  lookAt(v: Vec) {
    const height = Math.asin(clamp(v[1], -1, 1))
    this.look = { yaw: Math.atan2(-v[0], -v[2]), pitch: clamp(-height + 0.12, -1.35, 1.2) }
    this.touched = true
  }
  private look: { yaw: number; pitch: number } | null = null
  /** A click on the ground goes there. */
  tap(x: number, y: number) {
    if (this.ride) return
    const v = new Vector3(x, y, 0.5).unproject(this.camera).normalize()
    if (v.y > -0.004) return
    let t = 1
    for (let i = 0; i < 260 && t < 60_000; i++) {
      const gap = this.eye[1] + v.y * t - this.layers.heightAt(this.eye[0] + v.x * t, this.eye[2] + v.z * t)
      if (gap < 0.05) break
      t += Math.max(0.15, gap * 0.6)
    }
    if (t < 60_000) this.go(this.eye[0] + v.x * t, this.eye[2] + v.z * t)
  }

  get lively() { return this.ride !== null || this.touched || !this.layers.settled(0) || this.stale.size > 0 || Math.abs(this.goal / this.dist - 1) > 1e-3 || Math.hypot(this.want[0] - this.target[0], this.want[1] - this.target[1]) > 0.02 || Math.abs(this.spin[0]) + Math.abs(this.spin[1]) > 1e-5 || this.look !== null }

  private time = 0
  /** Works out where you are and where you look. The engine asks for the answer in the world's directions with `pose`. */
  update(clock: number, dt: number, time: number) {
    this.time = time
    this.touched = false
    const slide = Math.min(1, dt * 0.0045), [wx, wz] = this.want
    const gap = Math.hypot(wx - this.target[0], wz - this.target[1])
    if (gap > 0.01) { this.target[0] += (wx - this.target[0]) * slide; this.target[1] += (wz - this.target[1]) * slide } else this.target = [wx, wz]
    const r = this.ride
    if (r) {
      const f = clamp((clock - r.start) / r.duration, 0, 1), s = r.up ? f * f * (3 - 2 * f) : 1 - (1 - f) ** 2.1 * (1 + 1.1 * f)
      const a = Math.log(r.from.dist), b = Math.log(r.to.dist)
      this.dist = Math.exp(a + (b - a) * s)
      const low = r.up ? r.from : r.to, t = tiltAt(this.dist, Math.max(low.dist, 6))
      this.pitch = low.pitch + (Math.PI / 2 - low.pitch) * t ** 1.5
      this.yaw = r.from.yaw + (r.to.yaw - r.from.yaw) * smooth(0, 1, s)
      this.goal = this.dist
      if (f === 1) { this.ride = null; if (r.up) r.then?.(); else { this.dist = this.goal = r.to.dist; this.pitch = r.to.pitch; this.yaw = r.to.yaw } }
    } else {
      this.dist *= (this.goal / this.dist) ** Math.min(1, dt * 0.009)
      this.yaw += this.spin[0]
      this.pitch = clamp(this.pitch + this.spin[1], -1.35, 1.5)
      const keep = 0.92 ** (dt / 16)
      this.spin = [this.spin[0] * keep, this.spin[1] * keep]
      if (this.look) {
        let turn = this.look.yaw - this.yaw
        turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI
        this.yaw += turn * slide
        this.pitch += (this.look.pitch - this.pitch) * slide
        if (Math.abs(turn) + Math.abs(this.look.pitch - this.pitch) < 0.002) this.look = null
      }
    }
    this.layers.aim(this.target[0], this.target[1])
    this.set(time)
    const [x, z] = this.target, c = Math.cos(this.pitch)
    const up = this.layers.heightAt(x, z) + this.rest
    const ex = x + Math.sin(this.yaw) * c * this.dist, ez = z + Math.cos(this.yaw) * c * this.dist
    const floor = this.layers.heightAt(ex, ez), clear = Math.max(0.9, Math.min(3, this.dist * 0.12))
    this.eye = [ex, Math.max(up + Math.sin(this.pitch) * this.dist, floor + clear), ez]
    this.height = this.eye[1]
    this.above = this.eye[1] - floor
    this.camera.quaternion.setFromEuler(new Euler(-this.pitch, this.yaw, 0, 'YXZ'))
    const low = 1 - smooth(Math.log(3000), Math.log(120_000), Math.log(Math.max(1, this.above)))
    this.lens = low
  }

  /** East, up and south under the eye, in the world's directions, and the eye's place from the middle of the globe, in km. */
  pose(): { east: Vec; up: Vec; south: Vec; at: Vec } {
    const f = frameAt(this.site, this.time), r = this.world.radius, [x, y, z] = this.eye, far = Math.hypot(x, z)
    const out = far > 1e-6 ? add(scale(f.east, x / far), scale(f.south, z / far)) : f.east, a = far / r, s = Math.sin(a), c = Math.cos(a)
    const up = add(scale(f.up, c), scale(out, s))
    // The other two lean along with it.
    const lean = (v: Vec): Vec => { const k = dot(v, out); return add(v, add(scale(out, k * (c - 1)), scale(f.up, -k * s))) }
    return { up, east: lean(f.east), south: lean(f.south), at: scale(up, (r + this.plan.elevation + y) / 1000) }
  }
  /** Where the eye is on the globe. */
  whereabouts(axes: Axes) { return latLon(axes, this.pose().up) }

  // ---- Drawing ----

  private upload() {
    // A few pictures at a time, or the view would stutter.
    const some = this.layers.arrivals.splice(0, this.dist > 40_000 ? 4 : 2)
    for (const [n, { level, i, j, picture }] of some.entries()) {
      const t = new Texture(picture), p = this.pixels
      if (level >= 3 || level === 1) this.weigh(picture, level === 1)
      t.generateMipmaps = false
      this.colour.mipmapsAutoUpdate = n === some.length - 1
      this.renderer.copyTextureToTexture(t, this.colour, new Box2(new Vector2(0, 0), new Vector2(p, p)), new Vector3(wrap(i, SPAN) * p, wrap(j, SPAN) * p, level))
      picture.close()
      this.layers.show(level, i, j, level === LEVELS - 1 || this.dist > 200_000 || this.calm ? 1 : 0)
      for (let k = 0; k <= level; k++) this.stale.add(k)
    }
    if (this.layers.fresh.size) {
      for (const k of this.layers.fresh) this.heights.addLayerUpdate(k)
      this.layers.fresh.clear()
      this.heights.needsUpdate = true
    }
  }
  /** Keeps track of how bright the ground is on average, for the exposure. */
  private weigh(picture: ImageBitmap, near: boolean) {
    // What lies around you counts, and the wide view only until that is here.
    if (near !== this.nearby) { if (!near) return; this.nearby = true; this.counted = 0 }
    const c = new OffscreenCanvas(1, 1), x = c.getContext('2d')!
    x.imageSmoothingQuality = 'high'
    x.drawImage(picture, 0, 0, 1, 1)
    const [r, g, b] = x.getImageData(0, 0, 1, 1).data, l = ((0.3 * r + 0.6 * g + 0.1 * b) / 255) ** 2.2
    this.bright = (this.bright * this.counted + l) / ++this.counted
  }

  private makeRelief(sun: Vector3) {
    if (sun.distanceTo(this.shone) > 0.0022) { this.shone.copy(sun); for (let k = 0; k < LEVELS; k++) this.stale.add(k) }
    // Largest first, one or two each frame.
    const next = [...this.stale].sort((a, b) => b - a).slice(0, this.above > 50_000 ? 2 : 1)
    if (!next.length) return
    const u = this.maker.material.uniforms
    for (const k of next) {
      this.stale.delete(k)
      const [i, j] = this.layers.from[k], first = [wrap(i, SPAN) * POSTS, wrap(j, SPAN) * POSTS]
      u.uLevel.value = k
      u.uSpacing.value = SIZE[k] / POSTS
      u.uWindow.value.set(i * SIZE[k] - this.eye[0], j * SIZE[k] - this.eye[2], first[0], first[1])
      this.renderer.setRenderTarget(this.relief, k)
      this.renderer.render(this.makerScene, this.camera)
    }
    this.renderer.setRenderTarget(null)
  }

  /** `sun` and `lamp` are directions here. The lamp is what shines at night: the Earth on the Moon, and the Moon on Earth. */
  draw(sun: Vec, lamp: Vec | null, projection: Matrix4) {
    const look = this.world, { kind } = look, airy = kind > 0, u = this.uniforms, [ex, ey, ez] = this.eye, s = new Vector3(...sun).normalize(), e = new Vector3(...(lamp ?? [0, -1, 0])).normalize()
    this.upload()
    if (this.layers.fade(16)) for (const k of [0, 1]) this.stale.add(k)
    if (this.layers.maskFresh) { this.mask.needsUpdate = true; this.layers.maskFresh = false }
    for (let k = 0; k < LEVELS; k++) {
      const w = SIZE[k] * SPAN, [i, j] = this.layers.from[k];
      (u.uGrid.value as Vector4[])[k].set(wrap(ex, w) / w, wrap(ez, w) / w, (ex - i * SIZE[k]) / w, (ez - j * SIZE[k]) / w)
    }
    this.camera.projectionMatrix.copy(projection)
    this.camera.projectionMatrixInverse.copy(projection).invert()
    this.camera.updateMatrixWorld()

    // Light. At night the Moon's near side still has the Earth, and the Earth has the Moon.
    const night = s.y < (kind === 3 ? -0.09 : -0.004), key = night && e.y > 0.02 ? e : s
    this.sunlit += ((night ? (key === e ? 1 : 0) : this.shadedAt(s) ? 0 : 1) - this.sunlit) * 0.12
    const day = kind === 2 ? smooth(-0.12, 0.5, s.y) : kind === 3 ? smooth(-0.21, 0.2, s.y) ** 1.6 : airy ? smooth(-0.2, 0.22, s.y) : 1, low = 1 - smooth(0.02, 0.4, s.y);
    (u.uSun.value as Vector3).copy(s);
    (u.uKey.value as Vector3).copy(key)
    u.uDay.value = day
    u.uLow.value = night && (airy || key !== e) ? 1 : 0
    // The way a camera would set itself: darker ground and a lower Sun get a longer exposure.
    const irradiance = kind === 2 ? 0.75 : airy ? 0.34 + 0.8 * Math.max(0.12, s.y) : 0.22 + 0.62 * Math.max(0.05, key.y)
    const wantGain = ((night && key === e ? look.target * 0.84 : look.target) / clamp(kind === 2 ? 0.2 : this.bright, 0.02, 0.9) / irradiance)
    this.gain += (clamp(wantGain, 0.5, look.most) - this.gain) * (this.above > 100_000 ? 1 : 0.05)
    u.uGain.value = this.gain
    u.uEyeY.value = ey
    u.uAbove.value = Math.max(0, this.above)
    u.uGrit.value = 1 - smooth(60, 160, this.above)
    ;(u.uNear.value as Vector4).set(wrap(ex, 3.7) / 3.7, wrap(ez, 3.7) / 3.7, wrap(ez, 17) / 17, wrap(ex, 17) / 17)
    u.uShow.value = 1 - smooth(look.handover * 0.35, look.handover * 0.8, this.above)
    this.hidesGlobe = Math.sqrt(2 * look.radius * Math.max(0, this.above)) < 95_000 && this.layers.settled(3)
    u.uEdge.value = this.hidesGlobe ? 0 : 1
    const [i4, j4] = this.layers.from[4];
    (u.uMiddle.value as Vector2).set((i4 + 2) * SIZE[4] - ex, (j4 + 2) * SIZE[4] - ez)
    const thick = airy ? Math.exp(-Math.max(0, this.above) / look.air) : 0
    // The clouds of Venus lie between 48 and 70 km up and never open.
    const cloud = kind === 2 ? smooth(44_000, 53_000, this.above) * (1 - smooth(68_000, 100_000, this.above)) : 0
    u.uCloud.value = cloud
    this.veil = 1 - (kind === 2 ? Math.max(1 - smooth(60_000, 100_000, this.above), cloud) : airy ? 0.97 * day * smooth(0.1, 0.7, thick) : night ? 0 : 0.86) * (kind === 2 ? 1 : 1 - smooth(20_000, 150_000, this.above))
    this.sky.visible = airy && (thick > 0.002 || cloud > 0)
    this.sky.material.uniforms.uThick.value = thick
    ;(this.sky.material.uniforms.uUnproject.value as Matrix4).copy(this.camera.matrixWorld).multiply(this.camera.projectionMatrixInverse)

    this.makeRelief(key)
    // Things.
    const near = this.above < 2500
    this.stage.visible = near
    this.stage.position.set(this.base[0] - ex, -ey, this.base[1] - ez)
    if (near) {
      const [tx, tz] = this.target, keep = [{ x: this.base[0], z: this.base[1], r: this.site.craft === 'lunar-module' ? 6 : this.site.craft ? (kind === 2 ? 1.5 : 2.6) : 0 }], heli = this.extra.get('ingenuity'), man = this.extra.get('astronaut')
      for (const o of [heli, man]) if (o?.visible) keep.push({ x: o.position.x + this.base[0], z: o.position.z + this.base[1], r: 1 })
      if (this.rocks.lay(tx, tz, this.base, keep, (a, b) => this.layers.heightAt(a, b), this.rocksOld || (this.stale.has(0) && !this.ride))) this.rocksOld = false
      this.light.target.position.set(tx - ex, this.layers.heightAt(tx, tz) - ey, tz - ez)
      this.light.position.copy(key).multiplyScalar(80).add(this.light.target.position)
    }
    const strength = this.sunlit * (night ? (key === e ? 0.75 : 0) : 1)
    tinted(this.light.color, mixed(look.sun.colour, look.sun.low, low))
    this.light.intensity = strength * look.sun.strength * (night && kind === 3 ? 0.02 : 1) * smooth(-0.01, 0.03, key.y)
    tinted(this.fill.color, look.sky.above)
    tinted(this.fill.groundColor, look.sky.below)
    this.fill.intensity = look.sky.strength * (airy ? (kind === 1 ? 0.05 : 0.02) + day : night ? 0.35 : 1)

    const v = new Vector3(), reach = new Vector3(), inv = new Matrix4().copy(projection), px = inv.elements[0], py = inv.elements[5], ox = inv.elements[8], oy = inv.elements[9], back = new Quaternion().copy(this.camera.quaternion).invert()
    const seen = (x: number, z: number, size: number) => {
      const half = size / 2, cx = x + half, cz = z + half, y = this.layers.heightAt(cx + ex, cz + ez, size > 4000 ? 3 : size > 500 ? 1 : 0) - ey - (cx * cx + cz * cz) / (2 * look.radius), ball = half * 1.42 + half * 0.6 + 8
      v.set(cx, y, cz).applyQuaternion(back)
      if (v.z > ball) return false
      // Outside of one of the four sides of the view?
      const w = Math.max(0.01, -v.z) + 0
      reach.set((px * v.x - ox * -v.z) , (py * v.y - oy * -v.z), 0)
      return Math.abs(reach.x) < w + ball * Math.hypot(px, 1 + Math.abs(ox)) && Math.abs(reach.y) < w + ball * Math.hypot(py, 1 + Math.abs(oy))
    }
    const n = choose(this.layers.from[4], [ex, ez], Math.max(0, this.above), seen, this.patches), at = this.terrain.geometry.getAttribute('aPatch') as InstancedBufferAttribute
    this.terrain.geometry.instanceCount = n
    at.clearUpdateRanges()
    at.addUpdateRange(0, n * 3)
    at.needsUpdate = true
    this.drawn = n
    this.terrain.visible = (u.uShow.value as number) > 0.002 && this.counted > 0

    const { renderer } = this
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.render(this.scene, this.camera)
    renderer.autoClear = true
  }
  drawn = 0

  /** Is the place you look at in the shade of a hill? */
  private shadedAt(s: Vector3): boolean {
    const [x, z] = this.target, h = this.layers.heightAt(x, z) + 1.5, flat = Math.max(1e-3, Math.hypot(s.x, s.z)), rise = s.y / flat
    for (let t = 12; t < 60_000; t *= 1.25) if (this.layers.heightAt(x + (s.x / flat) * t, z + (s.z / flat) * t, t > 400 ? 1 : 0) > h + t * rise + (t * t) / (2 * this.world.radius)) return true
    return false
  }

  /** Names of places, where they are on the screen. */
  placeMarks(width: number, height: number): Mark[] {
    const p = new Vector3(), r = this.world.radius, here = this.site.landmarks
    return here.map((m) => {
      const [x, z] = 'sol' in m ? stopAt(this.plan.route ?? [], m.sol).stop.slice(1, 3) : [m.x, m.z]
      const dx = x - this.eye[0], dz = z - this.eye[2], far = Math.hypot(dx, dz), y = this.layers.heightAt(x, z) - this.eye[1] - (far * far) / (2 * r)
      let show = far > 60 && far < 45_000 && this.above < 90_000
      for (let i = 1; show && i < 24; i++) { const t = i / 24, lift = Math.max(25, far * 0.012); if (this.layers.heightAt(this.eye[0] + dx * t, this.eye[2] + dz * t, 1) - (far * t) ** 2 / (2 * r) > this.eye[1] + (y + lift) * t) show = false }
      p.set(dx, y + Math.min(30, far * 0.01), dz).applyMatrix4(this.camera.matrixWorldInverse)
      if (p.z > 0) show = false
      p.applyMatrix4(this.camera.projectionMatrix)
      return { name: m.name, x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height, show: show && p.x > -0.98 && p.x < 0.9 && p.y > -0.95 && p.y < 0.9 }
    })
  }

  private gone = false
  dispose() {
    this.gone = true
    this.layers.dispose()
    this.rocks.dispose()
    this.relief.dispose()
    for (const t of [this.colour, this.heights, this.mask, this.uniforms.uDetail.value as DataTexture]) t.dispose()
    this.terrain.geometry.dispose()
    this.scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose() } })
    this.maker.material.dispose()
    this.light.dispose()
  }
}
