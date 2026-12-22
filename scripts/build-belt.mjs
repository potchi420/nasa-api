// Orbits of the largest real asteroids from JPL's Small-Body Database, packed for the graphics card.
// public/data/belt.bin: 7 floats each: a (AU), e, i, node, peri, mean anomaly at J2000 (radians), group (0 belt, 1 near Earth, 2 Trojan)
import { writeFile } from 'node:fs/promises'

const RAD = Math.PI / 180
async function ask(extra, limit) {
  const url = new URL('https://ssd-api.jpl.nasa.gov/sbdb_query.api')
  url.search = new URLSearchParams({ fields: 'a,e,i,om,w,ma,epoch', sort: 'H', limit: String(limit), ...extra })
  const res = await fetch(url, { signal: AbortSignal.timeout(55_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()).data
}
const groups = await Promise.all([ask({ 'sb-class': 'MBA' }, 7000), ask({ 'sb-group': 'neo', 'sb-kind': 'a' }, 1500), ask({ 'sb-class': 'TJN' }, 1500)])
const floats = groups.flatMap((rows, group) => rows.map((row) => row.map(Number)).filter((r) => r.every(Number.isFinite)).flatMap(([a, e, i, om, w, ma, epoch]) => {
  const motion = 0.01720209895 / a ** 1.5
  const m0 = (ma * RAD + motion * (2451545 - epoch)) % (2 * Math.PI)
  return [a, e, i * RAD, om * RAD, w * RAD, m0, group]
}))
await writeFile('public/data/belt.bin', Buffer.from(new Float32Array(floats).buffer))
console.log(floats.length / 7, 'asteroids')
