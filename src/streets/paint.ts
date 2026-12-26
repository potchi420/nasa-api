/** Paints streets, water and greens from OpenStreetMap over the satellite picture. */
export type Point = { x: number; y: number }
/** An entry of the map. */
export interface Feature { id?: unknown; extent?: number; properties: Record<string, unknown>; type: number; loadGeometry(): Point[][] }
export interface VectorTile { layers: Record<string, { length: number; feature(i: number): Feature }> }
type Colour = [number, number, number]
type Box = [number, number, number, number]
/** A feature that has been unpacked, with the box around it and the one around each of its lines. In a dense city thousands of houses can be one feature. */
interface Shape { properties: Record<string, unknown>; type: number; lines: Point[][]; boxes: Box[]; box: Box }

/** The box around some smaller ones. */
function around(all: Box[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const b of all) { box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]); box[2] = Math.max(box[2], b[2]); box[3] = Math.max(box[3], b[3]) }
  return box
}

// Unpacking a map tile is slow and one tile gets painted in many pieces, so it is done once for each tile.
const unpacked = new WeakMap<VectorTile, Map<string, Shape[]>>()
function shapesOf(tile: VectorTile, name: string): Shape[] {
  let layers = unpacked.get(tile)
  if (!layers) unpacked.set(tile, (layers = new Map()))
  let shapes = layers.get(name)
  if (!shapes) {
    shapes = []
    const l = tile.layers[name]
    for (let i = 0; l && i < l.length; i++) {
      const f = l.feature(i), lines = f.loadGeometry(), boxes = lines.map((line) => around(line.map((p): Box => [p.x, p.y, p.x, p.y])))
      shapes.push({ properties: f.properties, type: f.type, lines, boxes, box: around(boxes) })
    }
    layers.set(name, shapes)
  }
  return shapes
}

const rgba = ([r, g, b]: Colour, a: number) => `rgba(${r},${g},${b},${a.toFixed(3)})`
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

const COVER: Record<string, Colour> = { grass: [112, 134, 78], wood: [66, 96, 54], sand: [214, 196, 154], wetland: [92, 116, 88], farmland: [158, 152, 104], rock: [150, 143, 132], ice: [236, 241, 244] }
const USE: Record<string, Colour> = {
  residential: [160, 154, 143], suburb: [160, 154, 143], neighbourhood: [160, 154, 143], commercial: [168, 160, 150], retail: [170, 160, 148], industrial: [154, 153, 152], cemetery: [118, 138, 92], stadium: [122, 146, 90], pitch: [104, 146, 84], playground: [160, 160, 112],
  school: [172, 162, 138], university: [172, 162, 138], college: [172, 162, 138], hospital: [178, 166, 158], railway: [138, 134, 130], quarry: [172, 160, 140], military: [146, 148, 122], garages: [150, 148, 145],
}
const WATER: Colour = [52, 88, 108]

/** How wide each kind of road is in metres, how it is ordered, and its colour. */
export const ROADS: Record<string, { wide: number; order: number; fill: Colour; from: number }> = {
  motorway: { wide: 19, order: 9, fill: [116, 114, 113], from: 160 }, trunk: { wide: 16, order: 8, fill: [114, 113, 112], from: 120 }, primary: { wide: 13, order: 7, fill: [112, 111, 111], from: 70 }, secondary: { wide: 11, order: 6, fill: [110, 110, 110], from: 40 },
  tertiary: { wide: 9, order: 5, fill: [108, 108, 109], from: 24 }, minor: { wide: 6.5, order: 4, fill: [107, 107, 108], from: 12 }, busway: { wide: 7, order: 4, fill: [112, 106, 104], from: 12 }, service: { wide: 4, order: 3, fill: [118, 117, 116], from: 5 }, pier: { wide: 4, order: 3, fill: [170, 160, 144], from: 8 },
  track: { wide: 3, order: 2, fill: [156, 138, 110], from: 5 }, path: { wide: 2, order: 1, fill: [186, 178, 162], from: 2.4 }, rail: { wide: 3.2, order: 2, fill: [98, 92, 88], from: 14 }, transit: { wide: 3, order: 2, fill: [98, 92, 88], from: 10 },
}

