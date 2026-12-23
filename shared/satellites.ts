export interface SatelliteInfo { id: string; name: string; from: string; to: string; about: string; sizeM: number; model?: string }
const now = '2099-01-01'
/** Satellites the tracking service knows by date. Earlier in the list wins when more than nine were up. */
export const SATELLITES: SatelliteInfo[] = [
  { id: 'sputnik1', name: 'Sputnik 1', from: '1957-10-05', to: '1957-12-31', sizeM: 2.9, about: 'The first artificial satellite. It beeped for three weeks and burned up after three months.' },
  { id: 'artemis2orion', name: 'Artemis II', from: '2026-04-02', to: '2026-04-10', sizeM: 19, about: 'Orion carried four people around the Moon, the first to go there since 1972.' },
  { id: 'iss', name: 'International Space Station', from: '1998-11-21', to: now, sizeM: 109, model: 'iss', about: 'The largest thing people have built in space. Someone has lived aboard since November 2000.' },
  { id: 'mir', name: 'Mir', from: '1995-01-02', to: '2000-12-30', sizeM: 31, model: 'mir', about: 'The Soviet and Russian station that stayed in orbit for fifteen years.' },
  { id: 'chandra', name: 'Chandra', from: '1999-08-08', to: now, sizeM: 19.5, model: 'chandra', about: "NASA's X-ray telescope, on a long loop that takes it a third of the way to the Moon." },
  { id: 'alouette1', name: 'Alouette 1', from: '1965-01-02', to: '1972-12-30', sizeM: 3, about: "Canada's first satellite. It studied the upper atmosphere from above." },
  { id: 'isis1', name: 'ISIS 1', from: '1969-02-01', to: '1990-01-30', sizeM: 3, about: 'A Canadian and American satellite that studied the upper atmosphere.' },
  { id: 'imp8', name: 'IMP 8', from: '1973-10-31', to: '2006-10-01', sizeM: 1.6, about: 'It watched the solar wind from halfway to the Moon for 33 years.' },
  { id: 'de1', name: 'Dynamics Explorer 1', from: '1981-08-05', to: '1991-02-28', sizeM: 2, about: 'It took the first pictures of a whole ring of northern lights from space.' },
  { id: 'uars', name: 'UARS', from: '1991-09-16', to: '2005-12-14', sizeM: 10.7, about: 'It tracked the chemistry behind the ozone hole.' },
  { id: 'landsat7', name: 'Landsat 7', from: '1999-04-20', to: '2025-05-01', sizeM: 4.3, model: 'landsat7', about: 'It photographed the whole land surface every sixteen days.' },
  { id: 'aqua', name: 'Aqua', from: '2002-05-06', to: now, sizeM: 16.7, model: 'aqua', about: "One of the satellites behind this app's daily picture of Earth." },
  { id: 'sdo', name: 'Solar Dynamics Observatory', from: '2010-02-12', to: now, sizeM: 6, model: 'sdo', about: 'It has photographed the Sun every few seconds since 2010.' },
  { id: 'noaa20', name: 'NOAA-20', from: '2017-11-20', to: now, sizeM: 10, model: 'noaa20', about: "A weather satellite. Its camera takes most of this app's recent pictures of Earth." },
  { id: 'goes16', name: 'GOES-16', from: '2016-11-21', to: now, sizeM: 6.1, about: 'It hangs over one spot on the equator and films the weather below.' },
  { id: 'mms1', name: 'MMS 1', from: '2015-03-14', to: now, sizeM: 3.5, model: 'mms', about: "One of four craft that fly in formation through the edge of Earth's magnetic field." },
  { id: 'goes8', name: 'GOES-8', from: '1994-04-14', to: '2004-05-05', sizeM: 6, model: 'goes', about: 'A weather satellite that hung over the Americas.' },
  { id: 'yohkoh', name: 'Yohkoh', from: '1991-09-01', to: '2001-12-14', sizeM: 4, about: 'A Japanese satellite that filmed the Sun in X-rays.' },
  { id: 'xmm', name: 'XMM-Newton', from: '1999-12-12', to: now, sizeM: 10, about: "Europe's X-ray telescope." },
  { id: 'polar', name: 'Polar', from: '1996-02-25', to: '2008-04-28', sizeM: 2.4, model: 'polar', about: 'It looked down on the northern lights.' },
]
