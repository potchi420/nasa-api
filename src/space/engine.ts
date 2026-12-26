import {
  AdditiveBlending, AmbientLight, Matrix4, Quaternion, PlaneGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, DynamicDrawUsage, LineSegments, Mesh, PerspectiveCamera, Points, Scene, ShaderMaterial, SphereGeometry, Texture, Vector3, WebGLRenderer, WebGLRenderTarget, BackSide, LinearFilter, MeshBasicMaterial, MeshStandardMaterial, Object3D, DoubleSide, PMREMGenerator,
} from 'three'
import type { Asteroid, SatelliteTrack } from '../../shared/types'
import { SATELLITES } from '../../shared/satellites'
import { today } from '../../shared/dates'
import { BODIES, BODY, type Body } from './bodies'
import {
  add, AU, axesAt, cross, DAY_MS, dot, J2000, latLon, length, lockedAxes, moonAt, MOON_PERIOD, passAt, passOf, planetAt, PLANETS,
  scale, sub, surfacePoint, unit, type Axes, type Pass, type Vec,
} from './ephemeris'
import type { Burst } from '../day/data'
import { burstOf, deepBody, GALAXY_CENTRE, GALAXY_NORTH, loadDeep, loadGalaxies, type Deep } from './deep'
import { asideOf, type Light, type SpotLook } from './volume'
import { axesOf, deepGlobe, SPOT_SIZE } from './clouds'
import { early, loadMap, makeGlobe, worldGlobe, worldsReady, prepare, tailKm, type EarthGlobe, type Globe, type SunGlobe } from './globes'
import { hasCloseUp, loadPatch } from './closeup'
import { allLight, glow, loadStars, LY, starAt, starBody, type Catalogue, type Star } from './stars'
import { loadWorlds, mildZone, planeNorth, readWorlds, worldAt, worldBody, type Systems, type World } from './worlds'
import { loadPaths, pathAt, pathSpan } from './paths'
import { GALAXY_FRAGMENT, GALAXY_VERTEX, ZONE_FRAGMENT, BALL_VERTEX, BUBBLE_FRAGMENT, BELT_FRAGMENT, BELT_VERTEX, DOT_FRAGMENT, DOT_VERTEX, SKY_FRAGMENT, SKY_VERTEX, STAR_FRAGMENT, STAR_VERTEX, STREAK_FRAGMENT, STREAK_VERTEX } from './shaders'
import { FIRST_TIME, getState, LAST_TIME, momentOf, reducedMotion, setState, type Pin } from './store'
import { Orbit, Path } from './trails'
import type { Fall } from '../ground/fall'
import type { Ground } from '../ground/ground'
import type { Plan } from '../ground/layers'
import { airOf, frameAt, handoverOf, type LandingSite } from '../ground/sites'
import { HANDOVER, type Goal, type Spot } from '../streets/geo'
import type { Streets } from '../streets/streets'

const FOV = 40
const HALF_TAN = Math.tan((FOV * Math.PI) / 360)
const FARTHEST = 1.6e9 * LY
/** Light-years from the Sun at which the planets shrink into it and the stars get names. */
const STAR_SCALE = 0.03
const YEAR_MS = 31_557_600_000
/** The band around a star where water could stay liquid. */
const zoneOf = (inner: number) => new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
  vertexShader: BALL_VERTEX, fragmentShader: ZONE_FRAGMENT, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uAlpha: { value: 0 }, uInner: { value: inner } },
}))
const zoneReady = early(() => [zoneOf(0.5)])

const RANK: Record<Body['kind'], number> = { star: 0, planet: 1, distant: 2, deep: 2, exoplanet: 1, dwarf: 3, moon: 4, comet: 5, craft: 6, asteroid: 7, flyby: 8, satellite: 9 }
/** How far a planet's own gravity rules, in km: inside it a craft's path is drawn around the planet. */
const REACH: Record<string, number> = { mercury: 2e5, venus: 1e6, earth: 2.2e6, mars: 1e6, jupiter: 3e7, saturn: 3e7, uranus: 2e7, neptune: 2e7, pluto: 3e6 }

interface Node {
  body: Body
  globe: Globe | null
  at: Vec
  /** On the current date, does it exist and do we know where it is? */
  here: boolean
  axes: Axes | null
  move(time: number): Vec | null
  px: number
  x: number
  y: number
  front: boolean
  rel: Vec
  label: HTMLButtonElement
  shown: boolean
  orbit?: Orbit
  path?: Path
}
interface Landing { site: LandingSite; ready: boolean; since: number }
interface Flight {
  from: Vec; fromNode: string; to: string; start: number; duration: number
  r0: number; r1: number; w0: number; w1: number; span: number; length: number
  yaw0: number; yaw1: number; pitch0: number; pitch1: number; ease: (x: number) => number
}
export interface Aim {
  distance?: number; radius?: number; lat?: number; lon?: number; direction?: Vec; instant?: boolean
  /** A point beside it to look at, in km from its centre. */
  pivot?: Vec
  /** Milliseconds, for a flight that takes its time. */
  duration?: number
  /** Moment in time to arrive at. The clock runs there during the flight. */
  when?: number
  /** For a flight that goes on below: how fast its height should still be shrinking on arrival, in e-folds a millisecond. */
  pace?: number
  /** This flight ends in a landing. */
  landing?: boolean
  /** For a satellite: arrive at a moment of this day when the ground below it is in daylight. */
  sunlit?: boolean
}
/** How the camera keeps moving on its own: radians a second around and up, and the share by which it backs away each second. */
export type Drift = [around: number, up: number, away: number]

