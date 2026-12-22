import { Component, Suspense, useMemo, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import { AdditiveBlending, Color } from 'three'
import Earth from './Earth'
import { LabelProjector, Labels } from './Labels'
import Rig from './Rig'
import SolarSystem from './SolarSystem'

function Stars() {
  const [positions, colors, sizes] = useMemo(() => {
    const count = 5200
    const p = new Float32Array(count * 3), c = new Float32Array(count * 3), s = new Float32Array(count)
    const tints = ['#ffffff', '#cfdcff', '#ffe9cc', '#ffd2a8'].map((hex) => new Color(hex))
    for (let i = 0; i < count; i++) {
      const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z)
      p.set([Math.cos(a) * r * 300, z * 300, Math.sin(a) * r * 300], i * 3)
      // Many faint stars and a few bright ones, as in a real sky.
      const bright = Math.pow(Math.random(), 7)
      const tint = tints[Math.floor(Math.random() * tints.length)]
      const level = 0.22 + bright * 0.78
      c.set([tint.r * level, tint.g * level, tint.b * level], i * 3)
      s[i] = 1.1 + bright * 2.6
    }
    return [p, c, s]
  }, [])
  return (
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
      </bufferGeometry>
      <shaderMaterial
        vertexColors transparent depthWrite={false} blending={AdditiveBlending}
        vertexShader={`attribute float aSize; varying vec3 vColor;
          void main(){ vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = aSize * ${Math.min(window.devicePixelRatio, 2).toFixed(2)}; }`}
        fragmentShader={`varying vec3 vColor;
          void main(){ float a = smoothstep(.5, .1, length(gl_PointCoord - .5)); gl_FragColor = vec4(vColor, a);
          #include <colorspace_fragment>
          }`}
      />
    </points>
  )
}

/** The story still reads without 3D, so a graphics failure hides the world and leaves the page. */
class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    if (!this.state.failed) return this.props.children
    return <p role="status" className="absolute top-4 right-4 max-w-60 text-sm text-dust">Your browser couldn't start the 3D view, so here is the story on its own.</p>
  }
}

export default function World({ target, image }: { target: number; image: HTMLImageElement | null }) {
  const best = Math.min(window.devicePixelRatio, 1.75)
  const [dpr, setDpr] = useState(best)
  return (
    <div className="fixed inset-0" aria-hidden>
      <Fallback>
        <Canvas flat dpr={dpr} camera={{ fov: 40, near: 0.02, far: 700 }} gl={{ antialias: true, powerPreference: 'high-performance' }}>
          <PerformanceMonitor onDecline={() => setDpr((v) => Math.max(0.8, v - 0.35))} />
          <color attach="background" args={['#07080f']} />
          <pointLight position={[0, 0, 0]} intensity={3.2} decay={0} />
          <Rig />
          <Stars />
          <SolarSystem target={target} />
          <Suspense fallback={null}>
            <Earth image={image} />
          </Suspense>
          <LabelProjector />
        </Canvas>
        <Labels />
      </Fallback>
    </div>
  )
}
