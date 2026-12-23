import {
  AdditiveBlending, BackSide, Box3, BoxGeometry, BufferGeometry, CylinderGeometry, CanvasTexture, Color, DataTexture, DoubleSide, Group, LinearFilter, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  HalfFloatType, DataUtils, PlaneGeometry, Quaternion, RedFormat, RepeatWrapping, RingGeometry, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Texture, TextureLoader, Vector3, Vector4,
} from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Body } from './bodies'
import type { Patch } from './closeup'
import { type Axes, AU, cross, dot, length, unit, type Vec } from './ephemeris'
import { getState, reducedMotion } from './store'
import type { Light } from './volume'
import { cloudsOn, windAt, type CloudMap } from './weather'
import { lookOf, lot, PAINT, type Look, type World } from './worlds'
import { WORLD_FRAGMENT, FAR_SUN_FRAGMENT, AIR_FRAGMENT, BALL_VERTEX, BODY_FRAGMENT, CORONA_FRAGMENT, EARTH_FRAGMENT, RING_FRAGMENT, SUN_FRAGMENT, TAIL_FRAGMENT, TAIL_VERTEX } from './shaders'

export interface Moment {
  /** Position relative to the camera, km. */
  rel: Vec
  /** Direction to the Sun. */
  sun: Vec
  axes: Axes | null
  px: number
  seconds: number
  toEarth: Vec
  sunKm: number
  /** For things so far off that kilometres overflow: shrink them by this, fade them, and turn them to the viewer. */
  k?: number
  alpha?: number
  toCamera?: Quaternion
  /** How far you are from what you look at, in radii, and the app's own clock. */
  close?: number
  time?: number
}
export interface Globe { root: Object3D; update(m: Moment): void; closeUp?(patch: Patch | null): void; light?(to: Light): void; /** Starts fetching, before it is close enough to be seen. */ load?(): void; dispose?(): void }

const BALL = new SphereGeometry(1, 96, 64)
const FINE_BALL = new SphereGeometry(1, 192, 128)
const TERRAIN_BALL = new SphereGeometry(1, 384, 192)
const loader = new TextureLoader()
let anisotropy = 4
let wake = () => {}
/** Phones and computers with little memory keep the smaller maps. */
let sharp = true
let compile: (o: Object3D, aside: boolean) => Promise<unknown> = () => Promise.resolve()
export const prepare = (max: number, isSharp: boolean, onLoad: () => void, toCompile: typeof compile) => { anisotropy = Math.min(8, max); sharp = isSharp; wake = onLoad; compile = toCompile }
/** Compiles shaders in the background the first time it is asked, and says whether they are done. What it makes is kept, and so are they. aside: for pictures that are drawn apart from the screen. */
export function early(make: () => Object3D[], aside = false): () => boolean {
  let kept: Object3D | null = null, done = false
  return () => {
    if (!kept) { kept = new Group().add(...make()); void compile(kept, aside).then(() => { done = true; wake() }) }
    return done
  }
}
export const isSharp = () => sharp
/** Asks for another frame. */
export const redraw = () => wake()

export const blank = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
blank.needsUpdate = true

function dress(texture: Texture) {
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}
export const loadMap = (url: string, done: (t: Texture) => void) => void loader.load(url, (t) => { done(dress(t)); wake() })
/** Any picture, at half size on weaker devices when it is large. */
const loadFitting = (url: string, done: (t: Texture) => void) => loadMap(url, (t) => {
  const image = t.image as HTMLImageElement
  if (sharp || image.width <= 2048) return done(t)
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  canvas.getContext('2d')!.drawImage(image, 0, 0, 2048, 1024)
  t.dispose()
  done(dress(new CanvasTexture(canvas)))
})
/** Maps of numbers rather than colours, shrunk for weaker devices. */
function loadData(url: string, done: (t: Texture) => void) {
  loader.load(url, (loaded) => {
    let t: Texture = loaded
    if (!sharp && loaded.image.width > 2048) {
      const canvas = document.createElement('canvas')
      canvas.width = 2048
      canvas.height = 1024
      canvas.getContext('2d')!.drawImage(loaded.image, 0, 0, 2048, 1024)
      t = new CanvasTexture(canvas)
    }
    t.wrapS = RepeatWrapping
    t.anisotropy = anisotropy
    t.needsUpdate = true
    done(t)
    wake()
  })
}
export const textureOf = (image: HTMLImageElement | HTMLCanvasElement) => dress(new Texture(image))

