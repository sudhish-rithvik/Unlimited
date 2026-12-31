import { clamp, random, smoothstep } from './math.ts'
import { INNER, LANE, type Road } from './road.ts'
import { collideBodies, type Body, type Impact } from './vehicle.ts'

export type Kind = 'hatch' | 'sedan' | 'estate' | 'suv' | 'van' | 'bus' | 'truck'
type KindSpec = { length: number; width: number; mass: number; wheels: number[]; radius: number; accel: number; speed: [number, number]; share: number }
/** Dimensions match the meshes built by pipeline/assets/traffic_shapes.py. Wheel positions are from the nose. */
export const KINDS: Record<Kind, KindSpec> = {
  hatch: { length: 4.12, width: 1.78, mass: 1220, wheels: [0.8, 3.4], radius: 0.315, accel: 1.6, speed: [112, 150], share: 0.21 },
  sedan: { length: 4.76, width: 1.84, mass: 1580, wheels: [0.87, 3.72], radius: 0.33, accel: 2.2, speed: [124, 190], share: 0.19 },
  estate: { length: 4.78, width: 1.84, mass: 1640, wheels: [0.87, 3.72], radius: 0.33, accel: 2, speed: [120, 180], share: 0.18 },
  suv: { length: 4.66, width: 1.9, mass: 1880, wheels: [0.88, 3.6], radius: 0.37, accel: 1.8, speed: [115, 160], share: 0.14 },
  van: { length: 5.9, width: 2, mass: 2500, wheels: [1.02, 4.68], radius: 0.35, accel: 1.2, speed: [105, 140], share: 0.1 },
  bus: { length: 12.4, width: 2.54, mass: 14500, wheels: [2.55, 9.1], radius: 0.48, accel: 0.7, speed: [95, 100], share: 0.03 },
  truck: { length: 16.4, width: 2.55, mass: 31000, wheels: [1.38, 4.35, 11.2, 12.5, 13.8], radius: 0.5, accel: 0.45, speed: [80, 89], share: 0.15 },
}
export const PAINT = ['#d9dadb', '#0d0f12', '#777c82', '#a9adb1', '#1c2c4a', '#6e1217', '#24292e', '#31576f', '#c8c5bb', '#3a4a3d', '#e8e8e6', '#8a2a1c']
export const CURTAIN = ['#16467c', '#1f5c43', '#9c1f1f', '#c9ccce', '#28343f', '#b0671b']

export type TrafficCar = {
  /** Damage to the front, rear, left and right, 0 to 1. Missing while unhurt. */
  harm?: [number, number, number, number]
  id: number; kind: Kind; dir: 1 | -1; lane: number; paint: number
  /** Distance along the road axis, signed offset from it, and speed along the direction of travel. */
  s: number; d: number; v: number; accel: number; desired: number
  /** -1 indicates towards the median, 1 towards the shoulder. */
  signal: number; drift: number; patience: number; headway: number; brake: boolean
  /** Set once a collision has thrown the vehicle out of lane control. */
  loose?: Body & { rest: number }
}
/** Something traffic must keep clear of: a player or an accident. */
export type Obstacle = { s: number; d: number; v: number; length: number; width: number }

export class Traffic {
  readonly cars: TrafficCar[] = []
  /** Vehicles per kilometre and lane. */
  density: number
  /** Below 1 in rain and fog, when everyone drives more slowly. */
  pace = 1
  readonly road: Road
  private readonly rand: () => number
  private nextId = 1
  behind = 450
  ahead = 1500

  constructor(road: Road, seed = 1, density = 9) { this.road = road; this.rand = random(seed); this.density = density }

  private pick(): Kind {
    let r = this.rand()
    for (const kind of Object.keys(KINDS) as Kind[]) { r -= KINDS[kind].share; if (r <= 0) return kind }
    return 'sedan'
  }

  private create(s: number, dir: 1 | -1, lanes: number) {
    const kind = this.pick(), spec = KINDS[kind], heavy = kind === 'truck' || kind === 'bus'
    const cruise = (spec.speed[0] + this.rand() * (spec.speed[1] - spec.speed[0])) / 3.6
    // Lane 0 is the fast lane beside the median; slower traffic keeps to the outer lanes.
    const pace = heavy ? 1 : 1 - smoothstep(30, 48, cruise) + (this.rand() - 0.5) * 0.7
    const lane = heavy ? lanes - 1 : clamp(Math.round(pace * (lanes - 1)), 0, lanes - 1)
    const car: TrafficCar = {
      id: this.nextId++, kind, dir, lane, paint: Math.floor(this.rand() * (kind === 'truck' ? CURTAIN : PAINT).length),
      s, d: dir * (INNER + (lane + 0.5) * LANE), v: cruise * 0.94, accel: 0, desired: cruise, signal: 0, drift: 0, patience: this.rand() * 3,
      headway: 0.9 + this.rand() * 0.8, brake: false,
    }
    if (kind === 'van' && car.paint % 2) car.paint = 0
    return car
  }

