import { Client, type Room } from '@colyseus/sdk'
import { lerp, wrapAngle } from '../shared/math.ts'
import { stepPlayer, unpackCar, unpackOther, unpackState, type Hit, type Other } from '../shared/session.ts'
import type { Run } from '../shared/routes.ts'
import { WEATHER, type Light, type Weather } from '../shared/weather.ts'
import type { Terrain } from '../shared/terrain.ts'
import type { Traffic } from '../shared/traffic.ts'
import { TICK, type Assists, type CarSpec, type Controls, type Impact, type VehicleState } from '../shared/vehicle.ts'

export type Seat = { id: string; name: string; paint: string; car: string; ready: boolean; connected: boolean; left: boolean; finish: number; out: boolean; s: number; top: number; hits: number; points: number }
export type Lobby = { phase: 'lobby' | 'countdown' | 'race' | 'results'; host: string; run: Run; density: number; weather: Weather; light: Light; order: number[]; watchers: string[]; players: Seat[] }
export type Me = { name: string; paint: string; car: string; automatic: boolean; steering: number; abs: boolean; tc: boolean; esc: boolean }
type Snapshot = [tick: number, phase: 0 | 1 | 2, time: number, ack: number, own: number[], penalty: number, others: number[][], hits: Hit[], points?: number, chain?: number]

