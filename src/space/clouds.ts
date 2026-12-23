import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CustomBlending, Data3DTexture, DataTexture, DoubleSide, Group, HalfFloatType, LinearFilter, Matrix3, Matrix4, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, Quaternion,
  RepeatWrapping, RGFormat, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget, type Camera, type Texture, type WebGLRenderer,
} from 'three'
import { GALAXY_CENTRE, GALAXY_NORTH, scatter, type Deep } from './deep'
import { cross, dot, fromEquator, length, unit, type Vec } from './ephemeris'
import { blank, early, isSharp, loadMap, redraw, v3, type Globe } from './globes'
import { LY } from './stars'
import { CLOUD_FRAGMENT, CLOUD_VERTEX, COVER_FRAGMENT, COVER_VERTEX, FLAT_VERTEX, FOG_FRAGMENT, FOG_VERTEX, INSIDE_FRAGMENT, INSIDE_VERTEX, NEBULA_FRAGMENT, SPOT_FRAGMENT, VOLUME_FRAGMENT, VOLUME_VERTEX } from './shaders'
import { dice, exposureFrom, frameOf, spotAt, type raise, type Light, type Raised, type Shape, type Spot, type SpotLook, type View } from './volume'
import { lot } from './worlds'

const DEG = Math.PI / 180, DAY = 86_400_000
const ease = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const dpr = () => Math.min(window.devicePixelRatio, 1.75)
/** Not on groups: that would put all of it before the sky. */
const behind = <T extends Points | Mesh>(o: T, order = -8): T => { o.renderOrder = order; o.frustumCulled = false; return o }

// ---- What it is drawn with. The shaders are made ready in the background, before anything needs them.

type Uniforms = ShaderMaterial['uniforms']
const GLOWING = { depthTest: false, depthWrite: false, blending: AdditiveBlending } as const
const SPOT_LOOKS: SpotLook[] = ['hole', 'nova', 'stars', 'pulsar', 'star', 'planet', 'pulse']
const SQUARE = new PlaneGeometry(2, 2)
const dotsMaterial = (uniforms: Uniforms) => new ShaderMaterial({ vertexShader: CLOUD_VERTEX, fragmentShader: CLOUD_FRAGMENT, ...GLOWING, uniforms })
const volumeMaterial = (uniforms: Uniforms) => new ShaderMaterial({ vertexShader: VOLUME_VERTEX, fragmentShader: VOLUME_FRAGMENT, ...GLOWING, uniforms })
const starsMaterial = (uniforms: Uniforms) => new ShaderMaterial({ vertexShader: INSIDE_VERTEX, fragmentShader: INSIDE_FRAGMENT, ...GLOWING, uniforms })
const fogMaterial = (uniforms: Uniforms) => new ShaderMaterial({ defines: { STEPS: isSharp() ? 24 : 14 }, vertexShader: FOG_VERTEX, fragmentShader: FOG_FRAGMENT, depthTest: false, depthWrite: false, blending: NoBlending, uniforms })
const coverMaterial = (uniforms: Uniforms) => new ShaderMaterial({ vertexShader: COVER_VERTEX, fragmentShader: COVER_FRAGMENT, ...GLOWING, uniforms })
/** painted: 0 for a photo, 1 a nebula, 2 a planetary nebula, 3 a burst. */
const flatMaterial = (painted: number, uniforms: Uniforms) => new ShaderMaterial({ defines: { PAINTED: painted }, vertexShader: FLAT_VERTEX, fragmentShader: NEBULA_FRAGMENT, side: DoubleSide, ...GLOWING, uniforms })
const spotMaterial = (look: SpotLook, uniforms: Uniforms) => new ShaderMaterial({
  defines: { LOOK: SPOT_LOOKS.indexOf(look) }, vertexShader: FLAT_VERTEX, fragmentShader: SPOT_FRAGMENT, transparent: true, depthTest: false, depthWrite: false, uniforms,
  // Adds light but can also hide what is behind, which a black hole has to.
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
})
const cloudsReady = early(() => [new Points(new BufferGeometry(), volumeMaterial({})), new Points(new BufferGeometry(), starsMaterial({})), new Mesh(SQUARE, coverMaterial({})), new Mesh(SQUARE, flatMaterial(0, {}))])
const fogReady = early(() => [new Mesh(SQUARE, fogMaterial({}))], true)
const spotsReady = early(() => SPOT_LOOKS.map((look) => new Mesh(SQUARE, spotMaterial(look, {}))))
const paintReady = [0, 1, 2, 3].map((painted) => early(() => [new Mesh(SQUARE, flatMaterial(painted, {}))]))

