/** `exact`: data for the day asked for. `nearby`: from another day. `none`: nothing on record. */
export type SourceResult<T> =
  | { status: 'exact' | 'nearby'; day: string; data: T }
  | { status: 'none'; reason: string }

export interface Picture {
  title: string
  explanation: string
  credit: string
  mediaType: string
  imageUrl: string | null
  pageUrl: string
}
export interface Asteroid {
  name: string
  diameterMinM: number
  diameterMaxM: number
  missKm: number
  missLunar: number
  speedKms: number
  hazardous: boolean
}
export interface Fireball {
  time: string
  lat: number
  lon: number
  energyKt: number
  altitudeKm: number | null
  daysAway: number
}
export interface SunActivity {
  flares: { peak: string; classType: string }[]
  storms: { start: string; maxKp: number }[]
}
