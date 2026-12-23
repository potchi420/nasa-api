import type { Space } from '../space/engine'
import { getState, setState } from '../space/store'
import { heardAt, musicFor } from './cues'
import { LIBRARY, type SoundId } from './library'
import { forget, load, Player, type Playing } from './player'
import { around, entry, seat, toBar } from './score'

/** Nothing on the first screen, music and places while you look around, and the score during the film. */
export type Listening = 'quiet' | 'roam' | 'film'
const WAKING = ['pointerdown', 'pointerup', 'keydown', 'click'] as const
/** Seconds of peace after a recording, and before the first one at a new place. */
const REST = { take: 26, tune: 100, loop: 2 } as Record<string, number>, ARRIVE = 3
/** How far the music steps back. A picture turned into notes has its own key, so the two would clash. */
const UNDER: Record<string, number> = { tune: 0.05, take: 0.55, loop: 0.7, event: 0.28, launch: 0.42 }
const isVoice = (id: SoundId) => LIBRARY[id].kind === 'event' && LIBRARY[id].seconds < 20

/** Decides what is heard and when. The player does the playing. */
class Sound {
  private player: Player | null = null
  private space: Space | null = null
  private listening: Listening = 'quiet'
  private held = false
  private looked = 0
  private wanted: { id: SoundId | null; since: number } = { id: null, since: 0 }
  private place: { focus: string; turn: number; from: number } = { focus: '', turn: 0, from: 0 }
  private take: { focus: string; playing: Playing | null } | null = null
  private event: { ids: SoundId[]; playing: Playing | null; timer: number } | null = null
  private score: Playing | null = null
  private scoring = 0
  private showing = { id: '', lasts: 0, began: 0 }

  /** Browsers keep quiet until the first click or key, so this waits for one. */
  arm() {
    for (const type of WAKING) window.addEventListener(type, this.wake, { capture: true, passive: true })
    document.addEventListener('visibilitychange', this.apply)
    return () => {
      this.disarm()
      document.removeEventListener('visibilitychange', this.apply)
      this.player?.dispose()
      this.player = null
    }
  }
  private disarm() { for (const type of WAKING) window.removeEventListener(type, this.wake, { capture: true }) }
  attach(space: Space) {
    this.space = space
    space.frames.add(this.tick)
    return () => { space.frames.delete(this.tick); this.space = null }
  }

  private wake = () => {
    if (!getState().sound) return
    if (!this.player) { try { this.player = new Player() } catch { return this.disarm() } }
    if (!document.hidden && !this.held) void this.player.ctx.resume().then(() => { if (this.player?.ctx.state === 'running') this.disarm() })
    this.apply()
  }
  private apply = () => {
    const { sound, volume } = getState()
    this.player?.run(sound && !this.held && !document.hidden, volume * 0.9, this.listening === 'film' ? 0.25 : 0.9)
  }

  turn(on: boolean) {
    setState({ sound: on })
    try { localStorage.setItem('sound', on ? 'on' : 'off') } catch { /* Private windows may not keep anything. */ }
    if (on) this.wake()
    this.apply()
    // Turned on halfway through the film: come in where this scene would be by now.
    const { id, lasts, began } = this.showing
    if (on && this.listening === 'film' && id && !this.score) this.begin(entry(id, lasts) + ((this.space?.clock ?? began) - began) / 1000)
  }
  loudness(volume: number) {
    setState({ volume })
    try { localStorage.setItem('volume', String(volume)) } catch { /* As above. */ }
    this.apply()
  }

  /** Gets the film's music in early, so it starts with the picture. */
  prepare() {
    const slow = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
    if (getState().sound && !slow) { load('titan').catch(() => {}); load('flight').catch(() => {}) }
  }

  listen(to: Listening) {
    if (to === this.listening) return
    const film = this.listening === 'film'
    this.listening = to
    this.silence(0.8)
    if (to === 'film') { this.player?.music(null, 0.9); this.wanted = { id: null, since: 0 }; setState({ music: null }) }
    if (film) {
      this.scoring++
      if (this.score) this.player?.stop(this.score, 2.4)
      this.score = null
      this.showing.id = ''
      setState({ music: null })
      this.held = false
      forget('titan')
      this.apply()
    }
    this.mix(1.2)
  }
  /** Stops recordings, but not the music. */
  private silence(over: number) {
    this.stopEvent(over)
    if (this.take?.playing) this.player?.stop(this.take.playing, over)
    this.take = null
    if (getState().hearing) setState({ hearing: null })
  }
  private mix(over = 0.8) {
    const now = this.event?.playing?.id, here = this.take?.playing?.id
    const to = now ? (LIBRARY[now].kind === 'event' ? (isVoice(now) ? UNDER.event : UNDER.launch) : UNDER[LIBRARY[now].kind]) : here ? UNDER[LIBRARY[here].kind] : 1
    // The film's score carries the pictures, so it never disappears.
    this.player?.duck(this.listening === 'film' ? Math.max(0.36, to) : to, over)
  }

  private tick = () => {
    const { player, space } = this
    if (!player || !space || !getState().sound) return
    player.flight(this.listening === 'quiet' ? 0 : Math.max(space.rush, 0.5 * space.rewind), this.listening === 'film' ? 0.8 : 1.1)
    if (this.score && this.listening === 'film') { const to = around(this.showing.id, player.at(this.score)); if (to !== null) this.jump(to, 0.12) }
    const now = performance.now()
    if (now - this.looked < 260) return
    this.looked = now
    if (this.listening !== 'film') this.decide(player, space)
  }