const samples = document.createElement('canvas')
function pixelsOf(image: CanvasImageSource, n: number) {
  samples.width = samples.height = n
  const ctx = samples.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, n, n)
  return ctx.getImageData(0, 0, n, n).data
}
let worker: Worker | null = null, jobs = 0
const waiting = new Map<number, (cloud: Raised) => void>()
/** Raises a picture off the page's own thread. */
function raised(...job: Parameters<typeof raise>): Promise<Raised> {
  if (!worker) {
    worker = new Worker(new URL('./volume.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ id: number; cloud: Raised }>) => { waiting.get(data.id)?.(data.cloud); waiting.delete(data.id) }
  }
  const id = ++jobs
  return new Promise((done) => { waiting.set(id, done); worker!.postMessage({ id, job }, [job[0].buffer]) })
}

/** Axes of the picture out there: west, north and back towards Earth. */
export function skyAxes(at: Vec): [Vec, Vec, Vec] {
  const home = unit([-at[0], -at[1], -at[2]]), east = unit(cross(fromEquator(0, 0, 1), [-home[0], -home[1], -home[2]])), west: Vec = [-east[0], -east[1], -east[2]]
  return [west, cross(home, west), home]
}

/** The picture of our own galaxy looks down on it from the north, with the Sun below the middle. All others were taken from here. */
export const axesOf = (d: Deep): [Vec, Vec, Vec] => (d.kind === 'home' ? [unit(cross(GALAXY_CENTRE, GALAXY_NORTH)), GALAXY_CENTRE, GALAXY_NORTH] : skyAxes(d.at))

/** 64 random clouds a side, and 32 larger ones, for the fog. */
let noise: Data3DTexture | null = null
function clouds(): Data3DTexture {
  if (noise) return noise
  const n = 64, m = 32, roll = dice(7), coarse = Float32Array.from({ length: m ** 3 }, () => roll() * 255), data = new Uint8Array(n ** 3 * 2)
  // Every second reading falls a quarter or three quarters of the way between two of the larger ones.
  const near = Array.from({ length: n }, (_, i) => { const x = (i + 0.5) / 2 - 0.5, j = Math.floor(x), f = x - j; return [(j + m) % m, (j + 1) % m, f * f * (3 - 2 * f)] })
  let at = 0
  for (const [z0, z1, w] of near) for (const [y0, y1, v] of near) for (const [x0, x1, u] of near) {
    const row = (y: number, z: number) => { const k = (z * m + y) * m; return coarse[k + x0] * (1 - u) + coarse[k + x1] * u }
    data[at++] = (row(y0, z0) * (1 - v) + row(y1, z0) * v) * (1 - w) + (row(y0, z1) * (1 - v) + row(y1, z1) * v) * w
    data[at++] = roll() * 256
  }
  noise = new Data3DTexture(data, n, n, n)
  noise.format = RGFormat
  noise.minFilter = noise.magFilter = LinearFilter
  noise.wrapS = noise.wrapT = noise.wrapR = RepeatWrapping
  noise.unpackAlignment = 1
  noise.needsUpdate = true
  return noise
}

let strewn: BufferGeometry | null = null
/** The same stars do for everything, because the photo decides which of them are there. */
function stars(): BufferGeometry {
  if (strewn) return strewn
  const each = isSharp() ? 9000 : 3500, count = each * 3, roll = dice(11), random = () => { const a = new Float32Array(count * 3); for (let i = 0; i < a.length; i++) a[i] = roll(); return a }
  strewn = new BufferGeometry()
  strewn.setAttribute('position', new BufferAttribute(random(), 3))
  strewn.setAttribute('aLot', new BufferAttribute(random(), 3))
  strewn.setAttribute('aDepth', new BufferAttribute(Float32Array.from({ length: count }, (_, i) => Math.floor(i / each)), 1))
  return strewn
}

const MODES = ['disc', 'edge', 'ball', 'cloud', 'shell']
/**
 * What is around you as you fly in: fog, and stars. The stars sit in boxes that repeat for ever, each half the size of the last, so there is
 * always something near. Where they are is made up, but the photo decides how many there are and in which colours.
 */
function insideOf(shape: Shape) {
  const [a, b, c] = frameOf(shape)
  const place = {
    // Three's matrices are written row by row, and the axes are the columns.
    uMap: { value: blank as Texture }, uFrame: { value: new Matrix3().set(a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]) }, uEye: { value: new Vector3() },
    uPlace: { value: new Vector4(1, 0, 0, 0) }, uHalf: { value: 1 }, uMode: { value: MODES.indexOf(shape.mode) }, uMiddle: { value: new Vector4() },
  }
  const uniforms = { ...place, uBoxes: { value: new Vector3(1, 1, 1) }, uWeights: { value: new Vector3() }, uDpr: { value: dpr() }, uAlpha: { value: 0 } }
  const points = behind(new Points(stars(), starsMaterial(uniforms)))
  const thick = { ...place, uFacing: { value: new Matrix3() }, uLens: { value: new Vector4() }, uClose: { value: 1 }, uBand: { value: new Vector4(...(shape.band ? frameOf({ ...shape, mode: 'disc', tilt: shape.band[0], turn: shape.band[1] })[2] : [0, 0, 0]), shape.band?.[2] ?? 0) }, uHole: { value: shape.band?.[3] ?? 0 }, uWind: { value: 2 }, uSheets: { value: blank as Texture }, uShares: { value: blank as Texture }, uNoise: { value: null as Data3DTexture | null } }
  const cover = { uMap: { value: blank as Texture }, uAlpha: { value: 0 } }, fog = behind(new Mesh(SQUARE, coverMaterial(cover)))
  const mist = new Mesh(SQUARE, fogMaterial(thick)), apart = new Scene().add(mist), size = new Vector2()
  mist.frustumCulled = false
  // Working out the fog is slow, so while you move it is a coarse picture. Once you hold still it is drawn again, finer, and then kept.
  const pictures: (WebGLRenderTarget | null)[] = [null, null], FINENESS = isSharp() ? [0.62, 1.25] : [0.42, 0.85]
  let seen = '', still = 0, drawn = -1
  const draw = (renderer: WebGLRenderer, camera: Camera, which: 0 | 1) => {
    const sharpest = Math.min(FINENESS[which], renderer.getPixelRatio()), w = Math.max(1, Math.round(size.x * sharpest)), h = Math.max(1, Math.round(size.y * sharpest))
    const picture = (pictures[which] ??= new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false })), was = renderer.getRenderTarget()
    picture.setSize(w, h)
    renderer.setRenderTarget(picture)
    renderer.render(apart, camera)
    renderer.setRenderTarget(was)
    cover.uMap.value = picture.texture
    drawn = which
  }
  fog.onBeforeRender = (renderer, _, camera) => {
    const lens = camera.projectionMatrix.elements, now = performance.now()
    renderer.getSize(size)
    thick.uLens.value.set(lens[0], lens[5], lens[8], lens[9])
    const view = [...thick.uEye.value, ...thick.uFacing.value.elements, ...thick.uLens.value, thick.uClose.value, size.x, size.y, thick.uMap.value.id].map((v) => v.toPrecision(5)).join()
    if (view !== seen) { seen = view; still = now; draw(renderer, camera, 0) } else if (drawn === 0 && now - still > 180) draw(renderer, camera, 1)
  }
  points.visible = fog.visible = false
  let made: DataTexture[] = []
  const texture = (data: Uint8Array | Uint16Array, wide: number, high = wide) => { const t = new DataTexture(data, wide, high); if (data instanceof Uint16Array) t.type = HalfFloatType; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; made.push(t); return t }
  const turned = new Matrix4()
  return {
    points, fog,
    show(photo: Texture, view: View, cloud: Raised) {
      made.forEach((t) => t.dispose())
      made = []
      place.uMap.value = cloud.face ? texture(cloud.face.rgba, cloud.face.wide, cloud.face.high) : photo
      if (cloud.sheets) { thick.uSheets.value = texture(cloud.sheets.depth, cloud.sheets.n); thick.uShares.value = texture(cloud.sheets.share, cloud.sheets.m) }
      place.uHalf.value = cloud.face?.reach ?? view[1]
      place.uMiddle.value.set(...(cloud.face?.middle ?? [0, 0, 0, 0]))
      thick.uWind.value = cloud.face?.wind ?? 0
      place.uPlace.value.set(Math.cos(view[2] * DEG), Math.sin(view[2] * DEG), view[3], view[4])
    },
    /** close: how far you are from what you look at, the object's radius being 1. haze: how much of the glow the fog has to make. */
    update(eye: Vec, close: number, haze: number, facing: Quaternion, alpha: number) {
      place.uEye.value.set(...eye)
      fog.visible = haze > 0.01 && alpha > 0
      cover.uAlpha.value = haze * alpha
      thick.uClose.value = close
      if (fog.visible) thick.uNoise.value = clouds()
      if (fog.visible) thick.uFacing.value.setFromMatrix4(turned.makeRotationFromQuaternion(facing))
      const near = ease(1.5, 0.8, close)
      points.visible = near > 0 && alpha > 0
      if (!points.visible) return
      const level = Math.log2(close), low = Math.floor(level)
      const boxes = [0, 1, 2].map((i) => 2 ** (low + i) * 3.4), weights = [0, 1, 2].map((i) => { const t = low + i - level; return Math.min(1, t + 1) * Math.min(1, 2 - t) })
      uniforms.uBoxes.value.set(boxes[0], boxes[1], boxes[2])
      uniforms.uWeights.value.set(weights[0], weights[1], weights[2])
      uniforms.uAlpha.value = alpha * near
    },
    dispose() { made.forEach((t) => t.dispose()); points.material.dispose(); fog.material.dispose(); mist.material.dispose(); pictures.forEach((p) => p?.dispose()) },
  }
}

