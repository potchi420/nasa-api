import { BufferAttribute, BufferGeometry, Color, DataTexture, IcosahedronGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, MeshStandardMaterial, Quaternion, RepeatWrapping, RGBAFormat, Vector3 } from 'three'
import { tinted, type Look } from './looks'

/** The same numbers every time, so a place looks the same when you come back. */
export function dice(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Ground too small to be seen from orbit: pebbles in sand on Mars, dust full of tiny craters on the Moon, cracked slabs of lava on Venus. It repeats without a seam. */
export function gritTexture(kind: Look['kind']): DataTexture {
  const mars = kind === 1 || kind === 3
  const n = 512, h = new Float32Array(n * n), roll = dice(mars ? 7 : 11), tone = new Float32Array(n * n)
  const at = (x: number, y: number) => ((y % n + n) % n) * n + ((x % n + n) % n)
  const stamp = (x: number, y: number, r: number, f: (d: number) => number, t: number) => {
    const reach = Math.ceil(r * 1.6)
    for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) {
      const d = Math.hypot(a - (x % 1), b - (y % 1)) / r
      if (d > 1.6) continue
      const i = at(Math.floor(x) + a, Math.floor(y) + b), v = f(d)
      h[i] += v * r
      if (d < 1) tone[i] += t * (1 - d * d)
    }
  }
  // Broad swells first, then thousands of small things, most of them tiny.
  for (let o = 0; o < 5; o++) {
    const m = 4 << o, grid = Float32Array.from({ length: m * m }, () => roll() - 0.5), k = m / n
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x * k, v = y * k, i = Math.floor(u), j = Math.floor(v), f = (u - i) ** 2 * (3 - 2 * (u - i)), g = (v - j) ** 2 * (3 - 2 * (v - j)), q = (a: number, b: number) => grid[((j + b) % m) * m + ((i + a) % m)]
      const s = (q(0, 0) * (1 - f) + q(1, 0) * f) * (1 - g) + (q(0, 1) * (1 - f) + q(1, 1) * f) * g
      h[y * n + x] += (s * 14) / 1.7 ** o
      tone[y * n + x] += (s * 0.5) / 1.4 ** o
    }
  }
  for (let i = 0; i < (mars ? 2600 : 2200); i++) {
    const r = Math.min(mars ? 8 : 15, (mars ? 1.1 : 1.3) * (1 - roll()) ** (mars ? -0.5 : -0.68)), x = roll() * n, y = roll() * n
    if (mars || roll() < 0.22) stamp(x, y, mars ? r : r * 0.5, (d) => (d < 1 ? (mars ? 0.5 : 0.75) * Math.sqrt(1 - d * d) : 0), (roll() - 0.6) * 0.5)
    else stamp(x, y, r, (d) => (d < 1 ? -0.42 * (1 - d * d) + 0.1 * d * d : 0.1 * Math.exp(-(d - 1) * 5)), 0.1 * (roll() - 0.3))
  }
  if (kind === 2) slabs(n, h, tone, roll)
  const data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, sx = (h[at(x + 1, y)] - h[at(x - 1, y)]) / 2, sy = (h[at(x, y + 1)] - h[at(x, y - 1)]) / 2, l = Math.hypot(sx, sy, 1)
    const hollow = h[i] - (h[at(x + 4, y)] + h[at(x - 4, y)] + h[at(x, y + 4)] + h[at(x, y - 4)]) / 4
    data[i * 4] = 127.5 - (sx / l) * 127; data[i * 4 + 1] = 127.5 - (sy / l) * 127
    data[i * 4 + 2] = Math.min(255, Math.max(0, 127.5 + tone[i] * 70 + hollow * 9)); data[i * 4 + 3] = 255
  }
  const t = new DataTexture(data, n, n, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** The ground Venera 13 photographed: flat plates of rock, split into pieces, with dark grains in between. */
function slabs(n: number, h: Float32Array, tone: Float32Array, roll: () => number) {
  const m = 7, cell = n / m, p = Array.from({ length: m * m }, () => ({ x: roll(), y: roll(), up: roll(), lean: [roll() - 0.5, roll() - 0.5], shade: roll() }))
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // A little warp keeps the cracks from being straight.
    const u = (x + 5 * Math.sin((y / n) * 37.7) + 3 * Math.sin((y / n) * 94.2 + 2)) / cell, v = (y + 5 * Math.sin((x / n) * 31.4 + 1) + 3 * Math.sin((x / n) * 81.7)) / cell, i = Math.floor(u), j = Math.floor(v)
    let one = 9, two = 9, near = p[0], dx = 0, dy = 0
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const q = p[((j + b + 2 * m) % m) * m + ((i + a + 2 * m) % m)], ex = i + a + q.x - u, ey = (j + b + q.y - v) * 1.5, d = Math.hypot(ex, ey)
      if (d < one) { two = one; one = d; near = q; dx = ex; dy = ey } else if (d < two) two = d
    }
    const k = y * n + x, edge = Math.min(1, Math.max(0, (two - one - 0.05) / 0.09)), plate = edge * edge * (3 - 2 * edge), layer = near.up > 0.28 ? 1 : 0.25
    h[k] = h[k] * (0.22 + 0.5 * (1 - plate * layer)) + plate * layer * (7 + near.up * 9 + (dx * near.lean[0] + dy * near.lean[1]) * 7)
    tone[k] = tone[k] * 0.35 + (plate * layer - 0.6) * 1.1 + (near.shade - 0.5) * 0.5
  }
}

