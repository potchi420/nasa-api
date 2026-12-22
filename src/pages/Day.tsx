import { useEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { formatDay } from '../../shared/dates'
import type { EarthState } from '../App'
import { FIRST_IMAGE } from '../lib/earthImage'
import { dayFacts, type DayFacts } from '../lib/sky'
import DateForm from '../overlay/DateForm'
import { reducedMotion, stage } from '../world/stage'

gsap.registerPlugin(ScrollTrigger)

/** The big date. It follows the world's clock and stretches with its speed. */
function Clock() {
  const small = useRef<HTMLSpanElement>(null)
  const big = useRef<HTMLSpanElement>(null)
  const hint = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    let width = 100
    const tick = () => {
      if (!small.current || !big.current || !hint.current) return
      const date = new Date(stage.time)
      const year = String(date.getUTCFullYear())
      if (big.current.textContent !== year) big.current.textContent = year
      const rest = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
      if (small.current.textContent !== rest) small.current.textContent = rest
      const span = Math.max(Math.abs(stage.now - stage.target) / 86_400_000, 1)
      const next = 100 + Math.min(Math.abs(stage.speed) / span / 0.45, 1) * 50
      if (Math.abs(next - width) > 0.4) {
        width = next
        big.current.style.fontStretch = `${width.toFixed(1)}%`
      }
      hint.current.style.opacity = String(Math.max(0, 1 - stage.rewind * 12))
    }
    gsap.ticker.add(tick)
    return () => gsap.ticker.remove(tick)
  }, [])
  return (
    <div aria-hidden className="lens absolute bottom-10 left-6 sm:left-12">
      <p ref={hint} className="mb-6 text-lg">This is today. Scroll to go back.</p>
      <span ref={small} className="display block text-[clamp(1.5rem,4vw,2.75rem)] tabular-nums" />
      <span ref={big} className="display block origin-left text-[clamp(5rem,17vw,13rem)] leading-[0.9] tabular-nums" />
    </div>
  )
}

const list = (names: string[]) => new Intl.ListFormat('en-GB').format(names)

function lapsText(laps: number): string {
  if (laps < 0.01) return 'This is where Earth is right now.'
  if (laps < 1) return `Earth has covered ${Math.max(1, Math.round(laps * 100))}% of a lap around the Sun since then.`
  return `Earth has been around the Sun ${laps.toFixed(1)} times since then.`
}

function PlanetsText({ facts }: { facts: DayFacts }) {
  return (
    <>
      <h2 className="display text-[clamp(2rem,4.5vw,3.5rem)]">Where the planets stood</h2>
      <p className="mt-5">
        {lapsText(facts.laps)} The nearest planet was {facts.nearest}, {facts.nearestMillionKm} million km away. Its light took{' '}
        {facts.lightMinutes.toFixed(1)} minutes to get here.
      </p>
      <p className="mt-4">
        {facts.moon === 'new moon'
          ? 'There was a new moon, so the night was as dark as it gets.'
          : `The Moon was ${facts.moon === 'full moon' ? 'full' : `a ${facts.moon}`.replace('a first', 'at first').replace('a last', 'at last')}, ${facts.moonLit}% lit.`}
        {facts.visible.length > 0 && ` ${list(facts.visible)} ${facts.visible.length > 1 ? 'were' : 'was'} far enough from the Sun's glare to spot without a telescope.`}
      </p>
      <p className="mt-4 text-sm text-dust">
        The directions are calculated for noon UTC. Sizes and distances are squeezed so everything fits on your screen.
      </p>
    </>
  )
}