  private clear(car: TrafficCar, gap: number) {
    const length = KINDS[car.kind].length
    return this.cars.every(o => o.dir !== car.dir || Math.abs(o.d - car.d) > 2.4 || Math.abs(o.s - car.s) > (KINDS[o.kind].length + length) / 2 + gap)
  }

  /** Fills the area around the first positions before a race starts. Nothing is placed near the grid. */
  populate(s: number, clearZone = 90) {
    if (!this.density) return
    for (const dir of [1, -1] as const) {
      for (let at = s - this.behind; at < s + this.ahead; at += 1000 / this.density / Math.max(2, this.road.lanes(at)) * (0.6 + this.rand() * 0.8)) {
        if (at < 0 || at > this.road.length || dir === 1 && at > s - clearZone && at < s + clearZone) continue
        const car = this.create(at, dir, Math.round(this.road.lanes(at)))
        if (this.clear(car, 14)) this.cars.push(car)
      }
    }
  }

  step(dt: number, players: Obstacle[], focus: number[]) {
    this.stream(focus)
    // Sort once per direction so that neighbours are found without testing every pair.
    for (const dir of [1, -1] as const) {
      const row = this.cars.filter(c => c.dir === dir).sort((a, b) => (a.s - b.s) * dir)
      row.forEach((car, i) => { if (!car.loose) this.think(car, row, i, players, dt) })
    }
    for (const car of this.cars) if (car.loose) this.slide(car, dt); else this.move(car, dt)
  }

  /** Carries a vehicle on for a moment without any decisions. Browsers use it between messages from the server. */
  coast(car: TrafficCar, dt: number) {
    if (car.loose) this.slide(car, dt)
    else { car.s = clamp(car.s + car.v * car.dir * dt, 0, this.road.length); car.drift += dt }
  }

  /** Nearest vehicle ahead and behind in the strip between two offsets. */
  private neighbours(car: TrafficCar, row: TrafficCar[], index: number, players: Obstacle[], d: number, half: number) {
    let ahead = Infinity, aheadV = 0, behind = Infinity, behindV = 0
    const length = KINDS[car.kind].length
    const test = (s: number, od: number, v: number, l: number, w: number) => {
      if (Math.abs(od - d) > half + w / 2) return
      const gap = (s - car.s) * car.dir
      const clear = Math.abs(gap) - (l + length) / 2
      if (gap >= 0) { if (clear < ahead) { ahead = clear; aheadV = v } } else if (clear < behind) { behind = clear; behindV = v }
    }
    for (const step of [1, -1]) for (let i = index + step; i >= 0 && i < row.length; i += step) {
      const o = row[i], spec = KINDS[o.kind]
      if (Math.abs(o.s - car.s) > 260) break
      test(o.s, o.d, o.v, spec.length, spec.width)
      // A car part-way through a lane change blocks both lanes.
      if (o.signal && !o.loose) test(o.s, o.dir * this.road.laneCentre(o.lane), o.v, spec.length, spec.width)
    }
    for (const p of players) if (Math.abs(p.s - car.s) < 260) test(p.s, p.d, p.v * car.dir, p.length, p.width)
    return { ahead, aheadV, behind, behindV }
  }

  /** Intelligent Driver Model: acceleration for a gap and closing speed. */
  private follow(car: TrafficCar, desired: number, gap: number, leader: number) {
    const spec = KINDS[car.kind], comfortable = 2.4
    const free = spec.accel * (1 - (car.v / Math.max(1, desired)) ** 4)
    if (!Number.isFinite(gap)) return Math.max(free, -comfortable)
    const wanted = 2.5 + Math.max(0, car.v * car.headway + car.v * (car.v - leader) / (2 * Math.sqrt(spec.accel * comfortable)))
    return clamp(Math.min(free, spec.accel * (1 - (car.v / Math.max(1, desired)) ** 4 - (wanted / Math.max(gap, 0.4)) ** 2)), -8.5, spec.accel)
  }

