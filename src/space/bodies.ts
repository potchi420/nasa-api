export type Kind = 'star' | 'planet' | 'dwarf' | 'moon' | 'craft' | 'asteroid' | 'comet' | 'satellite' | 'flyby' | 'distant' | 'exoplanet' | 'deep'

export interface Body {
  id: string
  name: string
  kind: Kind
  radiusKm: number
  parent?: string
  color: string
  texture?: string
  about: string
  /** Said when the surface map needs a caveat. */
  mapNote?: string
  facts?: [string, string][]
  /** Real size across, for things with a 3D model. */
  sizeM?: number
  model?: string
  /** A date worth jumping to when the object isn't around on the current one. */
  best?: string
  launched?: string
  /** What to ask NASA's image library for. */
  photos?: string
  aliases?: string
}

const moon = (id: string, name: string, parent: string, radiusKm: number, color: string, about: string, facts: [string, string][], mapNote?: string): Body =>
  ({ id, name, kind: 'moon', parent, radiusKm, color, texture: id, about, facts, mapNote, photos: `${name} moon ${parent}` })

const craft = (id: string, name: string, launched: string, sizeM: number, best: string, about: string, facts: [string, string][], model: string | undefined, photos: string, aliases?: string): Body =>
  ({ id, name, kind: 'craft', radiusKm: sizeM / 2000, sizeM, color: '#9fe0c4', launched, best, about, facts, model, photos, aliases })

