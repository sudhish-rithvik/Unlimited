import { clamp, lerp, noise2, smoothstep } from './math.ts'
import { Road, VERGE, type Frame, type Projection } from './road.ts'

export const COVER = { grass: 0, crop: 1, forest: 2, built: 3, water: 4, bare: 5 } as const

async function inflate(data: ArrayBuffer) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Ground elevation and land cover for a route, shaped so that the road sits in cuttings and on embankments. */
export class Terrain {
  readonly road: Road
  private readonly heights: Float32Array
  private readonly cover: Uint8Array

  private constructor(road: Road, heights: Float32Array, cover: Uint8Array) {
    this.road = road; this.heights = heights; this.cover = cover
  }

  static async load(road: Road, packed: ArrayBuffer) {
    const bytes = await inflate(packed)
    const g = road.data.terrain, c = road.data.cover, cells = g.w * g.h
    if (bytes.length !== cells * 2 + c.w * c.h) throw new Error('Terrain package does not match the route file.')
    const heights = new Float32Array(cells)
    for (let j = 0, i = 0; j < g.h; j++) {
      let value = 0
      for (let k = 0; k < g.w; k++, i++) {
        value = (value + bytes[i] + bytes[cells + i] * 256) & 65535
        heights[i] = value / 100
      }
    }
    return new Terrain(road, heights, bytes.subarray(cells * 2))
  }

  /** Elevation data, interpolated. */
  natural(x: number, z: number) {
    const g = this.road.data.terrain, a = this.heights
    const u = clamp((x - g.x) / g.cell - 0.5, 0, g.w - 1.001), v = clamp((z - g.z) / g.cell - 0.5, 0, g.h - 1.001)
    const i = Math.floor(u), j = Math.floor(v), p = j * g.w + i
    // A smooth weight hides the 16 m grid without another filter pass.
    let s = u - i, t = v - j
    s = lerp(s, s * s * (3 - 2 * s), 0.5); t = lerp(t, t * t * (3 - 2 * t), 0.5)
    return lerp(lerp(a[p], a[p + 1], s), lerp(a[p + g.w], a[p + g.w + 1], s), t)
  }

  coverAt(x: number, z: number) {
    const g = this.road.data.cover
    const i = clamp(Math.floor((x - g.x) / g.cell), 0, g.w - 1), j = clamp(Math.floor((z - g.z) / g.cell), 0, g.h - 1)
    return this.cover[j * g.w + i]
  }

  /** Share of one class around a point, sampled between the 8 m cells so that borders are soft. */
  coverShare(x: number, z: number, kind: number) {
    const g = this.road.data.cover
    const u = (x - g.x) / g.cell - 0.5, v = (z - g.z) / g.cell - 0.5
    const i = clamp(Math.floor(u), 0, g.w - 2), j = clamp(Math.floor(v), 0, g.h - 2)
    const s = clamp(u - i, 0, 1), t = clamp(v - j, 0, 1), p = j * g.w + i, c = this.cover
    return lerp(lerp(+(c[p] === kind), +(c[p + 1] === kind), s), lerp(+(c[p + g.w] === kind), +(c[p + g.w + 1] === kind), s), t)
  }

  /** Finished ground height next to and away from the road (not the pavement itself). */
  ground(x: number, z: number, at: Projection | undefined = this.road.project(x, z)) {
    const detail = (noise2(x / 47, z / 47, 3) - 0.5) * 2.2 + (noise2(x / 13, z / 13, 5) - 0.5) * 0.5
    const free = this.natural(x, z) + detail
    if (!at) return free
    const f = this.road.frame(at.s, frame)
    const edge = this.road.edge(f.lanes), side = Math.sign(at.d) || 1
    const shoulder = f.y + Road.crossfall(f.bank, side * edge)
    const out = Math.abs(at.d) - edge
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
    }
    return { y: this.ground(x, z, at), paved: false, at }
  }
}

const frame = {} as Frame