  private think(car: TrafficCar, row: TrafficCar[], index: number, players: Obstacle[], dt: number) {
    const spec = KINDS[car.kind], heavy = car.kind === 'truck' || car.kind === 'bus'
    const lanes = Math.round(this.road.lanes(car.s + car.dir * 60)), limit = this.road.limit(car.s)
    const f = this.road.frame(car.s)
    // Slow down for bends and for posted limits.
    const desired = Math.min(car.desired * this.pace, limit ? limit / 3.6 * 1.06 : Infinity, Math.sqrt(3.2 / Math.max(1e-4, Math.abs(f.k))))
    const here = this.neighbours(car, row, index, players, car.d, 1.15)
    car.accel = this.follow(car, desired, here.ahead, here.aheadV)
    if (car.signal) {
      // Keep clear of the vehicle ahead in the new lane as well as the old one.
      const next = this.neighbours(car, row, index, players, car.dir * this.road.laneCentre(car.lane), 1.15)
      car.accel = Math.min(car.accel, this.follow(car, desired, next.ahead, next.aheadV))
    }
    car.patience -= dt
    if (car.lane >= lanes) { this.change(car, -1, row, index, players, desired, true) }
    else if (!car.signal && car.patience <= 0) {
      car.patience = 0.6 + this.rand() * 0.9
      const blocked = here.ahead < car.v * 3.2 && here.aheadV < desired - 1.5
      // German rule: overtake on the left and return to the right when it is free.
      if (blocked && car.lane > (heavy ? lanes - 2 : 0)) this.change(car, -1, row, index, players, desired, false)
      else if (car.lane < lanes - 1 && !blocked) this.change(car, 1, row, index, players, desired, false)
    }
    car.brake = car.accel < -0.9
    if (spec.length > 10) car.brake = car.accel < -0.5
  }

  private change(car: TrafficCar, side: -1 | 1, row: TrafficCar[], index: number, players: Obstacle[], desired: number, forced: boolean) {
    const lane = car.lane + side
    if (lane < 0 || car.signal) return
    const n = this.neighbours(car, row, index, players, car.dir * this.road.laneCentre(lane), 1.3)
    const time = forced ? 0.5 : side > 0 ? 2.2 : 1
    const safeBehind = n.behind > 5 + Math.max(0, n.behindV - car.v) * (forced ? 1.6 : 3.2) + car.v * time * 0.35
    const safeAhead = n.ahead > 5 + Math.max(0, car.v - n.aheadV) * 2.5 + car.v * time * 0.4
    if (!safeBehind || !safeAhead) return
    const gain = this.follow(car, desired, n.ahead, n.aheadV) - car.accel
    if (!forced && gain < (side < 0 ? 0.25 : -0.15)) return
    car.lane = lane; car.signal = side; car.drift = 0; car.patience = 3 + this.rand() * 4
  }

  private move(car: TrafficCar, dt: number) {
    car.v = Math.max(0, car.v + car.accel * dt)
    car.s += car.v * car.dir * dt
    const target = car.dir * this.road.laneCentre(car.lane), gap = target - car.d
    car.drift += dt
    if (car.signal) {
      // The indicator shows for 0.8 s before the car starts to move across.
      if (car.drift > 0.8) car.d += Math.sign(gap) * Math.min(Math.abs(gap), Math.min(1.35, 0.35 + Math.abs(gap) * 0.9, car.v * 0.12) * dt)
      if (Math.abs(gap) < 0.06) { car.signal = 0; car.drift = 0 }
    } else car.d += gap * Math.min(1, dt * 0.8)
  }

  private slide(car: TrafficCar, dt: number) {
    const b = car.loose!
    const speed = Math.hypot(b.vx, b.vz), slow = Math.min(speed, 6.2 * dt)
    if (speed > 0.01) { b.vx -= b.vx / speed * slow; b.vz -= b.vz / speed * slow }
    b.yawRate *= 1 - Math.min(1, dt * 1.4)
    b.x += b.vx * dt; b.z += b.vz * dt; b.yaw += b.yawRate * dt
    const at = this.road.project(b.x, b.z, car.s)
    if (at) {
      const edge = this.road.edge(this.road.lanes(at.s)) + 0.2, f = this.road.frame(at.s), abs = Math.abs(at.d)
      const wall = abs > edge ? edge : abs < 1.6 ? 1.6 : abs
      if (wall !== abs) {
        const side = Math.sign(at.d) || 1, shift = (wall - abs) * side
        b.x += f.tz * shift; b.z -= f.tx * shift
        const across = b.vx * f.tz - b.vz * f.tx
        b.vx -= f.tz * across * 1.25; b.vz += f.tx * across * 1.25
      }
      car.s = at.s; car.d = at.d; car.v = (b.vx * f.tx + b.vz * f.tz) * car.dir
    }
    car.brake = true
    if (speed < 0.3) b.rest += dt
  }

