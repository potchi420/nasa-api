// Downloads the real paths of spacecraft, comets and asteroids from JPL Horizons and packs them into
// public/data/paths.bin + paths.json. Run by hand when a path needs refreshing: npm run data:paths -- juno webb
import { readFile, writeFile } from 'node:fs/promises'

const API = 'https://ssd.jpl.nasa.gov/api/horizons.api'
const J2000 = Date.UTC(2000, 0, 1, 12)
const LAST = '2035-01-01'
const craft = [
  ['voyager-1', '-31'], ['voyager-2', '-32'], ['pioneer-10', '-23'], ['pioneer-11', '-24'], ['new-horizons', '-98'],
  ['juno', '-61'], ['cassini', '-82'], ['galileo', '-77'], ['webb', '-170'], ['parker', '-96'], ['rosetta', '-226'],
  ['roadster', '-143205'], ['osiris-rex', '-64'], ['dawn', '-203'], ['lucy', '-49'], ['bepicolombo', '-121'],
  ['soho', '-21'], ['stereo-a', '-234'], ['psyche', '-255'], ['europa-clipper', '-159'], ['messenger', '-236'],
  ['ulysses', '-55'],
]
const small = [
  ['ceres', '1;'], ['vesta', '4;'], ['eros', '433;'], ['bennu', '101955;'], ['apophis', '99942;'],
  ['halley', 'DES=1P;CAP'], ['hale-bopp', 'DES=C/1995 O1;CAP'], ['67p', 'DES=67P;CAP'],
]

async function ask(command, start, stop, step) {
  const q = (v) => `'${v}'`
  const params = new URLSearchParams({
    format: 'text', COMMAND: q(command), OBJ_DATA: q('NO'), EPHEM_TYPE: q('VECTORS'), CENTER: q('500@10'),
    START_TIME: q(start), STOP_TIME: q(stop), STEP_SIZE: q(step), OUT_UNITS: q('AU-D'), VEC_TABLE: q('2'), CSV_FORMAT: q('YES'),
  })
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(90_000) })
      if (res.ok) return await res.text()
      throw new Error(`HTTP ${res.status}`)
    } catch (error) {
      if (attempt === 2) throw error
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
    }
  }
}

const limit = (text, word) => {
  const m = text.match(new RegExp(`${word} A\\.D\\. (\\d{4})-([A-Z]{3})-(\\d{2})`, 'i'))
  if (!m) return null
  const month = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.indexOf(m[2].toUpperCase()) / 3
  return new Date(Date.UTC(+m[1], month, +m[3] + (word === 'prior to' ? 1 : -1))).toISOString().slice(0, 10)
}

async function table(id, command, isCraft) {
  let start = '1900-01-01', stop = LAST
  const step = isCraft ? '1d' : '2d'
  for (let i = 0; i < 4; i++) {
    const text = await ask(command, start, stop, step)
    const body = text.split('$$SOE')[1]?.split('$$EOE')[0]
    if (body) return body.trim().split('\n').map((line) => {
      const c = line.split(',')
      return [(Number(c[0]) - 2451545) * 1440, ...c.slice(2, 8).map(Number)]
    })
    const from = limit(text, 'prior to'), to = limit(text, 'after')
    if (from) start = from
    else if (to) stop = to
    else throw new Error(`${id}: ${text.slice(0, 600)}`)
  }
  throw new Error(`${id}: no range`)
}

function hermite(a, b, t) {
  const h = (b[0] - a[0]) / 1440, s = (t - a[0]) / (b[0] - a[0]), s2 = s * s, s3 = s2 * s
  return [1, 2, 3].map((k) =>
    (2 * s3 - 3 * s2 + 1) * a[k] + (s3 - 2 * s2 + s) * h * a[k + 3] + (3 * s2 - 2 * s3) * b[k] + (s3 - s2) * h * b[k + 3])
}

/** Keeps only the points needed for a smooth curve to stay within about 1,500 km (more, far from the Sun). */
function thin(rows) {
  const fits = (i, j) => {
    const stride = Math.max(1, Math.floor((j - i) / 24))
    for (let k = i + 1; k < j; k += stride) {
      const p = hermite(rows[i], rows[j], rows[k][0])
      const off = Math.hypot(p[0] - rows[k][1], p[1] - rows[k][2], p[2] - rows[k][3])
      if (off > Math.max(1e-5, 2e-6 * Math.hypot(rows[k][1], rows[k][2], rows[k][3]))) return false
    }
    return true
  }
  const kept = [rows[0]]
  for (let i = 0; i < rows.length - 1; ) {
    let good = 1, bad = 2
    while (i + bad < rows.length && fits(i, i + bad)) { good = bad; bad *= 2 }
    bad = Math.min(bad, rows.length - i)
    while (bad - good > 1) { const mid = (good + bad) >> 1; if (fits(i, i + mid)) good = mid; else bad = mid }
    i += good
    kept.push(rows[i])
  }
  return kept
}

const only = process.argv.slice(2)
const oldIndex = JSON.parse(await readFile('public/data/paths.json', 'utf8').catch(() => '{}'))
const oldBytes = await readFile('public/data/paths.bin').catch(() => Buffer.alloc(0))
const index = {}, chunks = []
let offset = 0
const jobs = [...craft.map((c) => [...c, true]), ...small.map((s) => [...s, false])]
const results = new Map()
const queue = jobs.filter(([id]) => !only.length || only.includes(id))
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job; (job = queue.shift()); ) {
    const [id, command, isCraft] = job
    try {
      const rows = await table(id, command, isCraft)
      const kept = thin(rows)
      results.set(id, kept)
      console.log(id, rows.length, '->', kept.length)
    } catch (error) { console.log('FAILED', String(error).slice(0, 700)) }
  }
}))
for (const [id] of jobs) {
  const rows = results.get(id), old = oldIndex[id]
  if (!rows) {
    if (!old) continue
    // Not asked for, or the download failed: keep the copy we have.
    chunks.push(oldBytes.subarray(old.offset, old.offset + old.count * 28))
    index[id] = { ...old, offset }
    offset += old.count * 28
    continue
  }
  const buffer = Buffer.alloc(rows.length * 28)
  rows.forEach((row, i) => {
    buffer.writeInt32LE(Math.round(row[0]), i * 28)
    for (let k = 1; k < 7; k++) buffer.writeFloatLE(row[k], i * 28 + k * 4)
  })
  index[id] = { offset, count: rows.length, from: J2000 + Math.round(rows[0][0]) * 60000, to: J2000 + Math.round(rows.at(-1)[0]) * 60000 }
  offset += buffer.length
  chunks.push(buffer)
}
await writeFile('public/data/paths.bin', Buffer.concat(chunks))
await writeFile('public/data/paths.json', JSON.stringify(index))
console.log('bytes', offset)
