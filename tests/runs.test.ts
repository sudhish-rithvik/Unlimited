import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Track } from '../src/shared/ghost.ts'
import { Road, type RouteData } from '../src/shared/road.ts'
import { CYCLE, CYCLE_TIME, lightAt } from '../src/shared/weather.ts'
import { CONVOY, ENDURE, lightOf, RUNS, span, trafficOf } from '../src/shared/routes.ts'
import { Session, type Player } from '../src/shared/session.ts'
import { Terrain } from '../src/shared/terrain.ts'
import { idleControls, TICK } from '../src/shared/vehicle.ts'

const data = JSON.parse(readFileSync('public/routes/a9.json', 'utf8')) as RouteData, file = readFileSync('public/routes/a9.bin')
const road = new Road(data), terrain = await Terrain.load(road, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)

const mark = (t: number) => ({ s: 100 + t * 50, x: t * 50, y: 400 + t, z: -t * 3, yaw: 3.1 + t * 0.1, pitch: 0.01, roll: -0.02, speed: 50, steer: 0.05 })

test('a drive comes back from storage as it was, and tells when it passed a place', () => {
  const t = new Track(); for (let i = 0; i < 60 * 20; i++) t.record(i * TICK, mark(i * TICK))
  assert.equal(t.marks.length, 100)
  const back = Track.unpack(JSON.parse(JSON.stringify(t.pack())))!, m = back.at(7.31)!
  // Rounded to centimetres, and marks are taken at the first tick after their time.
  assert.ok(Math.abs(m.x - 7.31 * 50) < 1 && Math.abs(m.yaw - (3.1 + 0.731)) < 0.01, JSON.stringify(m))
  assert.ok(Math.abs(back.timeAt(100 + 9 * 50)! - 9) < 0.03); assert.equal(back.timeAt(5000), undefined); assert.equal(back.timeAt(50), 0)
  assert.equal(back.at(500), undefined); assert.equal(Track.unpack([1, 2]), undefined); assert.equal(Track.unpack('x'), undefined)
})

test('a ghost turns the short way round and jumps instead of gliding when it was put back on the road', () => {
  const t = new Track(); t.marks.push({ ...mark(0), yaw: 3.1 }, { ...mark(0), yaw: -3.1 }, { ...mark(0), x: 500, yaw: -3.1 })
  assert.ok(Math.abs(Math.abs(t.at(0.1)!.yaw) - Math.PI) < 0.01); assert.equal(t.at(0.21)!.x, 0); assert.equal(t.at(0.39)!.x, 500)
})

test('time trial and night race use the sprint, with an empty road or in the dark', () => {
  for (const run of ['trial', 'night'] as const) assert.deepEqual(span(road, run), span(road, 'sprint'))
  assert.equal(trafficOf('trial', 1.5), 0); assert.equal(trafficOf('night', 1.5), 1.5); assert.equal(lightOf('night', 'day'), 'night'); assert.equal(lightOf('sprint', 'day'), 'day')
  const s = new Session(terrain); s.run = 'trial'; s.add('a', 'a', 'blue'); s.start(1); for (let i = 0; i < 300; i++) s.step()
  assert.equal(s.traffic.cars.length, 0)
  for (const run of RUNS) { const [a, b] = span(road, run); assert.ok(a > 0 && b > a + 7000 && b < road.length) }
})

/** Moves a car along its lane without a driver. */
const put = (p: Player, at: number, speed: number) => { const f = road.frame(at), d = road.laneCentre(1); Object.assign(p.v, { s: at, d, x: f.x + f.tz * d, z: f.z - f.tx * d, vx: f.tx * speed, vz: f.tz * speed, yaw: Math.atan2(f.tx, f.tz), yawRate: 0 }) }

test('a convoy counts only the way its cars drive close together, and needs two', () => {
  const s = new Session(terrain); s.run = 'convoy'; s.density = 0
  const a = s.add('a', 'a', 'blue'); assert.ok(!s.enough)
  const b = s.add('b', 'b', 'blue'); assert.ok(s.enough)
  s.start(3); while (s.phase === 'countdown') s.step()
  s.traffic.cars.length = 0
  let at = 2000
  const drive = (seconds: number, gap: number) => { const from = s.together; for (let i = 0; i < seconds * 60; i++) { at += 40 * TICK; put(a, at + gap, 40); put(b, at, 40); s.step() } return s.together - from }
  const close = drive(10, 60), apart = drive(10, CONVOY + 60)
  assert.ok(Math.abs(close - 400) < 15, String(close)); assert.ok(apart < 2, String(apart))
  assert.equal(a.weave.points, Math.round(s.together)); assert.equal(a.weave.chain, 1)
  // With only one car still driving there is no convoy.
  a.v.eliminated = true; assert.ok(drive(3, 60) < 2)
})

test('endurance ends after its time and orders by distance, those who arrived first', () => {
  const s = new Session(terrain); s.run = 'endure'; s.density = 0
  const [a, b, c] = ['a', 'b', 'c'].map(n => s.add(n, n, 'blue'))
  s.start(3); while (s.phase === 'countdown') s.step()
  s.traffic.cars.length = 0
  put(a, 9000, 0); put(b, 12000, 0); put(c, span(road, 'endure')[1] + 1, 0); s.time = ENDURE - 0.5
  for (let q = 1; s.phase === 'race' && q < 90; q++) { for (const p of [a, b, c]) s.input(p, q, { ...idleControls(), handbrake: true }); s.step() }
  assert.equal(s.phase, 'results'); assert.ok(s.time < ENDURE + 0.1 && c.finish > 0 && !a.finish)
  assert.deepEqual(s.ranking(), [2, 1, 0])
})

test('the changing light runs through all its lights without a jump', () => {
  const seen = new Set<string>(); let before = lightAt(0)
  assert.deepEqual(before, { from: 'day', to: 'evening', mix: 0 }); assert.deepEqual(lightAt(CYCLE_TIME), before)
  for (let t = 0.5; t <= CYCLE_TIME * 1.5; t += 0.5) {
    const now = lightAt(t); seen.add(now.from)
    if (now.from === before.from) assert.ok(now.mix >= before.mix && now.mix - before.mix < 0.02)
    else { assert.ok(before.mix > 0.97 && now.mix === 0); assert.equal(now.from, before.to) }
    before = now
  }
  assert.equal(seen.size, new Set(CYCLE.map(c => c[0])).size)
})
