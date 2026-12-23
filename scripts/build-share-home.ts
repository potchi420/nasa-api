/** Draws public/share.jpg, the preview picture of the front page: npx tsx scripts/build-share-home.ts */
import { writeFileSync } from 'node:fs'
import { shareCard } from '../server/share.js'

writeFileSync('public/share.jpg', await shareCard('2019-05-14', { title: 'Pick any date since 1900 and fly through space as it was.', text: 'Real planets, real satellite pictures, and what NASA recorded that day.', body: 'earth' }, 'The Sky on Your Day'))
