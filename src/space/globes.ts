import {
  AdditiveBlending, BackSide, Box3, BoxGeometry, type BufferGeometry, CylinderGeometry, CanvasTexture, Color, DataTexture, DoubleSide, Group, LinearFilter, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  PlaneGeometry, RingGeometry, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Texture, TextureLoader, Vector3,
} from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Body } from './bodies'
import { type Axes, AU, cross, dot, length, unit, type Vec } from './ephemeris'
import { AIR_FRAGMENT, BALL_VERTEX, BODY_FRAGMENT, CORONA_FRAGMENT, EARTH_FRAGMENT, RING_FRAGMENT, SUN_FRAGMENT, TAIL_FRAGMENT, TAIL_VERTEX } from './shaders'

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
}
export interface Globe { root: Object3D; update(m: Moment): void }

const BALL = new SphereGeometry(1, 96, 64)
const FINE_BALL = new SphereGeometry(1, 192, 128)
const loader = new TextureLoader()
let anisotropy = 4
let wake = () => {}
export const prepare = (max: number, onLoad: () => void) => { anisotropy = Math.min(8, max); wake = onLoad }

const blank = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
blank.needsUpdate = true

function dress(texture: Texture) {
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}
export const loadMap = (url: string, done: (t: Texture) => void) => void loader.load(url, (t) => { done(dress(t)); wake() })
export const textureOf = (image: HTMLImageElement) => dress(new Texture(image))

const basis = new Matrix4()
const v3 = (v: Vec) => new Vector3(...v)
function turn(object: Object3D, axes: Axes) {
  basis.makeBasis(v3(axes.prime), v3(axes.north), v3(axes.east).negate())
  object.quaternion.setFromRotationMatrix(basis)
}
const FLATTENING: Record<string, number> = { jupiter: 0.935, saturn: 0.902, uranus: 0.977, neptune: 0.983 }
const AIR: Record<string, number> = { venus: 1.4, mars: 0.5, jupiter: 0.8, saturn: 0.8, uranus: 1.2, neptune: 1.2, titan: 1.6, pluto: 0.2 }

function plain(body: Body): Globe {
  const uniforms = {
    uMap: { value: blank as Texture }, uHasMap: { value: 0 }, uAir: { value: AIR[body.id] ?? 0 }, uRing: { value: body.id === 'saturn' ? 1 : 0 },
    uRough: { value: body.texture || body.id === 'uranus' ? 0 : 0.9 }, uColor: { value: new Color(body.color) },
    uSun: { value: new Vector3() }, uNorth: { value: new Vector3(0, 1, 0) }, uCenter: { value: new Vector3() },
  }
  const ball = new Mesh(BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: BODY_FRAGMENT, uniforms }))
  const lumpy = !body.texture && body.radiusKm < 100
  const r = body.radiusKm
  ball.scale.set(lumpy ? r * 1.25 : r, r * (FLATTENING[body.id] ?? 1), lumpy ? r * 0.9 : r)
  const root = new Group()
  root.add(ball)
  if (body.id === 'saturn') {
    const ring = new Mesh(new RingGeometry(74_500, 137_000, 256, 1), new ShaderMaterial({
      vertexShader: BALL_VERTEX, fragmentShader: RING_FRAGMENT, side: DoubleSide, transparent: true, depthWrite: false,
      uniforms: { uSun: uniforms.uSun, uCenter: uniforms.uCenter, uNorth: uniforms.uNorth, uRadius: { value: r } },
    }))
    ring.rotation.x = -Math.PI / 2
    root.add(ring)
  }
  let asked = false
  return {
    root,
    update({ rel, sun, axes, px, seconds }) {
      if (body.texture && !asked && px > 3) {
        asked = true
        loadMap(`/textures/${body.texture}.jpg`, (t) => { uniforms.uMap.value = t; uniforms.uHasMap.value = 1 })
      }
      root.position.set(...rel)
      uniforms.uSun.value.set(...sun)
      uniforms.uCenter.value.set(...rel)
      if (axes) { turn(root, axes); uniforms.uNorth.value.set(...axes.north) } else root.rotation.y = seconds * 0.0004
    },
  }
}

export interface EarthGlobe extends Globe { photo(image: HTMLImageElement | null): void; overlay(image: HTMLImageElement | null): void }

function earth(body: Body): EarthGlobe {
  const uniforms = {
    uBase: { value: blank as Texture }, uDay: { value: blank as Texture }, uNight: { value: blank as Texture }, uOver: { value: blank as Texture },
    uMix: { value: 0 }, uOverMix: { value: 0 }, uSun: { value: new Vector3() },
  }
  const root = new Group()
  const ball = new Mesh(FINE_BALL, new ShaderMaterial({ vertexShader: BALL_VERTEX, fragmentShader: EARTH_FRAGMENT, uniforms }))
  ball.scale.setScalar(body.radiusKm)
  const air = new Mesh(BALL, new ShaderMaterial({
    vertexShader: BALL_VERTEX, fragmentShader: AIR_FRAGMENT, side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uSun: uniforms.uSun, uTint: { value: new Color(0.25, 0.52, 1) } },
  }))
  air.scale.setScalar(body.radiusKm * 1.03)
  root.add(ball, air)
  loadMap('/textures/earth-base.jpg', (t) => { uniforms.uBase.value = t })
  loadMap('/textures/earth-night.jpg', (t) => { uniforms.uNight.value = t })
  const swap = (slot: { value: Texture }, amount: { value: number }, image: HTMLImageElement | null) => {
    if (slot.value !== blank) slot.value.dispose()
    slot.value = image ? textureOf(image) : blank
    amount.value = image ? 1 : 0
    wake()
  }
  return {
    root,
    photo: (image) => swap(uniforms.uDay, uniforms.uMix, image),
    overlay: (image) => swap(uniforms.uOver, uniforms.uOverMix, image),
    update({ rel, sun, axes }) {
      root.position.set(...rel)
      uniforms.uSun.value.set(...sun)
      if (axes) turn(root, axes)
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

const gltf = new GLTFLoader().setDRACOLoader(new DRACOLoader())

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
    root.add(holder)
    object.traverse((o) => {
      const material = (o as Mesh).material as MeshStandardMaterial | undefined
      if (!material?.isMeshStandardMaterial) return
      // There is nothing for bare metal to reflect out here, so it would turn black.
      material.metalness = Math.min(material.metalness, 0.25)
      material.roughness = Math.max(material.roughness, 0.45)
    })
    wake()
  }
  return {
    root,
    update({ rel, px, seconds }) {
      if (!asked && px > 2) {
        asked = true
        if (body.model) gltf.load(`/models/${body.model}.glb`, (g) => place(g.scene), undefined, () => place(standIn(body.id !== 'new-horizons')))
        else place(body.id === 'sputnik1' ? sputnik() : standIn(body.id !== 'new-horizons'))
      }
      root.position.set(...rel)
      root.rotation.set(0.35, seconds * 0.05, 0)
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

export function makeGlobe(body: Body): Globe {
  if (body.id === 'sun') return sun(body)
  if (body.id === 'earth') return earth(body)
  if (body.kind === 'comet') return comet(body)
  return body.sizeM ? model(body) : plain(body)
}
