/**
 * Drives a full lobby of simulated players against a running server over real connections.
 * Usage: node scripts/bots.mjs [url] [players] [seconds] [one-way delay ms]
 */
import { readFileSync } from 'node:fs'
import { Client } from '@colyseus/sdk'
import { Driver } from '../src/shared/driver.ts'
import { Road } from '../src/shared/road.ts'
import { stepPlayer, unpackCar, unpackOther, unpackState } from '../src/shared/session.ts'
import { Terrain } from '../src/shared/terrain.ts'
import { Traffic } from '../src/shared/traffic.ts'
import { CARS, defaultAssists } from '../src/shared/vehicle.ts'

const [url = 'http://localhost:3000', players = '8', seconds = '25', delay = '0'] = process.argv.slice(2)
const file = readFileSync('public/routes/a9.bin'), road = new Road(JSON.parse(readFileSync('public/routes/a9.json', 'utf8')))
const terrain = await Terrain.load(road, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), wait = ms => new Promise(r => setTimeout(r, ms))
let id = '', bytes = 0
const bots = []
for (let i = 0; i < +players; i++) {
  const options = { name: `Bot ${i + 1}`, paint: ['carmine', 'silver', 'blue', 'green', 'white', 'orange', 'yellow', 'graphite'][i % 8], car: ['concept', 'havel', 'spree', 'kaede', 'lahn', 'werra'][i % 6], automatic: true, steering: 1 }
  const room = await (id ? new Client(url).joinById(id, options) : new Client(url).create('race', options)); id = room.roomId
  const bot = { room, driver: new Driver(), traffic: new Traffic(road, 1, 0), others: [], seq: 0, ack: 0, v: undefined, phase: 0, snaps: 0, gaps: [], last: 0, lag: [] }
  room.onMessage('lobby', l => { bot.lobby = l })
  room.onMessage('s', s => setTimeout(() => {
    const now = performance.now(); if (bot.last) bot.gaps.push(now - bot.last); bot.last = now
    bytes += JSON.stringify(s).length; bot.snaps++; bot.phase = s[1]; bot.ack = s[3]; bot.v = unpackState(s[4]); bot.others = s[6].map(unpackOther)
    if (s[1] === 0) bot.driver.lane = Math.round((bot.v.d - road.laneCentre(0)) / (road.laneCentre(1) - road.laneCentre(0)))
    if (s[3]) bot.lag.push(bot.seq - s[3])
  }, +delay))
  room.onMessage('t', t => { bot.traffic.cars.splice(0, Infinity, ...t.slice(1).map(unpackCar)) })
  room.send('hello'); bots.push(bot)
}
await wait(200)
for (const b of bots.slice(1)) b.room.send('me', { ready: true })
await wait(200); bots[0].room.send('start')
const spec = CARS[0], begin = performance.now(); let ticks = 0
while (performance.now() - begin < +seconds * 1000) {
  await wait(8)
  for (; ticks < (performance.now() - begin) * 0.06; ticks++) for (const b of bots) {
    if (b.phase !== 1 || !b.v) continue
    const c = b.driver.control(b.v, spec, road, b.traffic, 55, b.others.map(o => ({ s: o.s, d: o.d, v: o.speed, length: spec.length, width: spec.width })))
    stepPlayer(b.v, spec, c, defaultAssists(), terrain, false)
    b.seq++; (b.out ??= []).push(c.throttle, c.brake, c.steer, 0, 0)
    if (b.out.length >= 10) { const m = [b.seq - b.out.length / 5 + 1, ...b.out]; b.out = []; setTimeout(() => b.room.send('i', m), +delay) }
  }
}
const all = bots.flatMap(b => b.gaps).sort((a, b) => a - b), lag = bots.flatMap(b => b.lag).sort((a, b) => a - b), at = (a, p) => a[Math.floor(a.length * p)]
console.log(JSON.stringify({ players: bots.length, snapshotsPerSecond: +(bots.reduce((n, b) => n + b.snaps, 0) / bots.length / +seconds).toFixed(1), gapMedian: +at(all, 0.5)?.toFixed(1), gap99: +at(all, 0.99)?.toFixed(1), inputsAheadMedian: at(lag, 0.5), inputsAhead99: at(lag, 0.99), out: bots.filter(b => b.v?.eliminated).length, km: bots.map(b => +(b.v.s / 1000).toFixed(1)) }))
await Promise.all(bots.map(b => b.room.leave())); process.exit(0)
