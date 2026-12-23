import { useEffect, useState, type ReactNode } from 'react'
import { formatDay } from '../../shared/dates'
import { clockOf, heardThere, LANDINGS, solOf, standing, stopAt, type LandingSite } from '../ground/sites'
import type { Space } from '../space/engine'
import { useSpace } from '../space/store'
import { Hear } from './Sound'

const Heading = ({ children }: { children: ReactNode }) => <h3 className="mt-7 mb-2 font-semibold">{children}</h3>
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const tall = (m: number) => (m < 1000 ? `${Math.max(1, Math.round(m))} m` : `${(m / 1000).toLocaleString('en', { maximumFractionDigits: m < 10_000 ? 1 : 0 })} km`)

export default function GroundPanel({ space, site, day, onLand, onDay }: { space: Space; site: LandingSite; day: string; onLand: (site: LandingSite, day?: string) => void; onDay: (day: string) => void }) {
  const stage = useSpace((s) => s.landed?.stage)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 400); return () => clearInterval(t) }, [])
  const ground = space.ground, mars = site.body === 'mars', here = standing(site, space.time), down = stage === 'down' && ground && !ground.riding
  const sun = Math.round(space.heightOf('sun')), earth = space.heightOf('earth'), sol = solOf(site, space.time), route = ground?.plan.route, stop = route && here !== 'nothing' ? stopAt(route, sol) : null
  const thing = site.craft === 'lunar-module' ? 'the lander' : site.pin
  const sounds = heardThere(site, day), touch = matchMedia('(pointer: coarse)').matches

  if (stage === 'failed') return <p role="alert">The ground of this place did not load. <button type="button" className="quiet" onClick={() => onLand(site)}>Try again</button></p>
  return (
    <>
      <p className="text-dust">{site.where}</p>
      <p className="mt-3">{site.about}</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" className="go" disabled={stage === 'up'} onClick={() => space.leave()}>{stage === 'going' ? 'Stay in orbit' : 'Take off'}</button>
        {down && ground.away && <button type="button" className="quiet" onClick={() => { ground.home(); space.zoom(1) }}>Back to {thing}</button>}
      </div>
      <p role="status" className="mt-4 text-sm text-dust">
        {stage === 'going' ? 'Flying there and fetching the ground…' : stage === 'up' ? 'Taking off…' : !down ? 'Going down…'
          : touch ? 'Drag to look around, pinch to go closer or higher, and tap the ground to go there.' : 'Drag to look around, scroll to go closer or higher, and click the ground to go there. The W, A, S and D keys walk.'}
      </p>
      {ground && stage !== 'going' && (
        <dl className="facts mt-5">
          <dt>Your height</dt><dd className="tabular-nums">{tall(ground.above)}</dd>
          {mars && here !== 'nothing' && <><dt>Local time</dt><dd className="tabular-nums">{clockOf(site, space.time)}, Mars day {Math.floor(sol).toLocaleString('en')}</dd></>}
          <dt>The Sun</dt><dd>{sun > 0 ? `${sun}° above the horizon` : 'Below the horizon'}</dd>
          {stop && <><dt>Driven so far</dt><dd>{stop.km.toLocaleString('en', { maximumFractionDigits: 1 })} km</dd></>}
          {!mars && <><dt>Landed</dt><dd>{formatDay(dayOf(site.landed))}</dd></>}
          {!mars && <><dt>Left</dt><dd>{formatDay(dayOf(site.left!))}</dd></>}
        </dl>
      )}
      {here === 'nothing' && ground && <p className="mt-4">Nobody has landed here yet on {formatDay(day)}.</p>}
      {down && (
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
          {earth > 1 && <li><button type="button" className="quiet" onClick={() => space.lookUp('earth')}>Look at Earth</button></li>}
          {sun > 0 && <li><button type="button" className="quiet" onClick={() => space.lookUp('sun')}>Look at the Sun</button></li>}
          {dayOf(site.landed) !== day && <li><button type="button" className="quiet" onClick={() => onDay(dayOf(site.landed))}>Go to landing day</button></li>}
        </ul>
      )}
      {down && !mars && sun <= 0 && <p className="mt-4 text-dust">{earth > 0 ? 'It is night here, which lasts two weeks. The light comes from Earth.' : 'It is night here, which lasts two weeks.'}</p>}
      {down && mars && sun <= 0 && <p className="mt-4 text-dust">The Sun is down. Let time run at 1 hour a second to see it rise.</p>}
      {down && stop && <p className="mt-4">{site.pin} stands where NASA's record puts it at the end of its last drive. Change the date and it moves along its real route.</p>}
      {sounds.length > 0 && down && <div className="mt-4"><Hear ids={sounds} say={site.id === 'apollo-11' ? 'Hear the radio that day' : 'Hear the real recordings'} /></div>}
      <Heading>What is real here</Heading>
      <p className="text-[0.95rem]">The shape and colours of the ground were measured from orbit, down to half a metre in the pictures and {mars && site.id === 'gale' ? 'four metres' : 'one or two metres'} in the heights. Pebbles, loose rocks{mars ? '' : ', the astronaut'} and anything smaller than that are made up.{site.id === 'jezero' && here !== 'nothing' ? ' While Ingenuity still flew, it is drawn waiting near the rover.' : ''}</p>
      <p className="mt-2 text-sm text-dust">{site.credit} 3D models: NASA.</p>
      <Heading>Other places to land</Heading>
      <ul className="space-y-1.5">
        {LANDINGS.filter((s) => s !== site).map((s) => <li key={s.id}><button type="button" className="quiet" onClick={() => onLand(s)}>{s.name}</button> <span className="text-sm text-dust">{s.pin}</span></li>)}
      </ul>
    </>
  )
}
