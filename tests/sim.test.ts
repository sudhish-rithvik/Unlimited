import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Road, type RouteData } from '../src/shared/road.ts'
import { Terrain } from '../src/shared/terrain.ts'
import { KINDS, Traffic } from '../src/shared/traffic.ts'
import { WEATHER } from '../src/shared/weather.ts'
import { applyDamage, CARS, collideBodies, collideRails, createVehicle, defaultAssists, forwardSpeed, idleControls, noDamage, stepVehicle, TICK, type Body, type Controls } from '../src/shared/vehicle.ts'

const data = JSON.parse(readFileSync('public/routes/a9.json', 'utf8')) as RouteData
const file = readFileSync('public/routes/a9.bin')
const road = new Road(data)
const terrain = await Terrain.load(road, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
const spec = CARS[0]

function drive(seconds: number, control: (t: number, v: ReturnType<typeof createVehicle>) => Partial<Controls>, s = 4200, d = road.laneCentre(1), assists = defaultAssists()) {
  const v = createVehicle(spec, terrain, s, d)
  for (let t = 0; t < seconds; t += TICK) stepVehicle(v, spec, { ...idleControls(), ...control(t, v) }, assists, terrain)
  return v
}
/** A simple driver that looks ahead and steers towards a lane, using only the steering input. */
const follow = (d: number, look = 0.9) => (v: ReturnType<typeof createVehicle>) => {
  const f = road.frame(v.s + Math.max(12, forwardSpeed(v) * look)), x = f.x + f.tz * d - v.x, z = f.z - f.tx * d - v.z
  const error = Math.atan2(x, z) - v.yaw
  return Math.atan2(Math.sin(error), Math.cos(error)) * 9
}

test('road is continuous, gently curved and within grade limits', () => {
  assert.ok(data.length > 30_000 && data.length < 36_000)
  let a = road.frame(0), turn = 0
  for (let s = 5; s <= road.length; s += 5) {
    const b = road.frame(s, {} as typeof a)
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5) < 0.1, `gap at ${s}`)
    assert.ok(a.tx * b.tx + a.tz * b.tz > Math.cos(0.02), `kink at ${s}`)
    assert.ok(Math.abs(b.k) < 1 / 550 && Math.abs(b.grade) < 0.065, `design limit at ${s}`)
    turn += Math.abs(b.k) * 5; a = b
  }
  assert.ok(turn > 6, 'the route must contain real bends')
})

test('projection returns the same place on the road', () => {
  for (let s = 50; s < road.length - 50; s += 337) for (const d of [-14, -3, 6, 15]) {
    const f = road.frame(s), p = road.project(f.x + f.tz * d, f.z - f.tx * d)!
    assert.ok(Math.abs(p.s - s) < 0.05 && Math.abs(p.d - d) < 0.02, `${s} ${d}`)
  }
})

test('ground meets the pavement edge everywhere', () => {
  for (let s = 20; s < road.length; s += 90) for (const side of [-1, 1]) {
    const f = road.frame(s), edge = road.edge(f.lanes)
    const at = (d: number) => [f.x + f.tz * d * side, f.z - f.tx * d * side] as const
    const paved = terrain.surface(...at(edge - 0.05), s).y, ground = terrain.surface(...at(edge + 0.05), s).y
    assert.ok(Math.abs(paved - ground) < 0.12, `step of ${paved - ground} at ${s}`)
  }
})

test('lanes stay on the pavement and between two and four', () => {
  for (let s = 0; s < road.length; s += 25) {
    const lanes = road.lanes(s)
    assert.ok(lanes >= 2 && lanes <= 4)
    assert.ok(road.laneCentre(Math.round(lanes) - 1) + 1.9 < road.edge(lanes))
  }
})

test('car rests level and does not creep', () => {
  const v = drive(4, () => ({ brake: 0 }))
  assert.ok(Math.hypot(v.vx, v.vz) < 0.2, `moved at ${Math.hypot(v.vx, v.vz)}`)
  assert.ok(Math.abs(v.roll) < 0.05 && Math.abs(v.pitch) < 0.06)
  assert.ok(Math.abs(v.y - spec.cg - terrain.surface(v.x, v.z, v.s).y) < 0.05)
})

test('acceleration, gears and top speed are plausible', () => {
  let hundred = 0, two = 0
  const steer = follow(road.laneCentre(1))
  const v = drive(45, (t, q) => { const k = forwardSpeed(q) * 3.6; if (!hundred && k > 100) hundred = t; if (!two && k > 200) two = t; return { throttle: 1, steer: steer(q) } })
  const top = forwardSpeed(v) * 3.6
  console.log(`0-100 ${hundred.toFixed(1)} s, 0-200 ${two.toFixed(1)} s, ${top.toFixed(0)} km/h after 45 s in gear ${v.gear}`)
  assert.ok(hundred > 2.6 && hundred < 5.5 && two > 8 && two < 17 && top > 270 && top < 340)
})

