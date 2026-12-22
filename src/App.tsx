import { lazy, Suspense, useEffect, useState } from 'react'
import gsap from 'gsap'
import Lenis from 'lenis'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { dayProblem, formatDay, noon, today } from '../shared/dates'
import { loadEarthImage, type EarthImage } from './lib/earthImage'
import Day from './pages/Day'
import Home from './pages/Home'
import { reducedMotion, stage } from './world/stage'

const World = lazy(() => import('./world/World'))
gsap.registerPlugin(ScrollTrigger)

export type EarthState = { status: 'loading' | 'missing' } | { status: 'ready'; image: EarthImage }

function readPath() {
  const wanted = window.location.pathname.match(/^\/day\/([^/]+)\/?$/)?.[1]
  if (!wanted) return { day: null, problem: null }
  const problem = dayProblem(wanted)
  return problem ? { day: null, problem } : { day: wanted, problem: null }
}

let lenis: Lenis | null = null
const toTop = () => (lenis ? lenis.scrollTo(0, { immediate: true, force: true }) : window.scrollTo(0, 0))

export default function App() {
  const [{ day, problem }, setPlace] = useState(readPath)
  const [earth, setEarth] = useState<EarthState>({ status: 'loading' })

  useEffect(() => {
    const onPop = () => setPlace(readPath())
    window.addEventListener('popstate', onPop)
    if (reducedMotion()) return () => window.removeEventListener('popstate', onPop)
    const smooth = (lenis = new Lenis())
    const raf = (time: number) => smooth.raf(time * 1000)
    smooth.on('scroll', ScrollTrigger.update)
    gsap.ticker.add(raf)
    gsap.ticker.lagSmoothing(0)
    return () => {
      window.removeEventListener('popstate', onPop)
      gsap.ticker.remove(raf)
      smooth.destroy()
      lenis = null
    }
  }, [])

  useEffect(() => {
    document.title = day ? `The sky on ${formatDay(day)}` : 'The Sky on Your Day'
    stage.now = Date.now()
    if (day) stage.target = noon(day).getTime()
    const move = gsap.to(stage, { home: day ? 0 : 1, duration: reducedMotion() ? 0 : 2.2, ease: 'power3.inOut' })
    return () => void move.kill()
  }, [day])

  useEffect(() => {
    setEarth({ status: 'loading' })
    if (!day) return
    const abort = new AbortController()
    const width = window.innerWidth * window.devicePixelRatio > 1600 ? 4096 : 2048
    loadEarthImage(day, width, abort.signal).then((image) => {
      if (!abort.signal.aborted) setEarth(image ? { status: 'ready', image } : { status: 'missing' })
    })
    return () => abort.abort()
  }, [day])

  function go(next: string | null) {
    window.history.pushState(null, '', next ? `/day/${next}` : '/')
    setPlace({ day: next, problem: null })
    toTop()
  }

  return (
    <>
      <Suspense fallback={null}>
        <World target={noon(day ?? today()).getTime()} image={earth.status === 'ready' ? earth.image.image : null} />
      </Suspense>
      {day ? <Day key={day} day={day} earth={earth} onPick={go} onHome={() => go(null)} /> : <Home onPick={go} problem={problem} />}
    </>
  )
}
