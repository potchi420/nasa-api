import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FIRST_DAY, formatDay, isRealDay } from '../../shared/dates'
import { DAY_MS } from '../space/ephemeris'
import { MILESTONES } from '../day/milestones'
import type { Space } from '../space/engine'
import { FIRST_TIME, LAST_TIME, RATES, setState, useSpace } from '../space/store'

const LAST_DAY = '2034-12-31'
const SPAN = LAST_TIME - FIRST_TIME
const spot = (time: number) => `${((time - FIRST_TIME) / SPAN) * 100}%`
const DECADES = Array.from({ length: 14 }, (_, i) => 1900 + i * 10)

export default function TimeBar({ space, hidden, onDay }: { space: Space | null; hidden: boolean; onDay: (day: string) => void }) {
  const date = useRef<HTMLSpanElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const playing = useSpace((s) => s.playing), rate = useSpace((s) => s.rate)
  // Without the 3D view the date still works, but time stands still.
  const still = useSpace((s) => (s.failed ? s.day : null))
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!space) return
    let shown = '', minute = -1, width = 0
    const show = (time: number, speed: number) => {
      // Speed is in ms of space time per ms here. The faster it runs, the wider the date is stretched.
      const stretch = Math.round(100 + 50 * Math.min(1, Math.max(0, (Math.log10(speed + 1) - 4.6) / 5)))
      if (stretch !== width && date.current) date.current.style.fontStretch = `${(width = stretch)}%`
      const m = Math.floor(time / 60_000)
      if (m === minute) return
      minute = m
      const iso = new Date(time).toISOString()
      const text = formatDay(iso.slice(0, 10))
      if (text !== shown && date.current) date.current.textContent = shown = text
      if (clock.current) clock.current.textContent = speed > 40_000 ? '' : `${iso.slice(11, 16)} UTC`
      if (slider.current && document.activeElement !== slider.current) slider.current.value = String(Math.floor((time - FIRST_TIME) / DAY_MS))
    }
    space.frames.add(show)
    return () => void space.frames.delete(show)
  }, [space])

  useEffect(() => {
    if (!still) return
    if (date.current) date.current.textContent = formatDay(still)
    if (slider.current) slider.current.value = String(Math.floor((Date.parse(still) - FIRST_TIME) / DAY_MS))
  }, [still])

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const value = String(new FormData(e.currentTarget).get('day'))
    if (!isRealDay(value) || value < FIRST_DAY || value > LAST_DAY) return setProblem('Pick a date from 1900 to 2034.')
    setAsking(false)
    setProblem(null)
    onDay(value)
  }
  const nudge = (days: number) => { 
    if (space) space.goTo(space.time + days * DAY_MS)
    else if (still) onDay(new Date(Date.parse(still) + days * DAY_MS).toISOString().slice(0, 10))
  }
  const live = Math.abs(rate) === 1

  return (
    <div className={`timebar ${hidden ? 'invisible opacity-0' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-2">
        <div className="relative">
          <button type="button" className="group cursor-pointer text-left" onClick={() => { setAsking(!asking); setProblem(null) }} aria-expanded={asking} aria-label="Change the date">
            <span ref={date} className="display inline-block text-[clamp(1.35rem,3vw,2.1rem)] whitespace-nowrap underline decoration-[#4b4d61] decoration-2 underline-offset-[0.22em] group-hover:decoration-sun" />
          </button>
          {asking && (
            <form onSubmit={submit} className="absolute bottom-full left-0 z-30 mb-3 flex w-72 flex-wrap items-end gap-3 bg-deep p-4">
              <label className="flex-1 text-sm text-dust">Date
                <input name="day" type="date" min={FIRST_DAY} max={LAST_DAY} defaultValue={space ? new Date(space.time).toISOString().slice(0, 10) : undefined} className="field scheme-dark text-lg" autoFocus />
              </label>
              <button className="go px-4 py-3" type="submit">Go</button>
              {problem && <p role="alert" className="w-full text-sm text-[#ffb9a0]">{problem}</p>}
            </form>
          )}
        </div>
        <span ref={clock} className="min-w-20 text-sm text-dust tabular-nums max-sm:hidden" />
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className="icon" onClick={() => nudge(-1)} aria-label="Previous day"><svg viewBox="0 0 20 20" aria-hidden><path d="M12 5l-5 5 5 5" /></svg></button>
          <button type="button" className="icon" onClick={() => setState({ playing: !playing })} aria-label={playing ? 'Pause time' : 'Let time run'}>
            <svg viewBox="0 0 20 20" aria-hidden>{playing ? <path d="M7 5v10M13 5v10" /> : <path d="M7 5l8 5-8 5z" fill="currentColor" />}</svg>
          </button>
          <button type="button" className="icon" onClick={() => nudge(1)} aria-label="Next day"><svg viewBox="0 0 20 20" aria-hidden><path d="M8 5l5 5-5 5" /></svg></button>
          <label className="ml-1 text-sm">
            <span className="sr-only">Speed of time</span>
            <select className="pick" value={Math.abs(rate)} onChange={(e) => setState({ rate: Number(e.target.value) * Math.sign(rate), playing: true })}>
              {RATES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
          <button type="button" className="tab max-sm:hidden" aria-pressed={rate < 0} onClick={() => setState({ rate: -rate, playing: true })}>Backwards</button>
          <button type="button" className="tab" onClick={() => { setState({ rate: 1, playing: true }); space?.goTo(Date.now()) }} aria-label="Go to now" aria-pressed={live && playing && !!space?.isToday}>Now</button>
        </div>
      </div>
      <div className="timeline">
        <div aria-hidden className="absolute inset-x-4 top-0 bottom-0">
          {DECADES.map((y) => <span key={y} className="decade" style={{ left: spot(Date.UTC(y, 0, 1)) }}>{y}</span>)}
          {MILESTONES.map((m) => <i key={m.day + m.title} className="mark" style={{ left: spot(Date.parse(m.day)) }} />)}
        </div>
        <input ref={slider} type="range" min={0} max={Math.floor(SPAN / DAY_MS)} step={1} defaultValue={0} aria-label="Date from 1900 to 2034"
          onChange={(e) => {
            const time = FIRST_TIME + (Number(e.target.value) + 0.5) * DAY_MS
            if (space) space.scrub(time)
            else if (still) onDay(new Date(time).toISOString().slice(0, 10))
          }}
          onPointerUp={(e) => e.currentTarget.blur()} aria-valuetext={space ? formatDay(new Date(space.time).toISOString().slice(0, 10)) : undefined} />
      </div>
    </div>
  )
}
