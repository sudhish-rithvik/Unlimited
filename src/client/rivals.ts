import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { wrapAngle } from '../shared/math.ts'
import type { Terrain } from '../shared/terrain.ts'
import { carOf, TICK, type CarSpec } from '../shared/vehicle.ts'
import { HeroCar, PAINTS, type Pose } from './heroCar.ts'
import type { Online } from './online.ts'
import type { Stage } from './stage.ts'

type Rival = { hero: HeroCar; spec: CarSpec; label: HTMLElement; pose?: Pose; at: number; error: { x: number; z: number; yaw: number }; turned: number }

/** The other players' cars and their name tags. */
export class Rivals {
  private readonly cars = new Map<number, Rival>()
  private readonly spare: { hero: HeroCar; spec: CarSpec }[] = []
  private readonly stage: Stage
  private readonly terrain: Terrain
  private turn = 0

  constructor(stage: Stage, terrain: Terrain) { this.stage = stage; this.terrain = terrain }

  light(on: boolean) { for (const r of this.cars.values()) r.hero.lit = on }
  poses() { return [...this.cars.values()].flatMap(r => r.pose ?? []) }
  pose(index: number) { return this.cars.get(index)?.pose }
  spec(index: number) { return this.cars.get(index)?.spec }
  hero(index: number) { return this.cars.get(index)?.hero }

  /** Builds one car per opponent. Cars are kept for the next race. */
  async set(seats: { index: number; name: string; paint: string; car: string }[]) {
    const turn = ++this.turn
    this.clear()
    for (const seat of seats) {
      const spec = carOf(seat.car), kept = this.spare.findIndex(k => k.spec === spec), hero = kept >= 0 ? this.spare.splice(kept, 1)[0].hero : await HeroCar.create(this.stage, spec, PAINTS.carmine, true)
      if (turn !== this.turn) { hero.setVisible(false); this.spare.push({ hero, spec }); return }
      hero.setPaint(PAINTS[seat.paint as keyof typeof PAINTS] ?? PAINTS.silver); hero.wear.repair(); hero.setInside(false); hero.setInterior(false); hero.setVisible(false)
      const label = document.createElement('div'); label.className = 'tag'; label.textContent = seat.name; label.hidden = true
      document.getElementById('tags')!.append(label)
      this.cars.set(seat.index, { hero, spec, label, at: -1, error: { x: 0, z: 0, yaw: 0 }, turned: 0 })
    }
  }

  clear() { for (const r of this.cars.values()) { r.hero.setVisible(false); r.label.remove(); this.spare.push({ hero: r.hero, spec: r.spec }) } this.cars.clear() }

  /** `lead` is the part of a tick that has passed since the last simulation step. */
  update(online: Online, dt: number, lead: number, riding: number, inside: boolean, eye: { x: number; z: number }, now: number) {
    for (const [index, r] of this.cars) {
      const o = online.others.get(index)
      if (!o || o.left) { r.hero.setVisible(false); r.label.hidden = true; r.pose = undefined; continue }
      const t = Math.max(0, Math.min(40, online.now + lead - o.at)) * TICK
      // Carry the car on along its present curve.
      const x = o.x + o.vx * t + o.vz * o.yawRate * t * t / 2, z = o.z + o.vz * t - o.vx * o.yawRate * t * t / 2, yaw = o.yaw + o.yawRate * t
      if (o.at !== r.at) {
        if (r.pose) {
          r.error = { x: r.pose.x - x, z: r.pose.z - z, yaw: wrapAngle(r.pose.yaw - yaw) }
          if (Math.hypot(r.error.x, r.error.z) > 12) r.error = { x: 0, z: 0, yaw: 0 }
        }
        r.at = o.at
      } else { const k = Math.exp(-dt * 9); r.error.x *= k; r.error.z *= k; r.error.yaw *= k }
      const px = x + r.error.x, pz = z + r.error.z, heading = yaw + r.error.yaw, s = o.s + o.speed * t, sin = Math.sin(heading), cos = Math.cos(heading)
      const lift = o.y - this.terrain.surface(o.x, o.z, o.s).y
      r.turned = (r.turned + o.speed / r.spec.radius * dt) % (Math.PI * 200)
      const wheels = [0, 1, 2, 3].map(i => {
        const lx = (i % 2 ? 1 : -1) * r.spec.track / 2, lz = (i < 2 ? 1 : -1) * r.spec.wheelbase / 2
        return { angle: r.turned, ground: this.terrain.surface(px + cos * lx + sin * lz, pz - sin * lx + cos * lz, s).y }
      })
      const pose: Pose = r.pose = { x: px, y: this.terrain.surface(px, pz, s).y + lift, z: pz, yaw: heading, pitch: o.pitch, roll: o.roll, steer: o.steer, rpm: o.rpm, gear: o.gear, brake: o.brake, speed: o.speed, wheels }
      const far = Math.hypot(px - eye.x, pz - eye.z), here = index === riding
      r.hero.setVisible(far < 2500); r.hero.setInterior(far < 25); r.hero.setInside(here && inside)
      r.hero.update(pose, now)
      this.tag(r, pose, far, here)
    }
  }

  private tag(r: Rival, p: Pose, far: number, here: boolean) {
    const { camera, engine, origin } = this.stage
    const w = engine.getRenderWidth(), h = engine.getRenderHeight()
    const at = Vector3.Project(new Vector3(p.x - origin.x, p.y + 1.25, p.z - origin.z), Matrix.IdentityReadOnly, camera.getTransformationMatrix(), camera.viewport.toGlobal(w, h))
    const show = !here && far < 900 && at.z > 0 && at.z < 1 && at.x > 0 && at.x < w && at.y > 0
    r.label.hidden = !show
    if (show) { const k = window.innerWidth / w; r.label.style.transform = `translate(${(at.x * k).toFixed(1)}px, ${(at.y * k).toFixed(1)}px) translate(-50%, -100%)`; r.label.style.opacity = String(Math.min(1, 1.2 - far / 900)) }
  }
}
