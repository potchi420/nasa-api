import { useEffect, useRef, useState, type ReactNode } from 'react'

/** One panel for everything: down the right side on wide screens, up from the bottom on phones. `folded` starts it small on a phone, for when the view matters more, and `onFold` says whether it is. */
export default function Panel({ title, folded = false, onFold, onClose, children }: { title: string; folded?: boolean; onFold: (small: boolean) => void; onClose: () => void; children: ReactNode }) {
  const [small, setSmall] = useState(() => folded && matchMedia('(max-width: 47.99rem)').matches)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo(0, 0) }, [title])
  useEffect(() => onFold(small), [small, onFold])
  return (
    <section aria-label={title} className={`panel ${small ? 'panel-small' : ''}`}>
      <header className="flex items-start gap-3 px-5 pt-4 pb-3">
        <h2 className="display min-w-0 flex-1 text-[1.7rem] break-words">{title}</h2>
        <button type="button" className="icon md:hidden" onClick={() => setSmall(!small)} aria-expanded={!small} aria-label={small ? 'Show details' : 'Shrink panel'}>
          <svg viewBox="0 0 20 20" aria-hidden><path d={small ? 'M5 12l5-5 5 5' : 'M5 8l5 5 5-5'} /></svg>
        </button>
        <button type="button" className="icon" onClick={onClose} aria-label="Close panel">
          <svg viewBox="0 0 20 20" aria-hidden><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
      </header>
      <div ref={body} className="panel-body">{children}</div>
    </section>
  )
}