export const BODIES: Body[] = [
  { id: 'sun', name: 'Sun', kind: 'star', radiusKm: 695_700, color: '#ffb43a', about: 'The star everything here goes around. It holds 99.8% of all the mass in the solar system.', facts: [['Across', '1.39 million km'], ['Surface', '5,500 °C'], ['Age', '4.6 billion years']], photos: 'Solar Dynamics Observatory sun' },
  { id: 'mercury', name: 'Mercury', kind: 'planet', radiusKm: 2439.7, color: '#b3a79b', texture: 'mercury', about: 'The smallest planet and the fastest. One day on Mercury, sunrise to sunrise, lasts two of its years.', facts: [['Across', '4,879 km'], ['Year', '88 days'], ['Moons', 'None']], photos: 'MESSENGER Mercury planet' },
  { id: 'venus', name: 'Venus', kind: 'planet', radiusKm: 6051.8, color: '#e8c17e', texture: 'venus', about: 'Hot enough to melt lead, under clouds of acid. It spins backwards, so slowly that a day is longer than its year.', mapNote: 'This is the ground as Magellan mapped it by radar. From outside you would only see cloud.', facts: [['Across', '12,104 km'], ['Year', '225 days'], ['Surface', '465 °C']], photos: 'Venus Magellan radar' },
  { id: 'earth', name: 'Earth', kind: 'planet', radiusKm: 6371, color: '#7db7ff', about: 'Home. Click anywhere on the globe to see the weather there that day.', facts: [['Across', '12,742 km'], ['Year', '365.26 days'], ['Speed around the Sun', '30 km/s']], photos: 'Earth from space' },
  { id: 'mars', name: 'Mars', kind: 'planet', radiusKm: 3389.5, color: '#e0794a', texture: 'mars', about: 'A cold desert with the tallest volcano we know of. Robots have worked here without a break since 2004.', facts: [['Across', '6,779 km'], ['Year', '687 days'], ['Day', '24 h 37 min']], photos: 'Mars planet surface' },
  { id: 'jupiter', name: 'Jupiter', kind: 'planet', radiusKm: 69_911, color: '#e0b48c', texture: 'jupiter', about: 'More than twice as heavy as all the other planets put together. A day here lasts under ten hours.', mapNote: "The clouds are mapped from Cassini's pictures. They change all the time.", facts: [['Across', '139,820 km'], ['Year', '11.9 years'], ['Day', '9 h 56 min']], photos: 'Jupiter Juno' },
  { id: 'saturn', name: 'Saturn', kind: 'planet', radiusKm: 58_232, color: '#ead6a0', texture: 'saturn', about: 'Its rings are 270,000 km across and in most places about 10 metres thick.', mapNote: 'The clouds are a typical view. They change all the time.', facts: [['Across', '116,460 km'], ['Year', '29.4 years'], ['Day', '10 h 33 min']], photos: 'Saturn Cassini rings' },
  { id: 'uranus', name: 'Uranus', kind: 'planet', radiusKm: 25_362, color: '#a6e0e2', about: 'It lies on its side, so each pole gets 42 years of sunlight and then 42 years of night.', mapNote: 'Drawn as plain haze, which is close to how Voyager 2 saw it.', facts: [['Across', '50,724 km'], ['Year', '84 years'], ['Visited', 'Once, in 1986']], photos: 'Uranus Voyager' },
  { id: 'neptune', name: 'Neptune', kind: 'planet', radiusKm: 24_622, color: '#6f9bf0', texture: 'neptune', about: 'The windiest place we know, with gusts over 2,000 km/h. It was found with maths before anyone saw it.', facts: [['Across', '49,244 km'], ['Year', '165 years'], ['Visited', 'Once, in 1989']], photos: 'Neptune Voyager' },
  { id: 'pluto', name: 'Pluto', kind: 'dwarf', radiusKm: 1188.3, color: '#d9b99b', texture: 'pluto', about: 'It has a heart-shaped plain of frozen nitrogen. It was the ninth planet from 1930 to 2006.', facts: [['Across', '2,377 km'], ['Year', '248 years'], ['Visited', 'Once, in 2015']], photos: 'Pluto New Horizons' },

  { ...moon('moon', 'Moon', 'earth', 1737.4, '#cfccc4', 'The only other place people have walked. Twelve have, all between 1969 and 1972.', [['Across', '3,475 km'], ['Distance', '384,400 km'], ['Drifts away', '3.8 cm a year']]), photos: 'Moon lunar surface' },
  moon('phobos', 'Phobos', 'mars', 11.1, '#9b8f85', 'A lump of rock that circles Mars three times a day. In about 50 million years it will crash or break into a ring.', [['Across', '22 km'], ['Orbit', '7 h 39 min']]),
  moon('deimos', 'Deimos', 'mars', 6.2, '#a99c90', "Mars's smaller moon. Gravity is so weak that a good jump could put you in orbit.", [['Across', '12 km'], ['Orbit', '30 hours']]),
  moon('io', 'Io', 'jupiter', 1821.6, '#e8d36c', 'The most volcanic place in the solar system, with hundreds of active volcanoes.', [['Across', '3,643 km'], ['Orbit', '1.8 days']]),
  moon('europa', 'Europa', 'jupiter', 1560.8, '#d9cbb5', 'An ice shell over an ocean that may hold twice as much water as Earth.', [['Across', '3,122 km'], ['Orbit', '3.6 days']]),
  moon('ganymede', 'Ganymede', 'jupiter', 2634.1, '#b7a893', 'The biggest moon there is, larger than Mercury.', [['Across', '5,268 km'], ['Orbit', '7.2 days']]),
  moon('callisto', 'Callisto', 'jupiter', 2410.3, '#8f8377', 'One of the most heavily cratered surfaces known.', [['Across', '4,821 km'], ['Orbit', '16.7 days']], 'Pale smooth areas were never photographed well.'),
  moon('enceladus', 'Enceladus', 'saturn', 252.1, '#f2f5f7', 'It sprays its hidden ocean into space through cracks near the south pole.', [['Across', '504 km'], ['Orbit', '33 hours']], 'The cloudy patches are filled in where this map has gaps.'),
  moon('rhea', 'Rhea', 'saturn', 763.8, '#c9c6c0', "Saturn's second-largest moon, made mostly of ice.", [['Across', '1,527 km'], ['Orbit', '4.5 days']]),
  moon('titan', 'Titan', 'saturn', 2574.7, '#e0a04c', 'The only moon with a thick atmosphere, and the only other place with lakes and rain. They are liquid methane.', [['Across', '5,149 km'], ['Orbit', '16 days']], 'Thick haze hides the ground, so this is what you would see.'),
  moon('iapetus', 'Iapetus', 'saturn', 734.5, '#a69a8c', 'One half is as dark as coal and the other as bright as snow.', [['Across', '1,469 km'], ['Orbit', '79 days']]),
  moon('titania', 'Titania', 'uranus', 788.4, '#b9b2ac', "Uranus's largest moon.", [['Across', '1,577 km'], ['Orbit', '8.7 days']], 'Only the southern half has been photographed. The rest is filled in.'),
  moon('oberon', 'Oberon', 'uranus', 761.4, '#a89c96', "Uranus's outermost large moon.", [['Across', '1,523 km'], ['Orbit', '13.5 days']], 'Only the southern half has been photographed. The rest is filled in.'),
  moon('triton', 'Triton', 'neptune', 1353.4, '#d8c7bf', 'It orbits backwards, which suggests Neptune caught it from farther out.', [['Across', '2,707 km'], ['Orbit', '5.9 days']], 'Voyager 2 saw only part of it. The rest is filled in.'),
  moon('charon', 'Charon', 'pluto', 606, '#a9a29b', 'Half as wide as Pluto. The two always keep the same face to each other.', [['Across', '1,212 km'], ['Orbit', '6.4 days']]),

  craft('voyager-1', 'Voyager 1', '1977-09-05', 3.7, '1980-11-12', 'The farthest thing people have ever made. It carries a gold record with greetings and music.', [['Flew past', 'Jupiter 1979, Saturn 1980'], ['Left the Sun\'s bubble', 'August 2012']], 'voyager', 'Voyager 1 spacecraft'),
  craft('voyager-2', 'Voyager 2', '1977-08-20', 3.7, '1989-08-25', 'The only spacecraft to have visited Uranus and Neptune.', [['Flew past', 'Jupiter, Saturn, Uranus, Neptune'], ['Left the Sun\'s bubble', 'November 2018']], 'voyager', 'Voyager 2 Neptune'),
  craft('pioneer-10', 'Pioneer 10', '1972-03-03', 2.9, '1973-12-04', 'The first spacecraft through the asteroid belt and past Jupiter. We last heard from it in 2003.', [['Flew past', 'Jupiter, December 1973']], 'pioneer', 'Pioneer 10 Jupiter'),
  craft('pioneer-11', 'Pioneer 11', '1973-04-06', 2.9, '1979-09-01', 'The first spacecraft to visit Saturn.', [['Flew past', 'Jupiter 1974, Saturn 1979']], 'pioneer', 'Pioneer 11 Saturn'),
  craft('new-horizons', 'New Horizons', '2006-01-19', 2.2, '2015-07-14', 'It took nine and a half years to reach Pluto and flew past in a few hours.', [['Flew past', 'Pluto 2015, Arrokoth 2019']], undefined, 'New Horizons Pluto'),
  craft('juno', 'Juno', '2011-08-05', 20, '2016-08-27', 'It loops over the poles of Jupiter and has taken the closest pictures of its clouds.', [['Reached Jupiter', 'July 2016']], 'juno', 'Juno Jupiter clouds'),
  craft('cassini', 'Cassini', '1997-10-15', 6.8, '2017-04-26', 'It spent 13 years at Saturn, dropped a lander on Titan, and ended by diving into the planet.', [['Reached Saturn', 'July 2004'], ['Ended', '15 September 2017']], 'cassini', 'Cassini Saturn'),
  craft('galileo', 'Galileo', '1989-10-18', 5.3, '1996-06-27', 'The first spacecraft to orbit Jupiter. It found signs of an ocean inside Europa.', [['Reached Jupiter', 'December 1995'], ['Ended', 'September 2003']], 'galileo', 'Galileo spacecraft Jupiter'),
  craft('webb', 'James Webb', '2021-12-25', 21, '2022-07-12', 'The largest space telescope. It sits 1.5 million km from Earth, behind a sunshield the size of a tennis court.', [['First pictures', '12 July 2022']], 'webb', 'James Webb Space Telescope image', 'jwst telescope'),
  craft('parker', 'Parker Solar Probe', '2018-08-12', 3, '2024-12-24', 'The fastest thing ever built. On 24 December 2024 it passed 6.1 million km from the Sun at 690,000 km/h.', [['Closest pass', '6.1 million km']], 'parker', 'Parker Solar Probe'),
  craft('rosetta', 'Rosetta', '2004-03-02', 32, '2014-11-12', 'It flew with comet 67P for two years and set down a lander on it.', [['Reached the comet', 'August 2014'], ['Ended', '30 September 2016']], 'rosetta', 'Rosetta comet 67P'),
  craft('roadster', "Elon Musk's Tesla", '2018-02-06', 4, '2018-02-08', 'A car with a dummy in the driving seat, sent past the orbit of Mars as a test load.', [['Launched on', 'The first Falcon Heavy']], undefined, 'Falcon Heavy', 'roadster starman'),
  craft('osiris-rex', 'OSIRIS-REx', '2016-09-09', 6.2, '2020-10-20', 'It touched the asteroid Bennu, took a scoop and brought it home. It is now on its way to Apophis.', [['Sample landed', '24 September 2023']], 'osiris-rex', 'OSIRIS-REx Bennu', 'apex'),
  craft('dawn', 'Dawn', '2007-09-27', 19.7, '2015-05-06', 'The first spacecraft to orbit two different worlds, Vesta and then Ceres.', [['Vesta', '2011 to 2012'], ['Ceres', '2015 to 2018']], 'dawn', 'Dawn Ceres'),
  craft('lucy', 'Lucy', '2021-10-16', 15.8, '2027-08-12', "On its way to the Trojans, asteroids that share Jupiter's path.", [['First Trojan', 'August 2027']], undefined, 'Lucy spacecraft Dinkinesh'),
  craft('bepicolombo', 'BepiColombo', '2018-10-20', 30, '2025-01-08', 'Two orbiters from Europe and Japan, travelling to Mercury together.', [['Flew past Mercury', 'Six times']], undefined, 'BepiColombo Mercury'),
  craft('soho', 'SOHO', '1995-12-02', 9.5, '2003-10-28', 'It has watched the Sun since 1996 and found over 5,000 comets on the side.', [['Where', '1.5 million km sunward of Earth']], 'soho', 'SOHO sun'),
  craft('stereo-a', 'STEREO-A', '2006-10-26', 6.5, '2011-02-06', 'It runs slightly ahead of Earth. With its twin it gave us the first view of the whole Sun at once.', [['Whole Sun seen', '6 February 2011']], 'stereo', 'STEREO sun'),
  craft('psyche', 'Psyche', '2023-10-13', 25, '2026-05-15', 'Heading for an asteroid that seems to be made largely of metal.', [['Arrives', '2029']], undefined, 'Psyche spacecraft'),
  craft('europa-clipper', 'Europa Clipper', '2024-10-14', 30.5, '2030-04-11', 'It will fly past Europa dozens of times to learn if its ocean could support life.', [['Arrives', 'April 2030']], undefined, 'Europa Clipper'),
  craft('messenger', 'MESSENGER', '2004-08-03', 4.2, '2011-03-18', 'The first spacecraft to orbit Mercury. It mapped the whole planet.', [['Reached Mercury', 'March 2011'], ['Ended', '30 April 2015']], 'messenger', 'MESSENGER Mercury'),
  craft('ulysses', 'Ulysses', '1990-10-06', 5.6, '1994-09-13', "It swung over the Sun's poles, where no spacecraft had been.", [['First polar pass', '1994']], 'ulysses', 'Ulysses spacecraft'),

  { id: 'ceres', name: 'Ceres', kind: 'dwarf', radiusKm: 469.7, color: '#a9a39c', about: 'The largest thing in the asteroid belt. Its bright spots are salt left behind by salty water.', mapNote: 'Drawn as plain rock.', facts: [['Across', '939 km'], ['Year', '4.6 years']], photos: 'Ceres Dawn Occator' },
  { id: 'vesta', name: 'Vesta', kind: 'asteroid', radiusKm: 262.7, color: '#b8aea2', about: 'The brightest asteroid. About one in twenty meteorites found on Earth came from here.', mapNote: 'Drawn as plain rock.', facts: [['Across', '525 km'], ['Year', '3.6 years']], photos: 'Vesta Dawn asteroid' },
  { id: 'eros', name: 'Eros', kind: 'asteroid', radiusKm: 8.4, color: '#b08d6a', best: '2001-02-12', about: 'The first asteroid a spacecraft orbited, and the first one landed on.', mapNote: 'Drawn as a plain rock, not its true peanut shape.', facts: [['Across', '34 km at its longest'], ['Year', '1.8 years']], photos: 'Eros NEAR Shoemaker asteroid' },
  { id: 'bennu', name: 'Bennu', kind: 'asteroid', radiusKm: 0.245, sizeM: 490, model: 'bennu', color: '#8f8a86', best: '2020-10-20', about: 'A pile of rubble half a kilometre wide. Pieces of it came to Earth in 2023 and hold the building blocks of life.', facts: [['Across', '490 m'], ['Year', '1.2 years']], photos: 'Bennu asteroid' },
  { id: 'apophis', name: 'Apophis', kind: 'asteroid', radiusKm: 0.17, color: '#a08f7d', best: '2029-04-13', about: 'On 13 April 2029 it will pass closer than our TV satellites, near enough to see without a telescope. It will miss.', mapNote: 'Drawn as a plain rock. Nobody has seen it up close yet.', facts: [['Across', '340 m'], ['Closest', '32,000 km above the ground']], photos: 'Apophis asteroid' },
  { id: 'halley', name: "Halley's Comet", kind: 'comet', radiusKm: 5.5, color: '#bfe3ff', best: '1986-02-09', about: 'It comes back about every 76 years. People have written it down since 240 BC.', facts: [['Last seen', '1986'], ['Next', 'July 2061']], photos: 'Halley comet' },
  { id: 'hale-bopp', name: 'Hale-Bopp', kind: 'comet', radiusKm: 30, color: '#bfe3ff', best: '1997-04-01', about: 'The great comet of 1997. It could be seen without a telescope for 18 months.', facts: [['Brightest', 'April 1997'], ['Next', 'Around the year 4385']], photos: 'Hale-Bopp comet' },
  { id: '67p', name: 'Comet 67P', kind: 'comet', radiusKm: 2, color: '#bfe3ff', best: '2014-11-12', about: 'The duck-shaped comet that Rosetta followed around the Sun.', facts: [['Across', '4 km'], ['Year', '6.4 years']], photos: 'comet 67P Churyumov Gerasimenko', aliases: 'churyumov gerasimenko' },
]

