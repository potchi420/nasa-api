# The Sky on Your Day

A solar system you can fly through, on any date from 1900 to 2034. Pick a day and the planets, spacecraft, satellites and asteroids move to where they were. Earth shows that day's satellite picture, and the Sun shows that day's photo.

Type in a date and it plays as a short film first: back through the years to Earth on that day, on to the biggest things that happened, then after that day's light to the star it has just reached, and out past the galaxies. Everything in it is the live 3D world, so you can pause and look around.

Zoom in on Earth and you don't stop at the globe. You keep going until you stand in the street, in any city. Or type a place in the search box and fly there.

The music follows where you are and how far out you went. Get close to a planet and you hear what a spacecraft recorded there, and many days have their own sound, from Sputnik's beep to the Eagle landing. All of it is real recordings and music by people.

Built with React, three.js, Express and NASA's open data. There is no database.

## Run it

You need Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Copy `.env.example` to `.env` and add a free key from https://api.nasa.gov. Only the asteroid flybys need it.

The streets of Earth work without any key, on an open map with 3D buildings. To get Google's photographed 3D cities instead, make a free account at [Cesium ion](https://ion.cesium.com), add "Google Photorealistic 3D Tiles" to your assets, make a token that can only do `assets:read`, and put it in `.env` as `CESIUM_ION_TOKEN`. The free plan is for personal, non-commercial projects and covers 1,000 visits a month. When those are used up, the open map takes over.

| Command | What it does |
| --- | --- |
| `npm run dev` | Site on port 5173, API on port 3001 |
| `npm test` | Tests |
| `npm run build` | Type check and production build |
| `npm run data:paths` | Fetch the spacecraft, comet and asteroid paths again from JPL |
| `npm run data:archive` | Fetch the archive lists again (spacewalks, patents, software and so on) |
| `npm run data:belt` | Fetch the asteroid belt again |

Ten Python scripts prepare the heavy files from downloads listed at the top of each: `scripts/build-maps.py` (surface maps, terrain, clouds, rings), `scripts/build-stars.py` (stars and their planets), `scripts/build-deep-sky.py` (nebulae, clusters and galaxies), `scripts/build-deep-views.py` (the pictures and shapes that make 65 of those 3D), `scripts/build-milky-way.py` (our own galaxy), `scripts/build-cosmic.py` (gamma-ray bursts and gravitational waves), `scripts/build-audio.py` (music and recordings, needs ffmpeg), `scripts/build-landings.py` (the ground at the ten landing sites), `scripts/build-giants.py` (the clouds of the giant planets year by year, and the ground of Venus and Mercury) and `scripts/build-share.py` (fonts and small maps for link previews). `npx tsx scripts/build-share-home.ts` draws the preview picture of the front page.

## Controls

Drag to turn, scroll or pinch to zoom, click anything to fly to it. Click Earth to get the weather at that spot. Jupiter, Uranus and Neptune wear the clouds they had closest to your date. The bar at the bottom moves time. M turns sound off and on. Browsers stay silent until your first click.

On Earth, scroll all the way in to reach the streets. The spot under the pointer stays there while you zoom. Drag to move the map, and drag with the right mouse button, or with two fingers, to turn and tilt it. Close to the ground a drag looks around, a click goes there, and W, A, S and D walk. The search box finds any place on Earth as well as anything in space.

Close to Earth, the Moon or Mars, sharper pictures of the ground load for the part you are looking at. Zoom far out, or search for a star, to leave the solar system. Keep going and you leave the Milky Way too.

Galaxies and nebulae are 3D. Turn them, scroll until you are inside, or pick a place in the panel: black holes, star clusters, pulsars and 51 recorded supernovae, most with a button to the day they were seen. Most galaxies can also be seen in infrared and ultraviolet light.