/** Radius of what you see at a spot, the object's radius being 1. All of them are drawn far too big, or there would be nothing to see. */
export const SPOT_SIZE: Record<SpotLook, number> = { hole: 0.021, nova: 0.02, stars: 0.026, pulsar: 0.022, star: 0.014, pulse: 0.014, planet: 0.012 }
function spotGlobe(shape: Shape, spot: Spot, seed: number) {
  const look = spot[4]!, place = spotAt(shape, spot), size = SPOT_SIZE[look], day = spot[5] ? Date.parse(spot[5]) : null
  const toDisc = new Matrix3()
  /** The disc round a black hole lies nearly edge-on when you arrive, because that shows the bent light best. Then you can go round it. */
  const settle = (facing: Quaternion) => {
    const normal = new Vector3(0.24, 0.95, 0.2).normalize().applyQuaternion(facing), x = new Vector3(0, 0, 1).applyQuaternion(facing).cross(normal).normalize(), z = new Vector3().crossVectors(x, normal)
    toDisc.set(x.x, x.y, x.z, normal.x, normal.y, normal.z, z.x, z.y, z.z)
  }
  const uniforms = { uTime: { value: 0 }, uAge: { value: 1e6 }, uSeed: { value: lot(`${seed}${spot[0]}`) * 40 }, uAlpha: { value: 0 }, uView: { value: new Matrix3() }, uNoise: { value: null as Data3DTexture | null } }
  const mesh = behind(new Mesh(SQUARE, spotMaterial(look, uniforms)), -7)
  mesh.position.set(...place)
  mesh.scale.setScalar(size)
  mesh.visible = false
  const turned = new Matrix4()
  return {
    mesh,
    update(eye: Vec, reach: number, facing: Quaternion, seconds: number, time: number, alpha: number) {
      const px = (size * reach) / Math.max(1e-6, length([eye[0] - place[0], eye[1] - place[1], eye[2] - place[2]]))
      uniforms.uAlpha.value = alpha * ease(6, 22, px)
      const near = uniforms.uAlpha.value > 0.01 && spotsReady()
      if (near && !mesh.visible) settle(facing)
      mesh.visible = near
      if (!near) return
      mesh.quaternion.copy(facing)
      uniforms.uView.value.setFromMatrix4(turned.makeRotationFromQuaternion(facing)).premultiply(toDisc)
      uniforms.uNoise.value = clouds()
      uniforms.uTime.value = seconds % 3600
      if (day !== null && look === 'nova') uniforms.uAge.value = (time - day) / DAY
    },
  }
}

