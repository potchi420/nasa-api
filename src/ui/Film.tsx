import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatDay, today } from '../../shared/dates'
import { FADE, Projector } from '../film/projector'
import { scenesOf, type Caption, type Reel } from '../film/script'
import { sound } from '../sound/sound'
import type { Space } from '../space/engine'
import { Credit, Hearing, SoundButton } from './Sound'

/** The year fills the screen and stretches with the speed of time, the way the date on the time bar does. */
function RunningDate({ space, day }: { space: Space; day: string }) {
  const year = useRef<HTMLSpanElement>(null), rest = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let shown = '', width = 0
    const show = (time: number, speed: number) => {
      const stretch = Math.round(100 + 50 * Math.min(1, Math.max(0, (Math.log10(speed + 1) - 5.2) / 3.4)))
      if (stretch !== width && year.current) year.current.style.fontStretch = `${(width = stretch)}%`
      const text = formatDay(new Date(time).toISOString().slice(0, 10))
      if (text === shown || !year.current || !rest.current) return
      shown = text
      year.current.textContent = text.slice(-4)
      rest.current.textContent = text.slice(0, -5)
    }
    show(space.time, 0)
    space.frames.add(show)
    return () => void space.frames.delete(show)
  }, [space])
  return (
    <p className="film-date" aria-label={formatDay(day)}>
      <span ref={rest} aria-hidden className="film-day" />
      <span ref={year} aria-hidden className="film-year" />
    </p>
  )
}

const StillDate = ({ day }: { day: string }) => {
  const text = formatDay(day)
  return <><span className="film-day">{text.slice(0, -5)}</span> <span className="film-year">{text.slice(-4)}</span></>
}