You can go down to every planet. Mercury has the edge of a crater and a volcanic pit, Venus has the Venera 13 lander and a deep trench, Earth has the Grand Canyon, the Moon has three Apollo sites and Mars has both working rovers. Pick a place on the planet's page, or press "Stand there" on a day when something happened there. Then drag to look around, scroll to climb, click the ground to go there, or walk with W, A, S and D. Change the date and the rovers move along the routes they really drove.

Jupiter, Saturn, Uranus and Neptune have no ground, so there you fall through the clouds instead. It takes about four minutes, with the pressure and temperature read out on the way, and you can stop, scroll deeper or fly back up.

Links keep the date and the place, for example `/day/1989-08-25?at=voyager-2`, `/day/1969-07-20?land=apollo-11` or `/day/2026-06-24?place=48.8583,2.2945,750`, where the last number is how many metres away you are. Add `?film` to a day, as in `/day/1989-08-25?film`, and it opens with the film. While it plays, space pauses, the arrow keys change scenes and Escape ends it.

## How it is laid out

- `src/space` is the 3D engine. It works in real kilometres, with the camera at the centre so nothing shakes far from the Sun. `volume.ts` turns a picture into a shape with depth, in a worker, and `clouds.ts` draws it.
- `src/ground` is the ground you can land on, and the clouds you can fall into (`fall.ts`, with the air of each planet in `air.ts`). It works in metres around the landing site, from square tiles in five sizes, and hands over to the globe a few hundred kilometres up.
- `src/streets` is Earth up close. `streets.ts` moves the camera, in metres from the middle of the Earth, and shows one of two maps: Google's photos (`photo3d.ts`) or the open map (`openmap.ts`, painted by `paint.ts`). Google doesn't allow its map to be mixed with others, so there is only ever one of them.
- `src/space/weather.ts` knows which map of a giant planet belongs to which date, and how its winds blow.
- `src/day` turns a date into a list of things that happened, biggest first.
- `src/film` writes the film for a date, scene by scene, and plays it on the clock of the 3D view.
- `src/sound` picks what you hear from where you are and what happened that day, and keeps the film's cuts on the beat of its music.
- `src/ui` is the interface.
- `server` asks NASA for live data and keeps the key out of the browser. `server/share.ts` writes the headline and draws the picture that chat apps show for a link.
- `scripts` builds the files in `public/data`.

## API

`GET /api/day/YYYY-MM-DD/<source>` where source is `picture`, `asteroids`, `fireball`, `sun`, `events`, `mars`, `epic`, `satellites` or `discoveries`. The answer has a `status` of `exact`, `nearby` (from another day) or `none`.

`GET /api/share/YYYY-MM-DD/card.jpg` is the preview picture of a day. When a chat app opens a `/day/` link, `vercel.json` sends it to a small page with that picture and the headline. People get the app.

`GET /api/places?q=` finds places on Earth. `GET /api/streets` says if there is a Cesium token, and `/api/streets/pass` trades it for the address of Google's tiles, which works for a few hours. The token itself never leaves the server. Every pass counts as a visit, so it is only asked for when someone gets close to Earth, and never for other sites.

Also `GET /api/weather/YYYY-MM-DD?lat=&lon=`, `/api/archive/flybys` and `/api/archive/biology?q=`.

## What is real and what is not

Positions of planets and moons are calculated. Spacecraft paths come from JPL Horizons. Sizes and distances are to scale. Small asteroids are drawn as plain rocks, and craft without a light NASA model get a simple stand-in; the panel says so in both cases.

Mountains and craters on the Moon and Mars come from laser height maps and are to scale. At the landing sites the pictures show things down to about half a metre and the heights down to one to four. Pebbles, loose rocks and the astronaut are made up. The rovers stand where NASA's record puts them, and Ingenuity is drawn waiting near its rover while it still flew. Moon buggies and experiments left behind are not shown.