  /** Position and motion on the map, for drawing and for contact tests. */
  body(car: TrafficCar): Body {
    if (car.loose) return car.loose
    const f = this.road.frame(car.s), spec = KINDS[car.kind], stretch = 1 - f.k * car.d
    let yaw = Math.atan2(f.tx, f.tz) + (car.dir < 0 ? Math.PI : 0)
    if (car.signal && car.drift > 0.8) yaw += clamp((car.dir * this.road.laneCentre(car.lane) - car.d) * car.dir * 0.02, -0.03, 0.03)
    const v = car.v * car.dir * stretch
    return { x: f.x + f.tz * car.d, z: f.z - f.tx * car.d, yaw, vx: f.tx * v, vz: f.tz * v, yawRate: 0, mass: spec.mass, length: spec.length, width: spec.width }
  }

  /** Tests one body, such as a player's car, against nearby traffic. Struck vehicles lose lane control. */
  collide(body: Body, s: number, onHit: (impact: Impact, car: TrafficCar) => void) {
    for (const car of this.cars) {
      if (Math.abs(car.s - s) > 20) continue
      const other = { ...this.body(car) }, impact = collideBodies(body, other)
      if (!impact) continue
      // Light contact nudges the other driver; anything harder sends the vehicle sliding.
      if (impact.force / other.mass > 0.5 || car.loose) car.loose = { ...other, rest: 0 }
      this.mark(car, other, impact)
      onHit(impact, car)
    }
    // Loose vehicles can hit others.
    for (const car of this.cars) if (car.loose && Math.hypot(car.loose.vx, car.loose.vz) > 1) for (const o of this.cars) {
      if (o === car || Math.abs(o.s - car.s) > 18) continue
      const other = { ...this.body(o) }
      const impact = collideBodies(car.loose, other)
      if (!impact) continue
      o.loose = { ...other, rest: o.loose?.rest ?? 0 }
      this.mark(o, other, impact); this.mark(car, car.loose, impact)
    }
  }

  /** Remembers which side was hit and how hard: front, rear, left, right. */
  private mark(car: TrafficCar, b: Body, impact: Impact) {
    const spec = KINDS[car.kind], dx = impact.x - b.x, dz = impact.z - b.z, sin = Math.sin(b.yaw), cos = Math.cos(b.yaw)
    const x = (dx * cos - dz * sin) / spec.width, z = (dx * sin + dz * cos) / spec.length
    const side = Math.abs(z) > Math.abs(x) ? z > 0 ? 0 : 1 : x < 0 ? 2 : 3
    car.harm ??= [0, 0, 0, 0]
    car.harm[side] = Math.min(1, car.harm[side] + impact.closing / 22)
  }

  private stream(focus: number[]) {
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i]
      if (c.s < 0 || c.s > this.road.length || !focus.some(s => c.s > s - this.behind - 60 && c.s < s + this.ahead + 60) || (c.loose && c.loose.rest > 25 && !focus.some(s => Math.abs(s - c.s) < 150))) this.cars.splice(i, 1)
    }
    for (const s of focus) for (const dir of [1, -1] as const) {
      const lo = Math.max(0, s - this.behind), hi = Math.min(this.road.length, s + this.ahead), lanes = Math.max(2, Math.round(this.road.lanes(s)))
      const wanted = Math.floor((hi - lo) / 1000 * this.density * lanes)
      const have = this.cars.reduce((n, c) => n + +(c.dir === dir && c.s >= lo && c.s <= hi), 0)
      if (have >= wanted) continue
      // New vehicles appear only at the ends of the window, far outside any player's view of the road.
      for (const at of this.rand() < 0.75 ? [hi - 5, lo + 5] : [lo + 5, hi - 5]) {
        if (at < 1 || at > this.road.length - 1 || focus.some(q => at > q - this.behind + 20 && at < q + this.ahead - 20)) continue
        const car = this.create(at, dir, Math.max(2, Math.round(this.road.lanes(at))))
        // Behind the player only faster cars will ever arrive, and slower ones ahead will be met.
        if (dir === 1 && at === lo + 5) car.v = car.desired
        // Join at the pace of whoever is directly ahead.
        for (const o of this.cars) if (o.dir === dir && Math.abs(o.d - car.d) < 2.4 && (o.s - car.s) * dir > 0 && (o.s - car.s) * dir < 160) car.v = Math.min(car.v, o.v)
        if (this.clear(car, 25 + this.rand() * 30)) { this.cars.push(car); break }
      }
    }
  }
}