export const BODY = new Map(BODIES.map((b) => [b.id, b]))

export interface Site { name: string; body: 'moon' | 'mars'; lat: number; lon: number; from: string; to?: string; about: string }
export const SITES: Site[] = [
  { name: 'Apollo 11', body: 'moon', lat: 0.674, lon: 23.473, from: '1969-07-20', about: 'Neil Armstrong and Buzz Aldrin landed here while Michael Collins stayed in orbit.' },
  { name: 'Apollo 12', body: 'moon', lat: -3.012, lon: -23.422, from: '1969-11-19', about: 'Pete Conrad and Alan Bean landed within walking distance of an older robot probe.' },
  { name: 'Apollo 14', body: 'moon', lat: -3.646, lon: -17.471, from: '1971-02-05', about: 'Alan Shepard hit two golf balls here.' },
  { name: 'Apollo 15', body: 'moon', lat: 26.132, lon: 3.634, from: '1971-07-30', about: 'The first mission with a car.' },
  { name: 'Apollo 16', body: 'moon', lat: -8.973, lon: 15.5, from: '1972-04-21', about: 'The first landing in the lunar highlands.' },
  { name: 'Apollo 17', body: 'moon', lat: 20.191, lon: 30.772, from: '1972-12-11', about: 'The last time people stood on the Moon.' },
  { name: 'Luna 9', body: 'moon', lat: 7.08, lon: -64.37, from: '1966-02-03', about: 'The first soft landing on the Moon.' },
  { name: "Chang'e 4", body: 'moon', lat: -45.457, lon: 177.589, from: '2019-01-03', about: 'The first landing on the far side.' },
  { name: 'Chandrayaan-3', body: 'moon', lat: -69.373, lon: 32.319, from: '2023-08-23', about: "India's first Moon landing, near the south pole." },
  { name: 'Viking 1', body: 'mars', lat: 22.27, lon: -47.95, from: '1976-07-20', to: '1982-11-11', about: 'The first lander to work for long on Mars. It lasted six years.' },
  { name: 'Viking 2', body: 'mars', lat: 47.64, lon: 134.29, from: '1976-09-03', to: '1980-04-11', about: 'It photographed frost on the ground.' },
  { name: 'Pathfinder', body: 'mars', lat: 19.13, lon: -33.22, from: '1997-07-04', to: '1997-09-27', about: 'It bounced down on airbags and let out Sojourner, the first Mars rover.' },
  { name: 'Spirit', body: 'mars', lat: -14.57, lon: 175.47, from: '2004-01-04', to: '2010-03-22', about: 'Planned for 90 days, it worked for six years.' },
  { name: 'Opportunity', body: 'mars', lat: -1.95, lon: -5.53, from: '2004-01-25', to: '2018-06-10', about: 'It drove a marathon over 14 years.' },
  { name: 'Phoenix', body: 'mars', lat: 68.22, lon: -125.75, from: '2008-05-25', to: '2008-11-02', about: 'It dug up water ice.' },
  { name: 'Curiosity', body: 'mars', lat: -4.59, lon: 137.44, from: '2012-08-06', about: 'It is climbing a mountain inside Gale crater.' },
  { name: 'InSight', body: 'mars', lat: 4.5, lon: 135.62, from: '2018-11-26', to: '2022-12-15', about: 'It listened for marsquakes and heard over 1,300.' },
  { name: 'Perseverance', body: 'mars', lat: 18.44, lon: 77.45, from: '2021-02-18', about: 'It is collecting rocks in a dried-up river delta. A small helicopter came with it.' },
]
