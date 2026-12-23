import type { DayData } from '../day/data'
import { landingFor, type LandingSite } from '../ground/sites'
import type { Moment } from '../day/moments'
import { soundsOf } from '../sound/cues'
import { isPast } from '../space/store'
import Photo from './Photo'
import { Hear } from './Sound'

export default function DayPanel({ day, moments, data, onShow, onSelect, onLand, onTour, onFilm }: { day: string; moments: Moment[]; data: DayData; onShow: (m: Moment) => void; onSelect: (id: string) => void; onLand: (site: LandingSite) => void; onTour: () => void; onFilm: () => void }) {
  const waiting = Object.values(data).filter((s) => s.status === 'loading').length
  const failed = Object.values(data).filter((s) => s.status === 'failed').length
  const [lead, ...rest] = moments, leadSounds = lead ? soundsOf(lead, day) : [], leadSite = lead && landingFor(lead, day)
  return (
    <>
      {!isPast(day) && <p className="text-dust">This day hasn't happened yet. The planets, moons and spacecraft are already where they will be.</p>}
      {lead && (
        <div>
          <button type="button" className="event text-left" onClick={() => onShow(lead)}>
            <span className="display block text-xl leading-tight">{lead.title}</span>
            <span className="mt-2 block">{lead.text}</span>
          </button>
          {leadSite && <button type="button" className="quiet mt-3 font-semibold" onClick={() => onLand(leadSite)}>Stand there</button>}
          {leadSounds.length > 0 && <div className="mt-2"><Hear ids={leadSounds} /></div>}
          {lead.image && <Photo {...lead.image} />}
          {moments.length > 1 && (
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="button" className="go" onClick={onTour}>Fly me through this day</button>
              {isPast(day) && <button type="button" className="quiet" onClick={onFilm}>Watch it as a film</button>}
            </div>
          )}
        </div>
      )}
      {!lead && waiting === 0 && <p className="text-dust">Nothing is on record for this day, but you can still look around.</p>}
      {rest.length > 0 && (
        <ul className="mt-7 space-y-5">
          {rest.map((m) => {
            const sounds = soundsOf(m, day), site = landingFor(m, day)
            return <li key={m.id}>
              <button type="button" className="event text-left" onClick={() => onShow(m)}>
                <span className="block font-semibold">{m.title}</span>
                <span className="mt-0.5 block text-[0.95rem] text-dust">{m.text}</span>
              </button>
              {m.onward && <button type="button" className="quiet mt-1.5 text-[0.95rem]" onClick={() => onSelect(m.onward!.focus)}>{m.onward.label}</button>}
              {site && <button type="button" className="quiet mt-1.5 text-[0.95rem]" onClick={() => onLand(site)}>Stand there</button>}
              {sounds.length > 0 && <div className="mt-1"><Hear ids={sounds} /></div>}
            </li>
          })}
        </ul>
      )}
      <p role="status" className="mt-6 text-sm text-dust">
        {waiting > 0 ? 'Still asking NASA about this day…' : failed > 0 ? `${failed} of NASA's services did not answer, so something may be missing. Come back later to see it.` : ''}
      </p>
    </>
  )
}
