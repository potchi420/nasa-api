import {
  CustomBlending, Data3DTexture, DataTexture, Euler, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, RGFormat, Scene,
  ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import type { Vec } from '../space/ephemeris'
import { airAt, floorOf, heightAt, layerAt, type Air } from './air'
import type { Mark } from './ground'
import { cloudNoise } from './noise'
import { CLOUD_FRAGMENT, CLOUD_SHOW, SKY_VERTEX } from './shaders'
import { airOf, frameAt, type LandingSite } from './sites'

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const smooth = (lo: number, hi: number, x: number) => { const t = clamp((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t) }
const NOISE = 64
type Pose = { h: number; yaw: number; pitch: number }

let lumps: Promise<Uint8Array<ArrayBuffer> | null> | null = null

/** A planet without ground: you fall through its clouds instead. It answers to the same calls as the ground does. */
export class Fall {
  readonly camera = new PerspectiveCamera(40, 1, 0.05, 1e6)
  readonly plan: { route?: undefined } = {}
  /** Nothing has to be fetched, because the clouds are worked out here. */
  readonly layers = { aim() { /* No ground to aim at. */ }, settled: () => true }
  readonly air: Air
  /** Metres above the height where the pressure is 1 bar. */
  above: number
  veil = 1
  hidesGlobe = false
  /** Below the first clouds nothing in the sky can be seen. */
  get closed() { return this.above < this.start - this.air.decks[0].tall * 1300 }
  lens = 0
  falling = false
  ready: Promise<void>
  onUp: (() => void) | null = null
  drawn = 0

  private goal: number
  private readonly start: number
  readonly floor: number
  private yaw = 0
  private pitch = 0
  private spin = [0, 0]
  private look: { yaw: number; pitch: number } | null = null
  private ride: { up: boolean; start: number; duration: number; from: Pose; to: Pose; then?: () => void } | null = null
  /** Metres east and south of where you came in, for the clouds to pass by. */
  private at = [0, 0]
  private want = [0, 0]
  /** How many frames until the picture has settled. */
  private unsettled = 30
  private scene = new Scene()
  private view = new Scene()
  private quad: Mesh<PlaneGeometry, ShaderMaterial>
  private screen: Mesh<PlaneGeometry, ShaderMaterial>
  private targets: WebGLRenderTarget[] = []
  private noise: Data3DTexture | null = null
  private last = { matrix: new Matrix4(), eye: new Vector3(), h: 0, known: false }
  private time = 0
  private frame = 0
  private slow = 0
  private grain = 1

  constructor(private renderer: WebGLRenderer, readonly site: LandingSite, private sharp: boolean, private calm: boolean) {
    const air = this.air = airOf(site)!, tops = air.decks.map((d) => heightAt(air, d.bar) + d.tall * 1000)
    this.floor = floorOf(air)
    this.start = tops[0] + air.decks[0].tall * 1300
    this.above = this.goal = air.handover
    const levels = [this.start, heightAt(air, air.decks[0].bar), heightAt(air, air.decks[1].bar), heightAt(air, air.decks[2].bar), this.floor], v = (c: readonly number[]) => new Vector3(...c)
    this.quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: CLOUD_FRAGMENT, depthTest: false, depthWrite: false, defines: { STEPS: sharp ? 20 : 13 },
      uniforms: {
        uNoise: { value: null }, uUnproject: { value: new Matrix4() }, uBefore: { value: new Matrix4() }, uMoved: { value: new Vector3() }, uHistory: { value: null }, uKeep: { value: 0 }, uFrame: { value: 0 }, uSpread: { value: 0.001 }, uFar: { value: 6e4 },
        uH: { value: 0 }, uRound: { value: air.radius }, uAt: { value: new Vector2() }, uSun: { value: new Vector3(0, 1, 0) }, uDay: { value: 1 }, uFlash: { value: 0 }, uTall: { value: (8.314 * air.warm * 1000) / (air.pull * air.mole) },
        uUnder: { value: levels.slice(1, 4) }, uTop: { value: tops }, uCover: { value: air.decks.map((d) => d.cover) }, uWide: { value: air.decks.map((d) => d.wide * 1000) }, uThick: { value: air.decks.map((d) => d.thick) },
        uLit: { value: air.decks.map((d) => v(d.top)) }, uDim: { value: air.decks.map((d) => v(d.under)) }, uLevel: { value: levels }, uMurk: { value: air.murk.map(v) },
      },
    }))
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
    this.screen = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: CLOUD_SHOW, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { uPicture: { value: null }, uShow: { value: 0 }, uTexel: { value: new Vector2() } },
    }))
    this.screen.frustumCulled = false
    this.view.add(this.screen)
    this.ready = this.load()
  }

  private async load() {
    let gone = false
    const blank = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat)
    blank.needsUpdate = true
    const data = await (lumps ??= cloudNoise(NOISE, () => false))
    gone = this.gone
    if (!data || gone) return
    const t = this.noise = new Data3DTexture(data, NOISE, NOISE, NOISE)
    t.format = RGFormat
    t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
    t.magFilter = LinearFilter
    t.minFilter = LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.unpackAlignment = 1
    t.needsUpdate = true
    this.quad.material.uniforms.uNoise.value = t
    this.quad.material.uniforms.uHistory.value = blank
    this.screen.material.uniforms.uPicture.value = blank
    await Promise.all([this.renderer.compileAsync(this.scene, this.camera), this.renderer.compileAsync(this.view, this.camera)])
  }

  spot(): [number, number] { return [0, 0] }
  get riding() { return this.ride !== null }
  get lively() { return this.ride !== null || this.falling || this.unsettled > 0 }
  /** What surrounds you: pressure in bar, temperature in kelvin, and the clouds around or below you. */
  get around() { return { ...airAt(this.air, this.above), ...layerAt(this.air, this.above), end: this.above < this.floor + 400 } }

  topOf(d: Air['decks'][number]) { return heightAt(this.air, d.bar) + d.tall * 1000 }

  // ---- Moving around ----

  descend(clock: number, yaw: number, _time: number, sun: Vec, _room: number) {
    // The Sun off to one side lights the clouds best.
    let end = Math.atan2(sun[0], sun[2]) + 2.2
    end -= Math.round((end - yaw) / (2 * Math.PI)) * 2 * Math.PI
    const to = { h: this.start, yaw: end, pitch: 0.14 }
    this.goal = to.h
    this.unsettled = 40
    if (this.calm) { this.above = to.h; this.yaw = to.yaw; this.pitch = to.pitch; return }
    this.ride = { up: false, start: clock, duration: 12_000, from: { h: this.above, yaw, pitch: Math.PI / 2 }, to }
  }
  ascend(clock: number, yaw: number, then: () => void, duration = 6500) {
    if (this.ride?.up) return
    this.falling = false
    if (this.calm) return then()
    this.ride = { up: true, start: clock, duration, from: { h: this.above, yaw: this.yaw, pitch: this.pitch }, to: { h: this.air.handover, yaw: yaw - Math.round((yaw - this.yaw) / (2 * Math.PI)) * 2 * Math.PI, pitch: Math.PI / 2 }, then }
  }
  drag(dx: number, dy: number, held: boolean, _turn = false) {
    if (this.ride) return
    this.yaw -= dx * 0.0042
    this.pitch = clamp(this.pitch + dy * 0.0036, -1.4, 1.5)
    this.spin = held ? [-dx * 0.0025, dy * 0.0021] : [0, 0]
    this.look = null
    this.unsettled = 30
  }
  halt() { this.spin = [0, 0] }
  /** Scrolling out goes up and scrolling in goes down. */
  zoom(factor: number, _at?: [number, number]) {
    if (this.ride) return
    const next = this.goal + Math.log(factor) * (this.start - this.floor) * 0.22
    if (next > this.start * 1.6 + 60_000) return this.onUp?.()
    this.goal = clamp(next, this.floor, Infinity)
    this.unsettled = 40
  }
  walk(ahead: number, right: number) {
    if (this.ride) return
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    this.want = [this.want[0] - (s * ahead - c * right) * 1500, this.want[1] - (c * ahead + s * right) * 1500]
    this.unsettled = 40
  }
  tap() { /* There is nothing to stand on. */ }
  home() { this.goal = this.start; this.unsettled = 40 }
  /** Deep enough that going back up is worth a button. */
  get away() { return this.goal < this.start - 20_000 }
  lookAt(v: Vec) { this.look = { yaw: Math.atan2(-v[0], -v[2]), pitch: clamp(-Math.asin(clamp(v[1], -1, 1)) + 0.05, -1.35, 1.2) }; this.unsettled = 60 }
  fall(on: boolean) { this.falling = on; if (!on) this.goal = this.above; this.unsettled = 40 }

  update(clock: number, dt: number, time: number) {
    this.time = time
    this.unsettled = Math.max(0, this.unsettled - 1)
    const r = this.ride, slide = Math.min(1, dt * 0.0045)
    if (r) {
      const f = clamp((clock - r.start) / r.duration, 0, 1), s = r.up ? f * f * (3 - 2 * f) : 1 - (1 - f) ** 2.1 * (1 + 1.1 * f), low = r.up ? r.from : r.to, rest = 12_000
      // Even steps in how far off the clouds are look like even speed.
      const a = Math.log(Math.max(rest, r.from.h - low.h + rest)), b = Math.log(Math.max(rest, r.to.h - low.h + rest)), gap = Math.exp(a + (b - a) * s)
      this.above = low.h + gap - rest
      this.pitch = low.pitch + (Math.PI / 2 - low.pitch) * smooth(Math.log(rest * 1.2), Math.log(900_000), Math.log(gap)) ** 1.4
      this.yaw = r.from.yaw + (r.to.yaw - r.from.yaw) * smooth(0, 1, s)
      this.goal = this.above
      this.unsettled = 40
      if (f === 1) { this.ride = null; if (r.up) r.then?.(); else { this.above = this.goal = r.to.h; this.falling = true } }
    } else {
      if (this.falling) {
        // About four minutes to the end, whatever the planet.
        this.goal -= ((this.start - this.floor) / 240_000) * Math.min(dt, 100)
        if (this.goal <= this.floor) { this.goal = this.floor; this.falling = false; this.unsettled = 40 }
      }
      this.above += (this.goal - this.above) * Math.min(1, dt * 0.005)
      if (Math.abs(this.goal - this.above) > 5) this.unsettled = Math.max(this.unsettled, 25)
      this.yaw += this.spin[0]
      this.pitch = clamp(this.pitch + this.spin[1], -1.4, 1.5)
      const keep = 0.92 ** (dt / 16)
      this.spin = [this.spin[0] * keep, this.spin[1] * keep]
      if (Math.abs(this.spin[0]) + Math.abs(this.spin[1]) > 1e-5) this.unsettled = 30
      if (this.look) {
        let turn = this.look.yaw - this.yaw
        turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI
        this.yaw += turn * slide
        this.pitch += (this.look.pitch - this.pitch) * slide
        if (Math.abs(turn) + Math.abs(this.look.pitch - this.pitch) < 0.002) this.look = null; else this.unsettled = 30
      }
    }
    // The wind carries you along with the clouds, and they still slide past each other a little.
    if (this.falling) this.want[0] += dt * 0.05
    for (const i of [0, 1]) this.at[i] += (this.want[i] - this.at[i]) * slide
    this.camera.quaternion.setFromEuler(new Euler(-this.pitch, this.yaw, 0, 'YXZ'))
    this.lens = 1 - smooth(Math.log(60_000), Math.log(900_000), Math.log(Math.max(1, this.above - this.start + 20_000)))
  }

  pose(): { east: Vec; up: Vec; south: Vec; at: Vec } {
    const { up, east, south } = frameAt(this.site, this.time), r = (this.air.radius + this.above) / 1000
    return { up, east, south, at: [up[0] * r, up[1] * r, up[2] * r] }
  }

  // ---- Drawing ----

  /** The clouds are drawn smaller than the screen, and smaller still on a slow computer. */
  private size() {
    const full = this.renderer.getDrawingBufferSize(new Vector2()), most = (this.sharp ? 420_000 : 190_000) * this.grain, by = Math.min(0.75, Math.sqrt(most / (full.x * full.y)))
    const w = Math.max(2, Math.round(full.x * by)), h = Math.max(2, Math.round(full.y * by))
    if (this.targets[0]?.width === w && this.targets[0].height === h) return
    this.targets.forEach((t) => t.dispose())
    this.targets = [0, 1].map(() => new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter }))
    this.last.known = false
  }

  private before = 0
  /** Fewer dots when frames come too slowly. */
  private pace() {
    const now = performance.now(), took = now - this.before
    this.before = now
    if (took > 250 || this.ride) { this.slow = 0; return }
    this.slow += took > 34 ? 1 : -0.5
    if (this.slow < 0) this.slow = 0
    if (this.slow > 25 && this.grain > 0.4) { this.grain *= 0.66; this.slow = 0 }
  }

  draw(sun: Vec, _lamp: Vec | null, projection: Matrix4) {
    if (!this.noise) return
    const { renderer, camera } = this, u = this.quad.material.uniforms, s = new Vector3(...sun).normalize(), show = 1 - smooth(this.air.handover * 0.16, this.air.handover * 0.55, this.above)
    const day = smooth(-0.14, 0.2, s.y)
    this.hidesGlobe = show > 0.995
    this.veil = 1 - show * (0.12 + 0.85 * day)
    if (show < 0.002) return
    this.pace()
    this.size()
    camera.projectionMatrix.copy(projection)
    camera.projectionMatrixInverse.copy(projection).invert()
    camera.updateMatrixWorld()
    const into = this.targets[this.frame % 2], from = this.targets[(this.frame + 1) % 2]
    ;(u.uUnproject.value as Matrix4).copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
    ;(u.uBefore.value as Matrix4).copy(this.last.matrix)
    ;(u.uMoved.value as Vector3).set(this.at[0] - this.last.eye.x, this.above - this.last.h, this.at[1] - this.last.eye.z)
    u.uKeep.value = this.last.known ? (this.ride ? 0.7 : 0.9) : 0
    u.uHistory.value = from.texture
    u.uFrame.value = this.frame % 64
    u.uFar.value = Math.max(45_000, (this.above - this.start) * 1.05 + 45_000)
    u.uSpread.value = 2 / projection.elements[5] / into.height
    u.uH.value = this.above
    ;(u.uAt.value as Vector2).set(this.at[0], this.at[1])
    ;(u.uSun.value as Vector3).copy(s)
    u.uDay.value = day
    // Lightning, which Juno and Cassini both saw: a soft glow now and then, and none for people who asked for calm.
    const beat = performance.now() / 1000, storm = /jupiter|saturn/.test(this.site.body) && !this.calm && this.falling, n = Math.floor(beat / 5.3), odd = Math.sin(n * 91.7) * 43758.5, luck = odd - Math.floor(odd)
    const into5 = beat - n * 5.3 - luck * 3
    u.uFlash.value = storm && luck > 0.45 && into5 > 0 ? Math.exp(-into5 * 3) * smooth(0, 0.12, into5) : 0
    renderer.setRenderTarget(into)
    renderer.render(this.scene, camera)
    renderer.setRenderTarget(null)
    this.last.matrix.copy(projection).multiply(camera.matrixWorldInverse)
    this.last.eye.set(this.at[0], 0, this.at[1])
    this.last.h = this.above
    this.last.known = true
    this.frame++
    const v = this.screen.material.uniforms
    v.uPicture.value = into.texture
    v.uShow.value = show
    ;(v.uTexel.value as Vector2).set(1 / into.width, 1 / into.height)
    renderer.autoClear = false
    renderer.render(this.view, camera)
    renderer.autoClear = true
    this.drawn = into.width
  }
  placeMarks(_w: number, _h: number): Mark[] { return [] }

  private gone = false
  dispose() {
    this.gone = true
    this.targets.forEach((t) => t.dispose())
    this.noise?.dispose()
    for (const m of [this.quad, this.screen]) { m.geometry.dispose(); m.material.dispose() }
  }
}