/** Draws one map tile, or the part of it inside `view`. `unit` is how many metres one step of the tile is, and `dot` how many metres one dot of the picture is. */
export function paint(ctx: CanvasRenderingContext2D, tile: VectorTile, unit: number, dot: number, view: Box = [0, 0, 4096, 4096]) {
  // The widest road is 19 metres, and a bridge a little more.
  const edge = Math.max(16, dot * 2) / unit, [left, top, right, bottom] = [view[0] - edge, view[1] - edge, view[2] + edge, view[3] + edge]
  const seen = (b: Box) => b[0] < right && b[2] > left && b[1] < bottom && b[3] > top
  const each = (name: string, fn: (f: Shape) => void) => { for (const f of shapesOf(tile, name)) if (seen(f.box)) fn(f) }
  // Filling closes every outline by itself. Asking for that would take a browser many seconds, because it measures all of the shape again for each house.
  const trace = (f: Shape) => { ctx.beginPath(); f.lines.forEach((line, k) => { if (seen(f.boxes[k])) line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))) }) }
  const fill = (f: Shape, colour: Colour, a: number) => { trace(f); ctx.fillStyle = rgba(colour, a); ctx.fill('evenodd') }
  // The satellite picture has dots of ten metres, so closer than that the painted ground takes over.
  const ground = clamp((9 - dot) / 7, 0, 1) * 0.86
  if (ground > 0.01) {
    // Up close nothing is left of the picture but a blur, so there it goes away.
    ctx.fillStyle = rgba([150, 147, 134], ground * 0.62 + clamp((3 - dot) / 2, 0, 1) * 0.4)
    ctx.fillRect(0, 0, 4096, 4096)
    each('landuse', (f) => { const c = USE[f.properties.class as string]; if (c && f.type === 3) fill(f, c, ground * 0.8) })
    each('landcover', (f) => { const c = COVER[f.properties.class as string]; if (c && f.type === 3) fill(f, c, ground) })
    each('park', (f) => { if (f.type === 3) fill(f, COVER.grass, ground * 0.45) })
  }
  const wet = dot < 60 ? 0.55 + ground * 0.45 : 0
  if (wet) each('water', (f) => { if (f.type === 3 && f.properties.brunnel !== 'tunnel') fill(f, WATER, wet) })
  ctx.lineCap = ctx.lineJoin = 'round'
  if (dot < 12) each('waterway', (f) => {
    if (f.type !== 2 || f.properties.brunnel === 'tunnel') return
    trace(f)
    ctx.strokeStyle = rgba(WATER, 0.8); ctx.lineWidth = Math.max(dot, f.properties.class === 'river' ? 14 : 4) / unit; ctx.stroke()
  })
  if (dot < 12) each('aeroway', (f) => {
    const runway = f.properties.class === 'runway'
    if (f.type === 3) return fill(f, runway ? [92, 92, 94] : [140, 139, 137], 0.9)
    if (f.type !== 2) return
    trace(f)
    ctx.strokeStyle = rgba(runway ? [92, 92, 94] : [120, 119, 118], 0.95); ctx.lineWidth = (runway ? 45 : 18) / unit; ctx.stroke()
  })

  const lanes: { order: number; road: (typeof ROADS)[string]; shape: Shape; bridge: boolean; name: string }[] = []
  each('transportation', (f) => {
    const p = f.properties, name = p.class as string, road = ROADS[name]
    if (!road || p.brunnel === 'tunnel' || dot > road.from) return
    if (f.type === 3) return fill(f, [172, 166, 154], 0.8)
    if (f.type === 2) lanes.push({ order: road.order + (p.ramp ? -0.5 : 0) + (p.brunnel === 'bridge' ? 20 + Number(p.layer ?? 0) : 0), road: p.ramp ? { ...road, wide: road.wide * 0.55 } : road, shape: f, bridge: p.brunnel === 'bridge', name })
  })
  lanes.sort((a, b) => a.order - b.order)
  // From far away a road thinner than a dot is drawn one dot wide, but fainter.
  const stroke = (f: Shape, wide: number, colour: Colour, a: number) => {
    trace(f)
    const w = Math.max(wide, dot * 1.1)
    ctx.strokeStyle = rgba(colour, a * clamp((wide / w) * 1.5, 0.35, 1)); ctx.lineWidth = w / unit; ctx.stroke()
  }
  const street = (name: string) => !/^(path|track|rail|transit|pier)$/.test(name)
  // Pavements first, so that a crossing stays open.
  if (dot < 2.5) for (const l of lanes) if (street(l.name) && !l.bridge) stroke(l.shape, l.road.wide + (l.name === 'service' ? 1 : 4), [176, 171, 162], 0.95)
  for (const l of lanes) {
    if (l.bridge && dot < 5) { ctx.lineCap = 'butt'; stroke(l.shape, l.road.wide + 2.5, [196, 190, 180], 1); ctx.lineCap = 'round' }
    stroke(l.shape, l.road.wide, dot > 8 ? [206, 198, 182] : l.road.fill, dot > 8 ? 0.62 : 0.96)
  }
  if (dot < 0.9) for (const l of lanes) {
    if (!street(l.name) || l.name === 'service' || l.name === 'minor') continue
    trace(l.shape)
    ctx.setLineDash([3 / unit, 6 / unit]); ctx.lineCap = 'butt'
    ctx.strokeStyle = 'rgba(236,232,220,0.75)'; ctx.lineWidth = Math.max(dot, 0.2) / unit; ctx.stroke()
    ctx.setLineDash([]); ctx.lineCap = 'round'
  }
  // The 3D buildings stand on these.
  if (dot < 7) each('building', (f) => { if (f.type === 3) fill(f, [128, 122, 114], 0.8) })
}
