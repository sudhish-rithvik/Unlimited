import { clamp, lerp, smoothstep, wrapAngle } from './math.ts'
import { Road } from './road.ts'
import type { Terrain } from './terrain.ts'

export type Drive = 'fwd' | 'rwd' | 'awd'
export type CarSpec = {
  id: string; name: string; category: string; drive: Drive
  mass: number; length: number; width: number; height: number; wheelbase: number; track: number; radius: number
  /** Share of weight on the front axle, and centre of gravity height in metres. */
  front: number; cg: number
  torque: [number, number][]; idle: number; redline: number; gears: number[]; final: number; shift: number
  drag: number; lift: number; grip: number; brakes: number; spring: number; steer: number
  cylinders: number; turbo: boolean
  /** Results of the simulation, checked by a test: seconds and metres. */
  measured: { to100: number; to200: number; stop: number }
}

/** Player cars. Figures describe original designs, not production vehicles. */
export const CARS: CarSpec[] = [
  {
    id: 'concept', name: 'Isar 710', category: 'Mid-engine supercar', drive: 'rwd',
    mass: 1560, length: 4.36, width: 2.22, height: 1.15, wheelbase: 2.8, track: 1.96, radius: 0.384, front: 0.46, cg: 0.44,
    torque: [[900, 380], [1800, 610], [2600, 710], [5200, 710], [6400, 640], [7200, 540]], idle: 850, redline: 7200,
    gears: [3.9, 2.45, 1.72, 1.29, 1.02, 0.82, 0.66], final: 3.2, shift: 0.09,
    drag: 0.62, lift: 0.75, grip: 1.16, brakes: 1.15, spring: 1.9, steer: 0.62, cylinders: 8, turbo: true,
    measured: { to100: 4.5, to200: 11.2, stop: 35.8 },
  },
  {
    id: 'havel', name: 'Havel GT', category: 'Luxury coupé', drive: 'rwd',
    mass: 1810, length: 4.88, width: 1.95, height: 1.34, wheelbase: 2.86, track: 1.62, radius: 0.36, front: 0.52, cg: 0.49,
    torque: [[900, 380], [1900, 690], [2400, 750], [5500, 750], [6500, 650], [7000, 560]], idle: 700, redline: 7000,
    gears: [4.7, 3.1, 2.1, 1.65, 1.28, 1, 0.84, 0.67], final: 2.85, shift: 0.12,
    drag: 0.61, lift: 0.3, grip: 1.08, brakes: 1.1, spring: 1.6, steer: 0.62, cylinders: 8, turbo: true,
    measured: { to100: 5.4, to200: 13.3, stop: 37.8 },
  },
  {
    id: 'spree', name: 'Spree 430', category: 'Track car', drive: 'rwd',
    mass: 1330, length: 4.22, width: 1.91, height: 1.24, wheelbase: 2.47, track: 1.58, radius: 0.335, front: 0.41, cg: 0.42,
    torque: [[1000, 250], [3000, 390], [5000, 440], [6300, 470], [8000, 440], [9000, 385]], idle: 950, redline: 9000,
    gears: [3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84], final: 3.97, shift: 0.07,
    drag: 0.78, lift: 1.5, grip: 1.27, brakes: 1.35, spring: 2.5, steer: 0.6, cylinders: 6, turbo: false,
    measured: { to100: 3.8, to200: 10.9, stop: 32.0 },
  },
  {
    id: 'kaede', name: 'Kaede R4', category: 'All-wheel-drive coupé', drive: 'awd',
    mass: 1690, length: 4.64, width: 1.9, height: 1.37, wheelbase: 2.75, track: 1.57, radius: 0.35, front: 0.54, cg: 0.48,
    torque: [[1000, 260], [2500, 500], [3300, 630], [5700, 630], [6700, 560], [7300, 490]], idle: 850, redline: 7300,
    gears: [4.05, 2.35, 1.66, 1.27, 1, 0.8], final: 3.7, shift: 0.13,
    drag: 0.66, lift: 0.55, grip: 1.14, brakes: 1.15, spring: 2, steer: 0.62, cylinders: 6, turbo: true,
    measured: { to100: 3.4, to200: 11.6, stop: 35.5 },
  },
  {
    id: 'lahn', name: 'Lahn 540', category: 'Performance sedan', drive: 'rwd',
    mass: 1780, length: 4.8, width: 1.89, height: 1.42, wheelbase: 2.86, track: 1.56, radius: 0.345, front: 0.51, cg: 0.52,
    torque: [[900, 300], [1700, 600], [2200, 650], [5400, 650], [6300, 560], [7000, 470]], idle: 700, redline: 7000,
    gears: [5, 3.2, 2.14, 1.72, 1.31, 1, 0.82, 0.64], final: 3.15, shift: 0.12,
    drag: 0.66, lift: 0.2, grip: 1.06, brakes: 1.05, spring: 1.7, steer: 0.64, cylinders: 6, turbo: true,
    measured: { to100: 5.5, to200: 14.6, stop: 38.8 },
  },
  {
    id: 'werra', name: 'Werra 600', category: 'Sports estate', drive: 'awd',
    mass: 2050, length: 4.86, width: 1.91, height: 1.45, wheelbase: 2.9, track: 1.58, radius: 0.35, front: 0.54, cg: 0.55,
    torque: [[900, 380], [1800, 760], [2200, 800], [4600, 800], [6000, 700], [6800, 600]], idle: 650, redline: 6800,
    gears: [5, 3.2, 2.14, 1.72, 1.31, 1, 0.82, 0.64], final: 3.08, shift: 0.13,
    drag: 0.72, lift: 0.2, grip: 1.05, brakes: 1.05, spring: 1.6, steer: 0.64, cylinders: 8, turbo: true,
    measured: { to100: 3.7, to200: 12.1, stop: 38.8 },
  },
]
export const carOf = (id: unknown) => CARS.find(c => c.id === id) ?? CARS[0]

