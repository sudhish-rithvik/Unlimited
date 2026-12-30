import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Road, type RouteData } from '../src/shared/road.ts'
import { LIFE } from '../src/shared/routes.ts'
import { Session } from '../src/shared/session.ts'
import { Terrain } from '../src/shared/terrain.ts'
import { Traffic, type TrafficCar } from '../src/shared/traffic.ts'
import { idleControls, TICK } from '../src/shared/vehicle.ts'
import { Weave } from '../src/shared/weave.ts'

const data = JSON.parse(readFileSync('public/routes/a9.json', 'utf8')) as RouteData, file = readFileSync('public/routes/a9.bin')
const road = new Road(data), terrain = await Terrain.load(road, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)

const car = (id: number, s: number, d: number, v = 30): TrafficCar => ({ id, kind: 'sedan', dir: 1, lane: 1, paint: 0, s, d, v, accel: 0, desired: v, signal: 0, drift: 0, patience: 0, headway: 1, brake: false })
/** Drives straight past the given cars. */
function pass(cars: TrafficCar[], speed: number, seconds = 8, weave = new Weave(), from = 0) {
  const t = new Traffic(road, 1); t.cars.push(...cars)
  for (let i = 0, s = from; i < seconds / TICK; i++) { s += speed * TICK; for (const c of t.cars) c.s += c.v * TICK; weave.step({ s, d: 8, speed, length: 4.4, width: 1.9 }, t, TICK) }
  return weave
}

test('a close pass is worth more than a wide one, and quick passes multiply', () => {
  const near = pass([car(1, 60, 10.4)], 60).points, wide = pass([car(1, 60, 12.8)], 60).points
  assert.ok(near > wide * 3, `${near} and ${wide}`)
  const three = pass([car(1, 40, 10.4), car(2, 60, 5.6), car(3, 80, 10.4)], 60)
  assert.ok(three.points > near * 5 && three.chain === 4 || three.best === 4, `${three.points}`)
})

test('standing still, crawling and passing the same vehicle again give nothing', () => {
  assert.equal(pass([car(1, 60, 10.4, 0)], 60).points, 0)
  assert.equal(pass([car(1, 30, 10.4, 12)], 20).points, 0)
  assert.equal(pass([car(1, -50, 10.4, 60)], 40).points, 0)
  const w = new Weave(), first = pass([car(1, 60, 10.4)], 60, 8, w).points
  assert.ok(first > 0); assert.equal(pass([car(1, 60, 10.4)], 60, 8, w).points, first)
})

test('a contact ends the chain', () => { const w = pass([car(1, 40, 10.4)], 60, 3); assert.equal(w.chain, 2); w.hit(); assert.equal(w.chain, 1) })

test('last car standing: a car far behind is out and the other one wins', () => {
  const s = new Session(terrain); s.run = 'life'; s.density = 0
  const [a, b] = ['a', 'b'].map(n => s.add(n, n, 'blue'))
  s.start(3); while (s.phase === 'countdown') s.step()
  s.traffic.cars.length = 0
  for (let q = 1; s.phase === 'race' && q < 60 * 90; q++) {
    s.input(a, q, { ...idleControls(), throttle: 1, steer: 0 }); s.input(b, q, idleControls())
    // Keeps the first car on the road without a driver.
    if (q === 5) { const f = road.frame(b.v.s + LIFE.behind + 50); Object.assign(a.v, { x: f.x + f.tz * 8, z: f.z - f.tx * 8, s: b.v.s + LIFE.behind + 50, d: 8 }) }
    s.step()
  }
  assert.equal(s.phase, 'results'); assert.ok(b.v.eliminated); assert.ok(!a.v.eliminated && a.finish > 0); assert.equal(s.ranking()[0], 0)
})