const basis = new Matrix4()
export const v3 = (v: Vec) => new Vector3(...v)
function turn(object: Object3D, axes: Axes) {
  basis.makeBasis(v3(axes.prime), v3(axes.north), v3(axes.east).negate())
  object.quaternion.setFromRotationMatrix(basis)
}
const FLATTENING: Record<string, number> = { jupiter: 0.935, saturn: 0.902, uranus: 0.977, neptune: 0.983 }
/** Larger maps, fetched when the planet fills enough of the view to show them. */
const SHARPER = new Set(['moon', 'mars', 'mercury', 'venus'])
/** Lowest point and height range in km, from the laser altimeters of LRO and Mars Global Surveyor. */
const TERRAIN: Record<string, [number, number]> = { moon: [-8.813, 19.453], mars: [-8.247, 29.396] }
const FLOW: Record<string, number> = { jupiter: 0.55, saturn: 0.8, neptune: 0.7, uranus: 0.2 }
/** How far around the planet the wind at each latitude carries a cloud while its picture is shown. */
function windsOf(body: Body): Texture {
  const rows = 256, out = new Uint16Array(rows)
  for (let i = 0; i < rows; i++) {
    const lat = ((i + 0.5) / rows - 0.5) * 180
    // 600 times faster than it is, over 90 seconds. Only half as much where winds are strongest, so the map does not smear.
    const share = (windAt(body.id, lat) * 600 * 90) / (2 * Math.PI * body.radiusKm * 1000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))
    out[i] = DataUtils.toHalfFloat(share / (1 + Math.abs(share) * 25))
  }
  const t = new DataTexture(out, 1, rows, RedFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}
/** Colour of the air at the edge of the disc by day, and at dusk. */
const SHELL: Record<string, [string, string, number]> = {
  venus: ['#6b5a34', '#7a4a20', 1.02], mars: ['#6a4530', '#35506e', 1.018], titan: ['#7a4d1c', '#3a3a70', 1.06], jupiter: ['#30281f', '#2a1c14', 1.008],
  saturn: ['#332b1c', '#2a2014', 1.008], uranus: ['#2f6a70', '#1f3a50', 1.015], neptune: ['#23479a', '#1a2a60', 1.015],
}

function closeUps(uniforms: { uPatch: { value: Texture }; uPatchBox: { value: Vector4 }; uPatchMix: { value: number } }) {
  return (patch: Patch | null) => {
    const old = uniforms.uPatch.value
    if (patch) {
      const t = dress(new Texture(patch.image))
      uniforms.uPatch.value = t
      uniforms.uPatchBox.value.set(...patch.box)
    } else uniforms.uPatch.value = blank
    uniforms.uPatchMix.value = patch ? 1 : 0
    if (old !== blank) old.dispose()
    wake()
  }
}
const noPatch = () => ({ uPatch: { value: blank as Texture }, uPatchBox: { value: new Vector4(0, 0, 1, 1) }, uPatchMix: { value: 0 } })

function airShell(radiusKm: number, sun: { value: Vector3 }, day: Color, dusk: Color, size: number) {
  const air = new Mesh(FINE_BALL, new ShaderMaterial({
    vertexShader: BALL_VERTEX, fragmentShader: AIR_FRAGMENT, side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uSun: sun, uTint: { value: day }, uDusk: { value: dusk } },
  }))
  air.scale.setScalar(radiusKm * size)
  return air
}

const AIR: Record<string, number> = { venus: 1.4, mars: 0.5, jupiter: 0.8, saturn: 0.8, uranus: 1.2, neptune: 1.2, titan: 1.6, pluto: 0.2 }