export type Controls = { throttle: number; brake: number; steer: number; handbrake: boolean; shift: number }
export type Assists = { automatic: boolean; abs: boolean; tc: boolean; esc: boolean; steering: number }
export const idleControls = (): Controls => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, shift: 0 })
export const defaultAssists = (): Assists => ({ automatic: true, abs: true, tc: true, esc: true, steering: 1 })

export type Wheel = { omega: number; angle: number; load: number; ground: number; slip: number; skid: number; paved: boolean }
export type Damage = {
  front: number; rear: number; left: number; right: number
  engine: number; transmission: number; cooling: number; suspension: number; wheels: number; steering: number
}
export const noDamage = (): Damage => ({ front: 0, rear: 0, left: 0, right: 0, engine: 0, transmission: 0, cooling: 0, suspension: 0, wheels: 0, steering: 0 })

export type VehicleState = {
  x: number; y: number; z: number; yaw: number; pitch: number; roll: number
  vx: number; vy: number; vz: number; yawRate: number; pitchRate: number; rollRate: number
  steer: number; rpm: number; gear: number; shifting: number; throttle: number; brake: number
  s: number; d: number; wheels: Wheel[]; damage: Damage; heat: number; eliminated: boolean
}

const G = 9.81, AIR = 0.5 * 1.2
export const TICK = 1 / 60
const SUBSTEPS = 5

export function createVehicle(spec: CarSpec, terrain: Terrain, s: number, d: number): VehicleState {
  const f = terrain.road.frame(s)
  const x = f.x + f.tz * d, z = f.z - f.tx * d
  const wheel = (): Wheel => ({ omega: 0, angle: 0, load: spec.mass * G / 4, ground: terrain.surface(x, z, s).y, slip: 0, skid: 0, paved: true })
  return {
    x, y: terrain.surface(x, z, s).y + spec.cg, z, yaw: Math.atan2(f.tx, f.tz), pitch: 0, roll: 0,
    vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0, steer: 0, rpm: spec.idle, gear: 1, shifting: 0, throttle: 0, brake: 0,
    s, d, wheels: [wheel(), wheel(), wheel(), wheel()], damage: noDamage(), heat: 0, eliminated: false,
  }
}

