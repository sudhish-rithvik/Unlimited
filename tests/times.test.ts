import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { Times } from '../server/times.ts'

test('best times are sorted and kept apart by route', () => {
  const t = new Times(':memory:')
  for (const [name, time] of [['a', 200], ['b', 150.5], ["c'); DROP TABLE times;--", 180]] as const) t.add('sprint', { name, time, top: 80, score: 0, car: 'concept', density: 1 })
  t.add('full', { name: 'd', time: 10, top: 80, score: 0, car: 'concept', density: 1 })
  assert.deepEqual(t.best('sprint').map(e => e.time), [150.5, 180, 200])
  assert.equal(t.best('sprint', 1)[0].name, 'b'); assert.equal(t.best('full').length, 1)
})

test('scored runs list the highest score first, also in a file from before scores', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'times-')), 'old.sqlite'), old = new DatabaseSync(path)
  old.exec("CREATE TABLE times (id INTEGER PRIMARY KEY, run TEXT NOT NULL, name TEXT NOT NULL, time REAL NOT NULL, top REAL NOT NULL, density REAL NOT NULL, at TEXT NOT NULL); INSERT INTO times (run, name, time, top, density, at) VALUES ('sprint', 'old', 99, 80, 1, '2026-12-30')"); old.close()
  const t = new Times(path)
  assert.equal(t.best('sprint')[0].name, 'old'); assert.equal(t.best('sprint')[0].car, 'concept')
  for (const score of [100, 900, 400]) t.add('weave', { name: String(score), time: 180, top: 80, score, car: 'spree', density: 1 })
  assert.deepEqual(t.best('weave', 10, true).map(e => e.score), [900, 400, 100])
})
