import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Times } from '../server/times.ts'

test('best times are sorted and kept apart by route', () => {
  const t = new Times(':memory:')
  for (const [name, time] of [['a', 200], ['b', 150.5], ["c'); DROP TABLE times;--", 180]] as const) t.add('sprint', { name, time, top: 80, density: 1 })
  t.add('full', { name: 'd', time: 10, top: 80, density: 1 })
  assert.deepEqual(t.best('sprint').map(e => e.time), [150.5, 180, 200])
  assert.equal(t.best('sprint', 1)[0].name, 'b'); assert.equal(t.best('full').length, 1)
})
