import type { SoundId } from '../sound/library'
import type { Space } from '../space/engine'
import type { Pin } from '../space/store'
import type { Caption, Maker, Scene } from './script'

/** How long a scene may wait for the day's data and then for the music, and how long the words take to fade, in ms. */
const PATIENCE = 5000, BEAT = 3300
export const FADE = 460

export interface Screen {
  scene(index: number, scene: Scene): void
  caption(caption: Caption | null): void
  pin(pin: Pin | null): void
  /** How much of a scene has been shown, from 0 to 1. */
  progress(index: number, share: number): void
  sound(ids: SoundId[]): void
  /** Would a cut a moment from now land on the beat? */
  onBeat(): boolean
  end(): void
}

/** Plays scenes one after another. It runs on the clock of the 3D view, so a pause stops the camera, time and the words together. */
export class Projector {
  private index = -1
  private scene: Scene | null = null
  private began = 0
  private next = 0
  private leaving = Infinity
  /** When this scene had everything and only waited for the beat. */
  private due = Infinity
  constructor(private space: Space, private makers: Maker[], private screen: Screen) { space.frames.add(this.tick) }

  play(index: number): void {
    // Some days have only one thing worth flying to, so a scene can turn out empty.
    const forward = index >= this.index ? 1 : -1
    let i = Math.max(0, index), scene: Scene | null = null
    for (; i >= 0 && i < this.makers.length; i += forward) { scene = this.makers[i](this.space); if (scene.lasts) break; this.screen.progress(i, 1); scene = null }
    if (!scene && i < 0) return this.play(0)
    if (!scene) { this.scene = null; return this.screen.end() }
    this.index = i
    this.scene = scene
    this.began = this.space.clock
    this.next = 0
    this.leaving = this.due = Infinity
    this.screen.caption(null)
    this.screen.scene(i, scene)
    this.tick()
  }
  step(by: 1 | -1) {
    // Early in a scene, going back means the one before it. Later on it means from the top.
    const back = by < 0 && this.space.clock - this.began > 2500
    this.play(back ? this.index : this.index + by)
  }

  private tick = () => {
    const scene = this.scene
    if (!scene) return
    const t = this.space.clock - this.began
    while (this.scene === scene && this.next < scene.cues.length && scene.cues[this.next].at <= t) {
      const cue = scene.cues[this.next++]
      cue.go?.(this.space)
      if (cue.caption !== undefined) this.screen.caption(cue.caption)
      if (cue.pin !== undefined) this.screen.pin(cue.pin)
      if (cue.sound) this.screen.sound(cue.sound)
    }
    this.screen.progress(this.index, Math.min(1, t / scene.lasts))
    if (this.due === Infinity && t >= scene.lasts - FADE && (!scene.until || scene.until() || t > scene.lasts + PATIENCE)) this.due = t
    if (this.leaving === Infinity && (this.screen.onBeat() ? this.due <= t : t > this.due + BEAT)) { this.leaving = t + FADE; this.screen.caption(null) }
    if (t >= this.leaving) this.play(this.index + 1)
  }

  dispose() { this.scene = null; this.space.frames.delete(this.tick) }
}
