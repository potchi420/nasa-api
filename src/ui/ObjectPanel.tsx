import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SourceResult, Weather } from '../../shared/types'
import { formatDay } from '../../shared/dates'
import type { Loaded } from '../App'
import { recordingOf } from '../sound/cues'
import { LIBRARY } from '../sound/library'
import { ready, type DayData } from '../day/data'
import { libraryPage, overlayFor, overlayNames, OVERLAYS, searchLibrary, SUN_VIEWS, type LibraryItem } from '../day/images'
import { spotPins } from '../day/moments'
import { MILESTONES } from '../day/milestones'
import { BODY } from '../space/bodies'
import type { Light } from '../space/volume'
import { LY, type Star } from '../space/stars'
import { AU } from '../space/ephemeris'
import type { Space } from '../space/engine'
import { cloudNote } from '../space/weather'
import { airOf, LANDINGS, landingOf, sunAt, type LandingSite } from '../ground/sites'
import { Starts } from './StreetsPanel'
import { isPast, momentOf, reducedMotion, setState, useSpace } from '../space/store'
import Photo from './Photo'
import { Hear } from './Sound'

const round = (n: number, digits = 0) => n.toLocaleString('en', { maximumFractionDigits: digits })
export function distanceText(km: number): string {
  if (km < 1) return `${round(km * 1000)} m`
  if (km < 1e6) return `${round(km)} km`
  if (km < 1e9) return `${round(km / 1e6, 1)} million km`
  if (km < 1e11) return `${round(km / 1e9, 2)} billion km`
  if (km > 1e6 * LY) return `${round(km / LY / 1e6, 1)} million light-years`
  return `${round(km / LY, km < 20 * LY ? 2 : km < 1000 * LY ? 1 : 0)} light-years`
}
export function lightText(km: number): string {
  const s = km / 299_792.458
  if (s < 90) return `${round(s, 1)} seconds`
  if (s < 5400) return `${round(s / 60, 1)} minutes`
  return `${round(s / 3600, 1)} hours`
}

const Heading = ({ children }: { children: ReactNode }) => <h3 className="mt-7 mb-2 font-semibold">{children}</h3>

function WeatherHere({ day, lat, lon }: { day: string; lat: number; lon: number }) {
  const [state, setWeather] = useState<SourceResult<Weather> | { status: 'loading' } | { status: 'failed'; reason: string }>({ status: 'loading' })
  useEffect(() => {
    setWeather({ status: 'loading' })
    const abort = new AbortController()
    fetch(`/api/weather/${day}?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`, { signal: abort.signal })
      .then(async (r) => { const body = await r.json(); if (!r.ok) throw new Error(body.error); setWeather(body) })
      .catch((e: Error) => { if (!abort.signal.aborted) setWeather({ status: 'failed', reason: e.message || 'The weather did not load.' }) })
    return () => abort.abort()
  }, [day, lat, lon])
  if (state.status === 'loading') return <p className="mt-2 text-dust">Looking up the weather…</p>
  if (!('data' in state)) return <p className="mt-2 text-dust">{state.reason}</p>
  const w = state.data
  return (
    <dl className="facts mt-3">
      <dt>Temperature</dt><dd>{round(w.min)} to {round(w.max)} °C</dd>
      <dt>Rain</dt><dd>{w.rainMm < 0.1 ? 'None' : `${round(w.rainMm, 1)} mm`}</dd>
      <dt>Wind</dt><dd>{round(w.windMs * 3.6)} km/h</dd>
      {w.cloud !== null && <><dt>Cloud</dt><dd>{round(w.cloud)}% of the sky</dd></>}
    </dl>
  )
}

function Gallery({ query }: { query: string }) {
  const [items, setItems] = useState<LibraryItem[] | null | 'failed'>(null)
  useEffect(() => {
    let live = true
    setItems(null)
    searchLibrary(query, { size: 6 }).then((x) => live && setItems(x)).catch(() => live && setItems('failed'))
    return () => { live = false }
  }, [query])
  if (items === 'failed' || (items && !items.length)) return null
  return (
    <>
      <Heading>From NASA's photo library</Heading>
      <ul className="grid grid-cols-3 gap-1.5">
        {(items ?? Array.from({ length: 6 }, () => null)).map((item, i) => (
          <li key={item?.id ?? i} className="aspect-square bg-raised">
            {item && <a href={libraryPage(item.id)} target="_blank" rel="noreferrer" title={item.title}><img src={item.thumb} alt={item.title} loading="lazy" className="size-full object-cover" /></a>}
          </li>
        ))}
      </ul>
    </>
  )
}

