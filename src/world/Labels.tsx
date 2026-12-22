import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { PLANETS, planetAt } from '../lib/sky'
import { stage } from './stage'

const spans: (HTMLSpanElement | null)[] = []
const point = new Vector3()

export function Labels() {
  return PLANETS.map((planet, i) => (
    <span
      key={planet.name}
      ref={(el) => { spans[i] = el }}
      className="lens pointer-events-none absolute top-0 left-0 text-sm font-semibold whitespace-nowrap will-change-transform"
      style={{ opacity: 0 }}
    >
      {planet.name}
    </span>
  ))
}

/** Pins each name under its planet once time has slowed down enough to read it. */
export function LabelProjector() {
  const size = useThree((s) => s.size)
  useFrame(({ camera }) => {
    const still = 1 - Math.min(Math.abs(stage.speed) / 200, 1)
    const shown = (1 - stage.home) * still * stage.rewind * Math.max(0, 1 - stage.dive * 5)
    PLANETS.forEach((planet, i) => {
      const span = spans[i]
      if (!span) return
      const [x, y, z] = planetAt(planet.body, stage.time)
      point.set(x, y - planet.radius - 0.15, z).project(camera)
      const inView = point.z < 1 && Math.abs(point.x) < 1.1 && Math.abs(point.y) < 1.1
      span.style.opacity = String(inView ? shown : 0)
      if (inView) span.style.transform = `translate(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px) translateX(-50%)`
    })
  })
  return null
}
