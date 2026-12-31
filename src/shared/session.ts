import type { Road } from './road.ts'
import type { Terrain } from './terrain.ts'
import { Weave, WEAVE } from './weave.ts'
import { CONVOY, ENDURE, LIFE, span, trafficOf, type Run } from './routes.ts'
import { WEATHER, type Light, type Weather } from './weather.ts'
import { KINDS, Traffic, type Kind, type TrafficCar } from './traffic.ts'
import { applyDamage, CARS, carOf, collideBodies, collideRails, createVehicle, defaultAssists, forwardSpeed, idleControls, noDamage, speedOf, stepVehicle, TICK, type Assists, type Body, type CarSpec, type Controls, type Damage, type Impact, type VehicleState } from './vehicle.ts'

export const SEATS = 8
export type Phase = 'lobby' | 'countdown' | 'race' | 'results'

/** Slows to a stop and stays there. Holding the brake alone would select reverse once the car stands. */
export function halt(v: VehicleState, brake: number, steer = 0): Controls {
  const rolling = forwardSpeed(v) > 1.5
  return { ...idleControls(), steer, brake: rolling ? brake : 0, handbrake: !rolling }
}

/** One tick of a player's car. The browser runs exactly this ahead of the server. */
export function stepPlayer(v: VehicleState, spec: CarSpec, controls: Controls, assists: Assists, terrain: Terrain, finished: boolean, wet = 0): Impact | undefined {
  stepVehicle(v, spec, finished ? halt(v, 0.6, controls.steer) : controls, assists, terrain, wet)
  const rail = collideRails(v, spec, terrain.road)
  if (rail && !finished && applyDamage(v.damage, rail, spec.mass)) v.eliminated = true
  return rail
}

export type Player = {
  id: string; name: string; paint: string; spec: CarSpec; ready: boolean; connected: boolean; left: boolean
  v: VehicleState; assists: Assists
  queue: { seq: number; controls: Controls }[]; ack: number; credit: number; waiting: number
  /** Race time at the finish, or 0. */
  finish: number; penalty: number; top: number; hits: number; watch: number; weave: Weave
}
/** A contact to show and hear: who, where on the car (right, forward) and the speed lost. */
export type Hit = [player: number, x: number, z: number, delta: number, rail: 0 | 1]

/** The race as the server knows it. Contains no networking. */
export class Session {
  phase: Phase = 'lobby'
  run: Run = 'sprint'
  density = 1
  weather: Weather = 'clear'
  light: Light = 'evening'
  players: Player[] = []
  traffic: Traffic
  tick = 0
  /** Seconds since the start signal; negative during the countdown. */
  time = 0
  hits: Hit[] = []
  /** Metres a convoy has driven together. */
  together = 0
  private firstFinish = 0
  readonly terrain: Terrain
  readonly road: Road

  constructor(terrain: Terrain) { this.terrain = terrain; this.road = terrain.road; this.traffic = new Traffic(this.road, 1, 13) }

  get span() { return span(this.road, this.run) }

  add(id: string, name: string, paint: string) {
    const p: Player = {
      id, name, paint, spec: CARS[0], ready: false, connected: true, left: false, v: createVehicle(CARS[0], this.terrain, this.span[0], this.road.laneCentre(1)), assists: defaultAssists(),
      queue: [], ack: 0, credit: 0, waiting: 0, finish: 0, penalty: 0, top: 0, hits: 0, watch: -1, weave: new Weave(),
    }
    this.players.push(p)
    return p
  }

  /** Changes a player's car. Only between races. */
  choose(p: Player, car: unknown) { p.spec = carOf(car) }

  /** A convoy needs company. */
  get enough() { return this.run !== 'convoy' || this.players.filter(p => !p.left).length > 1 }

  start(seed: number) {
    this.players = this.players.filter(p => !p.left)
    const [from] = this.span, lanes = Math.round(this.road.lanes(from))
    this.traffic = new Traffic(this.road, seed, 13 * trafficOf(this.run, this.density))
    this.traffic.pace = WEATHER[this.weather].pace
    this.traffic.populate(from, 110)
    this.players.forEach((p, i) => {
      p.v = createVehicle(p.spec, this.terrain, from + 32 - Math.floor(i / 2) * 9, this.road.laneCentre(Math.max(0, lanes - 1 - i % 2)))
      Object.assign(p, { queue: [], ack: 0, credit: 0, waiting: 0, finish: 0, penalty: 0, top: 0, hits: 0, watch: -1, ready: false, weave: new Weave() })
    })
    this.phase = 'countdown'; this.time = -3.6; this.firstFinish = 0; this.hits = []; this.together = 0
  }

