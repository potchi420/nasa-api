import { BufferAttribute, BufferGeometry, Color, Line, ShaderMaterial } from 'three'
import { DAY_MS, type Vec } from './ephemeris'
import { LINE_VERTEX, ORBIT_FRAGMENT, PATH_FRAGMENT } from './shaders'

function build(points: Vec[], when: number[]): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3))
  geometry.setAttribute('aWhen', new BufferAttribute(new Float32Array(when), 1))
  return geometry
}

/** A closed loop sampled from real positions over one lap. */
export class Orbit {
  private uniforms: { uHead: { value: number }; uAlpha: { value: number }; uColor: { value: Color } }
  readonly line: Line<BufferGeometry, ShaderMaterial>
  private start = NaN
  constructor(color: string, private periodDays: number, private at: (time: number) => Vec, private steps: number, private keepDays: number) {
    this.uniforms = { uHead: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new Color(color) } }
    this.line = new Line(new BufferGeometry(), new ShaderMaterial({ vertexShader: LINE_VERTEX, fragmentShader: ORBIT_FRAGMENT, uniforms: this.uniforms, transparent: true, depthWrite: false }))
    this.line.frustumCulled = false
  }
  update(time: number, centre: Vec, alpha: number) {
    this.line.visible = alpha > 0.01
    if (!this.line.visible) return
    if (!(Math.abs(time - this.start) < this.keepDays * DAY_MS)) {
      this.start = time
      const points: Vec[] = [], when: number[] = []
      for (let i = 0; i <= this.steps; i++) {
        points.push(this.at(time - (i / this.steps) * this.periodDays * DAY_MS))
        when.push(1 - i / this.steps)
      }
      this.line.geometry.dispose()
      this.line.geometry = build(points, when)
    }
    const laps = (time - this.start) / DAY_MS / this.periodDays
    this.uniforms.uHead.value = ((laps % 1) + 1) % 1
    this.uniforms.uAlpha.value = alpha
    this.line.position.set(...centre)
  }
  dispose() { this.line.geometry.dispose(); this.line.material.dispose() }
}

/** An open path, such as a spacecraft's flight. Times are measured from `origin` to stay precise. */
export class Path {
  private uniforms
  readonly line: Line<BufferGeometry, ShaderMaterial>
  constructor(points: Vec[], times: number[], private origin: number, color: string, tailDays: number, ahead: number) {
    this.uniforms = { uNow: { value: 0 }, uTail: { value: tailDays }, uAhead: { value: ahead }, uAlpha: { value: 1 }, uColor: { value: new Color(color) } }
    this.line = new Line(build(points, times.map((t) => (t - origin) / DAY_MS)), new ShaderMaterial({
      vertexShader: LINE_VERTEX, fragmentShader: PATH_FRAGMENT, uniforms: this.uniforms, transparent: true, depthWrite: false,
    }))
    this.line.frustumCulled = false
  }
  update(time: number, centre: Vec, alpha: number) {
    this.line.visible = alpha > 0.01
    this.uniforms.uNow.value = (time - this.origin) / DAY_MS
    this.uniforms.uAlpha.value = alpha
    this.line.position.set(...centre)
  }
  dispose() { this.line.geometry.dispose(); this.line.material.dispose() }
}
