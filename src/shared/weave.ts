import { clamp } from './math.ts'
import { KINDS, type Traffic } from './traffic.ts'

export const WEAVE = {
  /** Seconds on the clock. */
  time: 180,
  /** Slowest speed that counts, in m/s, and slowest speed of the vehicle that is passed. */
  speed: 100 / 3.6, other: 40 / 3.6,
  /** Free space beside the car, in metres, at which a pass stops being close. */
  close: 1.6,
  /** Seconds between two passes that keep the chain alive. */
  chain: 6, most: 10,
}

/**
 * Points for driving through traffic: each vehicle counts once, when it is passed, by speed and by how close it was.
 * Passes in quick succession multiply, and a hard contact ends the chain. Slow driving and passing the same vehicle again give nothing.
 */
export class Weave {
  points = 0
  /** Multiplier, from 1. */
  chain = 1
  passes = 0
  close = 0
  best = 1
  private left = 0
  private readonly ahead = new Set<number>()
  private readonly done = new Set<number>()

  /** One tick. `speed` is along the road. Returns the points of a close pass, for display. */
  step(me: { s: number; d: number; speed: number; length: number; width: number }, traffic: Traffic, dt: number) {
    let shown = 0
    this.left -= dt
    if (this.left <= 0) this.chain = 1
    for (const car of traffic.cars) {
      if (car.dir < 0 || this.done.has(car.id)) continue
      const spec = KINDS[car.kind], gap = car.s - me.s, reach = (spec.length + me.length) / 2
      if (gap > reach) { if (gap < 120) this.ahead.add(car.id); continue }
      // Only a vehicle that was ahead before can be passed.
      if (gap > 0 || !this.ahead.delete(car.id)) continue
      this.done.add(car.id)
      if (me.speed < WEAVE.speed || car.v < WEAVE.other || car.loose || me.speed - car.v < 3) continue
      const room = Math.abs(car.d - me.d) - (spec.width + me.width) / 2
      if (room > 4.5) continue
      const near = clamp(1 - room / WEAVE.close, 0, 1), gain = Math.round(10 * (me.speed / 50) * (1 + near * 9) * this.chain)
      this.points += gain; this.passes++
      if (near > 0) { shown = gain; this.close++; this.left = WEAVE.chain; this.chain = Math.min(WEAVE.most, this.chain + 1); this.best = Math.max(this.best, this.chain) }
    }
    return shown
  }

  /** A contact that changed the speed by more than a scrape. */
  hit() { this.chain = 1; this.left = 0 }
}
