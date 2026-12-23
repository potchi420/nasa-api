import { fileOf, LIBRARY, type SoundId } from './library'

/** Enough for everything up to 16 kHz, and a third less memory than what most speakers run at. */
const RATE = 32_000, KEPT = 7
const kept = new Map<SoundId, Promise<AudioBuffer>>()
let decoder: OfflineAudioContext | null = null

/** Fetches a sound and unpacks it. This works before anyone has clicked, so it can be ready in time. */
export function load(id: SoundId): Promise<AudioBuffer> {
  const have = kept.get(id)
  if (have) return have
  decoder ??= new OfflineAudioContext(2, 1, RATE)
  const coming = fetch(fileOf(id)).then((r) => { if (!r.ok) throw new Error(`Sound ${id}: ${r.status}`); return r.arrayBuffer() }).then((data) => decoder!.decodeAudioData(data))
  coming.catch(() => kept.delete(id))
  kept.set(id, coming)
  // Unpacked sound is big, so only the last few stay.
  for (const old of [...kept.keys()]) if (kept.size > KEPT && old !== id && old !== 'titan' && old !== 'flight') kept.delete(old)
  return coming
}
export const forget = (id: SoundId) => kept.delete(id)

export interface Playing { id: SoundId; source: AudioBufferSourceNode; gain: GainNode; began: number; from: number }
interface Deck { el: HTMLAudioElement; gain: GainNode; id: SoundId | null; timer: number }
export type Bus = 'score' | 'place' | 'event'

const NOTHING = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA='

/** Plays files, fades them and mixes them. Nothing in here makes a sound of its own. */
export class Player {
  readonly ctx = new AudioContext({ latencyHint: 'balanced' })
  private out = this.ctx.createGain()
  private under = this.ctx.createGain()
  private buses: Record<Bus, GainNode>
  private decks: Deck[] = []
  private places = new Map<SoundId, number>()
  private roar: { playing: Playing; filter: BiquadFilterNode; quiet: number } | 'coming' | null = null
  private volume = 0
  private live = false
  private fades = new WeakMap<AudioParam, { from: number; to: number; t0: number; t1: number }>()

  constructor() {
    const { ctx } = this
    this.out.gain.value = 0
    this.out.connect(ctx.destination)
    this.under.connect(this.out)
    const bus = (to: AudioNode) => { const g = ctx.createGain(); g.connect(to); return g }
    // Music goes quiet under everything else. The rest goes straight out.
    this.buses = { score: bus(this.under), place: bus(this.out), event: bus(this.out) }
    for (let i = 0; i < 2; i++) {
      const el = new Audio(), gain = ctx.createGain()
      el.loop = true
      el.preload = 'auto'
      gain.gain.value = 0
      ctx.createMediaElementSource(el).connect(gain).connect(this.under)
      this.decks.push({ el, gain, id: null, timer: 0 })
      // Phones only let an element play later if it once played during a tap.
      el.src = NOTHING
      void el.play().catch(() => {})
    }
  }

  /** What you hear lags a little behind the clock. */
  get now() { return this.ctx.currentTime }
  get lag() { return this.ctx.outputLatency || this.ctx.baseLatency || 0 }

  /** Browsers lose their place when a fade is cut short by the next one, so this keeps track of where each fade is. */
  private slide(p: AudioParam, to: number, over: number) {
    const t = this.now, f = this.fades.get(p) ?? { from: p.value, to: p.value, t0: t, t1: t }
    if (f.to === to && t < f.t1 && over >= f.t1 - t) return
    const from = t >= f.t1 ? f.to : f.from + (f.to - f.from) * ((t - f.t0) / (f.t1 - f.t0)), t1 = t + Math.max(0.01, over)
    p.cancelScheduledValues(0)
    p.setValueAtTime(from, t)
    p.linearRampToValueAtTime(to, t1)
    this.fades.set(p, { from, to, t0: t, t1 })
  }