function plain(body: Body): Globe {
  const terrain = TERRAIN[body.id]
  const uniforms = {
    uMap: { value: blank as Texture }, uHasMap: { value: 0 }, uAir: { value: AIR[body.id] ?? 0 }, uRing: { value: body.id === 'saturn' ? 1 : 0 },
    uRough: { value: body.texture || body.id === 'uranus' ? 0 : 0.9 }, uColor: { value: new Color(body.color) }, uFlow: { value: FLOW[body.id] ?? 0 }, uTime: { value: 0 },
    uSun: { value: new Vector3() }, uNorth: { value: new Vector3(0, 1, 0) }, uCenter: { value: new Vector3() }, uRings: { value: blank as Texture },
    uSlope: { value: blank as Texture }, uHeight: { value: blank as Texture }, uHasSlope: { value: 0 }, uLift: { value: new Vector3(0, 0, body.radiusKm) },
    uSunL: { value: new Vector3() }, uTurn: { value: new Matrix3() }, uWind: { value: FLOW[body.id] ? windsOf(body) : blank as Texture }, uStorm: { value: new Vector4() }, ...noPatch(),
  }
  const r = body.radiusKm
  const ball = new Mesh(terrain ? TERRAIN_BALL : r > 1000 ? FINE_BALL : BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: BODY_FRAGMENT, uniforms, defines: terrain ? { TERRAIN: 1 } : {} }))
  const lumpy = !body.texture && body.radiusKm < 100
  ball.scale.set(lumpy ? r * 1.25 : r, r * (FLATTENING[body.id] ?? 1), lumpy ? r * 0.9 : r)
  const root = new Group()
  root.add(ball)
  const shell = SHELL[body.id]
  if (shell) {
    const air = airShell(r, uniforms.uSun, new Color(shell[0]), new Color(shell[1]), shell[2])
    air.scale.y *= FLATTENING[body.id] ?? 1
    root.add(air)
  }
  if (body.id === 'saturn') {
    const ring = new Mesh(new RingGeometry(74_300, 142_000, 360, 1), new ShaderMaterial({
      vertexShader: BALL_VERTEX, fragmentShader: RING_FRAGMENT, side: DoubleSide, transparent: true, depthWrite: false,
      uniforms: { uSun: uniforms.uSun, uCenter: uniforms.uCenter, uNorth: uniforms.uNorth, uRadius: { value: r }, uRings: uniforms.uRings },
    }))
    ring.rotation.x = -Math.PI / 2
    root.add(ring)
  }
  const wear = (t: Texture) => {
    t.wrapS = RepeatWrapping
    if (uniforms.uMap.value !== blank) uniforms.uMap.value.dispose()
    uniforms.uMap.value = t
    uniforms.uHasMap.value = 1
  }
  let asked = false, sharper = false, raised = false
  // The giants wear the map from nearest to the day, once the day has stood still for a moment.
  const weather = cloudsOn(body.id, '2020-01-01') !== undefined
  let wanted: CloudMap | undefined, since = 0, worn = ''
  const change = (px: number) => {
    const map = cloudsOn(body.id, getState().day)!
    if (map !== wanted) { wanted = map; since = performance.now(); if (worn) setTimeout(wake, 450) }
    const large = map.file === 'jupiter' && sharp && px > 220, name = map.file ? `${map.file}${large ? '-hi' : ''}` : 'none'
    if (name === worn || (worn && performance.now() - since < 400)) return
    worn = name
    const put = (t: Texture | null) => {
      if (worn !== name) return void t?.dispose()
      if (t) wear(t)
      else { uniforms.uHasMap.value = 0; wake() }
      uniforms.uStorm.value.set(...(map.storm ?? [0, 0, 0, 0]))
    }
    if (map.file) loadFitting(`/textures/${name}.jpg`, put)
    else put(null)
  }
  return {
    root,
    closeUp: closeUps(uniforms),
    update({ rel, sun, axes, px, seconds }) {
      if (weather && px > 3) change(px)
      if (body.texture && !weather && !asked && px > 3) {
        asked = true
        loadMap(`/textures/${body.texture}.jpg`, (t) => { if (!sharper || !uniforms.uHasMap.value) wear(t) })
        if (body.id === 'saturn') loadMap('/textures/saturn-rings.webp', (t) => { uniforms.uRings.value = t })
      }
      if (asked && sharp && !sharper && px > 220 && SHARPER.has(body.id)) {
        sharper = true
        loadMap(`/textures/${body.texture}-hi.jpg`, wear)
      }
      if (terrain && !raised && px > 60) {
        raised = true
        loadData(`/textures/${body.id}-slope.webp`, (t) => { uniforms.uSlope.value = t; uniforms.uHasSlope.value = 1 })
        loadData(`/textures/${body.id}-height.webp`, (t) => { t.generateMipmaps = false; t.minFilter = LinearFilter; uniforms.uHeight.value = t; uniforms.uLift.value.set(terrain[0], terrain[1], r) })
      }
      root.position.set(...rel)
      uniforms.uTime.value = seconds % 9000
      uniforms.uSun.value.set(...sun)
      uniforms.uCenter.value.set(...rel)
      if (axes) {
        turn(root, axes)
        uniforms.uTurn.value.setFromMatrix4(basis)
        uniforms.uNorth.value.set(...axes.north)
        uniforms.uSunL.value.set(dot(sun, axes.prime), dot(sun, axes.north), -dot(sun, axes.east))
      } else root.rotation.y = seconds * 0.0004
    },
  }
}