export function engineTorque(spec: CarSpec, rpm: number) {
  const c = spec.torque
  if (rpm <= c[0][0]) return c[0][1]
  for (let i = 1; i < c.length; i++) if (rpm <= c[i][0]) return lerp(c[i - 1][1], c[i][1], (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]))
  return c[c.length - 1][1]
}

export const speedOf = (v: VehicleState) => Math.hypot(v.vx, v.vz)
/** Signed speed along the car's nose. */
export const forwardSpeed = (v: VehicleState) => v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw)

/** Tyre force shape: rises to 1 at the peak slip and falls towards 0.71 when sliding. */
const tyre = (rho: number) => Math.sin(1.5 * Math.atan(1.732 * rho))
const SLIP_X = 0.1, SLIP_Y = 0.115

/** Largest useful road-wheel angle: full lock when parking, about the grip limit at speed. */
export function steeringLimit(spec: CarSpec, speed: number, assist: number) {
  const grip = Math.atan(spec.wheelbase * spec.grip * G * 1.02 / Math.max(speed * speed, 1)) + 0.045
  return Math.min(spec.steer, lerp(spec.steer, grip, clamp(assist, 0, 1)))
}

/**
 * Advances one car by one fixed tick. The body moves in all three axes; tyres create the forces that turn
 * and move it, so nothing here steers the car along the road.
 */
export function stepVehicle(v: VehicleState, spec: CarSpec, input: Controls, assists: Assists, terrain: Terrain, wet = 0, dt = TICK) {
  const damage = v.damage
  const speed = forwardSpeed(v)
  const target = clamp(input.steer, -1, 1) * steeringLimit(spec, Math.abs(speed), assists.steering) * (1 - 0.35 * damage.steering)
    // With steering help, a centred wheel holds the car straight against wheelspin and the slope of the road.
    - assists.steering * Math.max(0, 1 - Math.abs(input.steer) * 5) * smoothstep(1, 4, speed) * clamp(v.yawRate * spec.wheelbase / Math.max(speed, 6) * 4, -0.05, 0.05)
    + damage.steering * 0.02 + damage.wheels * 0.012 * Math.sin(v.s * 1.7)
  const rate = Math.abs(target) < Math.abs(v.steer) ? 4.6 : lerp(2.6, 1.1, smoothstep(10, 60, Math.abs(speed)))
  v.steer += clamp(target - v.steer, -rate * dt * spec.steer * 1.6, rate * dt * spec.steer * 1.6)

  const driving = !v.eliminated
  let throttle = driving ? clamp(input.throttle, 0, 1) : 0, brake = driving ? clamp(input.brake, 0, 1) : 0.35
  // In automatic, the brake pedal selects reverse once the car has stopped.
  if (assists.automatic && driving) {
    if (v.gear === -1) {
      if (throttle > 0.05 && speed > -0.8) v.gear = 1
      else { const t = throttle; throttle = brake; brake = t }
    } else if (brake > 0.2 && speed < 0.6 && throttle < 0.05) { v.gear = -1; throttle = brake; brake = 0 }
  }
  v.throttle += (throttle - v.throttle) * Math.min(1, dt * 14)
  v.brake += (brake - v.brake) * Math.min(1, dt * 18)
  shiftGears(v, spec, input, assists, speed, dt)
  const h = dt / SUBSTEPS
  for (let i = 0; i < SUBSTEPS; i++) substep(v, spec, input.handbrake && driving, assists, terrain, wet, h)
  v.yaw = wrapAngle(v.yaw)
  // A holed radiator lets the engine overheat, which then costs power.
  v.heat = clamp(v.heat + dt * (damage.cooling * v.throttle * 0.035 - 0.012 * (1 - damage.cooling)), 0, 1)
  if (v.heat > 0.6) damage.engine = Math.min(1, damage.engine + dt * 0.012 * (v.heat - 0.6))
}

