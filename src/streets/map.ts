import type { Scene, Vector3 } from 'three'
import type { TilesRenderer } from '3d-tiles-renderer'
import type { Spot } from './geo'

/** The daylight in the map's own directions. Everything but the two directions goes from 0 to 1: `direct` is sunlight on the ground, and `dusk` is 1 while the Sun is low. */
export interface Light { up: Vector3; sun: Vector3; direct: number; dusk: number; dark: number; bright: number }
export type MapState = 'loading' | 'ready' | 'failed'

/** What the view needs from a map of the Earth, whoever made it. */
export interface EarthMap {
  readonly kind: 'photos' | 'drawn'
  readonly scene: Scene
  readonly tiles: TilesRenderer
  readonly state: MapState
  update(): void
  /** Metres above the ball at a place, looking down from `top`. Null while nothing is known there yet. */
  heightAt(s: Spot, top?: number): number | null
  /** How many metres the piece found last can be off, which is also how coarse its picture still is. */
  readonly rough: number
  shine(light: Light): void
  dispose(): void
}
