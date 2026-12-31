import { clamp, lerp, smoothstep } from './math.ts'

export const LANE = 3.75
export const MEDIAN_HALF = 2
/** Distance from the road axis to the inner edge line of either carriageway. */
export const INNER = 2.75
export const SHOULDER = 3
/** Grass between the pavement and the guardrail face. */
export const RAIL_OFFSET = 0.75
/** Half-width beyond the pavement that stays level before the embankment begins. */
export const VERGE = 3

export type RouteData = {
  key: string; name: string; ref: string; from: string; to: string; step: number; length: number; realKm: number
  x: number[]; y: number[]; z: number[]; lanes: [number, number][]; limits: [number, number][]
  exits: { s: number; name: string; ref?: string; kind?: string }[]
  /** Larger towns on the way, for the signs. */
  towns: { s: number; name: string }[]
  /** Which motorway each section belongs to. */
  refs: [number, string][]
  overpasses: { s: number; skew: number; width: number }[]
  /** Stretches with a roof over the whole motorway, from and to. */
  tunnels?: [number, number][]
  terrain: Grid; cover: Grid; attribution: string
}
export type Grid = { x: number; z: number; cell: number; w: number; h: number }
export type Frame = { x: number; y: number; z: number; tx: number; tz: number; grade: number; k: number; bank: number; lanes: number }
/** An exit road that leaves one carriageway, runs beside it and joins again. */
export type Slip = { from: number; to: number; side: 1 | -1; name: string }
/** Half the pavement width of an exit road, and its whole length. */
export const SLIP_HALF = 2.6, SLIP_LENGTH = 510
export type Projection = { s: number; d: number }

const HASH = 128

/**
 * One motorway axis with two mirrored carriageways. `s` runs along the axis and `d` is the
 * signed offset to the right of it, so forward traffic drives at d > 0 and oncoming at d < 0.
 */
export class Road {
  readonly data: RouteData
  readonly length: number
  readonly n: number
  private readonly step: number
  private readonly tx: Float64Array
  private readonly tz: Float64Array
  private readonly k: Float64Array
  private readonly lanesAt: Float64Array
  private readonly buckets = new Map<number, number[]>()