function shiftGears(v: VehicleState, spec: CarSpec, input: Controls, assists: Assists, speed: number, dt: number) {
  if (v.shifting > 0) { v.shifting = Math.max(0, v.shifting - dt); return }
  const time = spec.shift * (1 + v.damage.transmission * 6)
  const change = (gear: number) => { if (gear !== v.gear) { v.gear = gear; v.shifting = time } }
  if (!assists.automatic) {
    if (input.shift) change(clamp(v.gear + Math.sign(input.shift) || Math.sign(input.shift), -1, spec.gears.length))
    return
  }
  if (v.gear < 1) return
  const rpmIn = (gear: number) => Math.max(0, speed) / spec.radius * spec.gears[gear - 1] * spec.final * 9.549
  const up = lerp(0.42, 0.965, v.throttle ** 1.5) * spec.redline, down = lerp(0.2, 0.58, v.throttle ** 1.5) * spec.redline
  if (v.gear < spec.gears.length && rpmIn(v.gear) > up) change(v.gear + 1)
  else if (v.gear > 1 && rpmIn(v.gear) < down && rpmIn(v.gear - 1) < up * 0.93) {
    let gear = v.gear - 1
    while (gear > 1 && rpmIn(gear) < down && rpmIn(gear - 1) < up * 0.9) gear--
    change(gear)
  }
}

const slot = [{ fx: 0, fy: 0, fz: 0 }, { fx: 0, fy: 0, fz: 0 }, { fx: 0, fy: 0, fz: 0 }, { fx: 0, fy: 0, fz: 0 }]