export interface EarthGlobe extends Globe { photo(image: HTMLImageElement | HTMLCanvasElement | null): void; overlay(image: HTMLImageElement | null): void }

function earth(body: Body): EarthGlobe {
  const uniforms = {
    uBase: { value: blank as Texture }, uDay: { value: blank as Texture }, uNight: { value: blank as Texture }, uOver: { value: blank as Texture },
    uMix: { value: 0 }, uOverMix: { value: 0 }, uSun: { value: new Vector3() }, uSunL: { value: new Vector3() },
    uClouds: { value: blank as Texture }, uCloudMix: { value: 0 }, uTime: { value: 0 }, ...noPatch(),
  }
  const root = new Group()
  const ball = new Mesh(FINE_BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: EARTH_FRAGMENT, uniforms }))
  ball.scale.setScalar(body.radiusKm)
  const air = airShell(body.radiusKm, uniforms.uSun, new Color(0.25, 0.52, 1), new Color(0.85, 0.38, 0.16), 1.03)
  root.add(ball, air)
  // A tiny map first, so that there is never a black ball to look at.
  let whole = false
  loadMap('/textures/earth-small.jpg', (t) => { if (whole) t.dispose(); else uniforms.uBase.value = t })
  loadMap('/textures/earth-base.jpg', (t) => { whole = true; if (uniforms.uBase.value !== blank) uniforms.uBase.value.dispose(); uniforms.uBase.value = t })
  loadMap(`/textures/earth-night${sharp ? '-hi' : ''}.jpg`, (t) => { uniforms.uNight.value = t })
  let photo = false, clouds = false, shown = 0
  const swap = (slot: { value: Texture }, amount: { value: number }, image: HTMLImageElement | HTMLCanvasElement | null) => {
    if (slot.value !== blank) slot.value.dispose()
    slot.value = image ? textureOf(image) : blank
    amount.value = image ? 1 : 0
    wake()
  }
  return {
    root,
    photo(image) {
      const first = !photo
      photo = image !== null
      swap(uniforms.uDay, uniforms.uMix, image)
      // The clouds of the day come up gently. The sharper picture that follows just takes their place.
      if (image && first && !reducedMotion()) { uniforms.uMix.value = 0; shown = performance.now() }
    },
    closeUp: closeUps(uniforms),
    overlay: (image) => swap(uniforms.uOver, uniforms.uOverMix, image),
    update({ rel, sun, axes, seconds }) {
      root.position.set(...rel)
      uniforms.uSun.value.set(...sun)
      uniforms.uTime.value = seconds
      if (photo && uniforms.uMix.value < 1) { uniforms.uMix.value = Math.min(1, (performance.now() - shown) / 700); wake() }
      const borrow = !photo && getState().borrowClouds
      if (borrow && !clouds) {
        clouds = true
        loadData('/textures/earth-clouds.jpg', (t) => { uniforms.uClouds.value = t })
      }
      uniforms.uCloudMix.value = borrow && uniforms.uClouds.value !== blank ? 1 : 0
      if (axes) { turn(root, axes); uniforms.uSunL.value.set(dot(sun, axes.prime), dot(sun, axes.north), -dot(sun, axes.east)) }
    },
  }
}

