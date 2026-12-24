import { useEffect, useState, type ReactNode } from 'react'
import { formatDay } from '../../shared/dates'
import { airOf, clockOf, heardThere, LANDINGS, nextMorning, solOf, sunAt, standing, stopAt, type LandingSite } from '../ground/sites'
import type { Fall } from '../ground/fall'
import { BODY } from '../space/bodies'
import type { Space } from '../space/engine'
import { useSpace } from '../space/store'
import { Hear } from './Sound'

const Heading = ({ children }: { children: ReactNode }) => <h3 className="mt-7 mb-2 font-semibold">{children}</h3>
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const tall = (m: number) => (m < 1000 ? `${Math.max(1, Math.round(m))} m` : `${(m / 1000).toLocaleString('en', { maximumFractionDigits: m < 10_000 ? 1 : 0 })} km`)

type Props = { space: Space; site: LandingSite; day: string; onLand: (site: LandingSite, day?: string) => void; onDay: (day: string) => void }

/** Every place on every world, nearest to the Sun first. */
const WORLDS = ['mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']
const OtherPlaces = ({ space, site, onLand }: Pick<Props, 'space' | 'site' | 'onLand'>) => (
  <>
    <Heading>Other places to go</Heading>
    <dl className="facts text-[0.95rem]">
      {WORLDS.map((w) => ({ w, there: LANDINGS.filter((s) => s.body === w && s !== site) })).filter((x) => x.there.length).map(({ w, there }) => (
        <div key={w} className="contents">
          <dt>{BODY.get(w)!.name}</dt>
          <dd>{there.map((s) => <button key={s.id} type="button" className="quiet block text-left" onClick={() => onLand(s)}>{s.name}{(w === 'mercury' || w === 'venus') && sunAt(s, space.time).height < 0 && <span className="text-dust">, night there now</span>}</button>)}</dd>
        </div>
      ))}
    </dl>
  </>
)

const cold = (kelvin: number) => { const c = Math.round(kelvin - 273.15); return `${c < 0 ? '−' : ''}${Math.abs(c)} °C` }
/** What you read off while falling: pressure, heat, and the clouds around you. */
function Falling({ fall }: { fall: Fall }) {
  const { bar, kelvin, inside, next, end } = fall.around, guessed = bar > fall.air.measured * 1.01, km = Math.round(fall.above / 1000)
  return (
    <>
      <dl className="facts mt-5 tabular-nums">
        <dt>Pressure</dt><dd>{bar < 0.01 ? 'Almost none' : `${bar.toLocaleString('en', { maximumFractionDigits: bar < 1 ? 2 : bar < 10 ? 1 : 0 })} bar`}</dd>
        <dt>Temperature</dt><dd>{cold(kelvin)}</dd>
        <dt>Height</dt><dd>{km === 0 ? 'Where the pressure is 1 bar' : `${Math.abs(km).toLocaleString('en')} km ${km > 0 ? 'above' : 'below'} 1 bar`}</dd>
        <dt>Clouds</dt><dd>{inside ? `In the ${inside.name} clouds` : next ? `Next: ${next.name}, ${Math.max(1, Math.round((fall.above - fall.topOf(next)) / 1000))} km below` : 'All above you'}</dd>
      </dl>
      <p className="mt-2 text-sm text-dust">{guessed ? 'Nothing has measured this deep here, so these numbers are worked out.' : '1 bar is about the pressure of the air at sea level on Earth.'}</p>
      {end && <p className="mt-4">This is as deep as you can go. {fall.site.body === 'jupiter' ? 'Around here the probe went silent.' : 'It only gets hotter and darker from here.'} There is no ground below, only gas pressed ever closer together for thousands of kilometres.</p>}
    </>
  )
}

