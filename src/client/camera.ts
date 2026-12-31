import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera'
import { clamp, lerp, noise2, smoothstep, wrapAngle } from '../shared/math.ts'
import type { Terrain } from '../shared/terrain.ts'
import type { Pose } from './heroCar.ts'

export const VIEWS = ['chase', 'close', 'hood', 'bumper', 'cockpit', 'passenger', 'cinematic', 'aerial'] as const
export type View = typeof VIEWS[number]
export const VIEW_NAMES: Record<View, string> = { chase: 'Chase', close: 'Close chase', hood: 'Hood', bumper: 'Bumper', cockpit: 'Cockpit', passenger: 'Passenger', cinematic: 'Roadside', aerial: 'Helicopter' }

/** Mounted views, in metres from the ground point below the car's middle: right, up, forward, and downward tilt. */
type Mounts = Partial<Record<View, [number, number, number, number]>>
const seats = (up: number, forward: number, hood: [number, number], nose: number): Mounts => ({
  hood: [0, hood[0], hood[1], 0.03], bumper: [0, 0.5, nose, 0], cockpit: [-0.36, up, forward, 0.05], passenger: [0.36, up - 0.02, forward - 0.04, 0.05],
})
const MOUNTS: Record<string, Mounts> = {
  concept: { hood: [0, 0.99, 1.75, 0.03], bumper: [0, 0.52, 2.02, 0], cockpit: [0, 0.955, 0.27, 0.035], passenger: [0.5, 0.92, 0.1, 0.02] },
  lahn: seats(1.19, -0.17, [1.03, 1.09], 2.45), werra: seats(1.21, -0.14, [1.04, 1.12], 2.48), havel: seats(1.12, -0.43, [1.01, 0.83], 2.49),
  spree: seats(1.03, -0.18, [0.95, 1], 2.16), kaede: seats(1.14, -0.2, [1.03, 0.99], 2.37),
}

export class CameraRig {
  view: View = 'chase'
  lookX = 0; lookY = 0; behind = false; shake = 1
  /** Compass direction the camera looks in, in radians. */
  heading = 0
  private yaw = 0
  private ready = false
  private dist = 0
  private bump = 0
  private lastSpeed = 0
  private surge = 0
  private anchor?: Vector3
  private readonly camera: FreeCamera
  private readonly terrain: Terrain
  private readonly baseFov: number

  constructor(camera: FreeCamera, terrain: Terrain, fov = 58) {
    this.camera = camera; this.terrain = terrain; this.baseFov = fov * Math.PI / 180
    camera.rotationQuaternion = Quaternion.Identity()
  }

