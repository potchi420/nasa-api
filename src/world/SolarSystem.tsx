import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial,
} from 'three'
import { Body } from 'astronomy-engine'
import { DAY_MS, PLANETS, planetAt, type PlanetSpec } from '../lib/sky'
import { BALL_VERTEX, ORBIT_FRAGMENT, ORBIT_VERTEX, PLANET_FRAGMENT, RING_FRAGMENT, SUN_FRAGMENT } from './shaders'
import { stage } from './stage'

const STEPS = 256

/** A flat ribbon along the planet's true path, starting where the planet stood on `from`. */
function orbitGeometry(planet: PlanetSpec, from: number) {
  const position: number[] = [], lap: number[] = [], index: number[] = []
  for (let i = 0; i <= STEPS; i++) {
    const f = i / STEPS
    const [x, y, z] = planetAt(planet.body, from + (f % 1) * planet.periodDays * DAY_MS)
    const r = Math.hypot(x, z)
    const half = 0.011 + r * 0.0011
    for (const side of [-1, 1]) {
      const k = 1 + (side * half) / r
      position.push(x * k, y, z * k)
      lap.push(f)
    }
    if (i < STEPS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('aLap', new Float32BufferAttribute(lap, 1))
  geometry.setIndex(index)
  return geometry
}

function Planet({ planet, target, seed }: { planet: PlanetSpec; target: number; seed: number }) {
  const group = useRef<Group>(null)
  const ball = useRef<Mesh>(null)
  const orbit = useMemo(() => orbitGeometry(planet, target), [planet, target])
  const isEarth = planet.body === Body.Earth

  const surface = useMemo(() => {
    const [a, b, c] = planet.colors.map((hex) => new Color(hex))
    return new ShaderMaterial({
      vertexShader: BALL_VERTEX, fragmentShader: PLANET_FRAGMENT,
      uniforms: { uA: { value: a }, uB: { value: b }, uC: { value: c }, uBands: { value: planet.bands }, uSeed: { value: seed * 7.3 } },
    })
  }, [planet, seed])

  const trail = useMemo(() => new ShaderMaterial({
    vertexShader: ORBIT_VERTEX, fragmentShader: ORBIT_FRAGMENT,
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: {
      uHead: { value: 0 }, uTail: { value: 0 }, uDirection: { value: 1 }, uFade: { value: 1 },
      uColor: { value: new Color(isEarth ? '#ffb43a' : planet.colors[2]) },
    },
  }), [planet, isEarth])

  useFrame((_, delta) => {
    group.current?.position.set(...planetAt(planet.body, stage.time))
    // Up close to Earth, the other planets shrink to the points of light they really are.
    if (!isEarth) group.current?.scale.setScalar(1 - Math.min(stage.dive * 1.3, 0.97))
    if (ball.current) ball.current.rotation.y += delta * 0.08
    const laps = (stage.time - target) / DAY_MS / planet.periodDays
    const u = trail.uniforms
    u.uHead.value = ((laps % 1) + 1) % 1
    u.uDirection.value = stage.speed < 0 ? -1 : 1
    u.uTail.value = Math.min(0.02 + (Math.abs(stage.speed) / planet.periodDays) * 0.3, 0.5)
    u.uFade.value = 1 - Math.min(stage.dive * 1.8, 1)
  })

  return (
    <>
      <mesh geometry={orbit} material={trail} frustumCulled={false} />
      <group ref={group}>
        {!isEarth && (
          <mesh ref={ball} material={surface}>
            <sphereGeometry args={[planet.radius, 48, 32]} />
          </mesh>
        )}
        {planet.body === Body.Saturn && <Rings radius={planet.radius} />}
      </group>
    </>
  )
}

function Rings({ radius }: { radius: number }) {
  return (
    <mesh scale={radius} rotation={[Math.PI / 2 - 0.47, 0.12, 0]}>
      <ringGeometry args={[1.25, 2.3, 96, 1]} />
      <shaderMaterial
        transparent depthWrite={false} side={DoubleSide} fragmentShader={RING_FRAGMENT}
        vertexShader={`varying vec3 vPos; varying vec3 vWorld;
          void main(){ vPos = position; vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`}
      />
    </mesh>
  )
}

function Sun() {
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), [])
  const corona = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')!
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
    for (const [at, alpha] of [[0, 0.95], [0.16, 0.7], [0.3, 0.22], [0.55, 0.06], [1, 0]]) g.addColorStop(at, `rgba(255,176,72,${alpha})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 256)
    return new CanvasTexture(canvas)
  }, [])
  useFrame((_, delta) => { uniforms.uTime.value += delta })
  return (
    <>
      <mesh>
        <sphereGeometry args={[1.15, 64, 48]} />
        <shaderMaterial vertexShader={BALL_VERTEX} fragmentShader={SUN_FRAGMENT} uniforms={uniforms} />
      </mesh>
      <sprite scale={11}>
        <spriteMaterial map={corona} blending={AdditiveBlending} depthWrite={false} transparent />
      </sprite>
    </>
  )
}

export default function SolarSystem({ target }: { target: number }) {
  return (
    <>
      <Sun />
      {PLANETS.map((planet, i) => <Planet key={planet.name} planet={planet} target={target} seed={i} />)}
    </>
  )
}
