import { CylinderGeometry, ConeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector2, type BufferGeometry } from 'three'

/** Venera 13, drawn from its photographs: a ball on a crushable ring, a flat brake on top and an antenna coiled above it. About 2.7 metres tall. */
export function venera(): Group {
  const steel = new MeshStandardMaterial({ color: '#8d8a84', metalness: 0.35, roughness: 0.6, envMapIntensity: 0.25 })
  const dark = new MeshStandardMaterial({ color: '#4a4641', metalness: 0.3, roughness: 0.75, envMapIntensity: 0.2 })
  const pale = new MeshStandardMaterial({ color: '#c9c2b2', metalness: 0.1, roughness: 0.8, envMapIntensity: 0.2 })
  const g = new Group()
  const put = (shape: BufferGeometry, m: MeshStandardMaterial, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new Mesh(shape, m)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rx, ry, rz)
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
    return mesh
  }
  // The ring it landed on, with the teeth that kept it from sliding.
  put(new TorusGeometry(0.98, 0.13, 14, 56), steel, 0, 0.14, 0, Math.PI / 2)
  for (let i = 0; i < 36; i++) { const a = (i / 36) * 2 * Math.PI; put(new ConeGeometry(0.045, 0.13, 4), pale, Math.cos(a) * 1.13, 0.16, Math.sin(a) * 1.13, 0, -a, -Math.PI / 2) }
  // Struts up to the ball.
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * 2 * Math.PI
    const strut = put(new CylinderGeometry(0.028, 0.028, 0.72, 8), dark, Math.cos(a) * 0.78, 0.5, Math.sin(a) * 0.78)
    strut.rotation.order = 'YXZ'
    strut.rotation.y = -a
    strut.rotation.z = 0.55
  }
  put(new SphereGeometry(0.55, 40, 28), steel, 0, 0.95, 0)
  put(new TorusGeometry(0.555, 0.035, 10, 48), dark, 0, 0.95, 0, Math.PI / 2)
  // The brake: a flat dish that slowed the fall in air as thick as this.
  put(new LatheGeometry([[0.2, 0], [0.62, 0.02], [1.02, 0.1], [1.05, 0.13], [1.02, 0.14], [0.62, 0.07], [0.2, 0.05]].map(([x, y]) => new Vector2(x, y)), 56), steel, 0, 1.5, 0)
  put(new CylinderGeometry(0.34, 0.4, 0.42, 32), pale, 0, 1.68, 0)
  put(new CylinderGeometry(0.27, 0.27, 0.62, 28), dark, 0, 2.16, 0)
  for (let i = 0; i < 6; i++) put(new TorusGeometry(0.285, 0.014, 8, 36), steel, 0, 1.92 + i * 0.1, 0, Math.PI / 2 + 0.12)
  put(new SphereGeometry(0.27, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 2.47, 0)
  // Two camera windows, their caps on the ground, the arm that felt the soil, and the drill's box.
  for (const side of [0, Math.PI]) {
    const c = Math.cos(side + 0.4), s = Math.sin(side + 0.4)
    put(new CylinderGeometry(0.1, 0.12, 0.24, 20), pale, c * 0.52, 1.1, s * 0.52, 0, -(side + 0.4), -Math.PI / 2 - 0.35)
    put(new CylinderGeometry(0.1, 0.11, 0.07, 20, 1, false, 0, Math.PI), pale, c * 1.62, 0.05, s * 1.62, 0.06, 1.2)
  }
  put(new CylinderGeometry(0.03, 0.03, 0.8, 8), steel, 1.05, 0.33, -0.75, 0, 0.65, 1.05)
  put(new CylinderGeometry(0.075, 0.06, 0.16, 12), dark, 1.33, 0.12, -0.96)
  put(new CylinderGeometry(0.13, 0.13, 0.36, 16), dark, -0.62, 0.42, 0.6)
  return g
}
