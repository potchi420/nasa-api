import { daysBetween, formatDay, today } from '../../shared/dates'
import type { Moment } from '../day/moments'
import { daylightAt } from '../day/moments'
import { soundsOf } from '../sound/cues'
import { LIBRARY, type SoundId } from '../sound/library'
import { BAR } from '../sound/score'
import { vast } from '../space/deep'
import type { Aim, Drift, Space } from '../space/engine'
import { LY, type Birthday } from '../space/stars'
import { momentOf, reducedMotion, type Pin } from '../space/store'

export interface Caption { title: string; text: string }
export interface Cue { at: number; caption?: Caption | null; go?: (space: Space) => void; pin?: Pin | null; sound?: SoundId[] }
export interface Scene {
  id: string
  /** What the button that jumps to it says. */
  name: string
  /** In ms. */
  lasts: number
  cues: Cue[]
  /** The next scene waits for this, but never for long. */
  until?: () => boolean
}
export interface Reel {
  day: string
  now: number
  /** Asked for again at each scene, because more of the day keeps arriving while the film plays. */
  moments: () => Moment[]
  /** Has every source answered? */
  settled: () => boolean
  /** Is that day's own satellite picture on the globe? */
  photo: () => boolean
  birthday: () => Birthday | null
}
export type Maker = (space: Space) => Scene

const YEAR = 365.2564
const number = (n: number, digits = 0) => n.toLocaleString('en', { maximumFractionDigits: digits })
const monthOf = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const REWIND = 6400
/** The words come up 74% of the way in. For our galaxy that is two bars in, where the whole orchestra comes in. */
const HOME = (2 * BAR * 1000) / 0.74

/** Long enough to read it at an easy pace, and then look up. */
export const reading = ({ title, text }: Caption) => Math.min(9200, Math.max(5400, 2000 + (title.length + text.length) * 42))

/** Seconds to stay for what is heard. People get to finish, but a launch only has to pass by. */
export const hearing = (ids: SoundId[]) => Math.min(20, ids.reduce((all, id) => all + (LIBRARY[id].seconds > 22 && id !== 'apollo-11-liftoff' ? 12.5 : LIBRARY[id].seconds + 0.8), 0))

/** Whole sentences, as many as fit on screen. */
export function brief(text: string, room = 170): string {
  const sentences = text.match(/[^.!?]+(?:[.!?]+(?!\s|$)[^.!?]*)*[.!?]*\s*/g) ?? [text]
  let out = ''
  for (const s of sentences) { if (out && (out + s).trim().length > room) break; out += s }
  out = out.trim()
  return out.length <= room * 1.35 ? out : `${out.slice(0, room).replace(/[\s,;:]+\S*$/, '')}…`
}

/** How far Earth has gone since then. */
export function sinceThen(day: string, now: string): string {
  const days = daysBetween(day, now), laps = Math.floor(days / YEAR)
  if (days < 1) return ''
  return laps ? `Since then it has gone around the Sun ${laps === 1 ? 'once' : laps === 2 ? 'twice' : `${laps} times`}, with everyone on board.`
    : `Since then it has moved ${days < 4 ? number(days * 2.573, 1) : number(days * 2.573)} million km along its path around the Sun.`
}

// Things that make sense to read about, but have nothing of their own to look at out there.
const PANEL_ONLY = new Set(['star', 'picture', 'also', 'found', 'epic'])
/** The biggest thing that happened, and a second one if it is worth the trip. */
export function leads(moments: Moment[]): Moment[] {
  const [first, ...rest] = moments.filter((m) => !PANEL_ONLY.has(m.id))
  const second = rest.find((m) => m.focus !== first.focus && m.rank >= 44)
  return first ? (second ? [first, second] : [first]) : []
}

