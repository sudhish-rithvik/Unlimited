import { clamp, wrapAngle } from './math.ts'
import type { Road } from './road.ts'
import { KINDS, type Obstacle, type Traffic } from './traffic.ts'
import { forwardSpeed, type CarSpec, type Controls, type VehicleState } from './vehicle.ts'

/** Simple driver used behind the menu and in automated tests: keeps a lane, overtakes and slows for traffic. */
export class Driver {
  lane = 1

  control(v: VehicleState, spec: CarSpec, road: Road, traffic: Traffic, goal: number, others: Obstacle[] = []): Controls {
    const speed = Math.max(0, forwardSpeed(v)), lanes = Math.round(road.lanes(v.s + 60))
    let best = -1e9, chosen = this.lane, target = goal
    for (let lane = 0; lane < lanes; lane++) {
      let gap = 400, pace = goal, blocked = false
      const see = (s: number, d: number, pace2: number, length: number) => {
        const ds = s - v.s, room = (length + spec.length) / 2
        if (Math.abs(d - road.laneCentre(lane)) > 2.7) return
        if (ds > 0 && ds - room < gap) { gap = ds - room; pace = pace2 }
        if (Math.abs(ds) < room + 5 + Math.max(0, pace2 - speed) * 2 && lane !== this.lane) blocked = true
      }
      for (const c of traffic.cars) if (c.dir > 0) see(c.s, c.d, c.v, KINDS[c.kind].length)
      for (const o of others) see(o.s, o.d, o.v, o.length)
      const allowed = Math.min(goal, Math.sqrt(Math.max(0, pace * pace + 2 * 4.2 * Math.max(0, gap - 9 - pace * 0.45))))
      const score = blocked ? -1e8 : allowed - Math.abs(lane - this.lane) * 5 - lane * 0.4
      if (score > best) { best = score; chosen = lane; target = allowed }
    }
    if (Math.abs(v.d - road.laneCentre(this.lane)) < 1 || this.lane >= lanes) this.lane = Math.min(lanes - 1, chosen)
    const look = 9 + speed * 0.62, f = road.frame(v.s + look), d = road.laneCentre(this.lane)
    const angle = wrapAngle(Math.atan2(f.x + f.tz * d - v.x, f.z - f.tx * d - v.z) - v.yaw)
    const bend = Math.atan(2 * spec.wheelbase * Math.sin(angle) / look) * (1 + speed * speed / 900)
    const limit = Math.min(spec.steer, Math.atan(spec.wheelbase * spec.grip * 10 / Math.max(1, speed * speed)) + 0.045)
    const error = target - speed
    return { throttle: clamp(error * 0.25 + 0.25, 0, 1), brake: clamp(-error * 0.13 - 0.12, 0, 1), steer: clamp(bend / limit, -1, 1), handbrake: false, shift: 0 }
  }
}
