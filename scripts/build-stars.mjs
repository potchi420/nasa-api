// The 9,110 stars you can see by eye, from the Yale Bright Star Catalogue at NASA's HEASARC.
// public/data/stars.bin: 6 bytes each: right ascension (uint16), declination (int16), magnitude (uint8), colour B-V (int8)
import { writeFile } from 'node:fs/promises'

const url = new URL('https://heasarc.gsfc.nasa.gov/xamin/vo/tap/sync')
url.search = new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', MAXREC: '10000', QUERY: 'SELECT ra,dec,vmag,bv_color FROM bsc5p' })
const text = await (await fetch(url, { signal: AbortSignal.timeout(55_000) })).text()
const raw = Buffer.from(text.match(/<STREAM[^>]*>([\s\S]*?)<\/STREAM>/)[1], 'base64')
const count = Math.floor(raw.length / 24)
const out = Buffer.alloc(count * 6)
let n = 0
for (let i = 0; i < count; i++) {
  const ra = raw.readDoubleBE(i * 24), dec = raw.readDoubleBE(i * 24 + 8), mag = raw.readFloatBE(i * 24 + 16)
  const bv = raw.readFloatBE(i * 24 + 20)
  if (![ra, dec, mag].every(Number.isFinite)) continue
  out.writeUInt16LE(Math.round((ra / 360) * 65535), n * 6)
  out.writeInt16LE(Math.round((dec / 90) * 32767), n * 6 + 2)
  out.writeUInt8(Math.max(0, Math.min(255, Math.round((mag + 2) * 25))), n * 6 + 4)
  out.writeInt8(Number.isFinite(bv) ? Math.max(-127, Math.min(127, Math.round(bv * 50))) : 30, n * 6 + 5)
  n++
}
await writeFile('public/data/stars.bin', out.subarray(0, n * 6))
console.log(n, 'stars')