function substep(v: VehicleState, spec: CarSpec, handbrake: boolean, assists: Assists, terrain: Terrain, wet: number, dt: number) {
  const m = spec.mass, damage = v.damage
  const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw)
  // Body axes on the map: forward (sin, cos), right (cos, -sin).
  const u = v.vx * sin + v.vz * cos, w = v.vx * cos - v.vz * sin
  const speed = Math.hypot(u, w)
  const a = spec.wheelbase * (1 - spec.front), b = spec.wheelbase * spec.front, half = spec.track / 2
  const iz = m * (spec.wheelbase * spec.wheelbase * 0.25 + spec.width * spec.width * 0.08)
  const ip = m * 0.24 * spec.wheelbase * spec.wheelbase * 0.62, ir = m * 0.36 * half * half * 1.35
  const k0 = (2 * Math.PI * spec.spring) ** 2 * m / 4, c0 = 2 * 0.62 * Math.sqrt(k0 * m / 4)
  const softness = 1 - 0.35 * damage.suspension

  // Drivetrain: engine torque goes through one ratio to the driven axles.
  const ratio = v.gear > 0 ? spec.gears[v.gear - 1] * spec.final : v.gear < 0 ? -spec.gears[0] * 0.95 * spec.final : 0
  const fw = spec.drive === 'rwd' ? 0 : spec.drive === 'fwd' ? 1 : 0.4
  const wf = (v.wheels[0].omega + v.wheels[1].omega) / 2, wr = (v.wheels[2].omega + v.wheels[3].omega) / 2
  const shaft = Math.abs((wf * fw + wr * (1 - fw)) * ratio) * 9.549
  // Below idle the clutch slips, so the engine keeps turning while the car pulls away.
  const free = spec.idle + v.throttle * 2400
  const wanted = ratio === 0 || v.shifting > 0 ? Math.max(shaft, free) : Math.max(shaft, shaft < free ? free : 0, spec.idle)
  v.rpm += (Math.min(wanted, spec.redline * 1.02) - v.rpm) * Math.min(1, dt * 28)
  let pedal = v.throttle
  if (assists.tc) {
    const spin = Math.max(...v.wheels.map((q, i) => ((i < 2 ? fw : 1 - fw) > 0 ? q.slip : 0)))
    pedal *= 1 - 0.92 * smoothstep(SLIP_X * 0.85, SLIP_X * 2.2, spin * Math.sign(ratio || 1))
  }
  let engine = 0
  if (v.shifting <= 0 && ratio) {
    const power = 1 - 0.6 * damage.engine - 0.25 * Math.max(0, v.heat - 0.5)
    engine = shaft > spec.redline ? -90 : engineTorque(spec, v.rpm) * pedal * power
    if (pedal < 0.08) engine -= (30 + v.rpm * 0.012) * (1 - pedal / 0.08) * (shaft > spec.idle ? 1 : 0)
  }
  const axle = engine * ratio * 0.9

  let fxSum = 0, fySum = 0, fzSum = 0, mz = 0, mp = 0, mr = 0, gx = 0, gz = 0, grounded = 0
  const px = AIR * spec.lift * speed * speed / 4
  for (let i = 0; i < 4; i++) {
    const q = v.wheels[i], front = i < 2, side = i % 2 ? 1 : -1
    const lx = side * half, lz = front ? a : -b
    const wx = v.x + sin * lz + cos * lx, wz = v.z + cos * lz - sin * lx
    const ground = terrain.surface(wx, wz, v.s)
    q.paved = ground.paved
    // Corner height from heave, pitch (nose up positive) and roll (right side down positive).
    const corner = v.y + v.pitch * lz - v.roll * lx - spec.cg
    const travel = clamp(ground.y - corner, -0.12, 0.16)
    const cv = v.vy + v.pitchRate * lz - v.rollRate * lx
    const gv = (ground.y - q.ground) / dt
    q.ground = ground.y
    const lift = travel <= -0.12
    const share = m * G * (front ? spec.front : 1 - spec.front) / 2
    let fz = lift ? 0 : share + k0 * softness * travel - c0 * softness * clamp(cv - clamp(gv, -6, 6), -4, 4)
    if (travel > 0.1) fz += (travel - 0.1) * k0 * 6
    fz = clamp(fz, 0, m * G * 1.6)
    q.load = fz
    const load = fz + px
    // Contact patch velocity in the wheel's own axes.
    const cvx = u - v.yawRate * lx, cvy = w + v.yawRate * lz
    const angle = front ? v.steer * (1 + side * Math.sign(v.steer) * -0.04) : damage.suspension * 0.006 * side
    const cs = Math.cos(angle), sn = Math.sin(angle)
    const vl = cvx * cs + cvy * sn, vt = -cvx * sn + cvy * cs
    const base = Math.max(Math.abs(vl), 3)
    const surface = ground.paved ? 1 - 0.34 * wet : 0.52 - 0.12 * wet
    const mu = spec.grip * surface * (1 - 0.07 * (load / (m * G / 4) - 1)) * (1 - 0.3 * damage.wheels - 0.08 * damage.suspension)
    const peak = mu * load
    let sx = (q.omega * spec.radius - vl) / base
    const sy = vt / base

    const share2 = front ? fw / 2 : (1 - fw) / 2
    const other = v.wheels[i ^ 1]
    let torque = axle * share2 - (q.omega - other.omega) * (share2 > 0 ? 95 : 0)
    let stop = v.brake * spec.brakes * m * G * spec.radius * (front ? 0.62 : 0.38) / 2 * 1.35 * (1 - 0.4 * damage.wheels)
    if (assists.abs && speed > 3) stop *= 1 - 0.9 * smoothstep(SLIP_X * 0.9, SLIP_X * 2, -sx)
    if (handbrake && !front) stop += m * G * spec.radius * 0.55
    stop += load * (ground.paved ? 0.012 : 0.055) * spec.radius
    const inertia = 1.4 + (share2 > 0 ? 0.12 * ratio * ratio * share2 * 2 : 0)
    const rho0 = Math.hypot(sx / SLIP_X, sy / SLIP_Y)
    const stiff = peak * (rho0 > 1e-4 ? tyre(rho0) / rho0 : 2.4) / SLIP_X
    const back = stiff * sx
    // Tyre stiffness makes the wheel equation stiff, so its reaction is solved implicitly.
    const response = inertia / dt + stiff * spec.radius * spec.radius / base
    let omega = q.omega + (torque - back * spec.radius) / response
    const bite = stop / response
    omega = Math.abs(omega) <= bite ? 0 : omega - Math.sign(omega) * bite
    q.omega = omega
    sx = (omega * spec.radius - vl) / base
    const rho = Math.hypot(sx / SLIP_X, sy / SLIP_Y)
    const force = rho > 1e-5 ? peak * tyre(rho) / rho : 0
    const fl = force * sx / SLIP_X, ft = -force * sy / SLIP_Y
    q.slip = sx; q.skid = smoothstep(1.05, 2.6, rho) * smoothstep(2, 6, speed)
    q.angle = (q.angle + omega * dt) % (Math.PI * 2)
    const fx = fl * cs - ft * sn, fy = fl * sn + ft * cs
    fxSum += fx; fySum += fy; fzSum += fz
    mz += fy * lz - fx * lx
    mp += fz * lz - share * lz; mr += -(fz * lx)
    slot[i].fx = fx; slot[i].fy = fy; slot[i].fz = ground.y
    if (!lift) grounded++
  }
  // The ground normal turns gravity into a pull down the slope and across the banking.
  gx = ((slot[0].fz + slot[1].fz) - (slot[2].fz + slot[3].fz)) / 2 / spec.wheelbase
  gz = ((slot[1].fz + slot[3].fz) - (slot[0].fz + slot[2].fz)) / 2 / spec.track
  if (grounded > 1) { fxSum -= m * G * clamp(gx, -0.6, 0.6); fySum -= m * G * clamp(gz, -0.6, 0.6) }
  const drag = AIR * spec.drag * (1 + 0.35 * (damage.front + damage.left + damage.right) / 3) * speed
  fxSum -= drag * u; fySum -= drag * 1.6 * w

  if (assists.esc && speed > 9 && !handbrake) {
    // Compare with the yaw rate of a neutral car and brake the difference away.
    const limit = spec.grip * (1 - 0.34 * wet) * G / speed
    const ideal = clamp(speed * v.steer / (spec.wheelbase * (1 + speed * speed / 900)), -limit, limit)
    const error = v.yawRate - ideal
    if (Math.abs(error) > 0.05) {
      mz -= clamp(error - Math.sign(error) * 0.05, -0.5, 0.5) * iz * 7
      fxSum -= Math.min(Math.abs(error), 0.5) * m * 2.2 * Math.sign(u)
    }
  }
  const ax = fxSum / m, ay = fySum / m
  v.vx += (sin * ax + cos * ay) * dt; v.vz += (cos * ax - sin * ay) * dt
  v.yawRate += mz / iz * dt
  if (speed < 0.35 && v.throttle < 0.03) { const hold = 1 - Math.min(1, dt * 12 * (v.brake + 0.2)); v.vx *= hold; v.vz *= hold; v.yawRate *= hold }
  // Tyre forces act at road level below the centre of gravity: braking dips the nose, cornering rolls the body outward.
  mp += fxSum * spec.cg * 0.62; mr -= fySum * spec.cg * 0.62
  v.vy += (fzSum / m - G) * dt
  v.pitchRate = (v.pitchRate + mp / ip * dt) * (1 - dt * 1.2)
  v.rollRate = (v.rollRate + mr / ir * dt) * (1 - dt * 1.2)
  v.x += v.vx * dt; v.z += v.vz * dt; v.y += v.vy * dt
  v.yaw += v.yawRate * dt
  v.pitch = clamp(v.pitch + v.pitchRate * dt, -0.5, 0.5); v.roll = clamp(v.roll + v.rollRate * dt, -0.5, 0.5)
  const floor = Math.min(slot[0].fz, slot[1].fz, slot[2].fz, slot[3].fz) + spec.cg - 0.16
  if (v.y < floor) { v.y = floor; v.vy = Math.max(0, v.vy) }
  const at = terrain.road.project(v.x, v.z, v.s)
  if (at) { v.s = at.s; v.d = at.d }
}

