/** Days are plain `YYYY-MM-DD` strings and always mean a UTC day. */
export const FIRST_DAY = '1900-01-01'

export const today = () => new Date().toISOString().slice(0, 10)

export function isRealDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const parsed = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
}

export function dayProblem(day: string): string | null {
  if (!isRealDay(day)) return "That date doesn't exist. Check the day and month."
  if (day < FIRST_DAY) return 'The records start in 1900. Pick a later year.'
  if (day > today()) return "That day hasn't happened yet. Pick one in the past."
  return null
}

export const noon = (day: string) => new Date(`${day}T12:00:00Z`)

export const daysBetween = (a: string, b: string) =>
  Math.round((noon(b).getTime() - noon(a).getTime()) / 86_400_000)

// Kept, because making one takes longer than using it, and the date can change on every frame.
const LONG = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const formatDay = (day: string) => LONG.format(noon(day))
