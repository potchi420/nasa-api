# The Sky on Your Day

A solar system you can fly through, on any date from 1900 to 2034. Pick a day and the planets, spacecraft, satellites and asteroids move to where they were. Earth shows that day's satellite picture, and the Sun shows that day's photo.

Type in a date and it plays as a short film first: back through the years to Earth on that day, on to the biggest things that happened, then after that day's light to the star it has just reached, and out past the galaxies. Everything in it is the live 3D world, so you can pause and look around.

The music follows where you are and how far out you went. Get close to a planet and you hear what a spacecraft recorded there, and many days have their own sound, from Sputnik's beep to the Eagle landing. All of it is real recordings and music by people.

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
| `npm run data:belt` | Fetch the asteroid belt again |

Seven Python scripts prepare the heavy files from downloads listed at the top of each: `scripts/build-maps.py` (surface maps, terrain, clouds, rings), `scripts/build-stars.py` (stars and their planets), `scripts/build-deep-sky.py` (nebulae, clusters and galaxies), `scripts/build-deep-views.py` (the pictures and shapes that make 65 of those 3D), `scripts/build-milky-way.py` (our own galaxy), `scripts/build-cosmic.py` (gamma-ray bursts and gravitational waves) and `scripts/build-audio.py` (music and recordings, needs ffmpeg).

## Controls

Drag to turn, scroll or pinch to zoom, click anything to fly to it. Click Earth to get the weather at that spot. The bar at the bottom moves time. M turns sound off and on. Browsers stay silent until your first click.

Close to Earth, the Moon or Mars, sharper pictures of the ground load for the part you are looking at. Zoom far out, or search for a star, to leave the solar system. Keep going and you leave the Milky Way too.

Galaxies and nebulae are 3D. Turn them, scroll until you are inside, or pick a place in the panel: black holes, star clusters, pulsars and 51 recorded supernovae, most with a button to the day they were seen. Most galaxies can also be seen in infrared and ultraviolet light.

Links keep the date and the place, for example `/day/1989-08-25?at=voyager-2`. Add `?film` to a day, as in `/day/1989-08-25?film`, and it opens with the film. While it plays, space pauses, the arrow keys change scenes and Escape ends it.

## How it is laid out

- `src/space` is the 3D engine. It works in real kilometres, with the camera at the centre so nothing shakes far from the Sun. `volume.ts` turns a picture into a shape with depth, in a worker, and `clouds.ts` draws it.
- `src/day` turns a date into a list of things that happened, biggest first.
- `src/film` writes the film for a date, scene by scene, and plays it on the clock of the 3D view.
- `src/sound` picks what you hear from where you are and what happened that day, and keeps the film's cuts on the beat of its music.
- `src/ui` is the interface.
- `server` asks NASA for live data and keeps the key out of the browser.
- `scripts` builds the files in `public/data`.

## API

`GET /api/day/YYYY-MM-DD/<source>` where source is `picture`, `asteroids`, `fireball`, `sun`, `events`, `mars`, `epic`, `satellites` or `discoveries`. The answer has a `status` of `exact`, `nearby` (from another day) or `none`.

Also `GET /api/weather/YYYY-MM-DD?lat=&lon=`, `/api/archive/flybys` and `/api/archive/biology?q=`.

## What is real and what is not

Positions of planets and moons are calculated. Spacecraft paths come from JPL Horizons. Sizes and distances are to scale. Small asteroids are drawn as plain rocks, and craft without a light NASA model get a simple stand-in; the panel says so in both cases.

Mountains and craters on the Moon and Mars come from laser height maps and are to scale. No single satellite sees all of Earth in a day until late 2015, so the strips it missed are filled from another satellite or a day or two either side; the panel says which. On days with no satellite photo, Earth wears the clouds of 20 March 2020. Stars are at their measured distances, but their sizes and temperatures are estimates and their surfaces are imagined. Their slow drift over the years is left out. Planets of other stars have measured sizes, years and distances where known, with NASA's estimates filling some gaps. Their looks, the tilt of their orbits and where they are along them are imagined.

The galaxies and nebulae, 65 of them, are lifted into 3D from real pictures, so from Earth's side they look like those pictures. A spiral galaxy's depth follows from how tilted it looks, though which edge is nearer is often a guess. For galaxies seen from the side, the arms are made up. Round galaxies are taken to be as deep as they are wide. Nobody has measured the depth of most nebulae in this detail, so theirs is a guess. Up close, the single stars and finest clouds are made up. The places inside are where they were measured, but drawn far bigger than they are, and what they look like is imagined. Colours include light eyes can't see. Star clusters are models of their kind. The Milky Way is NASA's map of it, painted from what telescopes measured from inside, because nobody has seen it from outside. The 43,423 faint galaxies are at real positions, with distances estimated from how fast they recede. Gamma-ray bursts are drawn in the right direction at a stand-in distance.