interface Props {
  space: Space | null; id: string; day: string; data: DayData; earthPhoto: Loaded<{ satellite: string; day: string; filled: string | null }>; sunPhoto: Loaded<{ by: string; taken: string }>
  overlayState: string; onSelect: (id: string) => void; onDay: (day: string) => void; onLand: (site: LandingSite, day?: string) => void; onVisit: (place: { lat: number; lon: number; dist: number }) => void
}

function EarthPart({ day, data, earthPhoto, overlayState }: Props) {
  const overlay = useSpace((s) => s.overlay)
  const about = overlayFor(overlay, day)?.about
  const first = OVERLAYS.filter((o) => o.id === overlay).map((o) => o.from).sort()[0]
  return (
    <>
      <p className="mt-3 text-dust">
        {earthPhoto.status === 'loading' ? 'Loading the satellite picture of this day…'
          : earthPhoto.status === 'ready' ? `These are the real clouds and land of ${formatDay(earthPhoto.data.day)}, photographed by the ${earthPhoto.data.satellite} satellite.${earthPhoto.data.filled ? ` The strips it missed come from ${earthPhoto.data.filled}.` : ''}`
          : day < '2000-02-24' ? 'Daily satellite pictures start in February 2000, so these are borrowed clouds, from 20 March 2020.' : 'There is no complete satellite picture for this day yet, so these are borrowed clouds, from 20 March 2020.'}
      </p>
      <label className="mt-5 block font-semibold">Lay over the globe
        <select className="pick mt-1 block w-full font-normal" value={overlay} onChange={(e) => setState({ overlay: e.target.value })}>
          <option value="none">Nothing</option>
          {overlayNames.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <p role="status" className="mt-2 text-sm text-dust">
        {overlayState === 'loading' ? 'Loading…' : overlayState === 'ready' ? about : overlayState === 'none' ? `No measurements for this day.${first && day < first ? ` They start on ${formatDay(first)}.` : ''}` : overlayState === 'failed' ? 'NASA did not send this layer. Pick it again to retry.' : ''}
      </p>
      {ready(data.events) && (
        <>
          <Heading>On the ground that day</Heading>
          <ul className="space-y-1.5 text-[0.95rem]">
            {data.events.data.slice(0, 12).map((e) => <li key={e.title}><a className="quiet" href={e.link} target="_blank" rel="noreferrer">{e.title}</a> <span className="text-dust">{e.kind}</span></li>)}
          </ul>
          {data.events.data.length > 12 && <p className="mt-2 text-sm text-dust">And {data.events.data.length - 12} more, all pinned on the globe.</p>}
        </>
      )}
      {ready(data.epic) && (
        <>
          <Heading>Photographed from deep space</Heading>
          <Photo url={data.epic.data[Math.floor(data.epic.data.length / 2)].url} alt="The whole sunlit side of Earth on this day" />
        </>
      )}
    </>
  )
}

function SunPart({ day, data, sunPhoto }: Props) {
  const view = useSpace((s) => s.sunView)
  const chosen = SUN_VIEWS.find((v) => v.id === view)!
  return (
    <>
      <label className="mt-5 block font-semibold">Look at it in
        <select className="pick mt-1 block w-full font-normal" value={view} onChange={(e) => setState({ sunView: e.target.value })}>
          {SUN_VIEWS.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </label>
      <p role="status" className="mt-2 text-sm text-dust">
        {sunPhoto.status === 'loading' ? 'Loading a photo of the Sun from this day…'
          : sunPhoto.status === 'ready' ? `${chosen.about} Taken by ${sunPhoto.data.by} at ${sunPhoto.data.taken.slice(11, 16)} UTC on ${formatDay(sunPhoto.data.taken.slice(0, 10))}. It covers the side that faced Earth.`
          : day < '1996-01-16' ? 'Daily photos start in January 1996, so this surface is imagined.' : 'No photo was found for this day, so this surface is imagined.'}
      </p>
      {ready(data.sun) && (
        <>
          <Heading>What it did that day</Heading>
          <dl className="facts">
            <dt>Flares</dt><dd>{data.sun.data.flares.length ? data.sun.data.flares.map((f) => f.classType).join(', ') : 'None'}</dd>
            <dt>Gas clouds thrown off</dt><dd>{data.sun.data.eruptions.count || 'None'}</dd>
            <dt>Storms at Earth</dt><dd>{data.sun.data.storms.length ? `Reached ${Math.max(...data.sun.data.storms.map((s) => s.maxKp))} of 9` : 'None'}</dd>
          </dl>
        </>
      )}
    </>
  )
}

function Planets({ space, star, day, onSelect }: { space: Space; star: string; day: string; onSelect: (id: string) => void }) {
  const worlds = space.worldsOf(star), known = worlds.filter((w) => w.found <= day.slice(0, 7)).length
  return (
    <>
      <Heading>{worlds.length === 1 ? 'Its planet' : `Its ${worlds.length} planets`}</Heading>
      <ul className="space-y-1.5">
        {worlds.map((w) => <li key={w.id}><button type="button" className="quiet" onClick={() => onSelect(w.id)}>{w.name}</button> <span className="text-sm text-dust">{w.radius ? `${round(w.radius, 1)} times Earth's width` : ''}</span></li>)}
      </ul>
      <button type="button" className="go mt-4" onClick={() => space.showSystem(star)}>{worlds.length === 1 ? 'See its orbit' : 'See them all'}</button>
      <p className="mt-3 text-sm text-dust">{known < worlds.length ? `On ${formatDay(day)}, ${known === 0 ? 'nobody knew of any of them' : `only ${known} had been found`}. ` : ''}The pale green band is roughly where water could be liquid.</p>
    </>
  )
}

const LIGHT: Record<Light, [string, string]> = {
  photo: ["NASA's photo", ''], visible: ['Visible light', 'Close to what eyes would see, but much brighter.'],
  infrared: ['Infrared', 'Heat. Old stars look blue-green here, and warm dust glows red.'], ultraviolet: ['Ultraviolet', 'The hottest, youngest stars. Look how far out they reach.'],
}
function DeepPart({ space, id, story }: { space: Space; id: string; story: ReactNode }) {
  const light = useSpace((s) => s.light), chosen = useSpace((s) => s.pin?.id), shape = space.deepInfo(id)?.shape
  if (!shape) return null
  return (
    <>
      {shape.views.length > 1 && (
        <>
          <label className="mt-6 block font-semibold">Look at it in
            <select className="pick mt-1 block w-full font-normal" value={light} onChange={(e) => space.setLight(id, e.target.value as Light)}>
              {shape.views.map(([v]) => <option key={v} value={v}>{LIGHT[v][0]}</option>)}
            </select>
          </label>
          {LIGHT[light][1] && <p role="status" className="mt-2 text-sm text-dust">{LIGHT[light][1]}</p>}
        </>
      )}
      <button type="button" className="quiet mt-4" onClick={() => space.fromEarth(id)}>See it the way it looks from Earth</button>
      {shape.spots.length > 0 && (
        <>
          <Heading>Inside it</Heading>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {spotPins(space, id).map((p) => <li key={p.id}><button type="button" className={`quiet ${p.id === chosen ? 'text-sun' : ''}`} aria-pressed={p.id === chosen} onClick={() => space.onPin?.(p)}>{p.title}</button></li>)}
          </ul>
          {story}
        </>
      )}
    </>
  )
}

/** Looking far away is looking back in time. */
function StarPart({ star, onDay }: { star: Star; onDay: (day: string) => void }) {
  const left = new Date(Date.now() - star.ly * 31_557_600_000), day = left.toISOString().slice(0, 10)
  const month = left.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return (
    <div className="mt-6">
      <p>{day >= '1900-01-01' && star.err < 3 ? `The light reaching Earth from it now set out around ${star.err < 0.25 ? month : left.getUTCFullYear()}.` : `The light reaching Earth from it now set out about ${round(star.ly)} years ago.`}</p>
      {day >= '1900-01-01' && star.err < 3 && <button type="button" className="quiet mt-2" onClick={() => onDay(day)}>See that day on Earth</button>}
      {star.err >= 0.05 && <p className="mt-3 text-sm text-dust">The distance could be off by about {round(star.err, star.err < 1 ? 2 : 0)} light-years.</p>}
    </div>
  )
}

export default function ObjectPanel(props: Props) {
  const { space, id, day, data, onSelect, onDay, onLand, onVisit } = props
  const pin = useSpace((s) => s.pin)
  const nearby = useSpace((s) => s.nearby)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 700); return () => clearInterval(t) }, [])
  // Its story stands under the list of places, which can be out of sight on a phone.
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => { if (pin?.spot) card.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }) }, [pin])
  const body = space?.known(id) ?? BODY.get(id)
  if (!body) return null
  const span = space?.span(id)
  const here = space?.exists(id)
  const fromEarth = id === 'earth' ? null : space?.distanceBetween(id, 'earth')
  const fromSun = id === 'sun' ? null : space?.distanceBetween(id, 'sun')
  const star = space?.starInfo(id)
  const history = MILESTONES.filter((m) => m.focus === id && m.day !== day), recording = recordingOf(id, day)

  const story = pin && pin.body === id && (
    <div ref={card} className={`${pin.spot ? 'mt-3' : 'mb-6'} scroll-my-4 bg-raised p-4`}>
      <h3 className="font-semibold">{pin.title}</h3>
      <p className="mt-1 text-[0.95rem]">{pin.text}</p>
      {pin.link && <a className="quiet mt-2 inline-block text-sm" href={pin.link} target="_blank" rel="noreferrer">NASA's record of it</a>}
      {pin.kind === 'site' && landingOf(pin.title) && <button type="button" className="go mt-3 block" onClick={() => onLand(landingOf(pin.title)!)}>Land here</button>}
      {id === 'earth' && <button type="button" className="quiet mt-3 block text-sm" onClick={() => onVisit({ lat: pin.lat, lon: pin.lon, dist: 4000 })}>Go down there</button>}
      {pin.day && pin.day !== day && <button type="button" className="quiet mt-3 block text-sm" onClick={() => { setState({ playing: true, rate: 60 }); space?.goTo(momentOf(pin.day!)) }}>Go to that day, {formatDay(pin.day)}</button>}
      {pin.day === day && pin.look === 'nova' && <p className="mt-2 text-[0.95rem] text-dust">You are there. Run time faster to watch it fade.</p>}
      {id === 'earth' && (isPast(day) ? <WeatherHere day={day} lat={pin.lat} lon={pin.lon} /> : <p className="mt-2 text-dust">No weather yet. This day hasn't happened.</p>)}
      <button type="button" className="quiet mt-3 text-sm" onClick={() => { setState({ pin: null }); if (pin.spot) space?.flyTo(id) }}>{pin.spot ? 'Back to all of it' : 'Clear'}</button>
    </div>
  )

  return (
    <>
      {!pin?.spot && story}
      <p>{body.about}</p>
      {recording && (
        <div className="mt-3">
          <Hear ids={[recording]} say={LIBRARY[recording].kind === 'tune' ? 'Hear its picture as music' : 'Hear what it sounds like'} />
          <p className="text-sm text-dust">{LIBRARY[recording].about}</p>
        </div>
      )}
      {id === 'earth' && (
        <>
          <Heading>Go down to the streets</Heading>
          <p>Zoom in all the way, or start with one of these. The search box finds any other place.</p>
          <Starts onVisit={onVisit} />
        </>
      )}
      {LANDINGS.some((s) => s.body === id) && (
        <>
          <Heading>{LANDINGS.some((s) => s.body === id && airOf(s)) ? 'Fall into its clouds' : id === 'earth' ? 'Stand somewhere NASA measured up close' : 'Land there'}</Heading>
          <ul className="space-y-1.5">
            {LANDINGS.filter((s) => s.body === id).map((s) => <li key={s.id}><button type="button" className="quiet" onClick={() => onLand(s)}>{s.name}</button> <span className="text-sm text-dust">{s.pin}{space && /mercury|venus/.test(id) && sunAt(s, space.time).height < 0 ? ', night there now' : ''}</span></li>)}
          </ul>
        </>
      )}
      <dl className="facts mt-5">
        {body.facts?.map(([name, value]) => <div key={name} className="contents"><dt>{name}</dt><dd>{value}</dd></div>)}
        {body.launched && <><dt>Launched</dt><dd>{formatDay(body.launched)}</dd></>}
        {here && body.kind !== 'deep' && fromEarth != null && fromEarth > 0 && <><dt>{body.kind === 'satellite' ? 'Above the ground' : 'From Earth'}</dt><dd>{distanceText(body.kind === 'satellite' ? fromEarth - 6371 : fromEarth)}{fromEarth > 1e6 && fromEarth < 1e11 && <span className="block text-sm text-dust">{lightText(fromEarth)} at the speed of light</span>}</dd></>}
        {here && fromSun != null && fromSun > 1e7 && fromSun < 1e11 && <><dt>From the Sun</dt><dd>{fromSun < 1.5 * AU ? distanceText(fromSun) : `${round(fromSun / AU, fromSun > 5 * AU ? 1 : 2)} times Earth's distance`}</dd></>}
      </dl>
      {body.kind === 'deep' && space && <DeepPart space={space} id={id} story={pin?.spot && story} />}
      {star && <StarPart star={star} onDay={onDay} />}
      {star && space && space.worldsOf(id).length > 0 && <Planets space={space} star={id} day={day} onSelect={onSelect} />}
      {space?.worldInfo(id) && day.slice(0, 7) < space.worldInfo(id)!.found && <p className="mt-5">On {formatDay(day)}, nobody knew it was there.</p>}
      {id === 'earth' && <EarthPart {...props} />}
      {id === 'sun' && <SunPart {...props} />}
      {id === 'mars' && (
        <>
          <Heading>From the rovers that day</Heading>
          {ready(data.mars) ? (
            <ul className="grid grid-cols-2 gap-1.5">
              {data.mars.data.slice(0, 10).map((p) => (
                <li key={p.url} className="bg-raised"><a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`${p.rover}, ${p.camera} camera, Mars day ${p.sol}`} loading="lazy" className="aspect-square w-full object-cover" /></a><p className="px-2 py-1 text-sm text-dust">{p.rover}, day {round(p.sol)}</p></li>
              ))}
            </ul>
          ) : <p className="text-dust">{data.mars.status === 'loading' ? 'Asking for photos…' : 'reason' in data.mars ? data.mars.reason : ''}</p>}
        </>
      )}
      {(body.mapNote ?? cloudNote(id, day)) && <p className="mt-4 text-sm text-dust">{body.mapNote ?? cloudNote(id, day)}</p>}
      {body.kind === 'craft' && !body.model && <p className="mt-4 text-sm text-dust">Shown as a simple stand-in, not its real shape.</p>}
      {body.kind === 'satellite' && !body.model && <p className="mt-4 text-sm text-dust">Its path is real. The shape is a simple stand-in.</p>}
      {body.kind === 'craft' && span && <p className="mt-4 text-sm text-dust">Its path is on record from {formatDay(new Date(span.from).toISOString().slice(0, 10))} to {formatDay(new Date(span.to).toISOString().slice(0, 10))}.</p>}
      {body.best && body.best !== day && !history.some((m) => m.day === body.best) && <button type="button" className="quiet mt-3" onClick={() => onDay(body.best!)}>Go to its big day, {formatDay(body.best)}</button>}
      {history.length > 0 && (
        <>
          <Heading>Days worth seeing</Heading>
          <ul className="space-y-2 text-[0.95rem]">
            {history.slice(0, 14).map((m) => <li key={m.day + m.title}><button type="button" className="quiet text-left" onClick={() => onDay(m.day)}>{m.title}</button> <span className="text-dust">{m.day.slice(0, 4)}</span></li>)}
          </ul>
        </>
      )}
      {nearby.length > 0 && (
        <>
          <Heading>Close by</Heading>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {nearby.map((n) => <li key={n}><button type="button" className="quiet" onClick={() => onSelect(n)}>{space?.known(n)?.name}</button></li>)}
          </ul>
        </>
      )}
      {body.photos && <Gallery query={body.photos} />}
    </>
  )
}
