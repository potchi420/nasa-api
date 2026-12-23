import type { Body } from './bodies'
import { fromEquator, unit, type Vec } from './ephemeris'
import type { Burst } from '../day/data'
import { LY } from './stars'
import type { Shape } from './volume'

export type DeepKind = 'home' | 'globular' | 'open' | 'nebula' | 'planetary' | 'remnant' | 'spiral' | 'elliptical' | 'galaxy' | 'dwarf' | 'cloud' | 'pair' | 'burst'
/** A nebula, cluster or galaxy. */
export interface Deep { id: string; name: string; kind: DeepKind; at: Vec; ly: number; across: number; picture: string | null; nasa: string | null; about: string; alias: string; shape?: Shape }
type Row = [id: string, name: string, kind: DeepKind, ra: number, dec: number, ly: number, across: number, picture: string | null, nasa: string | null, about: string, alias: string]

const RAD = Math.PI / 180
export function readDeep(rows: Row[]): Deep[] {
  return rows.map(([id, name, kind, ra, dec, ly, across, picture, nasa, about, alias]) => ({
    id: `deep-${id}`, name, kind, ly, across, picture, nasa, about, alias,
    at: fromEquator(Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD), ly * LY),
  }))
}
let asked: Promise<Deep[]> | null = null
export const loadDeep = () => (asked ??= Promise.all(['sky', 'shapes'].map((f) => fetch(`/data/deep-${f}.json`).then((r) => r.json()))).then(([rows, shapes]) => readDeep(rows).map((d) => ({ ...d, shape: shapes[d.id.slice(5)] as Shape | undefined }))).catch(() => { asked = null; return [] }))

const direction = (ra: number, dec: number): Vec => unit(fromEquator(Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)))
/** Straight up out of the Milky Way's disc, and from the Sun towards its centre. */
export const GALAXY_NORTH = direction(192.859, 27.128)
export const GALAXY_CENTRE = direction(266.405, -28.936)

const KIND: Record<DeepKind, string> = {
  home: 'Our galaxy', globular: 'Globular cluster', open: 'Star cluster', nebula: 'Nebula', planetary: 'Planetary nebula', remnant: 'Supernova remnant', spiral: 'Spiral galaxy', elliptical: 'Elliptical galaxy', galaxy: 'Galaxy', dwarf: 'Dwarf galaxy', cloud: 'Star cloud', pair: 'Double star', burst: 'Gamma-ray burst',
}
const COLOUR: Record<DeepKind, string> = {
  home: '#cfd8ff', globular: '#ffd9a8', open: '#bcd3ff', nebula: '#ff9db5', planetary: '#8fe0d6', remnant: '#ffa97f', spiral: '#c9c4ff', elliptical: '#ffe2bd', galaxy: '#d5c8f2', dwarf: '#d3dcff', cloud: '#dfe6ff', pair: '#ffffff', burst: '#d9b8ff',
}
/** Years or light-years in words, to about two digits, because that is all anyone knows. */
export function vast(n: number): string {
  const r = Number(n.toPrecision(2))
  return r >= 1e9 ? `${(r / 1e9).toLocaleString('en', { maximumFractionDigits: 1 })} billion` : r >= 1e6 ? `${(r / 1e6).toLocaleString('en', { maximumFractionDigits: 1 })} million` : r.toLocaleString('en', { maximumFractionDigits: r < 10 ? 1 : 0 })
}

