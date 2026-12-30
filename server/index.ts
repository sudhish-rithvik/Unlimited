import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { Room, Server, type Client } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'
import { RaceRoom, rooms } from './race-room.ts'
import { board, isRun, routeOf, scored } from '../src/shared/routes.ts'
import { times } from './times.ts'
import { addDriver, advance, CAPACITY, cars, newRace, start, STEP, type Input } from '../src/race.ts'

class HighwayRoom extends Room {
  maxClients = CAPACITY
  race = newRace()
  host = ''
  driverInputs = new Map<string, Input>()

  onCreate() {
    void this.setPrivate(true)
    this.onMessage('input', (client, data: unknown) => {
      if (this.race.phase !== 'race' || typeof data !== 'object' || data === null) return
      const input = data as Partial<Input>
      this.driverInputs.set(client.sessionId, {
        throttle: input.throttle === true, brake: input.brake === true,
        left: input.left === true, right: input.right === true,
      })
    })
    this.onMessage('car', (client, car: unknown) => {
      if (this.race.phase !== 'lobby' || !validCar(car)) return
      const driver = this.race.drivers.find(driver => driver.id === client.sessionId)
      if (driver) driver.car = car
    })
    this.onMessage('start', client => {
      if (client.sessionId !== this.host || this.race.phase !== 'lobby') return
      void this.lock()
      start(this.race)
    })
    this.onMessage('hello', client => client.send('snapshot', { race: this.race, host: this.host }))
    let accumulator = 0
    let tick = 0
    this.setSimulationInterval(delta => {
      accumulator += Math.min(delta / 1000, 0.2)
      while (accumulator >= STEP) {
        advance(this.race, this.driverInputs)
        accumulator -= STEP
        if (++tick % 3 === 0) this.broadcast('snapshot', { race: this.race, host: this.host })
      }
    }, STEP * 1000)
  }

  onJoin(client: Client, options: { name?: unknown; car?: unknown }) {
    if (this.race.phase !== 'lobby') throw new Error('The race has already started.')
    this.host ||= client.sessionId
    const name = typeof options.name === 'string' ? options.name.trim().slice(0, 22) : ''
    addDriver(this.race, client.sessionId, name || 'Driver', validCar(options.car) ? options.car : 0)
  }

  onLeave(client: Client) {
    this.driverInputs.delete(client.sessionId)
    if (this.race.phase === 'lobby') {
      this.race.drivers = this.race.drivers.filter(driver => driver.id !== client.sessionId)
      if (this.host === client.sessionId) this.host = this.race.drivers[0]?.id ?? ''
    } else if (this.race.phase !== 'results') {
      const driver = this.race.drivers.find(driver => driver.id === client.sessionId)
      if (driver?.status === 'driving') {
        driver.status = 'crashed'
        driver.speed = 0
        driver.incident = 'Disconnected'
      }
    }
  }
}

function validCar(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < cars.length
}

const dist = resolve('dist')
const transport = new WebSocketTransport()
const game = new Server({
  transport,
  greet: false,
  express: (app: ReturnType<WebSocketTransport["getExpressApp"]>) => {
    app.get('/', (_req, res) => res.sendFile(resolve(dist, 'index.html')))
    app.get('/prototype.html', (_req, res) => res.sendFile(resolve(dist, 'prototype.html')))
    app.get('/api/times/:route/:run', (req, res) => { const { route, run } = req.params; if (!routeOf(route) || !isRun(run)) { res.status(404).end(); return } res.set('Cache-Control', 'no-store').json(times.best(board(route, run), 10, scored(run))) })
    // Asked before joining, so that a browser loads the right map.
    app.get('/api/room/:id', (req, res) => { const route = rooms.get(req.params.id); if (route) res.set('Cache-Control', 'no-store').json({ route }); else res.status(404).end() })
    // Built scripts carry a content hash in their name; maps, models and textures keep theirs and are revalidated.
    app.get(/^\/(assets|models|textures|routes)\/(.+)$/, (req, res) => {
      const hashed = req.params[0] === 'assets'
      res.sendFile(`${req.params[0]}/${req.params[1]}`, { root: dist, dotfiles: 'deny', maxAge: hashed ? '1y' : 0, immutable: hashed }, error => { if (error && !res.headersSent) res.status(404).end() })
    })
  },
})
game.define('race', RaceRoom)
// The earlier version of the game.
game.define('a9', HighwayRoom)

if (!existsSync(resolve(dist, 'index.html'))) console.warn('Run npm run build to serve the game from this process.')
const port = Number(process.env.PORT || 3000)
await game.listen(port, process.env.HOST || '0.0.0.0')
console.log(`Unlimited is ready at http://localhost:${port}`)