  lobby() { this.phase = 'lobby'; this.players = this.players.filter(p => !p.left) }

  /** Accepts inputs in order; repeated or older ones are dropped, and the queue cannot grow without end. */
  input(p: Player, seq: number, controls: Controls) {
    if (this.phase !== 'race' || seq <= (p.queue.at(-1)?.seq ?? p.ack)) return
    p.queue.push({ seq, controls })
    if (p.queue.length > 90) p.queue.shift()
  }

  /** Puts a car back on the outer lane at rest, for five seconds on the clock. */
  recover(p: Player) {
    if (this.phase !== 'race' || p.finish || p.v.eliminated || speedOf(p.v) > 12) return false
    const { damage, heat, s } = p.v, at = Math.max(5, Math.min(this.road.length - 5, s))
    p.v = createVehicle(p.spec, this.terrain, at, this.road.laneCentre(Math.round(this.road.lanes(at))) - 0.3)
    p.v.damage = damage; p.v.heat = heat; p.penalty += 5
    return true
  }

  step() {
    if (this.phase === 'lobby' || this.phase === 'results') return
    this.tick++; this.time += TICK
    if (this.phase === 'countdown' && this.time >= 0) { this.phase = 'race'; this.time = 0 }
    const racing = this.phase === 'race', present = this.players.filter(p => !p.left)
    if (racing) for (const p of present) this.drive(p)
    this.traffic.step(TICK, present.map(p => { const f = this.road.frame(p.v.s); return { s: p.v.s, d: p.v.d, v: p.v.vx * f.tx + p.v.vz * f.tz, length: p.spec.length, width: p.spec.width } }), present.map(p => p.v.s))
    if (!racing) return
    const bodies = present.map(p => bodyOf(p.v, p.spec))
    present.forEach((p, i) => this.traffic.collide(bodies[i], p.v.s, impact => this.struck(p, impact)))
    for (let i = 0; i < present.length; i++) for (let j = i + 1; j < present.length; j++) {
      if (Math.abs(present[i].v.s - present[j].v.s) > 12) continue
      const a = bodies[i], b = bodies[j], impact = collideBodies(a, b)
      if (!impact) continue
      const dx = impact.x - b.x, dz = impact.z - b.z, sin = Math.sin(b.yaw), cos = Math.cos(b.yaw)
      this.struck(present[i], impact)
      this.struck(present[j], { ...impact, angle: Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos) })
    }
    present.forEach((p, i) => {
      const { v } = p, b = bodies[i], end = this.span[1]
      v.x = b.x; v.z = b.z; v.vx = b.vx; v.vz = b.vz; v.yawRate = b.yawRate
      p.top = Math.max(p.top, speedOf(v))
      if (this.run === 'weave' && !p.finish && !v.eliminated) {
        const f = this.road.frame(v.s)
        p.weave.step({ s: v.s, d: v.d, speed: v.vx * f.tx + v.vz * f.tz, length: p.spec.length, width: p.spec.width }, this.traffic, TICK)
        if (this.time >= WEAVE.time) p.finish = this.time
      }
      if (!p.finish && !v.eliminated && v.s >= end) { p.finish = this.time + p.penalty; this.firstFinish ||= this.time }
    })
    if (this.run === 'life') {
      const alive = present.filter(p => !p.finish && !p.v.eliminated), lead = Math.max(...alive.map(p => p.v.s))
      for (const p of alive) if (lead - p.v.s > LIFE.behind) p.v.eliminated = true
      // The last car on the road wins; alone it is a drive for distance.
      if (present.length > 1 && present.filter(p => !p.v.eliminated).length === 1) { const last = present.find(p => !p.v.eliminated)!; last.finish ||= this.time; this.phase = 'results' }
    }
    if (this.run === 'convoy') {
      const driving = present.filter(p => !p.finish && !p.v.eliminated).sort((a, b) => a.v.s - b.v.s), last = driving[0], close = driving.length > 1 && driving.at(-1)!.v.s - last.v.s <= CONVOY
      if (close) this.together += Math.max(0, forwardSpeed(last.v)) * TICK
      // Sent in the same place as the points of a weaving race.
      for (const p of present) { p.weave.points = Math.round(this.together); p.weave.chain = close ? 2 : 1 }
    }
    if (this.run === 'endure' && this.time >= ENDURE) this.phase = 'results'
    // Over when nobody is still racing, or 90 seconds after the winner.
    if (!present.some(p => !p.finish && !p.v.eliminated) || this.firstFinish && this.time > this.firstFinish + 90) this.phase = 'results'
  }

  /**
   * One queued input moves the car by one tick. `credit` grows with server time, so sending more inputs than
   * time allows gains nothing. After a gap a few inputs are collected first, which hides uneven arrival.
   */
  private drive(p: Player) {
    p.credit = Math.min(15, p.credit + 1)
    if (p.waiting && p.queue.length < 3) {
      // Without news for a quarter of a second the car rolls on by itself, braking.
      if (++p.waiting > 15) { p.credit = 0; this.move(p, halt(p.v, 0.3)) }
      return
    }
    p.waiting = 0
    for (let n = 0; p.queue.length && p.credit >= 1 && (n === 0 || p.queue.length > 6); n++) {
      const next = p.queue.shift()!
      p.credit--; p.ack = next.seq
      this.move(p, next.controls)
    }
    if (!p.queue.length) p.waiting = 1
  }

  private move(p: Player, controls: Controls) {
    const rail = stepPlayer(p.v, p.spec, controls, p.assists, this.terrain, p.finish > 0, WEATHER[this.weather].wet)
    if (rail) this.note(p, rail)
  }

  private struck(p: Player, impact: Impact) {
    if (!p.finish && applyDamage(p.v.damage, impact, p.spec.mass)) p.v.eliminated = true
    this.note(p, impact)
  }

  private note(p: Player, impact: Impact) {
    const delta = impact.force / p.spec.mass, { v } = p
    if (delta < 0.4) return
    p.hits++
    if (delta > 1) p.weave.hit()
    if (this.run === 'life' && delta > LIFE.contact && !p.finish) p.v.eliminated = true
    const dx = impact.x - v.x, dz = impact.z - v.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw)
    if (this.hits.length < 64) this.hits.push([this.players.indexOf(p), dx * cos - dz * sin, dx * sin + dz * cos, delta, impact.kind === 'rail' ? 1 : 0])
  }

  /** Finishers by time, then everyone else by distance. */
  ranking() {
    return this.players.map((_, i) => i).sort((a, b) => {
      const p = this.players[a], q = this.players[b]
      if (this.run === 'weave') return q.weave.points - p.weave.points || q.v.s - p.v.s
      return p.finish && q.finish ? p.finish - q.finish : p.finish ? -1 : q.finish ? 1 : q.v.s - p.v.s
    })
  }
}

