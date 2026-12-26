/** Below this many metres a dot is worth a second look. */
const LOW = -20

/**
 * The height pictures have broken dots where two surveys meet: thin lines and whole blocks, down to 24 kilometres below the sea.
 * Real ground and sea floor slope, but these drop straight down. This fills them in from their edges and returns how many it filled.
 * `h` is a square grid of heights in metres, close enough together (map level 12 and up) that no real cliff looks like this.
 */
export function mend(h: Float32Array, wide: number): number {
  const seen = new Uint8Array(h.length)
  const beside = (i: number, fn: (j: number) => void) => {
    const x = i % wide
    if (x > 0) fn(i - 1)
    if (x < wide - 1) fn(i + 1)
    if (i >= wide) fn(i - wide)
    if (i < h.length - wide) fn(i + wide)
  }
  let filled = 0
  for (let first = 0; first < h.length; first++) {
    if (seen[first] || h[first] > LOW) continue
    // Everything low that hangs together with this dot.
    const low = [first]
    let drop = 0, edges = 0
    seen[first] = 1
    for (let k = 0; k < low.length; k++) beside(low[k], (j) => {
      drop = Math.max(drop, Math.abs(h[j] - h[low[k]]))
      if (h[j] > LOW) edges++
      else if (!seen[j]) { seen[j] = 1; low.push(j) }
    })
    if (!edges || drop < (low.length > 12 ? 150 : 40)) continue
    filled += low.length
    for (const i of low) h[i] = NaN
    // From the edges inwards, each dot becomes the average of the good ones beside it.
    for (let left = low; left.length;) {
      const ready: [number, number][] = [], later: number[] = []
      for (const i of left) {
        let sum = 0, n = 0
        beside(i, (j) => { if (!Number.isNaN(h[j])) { sum += h[j]; n++ } })
        if (n) ready.push([i, sum / n]); else later.push(i)
      }
      for (const [i, mean] of ready) h[i] = mean
      left = later
    }
  }
  return filled
}
