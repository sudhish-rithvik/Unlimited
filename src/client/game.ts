import { sheen, wipe } from './wear.ts'
import { clamp, lerp, wrapAngle } from '../shared/math.ts'
import { Driver } from '../shared/driver.ts'
import { Track } from '../shared/ghost.ts'
import { Weave, WEAVE } from '../shared/weave.ts'
import { ENDURE, LIFE, lightOf, span, trafficOf, type Run as Race } from '../shared/routes.ts'
import { bodyOf, type Hit } from '../shared/session.ts'
import { Road } from '../shared/road.ts'
import { Terrain } from '../shared/terrain.ts'
import { Traffic, KINDS } from '../shared/traffic.ts'
import { applyDamage, CARS, carOf, collideRails, createVehicle, defaultAssists, forwardSpeed, idleControls, noDamage, speedOf, stepVehicle, TICK, type CarSpec, type Controls, type Impact, type VehicleState } from '../shared/vehicle.ts'
import { Audio } from './audio.ts'
import { CameraRig, VIEW_NAMES, type View } from './camera.ts'
import { Effects } from './effects.ts'
import { WEATHER, type Weather } from '../shared/weather.ts'
import { Ground, weather } from './ground.ts'
import { Rain } from './rain.ts'
import { Houses } from './houses.ts'
import { HeroCar, PAINTS, poseOf, type Pose } from './heroCar.ts'
import { Hud } from './hud.ts'
import { ghosts } from './panels.ts'
import { Input, type Bindable } from './input.ts'
import type { Lobby, Online } from './online.ts'
import { Rivals } from './rivals.ts'
import { RoadMesh } from './roadmesh.ts'
import { Roadside } from './roadside.ts'
import { Stage, type Quality, type SkyName } from './stage.ts'
import { TerrainMesh } from './terrainmesh.ts'
import { TrafficView } from './trafficView.ts'
import { Trees } from './trees.ts'

export type Settings = { car: string; paint: keyof typeof PAINTS; sky: SkyName; traffic: number; quality: Quality; steering: number; automatic: boolean; abs: boolean; tc: boolean; esc: boolean; volume: number; keys: Record<Bindable, string>; weather: Weather; route: string }
export type Run = Race | 'free'
export type Result = { score: number; passes: number; chain: number; finished: boolean; time: number; distance: number; top: number; hits: number; cause: string }

type Phase = 'menu' | 'countdown' | 'driving' | 'paused' | 'over'

/** Order of the automatic cameras. */
const DIRECTED: View[] = ['cinematic', 'aerial', 'chase', 'passenger']

export class Game {
  readonly stage: Stage
  readonly road: Road
  readonly terrain: Terrain
  readonly input = new Input(document.getElementById('view')!)
  readonly audio = new Audio()
  readonly hud = new Hud()
  readonly rig: CameraRig
  spec: CarSpec
  phase: Phase = 'menu'
  v: VehicleState
  traffic: Traffic
  autopilot = false
  onOver: (r: Result) => void = () => {}
  onPause: (paused: boolean) => void = () => {}
  busy = true
  online?: Online
  /** Index of the player whose car is shown, or -1 for the own one. */
  watching = -1
  readonly rivals: Rivals
  private readonly assists = defaultAssists()
  private readonly effects: Effects
  private readonly rain: Rain
  private conditions: { sky: SkyName; weather: Weather }
  private wanted: { sky: SkyName; weather: Weather } = { sky: 'evening', weather: 'clear' }
  private before: Pose
  private now: Pose
  private carry = 0
  private time = 0
  private clock = 0
  private count = 0
  from = 0
  to = 1
  private run: Run = 'free'
  private top = 0
  private hits = 0
  private started = 0
  private overAt = 0
  private slow = 0
  private scale: number
  private readonly parts: { roadMesh: RoadMesh; tiles: TerrainMesh; side: Roadside; trees: Trees; houses: Houses; view: TrafficView; hero: HeroCar }

