/** Where things are in "Titan", in seconds of titan.mp3. A bar lasts 3 s and its chords go around every 24 s, so a jump of 24 s can't be heard. */
export const BAR = 3, ROUND = 24
/** The cellos come in, the last climb starts, everybody plays, the same again but bigger, and the last line. */
export const CELLOS = 8.71, CLIMB = 98.71, PEAK = CLIMB + 6, SECOND = 128.71, LAST = 152.71
const EARLY = 56.71, TURN = 92.71
const LATE = ['home', 'galaxy', 'far', 'end']

/** Seconds until the next bar starts. */
export const toBar = (at: number) => { const into = (((at - CELLOS) % BAR) + BAR) % BAR; return into < 1e-6 ? 0 : BAR - into }

/** Where to come in at a scene when there was no music before it. */
export const entry = (scene: string, lasts = 0) => (scene === 'back' ? Math.max(0, CELLOS - lasts) : scene === 'earth' ? CELLOS : scene === 'home' ? CLIMB : scene === 'end' ? LAST : LATE.includes(scene) ? SECOND : EARLY)

/** Where the music has to be when a scene opens, or null if it can simply go on. */
export function seat(scene: string, at: number): number | null {
  const to = scene === 'end' ? (at >= LAST ? null : LAST) : scene === 'home' ? CLIMB : LATE.includes(scene) ? (at < PEAK - 0.5 ? SECOND : null) : at > CLIMB - 0.5 ? EARLY : null
  if (to === null) return null
  // A cut lands a few hundredths beside the bar. Keep that bit, so the beat goes on without a stumble.
  const left = toBar(at)
  return to + (left > BAR - 0.25 ? BAR - left : left < 0.15 ? -left : 0)
}

/** Goes around once more when a scene takes longer than the music has room for. */
export function around(scene: string, at: number): number | null {
  if (scene === 'end') return null
  return at >= (LATE.includes(scene) ? LAST : TURN) ? at - ROUND : null
}
