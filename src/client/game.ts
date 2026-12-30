import { clamp, lerp, smoothstep, wrapAngle } from '../shared/math.ts'
import { Road } from '../shared/road.ts'
import { Terrain } from '../shared/terrain.ts'
import { Traffic, KINDS } from '../shared/traffic.ts'
import { applyDamage, CARS, collideRails, createVehicle, defaultAssists, forwardSpeed, idleControls, noDamage, speedOf, stepVehicle, TICK, type Controls, type Impact, type VehicleState } from '../shared/vehicle.ts'
import { Audio } from './audio.ts'
import { CameraRig, VIEW_NAMES, type View } from './camera.ts'
import { Effects } from './effects.ts'
import { Ground, weather } from './ground.ts'
import { HeroCar, PAINTS, poseOf, type Pose } from './heroCar.ts'
import { Hud } from './hud.ts'
import { Input } from './input.ts'
import { RoadMesh } from './roadmesh.ts'
import { Roadside } from './roadside.ts'
import { Stage, type Quality, type SkyName } from './stage.ts'
import { TerrainMesh } from './terrainmesh.ts'
import { TrafficView } from './trafficView.ts'
import { Trees } from './trees.ts'

export type Settings = { paint: keyof typeof PAINTS; sky: SkyName; traffic: number; quality: Quality; steering: number; automatic: boolean; volume: number }
export type Run = 'sprint' | 'full' | 'free'
export type Result = { finished: boolean; time: number; distance: number; top: number; hits: number; cause: string }
const RUNS: Record<Run, [number, number]> = { sprint: [6900, 14900], full: [300, 33250], free: [300, 33250] }

type Phase = 'menu' | 'countdown' | 'driving' | 'paused' | 'over'

export class Game {
  readonly stage: Stage
  readonly road: Road
  readonly terrain: Terrain
  readonly input = new Input()
  readonly audio = new Audio()
  readonly hud = new Hud()
  readonly rig: CameraRig
  readonly spec = CARS[0]
  phase: Phase = 'menu'
  v: VehicleState
  traffic: Traffic
  autopilot = false
  onOver: (r: Result) => void = () => {}
  onPause: (paused: boolean) => void = () => {}
  busy = true
  private readonly assists = defaultAssists()
  private readonly effects: Effects
  private before: Pose
  private now: Pose
  private carry = 0
  private time = 0
  private clock = 0
  private count = 0
  private from = 0
  private to = 1
  private run: Run = 'free'
  private top = 0
  private hits = 0
  private started = 0
  private overAt = 0
  private slow = 0
  private scale: number
  private readonly parts: { roadMesh: RoadMesh; tiles: TerrainMesh; side: Roadside; trees: Trees; view: TrafficView; hero: HeroCar }