Google's Earth is made of photos taken from planes and satellites on many different days, so it doesn't change with your date. Only the light does: the Sun stands where it stood at that moment, and at night the photos are dimmed. On the open map, streets, outlines of buildings and hills are real, and many buildings have a measured height. The other heights are guesses, and the colours, windows and widths of roads are made up. Its picture of the ground is from 2016.

On Mercury the pictures show things down to about 30 metres and the heights down to about 80. On Venus radar saw the ground through the clouds: 75 metres in the pictures, 600 in the heights of Diana Chasma and about 5 kilometres at Venera 13. Anything finer, such as small craters, slabs and stones, is made up. The colours of Venus follow the photos of the Venera landers, and the lander itself is drawn after pictures of it. The Grand Canyon has photos from planes down to about half a metre and laser heights down to about one.

The air of the four giants follows the temperature at 1 bar from NASA's fact sheets, and warms on the way down like any well stirred air. That matches what Galileo's probe measured in Jupiter down to 23 bar. Nothing has gone deeper anywhere, and the panel says when a number is worked out instead of measured. Clouds lie where studies expect them, but their shapes and colours are made up.

The clouds of Jupiter, Saturn, Uranus and Neptune are real maps, from Hubble once a year or so, Cassini in 2000 and Voyager 2 in 1989, and the panel gives the date. Between those dates, and for all days before them, the nearest map stands in, so a storm can be in the wrong place. Their winds blow with the measured speeds, about 600 times faster than real time and less than that where they are strongest. Hubble can't see the poles well, so those are filled in from Cassini or from the bands next to them. Voyager 2 saw one side of Neptune, and the other side has only its bands. Venus is shown without its clouds, as radar saw the ground, in the usual made-up orange.

No single satellite sees all of Earth in a day until late 2015, so the strips it missed are filled from another satellite or a day or two either side; the panel says which. On days with no satellite photo, Earth wears the clouds of 20 March 2020. Stars are at their measured distances, but their sizes and temperatures are estimates and their surfaces are imagined. Their slow drift over the years is left out. Planets of other stars have measured sizes, years and distances where known, with NASA's estimates filling some gaps. Their looks, the tilt of their orbits and where they are along them are imagined.

The galaxies and nebulae, 65 of them, are lifted into 3D from real pictures, so from Earth's side they look like those pictures. A spiral galaxy's depth follows from how tilted it looks, though which edge is nearer is often a guess. For galaxies seen from the side, the arms are made up. Round galaxies are taken to be as deep as they are wide. Nobody has measured the depth of most nebulae in this detail, so theirs is a guess. Up close, the single stars and finest clouds are made up. The places inside are where they were measured, but drawn far bigger than they are, and what they look like is imagined. Colours include light eyes can't see. Star clusters are models of their kind. The Milky Way is NASA's map of it, painted from what telescopes measured from inside, because nobody has seen it from outside. The 43,423 faint galaxies are at real positions, with distances estimated from how fast they recede. Gamma-ray bursts are drawn in the right direction at a stand-in distance.

Space is silent. What you hear near planets are radio waves and other signals that spacecraft picked up, played through a speaker. The sounds of Mars, the launches and the voices are from real microphones. The pictures turned into notes were made by scientists at the Chandra telescope and SYSTEM Sounds. The roar while you fly is the Artemis II launch.

Phones and computers with little memory get smaller maps and a lighter space station.

## Credits