function EarthText({ day, earth }: { day: string; earth: EarthState }) {
  const map = 'What you see is a cloudless map NASA pieced together from 2004 images.'
  if (earth.status === 'loading') return <><EarthHeading>Earth, that same day</EarthHeading><p className="mt-5">Getting NASA's satellite image for {formatDay(day)}.</p></>
  if (earth.status === 'ready') {
    return (
      <>
        <EarthHeading>Earth, that same day</EarthHeading>
        <p className="mt-5">
          The {earth.image.satellite} satellite took this on {formatDay(day)}, one strip at a time, as the planet turned beneath it. Those are the real clouds.
        </p>
        <p className="mt-4 text-sm text-dust">Where the satellite missed a spot, a cloudless map fills the gap.</p>
      </>
    )
  }
  return (
    <>
      <EarthHeading>{day < FIRST_IMAGE ? 'Earth, before the daily photo' : 'Earth, without its clouds'}</EarthHeading>
      <p className="mt-5">
        {day < FIRST_IMAGE
          ? `The daily satellite images used here start in February 2000, so the clouds from ${formatDay(day)} aren't in them.`
          : `NASA's satellite image for ${formatDay(day)} is missing, incomplete or didn't load.`}{' '}
        {map}
      </p>
    </>
  )
}
const EarthHeading = ({ children }: { children: string }) => <h2 className="display text-[clamp(2rem,4.5vw,3.5rem)]">{children}</h2>

function Share() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <p>
      <button className="quiet font-semibold" type="button" onClick={copy}>Copy the link to this day</button>
      <span role="status" className="ml-3 text-dust">
        {state === 'copied' && 'Copied'}
        {state === 'failed' && 'Copying was blocked. Use the address bar instead.'}
      </span>
    </p>
  )
}

export default function Day({ day, earth, onPick, onHome }: { day: string; earth: EarthState; onPick: (day: string) => void; onHome: () => void }) {
  const root = useRef<HTMLElement>(null)
  const facts = useMemo(() => dayFacts(day), [day])
  const still = reducedMotion()

  useEffect(() => {
    const drive = (part: 'rewind' | 'dive' | 'globe', ease: string) => {
      const trigger = root.current!.querySelector(`[data-part=${part}]`)
      const [start, end] = part === 'globe' ? ['top bottom', 'bottom top'] : part === 'dive' ? ['top bottom', 'bottom bottom'] : ['top top', 'bottom bottom']
      if (still) {
        const set = (on: boolean) => { stage[part] = on ? 1 : 0 }
        return ScrollTrigger.create({ trigger, start: part === 'rewind' ? 'top top-=80' : 'top 60%', end: 'max', onToggle: (s) => part !== 'globe' && set(s.isActive || s.progress === 1) })
      }
      return gsap.fromTo(stage, { [part]: 0 }, { [part]: 1, ease, immediateRender: false, scrollTrigger: { trigger, start, end, scrub: 0.5 } }).scrollTrigger!
    }
    const triggers = [drive('rewind', 'power2.inOut'), drive('dive', 'none'), drive('globe', 'none')]
    ScrollTrigger.refresh()
    return () => {
      triggers.forEach((t) => { t.animation?.kill(); t.kill() })
      stage.rewind = stage.dive = stage.globe = 0
    }
  }, [day, still])

  return (
    <main ref={root} className="relative">
      <h1 className="sr-only">The sky on {formatDay(day)}</h1>
      <button type="button" onClick={onHome} className="quiet fixed top-3 right-3 z-10 rounded bg-ink/85 px-3 py-2 text-base font-semibold sm:top-5 sm:right-8">Pick another date</button>

      <section data-part="rewind" className={still ? 'h-[150svh]' : 'h-[420svh]'}>
        <div className="sticky top-0 h-svh"><Clock /></div>
      </section>

      <section className="flex min-h-svh items-end px-6 pb-16 sm:px-12 lg:items-center lg:pb-0">
        <div className="lens max-w-md"><PlanetsText facts={facts} /></div>
      </section>

      <div data-part="dive" aria-hidden className={still ? 'h-[20svh]' : 'h-[170svh]'} />

      <div data-part="globe">
        <section className="flex min-h-[130svh] items-end px-6 pb-[18svh] sm:px-12 lg:items-center lg:pb-0">
          <div className="lens max-w-md" aria-live="polite"><EarthText day={day} earth={earth} /></div>
        </section>
        <section className="flex min-h-svh items-end px-6 pb-12 sm:px-12 lg:items-center lg:pb-0">
          <div className="lens max-w-md">
            <h2 className="display text-[clamp(2rem,4.5vw,3.5rem)]">Whose day is next?</h2>
            <div className="mt-6 mb-8"><Share /></div>
            <DateForm action="Go to that day" onPick={onPick} />
          </div>
        </section>
      </div>
    </main>
  )
}
