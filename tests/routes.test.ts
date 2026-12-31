import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Road, type RouteData } from '../src/shared/road.ts'
import { board, ROUTES, span } from '../src/shared/routes.ts'
import { Terrain } from '../src/shared/terrain.ts'

for (const route of ROUTES) test(`${route.from} to ${route.to} is drivable`, async () => {
  assert.ok(existsSync(`public/routes/${route.key}.json`), 'the map is missing')
  const data = JSON.parse(readFileSync(`public/routes/${route.key}.json`, 'utf8')) as RouteData, file = readFileSync(`public/routes/${route.key}.bin`)
  const road = new Road(data), terrain = await Terrain.load(road, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
  assert.equal(data.key, route.key); assert.equal(data.from, route.from); assert.equal(data.to, route.to)
  let before = road.frame(0), gap = 0
  for (let s = 5; s <= road.length; s += 5) {
    const f = road.frame(s), step = Math.hypot(f.x - before.x, f.z - before.z)
    assert.ok(step > 4 && step < 5.3 && Math.abs(f.y - before.y) < 0.32, `jump at ${s}`)
    assert.ok(Math.abs(f.k) < 1 / 480, `radius ${(1 / Math.abs(f.k)).toFixed(0)} m at ${s}`); assert.ok(Math.abs(f.grade) < 0.06, `grade at ${s}`)
    const lanes = road.lanes(s); assert.ok(lanes >= 2 && lanes <= 4)
    // The ground follows the road and never covers it.
    if (s % 50 === 0) for (const d of [-20, 0, 20]) gap = Math.max(gap, Math.abs(terrain.surface(f.x + f.tz * d, f.z - f.tx * d, s).y - f.y))
    before = f
  }
  assert.ok(gap < 4, `ground is ${gap.toFixed(1)} m away from the road`)
  for (const run of ['sprint', 'full'] as const) { const [a, b] = span(road, run); assert.ok(a >= 200 && b - a > 7000 && b < road.length, `${run} ${a} to ${b}`) }
  assert.ok(data.exits.filter(e => !e.kind).length > 5); assert.ok(data.exits.every(e => e.s >= 0 && e.s <= road.length))
  // Exit roads are paved over their whole length, level with the motorway, and keep clear of bridges and tunnels.
  assert.ok(road.slips.length > 10)
  for (const q of road.slips) {
    let last: number | undefined
    for (let s = q.from + 2; s < q.to; s += 4) {
      const f = road.frame(s), d = q.side * (road.edge(f.lanes) + road.slip(s, q.side)!), at = terrain.surface(f.x + f.tz * d, f.z - f.tx * d, s)
      assert.ok(at.paved, `${q.name} is not paved at ${s}`); assert.ok(last === undefined || Math.abs(at.y - last) < 0.4, `step at ${s}`); last = at.y
      assert.equal(road.outerRail(s, q.side), false); assert.equal(road.tunnel(s), undefined)
    }
    assert.ok(!data.overpasses.some(o => o.s > q.from && o.s < q.to))
  }
  // The road must not cross or touch itself, because positions are looked up from the map.
  for (let s = 0; s < road.length; s += 100) { const f = road.frame(s), p = road.project(f.x, f.z); assert.ok(p && Math.abs(p.s - s) < 2, `${s} is mistaken for ${p?.s}`) }
})

test('times of each route are kept apart', () => assert.equal(new Set(ROUTES.flatMap(r => ['sprint', 'full'].map(run => board(r.key, run)))).size, ROUTES.length * 2))