export const bodyOf = (v: VehicleState, spec: CarSpec): Body => ({ x: v.x, z: v.z, yaw: v.yaw, vx: v.vx, vz: v.vz, yawRate: v.yawRate, mass: spec.mass, length: spec.length, width: spec.width })

// Wire format: plain number arrays, because field names would be sent twenty times a second.

const PLAIN = ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'vx', 'vy', 'vz', 'yawRate', 'pitchRate', 'rollRate', 'steer', 'rpm', 'gear', 'shifting', 'throttle', 'brake', 's', 'd', 'heat'] as const
const HURT = Object.keys(noDamage()) as (keyof Damage)[]
export function packState(v: VehicleState): number[] {
  const out = PLAIN.map(k => v[k] as number)
  out.push(+v.eliminated, ...HURT.map(k => v.damage[k]))
  for (const w of v.wheels) out.push(w.omega, w.angle, w.load, w.ground, w.slip, w.skid, +w.paved)
  return out
}
export function unpackState(a: number[]): VehicleState {
  let i = 0
  const v = {} as VehicleState
  for (const k of PLAIN) v[k] = a[i++]
  v.eliminated = a[i++] === 1
  v.damage = noDamage(); for (const k of HURT) v.damage[k] = a[i++]
  v.wheels = [0, 1, 2, 3].map(() => ({ omega: a[i++], angle: a[i++], load: a[i++], ground: a[i++], slip: a[i++], skid: a[i++], paved: a[i++] === 1 }))
  return v
}