  static async create(route: string, canvas: HTMLCanvasElement, settings: Settings, webgl: boolean, progress: (share: number, text: string) => void) {
    const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url} (${r.status}).`); return r }
    progress(0.05, 'Loading the map')
    const [data, packed] = await Promise.all([get(`/routes/${route}.json`).then(r => r.json()), get(`/routes/${route}.bin`).then(r => r.arrayBuffer())])
    const road = new Road(data), terrain = await Terrain.load(road, packed)
    progress(0.3, 'Starting the graphics')
    const stage = await Stage.create(canvas, settings.quality, webgl)
    stage.roofed = !!data.tunnels?.length
    await stage.light(settings.sky, settings.weather)
    weather.kind = settings.weather; weather.wet = WEATHER[settings.weather].wet
    progress(0.5, 'Loading the car and traffic')
    const ground = new Ground(stage)
    const [hero, trees, view] = await Promise.all([HeroCar.create(stage, carOf(settings.car), PAINTS[settings.paint], true), Trees.create(stage, terrain), TrafficView.create(stage, road)])
    progress(0.75, 'Building the road')
    const parts = { roadMesh: new RoadMesh(stage, terrain, ground), tiles: new TerrainMesh(stage, terrain, ground), side: new Roadside(stage, terrain, ground), trees, houses: trees.houses = new Houses(stage, terrain), view, hero }
    return new Game(stage, terrain, parts, settings)
  }

  private constructor(stage: Stage, terrain: Terrain, parts: Game['parts'], settings: Settings) {
    this.stage = stage; this.terrain = terrain; this.road = terrain.road; this.parts = parts; this.spec = carOf(settings.car); this.garage.set(this.spec.id, parts.hero)
    this.rig = new CameraRig(stage.camera, terrain)
    this.effects = new Effects(stage); this.rain = new Rain(stage)
    this.conditions = { sky: settings.sky, weather: settings.weather }
    this.rivals = new Rivals(stage, terrain)
    this.scale = stage.spec.scale
    this.v = createVehicle(this.spec, terrain, 9080, this.road.laneCentre(1))
    this.traffic = new Traffic(this.road, 7, stage.spec.traffic * settings.traffic)
    this.traffic.populate(9080)
    this.before = this.now = poseOf(this.v, 0)
    this.apply(settings)
    this.input.onAction = a => {
      if (a === 'pause') this.pause()
      if (this.phase !== 'driving' && this.phase !== 'countdown') return
      if (a === 'camera') { this.directing = false; this.input.drag.x = this.input.drag.y = 0; this.rig.next(); this.hud.notice(VIEW_NAMES[this.rig.view]) }
      if (a === 'horn') this.audio.horn()
      if (a === 'hud') this.hud.toggle()
      if (a === 'mute') { this.audio.muted = !this.audio.muted; this.hud.notice(this.audio.muted ? 'Sound off' : 'Sound on') }
      if (a === 'reset') this.recover()
      if (a === 'next') { this.directing = false; this.watchNext() }
      if (a === 'director' && this.spectating) { this.directing = !this.directing; this.cutAt = 0; this.hud.notice(this.directing ? 'Automatic cameras' : 'Your choice of camera') }
      if (a.startsWith('pick')) { const i = this.order[+a.slice(4) - 1]; if (i !== undefined) this.pick(i) }
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.phase === 'driving' && !this.online) this.pause() })
    this.hud.onPick = i => this.pick(i)
    stage.drawing = true
    stage.engine.runRenderLoop(() => this.frame(Math.min(0.1, stage.engine.getDeltaTime() / 1000)))
  }

  /** Light and weather. Online the lobby decides, otherwise the settings. */
  private setConditions(sky: SkyName, kind: Weather) {
    this.traffic.pace = WEATHER[kind].pace
    if (this.conditions.sky === sky && this.conditions.weather === kind) return
    this.conditions = { sky, weather: kind }; weather.kind = kind
    void this.stage.light(sky, kind).catch(error => console.warn('The light could not be changed.', error))
  }

  private readonly garage = new Map<string, HeroCar>()
  /** Set while another car is being loaded. */
  loading?: Promise<void>
  /** Changes the own car in the main menu. The old one stays until the new one can be drawn. */
  private choose(s: Settings) {
    const spec = carOf(s.car)
    if (spec === this.spec && !this.loading || this.phase !== 'menu') return
    const turn = ++this.turn
    this.loading = (async () => {
      try {
        const hero = this.garage.get(spec.id) ?? await HeroCar.create(this.stage, spec, PAINTS[s.paint], true)
        this.garage.set(spec.id, hero)
        if (turn !== this.turn) { if (hero !== this.parts.hero) hero.setVisible(false); return }
        this.parts.hero.setVisible(false); this.parts.hero = hero; hero.setVisible(true); hero.setPaint(PAINTS[s.paint]); hero.wear.repair()
        const { s: at, d } = this.v, speed = speedOf(this.v), f = this.road.frame(at), v = this.v = createVehicle(spec, this.terrain, at, d)
        this.spec = spec; v.vx = f.tx * speed; v.vz = f.tz * speed; for (const w of v.wheels) w.omega = speed / spec.radius
        this.before = this.now = poseOf(v, speed)
      } catch (error) { console.warn('The car could not be loaded.', error) } finally { if (turn === this.turn) this.loading = undefined }
    })()
  }
  private turn = 0

  private density = 13
  /** The best earlier time trial, shown as a see-through car. */
  private ghost?: { hero: HeroCar; spec: CarSpec; time: number; track: Track; turned: number }
  private track?: Track
  private paint: Settings['paint'] = 'carmine'
  private async callGhost() {
    const kept = ghosts.read(this.road.data.key), old = this.ghost, spec = carOf(kept?.car)
    old?.hero.setVisible(false)
    if (!kept) { this.ghost = undefined; return }
    const run = this.track, hero = old?.spec === spec ? old.hero : await HeroCar.create(this.stage, spec, PAINTS.silver, false, true)
    hero.setPaint(PAINTS[kept.paint as Settings['paint']] ?? PAINTS.silver); hero.setInterior(false); hero.setVisible(false)
    if (this.track === run) this.ghost = { hero, spec, time: kept.time, track: kept.track, turned: 0 }
  }
  private moveGhost(dt: number) {
    const g = this.ghost, m = g && this.run === 'trial' && !this.online && this.phase !== 'menu' ? g.track.at(this.clock) : undefined
    if (!g) return
    // Inside the own car it would only spoil the view.
    g.hero.setVisible(!!m && this.clock < g.time + 0.5 && Math.hypot(m.x - this.v.x, m.z - this.v.z) > 5)
    if (!m) return
    g.turned = (g.turned + m.speed / g.spec.radius * dt) % (Math.PI * 200)
    const sin = Math.sin(m.yaw), cos = Math.cos(m.yaw), wheels = [0, 1, 2, 3].map(i => {
      const x = (i % 2 ? 1 : -1) * g.spec.track / 2, z = (i < 2 ? 1 : -1) * g.spec.wheelbase / 2
      return { angle: g.turned, ground: this.terrain.surface(m.x + cos * x + sin * z, m.z - sin * x + cos * z, m.s).y }
    })
    g.hero.update({ x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, roll: m.roll, steer: m.steer, wheels, brake: 0, rpm: 0, gear: 1, speed: m.speed }, 0)
  }
  /** Seconds behind the ghost at the same place, negative when ahead of it. */
  private get gap() {
    if (this.run !== 'trial' || this.online || !this.ghost || this.phase === 'countdown') return undefined
    const then = this.ghost.track.timeAt(this.v.s)
    return then === undefined ? undefined : this.clock - then
  }

  apply(s: Settings) {
    this.choose(s)
    this.wanted = { sky: s.sky, weather: s.weather }
    this.paint = s.paint
    if (!this.online || this.phase === 'menu') this.setConditions(this.phase === 'menu' ? s.sky : lightOf(this.run, s.sky), s.weather)
    // In an online race the server uses the help chosen in the lobby until the race is over.
    if (!this.online || this.phase === 'menu') Object.assign(this.assists, { steering: s.steering, automatic: s.automatic, abs: s.abs, tc: s.tc, esc: s.esc })
    this.input.bind(s.keys)
    this.audio.volume = s.volume
    this.parts.hero.setPaint(PAINTS[s.paint])
    this.density = this.stage.spec.traffic * s.traffic; this.traffic.density = this.phase === 'menu' ? this.density : trafficOf(this.run, this.density)
  }

  start(run: Run, at?: number) {
    const [from, to] = span(this.road, run === 'free' ? 'full' : run)
    this.run = run; this.from = at ?? from; this.to = to
    this.setConditions(lightOf(run, this.wanted.sky), this.wanted.weather)
    this.track = run === 'trial' ? new Track() : undefined; void this.callGhost().catch(error => console.warn('The ghost could not be loaded.', error))
    this.v = createVehicle(this.spec, this.terrain, this.from, this.road.laneCentre(Math.round(this.road.lanes(this.from)) - 1))
    this.v.damage = noDamage()
    this.traffic = new Traffic(this.road, Math.floor(Math.random() * 1e6), trafficOf(run, this.density)); this.traffic.pace = WEATHER[this.conditions.weather].pace
    this.traffic.populate(this.from, 110)
    this.before = this.now = poseOf(this.v, 0)
    this.clock = 0; this.top = 0; this.hits = 0; this.overAt = 0; this.started = this.from; this.carry = 0
    this.rig.view = 'chase'; this.rig.reset(); this.parts.hero.wear.repair()
    this.weave = new Weave(); this.points = 0
    this.phase = 'countdown'; this.count = run === 'free' ? 0.01 : 3.6
    this.input.active = true
  }

  toMenu() {
    this.traffic.density = this.density; this.ghost?.hero.setVisible(false); if (!this.online) this.setConditions(this.wanted.sky, this.wanted.weather)
    this.phase = 'menu'; this.parts.hero.wear.repair(); this.input.active = false; this.rig.reset(); this.hud.count('')
  }

  pause() {
    // An online race goes on; only the own controls rest while the menu is open.
    if (this.online) { if (this.phase === 'driving') { this.input.active = !this.input.active; this.onPause(!this.input.active) } return }
    if (this.phase === 'driving') { this.phase = 'paused'; this.input.active = false; this.onPause(true) }
    else if (this.phase === 'paused') { this.phase = 'driving'; this.input.active = true; this.onPause(false) }
  }

  /** Puts the car back on the road, at rest, for five seconds on the clock. */
  private recover() {
    if (this.phase !== 'driving' || this.v.eliminated) return
    if (this.online) {
      if (speedOf(this.v) > 12) return this.hud.notice('Stop first')
      this.online.send('recover'); return this.hud.notice('Back on the road, 5 seconds added')
    }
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
      if (delta > 1) this.weave.hit()
      if (this.run === 'life' && !this.online && delta > LIFE.contact && !this.v.eliminated && this.phase === 'driving') { this.v.eliminated = true; this.overAt = this.time + 2.2; this.hud.notice('Contact. That was your life.') }
      this.audio.impact(delta / 9); this.input.rumble(delta / 8); this.rig.kick(delta / 5)
      const y = this.v.y + 0.1
      this.effects.spark(impact.x, y, impact.z, this.v.vx, this.v.vz, delta * 7, this.parts.hero.colour)
      this.dent(impact, delta)
    } else if (impact.kind === 'rail') this.effects.spark(impact.x, this.v.y + 0.15, impact.z, this.v.vx, this.v.vz, speedOf(this.v) * 0.15)
    if (!this.online && applyDamage(this.v.damage, impact, this.spec.mass) && !this.v.eliminated) {
      this.v.eliminated = true; this.overAt = this.time + 3.2
      this.hud.notice('Crash. The car is out.')
    }
  }

  private weave = new Weave()
  private points = 0
  /** Points shown on the display. Online the server counts, alone this browser does. */
  private score(): { points: number; chain: number } | undefined {
    const { online } = this
    if (this.run !== 'weave' && !(this.run === 'convoy' && online)) return undefined
    if (!online) return this.weave
    return this.watching >= 0 ? online.others.get(this.watching) : online
  }

  private dentAt = 0
  /** Marks the body. Scraping along a rail makes many small contacts, so light ones are thinned out. */
  private dent(impact: Impact, delta: number) {
    if (delta < 2 && this.time - this.dentAt < 0.15) return
    this.dentAt = this.time
    const { v } = this, dx = impact.x - v.x, dz = impact.z - v.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw)
    this.parts.hero.wear.hit(dx * cos - dz * sin, dx * sin + dz * cos, delta)
  }

  /** Takes a seat at the start of an online race. */
  startOnline(online: Online, lobby: Lobby) {
    const [from, to] = span(this.road, lobby.run)
    this.online = online; this.run = lobby.run; this.from = this.started = from; this.to = to
    this.v = createVehicle(this.spec, this.terrain, from, this.road.laneCentre(1)); this.traffic.cars.length = 0
    this.before = this.now = poseOf(this.v, 0)
    this.clock = 0; this.top = 0; this.hits = 0; this.overAt = 0; this.carry = 0; this.watching = -1; online.finished = false; this.finishers = []
    this.rig.view = 'chase'; this.rig.reset(); this.parts.hero.wear.repair()
    this.phase = 'countdown'; this.count = 3.6; this.input.active = true
    this.setConditions(lobby.light, lobby.weather); weather.wet = WEATHER[lobby.weather].wet
    online.onHits = hits => this.feel(hits)
    this.directing = false; this.input.drag.x = this.input.drag.y = 0; this.parts.hero.setVisible(!online.spectator)
    void this.rivals.set(lobby.players.map((p, index) => ({ index, name: p.name, paint: p.paint, car: p.car })).filter(p => p.index !== online.index))
  }

  endOnline() { this.online = undefined; this.watching = -1; this.directing = false; this.rivals.clear(); this.parts.hero.setVisible(true); this.setConditions(this.wanted.sky, this.wanted.weather) }

  /** Contacts reported by the server. The own car's rail contacts were already felt here. */
  private feel(hits: Hit[]) {
    for (const [index, x, z, delta, rail] of hits) {
      const own = index === this.online?.index
      if (own && rail) continue
      const p = own ? this.now : this.rivals.pose(index), hero = own ? this.parts.hero : this.rivals.hero(index)
      if (!p || !hero) continue
      const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
      this.effects.spark(p.x + cos * x + sin * z, p.y + 0.1, p.z - sin * x + cos * z, sin * p.speed, cos * p.speed, delta * 7, this.parts.hero.colour)
      if (delta > 1) hero.wear.hit(x, z, delta)
      if (own) { this.hits++; this.audio.impact(delta / 9); this.input.rumble(delta / 8); this.rig.kick(delta / 5) }
    }
  }

  /** Follows the next player who is still on the road. */
  watchNext() {
    if (!this.online || !this.spectating) return
    const { others } = this.online, list = [...others.values()].filter(o => !o.left).sort((a, b) => +a.out + +a.finished - +b.out - +b.finished || b.s - a.s)
    if (!list.length) return
    const next = list[(list.findIndex(o => o.index === this.watching) + 1) % list.length]
    this.pick(next.index, true)
  }

  /** Shows one driver, chosen by hand or by the automatic cameras. */
  pick(index: number, automatic = false) {
    const { online } = this, o = online?.others.get(index)
    if (!online || !this.spectating || !o || o.left) return
    if (!automatic) this.directing = false
    this.watching = index; online.send('watch', index); this.rig.reset(); this.input.drag.x = this.input.drag.y = 0
    this.hud.notice(`${online.spectator ? 'Watching' : 'Riding with'} ${online.lobby?.players[index]?.name ?? 'another driver'}`)
  }

  /** Automatic cameras: every few seconds another view, on the closest fight between moving cars, or else on the leader. */
  private directing = false
  private cutAt = 0
  private cuts = 0
  private direct(online: Online) {
    if (!this.directing || this.time < this.cutAt) return
    const running = [...online.others.values()].filter(o => !o.left && !o.out && !o.finished && o.speed > 5).sort((a, b) => b.s - a.s)
    let best = running[0], gap = 120
    for (let i = 1; i < running.length; i++) if (running[i - 1].s - running[i].s < gap) { gap = running[i - 1].s - running[i].s; best = running[i] }
    this.cutAt = this.time + 7
    if (best && best.index !== this.watching) this.pick(best.index, true)
    this.rig.view = DIRECTED[this.cuts++ % DIRECTED.length]; this.rig.reset()
  }

  /** A race seen without a car of one's own. */
  private tickWatch(online: Online, was: number) {
    this.input.poll(TICK, 0)
    if (online.phase === 0) { const left = Math.ceil(-online.time); this.hud.count(left > 3 ? '' : String(Math.max(1, left))) }
    else if (this.phase === 'countdown') { this.phase = 'driving'; this.hud.count(was === 0 && online.time < 1 ? 'Go' : ''); window.setTimeout(() => this.hud.count(''), 900) }
    this.clock = Math.max(0, online.time)
    const seen = online.others.get(this.watching)
    if (!seen || seen.left) this.watchNext()
    this.direct(online)
  }
  /** True once the own race is over and others can be watched. */
  get spectating() { return !!this.online && (this.online.spectator || this.v.eliminated || this.online.finished) }

  private tickOnline(online: Online) {
    this.before = this.now
    const was = online.phase
    let v = this.v = online.receive(this.v, this.traffic, this.assists)
    if (online.spectator) return this.tickWatch(online, was)
    if (online.phase === 0) {
      this.input.poll(TICK, 0)
      const left = Math.ceil(-online.time), before = Math.ceil(this.count)
      this.count = -online.time
      if (left !== before && left > 0 && left <= 3) this.audio.beep(false)
      this.hud.count(left > 3 ? '' : String(Math.max(1, left)))
      online.error.x = online.error.z = online.error.yaw = 0
      this.driver.lane = Math.round((v.d - this.road.laneCentre(0)) / (this.road.laneCentre(1) - this.road.laneCentre(0)))
      this.now = this.before = poseOf(v, 0)
      return
    }
    if (was === 0 && this.phase === 'countdown') { this.phase = 'driving'; this.audio.beep(true); this.hud.count('Go'); window.setTimeout(() => this.hud.count(''), 900) }
    if (online.phase === 1) {
      const pressed = this.input.poll(TICK, speedOf(v))
      const controls = this.autopilot ? this.drive() : this.input.active ? pressed : idleControls()
      const rail = online.predict(v, controls, this.assists)
      if (rail) this.hit(rail)
      if (!online.finished && !v.eliminated && v.s >= this.to) { online.finished = true; this.overAt = this.time + 2.5; this.hud.notice('Finished') }
      if (v.eliminated && !this.overAt) { this.overAt = this.time + 3.2; this.hud.notice('Crash. The car is out.') }
      if (this.overAt && this.time > this.overAt && this.watching < 0) this.watchNext()
      if (this.watching >= 0) this.direct(online)
      if (!online.finished && !v.eliminated) this.clock = Math.max(0, online.time + online.penalty)
      this.effects.update(v, this.spec, TICK)
      this.top = Math.max(this.top, speedOf(v))
    }
    v = this.v
    const p = poseOf(v, forwardSpeed(v)), e = online.error
    p.x += e.x; p.z += e.z; p.yaw += e.yaw
    this.now = p
  }

  private tick() {
    if (this.online && this.phase !== 'menu') return this.tickOnline(this.online)
    const v = this.v
    this.before = this.now
    let controls: Controls = this.phase === 'driving' ? this.input.poll(TICK, speedOf(v)) : idleControls()
    if (this.phase === 'countdown') {
      this.input.poll(TICK, 0)
      const was = Math.ceil(this.count); this.count -= TICK
      const left = Math.ceil(this.count)
      if (left !== was && left <= 3) this.audio.beep(left <= 0)
      this.hud.count(left > 3 ? '' : left > 0 ? String(left) : 'Go')
      controls.handbrake = true
      if (this.count <= 0) { this.phase = 'driving'; window.setTimeout(() => this.hud.count(''), 900) }
    }
    if (this.phase === 'driving' && this.autopilot) controls = this.drive()
    const parked = this.phase === 'menu'
    if (parked) controls = { ...this.drive(), handbrake: false }
    stepVehicle(v, this.spec, controls, parked ? defaultAssists() : this.assists, this.terrain, WEATHER[this.conditions.weather].wet)
    const rail = collideRails(v, this.spec, this.road)
    if (rail) this.hit(rail)
    const speed = v.vx * this.road.frame(v.s).tx + v.vz * this.road.frame(v.s).tz
    this.traffic.step(TICK, [{ s: v.s, d: v.d, v: speed, length: this.spec.length, width: this.spec.width }], [v.s])
    const body = bodyOf(v, this.spec)
    this.traffic.collide(body, v.s, impact => this.hit(impact))
    v.x = body.x; v.z = body.z; v.vx = body.vx; v.vz = body.vz; v.yawRate = body.yawRate
    this.effects.update(v, this.spec, TICK)
    this.now = poseOf(v, forwardSpeed(v))
    this.top = Math.max(this.top, speedOf(v))
    if (parked) { v.damage = noDamage(); v.eliminated = false; if (v.s > this.road.length - 500) this.v = createVehicle(this.spec, this.terrain, 900, this.road.laneCentre(1)) }
    if (this.phase === 'driving') {
      if (!v.eliminated) this.clock += TICK
      if (this.run === 'weave' && !v.eliminated) {
        this.weave.step({ s: v.s, d: v.d, speed, length: this.spec.length, width: this.spec.width }, this.traffic, TICK)
        if (this.clock >= WEAVE.time) return this.finish(true, '')
      }
      if (!v.eliminated) this.track?.record(this.clock, { s: v.s, x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch, roll: v.roll, speed, steer: v.steer })
      if (this.run === 'endure' && this.clock >= ENDURE && !v.eliminated) return this.finish(true, '')
      if (this.run !== 'free' && v.s >= this.to && !v.eliminated) this.finish(true, '')
      else if (this.overAt && this.time > this.overAt) this.finish(false, this.run === 'life' ? 'Contact' : 'Heavy crash')
    }
  }

  private finish(finished: boolean, cause: string) {
    this.phase = 'over'; this.input.active = false
    // Only a drive over the whole distance can become the ghost.
    if (finished && this.track && this.from === span(this.road, 'trial')[0] && !(this.ghost && this.ghost.time <= this.clock)) ghosts.keep(this.road.data.key, this.clock, this.spec.id, this.paint, this.track)
    this.onOver({ score: this.run === 'weave' ? this.weave.points : Math.round(clamp(this.v.s, this.started, this.to) - this.started), passes: this.weave.close, chain: this.weave.best, finished, time: this.clock, distance: Math.max(0, this.v.s - this.started), top: this.top, hits: this.hits, cause })
  }

  private readonly driver = new Driver()
  private drive() {
    const others = [...this.online?.others.values() ?? []].map(o => { const { length, width } = this.rivals.spec(o.index) ?? this.spec; return { s: o.s, d: o.d, v: o.speed, length, width } })
    return this.driver.control(this.v, this.spec, this.road, this.traffic, (this.phase === 'menu' ? 41 : 78) * WEATHER[this.conditions.weather].pace, others)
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
    const { stage, parts } = this, live = this.phase !== 'paused' && (this.phase !== 'over' || !!this.online)
    this.time += dt
    if (live && !this.held) {
      this.carry = Math.min(this.carry + dt, 0.1)
      while (this.carry >= TICK) { this.tick(); this.carry -= TICK }
    }
    const t = this.held ? 1 : this.carry / TICK, own = this.blend(t)
    const inside = this.rig.view === 'cockpit' || this.rig.view === 'passenger'
    if (this.online) this.rivals.update(this.online, dt, t - 1, this.watching, inside, this.eye, performance.now())
    // Everything below follows the car that is shown: the own one, or another player's.
    const watched = this.watching >= 0 ? this.rivals.pose(this.watching) : undefined, p = watched ?? own, spec = watched && this.rivals.spec(this.watching) || this.spec
    stage.recentre(p.x, p.z)
    const place = watched ? this.online!.others.get(this.watching)!.s : this.v.s, roof = !!this.road.tunnel(place)
    stage.tunnel(this.road, place); this.rig.roof = !!this.road.tunnel(place, 45)
    parts.hero.update(own, performance.now()); this.moveGhost(live ? dt : 0)
    parts.hero.setInside(inside && !watched && this.phase !== 'menu')
    this.input.drag.stay = this.watching >= 0
    Object.assign(this.rig, { lookX: this.input.look.x + this.debugLook, lookY: this.input.look.y, behind: this.input.look.behind })
    const eye = this.phase === 'menu' && !this.debugView ? this.rig.orbit(p, spec.cg, stage.origin, this.time) : this.rig.update(p, spec, stage.origin, dt, this.time)
    parts.view.update(this.traffic, eye, [{ x: p.x, y: p.y - spec.cg, z: p.z, yaw: p.yaw, length: spec.length, width: spec.width }], live ? (t - 1) * TICK : 0, this.time, live ? dt : 0)
    this.eye = { x: eye.x, z: eye.z }
    const shown = this.phase === 'menu' && !this.debugView || this.phase === 'over' && !inside || this.rig.view === 'cinematic'
    stage.focus(shown ? Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z) - (this.rig.view === 'cinematic' ? 0 : spec.width / 2) : 0, this.rig.view === 'cinematic' ? 0.4 : 1.8)
    // The road takes a few seconds to get wet or dry; the grip follows the forecast at once.
    sheen.light = stage.haze; sheen.rain += clamp((this.conditions.weather === 'rain' ? 1 : 0) - sheen.rain, -dt * 0.2, dt * 0.5)
    wipe(live ? dt : 0)
    weather.wet += clamp(WEATHER[this.conditions.weather].wet - weather.wet, -dt * 0.12, dt * 0.25)
    stage.drift(this.phase === 'menu' ? 0 : this.clock)
    const lit = stage.dark || roof
    parts.hero.lit = lit; this.rivals.light(lit)
    stage.lamps(p.x + Math.sin(p.yaw) * 1.9, p.y - spec.cg + 0.66, p.z + Math.cos(p.yaw) * 1.9, p.yaw, p.pitch, stage.sky === 'night' ? 26 : lit ? 1.5 : 0)
    if (weather.wet > 0.4 || this.conditions.weather === 'rain') {
      const wheels = this.traffic.cars.map(c => { const b = this.traffic.body(c); return { x: b.x, y: this.road.frame(c.s).y, z: b.z, vx: b.vx, vz: b.vz, size: KINDS[c.kind].length > 10 ? 3.2 : 1.5 } })
      for (const q of [own, ...this.rivals.poses()]) wheels.push({ x: q.x - Math.sin(q.yaw) * 1.9, y: q.y - this.spec.cg, z: q.z - Math.cos(q.yaw) * 1.9, vx: Math.sin(q.yaw) * q.speed, vz: Math.cos(q.yaw) * q.speed, size: 1.7 })
      this.rain.update(weather.wet, this.conditions.weather === 'rain' && !roof, eye, wheels, inside && this.phase !== 'menu', live ? dt : 0)
    } else this.rain.update(0, false, eye, [], false, dt)
    const seen = watched ? this.online!.others.get(this.watching) : undefined, at = seen?.s ?? this.v.s
    // Build at most a little scenery per frame; more while nothing has been shown yet.
    const n = this.busy ? 6 : 1
    const a = parts.roadMesh.update(at, n), b = parts.tiles.update(eye.x, eye.z, n), c = parts.side.update(at, n), d = parts.trees.update(eye.x, eye.z, this.rig.heading, n * 2), h = parts.houses.update(eye.x, eye.z, n)
    this.busy = a || b || c || d || h
    if (this.phase !== 'menu') this.hud.tally(this.run, this.score(), this.run === 'weave' ? WEAVE.time - this.clock : this.run === 'endure' ? ENDURE - this.clock : undefined, this.gap)
    if (this.phase !== 'menu') this.hud.update(spec, this.road, { speed: p.speed, rpm: p.rpm, gear: p.gear, s: at, damage: seen?.damage ?? this.v.damage, out: seen?.out ?? this.v.eliminated }, this.clock, this.started, this.to, this.run !== 'free', this.online ? [...this.online.others.values()].filter(o => !o.left && o.index !== this.watching) : [])
    if (this.online && this.phase !== 'menu') this.rank(this.online)
    this.sound(p, inside, live)
    stage.scene.render()
    this.adapt(dt)
  }

  private rank(online: Online) {
    const seats = online.lobby?.players
    if (!seats) return
    const rows = seats.map((p, i) => {
      const o = online.others.get(i), me = i === online.index
      const s = me ? this.v.s : o?.s ?? p.s, out = me ? this.v.eliminated : o?.out ?? p.out, done = me ? online.finished : o?.finished ?? p.finish > 0
      if (done && !this.finishers.includes(i)) this.finishers.push(i)
      return { i, name: p.name, me, s, out, done, left: p.left || o?.left, points: me ? online.points : o?.points ?? p.points }
    }).sort((a, b) => this.run === 'weave' ? b.points - a.points : a.done || b.done ? (a.done ? this.finishers.indexOf(a.i) : 99) - (b.done ? this.finishers.indexOf(b.i) : 99) : b.s - a.s)
    this.order = rows.map(r => r.i)
    this.hud.online(rows.findIndex(r => r.me) + 1, rows.length, online.ping)
    this.hud.standings(rows.map(r => ({ index: r.i, name: r.name, me: r.me, seen: r.i === this.watching, note: this.run === 'weave' ? `${r.points}${r.out ? ', out' : ''}` : r.done ? 'Finished' : r.left ? 'Left' : r.out ? 'Out' : r === rows[0] ? '' : `+${Math.round(Math.max(0, Math.min(rows[0].s, this.to) - r.s))} m` })), this.spectating)
  }
  private finishers: number[] = []
  private order: number[] = []

  private eye = { x: 0, z: 0 }

  private sound(p: Pose, inside: boolean, live: boolean) {
    const v = this.v, seen = this.watching >= 0 ? this.online?.others.get(this.watching) : undefined, here = seen ?? v
    const near = this.traffic.cars.map(c => ({ c, gap: Math.hypot(c.s - here.s, c.d - here.d) })).filter(o => o.gap < 55).sort((x, y) => x.gap - y.gap).slice(0, 2)
      .map(({ c, gap }) => ({ distance: gap, pan: (c.d - here.d) / 12, speed: Math.abs(c.v * c.dir - p.speed) * 0.7 + c.v * 0.3, heavy: KINDS[c.kind].length > 10 }))
    const { cylinders, turbo } = seen && this.rivals.spec(this.watching) || this.spec
    this.audio.update({
      cylinders, turbo,      rpm: p.rpm, gear: p.gear, load: seen ? (seen.out || seen.brake > 0.05 ? 0.1 : 0.8) : v.shifting > 0 ? 0.15 : v.throttle * (v.eliminated ? 0 : 1), speed: Math.abs(p.speed), skid: seen ? 0 : Math.max(...v.wheels.map(w => w.skid)), inside, wet: weather.wet, tunnel: !!this.road.tunnel(here.s), rain: this.conditions.weather === 'rain' && !this.road.tunnel(here.s), paved: !!seen || v.wheels[2].paved, near,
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
  /** Stops the simulation while drawing goes on: during loading, and in tests. */
  held = true
  /** Test hooks. */
  fixedScale = false
  debugLook = 0
  debugView?: View
  place(s: number, lane: number, speed = 0) {
    const v = this.v = createVehicle(this.spec, this.terrain, s, this.road.laneCentre(lane)), f = this.road.frame(s)
    v.vx = f.tx * speed; v.vz = f.tz * speed; v.damage = noDamage()
    for (const w of v.wheels) w.omega = speed / this.spec.radius
    this.driver.lane = lane; this.traffic.cars.length = 0; this.traffic.populate(s, 30)
    this.before = this.now = poseOf(v, speed); this.busy = true; this.rig.reset()
  }
}
