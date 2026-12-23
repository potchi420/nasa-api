import { useEffect, useState } from 'react'
import type {
  Asteroid, Discovery, EarthEvent, EpicPhoto, Fireball, Picture, RoverPhoto, SatelliteTrack, SourceResult, SunActivity,
} from '../../shared/types'
import { today } from '../../shared/dates'

export interface Sources {
  picture: Picture
  asteroids: Asteroid[]
  fireball: Fireball
  sun: SunActivity
  events: EarthEvent[]
  mars: RoverPhoto[]
  epic: EpicPhoto[]
  satellites: SatelliteTrack[]
  discoveries: { total: number; list: Discovery[] }
}
export type Slot<T> = SourceResult<T> | { status: 'loading' } | { status: 'failed'; reason: string }
export type DayData = { [K in keyof Sources]: Slot<Sources[K]> }
const NAMES: (keyof Sources)[] = ['picture', 'asteroids', 'fireball', 'sun', 'events', 'mars', 'epic', 'satellites', 'discoveries']

export interface Flight { t: string; d: string; e: string | null; c: string[] }
export interface Spacewalk { t: string; d: string; v: string; h: string; s: string }
/** A gamma-ray burst: when (s), ra, dec, seconds it lasted, energy received (1e-7 erg/cm2), which telescope. */
export type Burst = [time: number, ra: number, dec: number, lasted: number | null, energy: number | null, by: 'Fermi' | 'Compton']
/** Two dead stars colliding: name, when (s), light-years, uncertainty, and masses in Suns before and after. */
export type Wave = [name: string, time: number, ly: number, loose: number, first: number, second: number, left: number | null]
export interface Cosmic { bursts: Burst[]; waves: Wave[] }
let cosmic: Promise<Cosmic | null> | null = null
export const loadCosmic = () => (cosmic ??= fetch('/data/cosmic.json').then((r) => r.json() as Promise<Cosmic>).catch(() => { cosmic = null; return null }))
/** Did it happen on this day (UTC)? */
export const on = (day: string) => (e: Burst | Wave) => new Date((typeof e[0] === 'number' ? e[0] : (e[1] as number)) * 1000).toISOString().startsWith(day)
export interface Exoplanet { t: string; star: string; ly: number; d: string; r: number | null; p: number | null }

const all = <S,>(slot: S) => Object.fromEntries(NAMES.map((n) => [n, slot]))
export const LOADING = all({ status: 'loading' }) as unknown as DayData
const FUTURE = all({ status: 'none', reason: "This day hasn't happened yet." }) as unknown as DayData

const kept = new Map<string, Promise<Slot<never>>>()
function load(day: string, name: keyof Sources): Promise<Slot<never>> {
  const key = `${day}/${name}`
  let found = kept.get(key)
  if (!found) {
    found = fetch(`/api/day/${key}`)
      .then(async (res) => (res.ok ? res.json() : Promise.reject(new Error((await res.json().catch(() => ({}))).error))))
      .catch((error: Error) => {
        kept.delete(key)
        return { status: 'failed', reason: error.message && !/fetch|JSON/i.test(error.message) ? error.message : 'NASA did not answer. Try again in a moment.' } as const
      })
    kept.set(key, found)
    if (kept.size > 400) kept.delete(kept.keys().next().value!)
  }
  return found
}

/** Everything on record for a day. Each source arrives on its own, so a slow one never holds up the rest. */
export function useDayData(day: string): DayData {
  const [state, setState] = useState<{ day: string; data: DayData }>({ day: '', data: LOADING })
  useEffect(() => {
    if (day > today()) return setState({ day, data: FUTURE })
    setState({ day, data: LOADING })
    let live = true
    // Wait a moment, in case the reader is dragging through dates.
    const timer = setTimeout(() => {
      for (const name of NAMES) void load(day, name).then((slot) => { if (live) setState((s) => ({ day, data: { ...s.data, [name]: slot } })) })
    }, 450)
    return () => { live = false; clearTimeout(timer) }
  }, [day])
  return state.day === day ? state.data : LOADING
}

const files = new Map<string, Promise<unknown>>()
/** Collections that ship with the app. */
export function collection<T>(name: string): Promise<T[]> {
  if (!files.has(name)) files.set(name, fetch(`/data/${name}.json`).then((r) => r.json()).catch(() => { files.delete(name); return [] }))
  return files.get(name) as Promise<T[]>
}
export function useCollection<T>(name: string): T[] | null {
  const [items, setItems] = useState<T[] | null>(null)
  useEffect(() => { let live = true; void collection<T>(name).then((x) => live && setItems(x)); return () => { live = false } }, [name])
  return items
}
export const ready = <T,>(slot: Slot<T>): slot is Extract<SourceResult<T>, { data: T }> => slot.status === 'exact' || slot.status === 'nearby'
