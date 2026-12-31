import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { Color4 } from '@babylonjs/core/Maths/math.color'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { CarSpec, VehicleState } from '../shared/vehicle.ts'
import { Surface } from './shader.ts'
import type { Stage } from './stage.ts'

const MARKS = 900

/** Tyre smoke, dust, sparks and rubber left on the road. */
export class Effects {
  private readonly smoke: ParticleSystem
  private readonly sparks: ParticleSystem
  private readonly fumes: ParticleSystem
  private readonly bits: ParticleSystem
  private readonly clods: ParticleSystem
  private readonly marks: Mesh
  private readonly pos = new Float32Array(MARKS * 12)
  private readonly dark = new Float32Array(MARKS * 4)
  private next = 0
  private anchor?: { x: number; z: number }
  private readonly last: ({ l: number[]; r: number[] } | undefined)[] = [undefined, undefined, undefined, undefined]
  private readonly stage: Stage
  private origin = { x: 0, z: 0 }

  constructor(stage: Stage) {
    this.stage = stage
    const puff = new DynamicTexture('puff', 128, stage.scene, true), g = puff.getContext() as unknown as CanvasRenderingContext2D
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, r = Math.sqrt(i / 26) * 34, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 26 - r * 0.3
      const q = g.createRadialGradient(x, y, 0, x, y, s); q.addColorStop(0, 'rgba(255,255,255,.16)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128)
    }
    puff.hasAlpha = true; puff.update(true)
    const s = this.smoke = new ParticleSystem('smoke', 500, stage.scene)
    s.particleTexture = puff; s.emitter = Vector3.Zero(); s.blendMode = ParticleSystem.BLENDMODE_STANDARD; s.emitRate = 0; s.updateSpeed = 1 / 60
    s.minLifeTime = 0.5; s.maxLifeTime = 1.5; s.minInitialRotation = 0; s.maxInitialRotation = 6; s.minAngularSpeed = -1; s.maxAngularSpeed = 1
    s.addSizeGradient(0, 0.4, 0.7); s.addSizeGradient(1, 2.6, 4)
    s.gravity = new Vector3(0, 0.6, 0); s.preventAutoStart = true; s.start()
    const f = this.fumes = new ParticleSystem('fumes', 260, stage.scene)
    f.particleTexture = puff; f.emitter = Vector3.Zero(); f.blendMode = ParticleSystem.BLENDMODE_STANDARD; f.emitRate = 0; f.updateSpeed = 1 / 60
    f.minLifeTime = 0.6; f.maxLifeTime = 1.6; f.minInitialRotation = 0; f.maxInitialRotation = 6; f.addSizeGradient(0, 0.25, 0.45); f.addSizeGradient(1, 1.8, 3)
    f.gravity = new Vector3(0, 1.2, 0); f.preventAutoStart = true; f.start()
    const spark = new DynamicTexture('spark', 32, stage.scene, true), h = spark.getContext() as unknown as CanvasRenderingContext2D
    const q = h.createRadialGradient(16, 16, 0, 16, 16, 15); q.addColorStop(0, '#fff'); q.addColorStop(0.35, 'rgba(255,190,90,.9)'); q.addColorStop(1, 'rgba(255,90,0,0)'); h.fillStyle = q; h.fillRect(0, 0, 32, 32); spark.hasAlpha = true; spark.update()
    const p = this.sparks = new ParticleSystem('sparks', 400, stage.scene)
    p.particleTexture = spark; p.emitter = Vector3.Zero(); p.blendMode = ParticleSystem.BLENDMODE_ADD; p.emitRate = 0; p.updateSpeed = 1 / 60
    p.minLifeTime = 0.15; p.maxLifeTime = 0.6; p.minSize = 0.03; p.maxSize = 0.07; p.minScaleY = 1; p.maxScaleY = 5; p.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED
    p.color1 = new Color4(6, 3, 1, 1); p.color2 = new Color4(4, 1.6, 0.4, 1); p.colorDead = new Color4(1, 0.1, 0, 0); p.gravity = new Vector3(0, -9, 0); p.start()

    // Splinters of glass and paint after a hit, and earth and grass thrown up beside the road.
    const chip = new DynamicTexture('chip', 32, stage.scene, true), c = chip.getContext() as unknown as CanvasRenderingContext2D
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(4, 9); c.lineTo(25, 4); c.lineTo(28, 21); c.lineTo(12, 28); c.closePath(); c.fill(); chip.hasAlpha = true; chip.update(true)
    const thrown = (name: string, most: number, small: number, large: number) => {
      const b = new ParticleSystem(name, most, stage.scene)
      b.particleTexture = chip; b.emitter = Vector3.Zero(); b.blendMode = ParticleSystem.BLENDMODE_STANDARD; b.emitRate = 0; b.updateSpeed = 1 / 60
      b.minLifeTime = 0.5; b.maxLifeTime = 1.3; b.minSize = small; b.maxSize = large; b.minScaleX = 0.4; b.maxScaleX = 1.3; b.minInitialRotation = 0; b.maxInitialRotation = 6; b.minAngularSpeed = -14; b.maxAngularSpeed = 14
      b.gravity = new Vector3(0, -9.8, 0); b.preventAutoStart = true; b.start(); return b
    }
    this.bits = thrown('bits', 260, 0.02, 0.075); this.clods = thrown('clods', 300, 0.012, 0.045)
    const e = this.clods; e.color1 = new Color4(0.24, 0.17, 0.09, 1); e.color2 = new Color4(0.16, 0.24, 0.06, 1); e.colorDead = new Color4(0.09, 0.08, 0.04, 0)

    const m = this.marks = new Mesh('marks', stage.scene), data = new VertexData(), idx: number[] = []
    for (let i = 0; i < MARKS; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    data.positions = this.pos; data.indices = idx; data.normals = new Float32Array(MARKS * 12).map((_, i) => +(i % 3 === 1))
    data.applyToMesh(m, true)
    m.setVerticesData('a_dark', this.dark, true, 1)
    const mat = stage.material('marks')
    mat.albedoColor = Color3.Black(); mat.transparencyMode = 2; mat.alpha = 0.99; mat.zOffset = -1.5; mat.backFaceCulling = false; mat.metallicF0Factor = 0.3
    new Surface(mat, 'marks', { attributes: { a_dark: 'float' }, varyings: { v_dark: 'float' }, world: 'v_dark = a_dark;\n', surface: 'surfaceAlbedo = vec3(0.012);\nalpha = v_dark * 0.62;\ng_rough = 0.7;\n' })
    m.material = mat; m.parent = stage.world; m.alwaysSelectAsActiveMesh = true; m.isPickable = false; m.receiveShadows = true
  }

  update(v: VehicleState, spec: CarSpec, dt: number) {
    const { origin } = this.stage
    if (origin.x !== this.origin.x || origin.z !== this.origin.z) { this.smoke.reset(); this.sparks.reset(); this.fumes.reset(); this.bits.reset(); this.clods.reset(); this.origin = { ...origin } }
    if (!this.anchor || Math.hypot(v.x - this.anchor.x, v.z - this.anchor.z) > 3000) {
      this.anchor = { x: Math.round(v.x), z: Math.round(v.z) }
      this.dark.fill(0); this.pos.fill(0); this.marks.updateVerticesData('a_dark', this.dark); this.last.fill(undefined)
      this.marks.position.set(this.anchor.x, 0, this.anchor.z)
    }
    const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw), speed = Math.hypot(v.vx, v.vz)
    let changed = false
    v.wheels.forEach((w, i) => {
      const lx = (i % 2 ? 1 : -1) * spec.track / 2, lz = (i < 2 ? 1 : -1) * spec.wheelbase / 2, x = v.x + cos * lx + sin * lz, z = v.z - sin * lx + cos * lz
      const strength = w.paved ? w.skid : 0
      if (strength > 0.12 && w.load > 0) {
        const a = this.anchor!, y = w.ground + 0.008, half = 0.13
        const l = [x - cos * half - a.x, y, z + sin * half - a.z], r = [x + cos * half - a.x, y, z - sin * half - a.z], from = this.last[i]
        if (from && Math.hypot(l[0] - from.l[0], l[2] - from.l[2]) > 0.35) {
          this.pos.set([...from.l, ...from.r, ...l, ...r], this.next * 12); this.dark.fill(Math.min(1, strength), this.next * 4, this.next * 4 + 4)
          this.next = (this.next + 1) % MARKS; this.last[i] = { l, r }; changed = true
        } else if (!from) this.last[i] = { l, r }
      } else this.last[i] = undefined
      const dust = !w.paved && speed > 8 ? 0.5 : 0
      if ((strength > 0.35 || dust) && Math.random() < dt * 60 * (strength * 0.7 + dust * 0.5)) {
        const s = this.smoke, tone = dust ? [0.42, 0.36, 0.26] : [0.62, 0.63, 0.65]
        ;(s.emitter as Vector3).set(x - origin.x, w.ground + 0.15, z - origin.z)
        s.color1 = new Color4(tone[0], tone[1], tone[2], 0.32 * (strength + dust)); s.color2 = new Color4(tone[0], tone[1], tone[2], 0.16); s.colorDead = new Color4(tone[0], tone[1], tone[2], 0)
        s.direction1 = new Vector3(v.vx * 0.25 - 0.8, 0.4, v.vz * 0.25 - 0.8); s.direction2 = new Vector3(v.vx * 0.4 + 0.8, 1.4, v.vz * 0.4 + 0.8); s.minEmitPower = 0.8; s.maxEmitPower = 1.1
        s.manualEmitCount = Math.max(0, s.manualEmitCount) + 1
        if (dust) {
          const e = this.clods; (e.emitter as Vector3).set(x - origin.x, w.ground + 0.06, z - origin.z)
          e.direction1 = new Vector3(v.vx * 0.25 - 1.4, 1.2, v.vz * 0.25 - 1.4); e.direction2 = new Vector3(v.vx * 0.6 + 1.4, 4.2, v.vz * 0.6 + 1.4); e.minEmitPower = 0.7; e.maxEmitPower = 1.1
          e.manualEmitCount = Math.min(16, Math.max(0, e.manualEmitCount) + 3 + Math.floor(speed / 14))
        }
      }
    })
    // Steam from a broken radiator, darker smoke once the engine itself is hurt.
    const hurt = Math.max(v.damage.cooling - 0.25, v.damage.engine - 0.2)
    if (hurt > 0 && Math.random() < dt * 60 * Math.min(0.9, hurt * 1.3)) {
      const f = this.fumes, dark = 0.75 - Math.min(0.65, v.damage.engine * 0.8), k = spec.length * 0.36
      ;(f.emitter as Vector3).set(v.x + sin * k - origin.x, v.y + 0.35, v.z + cos * k - origin.z)
      f.color1 = new Color4(dark, dark, dark, 1); f.color2 = new Color4(dark * 0.8, dark * 0.8, dark * 0.8, 0.7); f.colorDead = new Color4(dark, dark, dark, 0)
      f.direction1 = new Vector3(v.vx * 0.72 - 0.4, 0.8, v.vz * 0.72 - 0.4); f.direction2 = new Vector3(v.vx * 0.86 + 0.4, 1.8, v.vz * 0.86 + 0.4); f.minEmitPower = 0.9; f.maxEmitPower = 1.05
      f.manualEmitCount = Math.max(0, f.manualEmitCount) + 2
    }
    if (changed) { this.marks.updateVerticesData('position', this.pos); this.marks.updateVerticesData('a_dark', this.dark) }
  }

