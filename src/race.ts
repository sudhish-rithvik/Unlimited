export const DISTANCE = 34_000
export const CAPACITY = 8
export const STEP = 1 / 30
export const CHUNK = 180

export function medianOpening(chunk: number) {
  return chunk > 0 && chunk % 18 === 5
}

export const cars = [
  { name: 'Vektor R', type: 'SPORT COUPÉ', color: '#e34a35', speed: 295, power: 11.4, grip: 1 },
  { name: 'Kronen S8', type: 'SUPER SEDAN', color: '#7b9fd5', speed: 310, power: 10.5, grip: 0.91 },
  { name: 'Silber GT', type: 'GRAND TOURER', color: '#a6b8b6', speed: 324, power: 11.8, grip: 0.87 },
  { name: 'Jäger RS', type: 'TRACK SPECIAL', color: '#dba64a', speed: 300, power: 12.5, grip: 1.09 },
]

export type Input = { throttle: boolean; brake: boolean; left: boolean; right: boolean }
export const idle = (): Input => ({ throttle: false, brake: false, left: false, right: false })
export type Driver = {
  id: string; name: string; car: number; s: number; x: number; speed: number; lateral: number
  body: number; steering: number; tires: number; engine: number
  status: 'driving' | 'crashed' | 'finished'; lastHit: number; incident: string
}
export type Race = {
  phase: 'lobby' | 'countdown' | 'race' | 'results'; time: number; winner: string; drivers: Driver[]
}
export type Traffic = { id: number; s: number; x: number; speed: number; car: number; truck: boolean }
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const lane = (n: number) => 3.4 + 3.65 * n
export const newRace = (): Race => ({ phase: 'lobby', time: 0, winner: '', drivers: [] })

export function addDriver(race: Race, id: string, name: string, car: number) {
  const slot = race.drivers.length
  const driver: Driver = {
    id, name, car, s: -Math.floor(slot / 3) * 8, x: lane(slot % 3), speed: 0,
    lateral: 0, body: 0, steering: 0, tires: 0, engine: 0,
    status: 'driving', lastHit: -10, incident: '',
  }
  race.drivers.push(driver)
  return driver
}

export function start(race: Race) {
  if (race.phase !== 'lobby' || !race.drivers.length) return
  race.drivers.forEach((driver, slot) => {
    driver.s = -Math.floor(slot / 3) * 8
    driver.x = lane(slot % 3)
  })
  race.phase = 'countdown'
  race.time = -3
}

export function noise(index: number) {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453123
  return value - Math.floor(value)
}

export function trafficNear(s: number, time: number, behind: number, ahead: number): Traffic[] {
  const traffic: Traffic[] = []
  for (let l = 0; l < 6; l++) {
    const opposing = l >= 3
    const speed = (opposing ? -1 : 1) * [37, 30, 23][l % 3]
    const spacing = [229, 181, 167][l % 3]
    const origin = speed * time + 95 + l * 13
    const first = Math.floor((s - behind - origin) / spacing)
    const last = Math.ceil((s + ahead - origin) / spacing)
    for (let i = first; i <= last; i++) {
      if (!opposing && i < 0) continue
      const id = i * 6 + l
      const position = origin + i * spacing + noise(id) * 62
      if (position < s - behind || position > s + ahead) continue
      traffic.push({ id, s: position, x: lane(l % 3) * (opposing ? -1 : 1), speed,
        car: Math.floor(noise(id + 119) * cars.length), truck: l % 3 === 2 && noise(id + 51) > 0.62 })
    }
  }
  return traffic
}

export function drive(driver: Driver, input: Input, dt: number) {
  if (driver.status !== 'driving') return
  const car = cars[driver.car]
  const top = car.speed / 3.6 * (1 - driver.engine * 0.47)
  const power = car.power * Math.max(0, 1 - (driver.speed / top) ** 2)
  const acceleration = (input.throttle ? power : -0.7 - driver.speed * 0.021) - (input.brake ? 16 : 0)
  driver.speed = clamp(driver.speed + acceleration * dt, 0, top + 1)
  const steer = Number(input.right) - Number(input.left)
  const grip = car.grip * (1 - driver.tires * 0.55) * (1 - driver.steering * 0.55)
  const target = steer * Math.min(driver.speed * 0.31, 9.5) * grip
  driver.lateral += (target - driver.lateral) * Math.min(1, dt * (5 + grip * 3))
  driver.x += driver.lateral * dt
  driver.s += driver.speed * dt
}