function shot(id: string, name: string, flight: number, caption: Caption, go: (space: Space) => void, more: { drift?: Drift; orbits?: boolean; pin?: Pin; until?: () => boolean; sounds?: SoundId[] } = {}): Scene {
  const arrive = reducedMotion() ? 450 : flight * 0.74, { sounds = [] } = more
  // A launch swells while you fly in. Words are for when you are there.
  const loud = sounds.some((id) => LIBRARY[id].seconds > 22), at = loud ? Math.min(900, arrive) : arrive + 350
  const lasts = Math.max(arrive + reading(caption), sounds.length ? at + hearing(sounds) * 1000 : 0)
  return {
    id, name, lasts, until: more.until,
    cues: [
      { at: 0, pin: null, go: (space: Space) => { space.arrive(); space.setFilm({ orbits: more.orbits ?? false }); go(space); space.setDrift(more.drift ?? [0.03, 0, -0.008]) } },
      { at: arrive, caption, pin: more.pin },
      ...(sounds.length ? [{ at, sound: sounds }] : []),
    ].sort((a, b) => a.at - b.at),
  }
}

function eventShot(m: Moment, day: string, space: Space): Scene {
  const id = space.exists(m.focus) ? m.focus : 'earth', placed = m.lat !== undefined && m.lon !== undefined && id === m.focus
  const near = placed && !m.distance && !m.radius ? { distance: (space.known(id)?.radiusKm ?? 6371) * 2.7 } : {}
  const aim: Aim = { lat: placed ? m.lat : undefined, lon: placed ? m.lon : undefined, distance: m.distance, radius: m.radius, when: m.at ?? (placed ? daylightAt(day, m.lon!) : undefined), sunlit: true, duration: 4600, ...near }
  return shot(`event-${m.id}`, m.title, 4600, { title: m.title, text: brief(m.text) }, (s) => s.flyTo(id, aim), {
    // A marked place has to stay in the middle.
    drift: placed ? [0.007, 0.001, -0.014] : [0.028, 0.003, -0.01], orbits: true,
    pin: placed ? { id: 'film', body: id, lat: m.lat!, lon: m.lon!, kind: 'here', label: '', title: '', text: '' } : undefined,
    sounds: soundsOf(m, day),
  })
}

const NOTHING: Scene = { id: 'none', name: '', lasts: 0, cues: [] }
/** From the light of that day to the star it matches. */
function starShot(which: 'light' | 'star', space: Space, reel: Reel): Scene {
  const found = reel.birthday()
  if (!found) return NOTHING
  const star = found.kind === 'star' ? found.star : found.next, years = found.years
  const light = (): Caption => {
    if (found.kind === 'early') return years < 0.003 ? { title: 'Today\'s light is just setting out', text: `The first star it will reach is ${star.name}, in ${monthOf(found.reaches)}.` }
      : { title: 'That day\'s light is still on its way', text: `It has been travelling for ${years < 1.5 ? `${Math.max(1, Math.round(years * 12))} month${Math.round(years * 12) > 1 ? 's' : ''}` : `${number(years, 1)} years`} and hasn't reached another star yet.` }
    const passed = space.starsWithin(years)
    return { title: 'That day\'s light is still travelling', text: `It has gone ${number(years, 1)} light-years so far${passed > 1 ? ` and passed ${number(passed)} of the stars on this map` : ''}.` }
  }
  const arrival = (): Caption => {
    if (found.kind === 'early') return { title: star.name, text: `The nearest star after the Sun, ${number(star.ly, 2)} light-years away. The light of ${reel.day === today() ? 'today' : 'your day'} gets here in ${monthOf(found.reaches)}.` }
    const worlds = space.worldsOf(star.id).length
    return { title: star.name, text: `The light we see from it now set out in ${monthOf(found.left)}. That makes it the star of your day.${worlds ? ` It has ${worlds === 1 ? 'a planet' : `${worlds} planets`} we know of.` : ''}` }
  }
  return which === 'light' ? shot('light', 'The light of that day', 7000, light(), (s) => { s.ready(star.id); s.ready('deep-milky-way'); s.flyTo('sun', { radius: Math.max(years, star.ly) * LY, direction: s.viewOf(star.id), duration: 7000 }) }, { drift: [0.055, 0.012, 0.012], orbits: true })
    : shot('star', star.name, 6200, arrival(), (s) => s.flyTo(star.id, { duration: 6200 }), { drift: [-0.035, 0.004, -0.012] })
}

