import { useState } from 'react'

export default function Photo({ url, alt, page }: { url: string; alt: string; page?: string }) {
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  if (state === 'failed') return page ? <p className="mt-3 text-sm"><a className="quiet" href={page} target="_blank" rel="noreferrer">See the picture at NASA</a></p> : null
  const image = <img src={url} alt={alt} loading="lazy" onLoad={() => setState('shown')} onError={() => setState('failed')} className={`max-h-72 w-full object-cover transition-opacity duration-500 ${state === 'shown' ? '' : 'min-h-40 opacity-0'}`} />
  return <div className="mt-3 bg-raised">{page ? <a href={page} target="_blank" rel="noreferrer">{image}</a> : image}</div>
}
