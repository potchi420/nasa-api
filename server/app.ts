import express from 'express'
import { dayProblem, daysBetween, today } from '../shared/dates.js'
import { SourceError } from './lib/http.js'
import { getPicture } from './sources/apod.js'
import { getSun } from './sources/donki.js'
import { getFireball } from './sources/fireball.js'
import { getAsteroids } from './sources/neows.js'

const sources: Record<string, (day: string) => Promise<unknown>> = {
  picture: getPicture,
  asteroids: getAsteroids,
  fireball: getFireball,
  sun: getSun,
}

const app = express()
app.disable('x-powered-by')

app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true, hasKey: Boolean(process.env.NASA_API_KEY) })
})

app.get('/api/day/:day/:source', async (req, res) => {
  const { day, source } = req.params
  res.set('Cache-Control', 'no-store')
  if (!Object.hasOwn(sources, source)) return void res.status(404).json({ error: 'Unknown source' })
  const problem = dayProblem(day)
  if (problem) return void res.status(400).json({ error: problem })
  try {
    const result = await sources[source](day)
    // Old days don't change, so Vercel's CDN can keep them for a month. Recent ones still fill in.
    const seconds = daysBetween(day, today()) > 60 ? 2_592_000 : 3600
    res.set('Cache-Control', `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=86400`).json(result)
  } catch (error) {
    const message = error instanceof SourceError ? error.message : 'Something went wrong on our side'
    if (!(error instanceof SourceError)) console.error(error)
    res.status(502).json({ error: message })
  }
})

app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found' }))

export default app