export default function GroundPanel({ space, site, day, onLand, onDay }: Props) {
  const stage = useSpace((s) => s.landed?.stage)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 400); return () => clearInterval(t) }, [])
  const ground = space.ground, fall = ground && 'air' in ground ? ground : null, mars = site.body === 'mars', here = standing(site, space.time), down = stage === 'down' && ground && !ground.riding
  const sun = Math.round(space.heightOf('sun')), earth = space.heightOf('earth'), sol = solOf(site, space.time), route = ground?.plan.route, stop = route && here !== 'nothing' ? stopAt(route, sol) : null
  const moon = site.body === 'moon', night = sun <= 0, long = site.body === 'mercury' || site.body === 'venus'
  const thing = !site.craft ? fall ? 'the top' : 'where you landed' : site.craft === 'lunar-module' ? 'the lander' : site.pin
  const sounds = heardThere(site, day), touch = matchMedia('(pointer: coarse)').matches

  if (stage === 'failed') return <p role="alert">The ground of this place did not load. <button type="button" className="quiet" onClick={() => onLand(site)}>Try again</button></p>
  return (
    <>
      <p className="text-dust">{site.where}</p>
      <p className="mt-3">{site.about}</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" className="go" disabled={stage === 'up'} onClick={() => space.leave()}>{stage === 'going' ? 'Stay in orbit' : fall ? 'Fly back up' : 'Take off'}</button>
        {down && fall && !fall.around.end && <button type="button" className="quiet" onClick={() => { fall.fall(!fall.falling); space.zoom(1) }}>{fall.falling ? 'Stop falling' : 'Fall on'}</button>}
        {down && ground.away && <button type="button" className="quiet" onClick={() => { ground.home(); space.zoom(1) }}>Back to {thing}</button>}
      </div>
      <p role="status" className="mt-4 text-sm text-dust">
        {stage === 'going' ? airOf(site) ? 'Flying there…' : 'Flying there and fetching the ground…' : stage === 'up' ? airOf(site) ? 'Going up…' : 'Taking off…' : !down ? 'Going down…'
          : fall ? touch ? 'Drag to look around. Pinch to go deeper or back up.' : 'Drag to look around. Scroll to go deeper or back up.'
          : touch ? 'Drag to look around, pinch to go closer or higher, and tap the ground to go there.' : 'Drag to look around, scroll to go closer or higher, and click the ground to go there. The W, A, S and D keys walk.'}
      </p>
      {fall && stage !== 'going' && <Falling fall={fall} />}
      {ground && !fall && stage !== 'going' && (
        <dl className="facts mt-5">
          <dt>Your height</dt><dd className="tabular-nums">{tall(ground.above)}</dd>
          {mars && here !== 'nothing' && <><dt>Local time</dt><dd className="tabular-nums">{clockOf(site, space.time)}, Mars day {Math.floor(sol).toLocaleString('en')}</dd></>}
          <dt>The Sun</dt><dd>{sun > 0 ? `${sun}° above the horizon` : 'Below the horizon'}</dd>
          {stop && <><dt>Driven so far</dt><dd>{stop.km.toLocaleString('en', { maximumFractionDigits: 1 })} km</dd></>}
          {!mars && site.landed && <><dt>Landed</dt><dd>{formatDay(dayOf(site.landed))}</dd></>}
          {site.left && <><dt>Left</dt><dd>{formatDay(dayOf(site.left))}</dd></>}
        </dl>
      )}
      {here === 'nothing' && site.craft && ground && <p className="mt-4">Nobody has landed here yet on {formatDay(day)}.</p>}
      {down && (
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
          {earth > 1 && (moon || mars || site.body === 'mercury') && <li><button type="button" className="quiet" onClick={() => space.lookUp('earth')}>Look at Earth</button></li>}
          {sun > 0 && !ground.closed && <li><button type="button" className="quiet" onClick={() => space.lookUp('sun')}>Look at the Sun</button></li>}
          {long && night && <li><button type="button" className="quiet" onClick={() => space.goTo(nextMorning(site, space.time))}>Go to the next morning</button></li>}
          {site.landed && dayOf(site.landed) !== day && <li><button type="button" className="quiet" onClick={() => onDay(dayOf(site.landed!))}>{fall ? `Go to ${formatDay(dayOf(site.landed))}` : 'Go to landing day'}</button></li>}
        </ul>
      )}
      {down && night && site.body === 'mercury' && <p className="mt-4 text-dust">It is night here, and nights on Mercury last 88 Earth days.</p>}
      {down && night && site.body === 'venus' && <p className="mt-4 text-dust">It is night here, and nights on Venus last 58 Earth days. The ground is so hot that it glows a faint red, which cameras can see but eyes hardly could.</p>}
      {down && moon && sun <= 0 && <p className="mt-4 text-dust">{earth > 0 ? 'It is night here, which lasts two weeks. The light comes from Earth.' : 'It is night here, which lasts two weeks.'}</p>}
      {down && !moon && !long && sun <= 0 && <p className="mt-4 text-dust">The Sun is down. Let time run at 1 hour a second to see it rise.</p>}
      {down && stop && <p className="mt-4">{site.pin} stands where NASA's record puts it at the end of its last drive. Change the date and it moves along its real route.</p>}
      {sounds.length > 0 && down && <div className="mt-4"><Hear ids={sounds} say={site.id === 'apollo-11' ? 'Hear the radio that day' : 'Hear the real recordings'} /></div>}
      <Heading>What is real here</Heading>
      {site.real ? <p className="text-[0.95rem]">{site.real}</p> : <p className="text-[0.95rem]">The shape and colours of the ground were measured from orbit, down to half a metre in the pictures and {mars && site.id === 'gale' ? 'four metres' : 'one or two metres'} in the heights. Pebbles, loose rocks{mars ? '' : ', the astronaut'} and anything smaller than that are made up.{site.id === 'jezero' && here !== 'nothing' ? ' While Ingenuity still flew, it is drawn waiting near the rover.' : ''}</p>}
      <p className="mt-2 text-sm text-dust">{site.credit}{site.real ? '' : ' 3D models: NASA.'}</p>
      <OtherPlaces space={space} site={site} onLand={onLand} />
    </>
  )
}
