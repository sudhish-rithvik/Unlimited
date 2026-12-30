import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Driver } from '../src/shared/driver.ts'
import { Road, type RouteData } from '../src/shared/road.ts'
import { bodyOf, packCar, packOther, packState, Session, stepPlayer, unpackCar, unpackOther, unpackState } from '../src/shared/session.ts'
import { Terrain } from '../src/shared/terrain.ts'
import { CARS, idleControls, speedOf } from '../src/shared/vehicle.ts'

const data = JSON.parse(readFileSync('public/routes/a9.json', 'utf8')) as RouteData, file = readFileSync('public/routes/a9.bin')
const road = new Road(data), terrain = await Terrain.load(road, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)

function race(names: string[], density = 1) {
  const s = new Session(terrain); s.density = density
  for (const n of names) s.add(n, n, 'blue')
  s.start(5)
  while (s.phase === 'countdown') s.step()
  return s
}

test('a car predicted from the same inputs matches the server exactly', () => {
  const s = race(['a'], 0), [p] = s.players, driver = new Driver()
  let own = unpackState(packState(p.v)); const sent = new Map<number, ReturnType<typeof packState>>()
  for (let seq = 1; seq < 900; seq++) {
    const c = driver.control(own, CARS[0], road, s.traffic, 70)
    stepPlayer(own, CARS[0], c, p.assists, terrain, false); sent.set(seq, packState(own))
    s.input(p, seq, c); s.step()
    if (p.ack) assert.deepEqual(packState(p.v), sent.get(p.ack))
  }
  assert.ok(speedOf(own) > 50)
  own = unpackState(packState(own)); assert.equal(own.wheels.length, 4)
})

test('sending inputs faster than time passes gains nothing', () => {
  const s = race(['honest', 'cheat'], 0), [a, b] = s.players, go = { ...idleControls(), throttle: 1 }
  let q = 0
  for (let i = 1; i <= 300; i++) { s.input(a, i, go); for (let k = 0; k < 4; k++) s.input(b, ++q, go); s.step() }
  assert.ok(Math.abs(speedOf(a.v) - speedOf(b.v)) < 3, `${speedOf(a.v)} against ${speedOf(b.v)}`)
})

test('uneven arrival is evened out and a silent player rolls to a stop', () => {
  const s = race(['a'], 0), [p] = s.players, go = { ...idleControls(), throttle: 1 }
  let seq = 0
  for (let i = 0; i < 600; i++) { if (i % 6 === 0) for (let k = 0; k < 6; k++) s.input(p, ++seq, go); s.step() }
  assert.ok(seq - p.ack < 12, `server is ${seq - p.ack} inputs behind`)
  for (let i = 0; i < 1200; i++) s.step()
  assert.ok(speedOf(p.v) < 1)
})

test('two players who touch are both damaged', () => {
  const s = race(['a', 'b'], 0), [a, b] = s.players, f = road.frame(8000), d = road.laneCentre(1)
  for (const [p, at, v] of [[a, 8000, 60], [b, 8006, 45]] as const) { const g = road.frame(at); Object.assign(p.v, { x: g.x + g.tz * d, z: g.z - g.tx * d, yaw: Math.atan2(f.tx, f.tz), vx: f.tx * v, vz: f.tz * v, s: at, d }) }
  let seq = 0
  for (let i = 0; i < 60; i++) { seq++; s.input(a, seq, idleControls()); s.input(b, seq, idleControls()); s.step() }
  assert.ok(a.v.damage.front > 0.05 && b.v.damage.rear > 0.05, JSON.stringify([a.v.damage, b.v.damage]))
  assert.ok(a.hits && b.hits)
  assert.ok(Math.hypot(bodyOf(a.v, CARS[0]).x - b.v.x, a.v.z - b.v.z) > CARS[0].length * 0.9)
})

test('traffic survives packing', () => {
  const s = race(['a'])
  assert.ok(s.traffic.cars.length > 50)
  for (const c of s.traffic.cars) {
    const u = unpackCar(packCar(c))
    assert.deepEqual([u.id, u.kind, u.dir, u.lane, u.paint, u.signal, u.brake], [c.id, c.kind, c.dir, c.lane, c.paint, c.signal, c.brake])
    assert.ok(Math.abs(u.s - c.s) < 0.01 && Math.abs(u.d - c.d) < 0.01)
  }
})

test('eight drivers race through traffic to a result, well within real time', () => {
  const s = race(['1', '2', '3', '4', '5', '6', '7', '8']), drivers = s.players.map((_, i) => { const d = new Driver(); d.lane = i % 2 + 1; return d })
  // Start near the finish so that the race ends quickly.
  s.players.forEach((p, i) => { const at = s.span[1] - 1500 - Math.floor(i / 2) * 25, lane = road.laneCentre(i % 2 + 1), f = road.frame(at); Object.assign(p.v, { x: f.x + f.tz * lane, z: f.z - f.tx * lane, y: terrain.surface(f.x + f.tz * lane, f.z - f.tx * lane, at).y + CARS[0].cg, yaw: Math.atan2(f.tx, f.tz), s: at, d: lane }) })
  s.traffic.cars.length = 0; s.traffic.populate(13400, 200)
  const begin = performance.now(); let ticks = 0
  while (s.phase === 'race' && ticks < 60 * 200) { s.players.forEach((p, i) => s.input(p, ticks + 1, drivers[i].control(p.v, CARS[0], road, s.traffic, 50 + i))); s.step(); ticks++ }
  const each = (performance.now() - begin) / ticks
  console.log(`8 players: ${each.toFixed(2)} ms per tick, ${s.players.filter(p => p.finish).length} finished, ${s.players.filter(p => p.v.eliminated).length} out, ${s.traffic.cars.length} vehicles`)
  assert.equal(s.phase, 'results')
  assert.ok(s.players.filter(p => p.finish).length >= 5)
  const order = s.ranking().map(i => s.players[i].finish).filter(Boolean)
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
  assert.ok(each < 8, `${each} ms per tick`)
})

test('others are told where a car is and how damaged it is', () => {
  const s = race(['a'], 0), [p] = s.players
  p.v.damage.front = 0.5; p.v.damage.cooling = 1
  const o = unpackOther(packOther(p, 3))
  assert.equal(o.index, 3); assert.ok(Math.abs(o.x - p.v.x) < 0.001); assert.equal(o.damage.front, 0.5); assert.equal(o.damage.engine, 0.7); assert.equal(o.damage.left, 0)
})

test('every car can race, and the chosen one decides how it drives', () => {
  const s = new Session(terrain); s.density = 0
  for (const c of CARS) s.choose(s.add(c.id, c.name, 'blue'), c.id)
  s.choose(s.players[0], 'no such car'); assert.equal(s.players[0].spec, CARS[0])
  s.start(5); s.traffic.cars.length = 0
  while (s.phase === 'countdown') s.step()
  for (let q = 1; q < 60 * 4; q++) { for (const p of s.players) s.input(p, q, { ...idleControls(), throttle: 1 }); s.step() }
  const speeds = Object.fromEntries(s.players.map(p => [p.spec.id, speedOf(p.v)]))
  assert.ok(speeds.kaede > speeds.lahn + 5, JSON.stringify(speeds))
  assert.ok(s.players.every(p => !p.v.eliminated && speedOf(p.v) > 15), JSON.stringify(speeds))
})