/** What others need to draw a player's car. */
export type Other = { index: number; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; vx: number; vz: number; yawRate: number; steer: number; rpm: number; gear: number; brake: number; s: number; d: number; speed: number; out: boolean; finished: boolean; left: boolean; damage: Damage; points: number; chain: number }
const round = (n: number, k: number) => Math.round(n * k)
export function packOther(p: Player, index: number): number[] {
  const { v } = p
  return [index, round(v.x, 1000), round(v.y, 1000), round(v.z, 1000), round(v.yaw, 1e4), round(v.pitch, 1e4), round(v.roll, 1e4), round(v.vx, 100), round(v.vz, 100), round(v.yawRate, 1e3), round(v.steer, 1e3), round(v.rpm, 1), v.gear, round(v.brake, 10), round(v.s, 100), round(v.d, 100), round(forwardSpeed(v), 100), +v.eliminated + 2 * +(p.finish > 0) + 4 * +p.left,
    ...[v.damage.front, v.damage.rear, v.damage.left, v.damage.right, Math.max(v.damage.engine, v.damage.cooling * 0.7)].map(h => round(h, 100)), p.weave.points, p.weave.chain]
}
export const unpackOther = (a: number[]): Other => ({
  index: a[0], x: a[1] / 1000, y: a[2] / 1000, z: a[3] / 1000, yaw: a[4] / 1e4, pitch: a[5] / 1e4, roll: a[6] / 1e4, vx: a[7] / 100, vz: a[8] / 100, yawRate: a[9] / 1e3, steer: a[10] / 1e3,
  rpm: a[11], gear: a[12], brake: a[13] / 10, s: a[14] / 100, d: a[15] / 100, speed: a[16] / 100, out: (a[17] & 1) > 0, finished: (a[17] & 2) > 0, left: (a[17] & 4) > 0,
  damage: { ...noDamage(), front: a[18] / 100, rear: a[19] / 100, left: a[20] / 100, right: a[21] / 100, engine: a[22] / 100 }, points: a[23], chain: a[24],
})

const KIND = Object.keys(KINDS) as Kind[]
export function packCar(c: TrafficCar): number[] {
  const out = [c.id, KIND.indexOf(c.kind) + (c.dir < 0 ? 8 : 0) + (c.brake ? 16 : 0) + (c.signal + 1) * 32 + c.lane * 128 + (c.loose ? 1024 : 0) + (c.harm ? 2048 : 0), c.paint, round(c.s, 100), round(c.d, 100), round(c.v, 100), round(Math.min(c.drift, 9), 10)]
  if (c.loose) { const b = c.loose; out.push(round(b.x, 100), round(b.z, 100), round(b.yaw, 1e3), round(b.vx, 100), round(b.vz, 100), round(b.yawRate, 1e3)) }
  if (c.harm) out.push(...c.harm.map(h => round(h, 100)))
  return out
}
export function unpackCar(a: number[]): TrafficCar {
  const f = a[1], kind = KIND[f & 7], spec = KINDS[kind]
  const c: TrafficCar = {
    id: a[0], kind, dir: f & 8 ? -1 : 1, brake: (f & 16) > 0, signal: ((f >> 5) & 3) - 1, lane: (f >> 7) & 7, paint: a[2], s: a[3] / 100, d: a[4] / 100, v: a[5] / 100, drift: a[6] / 10,
    accel: 0, desired: a[5] / 100, patience: 0, headway: 1,
  }
  let i = 7
  if (f & 1024) c.loose = { x: a[i++] / 100, z: a[i++] / 100, yaw: a[i++] / 1e3, vx: a[i++] / 100, vz: a[i++] / 100, yawRate: a[i++] / 1e3, mass: spec.mass, length: spec.length, width: spec.width, rest: 0 }
  if (f & 2048) c.harm = [a[i++] / 100, a[i++] / 100, a[i++] / 100, a[i++] / 100]
  return c
}
