import { readFile } from 'node:fs/promises'
import { Room, type Client } from '@colyseus/core'
import { clamp } from '../src/shared/math.ts'
import { Road, type RouteData } from '../src/shared/road.ts'
import { packCar, packOther, packState, SEATS, Session, type Player } from '../src/shared/session.ts'
import { Terrain } from '../src/shared/terrain.ts'
import { isLight, isWeather } from '../src/shared/weather.ts'
import { board, isRun, lightOf, routeOf, scored, ROUTES } from '../src/shared/routes.ts'
import { times } from './times.ts'
import { TICK } from '../src/shared/vehicle.ts'

const maps = new Map<string, Promise<Terrain>>()
/** Each map is read once and shared by all rooms. */
const loadMap = (key: string) => {
  let map = maps.get(key)
  if (!map) {
    map = (async () => {
      const [text, bin] = await Promise.all([readFile(`public/routes/${key}.json`, 'utf8'), readFile(`public/routes/${key}.bin`)])
      return Terrain.load(new Road(JSON.parse(text) as RouteData), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer)
    })()
    maps.set(key, map); map.catch(() => maps.delete(key))
  }
  return map
}
/** Route of every open room, by room code. */
export const rooms = new Map<string, string>()

const object = (v: unknown): Record<string, unknown> => typeof v === 'object' && v !== null ? v as Record<string, unknown> : {}
const number = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0
const COLOURS = ['carmine', 'silver', 'graphite', 'blue', 'green', 'white', 'orange', 'yellow']
const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 18) : '') || 'Driver'

/** People who only watch, on top of the players. */
const WATCHERS = 12

/** Private race for up to eight players. All rules and physics live in the shared `Session`. */
export class RaceRoom extends Room {
  maxClients = SEATS + WATCHERS
  maxMessagesPerSecond = 150
  private session!: Session
  private host = ''
  private readonly watchers = new Map<string, { name: string; watch: number }>()

  async onCreate(options: unknown) {
    // The route belongs to the room, because every browser has to load its map first.
    const route = (routeOf(object(options).route) ?? ROUTES[0]).key
    this.session = new Session(await loadMap(route)); rooms.set(this.roomId, route)
    void this.setPrivate(true)
    const { session } = this
    const player = (client: Client) => session.players.find(p => p.id === client.sessionId)

    // Echoed at once, so that a browser can measure its connection.
    this.onMessage('ping', (client, at: unknown) => { if (typeof at === 'number') client.send('pong', at) })
    this.onMessage('hello', () => this.tell())
    this.onMessage('me', (client, data: unknown) => {
      const p = player(client), d = object(data)
      if (!p || session.phase !== 'lobby' && session.phase !== 'results') return
      this.describe(p, d)
      if (typeof d.ready === 'boolean') p.ready = d.ready
      this.tell()
    })
    this.onMessage('settings', (client, data: unknown) => {
      if (client.sessionId !== this.host || session.phase !== 'lobby') return
      const d = object(data)
      if (isRun(d.run)) session.run = d.run
      if (d.density === 0.5 || d.density === 1 || d.density === 1.5) session.density = d.density
      if (isWeather(d.weather)) session.weather = d.weather
      if (isLight(d.light)) session.light = d.light
      this.tell()
    })
    this.onMessage('start', client => {
      if (client.sessionId !== this.host || session.phase !== 'lobby' || session.players.some(p => p.id !== this.host && !p.ready) || !session.enough) return
      session.start(Math.floor(Math.random() * 1e6))
      this.tell()
    })
    this.onMessage('again', client => {
      if (client.sessionId !== this.host || session.phase !== 'results') return
      session.lobby(); this.tell()
    })
    // [first sequence number, then per tick: throttle, brake, steer, handbrake, shift]
    this.onMessage('i', (client, data: unknown) => {
      const p = player(client)
      if (!p || !Array.isArray(data) || data.length > 61 || !Number.isSafeInteger(data[0])) return
      for (let i = 1, seq = data[0] as number; i + 4 < data.length; i += 5, seq++) session.input(p, seq, {
        throttle: number(data[i], 0, 1), brake: number(data[i + 1], 0, 1), steer: number(data[i + 2], -1, 1), handbrake: data[i + 3] === 1, shift: Math.round(number(data[i + 4], -1, 1)),
      })
    })
    this.onMessage('recover', client => { const p = player(client); if (p) session.recover(p) })
    this.onMessage('watch', (client, index: unknown) => { const p = player(client) ?? this.watchers.get(client.sessionId); if (p) p.watch = Math.round(number(index, 0, SEATS - 1)) })

    let late = 0, phase = session.phase
    this.setSimulationInterval(delta => {
      late = Math.min(late + delta / 1000, 0.25)
      while (late >= TICK) {
        late -= TICK
        session.step()
        if (session.phase !== 'lobby' && session.tick % 3 === 0) this.snapshot(session.tick % 6 === 0)
      }
      if (session.phase !== phase) { phase = session.phase; if (phase === 'results') { this.snapshot(true); for (const p of session.players) if (session.run !== 'convoy' && (scored(session.run) ? !p.left : p.finish)) times.add(board(session.road.data.key, session.run), { name: p.name, car: p.spec.id, time: p.finish || session.time, top: p.top, score: session.run === 'weave' ? p.weave.points : Math.round(Math.min(p.v.s, session.span[1]) - session.span[0]), density: session.density }) } this.tell() }
    }, 1000 / 60)
  }