function glare(): Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  for (const [stop, alpha] of [[0, 1], [0.05, 0.8], [0.12, 0.34], [0.3, 0.1], [0.6, 0.025], [1, 0]]) g.addColorStop(stop, `rgba(255,214,150,${alpha})`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  return new Sprite(new SpriteMaterial({ map: new CanvasTexture(canvas), blending: AdditiveBlending, depthWrite: false, transparent: true }))
}

export interface SunGlobe extends Globe { photo(image: HTMLImageElement | null): void }
/** Half the width of the photos asked for, in arcseconds. */
export const SUN_PHOTO_ARCSEC = 1331
const SUN_RADIUS_ARCSEC_AT_1AU = 959.6

function sun(body: Body): SunGlobe {
  const uniforms = {
    uTime: { value: 0 }, uPhotoMix: { value: 0 }, uPhoto: { value: blank as Texture }, uScale: { value: 0.36 }, uAlpha: { value: 0 },
    uToEarth: { value: new Vector3(1, 0, 0) }, uRight: { value: new Vector3() }, uUp: { value: new Vector3() },
  }
  const root = new Group()
  const ball = new Mesh(BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: SUN_FRAGMENT, uniforms }))
  ball.scale.setScalar(body.radiusKm)
  const corona = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    vertexShader: BALL_VERTEX, fragmentShader: CORONA_FRAGMENT, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  }))
  const shine = glare()
  root.add(ball, corona, shine)
  return {
    root,
    photo(image) {
      if (uniforms.uPhoto.value !== blank) uniforms.uPhoto.value.dispose()
      uniforms.uPhoto.value = image ? textureOf(image) : blank
      uniforms.uPhoto.value.minFilter = LinearFilter
      uniforms.uPhotoMix.value = image ? 1 : 0
      wake()
    },
    update({ rel, axes, px, seconds, toEarth }) {
      root.position.set(...rel)
      if (axes) turn(ball, axes)
      const eye = unit([-rel[0], -rel[1], -rel[2]]), front = unit(toEarth)
      const right = unit(cross(axes?.north ?? [0, 1, 0], front)), up = cross(front, right)
      uniforms.uTime.value = seconds % 5000
      uniforms.uToEarth.value.set(...front)
      uniforms.uRight.value.set(...right)
      uniforms.uUp.value.set(...up)
      uniforms.uScale.value = (SUN_RADIUS_ARCSEC_AT_1AU * AU) / length(toEarth) / (2 * SUN_PHOTO_ARCSEC)
      // The glow around the disc was photographed from Earth, so it fades when you look from elsewhere.
      uniforms.uAlpha.value = uniforms.uPhotoMix.value * Math.max(0, (dot(eye, front) - 0.8) * 5)
      corona.visible = uniforms.uAlpha.value > 0.01
      basis.makeBasis(v3(right), v3(up), v3(front))
      corona.quaternion.setFromRotationMatrix(basis)
      corona.scale.setScalar(body.radiusKm / uniforms.uScale.value)
      const far = length(rel)
      shine.scale.setScalar(Math.max(px > 60 ? 0 : body.radiusKm * 5, far * 0.09))
      shine.material.opacity = Math.max(0, 1 - px / 90)
    },
  }
}

export const gltf = new GLTFLoader().setDRACOLoader(new DRACOLoader())