  /** `paint` is the colour of the car that was hit; without it no pieces fly, as when scraping along a rail. */
  spark(x: number, y: number, z: number, vx: number, vz: number, amount: number, paint?: Color3) {
    if (paint && amount > 18) {
      const b = this.bits; (b.emitter as Vector3).set(x - this.stage.origin.x, y, z - this.stage.origin.z)
      b.color1 = new Color4(paint.r, paint.g, paint.b, 1); b.color2 = new Color4(0.35, 0.42, 0.42, 0.9); b.colorDead = new Color4(0.2, 0.2, 0.2, 0)
      b.direction1 = new Vector3(vx * 0.35 - 4, 0.8, vz * 0.35 - 4); b.direction2 = new Vector3(vx * 0.95 + 4, 5.5, vz * 0.95 + 4); b.minEmitPower = 0.6; b.maxEmitPower = 1.1
      b.manualEmitCount = Math.round(Math.min(110, amount * 0.9))
    }
    const p = this.sparks, { origin } = this.stage
    ;(p.emitter as Vector3).set(x - origin.x, y, z - origin.z)
    p.direction1 = new Vector3(vx * 0.5 - 3, 0.3, vz * 0.5 - 3); p.direction2 = new Vector3(vx * 0.85 + 3, 4, vz * 0.85 + 3); p.minEmitPower = 0.7; p.maxEmitPower = 1.1
    p.manualEmitCount = Math.round(Math.min(90, amount))
  }
}