test('braking distance from 100 km/h is 28 to 45 m', () => {
  let from = 0, end = 0, braking = false
  drive(16, (_, q) => { const v = forwardSpeed(q); if (!braking && v > 27.8) { braking = true; from = q.s } if (braking && !end && v < 0.5) end = q.s; return { throttle: braking ? 0 : 1, brake: braking ? 1 : 0, steer: follow(road.laneCentre(1))(q) } })
  console.log(`100-0 in ${(end - from).toFixed(1)} m`)
  assert.ok(end - from > 28 && end - from < 45)
})

test('car leaves the lane in a bend without steering and follows it with steering', () => {
  let s = 0
  for (let q = 3000; q < 30000; q += 10) if (Math.abs(road.frame(q).k) > 1 / 750 && Math.abs(road.frame(q + 150).k) > 1 / 900) { s = q; break }
  const target = road.laneCentre(1), hold = (q: ReturnType<typeof createVehicle>) => ({ throttle: forwardSpeed(q) < 50 ? 1 : 0.2 })
  const straight = drive(9, (_, q) => hold(q), s - 150), steered = drive(9, (_, q) => ({ ...hold(q), steer: follow(target)(q) }), s - 150)
  assert.ok(Math.abs(straight.d - target) > 4, 'the road must not steer the car')
  assert.ok(Math.abs(steered.d - target) < 1.2, `offset ${steered.d - target}`)
})

test('full steering at 200 km/h stays controllable', () => {
  let worst = 0
  drive(14, (t, q) => { const fast = forwardSpeed(q) > 55; if (t > 11) worst = Math.max(worst, Math.abs(q.yawRate)); return { throttle: fast ? 0.3 : 1, steer: t > 11 && t < 11.7 ? 1 : t > 11.7 && t < 12.4 ? -1 : follow(road.laneCentre(1))(q) } }, 12000)
  assert.ok(worst > 0.08 && worst < 0.6, `yaw rate ${worst}`)
})

test('guardrail keeps the car on the road', () => {
  const v = createVehicle(spec, terrain, 5000, road.laneCentre(0)); let hits = 0
  for (let t = 0; t < 12; t += TICK) { stepVehicle(v, spec, { ...idleControls(), throttle: 0.6, steer: -0.3 }, defaultAssists(), terrain); if (collideRails(v, spec, road)) hits++ }
  assert.ok(hits > 0 && v.d > 0, `d ${v.d}`)
})

test('damage grows with the speed lost, and head-on impacts eliminate', () => {
  const player = (v: number): Body => ({ x: 0, z: 0, yaw: 0, vx: 0, vz: v, yawRate: 0, mass: 1560, length: 4.36, width: 2, })
  const other = (v: number, yaw = 0, x = 0): Body => ({ x, z: 4.4, yaw, vx: 0, vz: v, yawRate: 0, mass: 1500, length: 4.7, width: 1.84 })
  const run = (a: Body, b: Body) => { const damage = noDamage(), hit = collideBodies(a, b)!; return { damage, out: applyDamage(damage, hit, a.mass), hit } }
  const tap = run(player(33), other(30)), shunt = run(player(45), other(30)), head = run(player(40), other(-35, Math.PI))
  assert.ok(!tap.out && tap.damage.front < 0.15)
  assert.ok(!shunt.out && shunt.damage.front > tap.damage.front && shunt.damage.cooling > 0)
  assert.ok(head.out && Math.abs(head.hit.closing - 75) < 1)
})

test('traffic keeps lanes and distance, overtakes, and does not collide on its own', () => {
  const traffic = new Traffic(road, 5, 12)
  let s = 5000, changes = 0, overlaps = 0
  traffic.populate(s)
  const signals = new Map<number, number>()
  for (let t = 0; t < 90; t += 1 / 30) {
    s += 38 / 30
    traffic.step(1 / 30, [{ s, d: road.laneCentre(1), v: 38, length: 4.4, width: 2 }], [s])
    for (const c of traffic.cars) { if (c.signal && !signals.get(c.id)) changes++; signals.set(c.id, c.signal); assert.ok(Math.abs(c.d) > 2.75 && Math.abs(c.d) < road.edge(road.lanes(c.s)), `off road ${c.d}`) }
    if (Math.round(t * 30) % 15 === 0) for (let i = 0; i < traffic.cars.length; i++) for (let j = i + 1; j < traffic.cars.length; j++) {
      const a = traffic.cars[i], b = traffic.cars[j]
      if (Math.abs(a.d - b.d) < 1.5 && Math.abs(a.s - b.s) < (KINDS[a.kind].length + KINDS[b.kind].length) / 2) { overlaps++; console.log(t.toFixed(1), JSON.stringify([a, b])) }
    }
  }
  const kinds = new Set(traffic.cars.map(c => c.kind))
  console.log(`${traffic.cars.length} vehicles, ${changes} lane changes, ${overlaps} overlaps, kinds ${[...kinds].join(' ')}`)
  assert.ok(traffic.cars.length > 60 && changes > 15 && kinds.size >= 5)
  assert.equal(overlaps, 0)
})

