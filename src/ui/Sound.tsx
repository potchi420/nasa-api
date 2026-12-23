import { useEffect, useState } from 'react'
import { LIBRARY, titleOf, type SoundId } from '../sound/library'
import { sound } from '../sound/sound'
import { useSpace } from '../space/store'

/** Turns all sound on or off. The M key does the same. */
export function SoundButton() {
  const on = useSpace((s) => s.sound)
  return (
    <button type="button" className="icon" aria-label="Sound" aria-pressed={on} title={on ? 'Turn sound off (M)' : 'Turn sound on (M)'} onClick={() => sound.turn(!on)}>
      <svg viewBox="0 0 20 20" aria-hidden><path d="M3 8v4h3l4 3.5v-11L6 8z" fill="currentColor" strokeWidth="1.5" />{on ? <path d="M13 7.5a3.6 3.6 0 0 1 0 5M15.3 5a7 7 0 0 1 0 10" /> : <path d="M13.5 8l4 4M17.5 8l-4 4" />}</svg>
    </button>
  )
}

/** Plays one recording, or stops it. */
export function Hear({ ids, say }: { ids: SoundId[]; say?: string }) {
  const playing = useSpace((s) => !!s.hearing && ids.includes(s.hearing)), on = useSpace((s) => s.sound), stops = playing && on
  return (
    <button type="button" className="hear" onClick={() => { if (stops) return sound.stop(); if (!on) sound.turn(true); sound.play(ids) }}>
      <svg viewBox="0 0 20 20" aria-hidden>{stops ? <path d="M5.5 5.5h9v9h-9z" fill="currentColor" /> : <path d="M6 4l10 6-10 6z" fill="currentColor" />}</svg>
      <span>{stops ? 'Stop' : say ?? 'Hear it'}<span className="sr-only">: {titleOf(ids[0])}</span></span>
    </button>
  )
}

/** Says what you are hearing for a few seconds, and opens the list it comes from. */
export function Hearing({ film, onOpen }: { film?: boolean; onOpen?: () => void }) {
  const hearing = useSpace((s) => s.hearing), music = useSpace((s) => s.music), on = useSpace((s) => s.sound)
  const id = hearing ?? music
  const [line, setLine] = useState<{ id: SoundId; gone: boolean } | null>(null)
  useEffect(() => {
    if (!id || !on) return setLine((l) => l && { ...l, gone: true })
    setLine({ id, gone: false })
    const { kind, seconds } = LIBRARY[id]
    const timer = setTimeout(() => setLine({ id, gone: true }), kind === 'music' ? 7000 : kind === 'loop' ? 10_000 : Math.max(6, Math.min(seconds, 30)) * 1000)
    return () => clearTimeout(timer)
  }, [id, on])
  if (!line) return null
  const text = <><svg viewBox="0 0 20 20" aria-hidden><path d="M3 8v4M6.5 5v10M10 7v6M13.5 3.5v13M17 8v4" /></svg><span>{titleOf(line.id)}</span></>
  const look = `hearing ${film ? 'hearing-film' : ''} ${line.gone ? 'hearing-gone' : ''}`
  return onOpen ? <button key={line.id} type="button" className={look} inert={line.gone || undefined} onClick={onOpen} title="Where this sound comes from">{text}</button> : <p key={line.id} className={look}>{text}</p>
}

const GROUPS: { title: string; note?: string; has: (id: SoundId) => boolean }[] = [
  { title: 'Out there', note: 'Space is silent, because there is no air to carry sound. Most of these are radio waves that spacecraft picked up, played through a speaker. The ones from Mars are from real microphones.', has: (id) => LIBRARY[id].kind === 'take' || LIBRARY[id].kind === 'loop' },
  { title: 'Days that made history', note: 'You hear these when you visit the day they were recorded, or the launch of a crew on the same kind of rocket.', has: (id) => LIBRARY[id].kind === 'event' },
  { title: 'Pictures turned into sound', note: 'Scientists at the Chandra telescope and SYSTEM Sounds turn real telescope pictures into notes. Fly to one of these places and it plays.', has: (id) => LIBRARY[id].kind === 'tune' },
  { title: 'The roar when you fly', has: (id) => LIBRARY[id].kind === 'flight' },
  { title: 'Music', note: 'Shortened, and made as loud as each other.', has: (id) => LIBRARY[id].kind === 'music' },
]
const LICENCE: Record<string, string> = { 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/' }

export function Credit({ id }: { id: SoundId }) {
  const { by, licence, page } = LIBRARY[id]
  return <><a className="quiet" href={page} target="_blank" rel="noreferrer">{by}</a>{licence && <>, <a className="quiet" href={LICENCE[licence]} target="_blank" rel="noreferrer">{licence}</a></>}</>
}

/** Everything there is to hear, who made it, and how loud it is. */
export default function SoundPanel() {
  const on = useSpace((s) => s.sound), volume = useSpace((s) => s.volume), ids = Object.keys(LIBRARY) as SoundId[]
  return (
    <>
      <p className="mt-4">Everything you hear was recorded or composed by someone. The recordings come from spacecraft, rovers, launch pads and mission radio. The music is by Scott Buckley and Stellardrone.</p>
      <div className="mt-4 flex items-center gap-3">
        <button type="button" className="tab shrink-0 bg-raised" aria-pressed={on} onClick={() => sound.turn(!on)}>{on ? 'Sound is on' : 'Sound is off'}</button>
        <label className="flex flex-1 items-center gap-3 text-sm text-dust">Volume<input type="range" className="dial" min={5} max={100} step={1} value={Math.round(volume * 100)} disabled={!on} onChange={(e) => sound.loudness(Number(e.target.value) / 100)} /></label>
      </div>
      {GROUPS.map((g) => (
        <section key={g.title} className="mt-8">
          <h3 className="display text-xl">{g.title}</h3>
          {g.note && <p className="mt-2 text-[0.95rem] text-dust">{g.note}</p>}
          <ul className="mt-4 space-y-5">
            {ids.filter(g.has).map((id) => {
              const s = LIBRARY[id]
              return (
                <li key={id}>
                  <h4 className="font-semibold">{s.name}</h4>
                  {s.about && <p className="mt-0.5 text-[0.95rem]">{s.about}</p>}
                  <p className="mt-0.5 text-sm text-dust"><Credit id={id} /></p>
                  {s.kind !== 'music' && s.kind !== 'flight' && <div className="mt-1"><Hear ids={[id]} /></div>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}