Earth up close: Google Maps, through Cesium ion, with the names of the photographers on the screen. The open map: [OpenFreeMap](https://openfreemap.org), [© OpenMapTiles](https://www.openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright). Its picture of the ground: NASA Blue Marble, and [EOxCloudless 2016](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Its heights: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, from [these sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Place search: [Photon](https://photon.komoot.io) by komoot, with OpenStreetMap data. Both maps are drawn with [3DTilesRendererJS](https://github.com/NASA-AMMOS/3DTilesRendererJS) by NASA's AMMOS programme.

Satellite pictures and overlays: NASA GIBS. Events: NASA EONET. Weather: NASA POWER. Sun photos: SOHO and SDO through Helioviewer. Flares and storms: NASA CCMC DONKI. Paths, flybys, fireballs and asteroid orbits: NASA/JPL. Satellites: NASA SSCWeb. Mars photos: NASA/JPL-Caltech. Spacecraft models: NASA 3D Resources. Mercury up close: NASA/Johns Hopkins APL/Arizona State University and USGS, from MESSENGER. Venus up close: NASA/JPL Magellan and USGS, with stereo heights by Herrick, Stahlke and Sharpton (2012). Grand Canyon: USGS 3D Elevation Program, USDA and USGS pictures through The National Map. Cloud depths: [Atreya and Wong (2005)](https://public.websites.umich.edu/~atreya/Chapters/2005_JovianCloud_Multiprobes.pdf), [Mousis and others (2014)](https://arxiv.org/abs/1404.4811) and [Irwin and others (2022)](https://arxiv.org/abs/2201.04516). Ground pictures of Jezero and Gale: NASA/JPL-Caltech/University of Arizona (HiRISE) and NASA/JPL-Caltech/MSSS (CTX), through NASA's Mars 2020 and Curiosity maps, with wider views and heights from USGS Astrogeology and ESA/DLR/FU Berlin (Mars Express). Rover routes: NASA/JPL-Caltech. Ground of the Apollo sites: NASA/GSFC/Arizona State University (LROC) and USGS Astrogeology, with heights from LROC, LOLA and Kaguya. Stars: ESA Gaia DR3 and Hipparcos, with names from Wikidata. This work has made use of data from the European Space Agency mission Gaia, processed by the Gaia Data Processing and Analysis Consortium. Close-up maps of the Moon and Mars: NASA Solar System Treks (LRO and Viking). Heights: LRO LOLA and MGS MOLA. Saturn's rings and Jupiter in 2000: NASA/JPL/Space Science Institute, Cassini. Neptune in 1989: NASA/JPL, Voyager 2. Venus: NASA/JPL, Magellan, and Mercury: NASA/Johns Hopkins APL/Carnegie Institution, MESSENGER, both through USGS Astrogeology. Giant planets in other years: this work used data acquired from the NASA/ESA HST Space Telescope, associated with OPAL program (PI: Simon, GO13937), and archived by the Space Telescope Science Institute, which is operated by the Association of Universities for Research in Astronomy, Inc., under NASA contract NAS 5-26555. All maps are available at http://dx.doi.org/10.17909/T9G593 ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Their colours were adjusted and gaps filled. Jupiter in 1995 and 1996: Hubble maps from the JTPS collection at the Mikulski Archive for Space Telescopes, https://doi.org/10.17909/t9-cfke-ps60. Fonts in the preview pictures: Anybody and Hanken Grotesk, under the SIL Open Font License. Planets of other stars: NASA Exoplanet Archive. Messier objects, the 2MASS Redshift Survey and gamma-ray bursts (Fermi and Compton): NASA HEASARC. Their distances: Wikidata. Nebula and galaxy photos: NASA Image and Video Library, from Hubble, Webb, Spitzer, GALEX, Herschel, WISE, Chandra and partners; each photo's NASA ID is in `scripts/build-deep-sky.py`. Map of the Milky Way: NASA/JPL-Caltech/R. Hurt (SSC/Caltech). Survey pictures of the same objects, through the hips2fits service of the CDS in Strasbourg: the Sloan Digital Sky Survey, the Digitized Sky Survey and Pan-STARRS1 (visible), WISE (infrared) and GALEX (ultraviolet). Sizes and tilts of galaxies: the Third Reference Catalogue of Bright Galaxies. Supernovae: the Asiago Supernova Catalogue, both through HEASARC. Gravitational waves: GWOSC, from LIGO, Virgo and KAGRA. Biology studies: NASA OSDR. Crewed flights: Wikidata.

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
