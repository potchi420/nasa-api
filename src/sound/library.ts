import list from './library.json'

export type SoundId = keyof typeof list
/** A take plays now and then, a loop goes on for as long as you are there, a tune is a picture turned into notes. */
export type SoundKind = 'music' | 'loop' | 'take' | 'tune' | 'event' | 'flight'
export interface SoundInfo { kind: SoundKind; name: string; about?: string; by: string; licence?: string; page: string; seconds: number; /** Where the part that repeats starts, and how long it is. */ loop?: number[] }

/** Made by scripts/build-audio.py, together with the files. */
export const LIBRARY = list as unknown as Record<SoundId, SoundInfo>
export const SOUND_IDS = Object.keys(list) as SoundId[]
export const fileOf = (id: SoundId) => `/audio/${id}.mp3`
/** What to call it on screen. */
export const titleOf = (id: SoundId) => (LIBRARY[id].kind === 'music' ? `“${LIBRARY[id].name}” by ${LIBRARY[id].by}` : LIBRARY[id].name)
