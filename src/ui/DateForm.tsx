import { useId, useState, type FormEvent } from 'react'
import { dayProblem } from '../../shared/dates'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export default function DateForm({ action, onPick, problem }: { action: string; onPick: (day: string) => void; problem?: string | null }) {
  const id = useId()
  const [day, setDay] = useState('')
  const [month, setMonth] = useState('')
  const [year, setYear] = useState('')
  const [error, setError] = useState<string | null>(problem ?? null)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!day || !month || year.length !== 4) return setError('Fill in the day, the month and a four-digit year.')
    const value = `${year}-${month}-${day.padStart(2, '0')}`
    const wrong = dayProblem(value)
    setError(wrong)
    if (!wrong) onPick(value)
  }

  const digits = (set: (v: string) => void) => (e: { target: { value: string } }) => set(e.target.value.replace(/\D/g, ''))
  const described = error ? `${id}-error` : undefined

  return (
    <form onSubmit={submit} noValidate className="max-w-md">
      <div className="grid grid-cols-[3.5rem_1fr_5.5rem] gap-5">
        <label className="text-sm text-dust">Day
          <input className="field" inputMode="numeric" maxLength={2} autoComplete="bday-day" value={day} onChange={digits(setDay)} aria-describedby={described} aria-invalid={!!error} />
        </label>
        <label className="min-w-0 text-sm text-dust">Month
          <select className="field" autoComplete="bday-month" value={month} onChange={(e) => setMonth(e.target.value)} aria-describedby={described} aria-invalid={!!error}>
            <option value="" disabled></option>
            {MONTHS.map((name, i) => <option key={name} value={String(i + 1).padStart(2, '0')}>{name}</option>)}
          </select>
        </label>
        <label className="text-sm text-dust">Year
          <input className="field" inputMode="numeric" maxLength={4} autoComplete="bday-year" value={year} onChange={digits(setYear)} aria-describedby={described} aria-invalid={!!error} />
        </label>
      </div>
      <p id={`${id}-error`} role="alert" className="mt-3 min-h-7 text-[#ffb9a0]">{error}</p>
      <button className="go mt-2" type="submit">{action}</button>
    </form>
  )
}
