import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Entry = { name: string; car: string; time: number; top: number; score: number; density: number; at: string }

/** Finish times of online races, measured by the server and kept in one SQLite file. */
export class Times {
  private readonly db: DatabaseSync
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('CREATE TABLE IF NOT EXISTS times (id INTEGER PRIMARY KEY, run TEXT NOT NULL, name TEXT NOT NULL, time REAL NOT NULL, top REAL NOT NULL, density REAL NOT NULL, at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS by_time ON times (run, time)')
    // Added later; older files do not have them. At that time there was only one car.
    const known = this.db.prepare('PRAGMA table_info(times)').all().map(c => c.name)
    if (!known.includes('score')) this.db.exec('ALTER TABLE times ADD COLUMN score REAL NOT NULL DEFAULT 0')
    if (!known.includes('car')) this.db.exec("ALTER TABLE times ADD COLUMN car TEXT NOT NULL DEFAULT 'concept'")
  }
  add(run: string, e: Omit<Entry, 'at'>) {
    this.db.prepare('INSERT INTO times (run, name, car, time, top, score, density, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(run, e.name, e.car, e.time, e.top, e.score, e.density, new Date().toISOString().slice(0, 10))
  }
  /** Shortest time first, or highest score first. */
  best(run: string, count = 10, byScore = false) {
    return this.db.prepare(`SELECT name, car, time, top, score, density, at FROM times WHERE run = ? ORDER BY ${byScore ? 'score DESC, time' : 'time'}, id LIMIT ?`).all(run, count) as unknown as Entry[]
  }
}

export const times = new Times(process.env.TIMES_DB ?? 'data/times.sqlite')
