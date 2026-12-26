import type { Spot } from './geo'

/** Places worth going down to first. `dist` is how many metres away you stop. */
export const STARTS: (Spot & { name: string; dist: number })[] = [
  { name: 'Manhattan', lat: 40.705, lon: -74.011, dist: 900 },
  { name: 'Eiffel Tower', lat: 48.8583, lon: 2.2945, dist: 750 },
  { name: 'Shibuya Crossing', lat: 35.6595, lon: 139.7005, dist: 260 },
  { name: 'Christ the Redeemer', lat: -22.9519, lon: -43.2105, dist: 350 },
  { name: 'Pyramids of Giza', lat: 29.9757, lon: 31.131, dist: 1350 },
  { name: 'Sydney Opera House', lat: -33.8572, lon: 151.2152, dist: 700 },
]