/** A boulder: a ball with flat pieces struck off and a rough skin. */
function rock(seed: number, detail: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, detail), p = g.getAttribute('position') as BufferAttribute, roll = dice(seed), v = new Vector3()
  const cuts = Array.from({ length: 13 }, () => ({ n: new Vector3(roll() - 0.5, (roll() - 0.5) * 0.8, roll() - 0.5).normalize(), d: 0.52 + roll() * 0.38 }))
  const wave = [roll() * 6, roll() * 6, roll() * 6]
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    let r = 1
    for (const c of cuts) { const f = v.dot(c.n); if (f > 0.05) r = Math.min(r, c.d / f) }
    r *= 1 + 0.035 * Math.sin(v.x * 9 + wave[0]) * Math.sin(v.y * 11 + wave[1]) + 0.02 * Math.sin(v.z * 23 + wave[2])
    p.setXYZ(i, v.x * r, v.y * r * 0.72, v.z * r)
  }
  g.computeVertexNormals()
  return g
}

/** Loose rocks round the place you look at. Orbiters can't see most of them, so these are made up. */
export class Rocks {
  readonly meshes: InstancedMesh[]
  private at = [NaN, NaN]
  constructor(private look: Look['rocks'], private seed: number, few: boolean) {
    const material = new MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true, envMapIntensity: 0 })
    this.count = few ? 260 : 560
    this.meshes = [1, 2, 3, 4].map((s) => { const m = new InstancedMesh(rock(s * 31 + seed, 3), material, this.count); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; return m })
  }
  private count: number

  /** Lays them out again once you have moved on. Places are metres from `base`. */
  lay(x: number, z: number, base: [number, number], keep: { x: number; z: number; r: number }[], height: (x: number, z: number) => number, force = false): boolean {
    const cell = 12, cx = Math.round(x / cell), cz = Math.round(z / cell)
    if (!force && Math.abs(cx - this.at[0]) < 2 && Math.abs(cz - this.at[1]) < 2) return false
    this.at = [cx, cz]
    const n = this.meshes.map(() => 0), m = new Matrix4(), q = new Quaternion(), e = new Vector3(), s = new Vector3(), tint = new Color(), reach = 8
    for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) {
      const far = Math.hypot(a, b) * cell
      if (far > reach * cell) continue
      const roll = dice(Math.imul(cx + a, 73856093) ^ Math.imul(cz + b, 19349663) ^ this.seed)
      // Rocks lie in patches, with bare ground between them.
      const thick = roll() ** 2 * this.look.thick
      for (let i = 0; i < thick; i++) {
        const px = (cx + a + roll()) * cell, pz = (cz + b + roll()) * cell, size = Math.min(this.look.largest, 0.05 * (1 - roll()) ** -0.62), kind = Math.floor(roll() * 4), spin = roll() * 6.3, wide = 0.8 + roll() * 0.5, tone = roll()
        if (size < far * 0.0022 || keep.some((k) => Math.hypot(px - k.x, pz - k.z) < k.r + size) || n[kind] >= this.count) continue
        q.setFromAxisAngle(s.set(0, 1, 0), spin)
        m.compose(e.set(px - base[0], height(px, pz) + size * 0.2 * this.look.flat, pz - base[1]), q, new Vector3(size * wide, size * this.look.flat, size / wide))
        this.meshes[kind].setMatrixAt(n[kind], m)
        const l = 0.75 + tone * 0.5
        this.meshes[kind].setColorAt(n[kind]++, tinted(tint, this.look.colour, l))
      }
    }
    this.meshes.forEach((mesh, i) => { mesh.count = n[i]; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true })
    return true
  }
  dispose() { for (const m of this.meshes) { m.geometry.dispose(); m.dispose() } (this.meshes[0].material as MeshStandardMaterial).dispose() }
}