/** Where bursts are drawn. Most were never measured, but they all come from far outside our galaxy. */
const BURST_LY = 1.1e9
export function burstOf(b: Burst, i: number): { deep: Deep; body: Body } {
  const [time, ra, dec, lasted, , by] = b
  const deep: Deep = { ...readDeep([[`burst-${i}`, 'Gamma-ray burst', 'burst', ra, dec, BURST_LY, 6e7, null, null, '', '']])[0] }
  return { deep, body: {
    ...deepBody(deep), about: 'A flash from the death of a huge star, or from two dead ones colliding. For a moment it can outshine every star in the sky put together, but only in light that eyes can\'t see.',
    facts: [['Seen at', `${new Date(time * 1000).toISOString().slice(11, 16)} UTC`], ...(lasted ? [['Lasted', lastedText(lasted)] as [string, string]] : []), ['Caught by', by === 'Fermi' ? 'The Fermi telescope' : 'The Compton observatory'], ['Distance', 'Not in this record']],
    mapNote: 'Its direction is real, give or take a few degrees. Its distance here is a stand-in, and the flash is imagined.', photos: 'gamma-ray burst',
  } }
}
export const lastedText = (s: number) => (s < 1.95 ? `${Number(s.toPrecision(2))} seconds` : `${Math.round(s).toLocaleString('en')} seconds`)

/** What is real about the way it looks, and what is not. */
function noteFor({ kind, picture, shape }: Deep): string {
  if (kind === 'home') return "Nobody has ever seen it from out here. This is NASA's map of it, painted from what telescopes measured from inside, and raised into 3D. Up close, the single stars and the finest clouds are made up."
  if (shape) {
    const depth = shape.mode === 'disc' ? `The depth is worked out from how tilted it looks, about ${shape.tilt} degrees, and which edge is nearer is partly a guess.`
      : shape.mode === 'edge' ? 'We only see this one from the side, so its arms are made up.'
      : shape.mode === 'ball' ? 'The depth assumes it is as deep as it is wide.' : 'Nobody has measured its depth in this detail, so that part is a guess.'
    return `Built from real telescope pictures, and from Earth's side it looks like them. ${depth} Up close, the single stars and the finest clouds are made up${shape.spots.length ? ', and the places inside are drawn far bigger than they are' : ''}.`
  }
  if (picture) return "A real NASA photo. It is flat and turns to face you, because nobody has seen the other side. Its colours bring out gases and kinds of light that eyes can't see, and its size is approximate."
  return 'Its place and size are real. What you see is a model of its kind, not a photo.'
}

export function deepBody(d: Deep): Body {
  const ago = 2026 - d.ly
  return {
    id: d.id, name: d.name, kind: 'deep', radiusKm: (d.across / 2) * LY, color: COLOUR[d.kind], about: d.about, aliases: `${d.alias} ${KIND[d.kind]} deep sky`,
    facts: [
      ['Kind', KIND[d.kind]], [d.picture && !/spiral|galaxy|home/.test(d.kind) ? 'In the picture' : 'Across', `About ${vast(d.across)} light-years`],
      ...(d.kind === 'home' ? [['From us to its centre', `About ${vast(d.ly)} light-years`] as [string, string]] : [
        ['Distance', `About ${vast(d.ly)} light-years`],
        ['Its light', ago > -3000 ? `Set out around ${ago > 0 ? `the year ${Math.round(ago / 50) * 50}` : `${Math.round(-ago / 100) * 100 || 100} BC`}` : `Set out about ${vast(d.ly)} years ago`],
      ] as [string, string][]),
    ],
    mapNote: noteFor(d),
    photos: d.name.replace(/^Messier /, 'M'),
  }
}
export const kindName = (d: Deep) => KIND[d.kind]