  next() { this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]; this.ready = false }
  reset() { this.ready = false; this.anchor = undefined }

  /** Slow tour around the car, shown behind the menu. */
  orbit(p: Pose, cg: number, origin: { x: number; z: number }, time: number) {
    const a = p.yaw + Math.PI * 0.79 + Math.sin(time * 0.11) * 0.5, r = 6.2, sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
    const position = new Vector3(p.x + Math.sin(a) * r, p.y - cg + 1.15 + Math.sin(time * 0.17) * 0.25, p.z + Math.cos(a) * r)
    position.y = Math.max(position.y, this.terrain.surface(position.x, position.z).y + 0.5)
    // The car sits to the right of the menu text.
    const side = -1.7, tx = p.x + sin * 0.2 - Math.cos(a) * side, tz = p.z + cos * 0.2 + Math.sin(a) * side
    this.camera.fov = 0.78; this.camera.minZ = 0.15
    this.heading = Math.atan2(tx - position.x, tz - position.z)
    Quaternion.RotationYawPitchRollToRef(this.heading, Math.atan2(position.y - (p.y - cg + 0.75), r), 0, this.camera.rotationQuaternion!)
    this.camera.position.set(position.x - origin.x, position.y, position.z - origin.z)
    return position
  }
  /** Set while the car is in a tunnel, where the helicopter cannot follow. */
  roof = false
  kick(amount: number) { this.bump = Math.min(1.5, this.bump + amount) }

  /** Places the camera and returns its map position. Orientation and position are relative to `origin`. */
  update(p: Pose, spec: { id: string; cg: number }, origin: { x: number; z: number }, dt: number, time: number) {
    const { cg } = spec, speed = Math.abs(p.speed), fast = smoothstep(15, 85, speed)
    this.surge = lerp(this.surge, clamp((p.speed - this.lastSpeed) / Math.max(dt, 0.004), -14, 9), 1 - Math.exp(-dt * 5)); this.lastSpeed = p.speed
    this.bump *= Math.exp(-dt * 5)
    const tremble = this.shake * (0.0009 * fast + this.bump * 0.02)
    const jx = (noise2(time * 13, 1, 1) - 0.5) * tremble * 2, jy = (noise2(time * 17, 5, 2) - 0.5) * tremble * 2
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw), ground = p.y - cg
    const at = (right: number, up: number, forward: number) => new Vector3(p.x + cos * right + sin * forward, ground + up, p.z - sin * right + cos * forward)
    let position: Vector3, yaw: number, pitch: number, roll = 0, fov = this.baseFov
    const mount = MOUNTS[spec.id]?.[this.view]
    if (mount) {
      const tilt = p.pitch, inside = this.view === 'cockpit' || this.view === 'passenger'
      position = at(mount[0], mount[1] + mount[2] * tilt - mount[0] * p.roll, mount[2])
      if (inside) position.addInPlace(new Vector3(-sin * this.surge * 0.004, -Math.abs(this.surge) * 0.0006, -cos * this.surge * 0.004))
      yaw = p.yaw + this.lookX * 1.9 + (this.behind ? Math.PI : 0) + (inside ? clamp(p.steer, -0.3, 0.3) * 0.35 : 0)
      pitch = mount[3] - tilt + this.lookY * 0.7
      roll = -p.roll * 0.7
      fov = inside ? 62 * Math.PI / 180 : lerp(this.baseFov, this.baseFov * 1.16, fast)
    } else if (this.view === 'cinematic') {
      // A trackside camera waits ahead and hands over once the car has gone by.
      if (!this.anchor || Vector3.Distance(this.anchor, new Vector3(p.x, this.anchor.y, p.z)) > 190 || !this.ready) {
        const hit = this.terrain.road.project(p.x, p.z)
        const s = (hit?.s ?? 0) + 110, f = this.terrain.road.frame(s), edge = this.terrain.road.edge(f.lanes), roof = !!this.terrain.road.tunnel(s, 15)
        const d = roof ? edge - 0.4 : (edge + 3.2) * (Math.floor(s / 170) % 3 ? 1 : -0.02)
        const x = f.x + f.tz * d, z = f.z - f.tx * d
        this.anchor = new Vector3(x, Math.max(f.y, this.terrain.surface(x, z).y) + (roof || d < 5 ? 2.4 : 1.5), z)
      }
      position = this.anchor.clone()
      const dx = p.x - position.x, dz = p.z - position.z, far = Math.hypot(dx, dz)
      yaw = Math.atan2(dx, dz); pitch = Math.atan2(position.y - ground - 0.7, far)
      fov = clamp(9 / Math.max(far, 6), 0.1, 0.95)
    } else if (this.view === 'aerial' && !this.roof) {
      // Slow to turn, like a helicopter that flies along beside the road.
      if (!this.ready) this.yaw = p.yaw
      this.yaw = wrapAngle(this.yaw + wrapAngle(p.yaw - this.yaw) * (1 - Math.exp(-dt * 1.2)))
      const from = this.yaw + 0.5 + this.lookX * Math.PI, far = 34, up = clamp(17 + this.lookY * 22, 5, 40)
      position = new Vector3(p.x - Math.sin(from) * far, ground + up, p.z - Math.cos(from) * far)
      position.y = Math.max(position.y, this.terrain.surface(position.x, position.z).y + 4)
      const tx = p.x + sin * 7 - position.x, tz = p.z + cos * 7 - position.z
      yaw = Math.atan2(tx, tz); pitch = Math.atan2(position.y - ground - 0.8, Math.hypot(tx, tz)); fov = 0.72
    } else {
      const close = this.view === 'close'
      const heading = speed > 4 ? p.yaw : p.yaw
      if (!this.ready) { this.yaw = heading; this.dist = close ? 4.4 : 5.7 }
      // The camera trails the car's heading so that rotation of the body stays visible.
      this.yaw = wrapAngle(this.yaw + wrapAngle(heading - this.yaw) * (1 - Math.exp(-dt * lerp(5, 9, fast))))
      const want = (close ? 4.3 : 5.6) + this.surge * 0.055 + fast * 0.5
      this.dist = lerp(this.dist, want, 1 - Math.exp(-dt * 6))
      const orbit = this.yaw + this.lookX * Math.PI + (this.behind ? Math.PI : 0), height = (close ? 1.38 : 1.72) + this.lookY * 1.6
      const ox = Math.sin(orbit), oz = Math.cos(orbit)
      position = new Vector3(p.x - ox * this.dist, ground + height - p.pitch * this.dist * 0.8, p.z - oz * this.dist)
      const floor = this.terrain.surface(position.x, position.z).y + 0.35
      if (position.y < floor) position.y = floor
      const target = new Vector3(p.x + ox * 3.2, ground + (close ? 0.86 : 0.92) + p.pitch * 2.6, p.z + oz * 3.2)
      const d = target.subtract(position)
      yaw = Math.atan2(d.x, d.z); pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z))
      fov = lerp(this.baseFov, this.baseFov * 1.24, fast)
    }
    this.ready = true; this.heading = wrapAngle(yaw)
    this.camera.fov += (fov - this.camera.fov) * (this.view === 'cinematic' ? 1 : 1 - Math.exp(-dt * 5))
    this.camera.minZ = this.view === 'cockpit' || this.view === 'passenger' ? 0.06 : 0.15
    Quaternion.RotationYawPitchRollToRef(yaw + jx, pitch + jy, roll, this.camera.rotationQuaternion!)
    this.camera.position.set(position.x - origin.x, position.y, position.z - origin.z)
    return position
  }
}