  static async create(canvas: HTMLCanvasElement, settings: Settings, webgl: boolean, progress: (share: number, text: string) => void) {
    const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url} (${r.status}).`); return r }
    progress(0.05, 'Loading the map')
    const [data, packed] = await Promise.all([get('/routes/a9.json').then(r => r.json()), get('/routes/a9.bin').then(r => r.arrayBuffer())])
    const road = new Road(data), terrain = await Terrain.load(road, packed)
    progress(0.3, 'Starting the graphics')
    const stage = await Stage.create(canvas, settings.quality, webgl)
    await stage.light(settings.sky)
    progress(0.5, 'Loading the car and traffic')
    const ground = new Ground(stage)
    const [hero, trees, view] = await Promise.all([HeroCar.create(stage, CARS[0], PAINTS[settings.paint], true), Trees.create(stage, terrain), TrafficView.create(stage, road)])
    progress(0.75, 'Building the road')
    const parts = { roadMesh: new RoadMesh(stage, terrain, ground), tiles: new TerrainMesh(stage, terrain, ground), side: new Roadside(stage, terrain, ground), trees, view, hero }
    return new Game(stage, terrain, parts, settings)
  }

  private constructor(stage: Stage, terrain: Terrain, parts: Game['parts'], settings: Settings) {
    this.stage = stage; this.terrain = terrain; this.road = terrain.road; this.parts = parts
    this.rig = new CameraRig(stage.camera, terrain)
    this.effects = new Effects(stage)
    this.scale = stage.spec.scale
    this.v = createVehicle(this.spec, terrain, 9080, this.road.laneCentre(1))
    this.traffic = new Traffic(this.road, 7, stage.spec.traffic * settings.traffic)
    this.traffic.populate(9080)
    this.before = this.now = poseOf(this.v, 0)
    this.apply(settings)
    this.input.onAction = a => {
      if (a === 'pause') this.pause()
      if (this.phase !== 'driving' && this.phase !== 'countdown') return
      if (a === 'camera') { this.rig.next(); this.hud.notice(VIEW_NAMES[this.rig.view]) }
      if (a === 'mute') { this.audio.muted = !this.audio.muted; this.hud.notice(this.audio.muted ? 'Sound off' : 'Sound on') }
      if (a === 'reset') this.recover()
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.phase === 'driving') this.pause() })
    stage.drawing = true
    stage.engine.runRenderLoop(() => this.frame(Math.min(0.1, stage.engine.getDeltaTime() / 1000)))
  }

  apply(s: Settings) {
    this.assists.steering = s.steering; this.assists.automatic = s.automatic
    this.audio.volume = s.volume
    this.traffic.density = this.stage.spec.traffic * s.traffic
  }

  start(run: Run, at?: number) {
    const [from, to] = RUNS[run]
    this.run = run; this.from = at ?? from; this.to = to
    this.v = createVehicle(this.spec, this.terrain, this.from, this.road.laneCentre(Math.round(this.road.lanes(this.from)) - 1))
    this.v.damage = noDamage()
    this.traffic = new Traffic(this.road, Math.floor(Math.random() * 1e6), this.traffic.density)
    this.traffic.populate(this.from, 110)
    this.before = this.now = poseOf(this.v, 0)
    this.clock = 0; this.top = 0; this.hits = 0; this.overAt = 0; this.started = this.from; this.carry = 0
    this.rig.view = 'chase'; this.rig.reset(); this.parts.hero.wear.repair()
    this.phase = 'countdown'; this.count = run === 'free' ? 0.01 : 3.6
    this.input.active = true
  }

  toMenu() { this.phase = 'menu'; this.parts.hero.wear.repair(); this.input.active = false; this.rig.reset(); this.hud.count('') }

  pause() {
    if (this.phase === 'driving') { this.phase = 'paused'; this.input.active = false; this.onPause(true) }
    else if (this.phase === 'paused') { this.phase = 'driving'; this.input.active = true; this.onPause(false) }
  }

  /** Puts the car back on the road, at rest, for five seconds on the clock. */
  private recover() {
    if (this.phase !== 'driving' || this.v.eliminated) return
    const { damage, heat, s } = this.v, lanes = Math.round(this.road.lanes(s))
    const free = this.road.laneCentre(lanes) - 0.3
    this.v = createVehicle(this.spec, this.terrain, clamp(s, 5, this.road.length - 5), free)
    this.v.damage = damage; this.v.heat = heat
    this.before = this.now = poseOf(this.v, 0); this.rig.reset()
    this.clock += 5; this.hud.notice('Back on the road, 5 seconds added')
  }

  private hit(impact: Impact) {
    if (this.phase === 'menu') return
    const delta = impact.force / this.spec.mass
    if (delta > 0.4) {
      this.hits++
      this.audio.impact(delta / 9); this.input.rumble(delta / 8); this.rig.kick(delta / 5)
      const y = this.v.y + 0.1
      this.effects.spark(impact.x, y, impact.z, this.v.vx, this.v.vz, delta * 7)
      this.dent(impact, delta)
    } else if (impact.kind === 'rail') this.effects.spark(impact.x, this.v.y + 0.15, impact.z, this.v.vx, this.v.vz, speedOf(this.v) * 0.15)
    if (applyDamage(this.v.damage, impact, this.spec.mass) && !this.v.eliminated) {
      this.v.eliminated = true; this.overAt = this.time + 3.2
      this.hud.notice('Crash. The car is out.')
    }
  }

  private dentAt = 0
  /** Marks the body. Scraping along a rail makes many small contacts, so light ones are thinned out. */
  private dent(impact: Impact, delta: number) {
    if (delta < 2 && this.time - this.dentAt < 0.15) return
    this.dentAt = this.time
    const { v } = this, dx = impact.x - v.x, dz = impact.z - v.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw)
    this.parts.hero.wear.hit(dx * cos - dz * sin, dx * sin + dz * cos, delta)
  }

  private tick() {
    const v = this.v
    this.before = this.now
    let controls: Controls = this.phase === 'driving' ? this.input.poll(TICK, speedOf(v)) : idleControls()
    if (this.phase === 'countdown') {
      this.input.poll(TICK, 0)
      const was = Math.ceil(this.count); this.count -= TICK
      const left = Math.ceil(this.count)
      if (left !== was && left <= 3) this.audio.beep(left <= 0)
      this.hud.count(left > 3 ? '' : left > 0 ? String(left) : 'Go')
      controls.brake = 1
      if (this.count <= 0) { this.phase = 'driving'; window.setTimeout(() => this.hud.count(''), 900) }
    }
    if (this.phase === 'driving' && this.autopilot) controls = this.drive()
    const parked = this.phase === 'menu'
    if (parked) controls = { ...this.drive(), handbrake: false }
    stepVehicle(v, this.spec, controls, parked ? defaultAssists() : this.assists, this.terrain, weather.wet)
    const rail = collideRails(v, this.spec, this.road)
    if (rail) this.hit(rail)
    const speed = v.vx * this.road.frame(v.s).tx + v.vz * this.road.frame(v.s).tz
    this.traffic.step(TICK, [{ s: v.s, d: v.d, v: speed, length: this.spec.length, width: this.spec.width }], [v.s])
    const body = { x: v.x, z: v.z, yaw: v.yaw, vx: v.vx, vz: v.vz, yawRate: v.yawRate, mass: this.spec.mass, length: this.spec.length, width: this.spec.width }
    this.traffic.collide(body, v.s, impact => this.hit(impact))
    v.x = body.x; v.z = body.z; v.vx = body.vx; v.vz = body.vz; v.yawRate = body.yawRate
    this.effects.update(v, this.spec, TICK)
    this.now = poseOf(v, forwardSpeed(v))
    this.top = Math.max(this.top, speedOf(v))
    if (parked) { v.damage = noDamage(); v.eliminated = false; if (v.s > this.road.length - 500) this.v = createVehicle(this.spec, this.terrain, 900, this.road.laneCentre(1)) }
    if (this.phase === 'driving') {
      if (!v.eliminated) this.clock += TICK
      if (this.run !== 'free' && v.s >= this.to && !v.eliminated) this.finish(true, '')
      else if (this.overAt && this.time > this.overAt) this.finish(false, 'Heavy crash')
    }
  }

  private finish(finished: boolean, cause: string) {
    this.phase = 'over'; this.input.active = false
    this.onOver({ finished, time: this.clock, distance: Math.max(0, this.v.s - this.started), top: this.top, hits: this.hits, cause })
  }

  /** Simple driver used behind the menu and in automated tests: keeps a lane and slows for traffic. */
  private lane = 1
  private drive(): Controls {
    const v = this.v, speed = Math.max(0, forwardSpeed(v)), lanes = Math.round(this.road.lanes(v.s + 60))
    const goal = this.phase === 'menu' ? 41 : 78
    let best = -1e9, chosen = this.lane, target = goal
    for (let lane = 0; lane < lanes; lane++) {
      let gap = 400, pace = goal, blocked = false
      for (const c of this.traffic.cars) {
        if (c.dir < 0) continue
        const ds = c.s - v.s, near = Math.abs(c.d - this.road.laneCentre(lane)) < 2.7, room = (KINDS[c.kind].length + this.spec.length) / 2
        if (!near) continue
        if (ds > 0 && ds - room < gap) { gap = ds - room; pace = c.v }
        if (Math.abs(ds) < room + 5 + Math.max(0, c.v - speed) * 2 && lane !== this.lane) blocked = true
      }
      const allowed = Math.min(goal, Math.sqrt(Math.max(0, pace * pace + 2 * 4.2 * Math.max(0, gap - 9 - pace * 0.45))))
      const score = blocked ? -1e8 : allowed - Math.abs(lane - this.lane) * 5 - lane * 0.4
      if (score > best) { best = score; chosen = lane; target = allowed }
    }
    if (Math.abs(v.d - this.road.laneCentre(this.lane)) < 1 || this.lane >= lanes) this.lane = Math.min(lanes - 1, chosen)
    const look = 9 + speed * 0.62, f = this.road.frame(v.s + look), d = this.road.laneCentre(this.lane)
    const angle = wrapAngle(Math.atan2(f.x + f.tz * d - v.x, f.z - f.tx * d - v.z) - v.yaw)
    const bend = Math.atan(2 * this.spec.wheelbase * Math.sin(angle) / look) * (1 + speed * speed / 900)
    const limit = Math.min(this.spec.steer, Math.atan(this.spec.wheelbase * this.spec.grip * 10 / Math.max(1, speed * speed)) + 0.045)
    const error = target - speed
    return { throttle: clamp(error * 0.25 + 0.25, 0, 1), brake: clamp(-error * 0.13 - 0.12, 0, 1), steer: clamp(bend / limit, -1, 1), handbrake: false, shift: 0 }
  }

  private blend(t: number): Pose {
    const a = this.before, b = this.now
    if (Math.hypot(a.x - b.x, a.z - b.z) > 8) return b
    const mix = (k: 'x' | 'y' | 'z' | 'pitch' | 'roll' | 'steer' | 'rpm' | 'brake' | 'speed') => lerp(a[k], b[k], t)
    return {
      x: mix('x'), y: mix('y'), z: mix('z'), yaw: a.yaw + wrapAngle(b.yaw - a.yaw) * t, pitch: mix('pitch'), roll: mix('roll'), steer: mix('steer'), rpm: mix('rpm'), brake: mix('brake'), speed: mix('speed'), gear: b.gear,
      wheels: b.wheels.map((w, i) => ({ angle: a.wheels[i].angle + wrapAngle(w.angle - a.wheels[i].angle) * t, ground: lerp(a.wheels[i].ground, w.ground, t) })),
    }
  }

  private frame(dt: number) {
    const { stage, parts } = this, live = this.phase !== 'paused' && this.phase !== 'over'
    this.time += dt
    if (live && !this.held) {
      this.carry = Math.min(this.carry + dt, 0.1)
      while (this.carry >= TICK) { this.tick(); this.carry -= TICK }
    }
    const t = this.held ? 1 : this.carry / TICK, p = this.blend(t)
    stage.recentre(p.x, p.z)
    parts.hero.update(p, performance.now())
    const inside = this.rig.view === 'cockpit' || this.rig.view === 'passenger'
    parts.hero.setInside(inside && this.phase !== 'menu')
    Object.assign(this.rig, { lookX: this.input.look.x + this.debugLook, lookY: this.input.look.y, behind: this.input.look.behind })
    const eye = this.phase === 'menu' && !this.debugView ? this.rig.orbit(p, this.spec.cg, stage.origin, this.time) : this.rig.update(p, this.spec.cg, stage.origin, dt, this.time)
    parts.view.update(this.traffic, eye, [{ x: p.x, y: p.y - this.spec.cg, z: p.z, yaw: p.yaw, length: this.spec.length, width: this.spec.width }], live ? (t - 1) * TICK : 0, this.time, live ? dt : 0)
    // Build at most a little scenery per frame; more while nothing has been shown yet.
    const n = this.busy ? 6 : 1
    const a = parts.roadMesh.update(this.v.s, n), b = parts.tiles.update(eye.x, eye.z, n * 2), c = parts.side.update(this.v.s, n), d = parts.trees.update(eye.x, eye.z, this.rig.heading, n * 2)
    this.busy = a || b || c || d
    if (this.phase !== 'menu') this.hud.update(this.v, this.spec, this.road, p.speed, this.clock, this.started, this.to, this.run !== 'free')
    this.sound(p, inside, live)
    stage.scene.render()
    this.adapt(dt)
  }

  private sound(p: Pose, inside: boolean, live: boolean) {
    const v = this.v
    const near = this.traffic.cars.map(c => ({ c, gap: Math.hypot(c.s - v.s, c.d - v.d) })).filter(o => o.gap < 55).sort((x, y) => x.gap - y.gap).slice(0, 2)
      .map(({ c, gap }) => ({ distance: gap, pan: (c.d - v.d) / 12, speed: Math.abs(c.v * c.dir - p.speed) * 0.7 + c.v * 0.3, heavy: KINDS[c.kind].length > 10 }))
    this.audio.update({
      rpm: v.rpm, load: v.shifting > 0 ? 0.15 : v.throttle * (v.eliminated ? 0 : 1), speed: Math.abs(p.speed), skid: Math.max(...v.wheels.map(w => w.skid)), inside, wet: weather.wet, paved: v.wheels[2].paved, near,
    }, live && this.phase !== 'menu')
  }

  /** Lowers the render resolution when frames are late for a while and raises it again when there is room. */
  private adapt(dt: number) {
    if (this.busy || this.fixedScale) return
    this.slow = lerp(this.slow, dt, 0.03)
    const { spec } = this.stage
    if (this.slow > 1 / 52 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.08); this.stage.resize(this.scale); this.slow = 1 / 60 }
    else if (this.slow < 1 / 58.5 && this.scale < spec.scale && this.time - this.raised > 12) { this.raised = this.time; this.scale = Math.min(spec.scale, this.scale + 0.05); this.stage.resize(this.scale); this.slow = 1 / 60 }
  }
  private raised = 0
  /** Test hooks. */
  held = false
  fixedScale = false
  debugLook = 0
  debugView?: View
  place(s: number, lane: number, speed = 0) {
    const v = this.v = createVehicle(this.spec, this.terrain, s, this.road.laneCentre(lane)), f = this.road.frame(s)
    v.vx = f.tx * speed; v.vz = f.tz * speed; v.damage = noDamage()
    for (const w of v.wheels) w.omega = speed / this.spec.radius
    this.lane = lane; this.traffic.cars.length = 0; this.traffic.populate(s, 30)
    this.before = this.now = poseOf(v, speed); this.busy = true; this.rig.reset()
  }
}
void smoothstep
