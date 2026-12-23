import { useState } from 'react'
import { formatDay } from '../../shared/dates'
import type { Moment } from '../day/moments'
import { soundsOf } from '../sound/cues'
import type { Space } from '../space/engine'
import Photo from './Photo'
import { Hear } from './Sound'

function poster(space: Space, day: string, moment: Moment): Promise<Blob | null> {
  const view = space.snapshot()
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 1500
  const ctx = canvas.getContext('2d')!
  const k = Math.max(1200 / view.width, 1500 / view.height)
  ctx.fillStyle = '#07080f'
  ctx.fillRect(0, 0, 1200, 1500)
  ctx.drawImage(view, (1200 - view.width * k) / 2, (1500 - view.height * k) / 2, view.width * k, view.height * k)
  const fade = ctx.createLinearGradient(0, 850, 0, 1500)
  fade.addColorStop(0, 'rgba(7,8,15,0)')
  fade.addColorStop(0.55, 'rgba(7,8,15,.9)')
  ctx.fillStyle = fade
  ctx.fillRect(0, 850, 1200, 650)
  ctx.fillStyle = '#e9e6dc'
  let size = 104
  do ctx.font = `700 ${size}px "Anybody Variable", sans-serif`; while (ctx.measureText(formatDay(day)).width > 1060 && (size -= 4) > 40)
  ctx.fillText(formatDay(day), 70, 1290)
  ctx.font = '500 40px "Hanken Grotesk Variable", sans-serif'
  let line = '', y = 1360
  for (const word of moment.title.split(' ')) {
    if (ctx.measureText(`${line} ${word}`).width > 1060) { ctx.fillText(line, 70, y); y += 52; line = word } else line = line ? `${line} ${word}` : word
  }
  ctx.fillText(line, 70, y)
  return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92))
}

export default function TourPanel({ moment, index, total, day, space, onStep, onSelect, onDone }: {
  moment: Moment; index: number; total: number; day: string; space: Space | null; onStep: (to: number) => void; onSelect: (id: string) => void; onDone: () => void
}) {
  const [note, setNote] = useState('')
  const last = index === total - 1, sounds = soundsOf(moment, day)
  async function share() {
    const url = `${window.location.origin}/day/${day}`
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: `Space on ${formatDay(day)}`, url })
      else { await navigator.clipboard.writeText(url); setNote('Link copied.') }
    } catch (error) { if ((error as Error).name !== 'AbortError') setNote(`Copy this link: ${url}`) }
  }
  async function save() {
    const blob = space && (await poster(space, day, moment))
    if (!blob) return setNote("The poster couldn't be made in this browser.")
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `space-${day}.jpg`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    setNote('Poster saved to your downloads.')
  }
  return (
    <div className="flex min-h-full flex-col">
      <div key={moment.id} aria-live="polite" className="arrive">
        <h3 className="display text-xl leading-tight">{moment.title}</h3>
        <p className="mt-3">{moment.text}</p>
        {sounds.length > 0 && <div className="mt-2"><Hear ids={sounds} /></div>}
        {moment.image && <Photo {...moment.image} />}
        {moment.onward && <button type="button" className="quiet mt-3 block" onClick={() => onSelect(moment.onward!.focus)}>{moment.onward.label}</button>}
        <p className="mt-3 text-sm text-dust">Source: {moment.source}</p>
      </div>
      <div className="mt-6 flex items-center gap-3">
        {index > 0 && <button type="button" className="tab" onClick={() => onStep(index - 1)}>Back</button>}
        {!last && <button type="button" className="go" onClick={() => onStep(index + 1)}>Next stop</button>}
        {last && <button type="button" className="go" onClick={share}>Share this day</button>}
        <span className="text-sm text-dust tabular-nums">{index + 1} of {total}</span>
      </div>
      {last && (
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          <button type="button" className="quiet" onClick={save}>Save a poster of this view</button>
          <button type="button" className="quiet" onClick={onDone}>See everything from this day</button>
        </div>
      )}
      <p role="status" className="mt-3 min-h-6 text-sm break-all text-dust">{note}</p>
    </div>
  )
}
