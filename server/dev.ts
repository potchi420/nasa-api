import app from './app.js'

app.listen(3001, () => {
  console.log('API on http://localhost:3001')
  if (!process.env.NASA_API_KEY) console.warn('NASA_API_KEY is missing, so asteroids will fail. See .env.example.')
})
