import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dayProblem, formatDay, today } from '../shared/dates'
import { BODY, SITES } from './space/bodies'
import { DAY_MS } from './space/ephemeris'
import { birthdayStar, loadStars, type Star } from './space/stars'
import type { Space } from './space/engine'
import { getState, isPast, momentOf, setState, useSpace, type Pin } from './space/store'
import { collection, ready, useDayData, type Exoplanet, type Flight, type Spacewalk, loadCosmic, on, type Cosmic } from './day/data'
import { loadEarthImage, loadOverlay, type EarthImage, loadSunPhoto, overlayFor } from './day/images'
import { arrivalOn, heardThere, landingOf, type LandingSite } from './ground/sites'
import { readPlace, writePlace, type Goal } from './streets/geo'
import { buildMoments, daylightAt, eventPins, tourOf, type Moment, spotPins } from './day/moments'
import { REWIND, type Reel } from './film/script'
import { soundsOf } from './sound/cues'
import { sound } from './sound/sound'
import ArchivePanel from './ui/ArchivePanel'
import DayPanel from './ui/DayPanel'
import Film from './ui/Film'
import StreetsPanel, { MapCredits } from './ui/StreetsPanel'
import GroundPanel from './ui/GroundPanel'
import Intro from './ui/Intro'
import ObjectPanel from './ui/ObjectPanel'
import Panel from './ui/Panel'
import { Hearing } from './ui/Sound'
import TimeBar from './ui/TimeBar'
import TopBar from './ui/TopBar'
import TourPanel from './ui/TourPanel'

/** 'sounds' is the archive, opened at its list of sounds. */
export type Mode = 'intro' | 'object' | 'day' | 'archive' | 'sounds' | 'tour' | 'film' | 'ground' | null
export type Loaded<T> = { status: 'loading' | 'none' } | { status: 'ready'; data: T }

function readAddress() {
  const wanted = window.location.pathname.match(/^\/day\/([^/]+)\/?$/)?.[1] ?? null
  const query = new URLSearchParams(window.location.search), land = landingOf(query.get('land') ?? undefined), place = readPlace(query.get('place')), at = land?.body ?? query.get('at')
  const problem = wanted && wanted <= today() ? dayProblem(wanted) : wanted && !/^20[23]\d-\d\d-\d\d$/.test(wanted) ? dayProblem(wanted) : null
  return { day: problem ? null : wanted, at, land, place, problem, film: !problem && !!wanted && isPast(wanted) && query.has('film') }
}

