import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Mode } from '../App'
import { BODIES } from '../space/bodies'
import { kindName } from '../space/deep'
import type { Place } from '../../shared/types'
import type { Goal } from '../streets/geo'
import type { Space } from '../space/engine'
import { setState, useSpace } from '../space/store'
import { SoundButton } from './Sound'

const KIND: Record<string, string> = { star: 'Star', planet: 'Planet', dwarf: 'Dwarf planet', moon: 'Moon', craft: 'Spacecraft', asteroid: 'Asteroid', comet: 'Comet', satellite: 'Satellite', flyby: 'Passing asteroid', distant: 'Star', exoplanet: 'Planet of another star', deep: 'Deep sky' }
const FIRST = ['sun', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'pluto', 'voyager-1', 'webb', 'cassini', 'halley', 'apophis']
/** Stars worth offering before anyone types. */
const FIRST_STARS = ['star-proxima-centauri', 'star-trappist-1', 'star-sirius', 'star-betelgeuse']
const FIRST_DEEP = ['deep-milky-way', 'deep-m42', 'deep-m31', 'deep-m1', 'deep-cosmic-cliffs']

function Search({ onSelect, onVisit, space }: { onSelect: (id: string) => void; onVisit: (place: Goal) => void; space: Space | null }) {
  const id = useId()
  const box = useRef<HTMLInputElement>(null), eager = useRef(false)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const day = useSpace((s) => s.day)
  const [places, setPlaces] = useState<{ q: string; list: Place[]; state: 'idle' | 'asking' | 'failed' }>({ q: '', list: [], state: 'idle' })
  const wanted = text.trim().replace(/\s+/g, ' ')
  // Places on Earth come from outside, so this waits until you stop typing.
  useEffect(() => {
    if (wanted.length < 3) return setPlaces({ q: '', list: [], state: 'idle' })
    const stop = new AbortController()
    setPlaces((p) => ({ ...p, state: 'asking' }))
    const t = setTimeout(() => {
      fetch(`/api/places?q=${encodeURIComponent(wanted)}`, { signal: stop.signal }).then((r) => { if (!r.ok) throw new Error('No answer'); return r.json() as Promise<Place[]> })
        .then((list) => setPlaces({ q: wanted, list, state: 'idle' })).catch(() => { if (!stop.signal.aborted) setPlaces({ q: wanted, list: [], state: 'failed' }) })
    }, 450)
    return () => { clearTimeout(t); stop.abort() }
  }, [wanted])
  const sky = useMemo(() => {
    const q = text.trim().toLowerCase()
    const stars = space && (q ? space.findStars(q) : FIRST_STARS.map((s) => space.starInfo(s)).filter((s) => s !== undefined)).map((s) => ({ id: s.id, name: s.name, kind: 'distant' as const }))
    const deep = (space ? (q ? space.findDeep(q) : FIRST_DEEP.map((d) => space.deepInfo(d)).filter((d) => d !== undefined)) : []).map((d) => ({ id: d.id, name: d.name, kind: 'deep' as const, says: kindName(d) }))
    if (!q) return [...FIRST.map((f) => BODIES.find((b) => b.id === f)!), ...(stars ?? []), ...deep]
    const here = [...BODIES, ...(space?.visitors ?? [])].filter((b) => `${b.name} ${b.aliases ?? ''} ${b.parent ?? ''} ${b.id} ${KIND[b.kind]}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q))).slice(0, 12)
    const worlds = (space?.findWorlds(q) ?? []).map((w) => ({ id: w.id, name: w.name, kind: 'exoplanet' as const }))
    return [...here, ...deep.slice(0, 10), ...(stars ?? []).slice(0, Math.max(5, 14 - here.length)), ...worlds.slice(0, 8)]
    // The day matters because satellites and passing asteroids come and go.
  }, [text, space, day, open])
  const found = useMemo(() => [...(places.list.length && wanted.length > 2 ? sky.slice(0, 6) : sky), ...(wanted.length > 2 ? places.list : []).map((p) => ({ id: `${p.lat},${p.lon}`, name: p.name, kind: 'place' as const, says: p.where || 'On Earth', place: p }))], [sky, places.list, wanted])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, select, textarea')
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); box.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const choose = (i: number) => {
    if (!found[i]) return
    const pick = found[i]
    if ('place' in pick) onVisit({ ...pick.place, whole: true }); else onSelect(pick.id)
    setText('')
    setOpen(false)
    box.current?.blur()
  }
  // Someone who presses Enter before the answer is there means the first one.
  useEffect(() => { if (eager.current && places.state === 'idle' && found.length) { eager.current = false; choose(0) } })
  return (
    <div className="relative w-full max-w-72">
      <input
        ref={box} type="text" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && found[at] ? `${id}-${at}` : undefined}
        aria-label="Go to a planet, star, galaxy or spacecraft, or to a place on Earth" placeholder={matchMedia('(min-width: 48rem)').matches ? 'Any place on Earth or in space' : 'Go to…'} autoComplete="off" spellCheck={false} className="search" value={text}
        onFocus={() => { setOpen(true); setAt(0) }} onBlur={() => setOpen(false)} onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true); eager.current = false }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % Math.max(1, found.length)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + found.length) % Math.max(1, found.length)) }
          else if (e.key === 'Enter') { if (found.length) choose(at); else eager.current = places.state === 'asking' }
          else if (e.key === 'Escape') { eager.current = false; box.current?.blur() }
        }}
      />
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label="Places" className="absolute top-full left-0 z-10 mt-1 max-h-[60svh] w-full min-w-64 overflow-y-auto bg-deep py-1">
          {found.map((b, i) => (
            <li key={b.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className={`flex cursor-pointer px-3 py-1.5 ${b.kind === 'place' ? 'flex-col' : 'items-baseline gap-3'} ${i === at ? 'bg-raised' : ''}`}
              onPointerDown={(e) => { e.preventDefault(); choose(i) }} onPointerMove={() => setAt(i)}>
              <span className="flex-1">{b.name}</span>
              <span className="text-sm text-dust">{space && b.kind !== 'place' && !space.exists(b.id) ? `Not in space on ${day.slice(0, 4) === String(new Date().getFullYear()) ? 'this date' : day.slice(0, 4)}` : 'says' in b ? b.says : KIND[b.kind]}</span>
            </li>
          ))}
          {places.state === 'asking' && <li className="px-3 py-1.5 text-sm text-dust">Looking on Earth…</li>}
          {places.state === 'failed' && <li className="px-3 py-1.5 text-sm text-dust">The place search did not answer.</li>}
          {!found.length && places.state === 'idle' && <li className="px-3 py-2 text-dust">Nothing by that name here.</li>}
        </ul>
      )}
    </div>
  )
}

export default function TopBar({ mode, space, onSelect, onVisit, onMode }: { mode: Mode; space: Space | null; onSelect: (id: string) => void; onVisit: (place: Goal) => void; onMode: (mode: Mode) => void }) {
  const labels = useSpace((s) => s.labels), orbits = useSpace((s) => s.orbits)
  const tab = (name: Exclude<Mode, null>, text: string) => (
    <button type="button" className="tab" aria-pressed={mode === name || (name === 'day' && mode === 'tour')} onClick={() => onMode(mode === name ? null : name)}>{text}</button>
  )
  return (
    <nav aria-label="Main" className="lens absolute inset-x-0 top-0 z-20 flex items-center gap-2 p-3 md:gap-4 md:p-4">
      <button type="button" className="shrink-0 cursor-pointer max-sm:hidden" onClick={() => onMode('intro')} aria-label="The Sky on Your Day, start again">
        <span className="font-display text-lg leading-none font-bold tracking-tight">The Sky on Your Day</span>
      </button>
      <Search onSelect={onSelect} onVisit={onVisit} space={space} />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button type="button" className="tab max-lg:hidden" aria-pressed={labels} onClick={() => setState({ labels: !labels })}>Names</button>
        <button type="button" className="tab max-lg:hidden" aria-pressed={orbits} onClick={() => setState({ orbits: !orbits })}>Orbits</button>
        {tab('day', 'This day')}
        {tab('archive', 'Archive')}
        <SoundButton />
      </div>
    </nav>
  )
}