Space is silent. What you hear near planets are radio waves and other signals that spacecraft picked up, played through a speaker. The sounds of Mars, the launches and the voices are from real microphones. The pictures turned into notes were made by scientists at the Chandra telescope and SYSTEM Sounds. The roar while you fly is the Artemis II launch.

Phones and computers with little memory get smaller maps and a lighter space station.

## Credits

Satellite pictures and overlays: NASA GIBS. Events: NASA EONET. Weather: NASA POWER. Sun photos: SOHO and SDO through Helioviewer. Flares and storms: NASA CCMC DONKI. Paths, flybys, fireballs and asteroid orbits: NASA/JPL. Satellites: NASA SSCWeb. Mars photos: NASA/JPL-Caltech. Spacecraft models: NASA 3D Resources. Stars: ESA Gaia DR3 and Hipparcos, with names from Wikidata. This work has made use of data from the European Space Agency mission Gaia, processed by the Gaia Data Processing and Analysis Consortium. Close-up maps of the Moon and Mars: NASA Solar System Treks (LRO and Viking). Heights: LRO LOLA and MGS MOLA. Saturn's rings and Jupiter: NASA/JPL/Space Science Institute, Cassini. Planets of other stars: NASA Exoplanet Archive. Messier objects, the 2MASS Redshift Survey and gamma-ray bursts (Fermi and Compton): NASA HEASARC. Their distances: Wikidata. Nebula and galaxy photos: NASA Image and Video Library, from Hubble, Webb, Spitzer, GALEX, Herschel, WISE, Chandra and partners; each photo's NASA ID is in `scripts/build-deep-sky.py`. Map of the Milky Way: NASA/JPL-Caltech/R. Hurt (SSC/Caltech). Survey pictures of the same objects, through the hips2fits service of the CDS in Strasbourg: the Sloan Digital Sky Survey, the Digitized Sky Survey and Pan-STARRS1 (visible), WISE (infrared) and GALEX (ultraviolet). Sizes and tilts of galaxies: the Third Reference Catalogue of Bright Galaxies. Supernovae: the Asiago Supernova Catalogue, both through HEASARC. Gravitational waves: GWOSC, from LIGO, Virgo and KAGRA. Biology studies: NASA OSDR. Crewed flights: Wikidata.

### Music and sound

Every recording, who made it and where it comes from is in `src/sound/library.json`, and in the app under Archive, Sounds and music. All of them were shortened and brought to about the same loudness, and the quiet opening of Titan was turned up.

- Music by Scott Buckley ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)): [Titan](https://www.scottbuckley.com.au/library/titan/), [The Spaces Between](https://www.scottbuckley.com.au/library/the-spaces-between/), [Shadows and Dust](https://www.scottbuckley.com.au/library/shadows-and-dust/)
- Music by Stellardrone ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)): [Pale Blue Dot](https://archive.org/details/Stellardrone-InventTheUniverse-CC-BY), [Red Giant](https://archive.org/details/jamendo-122870), [Between the Rings](https://archive.org/details/jamendo-175965), [Approaching the Heliopause](https://archive.org/details/Stellardrone-InventTheUniverse-CC-BY), [Millions of Stars](https://archive.org/details/Stellardrone-InventTheUniverse-CC-BY), [An Ocean of Galaxies](https://archive.org/details/Stellardrone-InventTheUniverse-CC-BY), [Ultra Deep Field](https://archive.org/details/jamendo-122870)
- Original space audio recordings provided courtesy of NASA and The University of Iowa. https://space-audio.org/
- Pictures turned into sound: NASA/CXC/SAO/K. Arcand, SYSTEM Sounds (M. Russo, A. Santaguida), with a cello by Johnny Mok in one of them. The two from Webb: NASA, ESA, CSA, STScI, K. Arcand (CXC/SAO), M. Russo and A. Santaguida (SYSTEM Sounds)
- The Sun: ESA, NASA, A. Kosovichev, Stanford Experimental Physics Lab
- Mars: the microphones of Perseverance, NASA/JPL-Caltech with LANL, CNES, CNRS, ISAE-Supaéro and partners
- Launches and mission radio: NASA's Johnson and Kennedy space centres
- Gravitational waves: LIGO Scientific Collaboration, Virgo Collaboration and GWOSC ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