  private decide(player: Player, space: Space) {
    const { focus, distance, day } = getState(), t = player.now, still = !space.flying, roam = this.listening === 'roam'
    const want = roam ? musicFor(focus, distance, space.deepInfo(focus)?.kind) : null
    if (want !== this.wanted.id) this.wanted = { id: want, since: t }
    // Not while flying, because you pass a lot of places on the way.
    if (want !== player.playingMusic && (!want || (still && t - this.wanted.since > 0.8))) { player.music(want, want ? 4.5 : 1); setState({ music: want }) }

    if (focus !== this.place.focus) this.place = { focus, turn: 0, from: 0 }
    if (!still) this.place.from = Math.max(this.place.from, t + ARRIVE)
    if (this.event) return
    const here = roam && still ? heardAt(focus, distance / (space.known(focus)?.radiusKm ?? 1), day) : null
    if (this.take) {
      if (this.take.focus !== focus || !here || here.level < 0.02) {
        if (this.take.playing) player.stop(this.take.playing, 1.4)
        this.take = null
        this.place.from = t + 2
        setState({ hearing: null })
        this.mix()
      } else if (this.take.playing) player.level(this.take.playing, here.level)
      return
    }
    if (!here || here.level < 0.08 || t < this.place.from) return
    const id = here.ids[this.place.turn++ % here.ids.length], take = (this.take = { focus, playing: null as Playing | null })
    load(id).then((buffer) => {
      if (this.take !== take) return
      take.playing = player.start(id, buffer, 'place', { level: here.level, fade: LIBRARY[id].kind === 'loop' ? 2.5 : 0.05 })
      take.playing.source.onended = () => {
        if (this.take !== take) return
        this.take = null
        this.place.from = player.now + (REST[LIBRARY[id].kind] ?? 20)
        setState({ hearing: null })
        this.mix(2)
      }
      setState({ hearing: id })
      this.mix()
    }).catch(() => { if (this.take === take) { this.take = null; this.place.from = player.now + 60 } })
  }

  /** Plays what something sounded like. More than one plays in turn. */
  play(ids: SoundId[], wait = 0) {
    if (!ids.length || !getState().sound) return
    this.wake()
    const { player } = this
    if (!player) return
    this.silence(0.5)
    const event = (this.event = { ids, playing: null as Playing | null, timer: 0 })
    const next = (i: number) => {
      const id = ids[i]
      if (!id) { this.event = null; this.place.from = Math.max(this.place.from, player.now + 10); setState({ hearing: null }); return this.mix(1.6) }
      load(id).then((buffer) => {
        if (this.event !== event) return
        const start = () => {
          if (this.event !== event) return
          const { kind } = LIBRARY[id], p = (event.playing = player.start(id, buffer, 'event', { fade: kind === 'loop' ? 1.5 : 0.02 }))
          p.source.onended = () => { if (this.event === event && event.playing === p) next(i + 1) }
          // A sound that never ends still has to make room.
          if (kind === 'loop') event.timer = window.setTimeout(() => player.stop(p, 2.4), 12_000)
          setState({ hearing: id })
          this.mix(0.5)
        }
        event.timer = window.setTimeout(start, i ? 450 : wait)
      }).catch(() => { if (this.event === event) next(i + 1) })
    }
    next(0)
  }
  stop() { this.stopEvent(); if (this.take) { this.silence(0.6); this.place.from = (this.player?.now ?? 0) + 40; this.mix() } }
  private stopEvent(over = 0.6) {
    const { event } = this
    if (!event) return
    this.event = null
    clearTimeout(event.timer)
    if (event.playing) this.player?.stop(event.playing, over)
    if (this.player) this.place.from = Math.max(this.place.from, this.player.now + 6)
    setState({ hearing: null })
    this.mix(1)
  }

  /** The film's own clock stopped, so the music waits with it. */
  hold(on: boolean) { this.held = on; this.apply() }

  /** Called as each scene of the film opens. */
  scene(id: string, lasts: number) {
    const again = this.showing.id === 'end', { player } = this
    this.showing = { id, lasts: lasts / 1000, began: this.space?.clock ?? 0 }
    this.stopEvent(1.3)
    if (!player || !getState().sound || this.listening !== 'film') return
    if (!this.score || again || id === 'back') return this.begin(entry(id, lasts / 1000))
    const to = seat(id, player.at(this.score))
    if (to !== null) this.jump(to, 0.4)
  }
  private begin(from: number) {
    const { player } = this, mine = ++this.scoring
    if (!player) return
    const old = this.score, began = player.now
    this.score = null
    if (old) player.stop(old, 0.9)
    setState({ music: 'titan' })
    load('titan').then((buffer) => {
      if (mine !== this.scoring || this.listening !== 'film') return
      // Late is fine: it comes in where it would have been by now.
      const late = player.now - began, at = from + late
      this.score = player.start('titan', buffer, 'score', { from: at, fade: late < 0.3 ? 0.02 : 1.6 })
    }).catch(() => {})
  }
  private jump(to: number, over: number) {
    const { player, score } = this
    if (!player || !score) return
    player.stop(score, over)
    this.score = player.start('titan', score.source.buffer!, 'score', { from: to, fade: 0.03 })
  }
  /** Is a bar about to start, so that a cut made now lands on it? Without music any moment is good. */
  onBar(lead: number): boolean {
    const { player, score } = this
    if (!player || !score || player.ctx.state !== 'running') return true
    const left = toBar(player.at(score) - player.lag)
    return left <= lead + 0.02 && left > lead - 0.2
  }
}

export const sound = new Sound()
