import { clamp, lerp, noise2, smoothstep } from './math.ts'
import { Road, SLIP_HALF, VERGE, type Frame, type Projection } from './road.ts'

export const COVER = { grass: 0, crop: 1, forest: 2, built: 3, water: 4, bare: 5 } as const

/** Cells along one side of a stored block of heights; land cover has twice as many. */
const BLOCK = 64, SHIFT = 6, MASK = 63

async function inflate(data: ArrayBuffer) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Ground elevation and land cover for a route, shaped so that the road sits in cuttings and on embankments. */
export class Terrain {
  readonly road: Road
  // Only blocks near the road are stored in full. `block` gives their place, or -1 where just the averages are known.
  private readonly block: Int32Array
  private readonly wide: number
  private readonly high: number
  private readonly far: Uint16Array
  private readonly farCover: Uint8Array
  /** Centimetres. */
  private readonly heights: Uint16Array
  private readonly cover: Uint8Array

  private constructor(road: Road, bytes: Uint8Array) {
    this.road = road
    const g = road.data.terrain, blocks = (this.wide = Math.ceil(g.w / BLOCK)) * (this.high = Math.ceil(g.h / BLOCK))
    this.block = new Int32Array(blocks)
    let count = 0, at = blocks
    for (let i = 0; i < blocks; i++) this.block[i] = bytes[i] ? count++ : -1
    const size = BLOCK * BLOCK, cells = count * size
    if (bytes.length !== blocks * 4 + cells * 6) throw new Error('Terrain package does not match the route file.')
    this.farCover = bytes.subarray(at, at += blocks)
    this.far = new Uint16Array(blocks); for (let i = 0; i < blocks; i++) this.far[i] = bytes[at + i] + bytes[at + blocks + i] * 256
    at += blocks * 2
    this.heights = new Uint16Array(cells)
    // Every row of a block starts anew and holds differences.
    for (let i = 0, value = 0; i < cells; i++) { if (i % BLOCK === 0) value = 0; value = (value + bytes[at + i] + bytes[at + cells + i] * 256) & 65535; this.heights[i] = value }
    this.cover = bytes.slice(at + cells * 2)
  }

  static async load(road: Road, packed: ArrayBuffer) {
    return new Terrain(road, await inflate(packed))
  }

  private heightCell(i: number, j: number) {
    const b = this.block[(j >> SHIFT) * this.wide + (i >> SHIFT)]
    return b < 0 ? this.distant(i, j) : this.heights[(b << SHIFT * 2) + ((j & MASK) << SHIFT) + (i & MASK)] / 100
  }

  /** Smooth ground through the averages of the blocks. */
  private distant(i: number, j: number) {
    const u = clamp(i / BLOCK - 0.5, 0, this.wide - 1.001), v = clamp(j / BLOCK - 0.5, 0, this.high - 1.001), a = Math.floor(u), b = Math.floor(v), p = b * this.wide + a, h = this.far
    return lerp(lerp(h[p], h[p + 1], u - a), lerp(h[p + this.wide], h[p + this.wide + 1], u - a), v - b) / 100
  }

  private coverCell(i: number, j: number) {
    const p = (j >> SHIFT + 1) * this.wide + (i >> SHIFT + 1), b = this.block[p]
    return b < 0 ? this.farCover[p] : this.cover[(b << SHIFT * 2 + 2) + ((j & MASK * 2 + 1) << SHIFT + 1) + (i & MASK * 2 + 1)]
  }

  /** Elevation data, interpolated. */
  natural(x: number, z: number) {
    const g = this.road.data.terrain
    const u = clamp((x - g.x) / g.cell - 0.5, 0, g.w - 1.001), v = clamp((z - g.z) / g.cell - 0.5, 0, g.h - 1.001)
    const i = Math.floor(u), j = Math.floor(v)
    // A smooth weight hides the 16 m grid without another filter pass.
    let s = u - i, t = v - j
    s = lerp(s, s * s * (3 - 2 * s), 0.5); t = lerp(t, t * t * (3 - 2 * t), 0.5)
    return lerp(lerp(this.heightCell(i, j), this.heightCell(i + 1, j), s), lerp(this.heightCell(i, j + 1), this.heightCell(i + 1, j + 1), s), t)
  }

  coverAt(x: number, z: number) {
    const g = this.road.data.cover
    const i = clamp(Math.floor((x - g.x) / g.cell), 0, g.w - 1), j = clamp(Math.floor((z - g.z) / g.cell), 0, g.h - 1)
    return this.coverCell(i, j)
  }

  /** Share of one class around a point, sampled between the 8 m cells so that borders are soft. */
  coverShare(x: number, z: number, kind: number) {
    const g = this.road.data.cover
    const u = (x - g.x) / g.cell - 0.5, v = (z - g.z) / g.cell - 0.5
    const i = clamp(Math.floor(u), 0, g.w - 2), j = clamp(Math.floor(v), 0, g.h - 2)
    const s = clamp(u - i, 0, 1), t = clamp(v - j, 0, 1)
    return lerp(lerp(+(this.coverCell(i, j) === kind), +(this.coverCell(i + 1, j) === kind), s), lerp(+(this.coverCell(i, j + 1) === kind), +(this.coverCell(i + 1, j + 1) === kind), s), t)
  }

  /** Finished ground height next to and away from the road (not the pavement itself). */
  ground(x: number, z: number, at: Projection | undefined = this.road.project(x, z)) {
    const detail = (noise2(x / 47, z / 47, 3) - 0.5) * 2.2 + (noise2(x / 13, z / 13, 5) - 0.5) * 0.5
    const free = this.natural(x, z) + detail
    if (!at) return free
    const f = this.road.frame(at.s, frame)
    const edge = this.road.edge(f.lanes), side = Math.sign(at.d) || 1
    const shoulder = f.y + Road.crossfall(f.bank, side * edge)
    const wide = this.road.apron(at.s, side)
    if (wide && Math.abs(at.d) > edge && Math.abs(at.d) <= edge + wide) return shoulder - 0.06
    const out = Math.abs(at.d) - edge - wide
    const level = shoulder - 0.06 - clamp(out, 0, VERGE) * 0.07
    if (out <= VERGE) return level
    const t = out - VERGE
    const slope = t * 0.42 + 0.012 * t * t
    const delta = free - level
    // tanh gives a rounded crown and toe instead of a sharp crease.
    const shaped = level + slope * Math.tanh(delta / Math.max(slope, 0.01))
    return lerp(shaped, free, smoothstep(45, 170, t))
  }

  /** Height a wheel stands on: pavement between the outer edges, otherwise ground. */
  surface(x: number, z: number, hint?: number): { y: number; paved: boolean; at?: Projection } {
    const at = this.road.project(x, z, hint)
    if (at) {
      const f = this.road.frame(at.s, frame), edge = this.road.edge(f.lanes), d = Math.abs(at.d)
      if (d <= edge) return { y: f.y + Road.crossfall(f.bank, at.d), paved: d > 1.6, at }
      const c = this.road.slip(at.s, Math.sign(at.d))
      if (c !== undefined && Math.abs(d - edge - c) <= SLIP_HALF) return { y: f.y + Road.crossfall(f.bank, Math.sign(at.d) * edge), paved: true, at }
    }
    return { y: this.ground(x, z, at), paved: false, at }
  }
}

const frame = {} as Frame