/** A galaxy or nebula lifted out of its pictures. */
function volumeGlobe(d: Deep, shape: Shape): Globe {
  const root = new Group(), sky = new Group(), [west, north, home] = axesOf(d), radius = (d.across / 2) * LY
  sky.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(v3(west), v3(north), v3(home)))
  root.add(sky)
  const shared = { uDpr: { value: dpr() }, uReach: { value: 1 }, uAlpha: { value: 1 }, uGrow: { value: 1 }, uGlow: { value: 1 } }, flat = { value: 0 }
  const inside = insideOf(shape), spots = shape.spots.filter((s) => s[4]).map((s) => spotGlobe(shape, s, Math.floor(lot(d.id) * 1e6)))
  sky.add(inside.fog, inside.points, ...spots.map((s) => s.mesh))
  const unturned = sky.quaternion.clone().invert(), facing = new Quaternion()
  let shown: { points: Points<BufferGeometry, ShaderMaterial>; plane: Mesh<BufferGeometry, ShaderMaterial>; cloud: Raised } | null = null
  let wanted: Light = shape.views[0][0], asked: Light | null = null, gone = false, born = 0
  const clear = () => {
    if (!shown) return
    sky.remove(shown.points, shown.plane)
    shown.points.geometry.dispose(); shown.points.material.dispose()
    ;(shown.plane.material.uniforms.uMap.value as Texture).dispose()
    shown.plane.material.dispose()
    shown = null
  }
  const fetchView = () => {
    if (asked === wanted) return
    const light = (asked = wanted), view = shape.views.find((v) => v[0] === light) ?? shape.views[0]
    loadMap(`/textures/deep/${d.id.slice(5)}${view[0] === 'photo' ? '' : `-${view[0]}`}.webp`, (t) => {
      const image = t.image as HTMLImageElement, n = isSharp() ? 390 : 210, late = () => gone || wanted !== light
      void image.decode().catch(() => {}).then(() => (late() ? null : raised(pixelsOf(image, n), n, shape, view, Math.floor(lot(d.id) * 1e9)))).then((cloud) => {
        if (!cloud || late()) return t.dispose()
        show(t, view, cloud)
      })
    })
  }
  const show = (t: Texture, view: View, cloud: Raised) => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(cloud.at, 3))
    geometry.setAttribute('aColor', new BufferAttribute(cloud.colour, 3))
    geometry.setAttribute('aSize', new BufferAttribute(cloud.size, 1))
    clear()
    const points = new Points(geometry, volumeMaterial(shared))
    const plane = new Mesh(SQUARE, flatMaterial(0, { uMap: { value: t }, uAlpha: flat }))
    plane.scale.setScalar(view[1])
    plane.rotation.z = view[2] * DEG
    plane.position.set(view[3], view[4], 0)
    sky.add(behind(points), behind(plane))
    inside.show(t, view, cloud)
    shown = { points, plane, cloud }
    born = 0
    redraw()
  }
  return {
    root,
    load() { fetchView(); cloudsReady(); fogReady(); if (spots.length) spotsReady() },
    light(to) { wanted = shape.views.some((v) => v[0] === to) ? to : shape.views[0][0]; redraw() },
    dispose() {
      gone = true
      clear()
      inside.dispose()
      for (const { mesh } of spots) mesh.material.dispose()
    },
    update({ rel, px: size, k = 1, alpha: seen = 1, seconds, toCamera, close = 9, time = 0 }) {
      if (size > 4) fetchView()
      const ready = [cloudsReady(), fogReady()].every(Boolean)
      const far = length(rel) / radius
      root.position.set(rel[0] * k, rel[1] * k, rel[2] * k)
      root.scale.setScalar(radius * k)
      sky.visible = shown !== null && ready
      if (!shown || !ready) return
      if (!born) born = performance.now()
      const away = unit(rel), fade = Math.min(1, (performance.now() - born) / 700)
      if (fade < 1) redraw()
      const eye: Vec = [(-dot(rel, west)) / radius, (-dot(rel, north)) / radius, (-dot(rel, home)) / radius], reach = size * far
      // From Earth's side the photo itself takes over, which is sharper than any cloud. Not from inside, or you would fly into a poster.
      const front = -dot(away, home), photo = ease(0.955, 0.995, front) * ease(1.5, 2.4, far)
      flat.value = seen * fade * photo
      shared.uAlpha.value = seen * fade * (1 - photo * 0.94) * exposureFrom(shown.cloud.gains, [-dot(away, west), -dot(away, north), front])
      shared.uReach.value = reach * radius * k
      const some = Math.min(1, Math.max(0.01, (size * size * 1.6) / shown.cloud.count))
      shown.points.geometry.setDrawRange(0, Math.ceil(shown.cloud.count * some))
      shared.uGrow.value = 1 / Math.sqrt(some)
      if (!toCamera) return
      facing.copy(unturned).multiply(toCamera)
      // Points do well from a distance. Closer by, fog takes over before you can tell them apart.
      const haze = ease(24, 60, size)
      shared.uGlow.value = 1 - haze
      inside.update(eye, close, haze, facing, seen * fade * (1 - photo))
      for (const s of spots) s.update(eye, reach, facing, seconds, time, seen * fade)
    },
  }
}

