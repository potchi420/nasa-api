import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { headlineOf, shareCard, sharePage, wrap } from '../server/share'

describe('link previews', () => {
  it('leads with what made the day famous', async () => {
    const h = await headlineOf('1969-07-20')
    expect(h).toMatchObject({ title: 'People land on the Moon', body: 'moon' })
    const page = sharePage('https://example.com', '1969-07-20', '', h)
    expect(page).toContain('<meta property="og:title" content="20 July 1969: People land on the Moon">')
    expect(page).toContain('<meta property="og:image" content="https://example.com/api/share/1969-07-20/card.jpg">')
  })
  it('shows the place a link points at', async () => {
    expect(await headlineOf('2021-02-18', undefined, 'jezero')).toMatchObject({ body: 'mars', title: 'Stand in Jezero Crater on Mars' })
    expect((await headlineOf('1969-07-20', 'jupiter')).body).toBe('jupiter')
    expect((await headlineOf('1969-07-20', undefined, 'constructor')).body).toBe('moon')
  })
  it('keeps markup in a title from becoming part of the page', () => {
    const page = sharePage('https://example.com', '2000-01-01', '', { title: '"><script>alert(1)</script>', text: "a & b's", body: 'earth' })
    expect(page).not.toContain('<script')
    expect(page).toContain('a &#38; b&#39;s')
  })
  it('breaks lines and shortens what does not fit', () => {
    const measure = (s: string) => s.length
    expect(wrap('one two three four', 9, 3, measure)).toEqual(['one two', 'three', 'four'])
    expect(wrap('one two three four five six', 9, 2, measure)).toEqual(['one two', 'three…'])
    expect(wrap('', 9, 2, measure)).toEqual([''])
  })
  it('draws a picture small enough for every chat app', async () => {
    const card = await shareCard('1969-07-20', await headlineOf('1969-07-20')), { width, height, format } = await sharp(card).metadata()
    expect({ width, height, format }).toEqual({ width: 1200, height: 630, format: 'jpeg' })
    expect(card.length).toBeLessThan(300_000)
  })
  it('sends only link previews to the server', () => {
    const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; has?: { value: string }[]; destination: string }[] }
    const rule = rewrites.find((r) => r.has)!, matches = (agent: string) => new RegExp(`^${rule.has![0].value}$`).test(agent)
    expect(['facebookexternalhit/1.1 Facebot Twitterbot/1.0', 'WhatsApp/2.23.20.0', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'Slackbot-LinkExpanding 1.0', 'TelegramBot (like TwitterBot)'].every(matches)).toBe(true)
    expect(matches('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36')).toBe(false)
    expect(rewrites.at(-1)).toEqual({ source: '/day/(.*)', destination: '/index.html' })
  })
})