/** A plain body, dish and panels for craft NASA has no light 3D model of. */
function standIn(solar: boolean): Group {
  const foil = new MeshStandardMaterial({ color: '#b08a45', roughness: 0.55, flatShading: true }), white = new MeshStandardMaterial({ color: '#e4e2da', roughness: 0.7, side: DoubleSide })
  const grey = new MeshStandardMaterial({ color: '#8b8d96', roughness: 0.6 }), cells = new MeshStandardMaterial({ color: '#22315c', roughness: 0.4, side: DoubleSide })
  const group = new Group()
  const put = (geometry: BufferGeometry, material: MeshStandardMaterial, x: number, y: number, z: number, tilt = 0) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.z = tilt
    group.add(mesh)
  }
  put(new CylinderGeometry(0.17, 0.19, 0.2, 8), foil, 0, 0, 0)
  put(new CylinderGeometry(0.012, 0.012, 0.16, 6), grey, 0, 0.3, 0)
  // An open bowl facing up, with its feed horn on a mast.
  put(new SphereGeometry(0.3, 40, 12, 0, Math.PI * 2, Math.PI * 0.72, Math.PI * 0.28), white, 0, 0.42, 0)
  put(new CylinderGeometry(0.03, 0.02, 0.05, 10), grey, 0, 0.4, 0)
  put(new CylinderGeometry(0.035, 0.035, 0.1, 10), grey, 0.12, -0.13, 0.08)
  put(new BoxGeometry(0.09, 0.08, 0.09), grey, -0.1, -0.13, 0.05)
  if (solar) for (const side of [-1, 1]) {
    put(new CylinderGeometry(0.008, 0.008, 0.16, 6), grey, side * 0.25, 0, 0, Math.PI / 2)
    for (let i = 0; i < 3; i++) put(new BoxGeometry(0.2, 0.004, 0.24), cells, side * (0.43 + i * 0.21), 0, 0)
  } else {
    put(new CylinderGeometry(0.01, 0.01, 0.3, 6), grey, 0.32, 0, 0, Math.PI / 2)
    put(new CylinderGeometry(0.05, 0.05, 0.26, 8), grey, 0.55, 0, 0, Math.PI / 2)
  }
  return group
}

/** Sputnik 1 really was this plain: a polished ball with four long whips. */
function sputnik(): Group {
  const steel = new MeshStandardMaterial({ color: '#d9dbe0', roughness: 0.32, metalness: 0.35 }), group = new Group()
  group.add(new Mesh(new SphereGeometry(0.1, 48, 24), steel))
  for (let i = 0; i < 4; i++) {
    const whip = new Mesh(new CylinderGeometry(0.003, 0.006, 0.85, 6).translate(0, -0.48, 0), steel)
    whip.rotation.set(i < 2 ? 0.55 : -0.55, 0, i % 2 ? 0.35 : -0.35)
    group.add(whip)
  }
  return group
}

let crinkle: CanvasTexture | null = null
/** Bumps of the crumpled foil that keeps spacecraft warm, as a normal map. */
function crumple(): CanvasTexture {
  if (crinkle) return crinkle
  const n = 256, high = new Float32Array(n * n)
  const at = (x: number, y: number) => high[((y + n) % n) * n + ((x + n) % n)]
  // Random creases: the distance to the nearest of a few scattered points, repeating at the edges.
  const dots = Array.from({ length: 90 }, (_, i) => [((i * 97.13) % 1000) / 1000 * n, ((i * 61.77 + i * i * 3.1) % 1000) / 1000 * n, ((i * 37) % 10) / 10])
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let best = 1e9, second = 1e9
    for (const [px, py, lift] of dots) {
      const dx = Math.abs(x - px), dy = Math.abs(y - py), d = Math.hypot(Math.min(dx, n - dx), Math.min(dy, n - dy)) + lift * 6
      if (d < best) { second = best; best = d } else if (d < second) second = d
    }
    high[y * n + x] = Math.min(second - best, 14) / 14 + best / 30
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(n, n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4
    image.data.set([128 + (at(x - 1, y) - at(x + 1, y)) * 150, 128 + (at(x, y - 1) - at(x, y + 1)) * 150, 235, 255], i)
  }
  ctx.putImageData(image, 0, 0)
  crinkle = new CanvasTexture(canvas)
  crinkle.wrapS = crinkle.wrapT = RepeatWrapping
  return crinkle
}

