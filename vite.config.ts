import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const { rewrites } = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as { rewrites: { has?: { value: string }[] }[] }
const previewers = new RegExp(rewrites.find((r) => r.has)!.has![0].value)

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    // Previews need the full address of the picture, and only the host knows it.
    name: 'share-address',
    transformIndexHtml: (html) => html.replaceAll('%SITE%', process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : ''),
  }],
  server: {
    port: 5173,
    proxy: {
      // Written out like this, the API gets to see the address of the site and not its own.
      '/api': { target: 'http://localhost:3001' },
      // The same rule as in vercel.json: link previews get a small page with the headline of the day.
      '/day': { target: 'http://localhost:3001', bypass: (req) => (previewers.test(req.headers['user-agent'] ?? '') ? undefined : '/index.html') },
    },
  },
  build: { chunkSizeWarningLimit: 1200 },
})
