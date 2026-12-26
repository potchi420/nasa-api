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
  /** Moment of the closest approach, ms since 1970. */
  time: number
  orbit: Orbit | null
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
  /** Clouds of gas thrown off by the Sun, with the fastest speed measured that day. */
  eruptions: { count: number; fastestKms: number }
}
/** An orbit around the Sun: AU, degrees, and a Julian day for the mean anomaly. */
export interface Orbit { a: number; e: number; i: number; node: number; peri: number; mean: number; epoch: number }
export interface EarthEvent {
  title: string
  kind: string
  lat: number
  lon: number
  time: string
  link: string
}
export interface RoverPhoto { rover: string; url: string; camera: string; sol: number }
export interface EpicPhoto { url: string; time: string; lat: number; lon: number }
/** Earth-fixed positions in km, `x, y, z` repeating every `stepMin` minutes from the start of the day. */
export interface SatelliteTrack { id: string; stepMin: number; km: number[] }
export interface Discovery { name: string; diameterKm: number | null; kind: string; years: number }
export interface Weather { mean: number; max: number; min: number; rainMm: number; windMs: number; cloud: number | null }
export interface Flyby { name: string; time: string; lunar: number; speedKms: number; h: number }
export interface Study { title: string; summary: string; url: string }

/** Who has to be named next to a map, with the logo and the link they ask for. */
export interface Credit { text: string; link?: string; logo?: string }
/** What a browser needs to fetch Google's photographed cities. */
export interface CityPass { url: string; credits: Credit[] }

/** A place on Earth found by name, and how many metres away to look at it from. */
export interface Place { name: string; where: string; lat: number; lon: number; dist: number }
