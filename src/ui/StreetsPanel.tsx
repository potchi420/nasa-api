import { useEffect, useState, type ReactNode } from 'react'
import type { Space } from '../space/engine'
import { LANDINGS, sunAt, type LandingSite } from '../ground/sites'
import { useSpace } from '../space/store'
import type { Goal } from '../streets/geo'
import { STARTS } from '../streets/starts'

const Heading = ({ children }: { children: ReactNode }) => <h3 className="mt-7 mb-2 font-semibold">{children}</h3>
const Out = ({ to, children }: { to: string; children: ReactNode }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>
const tall = (m: number) => (m < 1000 ? `${Math.max(1, Math.round(m))} m` : `${(m / 1000).toLocaleString('en', { maximumFractionDigits: m < 10_000 ? 1 : 0 })} km`)
const Osm = () => <><Out to="https://openfreemap.org">OpenFreeMap</Out> <Out to="https://www.openmaptiles.org/">© OpenMapTiles</Out>, data from <Out to="https://www.openstreetmap.org/copyright">OpenStreetMap</Out></>

function useTick(ms: number) { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), ms); return () => clearInterval(t) }, [ms]) }

type Visit = (place: Goal) => void
export const Starts = ({ onVisit }: { onVisit: Visit }) => (
  <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">{STARTS.map((s) => <li key={s.name}><button type="button" className="quiet" onClick={() => onVisit(s)}>{s.name}</button></li>)}</ul>
)

/** Who made the map in view. This has to stay on the screen, panel or no panel. */
export function MapCredits({ space }: { space: Space }) {
  useTick(500)
  const s = space.streets
  if (!s?.kind) return null
  if (s.kind === 'drawn') return <p className="map-credits"><Osm />. Pictures: NASA Blue Marble, and <Out to="https://cloudless.eox.at">EOxCloudless</Out> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016)</p>
  // Google wants its logo next to the names of its photographers, and other logos at a distance.
  const google = s.logos.filter((l) => /google/i.test(l.text)), others = s.logos.filter((l) => !/google/i.test(l.text))
  return (
    <div className="map-credits map-credits-photos">
      <p>{google.some((l) => l.logo) ? google.map((l) => l.logo && <img key={l.text} src={l.logo} alt="Google Maps" height={18} />) : <span className="google-maps" translate="no">Google Maps</span>}<span translate="no">{s.makers}</span></p>
      <p>{others.map((l) => <Out key={l.text} to={l.link ?? 'https://cesium.com'}>{l.logo ? <img src={l.logo} alt={l.text} height={24} /> : l.text}</Out>)}</p>
    </div>
  )
}

/** The hour of this same date with good light where you are. */
const daylight = (site: LandingSite, time: number) => {
  const start = Math.floor(time / 86_400_000) * 86_400_000
  let best = time, high = -Infinity
  for (let h = 0; h < 24; h += 0.5) { const t = start + h * 3_600_000, fit = -Math.abs(sunAt(site, t).height - 42); if (fit > high) { high = fit; best = t } }
  return best
}

export default function StreetsPanel({ space, onLand, onVisit }: { space: Space; onLand: (site: LandingSite) => void; onVisit: Visit }) {
  useTick(400)
  const stage = useSpace((s) => s.landed?.stage), s = space.streets, touch = matchMedia('(pointer: coarse)').matches
  if (stage === 'going' || !s) return <p role="status" className="text-dust">Flying there…</p>
  const { lat, lon } = s.spotNow, sun = Math.round(sunAt(s.site, space.time).height), close = s.dist < 45, photos = s.kind === 'photos'
  return (
    <>
      <p>Every street on Earth is down here. Go closer to reach it, or type a place in the search box.</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" className="go" disabled={stage === 'up'} onClick={() => space.leave()}>Back to space</button>
        {Math.abs(s.heading) > 0.05 && s.dist < 45_000 && <button type="button" className="quiet" onClick={() => { s.north(); space.zoom(1) }}>Turn north up</button>}
        {sun < 4 && <button type="button" className="quiet" onClick={() => space.goTo(daylight(s.site, space.time))}>See it in daylight</button>}
        {photos && s.dist < 400 && <a className="quiet" href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)}%2C${lon.toFixed(6)}`} target="_blank" rel="noreferrer">Open Street View here</a>}
      </div>
      <p role="status" className="mt-4 text-sm text-dust">
        {touch ? close ? 'Drag to look around, tap a spot to go there, and pinch to go higher.' : 'Drag to move, pinch to go closer or higher, and use two fingers to turn and tilt.'
          : close ? 'Drag to look around, click a spot to go there, and scroll to go higher. The W, A, S and D keys walk.' : 'Drag to move and scroll to go closer or higher. Drag with the right mouse button, or hold Shift, to turn and tilt.'}
      </p>
      <dl className="facts mt-5 tabular-nums">
        <dt>Your height</dt><dd>{tall(s.above)}</dd>
        <dt>Place</dt><dd>{Math.abs(lat).toFixed(4)}° {lat < 0 ? 'south' : 'north'}, {Math.abs(lon).toFixed(4)}° {lon < 0 ? 'west' : 'east'}</dd>
        <dt>The Sun</dt><dd>{sun > 0 ? `${sun}° above the horizon` : 'Below the horizon'}</dd>
      </dl>
      {s.noPhotos && <p role="status" className="mt-4 text-dust">Google's photographed Earth did not load, or this month's free share is used up. This is an open map instead.</p>}
      {s.noStreets && <p role="alert" className="mt-4">The street map did not answer. The ground is still here. Reload the page to try again.</p>}
      <Heading>Go somewhere else</Heading>
      <Starts onVisit={onVisit} />
      <Heading>What is real here</Heading>
      {photos
        ? <p className="text-[0.95rem]">Google photographed all of this from the air and turned it into 3D, so buildings and trees look a little melted from close by. Where they have no 3D buildings yet, the ground is flat. The light follows the real Sun, and at night the photos are dimmed.</p>
        : <p className="text-[0.95rem]">Streets, building outlines and hills are real. Many buildings have a measured height, and the others get a guess. Their colours and windows are made up, and so is the width of each road. The picture of the ground was taken by satellite in 2016.</p>}
      <p className="mt-2 text-sm text-dust">
        {photos ? <>The Earth in view is Google Maps, by way of Cesium.</> : <>Streets and buildings: <Osm />. Heights: <Out to="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</Out> by Mapzen, from <Out to="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">USGS, NOAA and others</Out>.</>}
        {' '}Place search: <Out to="https://photon.komoot.io">Photon</Out>, with OpenStreetMap data.
      </p>
      <Heading>Stand somewhere NASA measured up close</Heading>
      <ul>{LANDINGS.filter((l) => l.body === 'earth').map((l) => <li key={l.id}><button type="button" className="quiet" onClick={() => onLand(l)}>{l.name}</button></li>)}</ul>
    </>
  )
}
