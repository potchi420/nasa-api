# The Sky on Your Day

Pick a date and fly through what space was doing that day. Built with React, three.js, Express and NASA's open data.

## Run it

You need Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Copy `.env.example` to `.env` and add a free key from https://api.nasa.gov. Only the asteroid data needs it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Site on port 5173, API on port 3001 |
| `npm test` | Tests |
| `npm run build` | Type check and production build |

## API

`GET /api/day/YYYY-MM-DD/<picture|asteroids|fireball|sun>` returns `status` as `exact`, `nearby` (data from another day) or `none`. The page doesn't show these four yet.

## Credits

Satellite images from NASA GIBS, Blue Marble by NASA Earth Observatory, Moon map by NASA's Scientific Visualization Studio.