/** Gives NASA's models the metal and foil that the files only hint at with a colour. */
function finish(material: MeshStandardMaterial, hasUv: boolean) {
  const { r, g, b } = material.color, high = Math.max(r, g, b), low = Math.min(r, g, b)
  const golden = !material.map && r > g && g > b && high > 0.12 && (high - low) / high > 0.45 && g / r > 0.4
  // Webb's file paints its sunshield nearly black. The real one is bright, faintly pink silver.
  if (/silver_mli|pinkmli/i.test(material.name) && high < 0.3) material.color.multiplyScalar(0.62 / high)
  if (/mirror/i.test(material.name)) {
    material.metalness = 1
    material.roughness = 0.2
    if (golden) {
      material.color.set('#ffc65c')
      // It sits in permanent shade, so a little light of its own lets you see it.
      material.emissive.set('#6e4a10')
      material.emissiveIntensity = 0.55
    }
  } else if (/foil|gold|mli|kapton|blanket|bronze/i.test(material.name) || golden) {
    material.metalness = 0.92
    material.roughness = 0.34
    if (hasUv && !material.normalMap) {
      material.normalMap = crumple()
      material.normalScale.set(0.7, 0.7)
    }
  } else if (/silver|chrome|crome|metal|alumin/i.test(material.name) && !material.metalnessMap) {
    material.metalness = 0.85
    material.roughness = 0.36
  } else if (/solar|panel|cell|array/i.test(material.name)) {
    material.metalness = 0.55
    material.roughness = 0.28
  } else {
    material.metalness = Math.min(material.metalness, 0.85)
    material.roughness = Math.min(0.85, Math.max(material.roughness, 0.28))
  }
  // Cut-out parts, not see-through ones: sorting hundreds of those would let the far side shine through.
  if (material.transparent && material.map) { material.transparent = false; material.depthWrite = true; material.alphaTest = 0.4 }
  if (material.map) material.map.anisotropy = anisotropy
  material.needsUpdate = true
}

const WEBB_TURN = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.6)
function model(body: Body): Globe {
  const root = new Group()
  let asked = false
  const place = (object: Object3D) => {
    const box = new Box3().setFromObject(object)
    const size = box.getSize(new Vector3()), centre = box.getCenter(new Vector3())
    const k = body.sizeM! / 1000 / Math.max(size.x, size.y, size.z)
    object.position.sub(centre)
    const holder = new Group()
    holder.add(object)
    holder.scale.setScalar(k)
    object.traverse((o) => {
      const mesh = o as Mesh
      for (const material of [mesh.material].flat() as MeshStandardMaterial[]) if (material?.isMeshStandardMaterial) finish(material, Boolean(mesh.geometry.attributes.uv))
    })
    // It appears once its shaders are made, because making them while drawing stops everything for a second.
    void compile(holder, false).then(() => { root.add(holder); wake() })
  }
  const load = () => {
    if (asked) return
    asked = true
    const file = body.model === 'iss' && sharp ? 'iss-hi' : body.model
    if (file) gltf.load(`/models/${file}.glb`, (g) => place(g.scene), undefined, () => place(standIn(body.id !== 'new-horizons')))
    else place(body.id === 'sputnik1' ? sputnik() : standIn(body.id !== 'new-horizons'))
  }
  return {
    root, load,
    update({ rel, sun, px, seconds }) {
      if (px > 2) load()
      root.position.set(...rel)
      if (body.id === 'webb') {
        // The sunshield always faces the Sun, and the telescope behind it looks out sideways.
        const back: Vec = [-sun[0], -sun[1], -sun[2]], side = unit(cross([0, 1, 0], sun))
        basis.makeBasis(v3(side), v3(back), v3(cross(side, back)))
        root.quaternion.setFromRotationMatrix(basis).multiply(WEBB_TURN)
      } else root.rotation.set(0.35, seconds * 0.05, 0)
    },
  }
}

/** Length of a comet's tail at that distance from the Sun. Zero when it is too cold to have one. */
export const tailKm = (sunKm: number) => (sunKm > 3.5 * AU ? 0 : (0.32 * AU) / Math.max(0.5, sunKm / AU))