export type Impact = { force: number; closing: number; angle: number; x: number; z: number; kind: 'rail' | 'vehicle' | 'object' }

/** Keeps the car's corners inside the guardrails and returns the hardest contact of this tick. */
export function collideRails(v: VehicleState, spec: CarSpec, road: Road): Impact | undefined {
  const f = road.frame(v.s), edge = road.edge(f.lanes) + 0.7, reach = Math.hypot(spec.length, spec.width) / 2
  const side = v.d >= 0 ? 1 : -1, abs = Math.abs(v.d)
  const outer = road.outerRail(v.s, side) && abs < edge + 1.2, inner = abs > 0.3
  if (!(outer && abs + reach > edge) && !(inner && abs - reach < 0.55)) return undefined
  const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw)
  // Right of the road axis on the map.
  const rx = f.tz, rz = -f.tx
  let hit: Impact | undefined
  for (const [lz, lx] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const ox = sin * lz * spec.length / 2 + cos * lx * spec.width / 2, oz = cos * lz * spec.length / 2 - sin * lx * spec.width / 2
    const d = v.d + ox * rx + oz * rz
    let nx = 0, nz = 0, depth = 0
    if (outer && d * side > edge) { depth = d * side - edge; nx = -rx * side; nz = -rz * side }
    else if (inner && d * side < 0.55) { depth = 0.55 - d * side; nx = rx * side; nz = rz * side }
    if (depth <= 0) continue
    v.x += nx * depth; v.z += nz * depth; v.d += (nx * rx + nz * rz) * depth
    const closing = -applyImpulse(v, spec, ox, oz, nx, nz, 0.12, 0.28)
    if (closing > 0.4 && (!hit || closing > hit.closing)) hit = { force: closing * spec.mass, closing, angle: Math.atan2(ox * cos - oz * sin, ox * sin + oz * cos), x: v.x + ox, z: v.z + oz, kind: 'rail' }
  }
  return hit
}