export default function Film({ space, reel, waiting, onPlay, onDone }: { space: Space | null; reel: Reel; /** Opened from a link, so it asks before it starts. */ waiting: boolean; onPlay: () => void; onDone: () => void }) {
  const [caption, setCaption] = useState<Caption | null>(null)
  const [gone, setGone] = useState(false)
  const [scene, setScene] = useState<{ index: number; id: string }>({ index: -1, id: '' })
  const [paused, setPaused] = useState(false)
  const [ended, setEnded] = useState(false)
  const [awake, setAwake] = useState(true)
  const [note, setNote] = useState('')
  const film = useRef<Projector | null>(null)
  const bars = useRef<(HTMLElement | null)[]>([])
  const latest = useRef(reel)
  latest.current = reel
  const { day } = reel, running = !!space && !waiting
  // The list of scenes depends only on the day. What they say is decided when each one starts.
  const makers = useMemo(() => scenesOf({ ...reel, moments: () => latest.current.moments(), settled: () => latest.current.settled(), photo: () => latest.current.photo(), birthday: () => latest.current.birthday() }), [day])

  useEffect(() => {
    if (!running) return
    const projector = (film.current = new Projector(space, makers, {
      scene: (index, s) => { sound.scene(s.id, s.lasts); setScene({ index, id: s.id }); setEnded(false); bars.current.forEach((b, i) => { if (b) b.style.transform = `scaleX(${i < index ? 1 : 0})` }) },
      // The words fade out before they are taken away.
      caption: (c) => { setGone(!c); if (c) setCaption(c) },
      pin: (pin) => space.setPins(pin ? [pin] : []),
      progress: (index, share) => { const bar = bars.current[index]; if (bar) bar.style.transform = `scaleX(${share})` },
      sound: (ids) => sound.play(ids),
      onBeat: () => sound.onBar(FADE / 1000),
      end: () => { sound.scene('end', 0); setEnded(true) },
    }))
    projector.play(0)
    return () => { projector.dispose(); space.hold(false); space.setFilm(null); space.setPins([]) }
  }, [running, space, makers])

  const pause = useCallback((on: boolean) => { setPaused(on); space?.hold(on); sound.hold(on) }, [space])
  const step = useCallback((by: 1 | -1) => { pause(false); film.current?.step(by) }, [pause])
  useEffect(() => { if (space) space.onTap = () => { if (running && !ended) pause(!paused) }; return () => { if (space) space.onTap = null } }, [space, running, ended, paused, pause])
  const again = () => { setEnded(false); film.current?.play(0) }

  // The controls step aside while you watch.
  useEffect(() => {
    let timer = 0
    const wake = () => { setAwake(true); clearTimeout(timer); timer = window.setTimeout(() => setAwake(false), 2600) }
    wake()
    for (const type of ['pointermove', 'pointerdown', 'keydown'] as const) window.addEventListener(type, wake)
    return () => { clearTimeout(timer); for (const type of ['pointermove', 'pointerdown', 'keydown'] as const) window.removeEventListener(type, wake) }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const onButton = (e.target as HTMLElement).closest('button, a')
      if (e.key === 'Escape') return onDone()
      if (!running || ended) return
      const act = e.key === 'ArrowRight' ? () => step(1) : e.key === 'ArrowLeft' ? () => step(-1) : e.key === ' ' && !onButton ? () => pause(!paused) : null
      if (!act) return
      e.preventDefault()
      e.stopPropagation()
      act()
    }
    // Ahead of the 3D view, which turns with the arrow keys.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [running, ended, paused, pause, step, onDone])

  async function share() {
    const url = `${window.location.origin}/day/${day}?film`
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: `Space on ${formatDay(day)}`, url })
      else { await navigator.clipboard.writeText(url); setNote('Link copied. It opens with this film.') }
    } catch (error) { if ((error as Error).name !== 'AbortError') setNote(`Copy this link: ${url}`) }
  }

  if (!running) return (
    <main className="film film-card">
      <h1 className="film-date"><StillDate day={day} /></h1>
      <p className="film-text">What was space doing that day? Take the flight from that morning's Earth out past the galaxies.</p>
      <div className="film-actions">
        <button type="button" className="go" disabled={!space} onClick={onPlay}>{space ? 'Play the film' : 'Loading space'}</button>
        <button type="button" className="quiet" onClick={onDone}>Go straight to the day</button>
      </div>
    </main>
  )

  const shown = awake || paused || ended
  return (
    <main className={`film ${shown ? '' : 'film-quiet'}`} aria-label={`A film about ${formatDay(day)}`}>
      <div key={`cut-${scene.index}`} aria-hidden className="film-cut" />
      {scene.id === 'back' && <RunningDate key="date" space={space} day={day} />}
      {!ended && <div aria-live="polite" className="film-caption">
        {caption && <div key={caption.title} className={`film-words ${gone ? 'film-gone' : ''}`}><h2>{caption.title}</h2><p className="film-text">{caption.text}</p></div>}
      </div>}
      {ended && (
        <div className="film-end">
          <p className="film-text">All of this was out there on</p>
          <h2 className="film-date"><StillDate day={day} /></h2>
          <div className="film-actions">
            <button type="button" className="go" onClick={onDone} autoFocus>See everything from this day</button>
            <button type="button" className="quiet" onClick={share}>{day === today() ? 'Share this film' : 'Send this film to someone'}</button>
            <button type="button" className="quiet" onClick={again}>Watch it again</button>
          </div>
          <p role="status" className="mt-3 min-h-6 text-sm break-all text-dust">{note}</p>
          <p className="text-sm text-dust">Music: “Titan” by <Credit id="titan" /></p>
        </div>
      )}
      <Hearing film />
      <div className="film-controls" inert={ended || undefined}>
        <button type="button" className="icon" onClick={() => pause(!paused)} aria-label={paused ? 'Play' : 'Pause'}>
          <svg viewBox="0 0 20 20" aria-hidden>{paused ? <path d="M7 5l8 5-8 5z" fill="currentColor" /> : <path d="M7 5v10M13 5v10" />}</svg>
        </button>
        <div className="film-reel" aria-hidden>
          {makers.map((_, i) => <button key={i} type="button" tabIndex={-1} onClick={() => { pause(false); film.current?.play(i) }}><i><b ref={(el) => { bars.current[i] = el }} /></i></button>)}
        </div>
        <button type="button" className="icon" onClick={() => step(-1)} aria-label="Previous scene"><svg viewBox="0 0 20 20" aria-hidden><path d="M12 5l-5 5 5 5" /></svg></button>
        <button type="button" className="icon" onClick={() => step(1)} aria-label="Next scene"><svg viewBox="0 0 20 20" aria-hidden><path d="M8 5l5 5-5 5" /></svg></button>
        <SoundButton />
        <button type="button" className="tab" onClick={onDone}>Skip the film</button>
      </div>
    </main>
  )
}