function comet(body: Body): Globe {
  // The nucleus itself is as dark as coal.
  const rock = plain({ ...body, color: '#5a524c' })
  const root = new Group()
  const uniforms = { uAlpha: { value: 0 } }
  const tail = new Mesh(new PlaneGeometry(1, 1, 1, 1).translate(0, 0.5, 0), new ShaderMaterial({
    vertexShader: TAIL_VERTEX, fragmentShader: TAIL_FRAGMENT, uniforms, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
  }))
  tail.frustumCulled = false
  root.add(rock.root, tail)
  return {
    root,
    update(m) {
      rock.update(m)
      const au = m.sunKm / AU
      const away: Vec = [-m.sun[0], -m.sun[1], -m.sun[2]]
      const eye = unit([-m.rel[0], -m.rel[1], -m.rel[2]])
      const across = unit(cross(away, eye)), facing = cross(across, away)
      basis.makeBasis(v3(across), v3(away), v3(facing))
      tail.quaternion.setFromRotationMatrix(basis)
      tail.position.set(...m.rel)
      const long = tailKm(m.sunKm)
      tail.scale.set(Math.max(1, long * 0.22), Math.max(1, long), 1)
      const far = length(m.rel)
      uniforms.uAlpha.value = Math.min(1, 2.2 / (au * au)) * Math.min(1, far / 4e6)
      tail.visible = long > 0
    },
  }
}

/** Another star: a boiling ball in its own colour, with a glare that shrinks as you arrive. */
function farSun(body: Body): Globe {
  const tint = new Color(body.color)
  // Giants boil in a few huge cells, small stars in many little ones.
  const uniforms = { uTime: { value: 0 }, uTint: { value: tint }, uGrain: { value: body.radiusKm > 7e6 ? 2.2 : 6 } }
  const root = new Group(), ball = new Mesh(FINE_BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: FAR_SUN_FRAGMENT, uniforms }))
  ball.scale.setScalar(body.radiusKm)
  const shine = glare()
  shine.material.color = tint
  root.add(ball, shine)
  return {
    root,
    update({ rel, px, seconds }) {
      root.position.set(...rel)
      uniforms.uTime.value = seconds % 5000
      shine.scale.setScalar(Math.max(body.radiusKm * 5, length(rel) * 0.07))
      shine.material.opacity = Math.max(0, 1 - px / 90)
    },
  }
}

const LOOKS: Look[] = ['lava', 'rock', 'mild', 'ice', 'haze', 'giant', 'hot']
export function worldGlobe(w: World, starColour: string): Globe {
  const look = lookOf(w), [low, high] = PAINT[look], seed = lot(w.name)
  // White light with a hint of the star's own colour.
  const star = new Color(starColour).lerp(new Color('#ffffff'), 0.45)
  const uniforms = { uTime: { value: 0 }, uLook: { value: LOOKS.indexOf(look) }, uSeed: { value: seed }, uSun: { value: new Vector3() }, uLow: { value: new Color(low) }, uHigh: { value: new Color(high) }, uStar: { value: star } }
  // Neighbours of the same kind shouldn't look like copies.
  for (const c of [uniforms.uLow.value, uniforms.uHigh.value]) c.offsetHSL((seed - 0.5) * 0.09, 0, (lot(`${w.name}/shade`) - 0.5) * 0.08)
  const km = (w.radius ?? 1.5) * 6371
  const root = new Group(), ball = new Mesh(FINE_BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: WORLD_FRAGMENT, uniforms }))
  ball.scale.setScalar(km)
  root.add(ball)
  if (look !== 'lava' && look !== 'rock') root.add(airShell(km, uniforms.uSun, new Color(high).multiplyScalar(0.32), new Color('#5a2c18'), look === 'mild' || look === 'ice' ? 1.02 : 1.03))
  return {
    root,
    update({ rel, sun, seconds }) {
      root.position.set(...rel)
      ball.rotation.y = seconds * 0.006
      uniforms.uTime.value = seconds % 9000
      uniforms.uSun.value.set(...sun)
    },
  }
}

/** The shaders all planets of other stars share. */
export const worldsReady = early(() => [worldGlobe({ name: '', radius: 1 } as World, '#ffffff').root])

export function makeGlobe(body: Body): Globe {
  if (body.kind === 'distant') return farSun(body)
  if (body.id === 'sun') return sun(body)
  if (body.id === 'earth') return earth(body)
  if (body.kind === 'comet') return comet(body)
  return body.sizeM ? model(body) : plain(body)
}
