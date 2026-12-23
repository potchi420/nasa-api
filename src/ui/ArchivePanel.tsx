import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { Flyby, Study } from '../../shared/types'
import { formatDay } from '../../shared/dates'
import { worldId } from '../space/worlds'
import { useCollection, type Exoplanet, type Flight, type Spacewalk } from '../day/data'
import { libraryPage, searchLibrary, type LibraryItem } from '../day/images'
import SoundPanel from './Sound'

interface Row { key: string; title: string; text?: string; note?: string; url?: string; day?: string; go?: string }
const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec'

function useLive<T>(load: () => Promise<T>, key: string): T | null | 'failed' {
  const [state, setState] = useState<T | null | 'failed'>(null)
  useEffect(() => {
    let live = true
    setState(null)
    load().then((x) => live && setState(x)).catch(() => live && setState('failed'))
    return () => { live = false }
    // The key stands for everything the loader depends on.
    // oxlint-disable-next-line
  }, [key])
  return state
}

function Rows({ rows, onDay, onSelect }: { rows: Row[]; onDay: (day: string) => void; onSelect: (id: string) => void }) {
  const [count, setCount] = useState(30)
  if (!rows.length) return <p className="mt-4 text-dust">Nothing matches. Try another word.</p>
  return (
    <>
      <p className="mt-3 text-sm text-dust">{rows.length.toLocaleString('en')} on record</p>
      <ul className="mt-3 space-y-4">
        {rows.slice(0, count).map((r) => (
          <li key={r.key}>
            {r.url ? <a className="quiet font-semibold" href={r.url} target="_blank" rel="noreferrer">{r.title}</a>
              : r.day || r.go ? <button type="button" className="quiet text-left font-semibold" onClick={() => (r.go ? onSelect(r.go) : onDay(r.day!))}>{r.title}</button>
              : <span className="font-semibold">{r.title}</span>}
            {r.note && <span className="text-dust"> {r.note}</span>}
            {r.text && <p className="text-[0.95rem] text-dust">{r.text}</p>}
          </li>
        ))}
      </ul>
      {rows.length > count && <button type="button" className="quiet mt-5" onClick={() => setCount(count + 60)}>Show more</button>}
    </>
  )
}

type Going = { onDay: (day: string) => void; onSelect: (id: string) => void }

function Kept<T>({ name, hint, intro, toRow, ...go }: { name: string; hint: string; intro: string; toRow: (item: T, i: number) => Row } & Going) {
  const items = useCollection<T>(name)
  const [text, setText] = useState('')
  const rows = useMemo(() => {
    const q = text.trim().toLowerCase()
    return (items ?? []).map(toRow).filter((r) => !q || `${r.title} ${r.text ?? ''} ${r.note ?? ''}`.toLowerCase().includes(q))
  }, [items, text, toRow])
  return (
    <>
      <p className="mt-4">{intro}</p>
      <label className="mt-4 block text-sm text-dust">{hint}<input type="search" className="search mt-1" value={text} onChange={(e) => setText(e.target.value)} /></label>
      {items ? <Rows key={text} rows={rows} {...go} /> : <p className="mt-4 text-dust">Loading…</p>}
    </>
  )
}

function Library() {
  const [query, setQuery] = useState({ text: 'nebula', kind: 'image', year: '' })
  const [draft, setDraft] = useState(query)
  const items = useLive<LibraryItem[]>(() => searchLibrary(query.text, { kind: query.kind, year: /^\d{4}$/.test(query.year) ? query.year : undefined, size: 60 }), JSON.stringify(query))
  const submit = (e: FormEvent) => { e.preventDefault(); setQuery(draft) }
  return (
    <>
      <p className="mt-4">Search more than 140,000 photos and films from every NASA centre.</p>
      <form onSubmit={submit} className="mt-4 grid grid-cols-[1fr_4.5rem] gap-2">
        <label className="text-sm text-dust">Search for<input type="search" className="search mt-1" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></label>
        <label className="text-sm text-dust">Year<input inputMode="numeric" maxLength={4} className="search mt-1" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value.replace(/\D/g, '') })} /></label>
        <select aria-label="Photos or films" className="pick" value={draft.kind} onChange={(e) => { const next = { ...draft, kind: e.target.value }; setDraft(next); setQuery(next) }}>
          <option value="image">Photos</option><option value="video">Films</option>
        </select>
        <button className="go px-3 py-2" type="submit">Find</button>
      </form>
      {items === null && <p className="mt-4 text-dust">Searching…</p>}
      {items === 'failed' && <p className="mt-4 text-dust">The photo library did not answer. Try again in a moment.</p>}
      {Array.isArray(items) && (items.length ? (
        <ul className="mt-5 grid grid-cols-2 gap-x-2 gap-y-4">
          {items.map((i) => (
            <li key={i.id}><a href={libraryPage(i.id)} target="_blank" rel="noreferrer" className="group block">
              <img src={i.thumb} alt="" loading="lazy" className="aspect-square w-full bg-raised object-cover" />
              <span className="mt-1 line-clamp-2 text-sm leading-snug group-hover:underline">{i.title}</span>
              <span className="text-sm text-dust">{i.day.slice(0, 4)}</span>
            </a></li>
          ))}
        </ul>
      ) : <p className="mt-4 text-dust">Nothing found. Try another word or leave the year empty.</p>)}
    </>
  )
}

