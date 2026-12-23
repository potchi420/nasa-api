import type { Moment } from '../day/moments'
import { BODY } from '../space/bodies'
import type { DeepKind } from '../space/deep'
import { LY } from '../space/stars'
import type { SoundId } from './library'

const GALAXIES = new Set<DeepKind>(['home', 'spiral', 'elliptical', 'galaxy', 'dwarf', 'cloud', 'pair', 'burst'])

/** Which music belongs to where you are. How far out you are counts for more than what you are looking at. */
export function musicFor(focus: string, distance: number, deep?: DeepKind): SoundId {
  const away = distance / LY
  if (away > 3e7) return 'ultra-deep'
  if (away > 3e4 || (deep && GALAXIES.has(deep))) return 'ocean'
  if (deep || away > 0.3 || /^(star|exo)-/.test(focus)) return 'millions'
  const body = BODY.get(focus), home = body?.kind === 'moon' ? body.parent! : focus
  if (focus === 'moon') return 'spaces'
  if (home === 'mars') return 'dust'
  if (home === 'sun' || home === 'mercury' || home === 'venus') return 'red-giant'
  if (['jupiter', 'saturn', 'uranus', 'neptune'].includes(home)) return 'rings'
  if (home === 'pluto' || ['craft', 'dwarf', 'asteroid', 'comet'].includes(body?.kind ?? '')) return 'heliopause'
  return 'blue-dot'
}

interface Place { ids: SoundId[]; /** Heard in full up to here, and not at all past there, in radii from the middle. */ near: number; far: number; from?: string }
const deepPlace = (id: SoundId): Place => ({ ids: [id], near: 5, far: 11 })
const PLACES: Record<string, Place> = {
  sun: { ids: ['sun'], near: 5, far: 16 },
  earth: { ids: ['chorus', 'whistlers'], near: 7, far: 26 },
  // Sound needs air, so the wind only comes up as you get down to it.
  mars: { ids: ['mars-wind'], near: 1.15, far: 1.9 },
  jupiter: { ids: ['jupiter'], near: 7, far: 26 },
  ganymede: { ids: ['ganymede'], near: 7, far: 22 },
  saturn: { ids: ['saturn'], near: 8, far: 26 },
  uranus: { ids: ['uranus'], near: 7, far: 20 },
  // This is what it met out there, so not before it got there.
  'voyager-1': { ids: ['interstellar'], near: Infinity, far: Infinity, from: '2012-10-01' },
  'deep-milky-way': { ids: ['milky-way'], near: 4.5, far: 6.5 },
  'deep-m42': deepPlace('orion'), 'deep-cosmic-cliffs': deepPlace('carina'), 'deep-m82': deepPlace('m82'), 'deep-m16': deepPlace('m16'), 'deep-m1': deepPlace('crab'),
  'deep-m51': deepPlace('m51'), 'deep-m104': deepPlace('m104'), 'deep-m87': deepPlace('m87'), 'deep-m74': deepPlace('m74'), 'deep-cassiopeia-a': deepPlace('cas-a'),
  'deep-centaurus-a': deepPlace('cen-a'), 'deep-tarantula': deepPlace('tarantula'), 'deep-stephans-quintet': deepPlace('stephan'), 'deep-southern-ring': deepPlace('southern-ring'),
}

/** What can be heard at a place, and how loud it is from this far, from 0 to 1. */
export function heardAt(focus: string, radii: number, day: string): { ids: SoundId[]; level: number } | null {
  const place = PLACES[focus]
  if (!place || (place.from && day < place.from)) return null
  const level = place.near === Infinity ? 1 : Math.min(1, Math.max(0, (place.far - radii) / (place.far - place.near)))
  return { ids: place.ids, level: level * level * (3 - 2 * level) }
}
/** The recording to offer on a place's own page. */
export const recordingOf = (focus: string, day: string): SoundId | null => { const p = PLACES[focus]; return p && !(p.from && day < p.from) ? p.ids[0] : null }