/** Numbers that look random but come out the same each time. */
export function dice(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

export interface Cloud { at: Float32Array; colour: Float32Array; size: Float32Array }
/** Scatters points the way each kind spreads its stars, inside a ball of radius 1. The disc of a galaxy lies flat, y up. */
export function scatter(kind: DeepKind, count: number, seed: number): Cloud {
  const roll = dice(seed), bell = () => (roll() + roll() + roll() + roll() - 2) * 0.87
  const at = new Float32Array(count * 3), colour = new Float32Array(count * 3), size = new Float32Array(count)
  const home = kind === 'home', arms = home ? 4 : 2, wind = home ? 4.3 : 2.6 + roll() * 2.2
  for (let i = 0; i < count; i++) {
    let x = 0, y = 0, z = 0, tint: [number, number, number] = [1, 0.95, 0.88], light = (home || kind === 'spiral' ? 0.26 : 0.42) + roll() ** 5 * 0.9, haze = home ? 0.075 : 0.13
    const puff = (kind === 'home' || kind === 'spiral' || kind === 'dwarf' || kind === 'elliptical' || kind === 'galaxy') && i % 40 === 0
    if (kind === 'home' || kind === 'spiral') {
      const where = roll()
      if (where < 0.2) {
        // The old, yellow middle. Ours is stretched into a bar that points roughly our way.
        const r = roll() ** 1.7 * 0.17, a = roll() * Math.PI * 2, up = bell()
        const u = Math.cos(a) * r * (home ? 1.55 : 1.1), v = Math.sin(a) * r * (home ? 0.55 : 1.1), turn = home ? -0.47 : 0
        x = u * Math.cos(turn) - v * Math.sin(turn); z = u * Math.sin(turn) + v * Math.cos(turn); y = up * 0.045 * (1 - r * 3)
        tint = [1, 0.8, 0.55]
        haze *= 0.4
        light *= home ? 0.3 : 0.7
      } else {
        const r = 0.13 + roll() ** (home ? 0.85 : 1.1) * 0.86, loose = where > 0.72
        const arm = Math.floor(roll() * arms) * ((Math.PI * 2) / arms)
        const a = loose ? roll() * Math.PI * 2 : arm + Math.log(r / 0.13) * wind * 0.95 + bell() * (0.3 + 0.13 / (r + 0.2)) * 0.62
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = bell() * 0.016
        tint = loose ? [1, 0.87, 0.72] : roll() < 0.07 ? [1, 0.42, 0.5] : [0.66, 0.78, 1]
        light *= loose ? 0.55 : 1 - r * 0.45
      }
    } else if (kind === 'elliptical' || kind === 'globular' || kind === 'galaxy') {
      const r = Math.min(1, 0.05 * (roll() ** -0.75 - 1) * (kind === 'globular' ? 1.5 : 2) + roll() * 0.03), up = roll() * 2 - 1, a = roll() * Math.PI * 2, flat = Math.sqrt(1 - up * up)
      x = flat * Math.cos(a) * r; y = up * r * (kind === 'elliptical' ? 0.75 : 1); z = flat * Math.sin(a) * r
      tint = roll() < 0.12 ? [0.7, 0.82, 1] : [1, 0.85, 0.64]
      haze = 0.05
      if (kind !== 'globular') light *= 0.5
    } else {
      const spread = kind === 'dwarf' ? 0.42 : 0.46
      x = bell() * spread * (kind === 'dwarf' ? 1.6 : 1); y = bell() * spread * (kind === 'dwarf' ? 0.35 : 1); z = bell() * spread
      tint = roll() < 0.2 ? [1, 0.82, 0.62] : [0.72, 0.83, 1]
      light = kind === 'dwarf' ? light : 0.5 + roll() ** 2 * 1.2
    }
    at.set([x, y, z], i * 3)
    if (puff) light = haze
    colour.set([tint[0] * light, tint[1] * light, tint[2] * light], i * 3)
    size[i] = puff ? 0.06 + roll() * 0.08 : -(1.1 + light * 1.7)
  }
  return { at, colour, size }
}

/** The 2MASS Redshift Survey: x, y, z in steps of 40,000 light-years and how bright each galaxy really is. */
export function readGalaxies(buffer: ArrayBuffer) {
  const raw = new Int16Array(buffer), count = raw.length / 4
  const at = new Float32Array(count * 3), light = new Float32Array(count)
  for (let i = 0; i < count; i++) { for (let k = 0; k < 3; k++) at[i * 3 + k] = raw[i * 4 + k] / 25; light[i] = raw[i * 4 + 3] / 1000 }
  return { at, light, count }
}
export const loadGalaxies = () => fetch('/data/galaxies.bin').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())).then(readGalaxies).catch(() => null)
