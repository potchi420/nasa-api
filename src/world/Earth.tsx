import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import {
  AdditiveBlending, BackSide, Color, DataTexture, Group, Mesh, Quaternion, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, Vector3,
} from 'three'
import { Body } from 'astronomy-engine'
import { moonOffset, planetAt } from '../lib/sky'
import { AIR_FRAGMENT, BALL_VERTEX, EARTH_FRAGMENT } from './shaders'
import { stage } from './stage'

const RADIUS = 0.26
/** Earth's real tilt, so summer and winter light fall on the right hemisphere. */
const TILT = new Quaternion().setFromUnitVectors(
  new Vector3(0, 1, 0),
  new Vector3(0, Math.cos(0.40909), -Math.sin(0.40909)),
)
const UNTILT = TILT.clone().invert()
/** A rough guess at the visitor's own longitude, so the globe opens on their side of the world. */
const HOME_LONGITUDE = (-new Date().getTimezoneOffset() / 60) * (Math.PI / 12)
const eye = new Vector3()

export default function Earth({ image }: { image: HTMLImageElement | null }) {
  const group = useRef<Group>(null)
  const globe = useRef<Mesh>(null)
  const moon = useRef<Mesh>(null)
  const maxAnisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy())
  const [base, moonMap] = useLoader(TextureLoader, ['/textures/earth-base.jpg', '/textures/moon.jpg'])

  const material = useMemo(() => {
    const blank = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    blank.needsUpdate = true
    return new ShaderMaterial({
      vertexShader: BALL_VERTEX, fragmentShader: EARTH_FRAGMENT,
      uniforms: { uBase: { value: null }, uDay: { value: blank }, uMix: { value: 0 }, uAmbient: { value: 0.2 } },
    })
  }, [])

  useEffect(() => {
    for (const map of [base, moonMap]) {
      map.colorSpace = SRGBColorSpace
      map.anisotropy = Math.min(8, maxAnisotropy)
      map.needsUpdate = true
    }
    material.uniforms.uBase.value = base
  }, [base, moonMap, material, maxAnisotropy])

  useEffect(() => {
    material.uniforms.uMix.value = 0
    if (!image) return
    const texture = new Texture(image)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = Math.min(8, maxAnisotropy)
    texture.needsUpdate = true
    material.uniforms.uDay.value = texture
    return () => texture.dispose()
  }, [image, material, maxAnisotropy])

  useFrame(({ camera }, delta) => {
    if (!group.current || !globe.current || !moon.current) return
    group.current.position.set(...planetAt(Body.Earth, stage.time))
    moon.current.position.set(...moonOffset(stage.time, 0.55 + stage.dive * 1.15))
    // On some dates the Moon lies between us and Earth; don't fly through it.
    moon.current.visible = moon.current.getWorldPosition(eye).distanceTo(camera.position) > 0.4
    moon.current.lookAt(group.current.position)
    if (image) material.uniforms.uMix.value = Math.min(1, material.uniforms.uMix.value + delta * 0.8)
    // From afar a little fill light keeps Earth readable; up close, night is night.
    material.uniforms.uAmbient.value = 0.2 - Math.min(stage.dive, 1) * 0.188
    // Which way the camera lies, seen from the tilted globe.
    eye.copy(camera.position).sub(group.current.position).applyQuaternion(UNTILT)
    globe.current.rotation.y = Math.atan2(-eye.z, eye.x) - HOME_LONGITUDE + stage.globe * Math.PI * 1.7
  })

  return (
    <group ref={group}>
      <group quaternion={TILT}>
        <mesh ref={globe} material={material}>
          <sphereGeometry args={[RADIUS, 128, 96]} />
        </mesh>
      </group>
      <mesh scale={1.045}>
        <sphereGeometry args={[RADIUS, 64, 48]} />
        <shaderMaterial
          vertexShader={BALL_VERTEX} fragmentShader={AIR_FRAGMENT}
          side={BackSide} transparent depthWrite={false} blending={AdditiveBlending}
        />
      </mesh>
      <mesh ref={moon}>
        <sphereGeometry args={[RADIUS * 0.27, 48, 32]} />
        <meshStandardMaterial map={moonMap} roughness={1} color={new Color(1.3, 1.3, 1.3)} />
      </mesh>
    </group>
  )
}