test('the same seed gives the same traffic', () => {
  const run = () => { const t = new Traffic(road, 9, 10); t.populate(8000); for (let i = 0; i < 600; i++) t.step(1 / 30, [], [8000 + i]); return t.cars.map(c => [c.id, c.s, c.d, c.v]) }
  assert.deepEqual(run(), run())
})

test('a rear-end collision marks the right ends of both vehicles', () => {
  const traffic = new Traffic(road, 3, 0), v = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, yawRate: 0, mass: 1500, length: 4.36, width: 2 }
  const f = road.frame(5000), d = road.laneCentre(1)
  traffic.cars.push({ id: 1, kind: 'sedan', dir: 1, lane: 1, paint: 0, s: 5000, d, v: 0, accel: 0, desired: 20, signal: 0, drift: 0, patience: 9, headway: 1, brake: false })
  Object.assign(v, { x: f.x + f.tz * d - f.tx * 4.4, z: f.z - f.tx * d - f.tz * 4.4, yaw: Math.atan2(f.tx, f.tz), vx: f.tx * 30, vz: f.tz * 30 })
  let angle = 9
  traffic.collide(v, 4995.6, impact => { angle = impact.angle })
  assert.ok(Math.abs(angle) < 0.75, `player hit at the front, got ${angle}`)
  const harm = traffic.cars[0].harm!
  assert.ok(harm[1] > 0.5 && harm[0] === 0 && harm[2] === 0 && harm[3] === 0, `rear only, got ${harm}`)
})

test('with steering help the car launches straight on a sloping road', () => {
  for (const s of [300, 2000, 6900, 12000]) {
    const v = createVehicle(CARS[0], terrain, s, road.laneCentre(1)), yaw = v.yaw
    while (forwardSpeed(v) < 23) stepVehicle(v, CARS[0], { ...idleControls(), throttle: 1 }, defaultAssists(), terrain)
    assert.ok(Math.abs(v.yaw - yaw) < 0.03, `turned ${(v.yaw - yaw).toFixed(3)} rad at ${s} m`)
  }
})

test('the figures shown in the garage are what the simulation reaches', () => {
  for (const spec of CARS) {
    let v = createVehicle(spec, terrain, 6900, road.laneCentre(1))
    const step = (c: Partial<ReturnType<typeof idleControls>>) => stepVehicle(v, spec, { ...idleControls(), ...c }, defaultAssists(), terrain)
    let t = 0, to100 = 0
    while (forwardSpeed(v) * 3.6 < 200 && t < 60) { step({ throttle: 1 }); t += 1 / 60; if (!to100 && forwardSpeed(v) * 3.6 >= 100) to100 = t }
    assert.ok(Math.abs(to100 - spec.measured.to100) < 0.3, `0 to 100: ${to100.toFixed(2)}`); assert.ok(Math.abs(t - spec.measured.to200) < 0.7, `0 to 200: ${t.toFixed(2)}`)
    v = createVehicle(spec, terrain, 6900, road.laneCentre(1))
    while (forwardSpeed(v) * 3.6 < 100) step({ throttle: 1 })
    const from = { x: v.x, z: v.z }
    while (forwardSpeed(v) > 0.3) step({ brake: 1 })
    const stop = Math.hypot(v.x - from.x, v.z - from.z); assert.ok(Math.abs(stop - spec.measured.stop) < 2, `100 to 0: ${stop.toFixed(1)}`)
  }
})

test('rain lengthens the braking distance and slows the traffic', () => {
  const stop = (wet: number) => {
    const s = 8000, d = road.laneCentre(1), v = createVehicle(spec, terrain, s, d)
    const go = (c: Partial<Controls>) => stepVehicle(v, spec, { ...idleControls(), ...c, steer: follow(d)(v) }, defaultAssists(), terrain, wet)
    while (forwardSpeed(v) < 27.8) go({ throttle: 1 })
    const from = v.s; while (forwardSpeed(v) > 0.5) go({ brake: 1 })
    return v.s - from
  }
  const dry = stop(WEATHER.clear.wet), wet = stop(WEATHER.rain.wet)
  console.log(`100-0 dry ${dry.toFixed(1)} m, rain ${wet.toFixed(1)} m`)
  assert.ok(wet > dry * 1.2 && wet < dry * 1.8, `${dry} and ${wet}`)
  const pace = (k: number) => {
    const t = new Traffic(road, 5, 9); t.pace = k; t.populate(8000, 110)
    for (let i = 0; i < 1200; i++) t.step(TICK, [], [8000 + i * TICK * 30])
    const cars = t.cars.filter(c => c.dir > 0); return cars.reduce((n, c) => n + c.v, 0) / cars.length
  }
  assert.ok(pace(WEATHER.rain.pace) < pace(1) * 0.93)
})