  onDispose() { rooms.delete(this.roomId) }

  private describe(p: Player, d: Record<string, unknown>) {
    if ('name' in d) p.name = cleanName(d.name)
    if (typeof d.paint === 'string' && COLOURS.includes(d.paint)) p.paint = d.paint
    if (typeof d.car === 'string') this.session.choose(p, d.car)
    if (typeof d.automatic === 'boolean') p.assists.automatic = d.automatic
    for (const k of ['abs', 'tc', 'esc'] as const) if (typeof d[k] === 'boolean') p.assists[k] = d[k]
    if ('steering' in d) p.assists.steering = number(d.steering, 0, 1)
  }

  /** Lobby and results, sent when something changes. */
  private tell() {
    const { session } = this
    this.broadcast('lobby', {
      phase: session.phase, host: this.host, run: session.run, density: session.density, weather: session.weather, light: lightOf(session.run, session.light), order: session.ranking(), watchers: [...this.watchers.values()].map(w => w.name),
      players: session.players.map(p => ({ id: p.id, name: p.name, paint: p.paint, car: p.spec.id, ready: p.ready, connected: p.connected, left: p.left, finish: p.finish, out: p.v.eliminated, s: Math.round(p.v.s), top: p.top, hits: p.hits, points: p.weave.points })),
    })
  }

  /** Twenty times a second: own car in full, the others in brief. Traffic near the player ten times a second. */
  private snapshot(traffic: boolean) {
    const { session } = this, others = session.players.map(packOther), { hits } = session
    session.hits = []
    for (const client of this.clients) {
      const index = session.players.findIndex(p => p.id === client.sessionId), p = session.players[index], watcher = this.watchers.get(client.sessionId)
      if (watcher) {
        client.send('s', [session.tick, session.phase === 'countdown' ? 0 : session.phase === 'race' ? 1 : 2, session.time, 0, [], 0, others, hits])
        if (traffic) this.traffic(client, session.players[watcher.watch] ?? session.players[0])
      }
      if (!p) continue
      client.send('s', [session.tick, session.phase === 'countdown' ? 0 : session.phase === 'race' ? 1 : 2, session.time, p.ack, packState(p.v), p.penalty, others.filter((_, i) => i !== index), hits, p.weave.points, p.weave.chain])
      if (!traffic) continue
      this.traffic(client, p.finish || p.v.eliminated ? session.players[p.watch] ?? p : p)
    }
  }

  private traffic(client: Client, seen?: Player) {
    if (seen) client.send('t', [this.session.tick, ...this.session.traffic.cars.filter(c => c.s > seen.v.s - 350 && c.s < seen.v.s + 1300).map(packCar)])
  }

  onJoin(client: Client, options: unknown) {
    const d = object(options)
    if (d.watch === true) {
      if (this.watchers.size >= WATCHERS) throw new Error('No room for more spectators.')
      this.watchers.set(client.sessionId, { name: cleanName(d.name), watch: 0 }); this.tell(); return
    }
    if (this.session.phase !== 'lobby') throw new Error('The race has already started.')
    if (this.session.players.length >= SEATS) throw new Error('All seats are taken.')
    const p = this.session.add(client.sessionId, cleanName(d.name), 'carmine')
    this.describe(p, d)
    this.host ||= client.sessionId
    this.tell()
  }

  onDrop(client: Client) {
    const p = this.session.players.find(p => p.id === client.sessionId)
    if (p) p.connected = false
    this.allowReconnection(client, 20).catch(() => { /* `onLeave` follows */ })
    this.tell()
  }

  onReconnect(client: Client) {
    const p = this.session.players.find(p => p.id === client.sessionId)
    if (p) p.connected = true
    this.tell()
  }

  onLeave(client: Client) {
    if (this.watchers.delete(client.sessionId)) { this.tell(); return }
    const { session } = this, p = session.players.find(p => p.id === client.sessionId)
    if (!p) return
    p.left = true; p.connected = false
    if (session.phase === 'lobby') session.players = session.players.filter(q => q !== p)
    if (this.host === client.sessionId) this.host = session.players.find(q => !q.left && q.connected)?.id ?? session.players.find(q => !q.left)?.id ?? ''
    this.tell()
  }
}