/** Impulse against an immovable surface. Returns the normal velocity before contact. */
function applyImpulse(v: VehicleState, spec: CarSpec, ox: number, oz: number, nx: number, nz: number, bounce: number, friction: number) {
  const iz = spec.mass * (spec.length ** 2 + spec.width ** 2) / 12
  // Yaw turns clockwise seen from above, so a point moves by yawRate * (oz, -ox).
  const px = v.vx + v.yawRate * oz, pz = v.vz - v.yawRate * ox
  const vn = px * nx + pz * nz
  if (vn >= 0) return vn
  const rn = oz * nx - ox * nz
  const j = -(1 + bounce) * vn / (1 / spec.mass + rn * rn / iz)
  const tx = -nz, tz = nx, vt = px * tx + pz * tz, rt = oz * tx - ox * tz
  const jt = clamp(-vt / (1 / spec.mass + rt * rt / iz), -j * friction, j * friction)
  v.vx += (nx * j + tx * jt) / spec.mass; v.vz += (nz * j + tz * jt) / spec.mass
  v.yawRate += (rn * j + rt * jt) / iz
  return vn
}

export type Body = { x: number; z: number; yaw: number; vx: number; vz: number; yawRate: number; mass: number; length: number; width: number }

/** Contact between two oriented boxes on the map. Moves and spins both and returns the closing speed. */
export function collideBodies(a: Body, b: Body): Impact | undefined {
  const dx = b.x - a.x, dz = b.z - a.z
  if (Math.hypot(dx, dz) > (Math.hypot(a.length, a.width) + Math.hypot(b.length, b.width)) / 2) return undefined
  const axes = [[Math.sin(a.yaw), Math.cos(a.yaw)], [Math.cos(a.yaw), -Math.sin(a.yaw)], [Math.sin(b.yaw), Math.cos(b.yaw)], [Math.cos(b.yaw), -Math.sin(b.yaw)]]
  const span = (q: Body, x: number, z: number) => Math.abs(Math.sin(q.yaw) * x + Math.cos(q.yaw) * z) * q.length / 2 + Math.abs(Math.cos(q.yaw) * x - Math.sin(q.yaw) * z) * q.width / 2
  let depth = Infinity, nx = 0, nz = 0
  for (const [x, z] of axes) {
    const gap = span(a, x, z) + span(b, x, z) - Math.abs(dx * x + dz * z)
    if (gap <= 0) return undefined
    if (gap < depth) { depth = gap; const sign = dx * x + dz * z < 0 ? -1 : 1; nx = x * sign; nz = z * sign }
  }
  // Contact point: average of the corners of each box that lie inside the other.
  let cx = 0, cz = 0, count = 0
  const corners = (p: Body, q: Body) => {
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const x = p.x + Math.sin(p.yaw) * i * p.length / 2 + Math.cos(p.yaw) * j * p.width / 2, z = p.z + Math.cos(p.yaw) * i * p.length / 2 - Math.sin(p.yaw) * j * p.width / 2
      const ex = x - q.x, ez = z - q.z
      if (Math.abs(ex * Math.sin(q.yaw) + ez * Math.cos(q.yaw)) <= q.length / 2 + 0.05 && Math.abs(ex * Math.cos(q.yaw) - ez * Math.sin(q.yaw)) <= q.width / 2 + 0.05) { cx += x; cz += z; count++ }
    }
  }
  corners(a, b); corners(b, a)
  if (count) { cx /= count; cz /= count } else { cx = (a.x + b.x) / 2; cz = (a.z + b.z) / 2 }
  const inverse = 1 / a.mass + 1 / b.mass
  a.x -= nx * depth * (1 / a.mass) / inverse; a.z -= nz * depth * (1 / a.mass) / inverse
  b.x += nx * depth * (1 / b.mass) / inverse; b.z += nz * depth * (1 / b.mass) / inverse
  const ax = cx - a.x, az = cz - a.z, bx = cx - b.x, bz = cz - b.z
  const ia = a.mass * (a.length ** 2 + a.width ** 2) / 12, ib = b.mass * (b.length ** 2 + b.width ** 2) / 12
  const rvx = b.vx + b.yawRate * bz - a.vx - a.yawRate * az, rvz = b.vz - b.yawRate * bx - a.vz + a.yawRate * ax
  const vn = rvx * nx + rvz * nz
  if (vn >= 0) return undefined
  const ra = az * nx - ax * nz, rb = bz * nx - bx * nz
  const j = -1.18 * vn / (inverse + ra * ra / ia + rb * rb / ib)
  const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz, ta = az * tx - ax * tz, tb = bz * tx - bx * tz
  const jt = clamp(-vt / (inverse + ta * ta / ia + tb * tb / ib), -j * 0.35, j * 0.35)
  const ix = nx * j + tx * jt, iz = nz * j + tz * jt
  a.vx -= ix / a.mass; a.vz -= iz / a.mass; a.yawRate -= (ra * j + ta * jt) / ia
  b.vx += ix / b.mass; b.vz += iz / b.mass; b.yawRate += (rb * j + tb * jt) / ib
  const sin = Math.sin(a.yaw), cos = Math.cos(a.yaw)
  return { force: j, closing: -vn, angle: Math.atan2(ax * cos - az * sin, ax * sin + az * cos), x: cx, z: cz, kind: 'vehicle' }
}