  constructor(data: RouteData) {
    this.data = data
    this.n = data.x.length
    this.step = data.step
    this.length = data.length
    const { x, z } = data, n = this.n
    this.tx = new Float64Array(n); this.tz = new Float64Array(n); this.k = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1)
      const dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz)
      this.tx[i] = dx / l; this.tz[i] = dz / l
    }
    const raw = new Float64Array(n)
    for (let i = 1; i < n - 1; i++) {
      // Positive curvature turns right.
      raw[i] = -(this.tx[i - 1] * this.tz[i + 1] - this.tz[i - 1] * this.tx[i + 1]) / (2 * this.step)
    }
    for (let i = 0; i < n; i++) {
      let sum = 0, weight = 0
      for (let j = -6; j <= 6; j++) {
        const w = 7 - Math.abs(j)
        sum += raw[clamp(i + j, 1, n - 2)] * w; weight += w
      }
      this.k[i] = sum / weight
    }
    this.lanesAt = new Float64Array(n)
    const runs = data.lanes
    for (let i = 0; i < n; i++) {
      const s = i * this.step
      let r = runs.length - 1
      while (r > 0 && runs[r][0] > s) r--
      // Carriageway width changes over a 160 m taper centred on the tagged change.
      let value = runs[r][1]
      if (r > 0) value = lerp(runs[r - 1][1], value, smoothstep(-80, 80, s - runs[r][0]))
      if (r < runs.length - 1 && runs[r + 1][0] - s < 80) value = lerp(value, runs[r + 1][1], smoothstep(-80, 80, s - runs[r + 1][0]))
      this.lanesAt[i] = value
    }
    this.planSlips()
    for (let i = 0; i < n; i++) {
      const key = this.key(Math.floor(x[i] / HASH), Math.floor(z[i] / HASH))
      const bucket = this.buckets.get(key)
      if (bucket) bucket.push(i); else this.buckets.set(key, [i])
    }
  }

  readonly slips: Slip[] = []
  private readonly slipAt = new Map<number, Slip>()
  /** Exit roads go where no bridge, tunnel or other exit road is in the way. */
  private planSlips() {
    const { exits, overpasses, tunnels = [] } = this.data, half = SLIP_LENGTH / 2
    for (const side of [1, -1] as const) {
      let last = -Infinity
      for (const e of exits) for (const shift of [0, -60, 60, -120, 120, -180, 180, -240, 240]) {
        const from = Math.round((e.s + shift - half) / 10) * 10, to = from + SLIP_LENGTH
        if (from < Math.max(150, last + 150) || to > this.length - 150) continue
        if (overpasses.some(o => o.s > from - 25 && o.s < to + 25) || tunnels.some(([a, b]) => b > from - 60 && a < to + 60)) continue
        const slip: Slip = { from, to, side, name: e.name }
        this.slips.push(slip); last = to
        for (let i = Math.floor(from / 10); i <= Math.floor(to / 10); i++) this.slipAt.set(i * 2 + +(side > 0), slip)
        break
      }
    }
  }

  /** Middle of the exit road at a place, in metres beyond the outer edge of the pavement. */
  slip(s: number, side: number): number | undefined {
    const slip = this.slipAt.get(Math.floor(s / 10) * 2 + +(side > 0))
    if (!slip || s < slip.from || s > slip.to) return undefined
    const t = Math.min(s - slip.from, slip.to - s)
    return -SLIP_HALF + 1.95 * smoothstep(0, 45, t) + 12.15 * smoothstep(125, 225, t)
  }
  /** Extra level width that an exit road needs beyond the pavement. */
  apron(s: number, side: number) { const c = this.slip(s, side); return c === undefined ? 0 : Math.max(0, c + SLIP_HALF) }

  private key(i: number, j: number) { return (i + 4096) * 16384 + j + 4096 }

  /** Interpolated axis position and direction. Distances outside the route continue straight. */
  frame(s: number, out = {} as Frame): Frame {
    const { x, y, z } = this.data
    const u = s / this.step
    const i = clamp(Math.floor(u), 0, this.n - 2), t = u - i, j = i + 1, h = this.step
    if (t < 0 || t > 1) {
      const e = t < 0 ? i : j, over = (t < 0 ? t : t - 1) * h
      const grade = (y[j] - y[i]) / h
      out.x = x[e] + this.tx[e] * over; out.z = z[e] + this.tz[e] * over; out.y = y[e] + grade * over
      out.tx = this.tx[e]; out.tz = this.tz[e]; out.grade = grade
    } else {
      const t2 = t * t, t3 = t2 * t
      const a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, c = 3 * t2 - 2 * t3, d = t3 - t2
      out.x = a * x[i] + b * h * this.tx[i] + c * x[j] + d * h * this.tx[j]
      out.z = a * z[i] + b * h * this.tz[i] + c * z[j] + d * h * this.tz[j]
      const gi = (y[j] - y[Math.max(0, i - 1)]) / (h * (i ? 2 : 1)), gj = (y[Math.min(this.n - 1, j + 1)] - y[i]) / (h * (j < this.n - 1 ? 2 : 1))
      out.y = a * y[i] + b * h * gi + c * y[j] + d * h * gj
      const da = (6 * t2 - 6 * t) / h, db = 3 * t2 - 4 * t + 1, dd = 3 * t2 - 2 * t
      out.grade = da * (y[i] - y[j]) + db * gi + dd * gj
      const tx = da * (x[i] - x[j]) + db * this.tx[i] + dd * this.tx[j]
      const tz = da * (z[i] - z[j]) + db * this.tz[i] + dd * this.tz[j]
      const l = Math.hypot(tx, tz)
      out.tx = tx / l; out.tz = tz / l
    }
    const f = clamp(t, 0, 1)
    out.k = lerp(this.k[i], this.k[j], f)
    out.bank = clamp(out.k * 40, -0.06, 0.06)
    out.lanes = lerp(this.lanesAt[i], this.lanesAt[j], f)
    return out
  }

  /** Pavement height relative to the axis at offset d: 2.5 % drainage fall, turning into superelevation in bends. */
  static crossfall(bank: number, d: number) {
    const u = d >= 0 ? bank : -bank
    return Math.abs(d) * (u >= 0 ? -Math.max(0.025, u) : -0.025 - u * 1.4167)
  }

  lanes(s: number) { return this.lanesAt[clamp(Math.round(s / this.step), 0, this.n - 1)] }
  /** Offset of the outer pavement edge. */
  edge(lanes: number) { return INNER + lanes * LANE + SHOULDER }
  laneCentre(lane: number) { return INNER + (lane + 0.5) * LANE }

  limit(s: number) {
    let value = 0
    for (const [from, v] of this.data.limits) if (s >= from) value = v
    return value
  }

  /** Nearest point on the axis, or undefined when farther than about `reach` metres. */
  project(px: number, pz: number, hint?: number, reach = 200): Projection | undefined {
    const { x, z } = this.data
    let best = -1, bestD = Infinity
    if (hint !== undefined) {
      const c = Math.round(hint / this.step)
      for (let i = Math.max(0, c - 6); i <= Math.min(this.n - 1, c + 6); i++) {
        const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2
        if (d < bestD) { bestD = d; best = i }
      }
      if (best < 0 || bestD > 80 ** 2) return this.project(px, pz, undefined, reach)
    } else {
      const r = Math.ceil(reach / HASH), ci = Math.floor(px / HASH), cj = Math.floor(pz / HASH)
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        const bucket = this.buckets.get(this.key(i, j))
        if (bucket) for (const q of bucket) {
          const d = (x[q] - px) ** 2 + (z[q] - pz) ** 2
          if (d < bestD) { bestD = d; best = q }
        }
      }
      if (best < 0 || bestD > (reach + 10) ** 2) return undefined
    }
    let s = best * this.step
    const f = scratch
    for (let i = 0; i < 3; i++) {
      this.frame(s, f)
      const along = (px - f.x) * f.tx + (pz - f.z) * f.tz
      const d = (px - f.x) * f.tz - (pz - f.z) * f.tx
      s += along / Math.max(0.2, 1 - f.k * d)
    }
    this.frame(s, f)
    return { s, d: (px - f.x) * f.tz - (pz - f.z) * f.tx }
  }

  /** The tunnel at a place on the road, or one that is at most `near` metres away. */
  tunnel(s: number, near = 0) { return this.data.tunnels?.find(([a, b]) => s >= a - near && s <= b + near) }

  /** Whether a guardrail stands beside the outer shoulder. Gaps appear on level ground and at exits. */
  outerRail(s: number, side: 1 | -1) {
    if (this.tunnel(s, 12)) return true
    if (this.slip(s, side) !== undefined) return false
    for (const e of this.data.exits) if (!e.kind && s > e.s - 60 && s < e.s + 60) return true
    const cell = Math.floor(s / 240)
    const v = Math.sin(cell * 91.7 + side * 13.1) * 43758.5453
    return v - Math.floor(v) < 0.72
  }
}

const scratch = {} as Frame
