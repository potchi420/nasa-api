/** Scroll and page state, read by the 3D world every frame. Mutable on purpose: no React renders while scrolling. */
export const stage = {
  /** 1 on the home view, 0 on a day. */
  home: 1,
  /** Each runs 0 to 1 as its part of the page scrolls by. */
  rewind: 0,
  dive: 0,
  globe: 0,
  now: Date.now(),
  target: Date.now(),
  /** What the world is showing right now. */
  time: Date.now(),
  /** Days of world time per real second, smoothed. */
  speed: 0,
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