/**
 * Adds component damage for an impact and reports whether it ends the race. `delta` is the speed the car
 * lost in the hit, which already accounts for both masses, closing speed and direction.
 */
export function applyDamage(damage: Damage, impact: Impact, mass: number) {
  const delta = impact.force / mass
  if (delta < 0.5) return false
  const angle = Math.abs(impact.angle), frontal = angle < 0.75, rear = angle > 2.4
  const worn = 1 + 0.6 * Math.max(damage.front, damage.rear, damage.left, damage.right)
  const severity = Math.min(1.5, (delta / 17) ** 1.35 * worn)
  const add = (key: keyof Damage, amount: number) => { damage[key] = Math.min(1, damage[key] + amount) }
  add(frontal ? 'front' : rear ? 'rear' : impact.angle > 0 ? 'right' : 'left', severity + 0.025)
  if (severity > 0.05) {
    if (frontal) { add('cooling', severity * 0.7); add('engine', severity * 0.4); add('steering', severity * 0.25) }
    else if (rear) { add('transmission', severity * 0.5); add('suspension', severity * 0.25) }
    else { add('suspension', severity * 0.45); add('wheels', severity * 0.4); add('steering', severity * 0.35) }
  }
  return delta > (frontal ? 14 : rear ? 19 : 12.5) || damage.engine >= 1 || Math.max(damage.front, damage.rear, damage.left, damage.right) * (severity > 0.35 ? 1 : 0) >= 1
}
