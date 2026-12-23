import type { Source } from './gaps'
import type { Light } from './volume'
import { useSyncExternalStore } from 'react'
import { noon, today } from '../../shared/dates'

export interface Pin {
  id: string
  body: string
  lat: number
  lon: number
  label: string
  kind: 'event' | 'fireball' | 'site' | 'place' | 'spot' | 'here'
  title: string
  text: string
  link?: string
  /** For things without a globe: where in the cloud it is, its radius being 1. */
  spot?: [number, number, number]
  look?: string
  /** The day it was seen, to travel to. */
  day?: string
}

/** What the interface needs to know about the world. The engine writes it; React reads it. */
export interface SpaceState {
  day: string
  focus: string
  /** km from the centre of the focused object. */
  distance: number
  playing: boolean
  rate: number
  ready: boolean
  failed: boolean
  overlay: string
  sunView: string
  labels: boolean
  orbits: boolean
  pin: Pin | null
  nearby: string[]
  /** No satellite photo exists for this day, so the globe wears another day's clouds. */
  borrowClouds: boolean
  /** The satellite picture on the globe: which NASA layer and which day. */
  /** Kind of light the galaxy in view is shown in. */
  light: Light
  earthPhoto: { layer: string; day: string; spares: Source[] } | null
}

export const RATES = [
  { label: 'Real time', value: 1 }, { label: '1 min a second', value: 60 }, { label: '1 hour a second', value: 3600 },
  { label: '1 day a second', value: 86_400 }, { label: '1 month a second', value: 2_629_800 }, { label: '1 year a second', value: 31_557_600 },
]
export const FIRST_TIME = Date.UTC(1900, 0, 1)
export const LAST_TIME = Date.UTC(2034, 11, 31, 12)

let state: SpaceState = {
  day: today(), focus: 'earth', distance: 0, playing: true, rate: 1, ready: false, failed: false, overlay: 'none', sunView: 'gold',
  labels: true, orbits: true, light: 'photo', pin: null, nearby: [], earthPhoto: null, borrowClouds: false,
}
const listeners = new Set<() => void>()

export const getState = () => state
export function setState(patch: Partial<SpaceState>) {
  let changed = false
  for (const key in patch) if (!Object.is(patch[key as keyof SpaceState], state[key as keyof SpaceState])) changed = true
  if (!changed) return
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l) }
export const useSpace = <T,>(pick: (s: SpaceState) => T): T => useSyncExternalStore(subscribe, () => pick(state))

export const isPast = (day: string) => day <= today()
/** Noon in UTC on that day, or now if it is today. */
export const momentOf = (day: string) => (day === today() ? Date.now() : noon(day).getTime())
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
