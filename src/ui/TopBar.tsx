import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Mode } from '../App'
import { BODIES } from '../space/bodies'
import { kindName } from '../space/deep'
import type { Space } from '../space/engine'
import { setState, useSpace } from '../space/store'
import { SoundButton } from './Sound'

const KIND: Record<string, string> = { star: 'Star', planet: 'Planet', dwarf: 'Dwarf planet', moon: 'Moon', craft: 'Spacecraft', asteroid: 'Asteroid', comet: 'Comet', satellite: 'Satellite', flyby: 'Passing asteroid', distant: 'Star', exoplanet: 'Planet of another star', deep: 'Deep sky' }
const FIRST = ['sun', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'pluto', 'voyager-1', 'webb', 'cassini', 'halley', 'apophis']
/** Stars worth offering before anyone types. */
const FIRST_STARS = ['star-proxima-centauri', 'star-trappist-1', 'star-sirius', 'star-betelgeuse']
const FIRST_DEEP = ['deep-milky-way', 'deep-m42', 'deep-m31', 'deep-m1', 'deep-cosmic-cliffs']

function Search({ onSelect, space }: { onSelect: (id: string) => void; space: Space | null }) {
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const day = useSpace((s) => s.day)
  const found = useMemo(() => {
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
    onSelect(found[i].id)
    setText('')
    setOpen(false)
    box.current?.blur()
  }
  return (
    <div className="relative w-full max-w-72">
      <input
        ref={box} type="text" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && found[at] ? `${id}-${at}` : undefined}
        aria-label="Go to a planet, moon, spacecraft, star or galaxy" placeholder="Go to…" autoComplete="off" spellCheck={false} className="search" value={text}
        onFocus={() => { setOpen(true); setAt(0) }} onBlur={() => setOpen(false)} onChange={(e) => { setText(e.target.value); setAt(0); setOpen(true) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % Math.max(1, found.length)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + found.length) % Math.max(1, found.length)) }
          else if (e.key === 'Enter') choose(at)
          else if (e.key === 'Escape') box.current?.blur()
        }}
      />
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label="Places" className="absolute top-full left-0 z-10 mt-1 max-h-[60svh] w-full min-w-64 overflow-y-auto bg-deep py-1">
          {found.map((b, i) => (
            <li key={b.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className={`flex cursor-pointer items-baseline gap-3 px-3 py-1.5 ${i === at ? 'bg-raised' : ''}`}
              onPointerDown={(e) => { e.preventDefault(); choose(i) }} onPointerMove={() => setAt(i)}>
              <span className="flex-1">{b.name}</span>
              <span className="text-sm text-dust">{space && !space.exists(b.id) ? `Not in space on ${day.slice(0, 4) === String(new Date().getFullYear()) ? 'this date' : day.slice(0, 4)}` : 'says' in b ? b.says : KIND[b.kind]}</span>
            </li>
          ))}
          {!found.length && <li className="px-3 py-2 text-dust">Nothing by that name here.</li>}
        </ul>
      )}
    </div>
  )
}

export default function TopBar({ mode, space, onSelect, onMode }: { mode: Mode; space: Space | null; onSelect: (id: string) => void; onMode: (mode: Mode) => void }) {
  const labels = useSpace((s) => s.labels), orbits = useSpace((s) => s.orbits)
  const tab = (name: Exclude<Mode, null>, text: string) => (
    <button type="button" className="tab" aria-pressed={mode === name || (name === 'day' && mode === 'tour')} onClick={() => onMode(mode === name ? null : name)}>{text}</button>
  )
  return (
    <nav aria-label="Main" className="lens absolute inset-x-0 top-0 z-20 flex items-center gap-2 p-3 md:gap-4 md:p-4">
      <button type="button" className="shrink-0 cursor-pointer max-sm:hidden" onClick={() => onMode('intro')} aria-label="The Sky on Your Day, start again">
        <span className="font-display text-lg leading-none font-bold tracking-tight">The Sky on Your Day</span>
      </button>
      <Search onSelect={onSelect} space={space} />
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