/** Days that made history, by the start of their headline. */
const MADE_HISTORY: [day: string, title: string, ids: SoundId[]][] = [
  ['1957-10-04', 'Sputnik', ['sputnik']],
  ['1961-04-12', 'Yuri', ['soyuz']],
  ['1962-02-20', 'John Glenn', ['godspeed', 'zero-g']],
  ['1962-09-12', '"We choose', ['kennedy']],
  ['1963-06-16', 'Valentina', ['soyuz']],
  ['1969-07-16', 'Apollo 11', ['apollo-11-liftoff']],
  ['1969-07-20', 'People land', ['eagle']],
  ['1969-07-21', 'The first steps', ['one-small-step']],
  ['1970-04-14', '"Houston', ['problem']],
  ['1973-05-14', 'Skylab', ['saturn-v']],
  ['1979-03-05', 'Voyager 1', ['jupiter']],
  ['1981-04-12', 'The first Space Shuttle', ['sts-1']],
  ['1983-06-18', 'Sally', ['shuttle']],
  ['1984-02-07', 'The first spacewalk without', ['mccandless']],
  ['1990-04-24', 'Hubble', ['shuttle']],
  ['1995-04-01', 'The Pillars', ['m16']],
  ['2003-10-28', 'The Halloween', ['burst']],
  ['2004-07-01', 'Cassini', ['saturn']],
  ['2011-07-21', 'The last shuttle', ['booms']],
  ['2012-08-25', 'Voyager 1', ['interstellar']],
  ['2015-09-14', 'The first gravitational', ['gw150914']],
  ['2017-09-15', "Cassini's", ['saturn']],
  ['2019-04-10', 'The first picture', ['m87']],
  ['2020-05-30', 'A private', ['falcon-9']],
  ['2021-02-18', 'Perseverance', ['mars-wind']],
  ['2021-04-19', 'The first flight', ['ingenuity']],
  ['2022-05-12', 'Our own', ['milky-way']],
  ['2022-07-12', "Webb's", ['carina']],
  ['2026-04-01', 'People head', ['artemis-ii']],
]
/** People died on these flights, so they stay silent. */
const SILENT = new Set(['Soyuz 1', 'Soyuz 11', 'STS-51-L', 'STS-107'])
const ROCKETS: [RegExp, SoundId][] = [
  [/^Apollo 11$/, 'apollo-11-liftoff'], [/^Apollo 7$|^Skylab|^CSM/, 'saturn-ib'], [/^Apollo/, 'saturn-v'], [/^Gemini/, 'titan-ii'], [/^STS-1$/, 'sts-1'], [/^STS/, 'shuttle'],
  [/^(Soyuz|Vostok|Voskhod)/, 'soyuz'], [/^(SpaceX|Crew Dragon|Axiom|Inspiration|Polaris|Fram)/, 'falcon-9'], [/^Artemis II$/, 'artemis-ii'],
]
const WAVES: Record<string, SoundId> = { '2015-09-14': 'gw150914', '2015-10-12': 'lvt151012', '2015-12-26': 'gw151226', '2017-01-04': 'gw170104' }

/** What something that happened sounded like, if anyone recorded it. Where nobody did, there is nothing. */
export function soundsOf(m: Pick<Moment, 'id' | 'title'> & { text?: string }, day: string): SoundId[] {
  if (m.id.startsWith('milestone')) return MADE_HISTORY.find((h) => h[0] === day && m.title.startsWith(h[1]))?.[2] ?? []
  if (m.id.startsWith('lift-')) { const name = m.id.slice(5), rocket = SILENT.has(name) ? undefined : ROCKETS.find((r) => r[0].test(name)); return rocket ? [rocket[1]] : [] }
  if (m.id.startsWith('down-STS') && !SILENT.has(m.id.slice(5))) return ['booms']
  if (m.id.startsWith('walk-')) return day === '1965-06-03' ? ['ed-white'] : m.title.includes('Moon') && day.startsWith('1969-07') ? ['one-small-step', 'peace'] : []
  if (m.id === 'wave') return WAVES[day] ? [WAVES[day]] : []
  if (m.id === 'flare') return /class [MX]/.test(m.text ?? '') ? ['burst'] : []
  if (m.id === 'storm') return ['chorus']
  if (m.id === 'mars') return m.title.includes('Perseverance') ? ['rover'] : []
  return []
}