function Biology(go: Going) {
  const [query, setQuery] = useState('mouse')
  const [draft, setDraft] = useState(query)
  const items = useLive<Study[]>(async () => { const r = await fetch(`/api/archive/biology?q=${encodeURIComponent(query)}`); if (!r.ok) throw new Error(); return r.json() }, query)
  return (
    <>
      <p className="mt-4">What spaceflight does to living things. These are real experiments with open data.</p>
      <form className="mt-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(draft) }}>
        <label className="flex-1 text-sm text-dust">Try mouse, plant, bone or yeast<input type="search" className="search mt-1" value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
        <button className="go px-4 py-2.5" type="submit">Find</button>
      </form>
      {items === null ? <p className="mt-4 text-dust">Searching…</p> : items === 'failed' ? <p className="mt-4 text-dust">The archive did not answer. Try again in a moment.</p>
        : <Rows key={query} rows={items.map((s) => ({ key: s.url + s.title, title: s.title, text: s.summary, url: s.url }))} {...go} />}
    </>
  )
}

function CloseCalls(go: Going) {
  const items = useLive<Flyby[]>(async () => { const r = await fetch('/api/archive/flybys'); if (!r.ok) throw new Error(); return r.json() }, 'flybys')
  if (items === null) return <p className="mt-4 text-dust">Loading…</p>
  if (items === 'failed') return <p className="mt-4 text-dust">JPL did not answer. Try again in a moment.</p>
  const rows = items.map((f) => {
    const [y, mon, d] = f.time.split(' ')[0].split('-')
    const day = `${y}-${String(MONTHS.indexOf(mon) / 3 + 1).padStart(2, '0')}-${d}`
    return { key: f.name + f.time, title: f.name, note: formatDay(day), text: `Will pass at ${Math.round(f.lunar * 100)}% of the distance to the Moon, at ${f.speedKms} km a second.`, go: f.name.includes('Apophis') ? 'apophis' : undefined }
  })
  return <><p className="mt-4">Asteroids we already know will pass closer than the Moon before 2100. None of them will hit.</p><Rows rows={rows} {...go} /></>
}

const spacewalkRow = (w: Spacewalk, i: number): Row => ({ key: `${w.d}${i}`, title: w.t, note: formatDay(w.d), text: [w.v, w.s].filter(Boolean).join('. '), day: w.d })
const flightRow = (f: Flight): Row => ({ key: f.t, title: f.t, note: formatDay(f.d), text: f.c.join(', '), day: f.d })
const planetRow = (p: Exoplanet): Row => ({ key: p.t, title: p.t, go: worldId(p.t), note: `${p.ly} light-years away`, text: `Found in ${p.d}.${p.r ? ` ${p.r} times as wide as Earth.` : ''}${p.p ? ` A year there lasts ${p.p.toLocaleString('en')} days.` : ''}` })
const plainRow = (x: { t: string; d?: string; s?: string; u?: string }, i: number): Row => ({ key: `${x.t}${i}`, title: x.t, note: x.d, text: x.s, url: x.u })

const TABS: { id: string; name: string; show: (go: Going) => ReactNode }[] = [
  { id: 'library', name: 'Photos and films', show: () => <Library /> },
  { id: 'sounds', name: 'Sounds and music', show: () => <SoundPanel /> },
  { id: 'flights', name: 'Crewed flights', show: (go) => <Kept<Flight> name="flights" hint="Filter by name or mission" intro="People who went to space, from 1961 on. Pick a flight to go to its launch day. This list comes from Wikidata and has a few gaps." toRow={flightRow} {...go} /> },
  { id: 'spacewalks', name: 'Spacewalks', show: (go) => <Kept<Spacewalk> name="spacewalks" hint="Filter by astronaut or mission" intro="Every spacewalk from 1965 to 2013, with NASA's notes on each. Pick one to go to that day." toRow={spacewalkRow} {...go} /> },
  { id: 'calls', name: 'Close calls ahead', show: (go) => <CloseCalls {...go} /> },
  { id: 'exoplanets', name: 'Nearby exoplanets', show: (go) => <Kept<Exoplanet> name="exoplanets" hint="Filter by star or planet" intro="Planets around other stars, nearest first. Pick one to fly there." toRow={planetRow} {...go} /> },
  { id: 'comets', name: 'Near-Earth comets', show: (go) => <Kept<{ t: string }> name="comets" hint="Filter by name" intro="Comets whose paths bring them near ours." toRow={plainRow} {...go} /> },
  { id: 'biology', name: 'Life in space', show: (go) => <Biology {...go} /> },
  { id: 'patents', name: 'NASA patents', show: (go) => <Kept<{ t: string }> name="patents" hint="Filter by topic" intro="Things NASA invented along the way." toRow={plainRow} {...go} /> },
  { id: 'software', name: 'Free NASA software', show: (go) => <Kept<{ t: string }> name="software" hint="Filter by topic" intro="Code that NASA gives away or shares on request." toRow={plainRow} {...go} /> },
  { id: 'facilities', name: 'Labs and test sites', show: (go) => <Kept<{ t: string }> name="facilities" hint="Filter by name, city or state" intro="Wind tunnels, vacuum chambers and launch pads, with the year each opened." toRow={plainRow} {...go} /> },
]

export default function ArchivePanel({ start, ...go }: Going & { start: string }) {
  const [tab, setTab] = useState(start)
  return (
    <>
      <select aria-label="Choose a collection" className="pick w-full" value={tab} onChange={(e) => setTab(e.target.value)}>
        {TABS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <div key={tab}>{TABS.find((t) => t.id === tab)!.show(go)}</div>
    </>
  )
}
