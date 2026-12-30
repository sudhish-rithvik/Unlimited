import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Run } from '../src/shared/session.ts'

export type Entry = { name: string; time: number; top: number; density: number; at: string }

/** Finish times of online races, measured by the server and kept in one SQLite file. */
export class Times {
  private readonly db: DatabaseSync
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('CREATE TABLE IF NOT EXISTS times (id INTEGER PRIMARY KEY, run TEXT NOT NULL, name TEXT NOT NULL, time REAL NOT NULL, top REAL NOT NULL, density REAL NOT NULL, at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS by_time ON times (run, time)')
  }
  add(run: Run, e: Omit<Entry, 'at'>) {
    this.db.prepare('INSERT INTO times (run, name, time, top, density, at) VALUES (?, ?, ?, ?, ?, ?)').run(run, e.name, e.time, e.top, e.density, new Date().toISOString().slice(0, 10))
  }
  best(run: Run, count = 10) {
    return this.db.prepare('SELECT name, time, top, density, at FROM times WHERE run = ? ORDER BY time, id LIMIT ?').all(run, count) as unknown as Entry[]
  }
}

export const times = new Times(process.env.TIMES_DB ?? 'data/times.sqlite')