/** Nebulae, clusters and galaxies. They only glow, so nothing here needs depth. */
export function deepGlobe(d: Deep): Globe {
  if (d.shape) return volumeGlobe(d, d.shape)
  const root = new Group(), seed = Math.floor(lot(d.id) * 1e9)
  const alpha = { value: 1 }, time = { value: 0 }
  const gassy = d.kind === 'nebula' || d.kind === 'planetary' || d.kind === 'remnant' || d.kind === 'burst'
  let facing: Mesh | null = null, points: Points | null = null, asked = false
  const painted = d.picture ? 0 : d.kind === 'burst' ? 3 : d.kind === 'planetary' ? 2 : 1
  const map = { value: blank as Texture }, px = { value: 1 }, uDpr = { value: dpr() }
  if (d.picture || gassy) {
    facing = new Mesh(SQUARE, flatMaterial(painted, { uMap: map, uAlpha: alpha, uTime: time, uSeed: { value: lot(d.name) * 50 }, uTint: { value: new Color(d.kind === 'burst' ? '#a877ff' : d.kind === 'planetary' ? '#3fbfae' : '#e0486a') } }))
    root.add(facing)
  } else {
    const many = d.kind === 'home' ? (isSharp() ? 52_000 : 20_000) : d.kind === 'open' ? 260 : d.kind === 'pair' ? 2 : isSharp() ? 7000 : 3500
    const cloud = scatter(d.kind, many, seed), geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(cloud.at, 3))
    geometry.setAttribute('aColor', new BufferAttribute(cloud.colour, 3))
    geometry.setAttribute('aSize', new BufferAttribute(cloud.size, 1))
    points = new Points(geometry, dotsMaterial({ uDpr, uPx: px, uAlpha: alpha }))
    if (d.kind === 'home') {
      // x points from the centre to the Sun, so our place among the arms comes out right.
      const north = GALAXY_NORTH, sunward = unit([-GALAXY_CENTRE[0], -GALAXY_CENTRE[1], -GALAXY_CENTRE[2]]), z = cross(sunward, north)
      points.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(v3(cross(north, z)), v3(north), v3(z)))
    } else points.rotation.set(lot(`${d.id}/a`) * 1.4 - 0.7, lot(`${d.id}/b`) * 6.3, lot(`${d.id}/c`) * 1.4 - 0.7)
    root.add(points)
  }
  for (const o of root.children) behind(o as Mesh)
  return {
    root,
    update({ rel, seconds, px: size, k = 1, alpha: seen = 1, toCamera }) {
      if (d.picture && !asked) { asked = true; loadMap(`/textures/deep/${d.picture}.webp`, (t) => { map.value = t }) }
      root.position.set(rel[0] * k, rel[1] * k, rel[2] * k)
      root.scale.setScalar((d.across / 2) * LY * k)
      px.value = size
      time.value = seconds % 5000
      // Few dots when it is small, or they would pile up into plain white.
      points?.geometry.setDrawRange(0, Math.max(d.kind === 'pair' ? 2 : 4, Math.floor(size * size * (d.kind === 'open' ? 0.12 : 0.7))))
      alpha.value = seen
      if (facing) facing.visible = paintReady[painted]()
      if (facing && toCamera) facing.quaternion.copy(toCamera)
    },
  }
}
