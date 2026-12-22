// Downloads NASA's slower or static collections once and trims them into public/data, so the archive opens
// instantly and still works when data.nasa.gov is down. Run by hand: npm run data:archive -- spacewalks
import { readFile, writeFile } from 'node:fs/promises'

const LEGACY = 'https://data.nasa.gov/docs/legacy'
const only = process.argv.slice(2)

async function get(url, init = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(50_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.text()
    } catch (error) {
      if (attempt === 1) throw error
    }
  }
}
const json = async (url, init) => JSON.parse(await get(url, init))

function csv(text) {
  const rows = [[]]
  let cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; if (c === '\n') rows.push([]) }
    else cell += c
  }
  rows.at(-1).push(cell)
  return rows
}
const tidy = (text, max = 400) => {
  const flat = String(text ?? '').replace(/[ÂÃ�\u0080-\u009f]/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max).replace(/\s+\S*$/, '')}…` : flat
}
const day = (value) => String(value ?? '').slice(0, 10)

const collections = {
  // Every item: { t: title, d: day or year, s: short description, u: link }
  async spacewalks() {
    const rows = csv(await get(`${LEGACY}/Extra-vehicular_Activity_EVA_-_US_and_Russia/Extra-vehicular_Activity_EVA_-_US_and_Russia_rows.csv`)).slice(1)
    return rows.filter((r) => /^\d\d\/\d\d\/\d{4}$/.test(r[4])).map(([, , crew, vehicle, date, duration, purpose]) => {
      const [m, d, y] = date.split('/')
      return { t: crew.split(/\s{2,}/).map((n) => n.trim()).filter(Boolean).join(', '), d: `${y}-${m}-${d}`, v: tidy(vehicle, 60), h: duration, s: tidy(purpose, 420) }
    }).sort((a, b) => (a.d < b.d ? -1 : 1))
  },
  async software() {
    const { releases } = await json('https://raw.githubusercontent.com/nasa/Open-Source-Catalog/master/code.json')
    const seen = new Set()
    return releases.filter((r) => r.name && !seen.has(r.name) && seen.add(r.name)).map((r) => ({ t: tidy(r.name, 140), s: tidy(r.description, 220), u: r.repositoryURL }))
  },
  async facilities() {
    const rows = await json(`${LEGACY}/gvk9-iz74.json`)
    return rows.filter((r) => r.facility).map((r) => ({
      t: tidy(r.facility, 120), d: day(r.occupied).slice(0, 4), s: tidy([r.center, r.city, r.state].filter((x, i, all) => x && all.indexOf(x) === i).join(', '), 140),
    }))
  },
  async patents() {
    const rows = await json(`${LEGACY}/NASA_Patents/gquh-watm.json`)
    return rows.filter((r) => r.title && r.patent_number).map((r) => ({
      t: tidy(r.title, 160), s: tidy([r.center, r.status].filter(Boolean).join(', '), 100), u: `https://patents.google.com/patent/US${String(r.patent_number).replace(/\D/g, '')}`,
    }))
  },
  async comets() {
    const rows = await json(`${LEGACY}/Near-Earth_Comets_-_Orbital_Elements/b67r-rgxc.json`)
    return rows.map((r) => ({ t: r.object ?? r.object_name, s: `Circles the Sun every ${Number(r.p_yr).toFixed(1)} years and comes as close as ${Number(r.q_au_1).toFixed(2)} AU to it.` })).filter((r) => r.t)
  },
  async exoplanets() {
    const query = 'select hostname,pl_name,sy_dist,disc_year,pl_rade,pl_orbper from pscomppars where sy_dist<41 order by sy_dist'
    const rows = await json(`https://exoplanetarchive.ipac.caltech.edu/TAP/sync?format=json&query=${encodeURIComponent(query)}`)
    return rows.map((r) => ({
      t: r.pl_name, star: r.hostname, ly: Number((r.sy_dist * 3.26156).toFixed(2)), d: String(r.disc_year),
      r: r.pl_rade && Number(r.pl_rade.toFixed(1)), p: r.pl_orbper && Number(r.pl_orbper.toFixed(1)),
    }))
  },
  async flights() {
    const query = await readFile('scripts/crew.rq', 'utf8')
    const body = await json(`https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`, { headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'sky-app-build/1.0' } })
    const seen = new Set()
    // Stations launched empty, a cancelled flight, a launch pad abort and a rocket plane.
    const skip = /^(Q\d+|Mercury-Atlas 10|X-15 .*|Skylab|Salyut \d|Soyuz 7K-ST No\.16L|Tiangong-\d|Tianhe)$/
    // Landing dates that Wikidata lacks or has wrong.
    const landed = {
      'STS-51-L': '1986-01-28', 'STS-107': '2003-02-01', 'STS-76': '1996-03-31', 'Skylab 4': '1974-02-08', 'Soyuz 24': '1977-02-25',
      'Soyuz TM-22': '1996-02-29', 'Soyuz TMA-16M': '2015-09-12', 'Soyuz MS-23': '2023-09-27', 'Soyuz MS-24': '2024-04-06', 'Soyuz MS-25': '2024-09-23',
      'Shenzhou 18': '2024-11-04', 'Shenzhou 19': '2025-04-30', 'Shenzhou 20': '2025-11-14', 'Galactic 04': '2023-10-06',
    }
    return body.results.bindings.flatMap((r) => {
      const t = r.mLabel.value, d = day(r.launch.value)
      if (skip.test(t) || seen.has(t)) return []
      seen.add(t)
      let end = landed[t] ?? day(r.land?.value)
      if (!end && /Blue Origin/.test(t)) end = d
      // No shuttle flight lasted 18 days, so a longer one is a typing mistake at the source.
      if (/^STS-/.test(t) && (new Date(end) - new Date(d)) / 86_400_000 > 18) end = null
      // Wikidata lists only one of the four people on this flight.
      const crew = t === 'Artemis II' ? ['Reid Wiseman', 'Victor Glover', 'Christina Koch', 'Jeremy Hansen'] : r.crew.value.split('|')
      return [{ t, d, e: end || null, c: crew }]
    })
  },
}

await Promise.all(Object.entries(collections).filter(([id]) => !only.length || only.includes(id)).map(async ([id, load]) => {
  try {
    const items = await load()
    if (!items.length) throw new Error('empty')
    const text = JSON.stringify(items)
    await writeFile(`public/data/${id}.json`, text)
    console.log(id, items.length, `${Math.round(text.length / 1024)} KB`, JSON.stringify(items[Math.floor(items.length / 2)]).slice(0, 300))
  } catch (error) { console.log('KEPT OLD', id, error.message) }
}))
