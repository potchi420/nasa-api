import type { Asteroid, EarthEvent } from '../../shared/types'
import { daysBetween, formatDay, today } from '../../shared/dates'
import { SATELLITES } from '../../shared/satellites'
import { BODIES, BODY, SITES } from '../space/bodies'
import { birthdayStar, LY, type Birthday, type Star } from '../space/stars'
import { type Pin } from '../space/store'
import type { Space } from '../space/engine'
import { spotAt } from '../space/volume'
import { lastedText, vast } from '../space/deep'
import { on, ready, type Cosmic, type DayData, type Exoplanet, type Flight, type Spacewalk } from './data'
import { MILESTONES } from './milestones'
import { dayFacts } from './sky'

/** One thing that happened that day, and where in space to look at it. */
export interface Moment {
  id: string
  title: string
  text: string
  /** Bigger comes first. */
  rank: number
  focus: string
  lat?: number
  lon?: number
  distance?: number
  /** Or how much space around it to fit in view, in km. */
  radius?: number
  /** Moment in time to show, ms. */
  at?: number
  image?: { url: string; alt: string; page?: string }
  source: string
  /** Somewhere to go on to from here. */
  onward?: { label: string; focus: string }
}

const number = (n: number, digits = 0) => n.toLocaleString('en', { maximumFractionDigits: digits })
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)
const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`
/** For the start of a title: One, Two, up to Nine, and then digits. */
const counted = (n: number, one: string, many: string) => `${['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? number(n)} ${n === 1 ? one : many}`

/** Around midday at that longitude, so the place is in daylight. */
export const daylightAt = (day: string, lon: number) => Date.parse(`${day}T00:00:00Z`) + ((((12 - lon / 15) % 24) + 24) % 24) * 3_600_000

const EVENT_RANK: Record<string, number> = { Volcanoes: 56, 'Severe Storms': 54, Earthquakes: 52, Floods: 48, Wildfires: 40, 'Dust and Haze': 38, 'Sea and Lake Ice': 20 }
const EVENT_NOUN: Record<string, [string, string]> = {
  Volcanoes: ['volcano was active', 'volcanoes were active'], 'Severe Storms': ['big storm was turning', 'big storms were turning'],
  Wildfires: ['large wildfire was burning', 'large wildfires were burning'], Floods: ['flood was on record', 'floods were on record'],
  'Sea and Lake Ice': ['giant iceberg was being tracked', 'giant icebergs were being tracked'], 'Dust and Haze': ['dust storm was blowing', 'dust storms were blowing'],
}

export function eventPins(events: EarthEvent[]): Pin[] {
  return events.map((e, i) => ({
    id: `event-${i}`, body: 'earth', lat: e.lat, lon: e.lon, kind: 'event', label: e.title.replace(/,.*$/, '').slice(0, 28), title: e.title,
    text: `${e.kind}. Position recorded ${formatDay(e.time.slice(0, 10))}.`, link: e.link,
  }))
}

/** Places to click inside a galaxy or nebula. */
export function spotPins(space: Space, id: string): Pin[] {
  const shape = space.deepInfo(id)?.shape
  return (shape?.spots ?? []).map((s) => ({ id: `spot-${s[0]}`, body: id, lat: 0, lon: 0, kind: 'spot', label: s[0], title: s[0], text: s[3], spot: spotAt(shape!, s), look: s[4] ?? undefined, day: s[5] ?? undefined }))
}

function flyby(a: Asteroid): Moment {
  const close = a.missLunar < 1
  return {
    id: 'flyby', rank: close ? 72 : a.missLunar < 5 ? 47 : 26, focus: `flyby:${a.name}`, at: a.time, source: 'NASA NeoWs',
    title: close ? 'An asteroid passed closer than the Moon' : `Asteroid ${a.name} went by`,
    text: `${close ? `${a.name}, a` : 'A'} rock ${a.diameterMinM} to ${a.diameterMaxM} metres wide missed Earth by ${number(a.missKm)} km, or ${a.missLunar} times the distance to the Moon. It was moving at ${a.speedKms} km a second.`,
  }
}

interface Extra { flights: Flight[]; spacewalks: Spacewalk[]; planets: Exoplanet[]; stars: Star[]; cosmic?: Cosmic }

const monthOf = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const span = (years: number) => (years < 1 / 12 ? plural(Math.max(1, Math.round(years * 365.25)), 'day') : years < 1.5 ? plural(Math.round(years * 12), 'month') : `${number(years, 1)} years`)

function starMoment(found: Birthday, planets: Exoplanet[]): Moment {
  if (found.kind === 'early') return {
    id: 'star', rank: 33, focus: 'sun', radius: found.next.ly * LY, source: "ESA's Gaia mission", onward: { label: `Fly to ${found.next.name}`, focus: found.next.id },
    title: "This day's light hasn't reached a star yet",
    text: `${found.years < 0.003 ? 'It is only just setting out.' : `It has been travelling for ${span(found.years)}.`} The first star it gets to is ${found.next.name}, ${number(found.next.ly, 2)} light-years away, in ${monthOf(found.reaches)}.`,
  }
  const { star, years, off, left } = found
  const loose = star.err > 0.4 ? ` Its distance is known to within about ${number(star.err, 1)} light-years, so the match is approximate.` : ''
  const when = Math.abs(off) < 0.12 ? `in ${monthOf(left)}, almost exactly then` : `in ${monthOf(left)}, about ${span(Math.abs(off))} ${off > 0 ? 'later' : 'earlier'}`
  const world = planets.filter((p) => p.star === (star.alias ?? star.name)).length
  return {
    id: 'star', rank: 62, focus: 'sun', radius: Math.max(years, star.ly) * LY, onward: { label: `Fly to ${star.name}`, focus: star.id }, source: star.by === 'the Exoplanet Archive' ? "NASA's Exoplanet Archive" : `ESA's ${star.by} mission`,
    title: `The star of this day is ${star.name}`,
    text: `It is ${number(star.ly, 1)} light-years away. The light reaching Earth from it now set out ${when}. ${star.mag <= 6 ? 'You can see it by eye on a dark night.' : 'You need a telescope to see it.'}${world ? ` It has ${plural(world, 'known planet')}.` : ''}${loose}`,
  }
}

function cosmicMoments(day: string, cosmic: Cosmic): Moment[] {
  const out: Moment[] = [], bursts = cosmic.bursts.filter(on(day)), waves = cosmic.waves.filter(on(day))
  if (bursts.length) {
    const i = bursts.reduce((best, b, k) => ((b[4] ?? 0) > (bursts[best][4] ?? 0) ? k : best), 0), [time, , , lasted, energy, by] = bursts[i], fierce = (energy ?? 0) > 1000
    out.push({
      id: 'burst', rank: fierce ? 73 : 43, focus: `deep-burst-${i}`, source: `NASA's ${by} telescope`, title: fierce ? 'One of the brightest flashes on record hit Earth' : 'A flash from a dying star hit Earth',
      text: `At ${new Date(time * 1000).toISOString().slice(11, 16)} UTC a burst of gamma rays reached Earth${lasted ? ` and lasted ${lastedText(lasted)}` : ''}. ${(lasted ?? 9) < 2 ? 'Flashes this short usually mean two dead stars collided.' : 'Long flashes like this usually mean a huge star collapsed.'}${bursts.length > 1 ? ` It was one of ${bursts.length} that day.` : ''}`,
    })
  }
  if (waves.length) {
    const [name, time, ly, loose, a, b, left] = [...waves].sort((x, y) => y[4] + y[5] - x[4] - x[5])[0], lost = left ? a + b - left : 0
    const pair = a < 3 ? 'Two neutron stars' : b < 3 ? 'A black hole and a neutron star' : 'Two black holes'
    out.push({
      id: 'wave', rank: 74, focus: 'deep-milky-way', radius: Math.min(ly, 1e9) * LY, source: 'LIGO, Virgo and KAGRA', title: `${pair} collided and shook space`,
      text: `At ${new Date(time * 1000).toISOString().slice(11, 16)} UTC the ripples passed through Earth. The two weighed about ${number(a, a < 10 ? 1 : 0)} and ${number(b, b < 10 ? 1 : 0)} times as much as the Sun${lost > 0.5 ? `, and about ${number(lost, 1)} Suns' worth of that turned into waves` : ''}. It happened roughly ${vast(ly)} light-years away${loose > ly * 0.3 ? ', give or take a lot' : ''}${ly > 1e9 ? ', beyond the edge of this map' : ', somewhere out among these galaxies'}. Its name is ${name}.${waves.length > 1 ? ` It was one of ${waves.length} that day.` : ''}`,
    })
  }
  return out
}

/** Flights that ended badly. An empty one is already told by a milestone. */
const LOST: Record<string, { title: string; text: string }> = {
  'Soyuz 1': { title: 'Vladimir Komarov dies on Soyuz 1', text: 'His parachute failed after a day of problems in orbit. Nobody had died on a spaceflight before.' },
  'Soyuz 11': { title: 'The crew of Soyuz 11 dies on the way home', text: 'Georgy Dobrovolsky, Vladislav Volkov and Viktor Patsayev had lived on the first space station for 23 days. A valve opened too early and let their air out.' },
  'STS-51-L': { title: '', text: '' }, 'STS-107': { title: '', text: '' },
}

export function buildMoments(day: string, data: DayData, { flights, spacewalks, planets, stars, cosmic }: Extra, now = today(), at?: number): Moment[] {
  const out: Moment[] = []
  const past = day <= now
  for (const m of MILESTONES) if (m.day === day)
    out.push({ id: `milestone-${m.title}`, title: m.title, text: m.text, rank: 100, focus: m.focus, lat: m.lat, lon: m.lon, at: m.lon === undefined ? undefined : daylightAt(day, m.lon), source: 'Space history' })

  const known = out.length > 0
  for (const body of BODIES) if (body.launched === day && !known)
    out.push({ id: `launch-${body.id}`, title: `${body.name} was launched`, text: body.about, rank: 92, focus: 'earth', source: 'Space history' })

  for (const f of flights) {
    const lost = LOST[f.t]
    // The day of an accident has its own headline.
    if (lost && f.e === day) { if (lost.title) out.push({ id: `lost-${f.t}`, ...lost, rank: 95, focus: 'earth', source: 'Space history' }); continue }
    if (f.d === day) out.push({ id: `lift-${f.t}`, title: `${f.t} lifted off`, text: `On its crew list: ${list(f.c)}.`, rank: known ? 60 : 82, focus: 'earth', source: 'Wikidata' })
    else if (f.e === day) out.push({ id: `down-${f.t}`, title: `${f.t} came home`, text: `The flight lasted ${plural(daysBetween(f.d, day), 'day')}. On its crew list: ${list(f.c)}.`, rank: 60, focus: 'earth', source: 'Wikidata' })
  }
  // Moon walkers opened the hatch once more to throw out what they no longer needed. Keep the long one.
  const walks = new Map<string, Spacewalk>()
  for (const w of spacewalks) if (w.d === day && !((walks.get(w.t)?.h ?? '') > w.h)) walks.set(w.t, w)
  if (!out.some((m) => /spacewalk/i.test(m.title))) for (const w of walks.values()) {
    const people = w.t.split(/,\s*/), site = /transearth/i.test(w.s ?? '') ? undefined : SITES.find((s) => s.name === w.v && s.body === 'moon')
    const long = w.h && w.h !== '0:00' ? w.h.replace(/^0:0?/, '').replace(':', ' h ') + ' min' : ''
    out.push({
      id: `walk-${w.t}`, rank: 66, focus: site ? 'moon' : 'earth', lat: site?.lat, lon: site?.lon, source: 'NASA spacewalk record',
      title: site ? (people.length > 1 ? 'Two people walked on the Moon' : 'Someone looked out over the Moon') : `${['Someone was', 'Two people were', 'Three people were'][people.length - 1] ?? 'People were'} outside`,
      text: site ? `${list(people)} of ${w.v} ${people.length > 1 ? 'were' : 'was'} outside${long ? ` for ${long}` : ''}.` : `${list(people)} went on a spacewalk${long ? ` that lasted ${long}` : ''} from ${w.v}.`,
    })
  }

  const up = flights.filter((f) => f.d < day && f.e && f.e > day)
  if (up.length) {
    const people = [...new Set(up.flatMap((f) => f.c))]
    // Until the first crew moved into the ISS, a Soyuz went to Mir.
    const station = SATELLITES.find((s) => s.id === (day >= '2000-11-02' ? 'iss' : up.some((f) => f.t.startsWith('Soyuz')) ? 'mir' : '') && s.from <= day && s.to >= day)?.id
    out.push({ id: 'crew', title: `${people.length === 1 ? 'One person was' : `At least ${people.length} people were`} in space`, text: `${list(people.slice(0, 12))}${people.length > 12 ? ' and others' : ''}, on ${list(up.map((f) => f.t))}.`, rank: 44, focus: station ?? 'earth', source: 'Wikidata' })
  }

  const pioneer = day < '1959' && SATELLITES.find((s) => s.from <= day && s.to >= day)
  if (pioneer) out.push({ id: 'satellite', title: `${pioneer.name} was circling Earth`, text: pioneer.about, rank: 58, focus: pioneer.id, source: 'NASA SSCWeb' })

  const { fireball, asteroids, events, sun, mars, epic, picture, discoveries } = data
  if (fireball.status === 'exact') {
    const f = fireball.data
    out.push({
      id: 'fireball', rank: f.energyKt > 10 ? 90 : f.energyKt > 1 ? 68 : 50, focus: 'earth', lat: f.lat, lon: f.lon, at: Date.parse(f.time), source: 'JPL fireball record',
      title: 'A fireball exploded in the sky', text: `Sensors caught a space rock burning up${f.altitudeKm ? ` ${number(f.altitudeKm)} km above the ground` : ''} with the energy of ${number(f.energyKt * 1000)} tonnes of TNT.`,
    })
  }
  if (ready(asteroids) && asteroids.data[0]) out.push(flyby(asteroids.data[0]))
  if (ready(events)) {
    const kinds = new Map<string, EarthEvent[]>()
    for (const e of events.data) kinds.set(e.kind, [...(kinds.get(e.kind) ?? []), e])
    for (const [kind, all] of kinds) {
      const noun = EVENT_NOUN[kind] ?? ['event was on record', 'events were on record']
      const names = all.slice(0, 4).map((e) => e.title.replace(/,.*$/, ''))
      out.push({
        id: `event-${kind}`, title: counted(all.length, noun[0], noun[1]), text: `${list(names)}${all.length > 4 ? ` and ${all.length - 4} more` : ''}.`,
        rank: EVENT_RANK[kind] ?? 30, focus: 'earth', lat: all[0].lat, lon: all[0].lon, at: daylightAt(day, all[0].lon), source: 'NASA EONET',
      })
    }
  }
  if (ready(sun)) {
    const { flares, storms, eruptions } = sun.data
    const best = flares.map((f) => f.classType).sort((a, b) => 'ABCMX'.indexOf(b[0]) - 'ABCMX'.indexOf(a[0]) || Number(b.slice(1)) - Number(a.slice(1)))[0]
    const kp = Math.max(0, ...storms.map((s) => s.maxKp))
    if (kp) out.push({ id: 'storm', title: kp >= 8 ? 'A severe solar storm hit Earth' : 'A solar storm hit Earth', text: `It reached ${number(kp, 1)} on a scale that stops at 9.${kp >= 7 ? ' Northern lights were seen much farther south than usual.' : ''}`, rank: kp >= 8 ? 80 : 49, focus: 'sun', source: 'NASA DONKI' })
    if (best) out.push({ id: 'flare', title: best[0] === 'X' ? 'The Sun let off one of its biggest flares' : 'The Sun was flaring', text: `${plural(flares.length, 'flare')} went off. The strongest was class ${best}${best[0] === 'X' ? ', the top class' : ''}.`, rank: best[0] === 'X' ? 76 : best[0] === 'M' ? 46 : 28, focus: 'sun', source: 'NASA DONKI' })
    else if (eruptions.count) out.push({ id: 'eruption', title: 'The Sun threw off gas', text: `${plural(eruptions.count, 'cloud')} of hot gas left the Sun${eruptions.fastestKms ? `, the fastest at ${number(eruptions.fastestKms)} km a second` : ''}.`, rank: 27, focus: 'sun', source: 'NASA DONKI' })
  }
  if (ready(mars)) {
    const p = mars.data[Math.floor(mars.data.length / 2)]
    const rovers = [...new Set(mars.data.map((x) => x.rover))]
    out.push({ id: 'mars', title: `${list(rovers)} ${rovers.length > 1 ? 'were' : 'was'} taking photos on Mars`, text: `This is one of the frames ${p.rover} sent home from its day ${number(p.sol)} on the planet.`, rank: 48, focus: 'mars', image: { url: p.url, alt: `Raw photo from ${p.rover} on Mars` }, source: 'NASA Mars raw images' })
  }
  if (ready(epic)) {
    const p = epic.data[Math.floor(epic.data.length / 2)]
    out.push({ id: 'epic', title: 'Earth had its picture taken', text: 'A camera 1.5 million km away caught the whole sunlit side in one frame.', rank: 36, focus: 'earth', lat: p.lat, lon: p.lon, at: Date.parse(p.time), image: { url: p.url, alt: 'The whole Earth, photographed from deep space' }, source: 'NASA EPIC' })
  }
  if (ready(discoveries)) {
    const { total, list: found } = discoveries.data
    out.push({ id: 'found', title: `${plural(total, 'asteroid')} first seen this day`, text: `Later named ${list(found.slice(0, 3).map((d) => d.name.replace(/^\((.*)\)$/, '$1')))}${total > 3 ? ' and others' : ''}. ${total === 1 ? 'It shares' : 'They share'} this date with you.`, rank: 37, focus: 'sun', distance: 9e8, source: 'JPL Small-Body Database' })
  }
  if (ready(picture)) out.push({
    id: 'picture', title: picture.status === 'exact' ? `NASA's picture of the day: ${picture.data.title}` : `The same date in ${picture.day.slice(0, 4)}: ${picture.data.title}`,
    text: picture.data.explanation.length > 340 ? `${picture.data.explanation.slice(0, 340).replace(/\s+\S*$/, '')}…` : picture.data.explanation,
    rank: picture.status === 'exact' ? 45 : 18, focus: 'sun', distance: 4e9, image: picture.data.imageUrl ? { url: picture.data.imageUrl, alt: picture.data.title, page: picture.data.pageUrl } : undefined, source: 'Astronomy Picture of the Day',
  })

  const facts = dayFacts(day)
  out.push({ id: 'moon', title: `The Moon was ${/moon$/.test(facts.moon) ? (facts.moon === 'full moon' ? 'full' : 'new') : `a ${facts.moon}`.replace(/^a (first|last)/, 'at $1')}`, text: `${facts.moonLit}% of the side facing us was lit.`, rank: 34, focus: 'moon', source: 'Calculated' })
  out.push({ id: 'near', title: `${facts.nearest} was the closest planet`, text: `It was ${number(facts.nearestMillionKm)} million km away. Its light took ${number(facts.lightMinutes, 1)} minutes to reach Earth.${facts.visible.length ? ` ${list(facts.visible)} could be seen without a telescope.` : ''}`, rank: 25, focus: facts.nearest.toLowerCase(), source: 'Calculated' })
  const voyager = BODY.get('voyager-1')!
  if (day > '1977-09-20' && !out.some((m) => m.focus === 'voyager-1')) out.push({ id: 'voyager', title: 'Voyager 1 was on its way out', text: `It had been flying for ${number(daysBetween(voyager.launched!, day))} days. This is where it was.`, rank: 32, focus: 'voyager-1', source: 'JPL Horizons' })

  if (cosmic) out.push(...cosmicMoments(day, cosmic))

  const found = past ? birthdayStar(day, at ?? Date.parse(`${now}T12:00:00Z`), stars) : null
  if (found) out.push(starMoment(found, planets))
  const same = MILESTONES.filter((m) => m.day.slice(5) === day.slice(5) && m.day !== day)
  if (same.length) out.push({ id: 'also', title: `Same date, other year: ${same[0].title}`, text: `${same[0].day.slice(0, 4)}. ${same[0].text}`, rank: 39, focus: same[0].focus, source: 'Space history' })
  // Things that need the future tense read wrong in the past one, so keep only what still makes sense.
  const usable = past ? out : out.filter((m) => m.id.startsWith('milestone') || m.id === 'also')
  return usable.sort((a, b) => b.rank - a.rank)
}

/** The tour: the biggest things first and the star of the day at the end, without sending you back and forth to the same place. */
export function tourOf(moments: Moment[], length = 9): Moment[] {
  const star = moments.find((m) => m.id === 'star'), room = star ? length - 1 : length
  const pool = moments.filter((m) => m !== star).slice(0, room + 3), stops: Moment[] = []
  while (pool.length && stops.length < room) {
    const last = stops.at(-1)?.focus
    const next = stops.length ? pool.findIndex((m, i) => i < 3 && m.focus !== last) : 0
    stops.push(...pool.splice(Math.max(0, next), 1))
  }
  return star ? [...stops, star] : stops
}
