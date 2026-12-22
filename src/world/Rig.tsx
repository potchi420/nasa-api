import { useFrame, useThree } from '@react-three/fiber'
import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { Body } from 'astronomy-engine'
import { DAY_MS, planetAt } from '../lib/sky'
import { stage } from './stage'

const { lerp, smoothstep } = MathUtils
const UP = new Vector3(0, 1, 0)
const wide = new Vector3(), near = new Vector3(), earth = new Vector3(), toSun = new Vector3(), look = new Vector3()

/** Runs first each frame: turns scroll into a moment in time, then puts the camera where that moment needs it. */
export default function Rig() {
  const size = useThree((s) => s.size)

  useFrame(({ camera, clock }, delta) => {
    const cam = camera as PerspectiveCamera
    const dt = Math.min(delta, 0.1)

    const time = lerp(stage.now, stage.target, stage.rewind * (1 - stage.home))
    const speed = (time - stage.time) / DAY_MS / Math.max(dt, 0.001)
    stage.speed = lerp(stage.speed, speed, 1 - Math.exp(-dt * 9))
    stage.time = time

    const portrait = size.width / size.height < 0.85
    earth.set(...planetAt(Body.Earth, time))
    const [tx, , tz] = planetAt(Body.Earth, stage.target)
    const settled = Math.atan2(tz, tx)

    // Around the Sun: high and far at home, lower and closer as the years go by.
    const r = stage.rewind
    const angle = settled + lerp(lerp(2.4, 0.6, r), 2.4 + clock.elapsedTime * 0.012, stage.home)
    const height = lerp(lerp(0.62, 0.4, r), 0.36, stage.home)
    const distance = lerp(lerp(44, 19, r), 50, stage.home) * (portrait ? 1.45 : 1)
    wide.set(Math.cos(angle) * Math.cos(height), Math.sin(height), Math.sin(angle) * Math.cos(height)).multiplyScalar(distance)

    // Beside Earth: on the sunlit side, turned enough to see where night begins.
    const d = smoothstep(stage.dive, 0, 1)
    toSun.copy(earth).negate().normalize().applyAxisAngle(UP, 0.75)
    toSun.y += 0.22
    near.copy(toSun.normalize())

    // Close the distance by ratio, not by length, so the approach feels steady all the way in.
    wide.sub(earth)
    const from = wide.length()
    const to = portrait ? 1.35 : 1.02
    const gap = from * Math.pow(to / from, d)
    wide.normalize().lerp(near, d).normalize().multiplyScalar(gap)
    cam.position.copy(earth).add(wide)
    look.copy(earth).multiplyScalar(smoothstep(stage.dive, 0, 0.45))
    cam.lookAt(look)

    // Slide the subject clear of the text.
    const shift = Math.max(stage.home * 0.8, smoothstep(r, 0.6, 1), d)
    cam.setViewOffset(
      size.width, size.height,
      portrait ? 0 : -size.width * 0.2 * shift,
      portrait ? size.height * 0.2 * shift : 0,
      size.width, size.height,
    )
  })
  return null
}