/** Galaxies worth flying past on the way out, and how to move around them. Which one depends on the date, so two films differ. */
const ON_THE_WAY: [id: string, text: string, drift: Drift][] = [
  ['deep-m104', 'Around its bright middle lies a ring of dust, wider than our whole galaxy.', [0.012, -0.004, -0.016]],
  ['deep-m51', 'It is pulling at a smaller galaxy that passes behind it, and the pull goes both ways.', [0.06, 0.012, -0.012]],
]
/** Where the Sun is in the picture of our galaxy, half that galaxy's width being 1. */
const HERE = -26_670 / 52_500

/** The whole film. Each scene is written when it starts, with whatever is known by then. */
export function scenesOf(reel: Reel): Maker[] {
  const { day, now } = reel, isToday = day === today(), [next, about, drift] = ON_THE_WAY[Number(day.slice(-2)) % ON_THE_WAY.length], out: Maker[] = []
  if (!isToday) out.push(() => ({
    id: 'back', name: `Back to ${formatDay(day)}`, lasts: reducedMotion() ? 2600 : REWIND + 1500,
    cues: [{ at: 0, caption: null, pin: null, go: (space) => {
      space.setFilm({ orbits: true })
      space.setDrift([0.05, 0, 0])
      space.flyTo('sun', { radius: 2.5e8, direction: [0.45, 0.62, 0.9], duration: 5200 })
      // Always from now, also when the film is played again.
      space.scrub(now)
      space.goTo(momentOf(day), undefined, REWIND)
    } }],
  }))
  out.push(() => {
    const real = reel.photo() ? `These are its real clouds, photographed ${isToday ? 'today' : 'that day'}. ` : ''
    return shot('earth', isToday ? 'Earth right now' : 'Earth on your day', 4400, { title: isToday ? 'Earth, right now' : 'Earth on your day', text: `${real}${sinceThen(day, today())}` || 'Everyone you know is on it.' }, (s) => { for (const m of leads(reel.moments())) s.ready(m.focus); s.flyTo('earth', { duration: 4400 }) }, { drift: [0.045, 0, -0.004], orbits: true, until: reel.settled })
  })
  // The list can still change until the scene begins, so both ask for it again.
  for (const i of [0, 1]) out.push((space) => {
    const m = leads(reel.moments())[i]
    return m ? eventShot(m, day, space) : NOTHING
  })
  out.push(
    (space) => starShot('light', space, reel),
    (space) => starShot('star', space, reel),
    () => shot('home', 'The Milky Way', HOME, { title: 'The Milky Way', text: 'Every star you can see by eye is in here. So is everyone who ever lived.' }, (s) => { s.ready(next); s.flyTo('deep-milky-way', { duration: HOME }) }, {
      drift: [0.05, -0.006, 0], pin: { id: 'film', body: 'deep-milky-way', lat: 0, lon: 0, kind: 'spot', label: 'You are here', title: '', text: '', spot: [0, HERE, 0] },
    }),
    (space) => {
      const d = space.deepInfo(next)
      return d ? shot('galaxy', d.name, 6000, { title: d.name, text: `${about} The light we see from it is ${vast(d.ly)} years old.` }, (s) => s.flyTo(next, { duration: 6000 }), { drift }) : NOTHING
    },
    (space) => shot('far', 'Every dot is a galaxy', 7600, { title: 'Every dot is a galaxy', text: `There are ${number(space.galaxyCount || 43_423)} on this map, all real. The light from some of them is older than the first animals.` }, (s) => s.flyTo('deep-milky-way', { radius: 4.5e8 * LY, duration: 7600 }), { drift: [0.035, 0.004, 0.012] }),
  )
  return out
}