export const endpoint = (import.meta.env.VITE_RACE_SERVER as string | undefined) || (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:3000` : location.origin)

/**
 * The browser's side of a race. The own car reacts at once: every input is applied here and sent on, and the
 * server later reports the last one it used. If its result differs, the car is put there and the inputs since
 * are run again. Everything else is drawn ahead to the moment in which the server will use the current input.
 */
export class Online {
  lobby?: Lobby
  phase: 0 | 1 | 2 = 0
  time = 0
  penalty = 0
  /** Own points and multiplier in a weaving race, counted by the server. */
  points = 0
  chain = 1
  others = new Map<number, Other & { at: number }>()
  /** Estimated server tick at which the latest input will be used. */
  now = 0
  corrections = 0
  /** Milliseconds to the server and back; 0 until known, Infinity without an answer. */
  ping = 0
  private heard = 0
  private readonly timer: number
  /** Drawn offset of the own car, which fades after a correction. */
  readonly error = { x: 0, z: 0, yaw: 0 }
  onLobby: (l: Lobby) => void = () => {}
  onHits: (hits: Hit[]) => void = () => {}
  onEnd: (text: string) => void = () => {}
  onDrop: (down: boolean) => void = () => {}
  private seq = 0
  private sent = 0
  private pending: { seq: number; controls: Controls; x: number; z: number; yaw: number; vx: number; vz: number; hurt: number; out: boolean }[] = []
  private latest?: Snapshot
  private cars?: [number, ...number[][]]
  readonly room: Room
  private readonly terrain: Terrain
  private readonly spec: CarSpec

  static async open(terrain: Terrain, spec: CarSpec, me: Me & { watch?: boolean }, id?: string) {
    const client = new Client(endpoint)
    return new Online(terrain, spec, await (id ? client.joinById(id, me) : client.create('race', { ...me, route: terrain.road.data.key })))
  }

  private constructor(terrain: Terrain, spec: CarSpec, room: Room) {
    this.terrain = terrain; this.spec = spec; this.room = room
    room.onMessage('lobby', (l: Lobby) => {
      if (l.phase === 'countdown' && this.lobby?.phase !== 'countdown') { this.seq = this.sent = 0; this.pending = []; this.others.clear(); this.latest = this.cars = undefined; this.phase = 0; this.time = -3.6; this.now = 0; this.penalty = 0 }
      this.lobby = l; this.onLobby(l)
    })
    room.onMessage('s', (s: Snapshot) => { this.latest = s; if (s[7].length) this.onHits(s[7]) })
    room.onMessage('t', (t: [number, ...number[][]]) => { this.cars = t })
    room.onDrop(() => this.onDrop(true)); room.onReconnect(() => this.onDrop(false))
    room.onLeave(code => { clearInterval(this.timer); this.onEnd(code === 4000 ? '' : 'The connection to the race was lost.') })
    room.onMessage('pong', (at: number) => { const ms = performance.now() - at; this.heard = performance.now(); this.ping = this.ping && Number.isFinite(this.ping) ? lerp(this.ping, ms, 0.3) : ms })
    this.heard = performance.now()
    this.timer = window.setInterval(() => { if (performance.now() - this.heard > 4000) this.ping = Infinity; room.send('ping', performance.now()) }, 1000)
    room.send('hello')
  }

  get index() { return this.lobby?.players.findIndex(p => p.id === this.room.sessionId) ?? -1 }
  /** True for someone without a car of their own. */
  get spectator() { return !!this.lobby && this.index < 0 }
  private get wet() { return WEATHER[this.lobby?.weather ?? 'clear'].wet }
  get hosting() { return this.lobby?.host === this.room.sessionId }
  send(type: string, data?: unknown) { this.room.send(type, data) }
  leave() { this.onEnd = () => {}; clearInterval(this.timer); void this.room.leave() }

  /** Applies news from the server and returns the state to go on from. */
  receive(v: VehicleState, traffic: Traffic, assists: Assists): VehicleState {
    const s = this.latest
    this.now++
    this.time += TICK
    if (s) {
      this.latest = undefined
      const [tick, phase, time, ack, own, penalty, others] = s, was = this.phase
      this.phase = phase; this.penalty = penalty
      const target = phase === 1 && ack ? tick + this.seq - ack : tick + 2
      this.now = Math.abs(target - this.now) > 30 || was !== phase ? target : this.now + (target - this.now) * 0.1
      this.time = time + (this.now - tick) * TICK * +(phase !== 2)
      this.points = s[8] ?? 0; this.chain = s[9] ?? 1
      if (own.length) v = this.settle(v, own, ack, assists)
      for (const a of others) { const o = unpackOther(a); this.others.set(o.index, { ...o, at: tick }) }
    }
    if (this.cars) {
      const [tick, ...cars] = this.cars, known = new Map(traffic.cars.map(c => [c.id, c]))
      this.cars = undefined
      const ahead = Math.max(0, Math.min(30, this.now - tick)) * TICK
      traffic.cars.length = 0
      for (const a of cars) {
        const c = unpackCar(a), old = known.get(c.id)
        traffic.coast(c, ahead)
        // Small differences are blended away over a few messages.
        if (old && !old.loose === !c.loose && Math.abs(old.s - c.s) < 6) {
          if (c.loose && old.loose) { c.loose.x = lerp(old.loose.x, c.loose.x, 0.4); c.loose.z = lerp(old.loose.z, c.loose.z, 0.4); c.loose.yaw = old.loose.yaw + wrapAngle(c.loose.yaw - old.loose.yaw) * 0.4 }
          c.s = lerp(old.s, c.s, 0.3); c.d = lerp(old.d, c.d, 0.4)
        }
        traffic.cars.push(c)
      }
    } else for (const c of traffic.cars) traffic.coast(c, TICK)
    this.error.x *= 0.9; this.error.z *= 0.9; this.error.yaw *= 0.9
    return v
  }

  private settle(v: VehicleState, own: number[], ack: number, assists: Assists) {
    if (this.phase === 0) return unpackState(own)
    while (this.pending.length && this.pending[0].seq < ack) this.pending.shift()
    const then = this.pending[0]?.seq === ack ? this.pending.shift() : undefined
    const w = unpackState(own), hurt = total(w), seen = this.checked
    this.checked = { ack, x: w.x, z: w.z, hurt }
    // The server had no newer input and nothing else moved the car: this was compared before.
    if (!then && seen?.ack === ack && seen.x === w.x && seen.z === w.z && seen.hurt === hurt) return v
    if (then && Math.hypot(then.x - w.x, then.z - w.z) < 0.03 && Math.hypot(then.vx - w.vx, then.vz - w.vz) < 0.05 && Math.abs(then.yaw - w.yaw) < 0.002 && Math.abs(then.hurt - hurt) < 1e-3 && then.out === w.eliminated) return v
    // Before the first input has been used there is nothing to compare with.
    if (!ack && !w.eliminated && Math.hypot(v.x - w.x, v.z - w.z) < 3) return v
    this.corrections++
    for (const p of this.pending) { stepPlayer(w, this.spec, p.controls, assists, this.terrain, this.finished, this.wet); this.note(p, w) }
    const dx = v.x + this.error.x - w.x, dz = v.z + this.error.z - w.z
    if (Math.hypot(dx, dz) < 8) { this.error.x = dx; this.error.z = dz; this.error.yaw = wrapAngle(v.yaw + this.error.yaw - w.yaw) } else this.error.x = this.error.z = this.error.yaw = 0
    return w
  }

  finished = false
  private checked?: { ack: number; x: number; z: number; hurt: number }

  /** Moves the own car by one tick and passes the input on. */
  predict(v: VehicleState, controls: Controls, assists: Assists): Impact | undefined {
    // The server sees rounded values, so the same ones are used here.
    const c: Controls = { throttle: Math.round(controls.throttle * 1000) / 1000, brake: Math.round(controls.brake * 1000) / 1000, steer: Math.round(controls.steer * 1000) / 1000, handbrake: controls.handbrake, shift: Math.sign(controls.shift) }
    const rail = stepPlayer(v, this.spec, c, assists, this.terrain, this.finished, this.wet)
    const p = { seq: ++this.seq, controls: c } as Online['pending'][number]
    this.note(p, v); this.pending.push(p)
    if (this.pending.length > 120) this.pending.shift()
    if (this.seq - this.sent >= 2) {
      const fresh = this.pending.filter(q => q.seq > this.sent).slice(-12)
      this.room.send('i', [fresh[0].seq, ...fresh.flatMap(q => [q.controls.throttle, q.controls.brake, q.controls.steer, +q.controls.handbrake, q.controls.shift])])
      this.sent = this.seq
    }
    return rail
  }

  private note(p: Online['pending'][number], v: VehicleState) { p.x = v.x; p.z = v.z; p.yaw = v.yaw; p.vx = v.vx; p.vz = v.vz; p.hurt = total(v); p.out = v.eliminated }
}
const total = (v: VehicleState) => Object.values(v.damage).reduce((a, b) => a + b, 0)