function hit(driver: Driver, time: number, otherSpeed: number, side: boolean, wheel = false) {
  if (time - driver.lastHit < 0.7) return
  const closing = Math.abs(driver.speed - otherSpeed)
  driver.lastHit = time
  if (!side && (closing >= 53 || otherSpeed < 0 && closing > 29)) {
    driver.status = 'crashed'
    driver.speed = 0
    driver.incident = otherSpeed < 0 ? 'Head-on collision' : 'High-speed impact'
    return
  }
  if (wheel && Math.abs(driver.lateral) > 7 && driver.speed > 71) {
    driver.status = 'crashed'
    driver.speed = 0
    driver.incident = 'Rollover'
    return
  }
  driver.body = clamp(driver.body + 0.08 + closing * 0.005, 0, 1)
  if (wheel) {
    driver.tires = clamp(driver.tires + 0.23, 0, 1)
    driver.incident = 'Wheel damage'
  } else if (side) {
    if (closing > 13) driver.steering = clamp(driver.steering + 0.22, 0, 1)
    driver.incident = closing > 13 ? 'Steering damage' : 'Sideswipe'
  } else {
    driver.engine = clamp(driver.engine + closing * 0.009, 0, 1)
    driver.incident = 'Rear impact'
  }
  driver.speed *= side ? 0.92 : 0.57
}

export function advance(race: Race, inputs: ReadonlyMap<string, Input>, dt = STEP) {
  if (race.phase === 'countdown') {
    race.time = Math.min(0, race.time + dt)
    if (race.time >= -0.00001) { race.time = 0; race.phase = 'race' }
    return
  }
  if (race.phase !== 'race') return
  race.time += dt
  const finishers: Driver[] = []
  for (const driver of race.drivers) {
    if (driver.status !== 'driving') continue
    drive(driver, inputs.get(driver.id) ?? idle(), dt)
    const edge = Math.abs(driver.x) > 12.5
    const median = Math.abs(driver.x) < 1.45 && !medianOpening(Math.floor(driver.s / CHUNK))
    if (edge || median) {
      hit(driver, race.time, 0, true, true)
      driver.x = edge ? Math.sign(driver.x) * 12.5 : (Math.sign(driver.x) || 1) * 1.45
      driver.lateral *= -0.35
    }
    for (const other of trafficNear(driver.s, race.time, 12, 12)) {
      const lateralGap = Math.abs(other.x - driver.x)
      if (lateralGap < (other.truck ? 2.05 : 1.7) && Math.abs(other.s - driver.s) < (other.truck ? 6.3 : 4.1)) {
        hit(driver, race.time, other.speed, lateralGap > 1.16)
      }
    }
    if (driver.status === 'driving' && driver.s >= DISTANCE) finishers.push(driver)
  }
  for (const driver of race.drivers) {
    if (driver.status !== 'driving') continue
    for (const other of race.drivers) {
      if (other === driver || other.status !== 'driving') continue
      const ahead = other.s - driver.s
      const lateralGap = Math.abs(other.x - driver.x)
      if (ahead >= 0 && ahead < 4.1 && driver.speed > other.speed && lateralGap < 1.7) {
        hit(driver, race.time, other.speed, lateralGap > 1.16)
      }
    }
  }
  const winner = finishers.filter(driver => driver.status === 'driving').sort((a, b) => b.s - a.s)[0]
  if (winner) {
    winner.status = 'finished'
    race.winner = winner.id
    race.phase = 'results'
  } else if (race.drivers.length && race.drivers.every(driver => driver.status === 'crashed')) {
    race.winner = [...race.drivers].sort((a, b) => b.s - a.s)[0].id
    race.phase = 'results'
  }
}