/** How much of the view is covered on the right and at the bottom, in px, on top of what the menu covers. */
function insetsFor(mode: Mode, folded = false, streets = false): [number, number] {
  const wide = window.innerWidth >= 768
  if (mode === 'intro') return wide ? [-window.innerWidth * 0.42, 0] : [0, window.innerHeight * 0.42]
  if (mode === 'film') return wide ? [-window.innerWidth * 0.37, window.innerHeight * 0.04] : [0, window.innerHeight * 0.34]
  // The names of the map makers take up a strip as well.
  if (wide) return [mode ? 400 : 0, streets ? 130 : 60]
  return [0, mode && !folded ? window.innerHeight * 0.52 : streets ? 190 : 90]
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const engine = useRef<Space | null>(null)
  const [space, setSpace] = useState<Space | null>(null)
  /** Where a link points when that is not on the map yet. */
  const late = useRef<string | null>(null)
  const [address] = useState(() => {
    const found = readAddress()
    // Known from the start, so that nothing is fetched for today first.
    if (found.day) setState({ day: found.day })
    return found
  })
  const [mode, setMode] = useState<Mode>(address.film ? 'film' : address.land || address.place ? 'ground' : address.day ? 'day' : address.at ? 'object' : 'intro')
  /** A film opened from a link waits to be started. */
  const [waiting, setWaiting] = useState(address.film)
  const [stop, setStop] = useState(0)
  const [folded, setFolded] = useState(false)
  const day = useSpace((s) => s.day)
  const focus = useSpace((s) => s.focus)
  const overlay = useSpace((s) => s.overlay)
  const sunView = useSpace((s) => s.sunView)
  const failed = useSpace((s) => s.failed)
  const landed = useSpace((s) => s.landed), site = landingOf(landed?.site), streets = landed?.site === 'streets'
  const data = useDayData(day)
  const [extra, setExtra] = useState<{ flights: Flight[]; spacewalks: Spacewalk[]; planets: Exoplanet[]; stars: Star[]; cosmic?: Cosmic }>({ flights: [], spacewalks: [], planets: [], stars: [] })
  const [earthPhoto, setEarthPhoto] = useState<Loaded<{ satellite: string; day: string; filled: string | null }>>({ status: 'loading' })
  const [sunPhoto, setSunPhoto] = useState<Loaded<{ by: string; taken: string }>>({ status: 'loading' })
  const [over, setOver] = useState<'idle' | 'loading' | 'ready' | 'none' | 'failed'>('idle')

  const moments = useMemo(() => buildMoments(day, data, extra, today(), Date.now()), [day, data, extra])
  const birthday = moments.find((m) => m.id === 'star')?.onward?.focus ?? null
  useEffect(() => { space?.setBirthday(birthday) }, [space, birthday])
  // The tour is fixed when it starts, so stops don't shuffle as late data arrives.
  const [tour, setTour] = useState<Moment[]>([])

  const select = useCallback((id: string) => {
    const e = engine.current
    if (!e) return
    setState({ pin: null })
    setMode('object')
    if (e.exists(id)) return e.flyTo(id)
    const span = e.span(id), body = BODY.get(id)
    if (!span || !body) return
    // It isn't in space on this date, so go to a day when it was.
    const best = body.best ? momentOf(body.best) : (span.from + span.to) / 2
    e.goTo(Math.min(span.to - DAY_MS, Math.max(span.from + DAY_MS, best)), () => e.flyTo(id))
  }, [])

  /** Goes to stand somewhere, on this day or another. */
  const land = useCallback((to: LandingSite, on?: string) => {
    const e = engine.current
    if (!e) return
    setMode('ground')
    void e.land(to, arrivalOn(to, on ?? getState().day))
  }, [])
  /** Goes down to any place on Earth. */
  const visit = useCallback((place: Goal) => { setMode('ground'); engine.current?.visit(place) }, [])
  // Zooming in from space ends up on the map without asking, and then its page takes over from the planet's.
  useEffect(() => { if (streets) setMode((m) => (m === 'object' ? 'ground' : m)) }, [streets])
  const down = landed?.stage === 'down'
  useEffect(() => {
    if (!down || !site) return
    sound.play(heardThere(site, getState().day), 9000)
    return () => sound.stop()
  }, [down, site])
  // Back in space, the planet's own page takes over.
  useEffect(() => { if (space && !landed) setMode((m) => (m === 'ground' ? 'object' : m)) }, [space, landed])

  useEffect(() => {
    void Promise.all([collection<Flight>('flights'), collection<Spacewalk>('spacewalks'), collection<Exoplanet>('exoplanets'), loadStars(), loadCosmic()])
      .then(([flights, spacewalks, planets, stars, cosmic]) => setExtra({ flights, spacewalks, planets, stars: stars?.named ?? [], cosmic: cosmic ?? undefined }))
  }, [])

  useEffect(() => {
    let made: Space | null = null, gone = false
    // The 3D code is the heavy part, so the page is readable before it arrives.
    void import('./space/engine').then(async ({ Space }) => {
      if (gone) return
      made = engine.current = new Space(canvas.current!, labels.current!)
      made.onSelect = select
      made.onPin = (pin) => { setState({ pin }); setMode('object'); if (pin.spot) made!.flyToSpot(pin) }
      made.onSurface = (body, lat, lon) => {
        if (body !== 'earth') return
        const where = `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'south' : 'north'}, ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'west' : 'east'}`
        setState({ pin: { id: 'place', body, lat, lon, kind: 'place', label: '', title: 'Weather here', text: where } })
        setMode('object')
      }
      if (address.day && address.day !== today()) setState({ rate: 60 })
      made.setInsets(...insetsFor(mode, !!address.place, !!address.place), true)
      await made.start(address.day ?? today(), address.at ?? 'earth')
      if (gone) return
      if (address.at && !made.exists(address.at)) { late.current = address.at; select(address.at) }
      if (address.land) void made.land(address.land, arrivalOn(address.land, address.day ?? today()))
      else if (address.place) made.visit(address.place)
      setSpace(made)
      // To poke at from the console while developing.
      if (import.meta.env.DEV) Object.assign(window, { space: made, sound })
    }).catch((error) => { console.error(error); if (!gone) setState({ failed: true, day: address.day ?? today() }) })
    return () => { gone = true; made?.dispose(); engine.current = null; setSpace(null) }
  }, [address, select])

  // Satellites, asteroids and far-off flashes of the day.
  const bursts = useMemo(() => extra.cosmic?.bursts.filter(on(day)), [extra.cosmic, day])
  useEffect(() => {
    space?.setVisitors(day, ready(data.satellites) ? data.satellites.data : [], ready(data.asteroids) ? data.asteroids.data : [], bursts)
    // A link can point at one of these, and it is only there now.
    const id = late.current
    if (!space || !id || !space.exists(id)) return
    late.current = null
    if (getState().focus === 'earth' && day === address.day) select(id)
  }, [space, day, data.satellites, data.asteroids, bursts, address, select])

  const pins = useMemo<Pin[]>(() => {
    const all: Pin[] = SITES.filter((s) => s.from <= day).map((s) => ({
      id: `site-${s.name}`, body: s.body, lat: s.lat, lon: s.lon, kind: 'site', label: s.name, title: s.name, text: `${s.about} Landed ${formatDay(s.from)}${s.to && s.to < day ? ` and worked until ${formatDay(s.to)}` : ''}.`,
    }))
    if (ready(data.events)) all.push(...eventPins(data.events.data))
    if (data.fireball.status === 'exact') {
      const f = data.fireball.data
      all.push({ id: 'fireball', body: 'earth', lat: f.lat, lon: f.lon, kind: 'fireball', label: 'Fireball', title: 'Fireball', text: `A space rock burned up here at ${f.time.slice(11, 16)} UTC with the energy of ${Math.round(f.energyKt * 1000).toLocaleString('en')} tonnes of TNT.` })
    }
    if (space) all.push(...spotPins(space, focus))
    return all
  }, [day, data.events, data.fireball, space, focus])
  const pin = useSpace((s) => s.pin)
  useEffect(() => { if (mode !== 'film') space?.setPins(pin?.kind === 'place' ? [...pins, pin] : pins) }, [space, pins, pin, mode])

  // This starts before the 3D view is ready, so that the picture is there when it is.
  const [earthImage, setEarthImage] = useState<EarthImage | null>(null)
  const opened = useRef(false)
  useEffect(() => {
    setEarthPhoto({ status: 'loading' })
    setEarthImage(null)
    setState({ earthPhoto: null, borrowClouds: false })
    const abort = new AbortController()
    const wear = (photo: EarthImage | null) => {
      if (abort.signal.aborted) return
      setEarthImage(photo)
      setState({ earthPhoto: photo && { layer: photo.layer, day: photo.day, spares: photo.spares }, borrowClouds: !photo })
      setEarthPhoto(photo ? { status: 'ready', data: photo } : { status: 'none' })
    }
    // While someone drags through the dates, wait until they stop.
    const timer = setTimeout(() => {
      opened.current = true
      void loadEarthImage(day, window.innerWidth * window.devicePixelRatio > 1200, abort.signal, wear).then(wear)
    }, opened.current ? 300 : 0)
    return () => { clearTimeout(timer); abort.abort() }
  }, [day])
  useEffect(() => space?.setEarthPhoto(earthImage?.image ?? null), [space, earthImage])

  useEffect(() => {
    if (!space) return
    space.setEarthOverlay(null)
    if (overlay === 'none') return setOver('idle')
    const layer = isPast(day) ? overlayFor(overlay, day) : undefined
    if (!layer) return setOver('none')
    setOver('loading')
    const abort = new AbortController()
    loadOverlay(layer, day, abort.signal).then((image) => { space.setEarthOverlay(image); setOver('ready') }).catch(() => { if (!abort.signal.aborted) setOver('failed') })
    return () => abort.abort()
  }, [space, day, overlay])

  // The Sun's photo is large and only matters when you are there.
  const nearSun = focus === 'sun'
  useEffect(() => {
    if (!space) return
    space.setSunPhoto(null)
    if (!nearSun) return
    setSunPhoto({ status: 'loading' })
    const abort = new AbortController()
    loadSunPhoto(day, sunView, abort.signal).then((photo) => {
      if (abort.signal.aborted) return
      space.setSunPhoto(photo?.image ?? null)
      setSunPhoto(photo ? { status: 'ready', data: photo } : { status: 'none' })
    }).catch(() => { if (!abort.signal.aborted) setSunPhoto({ status: 'none' }) })
    return () => abort.abort()
  }, [space, day, sunView, nearSun])

  // Keep the subject clear of whatever is open.
  useEffect(() => {
    const fit = () => space?.setInsets(...insetsFor(mode, folded, streets))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [space, mode, folded, streets])

  useEffect(() => {
    if (mode === 'intro') return
    const path = mode === 'film' ? `/day/${day}?film` : `${day === today() ? '/' : `/day/${day}`}${streets ? '' : landed ? `?land=${landed.site}` : focus.includes(':') || focus === 'earth' ? '' : `?at=${focus}`}`
    // A link to a place stays as it is until you are there, so that a reload on the way down still knows where to.
    if (!streets && (mode !== 'ground' || landed)) window.history.replaceState(null, '', path)
    document.title = day === today() ? 'The Sky on Your Day' : `Space on ${formatDay(day)}`
  }, [day, focus, mode, landed, streets])
  // On the map the address follows along, so that it can be shared.
  useEffect(() => {
    if (!streets || !space) return
    const t = setInterval(() => {
      const s = space.streets, path = `${day === today() ? '/' : `/day/${day}`}?place=${s ? writePlace(s.spotNow, s.dist) : ''}`
      if (s?.active && !s.moving && path !== window.location.pathname + window.location.search) window.history.replaceState(null, '', path)
    }, 1000)
    return () => clearInterval(t)
  }, [streets, space, day])

  const pickDay = useCallback((next: string, open: Mode = 'day', place?: string) => {
    setState({ pin: null, playing: true, rate: 60 })
    setMode(open)
    const e = engine.current, here = landingOf(getState().landed?.site)
    if (e && here && open === 'ground') { setState({ rate: 1 }); return e.goTo(arrivalOn(here, next)) }
    // Seasons and clocks move the daylight, so turn back to the sunny side on arrival.
    if (e) e.goTo(momentOf(next), () => { const at = place ?? getState().focus; e.flyTo(e.exists(at) ? at : 'earth') })
    else setState({ day: next })
  }, [])

  const startFilm = useCallback((next: string) => {
    const e = engine.current
    if (!e || !isPast(next)) return pickDay(next)
    setState({ pin: null, playing: true, rate: 60 })
    // The clock sets off at once, so that day's pictures load while the years go by.
    e.goTo(momentOf(next), undefined, REWIND)
    setState({ day: next })
    // Before the film is on screen, because its first scene starts the music.
    sound.listen('film')
    setWaiting(false)
    setMode('film')
  }, [pickDay])
  const before = mode === 'intro' || (mode === 'film' && waiting)
  useEffect(() => { if (space && before) { const timer = setTimeout(() => { space.warm(); sound.prepare() }, 500); return () => clearTimeout(timer) } }, [space, before])

  useEffect(() => sound.arm(), [])
  useEffect(() => (space ? sound.attach(space) : undefined), [space])
  useEffect(() => sound.listen(before ? 'quiet' : mode === 'film' ? 'film' : 'roam'), [mode, before, space])

  const endFilm = useCallback(() => {
    const e = engine.current
    setMode('day')
    e?.goTo(momentOf(getState().day), () => e.flyTo('earth'))
  }, [])
  const reel: Reel = {
    day, now: Date.now(), moments: () => moments, settled: () => Object.values(data).every((s) => s.status !== 'loading'),
    photo: () => earthPhoto.status === 'ready' && earthPhoto.data.day === day, birthday: () => birthdayStar(day, Date.now(), extra.stars),
  }

  const show = useCallback((m: Moment) => {
    const e = engine.current
    if (!e) return
    setState({ pin: null })
    const go = () => {
      const target = e.exists(m.focus) ? m.focus : 'earth'
      e.flyTo(target, { lat: m.lat, lon: m.lon, distance: m.distance, radius: m.radius, sunlit: true })
    }
    const at = m.at ?? (m.lon === undefined ? undefined : daylightAt(getState().day, m.lon))
    if (at !== undefined && Math.abs(at - e.time) > 60_000) e.goTo(at, go)
    else go()
    sound.play(soundsOf(m, getState().day), 1500)
  }, [])

  const startTour = () => {
    const stops = tourOf(moments)
    if (!stops.length) return
    setTour(stops)
    setStop(0)
    setMode('tour')
    setState({ playing: true, rate: 60 })
    show(stops[0])
  }
  const step = (to: number) => { setStop(to); show(tour[to]) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as HTMLElement).closest('input, select, textarea')) return sound.turn(!getState().sound)
      if (mode === 'film') return
      const typing = (e.target as HTMLElement).closest('input, select, textarea, button, a')
      if (e.key === ' ' && !typing) { e.preventDefault(); setState({ playing: !getState().playing }) }
      if (e.key === 'Escape' && !typing) setMode(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode])

  const close = () => { setMode(null); setState({ pin: null }) }

  return (
    <div className={`fixed inset-0 overflow-hidden ${mode && mode !== 'intro' && mode !== 'film' ? 'has-panel' : ''}`}>
      <canvas ref={canvas} tabIndex={0} className="block size-full touch-none" aria-label="The solar system. Drag to turn, scroll to zoom, or use the arrow, plus and minus keys. Use the search box to go to a place by name." role="img" />
      <div ref={labels} aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300 ${mode === 'intro' ? 'opacity-0' : ''}`} />
      {failed && <p role="alert" className="absolute inset-x-4 top-20 mx-auto max-w-md bg-ink p-4">Your browser couldn't start the 3D view. Try another browser, or turn on hardware acceleration in its settings.</p>}
      {mode !== 'film' && mode !== 'intro' && <div aria-hidden className="top-shade" />}
      {mode !== 'film' && <TopBar mode={mode === 'sounds' ? 'archive' : mode} space={space} onSelect={select} onVisit={visit} onMode={(next) => { setMode(next); if (next === 'intro') { setState({ pin: null }); space?.flyTo('earth') } }} />}
      {mode === 'film' && <Film space={space} reel={reel} waiting={waiting} onPlay={() => startFilm(day)} onDone={endFilm} />}
      {mode === 'intro' && <Intro problem={address.problem} ready={!!space} onPick={startFilm} onExplore={() => { setMode('object'); space?.flyTo('earth') }} />}
      {mode === 'object' && (
        <Panel key="object" onFold={setFolded} title={BODY.get(focus)?.name ?? space?.known(focus)?.name ?? ''} onClose={close}>
          <ObjectPanel space={space} id={focus} day={day} data={data} earthPhoto={earthPhoto} sunPhoto={sunPhoto} overlayState={over} onSelect={select} onLand={land} onVisit={visit} onDay={(d) => (/^(star|exo)-/.test(focus) ? pickDay(d, 'day', 'earth') : pickDay(d, 'object'))} />
        </Panel>
      )}
      {mode === 'day' && (
        <Panel key="day" onFold={setFolded} title={formatDay(day)} onClose={close}>
          <DayPanel day={day} moments={moments} data={data} onShow={show} onSelect={select} onLand={land} onTour={startTour} onFilm={() => startFilm(day)} />
        </Panel>
      )}
      {mode === 'ground' && site && space && (
        <Panel key="ground" onFold={setFolded} title={site.name} onClose={() => setMode(null)}>
          <GroundPanel space={space} site={site} day={day} onLand={land} onDay={(d) => pickDay(d, 'ground')} />
        </Panel>
      )}
      {mode === 'ground' && streets && space && (
        <Panel key="streets" onFold={setFolded} title="Earth up close" folded onClose={() => setMode(null)}>
          <StreetsPanel space={space} onLand={land} onVisit={visit} />
        </Panel>
      )}
      {streets && space && mode !== 'film' && <MapCredits space={space} />}
      {streets && mode !== 'ground' && mode !== 'film' && <button type="button" className="hearing" onClick={() => setMode('ground')}><span>You are close to the Earth</span></button>}
      {landed && site && mode !== 'ground' && mode !== 'film' && <button type="button" className="hearing" onClick={() => setMode('ground')}><span>You are at {site.name}</span></button>}
      {mode === 'tour' && tour[stop] && (
        <Panel key="tour" onFold={setFolded} title={formatDay(day)} onClose={close}>
          <TourPanel moment={tour[stop]} index={stop} total={tour.length} day={day} space={space} onStep={step} onSelect={select} onDone={() => setMode('day')} />
        </Panel>
      )}
      {(mode === 'archive' || mode === 'sounds') && (
        <Panel key="archive" onFold={setFolded} title="Archive" onClose={close}>
          <ArchivePanel key={mode} start={mode === 'sounds' ? 'sounds' : 'library'} onDay={(d) => pickDay(d)} onSelect={select} />
        </Panel>
      )}
      {mode !== 'intro' && mode !== 'film' && <Hearing onOpen={() => setMode('sounds')} />}
      <TimeBar space={space} hidden={mode === 'intro' || mode === 'film'} onDay={(d) => pickDay(d, landed ? 'ground' : mode === 'object' ? 'object' : 'day')} />
      <span className="sr-only" role="status">{space ? '' : 'Loading the solar system'}</span>
      {!space && !failed && mode !== 'intro' && mode !== 'film' && <p className="absolute inset-x-0 top-1/2 text-center text-dust">Loading the solar system</p>}
    </div>
  )
}