const RHO = 1.35
/** How fast the height shrinks on the way down to a street, in e-folds a millisecond. */
const PACE = 0.0011
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)
/** Gentler at its fastest, for long flights that are meant to be watched. */
const glide = (x: number) => 0.5 - Math.cos(Math.PI * x) / 2
/** Rushes off and takes a long time to settle, so the last laps of the planets can be followed. */
const settleLate = (x: number) => (x < 0.12 ? (x / 0.12) ** 2 * 0.12 : 0.12 + 0.88 * (1 - (1 - (x - 0.12) / 0.88) ** 4))
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const smooth = (lo: number, hi: number, x: number) => { const t = clamp((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t) }

export class Space {
  time = Date.now()
  /** Called after every frame. */
  readonly frames = new Set<(time: number, speed: number) => void>()
  onSurface: ((body: string, lat: number, lon: number) => void) | null = null
  onSelect: ((id: string) => void) | null = null
  onPin: ((pin: Pin) => void) | null = null
  /** A click while a film plays. */
  onTap: (() => void) | null = null

  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(FOV, 1, 0.0001, 1e12)
  private light = new DirectionalLight('#fff6e8', 3.4)
  private nodes = new Map<string, Node>()
  private pins: { pin: Pin; el: HTMLButtonElement }[] = []
  private dots: Points<BufferGeometry, ShaderMaterial>
  private belt: Points<BufferGeometry, ShaderMaterial> | null = null
  private distance = 9e7
  private goal = 9e7
  private yaw = 0.6
  private pitch = 0.25
  private spin = [0, 0]
  private anchor: Vec = [0, 0, 0]
  private pivot: Vec = [0, 0, 0]
  private flight: Flight | null = null
  private warp: { from: number; to: number; start: number; duration: number; then?: () => void; ease: (x: number) => number } | null = null
  private insets = { right: 0, bottom: 0, x: 0, y: 0 }
  private size = [1, 1]
  private dpr = Math.min(window.devicePixelRatio, 1.75)
  private last = performance.now()
  /** What flights and films are timed by, in ms. It stands still while held, and never leaps when the computer hiccups. */
  clock = 0
  private held = false
  private slow = 0
  private touched = 0
  private dirty = true
  private frame = 0
  private tick = 0
  private stopped = false
  private pointers = new Map<number, [number, number]>()
  private pinch = 0
  private twist: [number, number] = [0, 0]
  private moved = 0
  private abort = new AbortController()
  private observer: ResizeObserver
  private speed = 0
  /** Milliseconds of clock since the last frame. */
  private paced = 0
  /** 0 at rest, 1 in the middle of a long flight. */
  rush = 0
  private flow = 0
  private lens = HALF_TAN
  private drift: Drift = [0, 0, 0]
  private driftGoal: Drift = [0, 0, 0]
  /** While a film plays it decides whether orbits are drawn, and names are out of sight. */
  private film: { orbits: boolean } | null = null
  /** Enough screen and memory for the large maps? */
  private sharp = true

  private apart = new WebGLRenderTarget(1, 1)

  constructor(private canvas: HTMLCanvasElement, private labels: HTMLElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' })
    this.renderer.setClearColor('#07080f')
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
    this.sharp = this.renderer.capabilities.maxTextureSize >= 8192 && memory > 4 && Math.min(screen.width, screen.height) >= 700
    prepare(this.renderer.capabilities.getMaxAnisotropy(), this.sharp, () => { this.dirty = true }, (o, aside) => {
      // Shaders come out differently for the screen and for a picture that is drawn apart.
      if (aside) this.renderer.setRenderTarget(this.apart)
      const done = this.renderer.compileAsync(o, this.camera, this.scene)
      this.renderer.setRenderTarget(null)
      return done.then(() => this.upload(o))
    })
    // Looking for mistakes in shaders makes the page wait for each of them.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV
    this.scene.add(this.light, this.light.target, new AmbientLight('#a9b6dc', 0.42))
    this.addReflections()
    this.addSky()
    for (const body of BODIES) this.addNode(body, this.mover(body))
    const max = 120
    const geometry = new BufferGeometry()
    for (const [name, size] of [['position', 3], ['aColor', 3], ['aSize', 1]] as const)
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(max * size), size).setUsage(DynamicDrawUsage))
    this.dots = new Points(geometry, new ShaderMaterial({ vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT, transparent: true, depthWrite: false, uniforms: { uDpr: { value: this.dpr } } }))
    this.dots.frustumCulled = false
    this.scene.add(this.dots)
    this.listen()
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas.parentElement!)
    this.resize()
  }

  async start(day: string, focus: string) {
    await Promise.all([loadPaths(), /^(star|exo|deep)-/.test(focus) ? this.skyReady : null])
    this.time = momentOf(day)
    this.place()
    const node = this.exists(focus) ? focus : 'earth'
    this.flyTo(node, { instant: true })
    setState({ ready: true })
    void this.addBelt()
    if (!this.stopped) this.frame = requestAnimationFrame(this.loop)
  }

  dispose() {
    this.stopped = true
    this.drop()
    this.streets?.end()
    this.frames.clear()
    cancelAnimationFrame(this.frame)
    this.abort.abort()
    this.observer.disconnect()
    this.labels.replaceChildren()
    this.renderer.dispose()
  }

  // ---- What is in space ----

  private mover(body: Body): (time: number) => Vec | null {
    if (body.id === 'sun') return () => [0, 0, 0]
    if (PLANETS[body.id]) return (t) => planetAt(body.id, t)
    if (body.parent) return (t) => add(this.nodes.get(body.parent!)!.at, moonAt(body.id, t))
    return (t) => pathAt(body.id, t)
  }

  private addNode(body: Body, move: Node['move']): Node {
    const label = document.createElement('button')
    label.type = 'button'
    label.tabIndex = -1
    label.className = `tag tag-${body.kind}`
    label.textContent = body.name
    label.style.setProperty('--c', body.color)
    label.addEventListener('click', () => this.onSelect?.(body.id))
    this.labels.append(label)
    const node: Node = { body, globe: null, at: [0, 0, 0], here: false, axes: null, move, px: 0, x: 0, y: 0, front: false, rel: [0, 0, 0], label, shown: false }
    const planet = PLANETS[body.id]
    if (planet) node.orbit = new Orbit(body.color, planet.period, (t) => planetAt(body.id, t), 400, planet.period / 3)
    else if (body.kind === 'moon') node.orbit = new Orbit(body.color, MOON_PERIOD[body.id], (t) => moonAt(body.id, t), 160, body.id === 'moon' ? 14 : 400)
    if (node.orbit) this.scene.add(node.orbit.line)
    this.nodes.set(body.id, node)
    return node
  }

  private removeNode(id: string) {
    const node = this.nodes.get(id)
    if (!node) return
    if (node.globe) this.scene.remove(node.globe.root)
    if (node.orbit) { this.scene.remove(node.orbit.line); node.orbit.dispose() }
    if (node.path) { this.scene.remove(node.path.line); node.path.dispose() }
    node.label.remove()
    this.nodes.delete(id)
  }

  /** Satellites and passing asteroids that are there on this day only. */
  get visitors(): Body[] { return [...this.nodes.values()].map((n) => n.body).filter((b) => b.kind === 'satellite' || b.kind === 'flyby') }

  setVisitors(day: string, satellites: SatelliteTrack[], asteroids: Asteroid[], bursts: Burst[] = []) {
    const keep = getState().focus
    const start = Date.parse(`${day}T00:00:00Z`)
    for (const node of [...this.nodes.values()]) if (node.body.kind === 'satellite' || node.body.kind === 'flyby') this.removeNode(node.body.id)
    for (const id of [...this.deep.keys()]) if (id.startsWith('deep-burst-')) { this.removeNode(id); this.deep.delete(id) }
    for (const [i, b] of bursts.entries()) {
      const { deep, body } = burstOf(b, i)
      this.deep.set(deep.id, deep)
      this.addNode(body, () => deep.at)
    }
    const earth = this.nodes.get('earth')!
    for (const track of satellites) {
      const info = SATELLITES.find((s) => s.id === track.id)
      if (!info) continue
      const body: Body = { ...info, kind: 'satellite', parent: 'earth', radiusKm: info.sizeM / 2000, color: '#a9c7ff', photos: info.name }
      const relative = (t: number): Vec | null => {
        const ground = this.alongTrack(track, (t - start) / 60_000)
        if (!ground) return null
        const e = axesAt('earth', t), [x, y, z] = ground
        return [e.prime[0] * x + e.east[0] * y + e.north[0] * z, e.prime[1] * x + e.east[1] * y + e.north[1] * z, e.prime[2] * x + e.east[2] * y + e.north[2] * z]
      }
      const node = this.addNode(body, (t) => { const r = relative(t); return r && add(earth.at, r) })
      const points: Vec[] = [], times: number[] = []
      const step = track.stepMin === 4 ? 2 : 6
      for (let m = 0; m <= 1440; m += step) { const p = relative(start + m * 60_000); if (p) { points.push(p); times.push(start + m * 60_000) } }
      node.path = new Path(points, times, start, body.color, track.stepMin === 4 ? 0.035 : 0.4, 0)
      this.scene.add(node.path.line)
    }
    for (const a of asteroids.slice(0, 14)) {
      const pass: Pass = passOf(a)
      const size = Math.round((a.diameterMinM + a.diameterMaxM) / 2)
      const body: Body = {
        id: `flyby:${a.name}`, name: a.name, kind: 'flyby', parent: 'earth', radiusKm: size / 2000, color: a.hazardous ? '#ff9d6b' : '#d8b98f',
        about: `An asteroid roughly ${a.diameterMinM} to ${a.diameterMaxM} metres wide that flew past Earth.`,
        mapNote: "Its distance, time and speed are NASA's figures. The direction is worked out from its orbit and is approximate, and the rock itself is imagined.",
        facts: [['Missed Earth by', `${a.missKm.toLocaleString('en')} km`], ['In Moon distances', String(a.missLunar)], ['Speed', `${a.speedKms} km/s`]],
      }
      const node = this.addNode(body, (t) => (Math.abs(t - a.time) < 2.5 * DAY_MS ? add(earth.at, passAt(pass, t)) : null))
      const points: Vec[] = [], times: number[] = []
      for (let h = -48; h <= 48; h += 4) { const t = a.time + h * 3_600_000; points.push(passAt(pass, t)); times.push(t) }
      node.path = new Path(points, times, start, body.color, 0.8, 0.14)
      this.scene.add(node.path.line)
    }
    this.place()
    if (!this.nodes.has(keep)) this.moveOn('earth')
    this.dirty = true
  }

  private moveOn(id: string) { if (this.film) this.flyTo(id); else this.onSelect?.(id) }

  private alongTrack(track: SatelliteTrack, minute: number): Vec | null {
    const last = track.km.length / 3 - 1
    const i = Math.floor(minute / track.stepMin)
    if (i < 0 || i >= last) return null
    const f = minute / track.stepMin - i
    const p = (k: number, axis: number) => track.km[clamp(k, 0, last) * 3 + axis]
    // Catmull-Rom keeps the curve round between the sparse samples.
    return [0, 1, 2].map((axis) => {
      const a = p(i - 1, axis), b = p(i, axis), c = p(i + 1, axis), d = p(i + 2, axis)
      return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    }) as Vec
  }

  setEarthPhoto(image: HTMLImageElement | HTMLCanvasElement | null) { (this.globeOf('earth') as EarthGlobe).photo(image) }
  setEarthOverlay(image: HTMLImageElement | null) { (this.globeOf('earth') as EarthGlobe).overlay(image) }
  setSunPhoto(image: HTMLImageElement | null) { (this.globeOf('sun') as SunGlobe).photo(image) }
  /** Globes that stay a dot of light a little longer. The picture would stand still for half a second if it had to wait for their shaders, so those are made in the background. */
  private unmade = new Set<Globe>()
  private globeOf(id: string): Globe {
    const node = this.nodes.get(id)!
    if (node.globe) return node.globe
    const d = this.deep.get(id), globe = (node.globe = d ? deepGlobe(d) : makeGlobe(node.body))
    this.scene.add(globe.root)
    // The Earth is the first thing to see, so there is nothing to keep moving yet.
    if (d || id === 'earth') return globe
    const made = () => { this.unmade.delete(globe); this.dirty = true }
    this.unmade.add(globe)
    this.renderer.compileAsync(globe.root, this.camera, this.scene).then(made, made)
    return globe
  }

  setPins(pins: Pin[]) {
    this.pins.forEach((p) => p.el.remove())
    this.pins = pins.map((pin) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.tabIndex = -1
      el.className = `pin pin-${pin.kind}`
      el.append(Object.assign(document.createElement('span'), { textContent: pin.label }))
      el.addEventListener('click', () => this.onPin?.(pin))
      this.labels.append(el)
      return { pin, el }
    })
    this.dirty = true
  }

  /** Sends the pictures on a model to the graphics card one frame at a time, so that no frame has to wait for all of them. */
  private async upload(o: Object3D) {
    const pictures = new Set<Texture>()
    o.traverse((part) => {
      for (const m of [(part as Mesh).material ?? []].flat()) if (m instanceof MeshStandardMaterial) for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap, m.aoMap]) if (t?.image) pictures.add(t)
    })
    for (const t of pictures) {
      await new Promise(requestAnimationFrame)
      this.renderer.initTexture(t)
    }
  }

  /** What metal mirrors: a hard Sun, a soft blue glow from below and otherwise black space. */
  private addReflections() {
    const room = new Scene()
    const ball = (color: string, k: number, size: number, x: number, y: number, z: number) => {
      const mesh = new Mesh(new SphereGeometry(size, 24, 16), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k), side: DoubleSide }))
      mesh.position.set(x, y, z)
      room.add(mesh)
    }
    ball('#05070d', 1, 90, 0, 0, 0)
    ball('#fff2dc', 26, 5, 0, 0, 40)
    ball('#ffe9c8', 1.6, 17, 6, 10, 46)
    ball('#5f83bd', 0.85, 26, 0, -48, -8)
    ball('#8f98ad', 0.35, 20, -46, 22, -14)
    const maker = new PMREMGenerator(this.renderer)
    this.scene.environment = maker.fromScene(room, 0.03, 0.1, 200).texture
    this.scene.environmentIntensity = 1.15
    maker.dispose()
  }

  private addSky() {
    const sky = new Mesh(new SphereGeometry(1000, 32, 16), new ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: BackSide, depthTest: false, depthWrite: false, uniforms: { uMap: { value: null as Texture | null }, uFade: { value: 1 } },
    }))
    this.backdrop = sky
    sky.renderOrder = -10
    sky.frustumCulled = false
    sky.visible = false
    this.scene.add(sky)
    loadMap('/textures/milky-way.jpg', (t) => {
      t.generateMipmaps = false
      t.minFilter = LinearFilter
      sky.material.uniforms.uMap.value = t
      sky.visible = true
    })
    this.skyReady = Promise.all([loadStars(), loadWorlds(), loadDeep()]).then(([found, rows, deep]) => {
      if (this.stopped) return
      for (const d of deep) {
        this.deep.set(d.id, d)
        const node = this.addNode(deepBody(d), () => d.at)
        node.at = d.at
        node.here = true
      }
      if (!found) return
      const { count, at, absolute, colour } = found
      // One extra for the Sun, which is just another star from far enough away.
      const places = new Float32Array(count * 3 + 3), colors = new Float32Array(count * 3 + 3), brightness = new Float32Array(count + 1)
      places.set(at)
      brightness.set(absolute)
      brightness[count] = 4.83
      const c = new Color()
      for (let i = 0; i <= count; i++) { c.set(glow(i < count ? colour[i] : 0.65)); colors.set([c.r, c.g, c.b], i * 3) }
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(places, 3))
      geometry.setAttribute('aColor', new BufferAttribute(colors, 3))
      geometry.setAttribute('aAbs', new BufferAttribute(brightness, 1))
      this.starPoints = new Points(geometry, new ShaderMaterial({
        vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, depthTest: false, depthWrite: false, blending: AdditiveBlending,
        uniforms: { uDpr: { value: this.dpr }, uEye: { value: new Vector3() }, uLift: { value: 0 }, uFade: { value: 1 } },
      }))
      this.starPoints.renderOrder = -9
      this.starPoints.frustumCulled = false
      this.scene.add(this.starPoints)
      this.addStreaks(places, colors, brightness)
      this.catalogue = found
      if (rows) {
        this.systems = readWorlds(rows, found)
        for (const list of this.systems.values()) for (const w of list) this.worlds.set(w.id, w)
      }
      this.dirty = true
    })
    this.bubble = new Mesh(new SphereGeometry(1, 128, 64), new ShaderMaterial({
      vertexShader: BALL_VERTEX, fragmentShader: BUBBLE_FRAGMENT, transparent: true, depthWrite: false, depthTest: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uAlpha: { value: 0 } },
    }))
    this.bubble.frustumCulled = false
    this.scene.add(this.bubble)
    this.bubbleLabel.className = 'bubble-label'
    this.labels.append(this.bubbleLabel)
  }

  // ---- Beyond the stars ----

  private deep = new Map<string, Deep>()
  private backdrop!: Mesh<SphereGeometry, ShaderMaterial>
  private galaxies: Points<BufferGeometry, ShaderMaterial> | null = null
  private galaxiesAsked = false
  deepInfo = (id: string) => this.deep.get(id)
  findDeep(q: string) { return [...this.deep.values()].filter((d) => `${d.name} ${this.nodes.get(d.id)?.body.aliases}`.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q) || b.alias.split(' ').includes(q)) - Number(a.name.toLowerCase().startsWith(q) || a.alias.split(' ').includes(q)) || Number(Boolean(b.picture)) - Number(Boolean(a.picture))) }

  /** Clusters, nebulae and galaxies: nothing is near enough to them for depth to matter, so each is drawn at a handy scale. */
  private drawDeep(node: Node, eye: Vec, scale: number, focus: string, seconds: number) {
    const d = this.deep.get(node.body.id)!, home = length(eye) / LY
    const rel = (node.rel = sub(node.at, eye)), far = length(rel)
    node.px = (node.body.radiusKm / far) * scale
    Object.assign(node, this.project(rel))
    // Our own galaxy takes over once the stars nearby have thinned out around you.
    const general = d.kind === 'home' ? smooth(3000, 16_000, home) : smooth(5, 200, home)
    // Painted stand-ins stay in the background unless you came for them.
    const alpha = Math.max(general * (d.picture || d.kind === 'home' || focus === d.id || !/nebula|planetary|remnant/.test(d.kind) ? 1 : 0.3), d.kind !== 'home' && focus === d.id ? smooth(2, 30, node.px) : 0)
    if (alpha < 0.01) node.front = false
    if (alpha < 0.01 || node.px < 0.7) {
      if (node.globe) { node.globe.root.visible = false; if (node.globe.dispose && focus !== d.id) { node.globe.dispose(); this.scene.remove(node.globe.root); node.globe = null } }
      return
    }
    const globe = this.globeOf(d.id)
    globe.root.visible = true
    globe.update({ rel, sun: [0, 1, 0], axes: null, px: node.px, seconds, toEarth: rel, sunKm: 0, k: 1000 / Math.max(far, node.body.radiusKm * 0.02), alpha, toCamera: this.camera.quaternion, time: this.time, close: focus === d.id ? this.distance / node.body.radiusKm : 9 })
  }

  /** Shows the galaxy in another kind of light. */
  setLight(id: string, light: Light) { this.nodes.get(id)?.globe?.light?.(light); setState({ light }); this.touch() }
  /** From where we are, it looks the way it does in photos. */
  fromEarth(id: string) { const node = this.nodes.get(id); if (node) this.flyTo(id, { direction: scale(node.at, -1) }) }
  /** From the axes of its picture (west, north, towards Earth) to those of space. */
  private outOf(node: Node, v: Vec): Vec {
    const [west, north, home] = axesOf(this.deep.get(node.body.id)!)
    return add(add(scale(west, v[0]), scale(north, v[1])), scale(home, v[2]))
  }
  private inside(node: Node, spot: Vec): Vec { return scale(this.outOf(node, spot), node.body.radiusKm) }
  /** Dives to a place inside a galaxy or nebula, keeping the direction you are looking in. */
  flyToSpot(pin: Pin) {
    const node = this.nodes.get(pin.body)
    if (node && pin.spot) this.flyTo(pin.body, { pivot: this.inside(node, pin.spot), radius: node.body.radiusKm * (pin.look ? SPOT_SIZE[pin.look as SpotLook] * 2.3 : 0.2), direction: this.direction() })
  }

  /** Tens of thousands of real galaxies, fetched the first time anyone leaves ours. */
  private drawGalaxies(eye: Vec) {
    const far = length(eye) / LY
    this.backdrop.material.uniforms.uFade.value = (1 - smooth(4000, 24_000, far)) * this.veil
    if (far > 20_000 && !this.galaxiesAsked) {
      this.galaxiesAsked = true
      void loadGalaxies().then((g) => {
        if (!g || this.stopped) return
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(g.at, 3))
        geometry.setAttribute('aLight', new BufferAttribute(g.light, 1))
        this.galaxies = new Points(geometry, new ShaderMaterial({ vertexShader: GALAXY_VERTEX, fragmentShader: GALAXY_FRAGMENT, depthTest: false, depthWrite: false, blending: AdditiveBlending, uniforms: { uDpr: { value: this.dpr }, uEye: { value: new Vector3() }, uAlpha: { value: 0 }, uLift: { value: 0 } } }))
        this.galaxies.renderOrder = -9
        this.galaxies.frustumCulled = false
        this.scene.add(this.galaxies)
        this.dirty = true
      })
    }
    if (!this.galaxies) return
    const u = this.galaxies.material.uniforms
    u.uEye.value.set(eye[0] / LY / 1e6, eye[1] / LY / 1e6, eye[2] / LY / 1e6)
    u.uAlpha.value = smooth(20_000, 400_000, far)
    u.uLift.value = smooth(2e7, 5e8, this.distance / LY)
    this.galaxies.visible = u.uAlpha.value > 0.01
  }

  // ---- Other stars ----

  private catalogue: Catalogue | null = null
  private skyReady: Promise<void> = Promise.resolve()
  private systems: Systems = new Map()
  private worlds = new Map<string, World>()
  /** The star whose planets are on show, and the band where water could be liquid. */
  private system: string | null = null
  private zone: Mesh<PlaneGeometry, ShaderMaterial> | null = null

  /** Planets known around a star, nearest first. */
  worldsOf = (star: string): World[] => this.systems.get(star) ?? []
  worldInfo = (id: string) => this.worlds.get(id)
  /** Every star with planets, nearest first, for lists. */
  get hosts() { return (this.catalogue?.named ?? []).filter((s) => this.systems.has(s.id)) }

  /** Brings out the planets of one star and puts the last ones away. */
  private openSystem(star: string | null) {
    if (star === this.system) return
    if (this.system) for (const w of this.worldsOf(this.system)) this.removeNode(w.id)
    if (this.zone) { this.scene.remove(this.zone); this.zone.geometry.dispose(); this.zone.material.dispose(); this.zone = null }
    this.system = star
    const node = star ? this.star(star) : undefined, info = star && this.catalogue?.byId.get(star)
    if (!star || !node || !info) return
    for (const w of this.worldsOf(star)) {
      const body = worldBody(w, info)
      const planet = this.addNode(body, (t) => add(node.at, worldAt(w, t)))
      planet.orbit = new Orbit(body.color, w.days, (t) => worldAt(w, t), 300, w.days / 3)
      planet.globe = worldGlobe(w, node.body.color)
      this.scene.add(planet.orbit.line, planet.globe.root)
      planet.at = add(node.at, worldAt(w, this.time))
      planet.here = true
    }
    if (!this.worldsOf(star).length) return
    const [inner, outer] = mildZone(allLight(this.catalogue!.absolute[info.row], this.catalogue!.colour[info.row]))
    this.zone = zoneOf(inner / outer)
    this.zone.scale.setScalar(outer * AU)
    this.zone.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...planeNorth(star)))
    this.zone.frustumCulled = false
    this.scene.add(this.zone)
  }
  /** Stands back far enough to see all of a star's planets. */
  showSystem(star: string) {
    const far = Math.max(...this.worldsOf(star).map((w) => w.au * (1 + w.e)))
    const north = planeNorth(star), out = unit(cross(north, [0.3, 0, 1]))
    if (far > 0) this.flyTo(star, { radius: far * AU * 1.05, direction: add(scale(north, 0.55), out) })
  }
  private starPoints: Points<BufferGeometry, ShaderMaterial> | null = null
  private bubble!: Mesh<SphereGeometry, ShaderMaterial>
  private bubbleLabel = document.createElement('span')
  /** Named stars that currently have a label, best first. */
  private chosen = new Map<string, number>()
  private birthday: string | null = null

  /** The star of the chosen day always keeps its name on show. */
  setBirthday(id: string | null) { this.birthday = id; this.pickStars(); this.dirty = true }

  /** Names stay few: the brightest and nearest from wherever you are. */
  private pickStars() {
    const c = this.catalogue
    if (!c) return
    const { focus } = getState()
    const dir = this.direction(), reach = this.distance
    const eye: Vec = [(this.anchor[0] + dir[0] * reach) / LY, (this.anchor[1] + dir[1] * reach) / LY, (this.anchor[2] + dir[2] * reach) / LY]
    const mid: Vec = [this.anchor[0] / LY, this.anchor[1] / LY, this.anchor[2] / LY]
    const list: [number, string][] = []
    if (length(eye) > STAR_SCALE && length(eye) < 6000) for (const star of c.named) {
      const x = c.at[star.row * 3], y = c.at[star.row * 3 + 1], z = c.at[star.row * 3 + 2]
      const rel: Vec = [x - eye[0], y - eye[1], z - eye[2]], far = length(rel)
      if (-(rel[0] * dir[0] + rel[1] * dir[1] + rel[2] * dir[2]) < far * 0.75) continue
      const near = Math.hypot(x - mid[0], y - mid[1], z - mid[2]) / (reach / LY + 0.5)
      list.push([c.absolute[star.row] + 5 * Math.log10(far / 32.6) + Math.min(near, 3) * 3.2 + (/\d{3}/.test(star.name) ? 4 : 0), star.id])
    }
    list.sort((a, b) => a[0] - b[0])
    this.chosen = new Map(list.slice(0, 26).map(([, id], i) => [id, i + 1]))
    // From further out the clusters, nebulae and galaxies take over, largest first.
    const roomy = clamp(Math.round(this.size[0] / 90), 5, 16)
    if (reach > 150 * LY) for (const [i, node] of [...this.nodes.values()].filter((n) => n.body.kind === 'deep' && n.front && n.px > (reach > 3e6 * LY ? 0.02 : 0.8) && n.x > 0 && n.x < this.size[0] && n.y > 60 && n.y < this.size[1])
      .sort((a, b) => this.fame(b) - this.fame(a)).slice(0, roomy).entries()) this.chosen.set(node.body.id, 30 + i)
    if (this.birthday && length(eye) < 6000) this.chosen.set(this.birthday, 0)
    const parent = this.worlds.get(focus)?.star
    const open = parent ?? (this.systems.has(focus) ? focus : null)
    for (const id of [focus, parent]) if (id && c.byId.has(id)) this.chosen.set(id, 0)
    // Keep the old planets until the camera has left them.
    if (!this.flight || !this.system) this.openSystem(open)
    if (this.system) this.chosen.set(this.system, 0)
    for (const node of [...this.nodes.values()]) if (node.body.kind === 'distant' && !this.chosen.has(node.body.id)) this.removeNode(node.body.id)
    for (const id of this.chosen.keys()) this.star(id)
  }

  /** The ones with a photo are the ones people know. */
  private fame(node: Node) { const d = this.deep.get(node.body.id)!; return d.kind === 'home' || d.kind === 'burst' ? Infinity : Math.log2(node.px) + (d.picture ? 5 : /^Messier/.test(d.name) ? 0 : 3) }

  /** Makes a star a place you can go. */
  private star(id: string): Node | undefined {
    const world = this.worlds.get(id)
    if (world) { this.openSystem(world.star); return this.nodes.get(id) }
    const had = this.nodes.get(id), star = this.catalogue?.byId.get(id)
    if (had || !star) return had
    const at = starAt(this.catalogue!, star.row)
    const node = this.addNode(starBody(this.catalogue!, star), () => at)
    node.at = at
    node.here = true
    return node
  }

  private streaks: LineSegments<BufferGeometry, ShaderMaterial> | null = null
  private lastEye: Vec | null = null
  /** Every star twice: where it is and where it was a moment ago. */
  private addStreaks(places: Float32Array, colors: Float32Array, brightness: Float32Array) {
    const twice = (from: Float32Array, size: number) => {
      const to = new Float32Array(from.length * 2)
      for (let i = 0; i < from.length / size; i++) for (let k = 0; k < size; k++) to[(i * 2) * size + k] = to[(i * 2 + 1) * size + k] = from[i * size + k]
      return new BufferAttribute(to, size)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', twice(places, 3))
    geometry.setAttribute('aColor', twice(colors, 3))
    geometry.setAttribute('aAbs', twice(brightness, 1))
    geometry.setAttribute('aEnd', new BufferAttribute(Float32Array.from({ length: brightness.length * 2 }, (_, i) => i % 2), 1))
    this.streaks = new LineSegments(geometry, new ShaderMaterial({
      vertexShader: STREAK_VERTEX, fragmentShader: STREAK_FRAGMENT, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uEye: { value: new Vector3() }, uTrail: { value: new Vector3() }, uLift: { value: 0 }, uFade: { value: 0 } },
    }))
    this.streaks.renderOrder = -9
    this.streaks.frustumCulled = false
    this.streaks.visible = false
    this.scene.add(this.streaks)
    void this.renderer.compileAsync(this.streaks, this.camera, this.scene)
  }
  private drawStreaks(eye: Vec, fade: number, lift: number) {
    const lines = this.streaks, was = this.lastEye
    this.lastEye = eye
    if (!lines) return
    const u = lines.material.uniforms, trail = u.uTrail.value as Vector3
    // As if every frame were exposed for a tenth of a second.
    const k = was && this.paced > 0 && this.flight ? 100 / this.paced / LY : 0
    trail.lerp(new Vector3(was ? (eye[0] - was[0]) * k : 0, was ? (eye[1] - was[1]) * k : 0, was ? (eye[2] - was[2]) * k : 0), 0.4)
    lines.visible = fade > 0.01 && trail.lengthSq() > 1e-6 && !reducedMotion()
    u.uEye.value.set(eye[0] / LY, eye[1] / LY, eye[2] / LY)
    u.uFade.value = fade * 0.8
    u.uLift.value = lift
  }

  private drawStars(eye: Vec) {
    const far = length(eye) / LY
    this.drawStreaks(eye, 1 - smooth(2500, 15_000, far), 5.5 * smooth(0.5, 60, this.distance / LY))
    if (this.starPoints) {
      const u = this.starPoints.material.uniforms
      u.uEye.value.set(eye[0] / LY, eye[1] / LY, eye[2] / LY)
      u.uLift.value = 5.5 * smooth(0.5, 60, this.distance / LY)
      u.uFade.value = (1 - smooth(2500, 15_000, far)) * this.veil
      this.starPoints.visible = far < 15_000
    }
    // Everything sent out on the chosen day has got this far by now.
    const years = (Date.now() - this.time) / YEAR_MS, centre = sub([0, 0, 0], eye)
    const alpha = years > 0.02 ? smooth(0.08, 0.5, far) * (0.35 + 0.65 * smooth(0.02, 0.2, Math.abs(far - years) / years)) * (1 - smooth(years * 60, years * 400, far)) : 0
    this.bubble.visible = alpha > 0.01
    this.bubble.position.set(...centre)
    this.bubble.scale.setScalar(Math.max(1, years * LY))
    this.bubble.material.uniforms.uAlpha.value = alpha
    const up = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion), r = years * LY
    const top = this.project([centre[0] + up.x * r, centre[1] + up.y * r, centre[2] + up.z * r])
    const show = getState().labels && !this.film && alpha > 0.3 && far > years * 1.05 && top.front && top.y > 84 && top.y < this.size[1] - 80
    this.bubbleLabel.style.visibility = show ? 'visible' : 'hidden'
    if (show) {
      this.bubbleLabel.textContent = `Light from ${new Date(this.time).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })} has reached this far`
      this.bubbleLabel.style.transform = `translate(${Math.round(top.x)}px, ${Math.round(top.y - 24)}px) translateX(-50%)`
    }
  }

  private async addBelt() {
    try {
      const floats = new Float32Array(await (await fetch('/data/belt.bin')).arrayBuffer())
      const count = floats.length / 7
      const orbit = new Float32Array(count * 4), turn = new Float32Array(count * 3)
      for (let i = 0; i < count; i++) {
        const [a, e, inc, node, peri, m0, group] = floats.subarray(i * 7, i * 7 + 7)
        orbit.set([a, e, inc, node], i * 4)
        turn.set([m0, peri, group], i * 3)
      }
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3))
      geometry.setAttribute('aOrbit', new BufferAttribute(orbit, 4))
      geometry.setAttribute('aTurn', new BufferAttribute(turn, 3))
      this.belt = new Points(geometry, new ShaderMaterial({
        vertexShader: BELT_VERTEX, fragmentShader: BELT_FRAGMENT, transparent: true, depthWrite: false,
        uniforms: { uDays: { value: 0 }, uDpr: { value: this.dpr }, uAlpha: { value: 0 }, uSunAt: { value: new Vector3() } },
      }))
      this.belt.frustumCulled = false
      this.scene.add(this.belt)
      this.dirty = true
    } catch { /* The belt is decoration; everything else still works. */ }
  }

  // ---- Moving around ----

  exists = (id: string) => this.nodes.get(id)?.here ?? (this.worlds.has(id) || (this.catalogue?.byId.has(id) ?? false))
  known = (id: string) => this.nodes.get(id)?.body ?? BODY.get(id) ?? this.star(id)?.body
  /** Planets of other stars by name. */
  findWorlds(q: string) { const out: World[] = []; if (q.length > 1) for (const w of this.worlds.values()) if (w.name.toLowerCase().includes(q)) { out.push(w); if (out.length > 40) break } return out }
  /** Named stars whose name contains the text, best known first. */
  findStars(q: string) { const starts = (s: Star) => s.name.toLowerCase().startsWith(q) || Boolean(s.alias?.toLowerCase().startsWith(q)); return (this.catalogue?.named ?? []).filter((s) => `${s.name} ${s.alias ?? ''}`.toLowerCase().includes(q)).sort((a, b) => Number(starts(b)) - Number(starts(a)) || a.mag - b.mag) }
  starInfo = (id: string) => this.catalogue?.byId.get(id)
  /** The days a craft, comet or asteroid has a recorded path for. */
  span = (id: string) => pathSpan(id)
  distanceBetween(a: string, b: string): number | null {
    const x = this.nodes.get(a), y = this.nodes.get(b)
    return x?.here && y?.here ? length(sub(x.at, y.at)) : null
  }
  /** The planet a craft is close enough to for its gravity to matter. */
  host(id: string): string | null {
    const node = this.nodes.get(id)
    if (!node) return null
    if (node.body.parent) return node.body.parent
    if (node.body.kind !== 'craft') return null
    for (const planet in REACH) if (length(sub(node.at, this.nodes.get(planet)!.at)) < REACH[planet]) return planet
    return null
  }

  /** Space taken up by panels, in px. Negative values push the subject the other way. */
  setInsets(right: number, bottom: number, snap = false) {
    const body = this.nodes.get(getState().focus)?.body
    const framed = body && Math.abs(this.goal / this.framing(body) - 1) < 0.02
    Object.assign(this.insets, { right, bottom }, snap ? { x: right, y: bottom } : {})
    if (framed && !this.flight) this.goal = this.framing(body)
    this.touch()
  }

  private smallest(body: Body) { return body.id === 'earth' && this.streets && !this.film ? body.radiusKm + 0.15 : body.kind === 'deep' ? body.radiusKm * (this.deep.get(body.id)?.shape ? 0.045 : 0.25) : body.sizeM ? (body.sizeM / 1000) * 0.9 : body.radiusKm * (hasCloseUp(body.id) ? 1.035 : body.kind === 'planet' || body.kind === 'moon' ? 1.12 : 1.5) }

  /** Share of the view's height that no panel covers. */
  private room() {
    const [w, h] = this.size
    return clamp(Math.min(h - Math.abs(this.insets.bottom), w - Math.abs(this.insets.right)) / h, 0.25, 1)
  }

  private framing(body: Body): number {
    const room = this.room()
    if (body.kind === 'comet') {
      // Near the Sun a comet is all tail, so stand back far enough to see it.
      const long = tailKm(length(this.nodes.get(body.id)!.at))
      if (long) return (long * 0.75) / HALF_TAN / room
    }
    const radius = body.id === 'saturn' ? 137_000 : body.sizeM ? body.sizeM / 2000 : body.radiusKm
    return (radius / HALF_TAN / room) * (body.id === 'saturn' ? 1.25 : this.deep.get(body.id)?.kind === 'home' ? 1.42 : this.deep.get(body.id)?.shape ? 1.12 : 1.45)
  }

  flyTo(id: string, aim: Aim = {}): void {
    if (this.grounded) return aim.instant ? (this.drop(), this.flyTo(id, aim)) : this.leave(() => this.flyTo(id, aim))
    if ((this.landing || this.going) && !aim.landing) this.drop()
    const node = this.nodes.get(id) ?? this.star(id)
    if (!node?.here) return
    if (this.systems.has(id)) this.openSystem(id)
    const now = this.time
    if (aim.sunlit && aim.when === undefined) aim = { ...aim, when: this.litTime(node) }
    // Look at things the way they will stand on arrival.
    if (aim.when !== undefined) { this.time = clamp(aim.when, FIRST_TIME, LAST_TIME); this.place() }
    const w1 = clamp(aim.distance ?? (aim.radius ? (aim.radius / HALF_TAN / this.room()) * 1.2 : this.framing(node.body)), this.smallest(node.body), FARTHEST)
    const view = this.bestView(node, aim)
    if (aim.when !== undefined && !aim.instant && !reducedMotion() && Math.abs(this.time - now) > 60_000) {
      this.warp = { from: now, to: this.time, start: this.clock, duration: (aim.duration ?? 2500) * 0.8, ease: glide }
      this.time = now
      this.place()
    }
    const yaw1 = Math.atan2(view[0], view[2]), pitch1 = clamp(Math.asin(view[1]), -1.45, 1.45)
    const settle = () => { this.distance = this.goal = w1; this.yaw = yaw1; this.pitch = pitch1; this.anchor = add(node.at, this.pivot); this.flight = null }
    if (id !== getState().focus) setState({ light: this.deep.get(id)?.shape?.views[0][0] ?? 'photo' })
    this.pivot = aim.pivot ?? [0, 0, 0]
    const goal = add(node.at, this.pivot)
    setState({ focus: id })
    if (this.deep.get(id)?.shape) this.globeOf(id).load?.()
    this.spin = [0, 0]
    this.touch()
    if (aim.instant || reducedMotion()) return settle()
    // Van Wijk's zoom path: pull back, cross, and dive in, at a steady apparent speed whatever the scale.
    const w0 = this.distance, span = Math.max(length(sub(goal, this.anchor)), w1 * 1e-6)
    const r = (w: number, sign: 1 | -1) => -Math.asinh((w1 * w1 - w0 * w0 + sign * RHO ** 4 * span * span) / (2 * w * RHO * RHO * span))
    let r0 = r(w0, 1), r1 = r(w1, -1), long = (r1 - r0) / RHO
    if (!Number.isFinite(long) || span < Math.min(w0, w1) * 1e-3) { r0 = NaN; r1 = NaN; long = Math.abs(Math.log(w1 / w0)) / RHO }
    let turn = yaw1 - this.yaw
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI
    const duration = aim.duration ?? clamp(900 + long * 170, 1100, node.body.kind === 'distant' || node.body.kind === 'exoplanet' || node.body.kind === 'deep' || w0 > LY / 50 ? 7000 : 4600), soft = aim.duration ? glide : ease
    const still = aim.pace ? clamp((aim.pace * duration * (w1 - node.body.radiusKm)) / (w1 * RHO * long), 0, 0.6) : 0
    this.flight = {
      ease: still ? (x) => soft(x) + still * (x * x * x - x * x) : soft,
      from: sub(this.anchor, this.nodes.get('sun')!.at), fromNode: 'sun', to: id, start: this.clock, duration,
      r0, r1, w0, w1, span, length: long, yaw0: this.yaw, yaw1: this.yaw + turn, pitch0: this.pitch, pitch1,
    }
  }

  /** Where a thing's daylight comes from. */
  private lamp(node: Node): Vec { return node.body.kind === 'exoplanet' ? this.nodes.get(node.body.parent!)?.at ?? [0, 0, 0] : [0, 0, 0] }

  /** Looks at the sunlit side, with the parent planet in the background when there is one. */
  private bestView(node: Node, aim: Aim): Vec {
    if (aim.direction) return unit(aim.direction)
    if (aim.lat !== undefined && node.axes) return unit(add(surfacePoint(node.axes, aim.lat, aim.lon!), [0, 0.12, 0]))
    // As seen from Earth, because that is the side in the photo. Our own galaxy is best from above.
    if (node.body.kind === 'deep') return node.body.id === 'deep-milky-way' ? unit(add(scale(GALAXY_NORTH, 0.75), scale(GALAXY_CENTRE, -0.8))) : this.outOf(node, this.deep.get(node.body.id)?.shape ? asideOf(this.deep.get(node.body.id)!.shape!) : [0, 0, 1])
    // From the far side of another star, the Sun is one of the lights behind it.
    if (node.body.kind === 'distant') { const out = unit(node.at), left = unit(cross([0, 1, 0], out)); return unit([out[0] + left[0] * 0.37, out[1] - 0.1, out[2] + left[2] * 0.37]) }
    if (node.body.id === 'sun') return unit(add(unit(sub(this.nodes.get('earth')!.at, node.at)), [0, 0.02, 0]))
    const source = this.lamp(node)
    const sun = unit(sub(source, node.at))
    const side = unit(cross([0, 1, 0], sun))
    // Webb keeps its back to the Sun, so its golden mirror only shows from the shaded side.
    if (node.body.id === 'webb') { const over = cross(side, sun); return unit([0, 1, 2].map((i) => side[i] - sun[i] * 0.55 + over[i] * 0.4) as Vec) }
    if (node.body.kind === 'comet' && tailKm(length(node.at))) return unit([side[0], 0.35, side[2]])
    const lit = unit([sun[0] + side[0] * 0.75, sun[1] + 0.28, sun[2] + side[2] * 0.75])
    if (node.body.kind === 'exoplanet') return lit
    const host = this.host(node.body.id)
    if (!host || node.body.kind === 'moon') return lit
    const parent = this.nodes.get(host)!
    const away = unit(sub(node.at, parent.at))
    if (node.body.kind !== 'satellite' && parent.body.radiusKm / length(sub(node.at, parent.at)) < 0.008 && node.body.kind !== 'flyby') return lit
    const tilt = unit(cross(away, sun))
    // Low satellites: look along the horizon, so both the ground and the sky are in view.
    if (node.body.kind === 'satellite') {
      const level = unit(sub(sun, scale(away, dot(sun, away))))
      return unit(add(add(scale(away, 0.36), scale(tilt, 0.72)), scale(level, 0.5)))
    }
    return unit([away[0] + tilt[0] * 0.3 + sun[0] * 0.25, away[1] + tilt[1] * 0.3 + sun[1] * 0.25, away[2] + tilt[2] * 0.3 + sun[2] * 0.25])
  }

  /** When, on this day, a satellite starts its way over sunlit ground. The clock runs fast, so the next ten minutes count too. */
  private litTime(node: Node): number | undefined {
    if (node.body.kind !== 'satellite') return undefined
    // Satellites are placed around where Earth is now, whatever time you ask for.
    const start = Math.floor(this.time / DAY_MS) * DAY_MS, home = this.nodes.get('earth')!.at, noon = unit(scale(home, -1))
    const height = (t: number) => { const at = node.move(t); return at ? dot(unit(sub(at, home)), noon) : -1 }
    let best: number | undefined, least = 0.6
    for (let t = start; t < start + DAY_MS - 600_000; t += 120_000) {
      // At noon the ground would have no shadows.
      const off = Math.abs(Math.min(height(t), height(t + 600_000)) - 0.76)
      if (off < least) { least = off; best = t }
    }
    return best
  }

  // ---- Standing on the ground ----

  /** The ground being flown to or stood on. */
  ground: Ground | Fall | Streets | null = null
  /** On the way there, but still over the globe. */
  private landing: Landing | null = null
  /** The camera belongs to the ground. */
  private grounded: boolean = false
  /** How much of the stars is left to see: daylight drowns them. */
  private veil = 1
  private marks: HTMLSpanElement[] = []

  /** Flies to a site and goes down to stand there at a moment in time. */
  async land(site: LandingSite, when: number) {
    this.going = null
    if (this.grounded && this.ground?.site.id === site.id) return this.goTo(when)
    if (this.grounded) return this.leave(() => void this.land(site, when))
    this.drop()
    const landing: Landing = { site, ready: false, since: Infinity }
    this.landing = landing
    setState({ landed: { site: site.id, stage: 'going' }, pin: null, rate: 1 })
    const windy = !!airOf(site), code = windy ? import('../ground/fall') : import('../ground/ground'), plan = windy ? null : fetch(`/ground/${site.id}.json`).then((r) => { if (!r.ok) throw new Error('No ground'); return r.json() as Promise<Plan> })
    const { up } = frameAt(site, when), body = this.nodes.get(site.body)!.body
    this.flyTo(site.body, { direction: up, distance: body.radiusKm + handoverOf(site) / 1000, when, landing: true })
    try {
      const [made, map] = await Promise.all([code, plan])
      if (this.landing !== landing) return
      this.ground = 'Fall' in made ? new made.Fall(this.renderer, site, this.sharp, reducedMotion()) : new made.Ground(this.renderer, site, map!, this.sharp, reducedMotion())
      this.ground.onUp = () => this.leave()
      this.ground.layers.aim(...this.ground.spot(when))
      await this.ground.ready.catch(() => { /* The ground is worth seeing without its models. */ })
      landing.ready = true
      landing.since = performance.now()
    } catch {
      if (this.landing !== landing) return
      this.drop()
      setState({ landed: { site: site.id, stage: 'failed' } })
    }
    this.touch()
  }

  /** Which way the ground view has to be turned to match the way space is held. */
  private levelYaw(site: LandingSite): number { const { east, south } = frameAt(site, this.time); return Math.atan2(-east[1], -south[1]) }

  private touchDown() {
    const l = this.landing, g = this.ground
    if (!l?.ready || !g || this.grounded || this.flight || this.warp) return
    // Wait for the wide pictures, but not forever.
    if (!g.layers.settled(3) && performance.now() - l.since < 8000) return
    this.grounded = true
    this.landing = null
    g.descend(this.clock, this.levelYaw(l.site), this.time, this.here(g, scale(this.nodes.get(l.site.body)!.at, -1)), this.room())
    setState({ landed: { site: l.site.id, stage: 'down' } })
    this.marks = l.site.landmarks.map((m) => { const el = document.createElement('span'); el.className = 'landmark'; el.textContent = m.name; this.labels.append(el); return el })
  }

  // ---- Down to the streets ----

  streets: Streets | null = null
  private streetsCode: Promise<void> | null = null
  /** A place on Earth being flown to, and from how far away to look at it. */
  private going: Goal | null = null
  private towns = new Map<string, HTMLSpanElement>()

  private openStreets() {
    return (this.streetsCode ??= Promise.all([import('../streets/streets'), fetch('/api/streets').then((r) => r.json() as Promise<{ photos: boolean }>).catch(() => ({ photos: false }))]).then(([{ Streets }, { photos }]) => {
      if (this.stopped) return
      this.streets = new Streets(this.renderer, this.sharp, reducedMotion(), photos)
      this.streets.onUp = () => this.rise()
      this.touch()
    }).catch((error) => { console.error(error); this.streetsCode = null }))
  }

  /** Flies to any place on Earth and goes down to look at it. */
  visit(place: Goal) {
    if (this.grounded && this.ground === this.streets && this.streets) { this.streets.goTo(place, place.dist, this.clock); return this.touch() }
    if (this.grounded) return this.leave(() => this.visit(place))
    this.drop()
    void this.openStreets()
    const node = this.nodes.get('earth')!
    this.flyTo('earth', { direction: surfacePoint(axesAt('earth', this.time), place.lat, place.lon), distance: node.body.radiusKm + (HANDOVER * 0.985) / 1000, landing: true, pace: PACE })
    this.going = place
    setState({ landed: { site: 'streets', stage: 'going' }, pin: null, rate: 1 })
  }

  /** Near the Earth: gets the map ready, and hands over to it once you are low enough. */
  private approach() {
    const node = this.nodes.get('earth')
    if (this.film || this.grounded || this.landing || this.warp || getState().focus !== 'earth' || !node?.axes || (this.flight && !this.going)) return
    const height = (this.distance - node.body.radiusKm) * 1000, near = this.going ?? latLon(node.axes, this.direction())
    if (this.pivot.some((x) => x !== 0) || (height > 1_900_000 && !this.going)) return
    if (!this.streets) return void this.openStreets()
    const s = this.streets, down = height <= HANDOVER * 1.002 && this.goal <= this.distance * 1.0005 && !this.flight
    s.expect(this.going)
    if (!down) {
      s.prepare(near, Math.max(height, HANDOVER))
      s.hold(this.levelYaw(s.site))
      return s.warm(this.camera.projectionMatrix, this.clock, this.time, this.size as [number, number])
    }
    s.enter(near, height, (this.goal - node.body.radiusKm) * 1000, this.toward)
    this.toward = null
    this.grounded = true
    this.ground = s
    this.closing?.abort()
    setState({ landed: { site: 'streets', stage: 'down' }, pin: null })
    if (this.going) { s.goTo(this.going, this.going.dist, this.clock, PACE); this.going = null }
  }

  /** Back from the map to the globe, without a jump. */
  private rise() {
    const s = this.streets
    if (!s || this.ground !== s) return
    const at = s.pose().at, up = unit(at), node = this.nodes.get('earth')!
    this.drop()
    this.anchor = node.at
    this.pivot = [0, 0, 0]
    this.yaw = Math.atan2(up[0], up[2])
    this.pitch = Math.asin(up[1])
    this.distance = length(at)
    this.goal = Math.max(this.distance * 1.03, node.body.radiusKm + (HANDOVER * 1.15) / 1000)
    this.touch()
  }

  private placeTowns(s: Streets) {
    const on = getState().labels, taken: { x: number; y: number }[] = [], seen = new Set<string>()
    s.label(on)
    for (const n of s.names) {
      const key = `${n.name}|${n.kind}`, free = on && n.show && !!n.name && !seen.has(key) && !taken.some((t) => Math.abs(t.x - n.x) < 110 && Math.abs(t.y - n.y) < 24)
      if (!free) continue
      seen.add(key)
      taken.push(n)
      let el = this.towns.get(key)
      if (!el) { el = document.createElement('span'); el.className = `town town-${/city|town/.test(n.kind) ? 'big' : 'small'}`; el.textContent = n.name; this.labels.append(el); this.towns.set(key, el) }
      el.style.transform = `translate(${Math.round(n.x)}px, ${Math.round(n.y)}px) translate(-50%, -50%)`
    }
    for (const [key, el] of this.towns) if (!seen.has(key)) { el.remove(); this.towns.delete(key) }
  }

  /** Takes off, and goes on to something else if asked. */
  leave(then?: () => void) {
    const g = this.ground
    if (!g || !this.grounded) { this.drop(); return then?.() }
    if (g === this.streets) {
      setState({ landed: { site: 'streets', stage: 'up' } })
      this.streets.climb(this.clock, () => { this.rise(); if (then) then(); else this.flyTo('earth', { direction: this.direction() }) }, !!then)
      return this.touch()
    }
    setState({ landed: { site: g.site.id, stage: 'up' } })
    g.ascend(this.clock, this.levelYaw(g.site), () => {
      const { up } = frameAt(g.site, this.time), node = this.nodes.get(g.site.body)!
      this.drop()
      this.anchor = node.at
      this.pivot = [0, 0, 0]
      this.yaw = Math.atan2(up[0], up[2])
      this.pitch = Math.asin(up[1])
      if (then) then(); else this.flyTo(g.site.body, { direction: up })
    }, then ? 3500 : 6500)
    this.touch()
  }

  /** Puts the ground away at once. */
  private drop() {
    this.landing = null
    this.grounded = false
    this.veil = 1
    this.ground?.dispose()
    this.ground = null
    if (this.going) this.streets?.expect(null)
    this.going = null
    this.towns.forEach((el) => el.remove())
    this.towns.clear()
    this.marks.forEach((el) => el.remove())
    this.marks = []
    if (getState().landed) setState({ landed: null })
  }

  /** A direction in space, as east, up and south where you stand. */
  private here(g: Ground | Fall | Streets, v: Vec): Vec { const { east, up, south } = g.pose(), u = unit(v); return [dot(u, east), dot(u, up), dot(u, south)] }
  /** Turns the view on the ground to something in the sky. False when it is below the horizon. */
  lookUp(id: string): boolean {
    const g = this.ground, node = this.nodes.get(id)
    if (!g || !node) return false
    const v = this.here(g, sub(node.at, this.nodes.get(g.site.body)!.at))
    if (v[1] < 0.01) return false
    g.lookAt(v)
    this.touch()
    return true
  }
  /** How high something stands above the ground's horizon, in degrees. */
  heightOf(id: string): number { const g = this.ground, node = this.nodes.get(id); return g && node ? Math.asin(clamp(this.here(g, sub(node.at, this.nodes.get(g.site.body)!.at))[1], -1, 1)) * 57.2958 : -90 }

  private turned = new Quaternion()
  private basis = new Matrix4()
  /** The same as steering, but from the ground. Returns where the eye is. */
  private stand(g: Ground | Fall | Streets, dt: number): Vec {
    if (g === this.streets) this.streets.hold(this.levelYaw(g.site))
    g.update(this.clock, dt, this.time)
    const { east, up, south, at } = g.pose()
    this.basis.set(east[0], up[0], south[0], 0, east[1], up[1], south[1], 0, east[2], up[2], south[2], 0, 0, 0, 0, 1)
    this.camera.quaternion.copy(this.turned.setFromRotationMatrix(this.basis)).multiply(g.camera.quaternion)
    this.anchor = this.nodes.get(g.site.body)!.at
    this.distance = this.goal = length(at)
    this.lens = HALF_TAN + (0.5 - HALF_TAN) * g.lens
    this.rush = this.flow = 0
    this.veil = g.veil
    return add(this.anchor, at)
  }

  private placeMarks(g: Ground | Fall | Streets) {
    const on = getState().labels, taken: { x: number; y: number }[] = []
    g.placeMarks(...(this.size as [number, number])).forEach((m, i) => {
      const el = this.marks[i]
      // From high up they all sit on one spot, and then one name is enough.
      const free = m.show && !taken.some((t) => Math.abs(t.x - m.x) < 130 && Math.abs(t.y - m.y) < 20)
      if (free) taken.push(m)
      el.style.visibility = on && free ? 'visible' : 'hidden'
      if (free) el.style.transform = `translate(${Math.round(m.x)}px, ${Math.round(m.y)}px)`
    })
  }

  zoom(factor: number, at?: [number, number]) {
    if (this.grounded) { this.ground!.zoom(factor, at && [(at[0] / this.size[0]) * 2 - 1, 1 - (at[1] / this.size[1]) * 2]); return this.touch() }
    const node = this.nodes.get(getState().focus)!, { body } = node, middle = body.id === 'earth' ? body.radiusKm : 0
    this.toward = factor < 1 && at && middle && !this.flight && this.pivot.every((x) => x === 0) ? this.spotAt(node, ...at) : null
    // The Earth is a place to go down to, so there a step is a share of your height and not of the way to its middle.
    this.goal = clamp(middle + Math.max(1, this.goal - middle) * factor, this.smallest(body), FARTHEST)
    this.touch()
  }
  /** The spot on the Earth that you point at while you zoom in. It stays under the pointer, like on any map. */
  private toward: Spot | null = null
  private follow(node: Node, before: number) {
    if (!this.toward || !node.axes) return
    const r = node.body.radiusKm, now = this.direction(), spot = surfacePoint(node.axes, this.toward.lat, this.toward.lon), angle = Math.acos(clamp(dot(now, spot), -1, 1))
    // The line of sight keeps its angle, and meets the ball closer to the middle as you come down.
    const sight = Math.atan2(r * Math.sin(angle), before - r * Math.cos(angle)), next = Math.asin(Math.min(1, (this.distance * Math.sin(sight)) / r)) - sight, turn = angle - next
    if (angle < 1e-7 || turn <= 0) return
    const to = add(scale(now, Math.sin(next) / Math.sin(angle)), scale(spot, Math.sin(turn) / Math.sin(angle)))
    this.yaw = Math.atan2(to[0], to[2])
    this.pitch = clamp(Math.asin(clamp(to[1], -1, 1)), -1.5, 1.5)
  }
  orbitBy(yaw: number, pitch: number) { if (this.grounded) { this.ground!.drag(-yaw * 160, pitch * 160, false); return this.touch() } this.spin[0] += yaw; this.spin[1] += pitch; this.touch() }

  /** Lets a film take over: names go, and orbits show only when it wants them. Null gives everything back. */
  setFilm(film: { orbits: boolean } | null) { if (film) this.drop(); this.film = film; if (!film) this.setDrift([0, 0, 0]); this.touch() }
  /** Keeps the camera moving slowly instead of standing still. */
  setDrift(drift: Drift) { this.driftGoal = reducedMotion() ? [0, 0, 0] : drift; this.touch() }
  /** Stops the clock behind flights and time, and starts it again. You can still look around. */
  hold(on: boolean) { this.held = on; this.touch() }
  get flying() { return this.flight !== null }
  /** Fetches what a coming flight will need, so it doesn't stutter on arrival. */
  ready(id: string) {
    if (!(this.nodes.get(id) ?? this.star(id))) return
    if (this.worldsOf(id).length) { worldsReady(); zoneReady() }
    const globe = this.globeOf(id)
    if (globe.load) globe.load()
    else void this.renderer.compileAsync(globe.root, this.camera, this.scene)
  }
  /** Makes the shaders for a flight through the solar system while little else is going on. Its first seconds would stutter otherwise. */
  warm() {
    for (const id of ['sun', 'moon', 'mars', 'saturn']) this.globeOf(id)
    void this.renderer.compileAsync(this.scene, this.camera)
  }
  /** The side something is best seen from, as a direction out of it. */
  viewOf(id: string): Vec { const node = this.nodes.get(id) ?? this.star(id); return node ? this.bestView(node, {}) : this.direction() }
  get galaxyCount() { return this.galaxies?.geometry.getAttribute('position').count ?? 0 }
  /** How many stars of this map lie within so many light-years of home. */
  starsWithin(ly: number) { const c = this.catalogue; let n = 0; if (c) for (let i = 0; i < c.count; i++) if (Math.hypot(c.at[i * 3], c.at[i * 3 + 1], c.at[i * 3 + 2]) <= ly) n++; return n }

  /** Runs time to another moment, fast enough to watch the planets whirl. A given duration, in ms, makes a show of it. */
  goTo(time: number, then?: () => void, duration?: number) {
    const to = clamp(time, FIRST_TIME, LAST_TIME)
    this.touch()
    const days = Math.abs(to - this.time) / DAY_MS
    if (reducedMotion() || days < 0.5) { this.time = to; this.warp = null; this.place(); then?.(); return }
    this.warp = { from: this.time, to, start: this.clock, duration: duration ?? clamp(500 + Math.log10(days + 1) * 330, 600, 1900), then, ease: duration ? settleLate : ease }
  }
  /** Jumps without the ride, for dragging along the timeline. */
  scrub(time: number) { this.time = clamp(time, FIRST_TIME, LAST_TIME); this.warp = null; this.touch() }
  get warping() { return this.warp !== null }
  /** How fast the years are going by, from 0 to 1. Nothing at both ends of a jump and most in the middle. */
  get rewind() { const w = this.warp; return w ? Math.sin(Math.PI * clamp((this.clock - w.start) / w.duration, 0, 1)) : 0 }
  /** Ends a ride through time at once, where it was going. */
  arrive() { const w = this.warp; if (!w) return; this.warp = null; this.time = w.to; this.place(); w.then?.() }

  snapshot(): HTMLCanvasElement { this.dirty = true; this.render(performance.now()); return this.canvas }

  // ---- Every frame ----

  private touch() { this.touched = performance.now(); this.dirty = true }

  private place() {
    for (const node of this.nodes.values()) {
      const at = node.move(this.time)
      node.here = at !== null
      if (!at) continue
      node.at = at
    }
    // Daily samples can cut the corner of a very low pass, so keep craft out of the clouds.
    for (const node of this.nodes.values()) {
      if (!node.here) continue
      const { kind, parent, id } = node.body
      if (kind === 'craft') for (const planet in REACH) {
        const p = this.nodes.get(planet)!, off = sub(node.at, p.at), gap = length(off), low = p.body.radiusKm * 1.25
        if (gap < low) { const u = unit(off); node.at = add(p.at, [u[0] * low, u[1] * low, u[2] * low]) }
      }
      node.axes = id === 'sun' || id === 'moon' || PLANETS[id] ? axesAt(id, this.time) : kind === 'moon' ? lockedAxes(id, sub(node.at, this.nodes.get(parent!)!.at)) : null
    }
  }

  private loop = (now: number) => {
    if (this.stopped) return
    this.frame = requestAnimationFrame(this.loop)
    const { playing, rate } = getState()
    const lively = this.going || this.flight || this.warp || this.landing || (this.grounded && this.ground!.lively) || this.pointers.size || now - this.touched < 1500 || (playing && Math.abs(rate) > 1) || this.drift.some((d) => Math.abs(d) > 1e-5) || this.driftGoal.some((d) => d !== 0)
    // At rest nothing moves faster than the hands of a clock, so half the frames are enough.
    if (!lively && !this.dirty && now - this.last < (playing ? 32 : 250)) return
    this.render(now, lively ? 1 : 0)
  }

  private render(now: number, lively = 0) {
    const passed = Math.min(100, now - this.last), dt = this.held ? 0 : passed
    this.clock += dt
    this.paced = dt
    if (lively && now - this.last < 200) {
      this.slow = now - this.last > 25 ? this.slow + 1 : Math.max(0, this.slow - 0.5)
      if (this.slow > 45 && this.dpr > 0.9) { this.dpr = Math.max(0.85, this.dpr - 0.25); this.slow = 0; this.resize() }
    }
    this.last = now
    this.dirty = false
    const before = this.time
    const { playing, rate } = getState()
    if (this.warp) {
      const w = this.warp, f = clamp((this.clock - w.start) / w.duration, 0, 1)
      this.time = w.from + (w.to - w.from) * w.ease(f)
      if (f === 1) { this.warp = null; this.time = w.to; this.place(); w.then?.() }
    } else if (playing) {
      this.time = clamp(this.time + dt * rate, FIRST_TIME, LAST_TIME)
      if (this.time === FIRST_TIME || this.time === LAST_TIME) setState({ playing: false })
    }
    if (this.time !== before || !this.tick) this.place()
    this.speed += ((dt ? Math.abs(this.time - before) / dt : 0) - this.speed) * 0.25

    const was = this.anchor, back = this.distance
    let eye: Vec, g = this.grounded ? this.ground : null
    const dir = this.direction()
    if (g) eye = this.stand(g, passed)
    // Take-off may have ended in this very frame.
    g = this.grounded ? this.ground : null
    if (!g) {
      this.steer(now, dt, passed)
      this.feel(dt, was, back)
      Object.assign(dir, this.direction())
      eye = [this.anchor[0] + dir[0] * this.distance, this.anchor[1] + dir[1] * this.distance, this.anchor[2] + dir[2] * this.distance]
    }
    const slide = Math.min(1, passed * (this.film ? 0.0022 : 0.008))
    this.insets.x += (this.insets.right - this.insets.x) * slide
    this.insets.y += (this.insets.bottom - this.insets.y) * slide
    if (Math.abs(this.insets.right - this.insets.x) + Math.abs(this.insets.bottom - this.insets.y) > 0.5) this.dirty = true
    const [w, h] = this.size
    this.camera.far = Math.max(1e12, this.distance * 60)
    this.camera.fov = (Math.atan(this.lens) * 360) / Math.PI
    this.camera.setViewOffset(w, h, this.insets.x / 2, this.insets.y / 2, w, h)
    if (!g) this.camera.lookAt(-dir[0], -dir[1], -dir[2])
    this.camera.updateMatrixWorld()

    this.draw(eye!, now / 1000)
    if (g) {
      const at = this.nodes.get(g.site.body)!.at, globe = this.nodes.get(g.site.body)!.globe
      if (globe && g.hidesGlobe) globe.root.visible = false
      this.renderer.render(this.scene, this.camera)
      g.draw(this.here(g, scale(at, -1)), g.site.body === 'moon' || g.site.body === 'earth' ? this.here(g, sub(this.nodes.get(g.site.body === 'moon' ? 'earth' : 'moon')!.at, at)) : null, this.camera.projectionMatrix)
      this.placeMarks(g)
      if (g === this.streets) this.placeTowns(this.streets)
    } else this.renderer.render(this.scene, this.camera)
    if (this.landing) this.touchDown()
    this.approach()
    for (const f of this.frames) f(this.time, this.speed)
    if (this.tick % 8 === 0) this.pickStars()
    if (this.tick++ % 12 === 0) { this.report(); this.lookCloser(now) }
  }

  /** Works out how fast the view rushes by. On a long flight the lens opens up, the way speed feels. */
  private feel(dt: number, was: Vec, back: number) {
    if (dt <= 0) return
    const s = dt / 1000
    this.flow = this.flight ? (Math.abs(Math.log(this.distance / back)) + length(sub(this.anchor, was)) / Math.max(this.distance, back)) / s : 0
    const goal = smooth(1.2, 8, this.flow)
    this.rush += (goal - this.rush) * Math.min(1, dt * (goal > this.rush ? 0.004 : 0.0022))
    if (this.rush < 1e-3) this.rush = 0
    this.lens = HALF_TAN * (1 + (reducedMotion() ? 0 : 0.42 * this.rush))
    for (const i of [0, 1, 2] as const) this.drift[i] += (this.driftGoal[i] - this.drift[i]) * Math.min(1, dt * 0.0011)
    if (this.driftGoal.every((d) => d === 0) && this.drift.every((d) => Math.abs(d) < 1e-5)) this.drift = [0, 0, 0]
  }

  private close: { id: string; lat: number; lon: number; span: number; source: string } | null = null
  private closing: AbortController | null = null
  private closeAt = 0
  /** Near the Moon, Mars or Earth, fetches a sharp picture of the ground in view. */
  private lookCloser(now: number) {
    const id = getState().focus, node = this.nodes.get(id)
    const height = node ? this.distance / node.body.radiusKm : 9
    const near = node?.here && node.axes && hasCloseUp(id) && height < 2.3
    if (this.close && (!near || this.close.id !== id)) {
      this.closing?.abort()
      this.nodes.get(this.close.id)?.globe?.closeUp?.(null)
      this.close = null
    }
    const { playing, rate } = getState()
    // While time races the ground slides away faster than pictures arrive.
    if (!near || this.grounded || this.landing || this.flight || this.warp || (playing && Math.abs(rate) > 60) || now - this.closeAt < 500 || Math.abs(this.goal / this.distance - 1) > 0.02) return
    const { lat, lon } = latLon(node.axes!, this.direction())
    const view = Math.atan(HALF_TAN * Math.hypot(1, this.size[0] / this.size[1]))
    const reach = height * Math.sin(view)
    const span = Math.min(180, ((reach < 1 ? Math.asin(reach) - view : Math.acos(1 / height)) * 360 * 1.3) / Math.PI)
    const photo = getState().earthPhoto, source = id === 'earth' ? `${photo?.layer}${photo?.day}` : id
    const c = this.close
    if (c && c.source === source && Math.abs(Math.log(span / c.span)) < 0.45) {
      const east = Math.abs(((lon - c.lon + 540) % 360) - 180) * Math.cos((lat * Math.PI) / 180)
      if (Math.hypot(lat - c.lat, east) < c.span * 0.14) return
    }
    this.closeAt = now
    this.closing?.abort()
    const abort = (this.closing = new AbortController())
    this.close = { id, lat, lon, span, source }
    const wide = Math.min(360, span / Math.max(0.08, Math.cos((Math.min(89, Math.abs(lat) + span * 0.25) * Math.PI) / 180)))
    loadPatch(id, lat, lon, span, wide, this.sharp ? 2560 : 1280, abort.signal).then((patch) => {
      if (patch && !abort.signal.aborted && !this.stopped) node.globe?.closeUp?.(patch)
    }).catch(() => { /* The whole-planet map stays, and the next move tries again. */ })
  }

  private direction(): Vec { const c = Math.cos(this.pitch); return [Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c] }

  private steer(now: number, dt: number, passed = dt) {
    const target = this.nodes.get(getState().focus)
    const f = this.flight, turn = this.pointers.size ? 0 : (this.drift[0] * dt) / 1000, lift = this.pointers.size ? 0 : (this.drift[1] * dt) / 1000
    if (f && target) {
      const ease = f.ease, e = clamp((this.clock - f.start) / f.duration, 0, 1), s = ease(e) * f.length
      f.yaw0 += turn; f.yaw1 += turn; f.pitch0 = clamp(f.pitch0 + lift, -1.5, 1.5); f.pitch1 = clamp(f.pitch1 + lift, -1.5, 1.5)
      // What is left to go, not what is done: from a galaxy away the last kilometres would drown in rounding.
      let left: number
      if (Number.isNaN(f.r0)) { left = 1 - ease(e); this.distance = f.w0 * (f.w1 / f.w0) ** ease(e) } else {
        const c0 = Math.cosh(f.r0)
        this.distance = (f.w0 * c0) / Math.cosh(RHO * s + f.r0)
        const end = RHO * f.length + f.r0, now = RHO * s + f.r0
        left = clamp(((f.w0 * c0) / (RHO * RHO) / f.span) * (Math.sinh(end - now) / (Math.cosh(end) * Math.cosh(now))), 0, 1)
      }
      const end = add(target.at, this.pivot)
      this.anchor = e === 1 ? end : add(end, scale(sub(f.from, end), left))
      this.yaw = f.yaw0 + (f.yaw1 - f.yaw0) * ease(e)
      this.pitch = f.pitch0 + (f.pitch1 - f.pitch0) * ease(e)
      if (e === 1) { this.distance = f.w1; this.flight = null }
      this.goal = this.distance
      return
    }
    if (!target?.here) {
      // It landed, burned up or was not launched yet: stay put and hand over to the nearest big thing.
      if (target && !this.warp) this.moveOn(target.body.parent ?? 'earth')
      return
    }
    this.anchor = add(target.at, this.pivot)
    const before = this.distance
    this.distance *= (this.goal / this.distance) ** Math.min(1, passed * 0.011)
    if (this.distance < before) this.follow(target, before)
    if (Math.abs(this.goal / this.distance - 1) > 1e-3) this.touched = now
    if (this.drift[2] && !this.pointers.size) { const k = Math.exp((this.drift[2] * dt) / 1000); this.goal = clamp(this.goal * k, this.smallest(target.body), FARTHEST); this.distance = clamp(this.distance * k, this.smallest(target.body), FARTHEST) }
    this.yaw += this.spin[0] + turn
    this.pitch = clamp(this.pitch + this.spin[1] + lift, -1.5, 1.5)
    const keep = this.pointers.size ? 0 : 0.93 ** (passed / 16)
    this.spin = Math.abs(this.spin[0]) + Math.abs(this.spin[1]) < 1e-5 ? [0, 0] : [this.spin[0] * keep, this.spin[1] * keep]
  }

  private point = new Vector3()
  private project(rel: Vec): { x: number; y: number; front: boolean } {
    const p = this.point.set(...rel).applyMatrix4(this.camera.matrixWorldInverse)
    const front = p.z < 0
    p.applyMatrix4(this.camera.projectionMatrix)
    return { x: ((p.x + 1) / 2) * this.size[0], y: ((1 - p.y) / 2) * this.size[1], front }
  }

  private draw(eye: Vec, seconds: number) {
    const { focus } = getState(), orbits = this.grounded ? false : this.film ? this.film.orbits : getState().orbits
    const earth = this.nodes.get('earth')!.at
    const sunAt = sub([0, 0, 0], eye)
    this.light.position.set(...unit(sub([0, 0, 0], this.anchor)))
    // Turn the reflections so their Sun is where the real one is.
    const l = this.light.position
    this.scene.environmentRotation.set(-Math.asin(clamp(l.y, -1, 1)), Math.atan2(l.x, l.z), 0, 'YXZ')
    const scale = this.size[1] / 2 / this.lens
    const position = this.dots.geometry.getAttribute('position') as BufferAttribute, color = this.dots.geometry.getAttribute('aColor') as BufferAttribute, size = this.dots.geometry.getAttribute('aSize') as BufferAttribute
    let count = 0
    const home = length(eye), planets = home < STAR_SCALE * LY
    const tint = new Color()
    for (const node of this.nodes.values()) {
      const { body } = node
      if (body.kind === 'deep') {
        this.drawDeep(node, eye, scale, focus, seconds)
        if (node.px < 2.2 && node.front && this.chosen.has(body.id) && count < 120) {
          position.setXYZ(count, ...node.rel)
          tint.set(body.color)
          color.setXYZ(count, tint.r * 0.7, tint.g * 0.7, tint.b * 0.7)
          size.setX(count++, 3.4)
        }
        continue
      }
      const distant = body.kind === 'distant' || body.kind === 'exoplanet'
      if (!node.here || (!distant && !planets && body.id !== 'sun' && body.id !== focus)) {
        if (node.globe) node.globe.root.visible = false
        if (node.orbit) node.orbit.line.visible = false
        if (node.path) node.path.line.visible = false
        node.front = false
        continue
      }
      const rel = (node.rel = sub(node.at, eye))
      const far = length(rel)
      node.px = (body.radiusKm / far) * scale
      Object.assign(node, this.project(rel))
      const solid = node.px > 0.6 || (body.id === 'sun' && far < LY * 0.011) || (body.kind === 'comet' && node.px > 1e-9)
      if (solid) {
        const globe = this.globeOf(body.id)
        globe.root.visible = !this.unmade.has(globe)
        const sunKm = length(node.at)
        globe.update({ rel, sun: sunKm ? unit(sub(this.lamp(node), node.at)) : [0, 1, 0], axes: node.axes, px: node.px, seconds, toEarth: sub(earth, node.at), sunKm })
      } else if (node.globe) node.globe.root.visible = false
      const parent = body.parent ? this.nodes.get(body.parent)! : null
      const apart = parent ? Math.hypot(node.x - parent.x, node.y - parent.y) : Infinity
      if ((node.px < 2.2 || (node.globe && this.unmade.has(node.globe))) && body.id !== 'sun' && (distant ? far < LY * 0.011 : planets) && node.front && (apart > 5 || focus === body.id) && count < 120) {
        const big = body.kind === 'planet'
        // Pulled slightly towards the eye so a planet's own surface doesn't hide it.
        position.setXYZ(count, rel[0], rel[1], rel[2])
        tint.set(body.color)
        const dim = big ? 1 : body.kind === 'moon' || body.kind === 'craft' ? 0.85 : 0.75
        color.setXYZ(count, tint.r * dim, tint.g * dim, tint.b * dim)
        size.setX(count++, big ? 5.5 : body.kind === 'satellite' ? 3.4 : 4)
      }
      if (node.orbit) {
        const film = this.film ? 1.8 * smooth(1e6, 4e7, this.distance) : 1
        const lap = parent ? length(sub(node.at, parent.at)) : length(node.at)
        const near = smooth(body.radiusKm * 8, body.radiusKm * 60, far)
        const outer = parent ? 1 - smooth(lap * 40, lap * 130, length(parent.rel)) : 1
        // A film has room for the planets' own paths only, but those may shine.
        node.orbit.update(this.time, parent ? parent.rel : sunAt, orbits && (!this.film || !parent || body.kind === 'exoplanet') ? film * near * outer * (body.kind === 'exoplanet' ? 1 : 1 - smooth(4e10, 2.2e11, home)) * (parent ? 0.75 : 1) : 0)
      }
      if (node.path && parent) node.path.update(this.time, parent.rel, !this.film && !this.grounded && (orbits || focus === body.id) ? smooth(0.05, 3, far) * (focus === body.id ? 1 : 0.55) * (1 - smooth(3e7, 9e7, length(parent.rel))) : 0)
    }
    this.dots.geometry.setDrawRange(0, count)
    const host = this.system && this.nodes.get(this.system)
    if (this.zone && host) {
      const reach = this.zone.scale.x
      this.zone.position.set(...host.rel)
      this.zone.material.uniforms.uAlpha.value = orbits ? smooth(reach * 0.12, reach * 0.8, length(host.rel)) * (1 - smooth(reach * 60, reach * 200, length(host.rel))) * (focus === this.system ? 1 : 0.6) : 0
      this.zone.visible = this.zone.material.uniforms.uAlpha.value > 0.01
    }
    position.needsUpdate = color.needsUpdate = size.needsUpdate = true
    this.drawFlightPath(focus, eye)
    if (this.belt) {
      const u = this.belt.material.uniforms
      u.uDays.value = (this.time - J2000) / DAY_MS
      u.uSunAt.value.set(...sunAt)
      u.uAlpha.value = 0.75 * smooth(3e7, 3e8, this.distance) * (1 - smooth(3e10, 1.5e11, home))
      this.belt.visible = u.uAlpha.value > 0.01
    }
    this.drawStars(eye)
    this.drawGalaxies(eye)
    this.placeLabels(focus)
    this.placePins()
  }

  private route: { path: Path; id: string; host: string | null; from: number; to: number } | null = null

  /** The focused craft, comet or asteroid shows where it has been and where it goes next. */
  private drawFlightPath(focus: string, eye: Vec) {
    const node = this.nodes.get(focus)
    const span = node?.here ? pathSpan(focus) : null
    const host = span ? this.host(focus) : null
    const r = this.route
    if (r && (r.id !== focus || r.host !== host || this.time < r.from || this.time > r.to || !span)) {
      this.scene.remove(r.path.line)
      r.path.dispose()
      this.route = null
    }
    if (!span || !node) return
    if (!this.route) {
      const orbiter = node.body.kind !== 'craft'
      const window = host ? (host === 'mercury' || host === 'earth' || host === 'venus' ? 12 : 60) * DAY_MS : orbiter ? 5 * 365 * DAY_MS : Infinity
      const from = Math.max(span.from, this.time - window), to = Math.min(span.to, this.time + window)
      const steps = 2400, points: Vec[] = [], times: number[] = []
      for (let i = 0; i <= steps; i++) {
        const t = from + ((to - from) * i) / steps, p = pathAt(focus, t)
        if (!p) continue
        points.push(host ? sub(p, planetAt(host, t)) : p)
        times.push(t)
      }
      const path = new Path(points, times, this.time, node.body.color, host ? window / DAY_MS / 5 : 500, 0.12)
      const slack = Number.isFinite(window) ? window * 0.6 : Infinity
      this.route = { path, id: focus, host, from: this.time - slack, to: this.time + slack }
      this.scene.add(path.line)
    }
    const at = host ? this.nodes.get(host)!.at : ([0, 0, 0] as Vec)
    const reach = length(sub(node.at, at))
    this.route.path.update(this.time, sub(at, eye), smooth(reach * 2e-5, reach * 2e-3, length(node.rel)))
  }

  private taken: number[][] = []
  private placeLabels(focus: string) {
    const on = getState().labels && !this.film
    const [w, h] = this.size
    this.taken = []
    const order = [...this.nodes.values()].filter((n) => n.here && n.front && (n.body.kind === 'distant' || n.body.kind === 'deep' ? this.chosen.has(n.body.id) || n.body.id === focus : n.body.id === 'sun' || n.body.id === focus || length(n.rel) < STAR_SCALE * LY)).sort((a, b) =>
      Number(b.body.id === focus) - Number(a.body.id === focus) || RANK[a.body.kind] - RANK[b.body.kind] || (this.chosen.get(a.body.id) ?? 99) - (this.chosen.get(b.body.id) ?? 99) || b.body.radiusKm - a.body.radiusKm)
    // Anything large enough hides the names behind it.
    const walls = order.filter((n) => n.here && !n.body.sizeM && n.body.kind !== 'deep' && n.body.radiusKm / length(n.rel) > 0.015)
    const skyward = this.ground && this.grounded ? this.ground.pose().up : [0, 1, 0] as Vec
    const covered = (node: Node) => {
      const far = length(node.rel), line = unit(node.rel)
      return walls.some((wall) => {
        const along = dot(wall.rel, line)
        return wall !== node && along > 0 && along < far && dot(wall.rel, wall.rel) - along * along < wall.body.radiusKm ** 2
      })
    }
    // Star names only get in the way on top of the nebula you came to see.
    const cloud = this.deep.get(focus)?.shape ? this.nodes.get(focus) : undefined
    for (const node of order) {
      const { body } = node
      const parent = body.parent ? this.nodes.get(body.parent)! : null
      let show = on && node.x > -20 && node.x < w && node.y > 0 && node.y < h
      if (show && parent) show = Math.hypot(node.x - parent.x, node.y - parent.y) > Math.max(20, parent.px * 1.02) || (body.id === focus)
      if (show && parent && (body.kind === 'satellite' || body.kind === 'flyby')) show = length(parent.rel) < (body.kind === 'satellite' ? 9e5 : 6e7) || body.id === focus
      if (show && (this.grounded ? !/^(star|planet|moon)$/.test(body.kind) || body.id === focus || dot(node.rel, skyward) < length(node.rel) * 0.004 : covered(node))) show = false
      if (show && (this.veil < 0.5 && body.kind === 'distant' || this.grounded && this.ground?.closed)) show = false
      if (show && node.px > 60) show = false
      if (show && cloud && body.kind !== 'deep' && Math.hypot(node.x - cloud.x, node.y - cloud.y) < cloud.px) show = false
      const lift = Math.max(7, node.px * 0.75 + 5)
      const x = Math.round(node.x + lift), y = Math.round(node.y - 9)
      if (show) {
        const box = [x - 4, y, x + body.name.length * 7.6 + 6, y + 18]
        if (this.taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) show = false
        else this.taken.push(box)
      }
      this.move(node, node.label, show, x, y)
      node.label.classList.toggle('on', body.id === focus || body.id === this.birthday)
    }
    for (const node of this.nodes.values()) if (!order.includes(node)) this.move(node, node.label, false, 0, 0)
  }
  private move(node: { shown: boolean }, el: HTMLElement, show: boolean, x: number, y: number) {
    if (show) el.style.transform = `translate(${x}px, ${y}px)`
    if (show !== node.shown) { el.style.visibility = show ? 'visible' : 'hidden'; node.shown = show }
  }

  private placePins() {
    const crowd: number[][] = []
    for (const { pin, el } of this.pins) {
      if (this.grounded) { el.style.visibility = 'hidden'; continue }
      const node = this.nodes.get(pin.body)
      let show = false, x = 0, y = 0, quiet = false, left = false, rel: Vec | null = null, out = 0
      if (node?.here && pin.spot) { if (node.px > 110) { rel = add(node.rel, this.inside(node, pin.spot)); out = pin.look ? (SPOT_SIZE[pin.look as SpotLook] * node.px * length(node.rel)) / length(rel) : 0 } }
      else if (node?.here && node.axes && node.px > 45) {
        const up = surfacePoint(node.axes, pin.lat, pin.lon), place = add(node.rel, scale(up, node.body.radiusKm))
        if (dot(up, place) < -0.03 * length(place)) rel = place
      }
      if (rel) {
        const p = this.project(rel)
        x = Math.round(p.x); y = Math.round(p.y)
        show = p.front && x > 0 && y > (pin.spot ? 50 : 0) && x < this.size[0] && y < this.size[1]
        if (show) {
          // Near the right edge the name goes on the other side, or it would be cut off.
          const wide = pin.label.length * 7 + 18, from = (left = x + wide > this.size[0] && x > wide) ? x - wide : x
          quiet = crowd.some((c) => Math.abs(c[1] - y) < 18 && from < c[0] + c[2] && from + wide > c[0])
          if (!quiet) crowd.push([from, y, wide])
        }
      }
      el.style.visibility = show ? 'visible' : 'hidden'
      if (show) { el.style.transform = `translate(${x}px, ${y}px)`; el.classList.toggle('quiet-pin', quiet); el.classList.toggle('pin-left', left); el.classList.toggle('pin-seen', out > 26); if (pin.spot) el.style.setProperty('--out', `${Math.round(Math.max(10, out > 26 ? out * 0.75 : 0))}px`) }
    }
  }

  /** The four named stars closest to this one, and always the way home. */
  private neighbours(node: Node): string[] {
    const c = this.catalogue!, [x, y, z] = node.at.map((v) => v / LY)
    const near = c.named.filter((s) => s.id !== node.body.id)
      .map((s) => [s.id, Math.hypot(c.at[s.row * 3] - x, c.at[s.row * 3 + 1] - y, c.at[s.row * 3 + 2] - z)] as const)
      .sort((a, b) => a[1] - b[1]).slice(0, 4).map(([id]) => id)
    return [...near, 'sun']
  }

  private deepNeighbours(node: Node): string[] {
    const near = [...this.deep.values()].filter((d) => d.id !== node.body.id && d.kind !== 'burst' && (d.picture || !d.name.startsWith('Messier'))).sort((a, b) => length(sub(a.at, node.at)) - length(sub(b.at, node.at))).slice(0, 4).map((d) => d.id)
    return [...near, 'sun']
  }

  private report() {
    const { focus, playing, rate } = getState()
    const day = new Date(this.time).toISOString().slice(0, 10)
    const target = this.nodes.get(focus)
    const nearby = target?.body.kind === 'exoplanet' ? [target.body.parent!, ...this.worldsOf(target.body.parent!).filter((w) => w.id !== focus).map((w) => w.id)] : target?.body.kind === 'deep' ? this.deepNeighbours(target) : target?.body.kind === 'distant' ? this.neighbours(target) : target ? [...this.nodes.values()]
      .filter((n) => n.here && n !== target && n.body.kind !== 'distant' && n.body.kind !== 'exoplanet' && n.body.kind !== 'deep' && n.body.kind !== 'flyby' && n.body.kind !== 'satellite')
      .map((n) => ({ id: n.body.id, km: length(sub(n.at, target.at)) }))
      // Out past the planets nothing is close by.
      .filter((n) => focus === 'sun' || n.km < length(target.at) * 0.55)
      .sort((a, b) => a.km - b.km).slice(0, 4).map((n) => n.id) : []
    const same = nearby.join() === getState().nearby.join()
    setState({
      distance: this.distance, ...(same ? {} : { nearby }),
      // Loading a day's data only makes sense once time slows down enough to look at it.
      // A film stays with its own day, even when its clock runs past midnight.
      ...(this.film || this.warp || (playing && Math.abs(rate) > 90_000) ? {} : { day: day > '2034-12-31' ? '2034-12-31' : day }),
    })
  }

  private resize() {
    const box = this.canvas.parentElement!
    this.size = [Math.max(1, box.clientWidth), Math.max(1, box.clientHeight)]
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.size[0], this.size[1], false)
    this.camera.aspect = this.size[0] / this.size[1]
    this.camera.updateProjectionMatrix()
    this.scene.traverse((o) => { const u = ((o as Points).material as ShaderMaterial | undefined)?.uniforms; if (u?.uDpr) u.uDpr.value = this.dpr })
    this.dirty = true
  }

  // ---- Mouse, touch and keyboard ----

  private pick(x: number, y: number): Node | null {
    let best: Node | null = null, score = 18
    for (const node of this.nodes.values()) {
      if (!node.here || !node.front || !(node.shown || node.px > 3)) continue
      const d = Math.hypot(node.x - x, node.y - y) - Math.min(node.px, 4)
      if (d < score && node.px < 40) { score = d; best = node }
    }
    if (best) return best
    let depth = Infinity
    for (const node of this.nodes.values()) {
      if (!node.here || !node.front || node.px < 4 || (node.body.kind === 'deep' && node.px > this.size[1] * 0.3) || Math.hypot(node.x - x, node.y - y) > node.px) continue
      const far = length(node.rel)
      if (far < depth) { depth = far; best = node }
    }
    return best
  }

  private click(x: number, y: number) {
    if (this.film) return this.onTap?.()
    if (this.grounded) return this.ground!.tap((x / this.size[0]) * 2 - 1, 1 - (y / this.size[1]) * 2)
    const node = this.pick(x, y)
    if (!node) return
    if (node.body.id !== getState().focus) return this.onSelect?.(node.body.id)
    if (!node.axes) return
    const at = this.spotAt(node, x, y)
    if (at) this.onSurface?.(node.body.id, at.lat, at.lon)
  }
  /** Where on a globe a point of the screen is. Follows the line of sight to the surface. */
  private spotAt(node: Node, x: number, y: number): Spot | null {
    const [w, h] = this.size
    this.point.set((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).applyMatrix4(this.camera.projectionMatrixInverse).applyMatrix4(this.camera.matrixWorld).normalize()
    const ray: Vec = [this.point.x, this.point.y, this.point.z]
    const b = dot(ray, node.rel), c = length(node.rel) ** 2 - node.body.radiusKm ** 2
    if (!node.axes || b * b < c || b < 0) return null
    const t = b - Math.sqrt(b * b - c)
    return latLon(node.axes, sub([ray[0] * t, ray[1] * t, ray[2] * t], node.rel))
  }

  private listen() {
    const { canvas, labels } = this
    // Names lie on top of the scene, so dragging or scrolling has to work from those too.
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, passive = true) => {
      for (const el of [canvas, labels]) el.addEventListener(type, fn, { signal: this.abort.signal, passive })
    }
    const at = (e: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
    on('pointerdown', (e) => {
      this.ground?.halt()
      if (e.currentTarget === canvas) canvas.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, at(e))
      if (this.pointers.size === 1) this.moved = 0
      this.pinch = 0
      this.spin = [0, 0]
      this.toward = null
      this.touch()
    })
    on('pointermove', (e) => {
      const old = this.pointers.get(e.pointerId), now = at(e)
      if (!old) { if (e.pointerType === 'mouse' && e.currentTarget === canvas) canvas.style.cursor = !this.grounded && this.pick(...now) ? 'pointer' : 'grab'; return }
      this.pointers.set(e.pointerId, now)
      this.moved += Math.hypot(now[0] - old[0], now[1] - old[1])
      // From here on it is a drag, and no longer a click on a name.
      if (this.moved > 6 && !canvas.hasPointerCapture(e.pointerId)) canvas.setPointerCapture(e.pointerId)
      this.touch()
      // In a film you can look around, and the flight carries on.
      if (this.flight && this.moved > 6 && !this.film) { this.goal = this.distance; this.finishFlight() }
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1])
        if (this.pinch) this.zoom(this.pinch / gap, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
        // On the map, two fingers also turn it, and tilt it when they move up or down together.
        const lean = Math.atan2(b[1] - a[1], b[0] - a[0]), middle = (a[1] + b[1]) / 2
        if (this.pinch && this.grounded && this.ground === this.streets) this.ground!.drag((((lean - this.twist[0] + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) / 0.0042, (middle - this.twist[1]) * -0.9, false, true)
        this.twist = [lean, middle]
        this.pinch = gap
        return
      }
      if (this.grounded) return this.ground!.drag(now[0] - old[0], now[1] - old[1], true, (e.buttons & 6) > 0 || e.ctrlKey || e.shiftKey)
      // Close to the ground a drag should move the surface under the finger, not spin the globe.
      const node = this.nodes.get(getState().focus)
      const pace = (node && !node.body.sizeM && node.body.kind !== 'deep' ? clamp((this.distance - node.body.radiusKm) / node.body.radiusKm, 0.02, 1) : 1) * 0.0052
      const dx = -(now[0] - old[0]) * pace, dy = (now[1] - old[1]) * pace
      this.yaw += dx
      this.pitch = clamp(this.pitch + dy, -1.5, 1.5)
      if (this.flight) { const f = this.flight; f.yaw0 += dx; f.yaw1 += dx; f.pitch0 = clamp(f.pitch0 + dy, -1.5, 1.5); f.pitch1 = clamp(f.pitch1 + dy, -1.5, 1.5) } else this.spin = [dx * 0.6, dy * 0.6]
    })
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return
      this.pinch = 0
      if (e.type === 'pointerup' && this.moved < 6 && !this.pointers.size) { this.spin = [0, 0]; if (e.currentTarget === canvas) this.click(...at(e)) }
      this.touch()
    }
    on('pointerup', up)
    on('pointercancel', up)
    on('wheel', (e) => {
      e.preventDefault()
      if (this.flight) return
      const r = canvas.getBoundingClientRect()
      this.zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016), [e.clientX - r.left, e.clientY - r.top])
    }, false)
    on('contextmenu', (e) => { if (this.grounded) e.preventDefault() }, false)
    on('keydown', (e) => {
      const turn: Record<string, [number, number]> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.015], ArrowDown: [0, -0.015] }
      const step: Record<string, [number, number]> = { w: [1, 0], s: [-1, 0], a: [0, -1], d: [0, 1] }, stride = !e.ctrlKey && !e.metaKey && !e.altKey && step[e.key.toLowerCase()]
      if (this.grounded && stride) { this.ground!.walk(...stride); this.touch() }
      else if (turn[e.key]) this.orbitBy(...turn[e.key])
      else if (e.key === '+' || e.key === '=') this.zoom(0.75)
      else if (e.key === '-') this.zoom(1.33)
      else return
      e.preventDefault()
    }, false)
    canvas.addEventListener('webglcontextlost', () => setState({ failed: true }), { signal: this.abort.signal })
  }

  /** Grabbing the view mid-flight lands you at once instead of leaving you between worlds. */
  private finishFlight() {
    const f = this.flight!, node = this.nodes.get(f.to)
    this.flight = null
    if (node?.here) { this.anchor = add(node.at, this.pivot); this.distance = this.goal = f.w1 }
  }

  get isToday() { return new Date(this.time).toISOString().slice(0, 10) === today() }
  static auOf = (km: number) => km / AU
}