  /** Turns everything up, or fades it out and lets the machine rest. */
  run(live: boolean, volume: number, over = 0.3) {
    if (live === this.live && volume === this.volume) return
    this.live = live
    this.volume = volume
    if (live) {
      void this.ctx.resume()
      for (const d of this.decks) if (d.id) void d.el.play().catch(() => {})
      this.slide(this.out.gain, volume, over)
    } else {
      this.slide(this.out.gain, 0, 0.2)
      setTimeout(() => { if (this.live) return; for (const d of this.decks) d.el.pause(); void this.ctx.suspend() }, 260)
    }
  }

  get playingMusic(): SoundId | null { return this.decks.find((d) => d.id && !d.timer)?.id ?? null }
  /** Fades from one piece into the next. Going back to a piece picks it up where it was. */
  music(id: SoundId | null, over: number) {
    const old = this.decks.find((d) => d.id && !d.timer)
    if ((old?.id ?? null) === id) return
    if (old) {
      this.slide(old.gain.gain, 0, over)
      if (old.id) this.places.set(old.id, old.el.currentTime)
      old.timer = window.setTimeout(() => { old.el.pause(); old.id = null; old.timer = 0 }, over * 1000 + 100)
    }
    if (!id) return
    const deck = this.decks.find((d) => d !== old)!
    clearTimeout(deck.timer)
    deck.timer = 0
    deck.id = id
    deck.el.src = fileOf(id)
    const at = this.places.get(id)
    if (at && at < LIBRARY[id].seconds - 20) deck.el.currentTime = at
    this.slide(deck.gain.gain, 0, 0)
    void deck.el.play().then(() => { if (deck.id === id && !deck.timer) this.slide(deck.gain.gain, 1, over) }).catch(() => { if (deck.id === id) deck.id = null })
  }
  /** How loud the music is under other sounds, from 0 to 1. */
  duck(to: number, over = 0.8) { this.slide(this.under.gain, to, over) }

  start(id: SoundId, buffer: AudioBuffer, bus: Bus | AudioNode, { level = 1, fade = 0.02, from = 0 } = {}): Playing {
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain(), t = this.now, { loop } = LIBRARY[id]
    source.buffer = buffer
    if (loop) { source.loop = true; source.loopStart = loop[0]; source.loopEnd = loop[0] + loop[1] }
    gain.gain.value = 0
    if (level) this.slide(gain.gain, level, fade)
    source.connect(gain).connect(typeof bus === 'string' ? this.buses[bus] : bus)
    source.start(t, loop ? loop[0] + from : from)
    return { id, source, gain, began: t, from }
  }
  stop(p: Playing, over: number) {
    this.slide(p.gain.gain, 0, over)
    try { p.source.stop(this.now + over + 0.05) } catch { /* It had already ended. */ }
  }
  level(p: Playing, to: number, over = 0.4) { if (Math.abs(to - (this.fades.get(p.gain.gain)?.to ?? 0)) > 0.01) this.slide(p.gain.gain, to, over) }
  at(p: Playing) { return p.from + this.now - p.began }

  /** A rocket launch, muffled at a crawl and wide open at full speed. */
  flight(rush: number, loud: number) {
    if (this.roar === 'coming') return
    if (!this.roar) {
      if (rush < 0.02 || !this.live) return
      this.roar = 'coming'
      load('flight').then((buffer) => {
        const filter = this.ctx.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 120
        filter.Q.value = 0.3
        filter.connect(this.out)
        this.roar = { playing: this.start('flight', buffer, filter, { level: 0, from: Math.random() * 12 }), filter, quiet: 0 }
      }).catch(() => { this.roar = null })
      return
    }
    const { playing, filter } = this.roar, t = this.now
    if (rush < 0.004) {
      if (!this.roar.quiet) this.roar.quiet = t
      playing.gain.gain.setTargetAtTime(0, t, 0.12)
      if (t - this.roar.quiet > 2) { playing.source.stop(); filter.disconnect(); this.roar = null }
      return
    }
    this.roar.quiet = 0
    playing.gain.gain.setTargetAtTime(loud * rush ** 1.3, t, 0.1)
    filter.frequency.setTargetAtTime(130 * 2 ** (5 * rush), t, 0.12)
    playing.source.playbackRate.setTargetAtTime(0.6 + 0.45 * rush, t, 0.15)
  }

  dispose() { for (const d of this.decks) { d.el.pause(); d.el.removeAttribute('src') } void this.ctx.close() }
}
