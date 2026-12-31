import { lerp, wrapAngle } from './math.ts'

export type Mark = { s: number; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; speed: number; steer: number }
const KEYS = ['s', 'x', 'y', 'z', 'yaw', 'pitch', 'roll', 'speed', 'steer'] as const, FINE = [10, 100, 100, 100, 1e3, 1e3, 1e3, 10, 100]

/** The course of one drive, kept so that it can be shown as a ghost. Marks lie `STEP` seconds apart. */
export class Track {
  static readonly STEP = 0.2
  readonly marks: Mark[] = []
  get length() { return this.marks.length * Track.STEP }

  /** Call every tick; it keeps only what is needed. */
  record(time: number, m: Mark) { while (time >= this.length) this.marks.push({ ...m }) }

  at(time: number): Mark | undefined {
    const f = time / Track.STEP, i = Math.floor(f), a = this.marks[i], b = this.marks[i + 1]
    if (!a) return undefined
    if (!b) return a
    const t = f - i, out = { ...a }
    // After being put back on the road the car is suddenly elsewhere.
    if (Math.hypot(b.x - a.x, b.z - a.z) > 30) return t < 0.5 ? a : b
    for (const k of KEYS) out[k] = lerp(a[k], b[k], t)
    out.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t
    return out
  }

  /** When the drive first came as far as `s`, or undefined if it never did. */
  timeAt(s: number) {
    let lo = 0, hi = this.marks.length - 1
    if (hi < 1 || this.marks[hi].s < s) return undefined
    if (this.marks[0].s >= s) return 0
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.marks[m].s < s) lo = m; else hi = m }
    const a = this.marks[lo].s, b = this.marks[hi].s
    return (lo + (b > a ? (s - a) / (b - a) : 0)) * Track.STEP
  }

  /** Whole numbers, each as the difference to the mark before, which makes short text. */
  pack() {
    const last = KEYS.map(() => 0)
    return this.marks.flatMap(m => KEYS.map((k, i) => { const v = Math.round(m[k] * FINE[i]), d = v - last[i]; last[i] = v; return d }))
  }
  static unpack(list: unknown): Track | undefined {
    if (!Array.isArray(list) || list.length % KEYS.length || !list.every(Number.isFinite)) return undefined
    const t = new Track(), last = KEYS.map(() => 0)
    for (let i = 0; i < list.length; i += KEYS.length) t.marks.push(Object.fromEntries(KEYS.map((k, j) => [k, (last[j] += list[i + j] as number) / FINE[j]])) as Mark)
    return t
  }
}
