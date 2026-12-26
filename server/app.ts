import express, { type Request, type Response } from 'express'
import { dayProblem, daysBetween, today } from '../shared/dates.js'
import { SourceError } from './lib/http.js'
import { headlineOf, shareCard, sharePage } from './share.js'
import { getPicture } from './sources/apod.js'
import { getPass } from './sources/cities.js'
import { getSun } from './sources/donki.js'
import { getEvents } from './sources/eonet.js'
import { getEpic } from './sources/epic.js'
import { getFireball } from './sources/fireball.js'
import { getMars } from './sources/mars.js'
import { getAsteroids } from './sources/neows.js'
import { getPlaces } from './sources/places.js'
import { getStudies } from './sources/osdr.js'
import { getWeather } from './sources/power.js'
import { getSatellites } from './sources/satellites.js'
import { getDiscoveries, getFlybys } from './sources/sbdb.js'

const sources: Record<string, (day: string) => Promise<unknown>> = {
  picture: getPicture,
  asteroids: getAsteroids,
  fireball: getFireball,
  sun: getSun,
  events: getEvents,
  mars: getMars,
  epic: getEpic,
  satellites: getSatellites,
  discoveries: getDiscoveries,
}

const app = express()
app.disable('x-powered-by')

/** Old days don't change, so Vercel's CDN can keep them for a month. Recent ones still fill in. */
const keepFor = (day: string) => (daysBetween(day, today()) > 60 ? 2_592_000 : 3600)

async function answer(res: Response, seconds: number, load: () => Promise<unknown>) {
  try {
    const result = await load()
    res.set('Cache-Control', `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=86400`).json(result)
  } catch (error) {
    const message = error instanceof SourceError ? error.message : 'Something went wrong on our side'
    if (!(error instanceof SourceError)) console.error(error)
    res.status(502).json({ error: message })
  }
}

app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

app.get('/api/health', (_req, res) => void res.json({ ok: true, hasKey: Boolean(process.env.NASA_API_KEY) }))

app.get('/api/day/:day/:source', (req, res) => {
  const { day, source } = req.params
  if (!Object.hasOwn(sources, source)) return void res.status(404).json({ error: 'Unknown source' })
  const problem = dayProblem(day)
  if (problem) return void res.status(400).json({ error: problem })
  return answer(res, keepFor(day), () => sources[source](day))
})

app.get('/api/weather/:day', (req, res) => {
  const { day } = req.params
  const lat = Number(req.query.lat ?? NaN), lon = Number(req.query.lon ?? NaN)
  const problem = dayProblem(day) ?? (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? null : 'That is not a place on Earth.')
  if (problem) return void res.status(400).json({ error: problem })
  return answer(res, keepFor(day), () => getWeather(day, Number(lat.toFixed(2)), Number(lon.toFixed(2))))
})

const cityToken = () => process.env.CESIUM_ION_TOKEN?.trim()
/** The address of this site when one of its own pages is asking, and otherwise nothing. Browsers say so themselves, and old ones at least name the page. */
const ownPage = (req: Request) => {
  const site = req.get('sec-fetch-site'), page = req.get('referer')
  if (!page || !URL.canParse(page)) return null
  const { host, origin } = new URL(page)
  return (site ? site === 'same-origin' : host === req.get('host')) ? `${origin}/` : null
}
/** Whether there are photographed cities to ask for. Asking for the pass itself counts towards the monthly share, so that waits until someone goes down to Earth. */
app.get('/api/streets', (_req, res) => void res.json({ photos: Boolean(cityToken()) }))
app.get('/api/streets/pass', async (req, res) => {
  const token = cityToken()
  if (!token) return void res.status(404).json({ error: 'There is no token for the photographed cities.' })
  // Nobody else may use up the share of this site.
  const from = ownPage(req)
  if (!from) return void res.status(403).json({ error: 'This is only for the pages of this site.' })
  res.set('Cache-Control', 'no-store')
  try {
    res.json(await getPass(token, from))
  } catch (error) {
    if (!(error instanceof SourceError)) console.error(error)
    res.status(502).json({ error: error instanceof SourceError ? error.message : 'Something went wrong on our side' })
  }
})

app.get('/api/places', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  if (q.length < 3 || q.length > 100) return void res.status(400).json({ error: 'Type at least three letters.' })
  return answer(res, 86_400, () => getPlaces(q))
})

const word = (value: unknown) => (typeof value === 'string' && /^[a-z0-9-]{1,40}$/.test(value) ? value : undefined)
/** Which planet or landing place a link points at, and nothing else that may be in it. */
const placeIn = (req: Request) => {
  const at = word(req.query.at), land = word(req.query.land), kept = new URLSearchParams({ ...(at && { at }), ...(land && { land }) }).toString()
  return { at, land, query: kept && `?${kept}` }
}

// Link previews are sent here by vercel.json, and by the proxy in vite.config.ts. Everyone else gets the app.
app.get('/day/:day', async (req, res) => {
  const { day } = req.params, { at, land, query } = placeIn(req)
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host), proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
  res.set('Cache-Control', 'private, no-store')
  if (dayProblem(day) || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return void res.redirect('/')
  res.type('html').send(sharePage(`${proto}://${host}`, day, query, await headlineOf(day, at, land)))
})
app.get('/api/share/:day/card.jpg', async (req, res) => {
  const { day } = req.params, { at, land } = placeIn(req), problem = dayProblem(day)
  if (problem) return void res.status(400).json({ error: problem })
  try {
    const card = await shareCard(day, headlineOf(day, at, land))
    res.set('Cache-Control', `public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400`).type('jpeg').send(card)
  } catch (error) {
    console.error(error)
    res.status(502).json({ error: 'The picture could not be made' })
  }
})

app.get('/api/archive/flybys', (_req, res) => answer(res, 86_400, () => getFlybys(today())))
app.get('/api/archive/biology', (req, res) => answer(res, 86_400, () => getStudies(String(req.query.q ?? '').slice(0, 80))))

app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found' }))

export default app
