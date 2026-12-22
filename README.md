# The Sky on Your Day

A solar system you can fly through, on any date from 1900 to 2034. Pick a day and the planets, spacecraft, satellites and asteroids move to where they were. Earth shows that day's satellite picture, and the Sun shows that day's photo.

Built with React, three.js, Express and NASA's open data. There is no database.

## Run it

You need Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Copy `.env.example` to `.env` and add a free key from https://api.nasa.gov. Only the asteroid flybys need it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Site on port 5173, API on port 3001 |
| `npm test` | Tests |
| `npm run build` | Type check and production build |
| `npm run data:paths` | Fetch the spacecraft, comet and asteroid paths again from JPL |
| `npm run data:archive` | Fetch the archive lists again (spacewalks, patents, software and so on) |
| `npm run data:belt`, `data:stars` | Fetch the asteroid belt and the star catalogue again |

## Controls

Drag to turn, scroll or pinch to zoom, click anything to fly to it. Click Earth to get the weather at that spot. The bar at the bottom moves time.

Links keep the date and the place, for example `/day/1989-08-25?at=voyager-2`.

## How it is laid out

- `src/space` is the 3D engine. It works in real kilometres, with the camera at the centre so nothing shakes far from the Sun.
- `src/day` turns a date into a list of things that happened, biggest first.
- `src/ui` is the interface.
- `server` asks NASA for live data and keeps the key out of the browser.
- `scripts` builds the files in `public/data`.

## API

`GET /api/day/YYYY-MM-DD/<source>` where source is `picture`, `asteroids`, `fireball`, `sun`, `events`, `mars`, `epic`, `satellites` or `discoveries`. The answer has a `status` of `exact`, `nearby` (from another day) or `none`.

Also `GET /api/weather/YYYY-MM-DD?lat=&lon=`, `/api/archive/flybys` and `/api/archive/biology?q=`.

## What is real and what is not

Positions of planets and moons are calculated. Spacecraft paths come from JPL Horizons. Sizes and distances are to scale. Small asteroids are drawn as plain rocks, and craft without a light NASA model get a simple stand-in; the panel says so in both cases.

## Credits

Satellite pictures and overlays: NASA GIBS. Events: NASA EONET. Weather: NASA POWER. Sun photos: SOHO and SDO through Helioviewer. Flares and storms: NASA CCMC DONKI. Paths, flybys, fireballs and asteroid orbits: NASA/JPL. Satellites: NASA SSCWeb. Mars photos: NASA/JPL-Caltech. Spacecraft models: NASA 3D Resources. Bright stars: NASA HEASARC. Planets of other stars: NASA Exoplanet Archive. Biology studies: NASA OSDR. Crewed flights: Wikidata.
