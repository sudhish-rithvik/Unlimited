import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial'
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore'
import { Color4 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { Stage } from './stage.ts'

const BOX = [26, 14, 26], FALL = 9

// Each drop is a thin strip in a box that repeats around the camera. Its length follows the speed of the camera through the rain.
ShaderStore.ShadersStoreWGSL.rainVertexShader = `
attribute position: vec3f; attribute uv: vec2f; uniform viewProjection: mat4x4f; uniform eye: vec3f; uniform shift: vec3f; uniform streak: vec3f; uniform inside: f32; varying fade: f32; varying side: f32;
@vertex fn main(input: VertexInputs) -> FragmentInputs {
  let box = vec3f(${BOX.map(n => n.toFixed(1)).join(', ')});
  let p = (fract(vertexInputs.position + uniforms.shift) - 0.5) * box;
  let tail = p + uniforms.streak * vertexInputs.uv.y;
  let across = normalize(cross(uniforms.streak, p + vec3f(0.0, 0.0001, 0.0)));
  let far = length(p);
  let q = tail + across * (vertexInputs.uv.x - 0.5) * (0.006 + far * 0.0011);
  vertexOutputs.side = vertexInputs.uv.x;
  vertexOutputs.fade = smoothstep(uniforms.inside, uniforms.inside + 1.5, far) * (1.0 - smoothstep(8.0, 13.0, far));
  vertexOutputs.position = uniforms.viewProjection * vec4f(q + uniforms.eye, 1.0);
}`
ShaderStore.ShadersStoreWGSL.rainFragmentShader = `
varying fade: f32; varying side: f32; uniform tone: vec4f;
@fragment fn main(input: FragmentInputs) -> FragmentOutputs { fragmentOutputs.color = vec4f(uniforms.tone.rgb, uniforms.tone.a * fragmentInputs.fade); }`
ShaderStore.ShadersStore.rainVertexShader = `precision highp float;
attribute vec3 position; attribute vec2 uv; uniform mat4 viewProjection; uniform vec3 eye; uniform vec3 shift; uniform vec3 streak; uniform float inside; varying float fade; varying float side;
void main() {
  vec3 p = (fract(position + shift) - 0.5) * vec3(${BOX.map(n => n.toFixed(1)).join(', ')});
  vec3 across = normalize(cross(streak, p + vec3(0.0, 0.0001, 0.0)));
  float far = length(p);
  side = uv.x; fade = smoothstep(inside, inside + 1.5, far) * (1.0 - smoothstep(8.0, 13.0, far));
  gl_Position = viewProjection * vec4(p + streak * uv.y + across * (uv.x - 0.5) * (0.006 + far * 0.0011) + eye, 1.0);
}`
ShaderStore.ShadersStore.rainFragmentShader = `precision highp float;
varying float fade; varying float side; uniform vec4 tone; void main() { gl_FragColor = vec4(tone.rgb, tone.a * fade); }`

type Roller = { x: number; y: number; z: number; vx: number; vz: number; size: number }

/** Falling rain around the camera and the water that wheels throw up. */
export class Rain {
  private readonly mesh: Mesh
  private readonly material: ShaderMaterial
  private readonly spray: ParticleSystem
  private readonly stage: Stage
  private readonly shift = new Vector3()
  private last?: { x: number; y: number; z: number }
  private origin = { x: 0, z: 0 }
  private readonly speed = new Vector3()

  constructor(stage: Stage) {
    this.stage = stage
    const n = stage.spec.msaa > 1 ? 5200 : 2800, pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), index = new Uint32Array(n * 6)
    for (let i = 0; i < n; i++) {
      const seed = [Math.random(), Math.random(), Math.random()]
      for (let k = 0; k < 4; k++) { pos.set(seed, i * 12 + k * 3); uv.set([k % 2, k >> 1], i * 8 + k * 2) }
      index.set([0, 1, 2, 1, 3, 2].map(k => k + i * 4), i * 6)
    }
    const m = this.mesh = new Mesh('rain', stage.scene), data = new VertexData(); data.positions = pos; data.uvs = uv; data.indices = index; data.applyToMesh(m)
    const mat = this.material = new ShaderMaterial('rain', stage.scene, 'rain', { attributes: ['position', 'uv'], uniforms: ['viewProjection', 'eye', 'shift', 'streak', 'inside', 'tone'], needAlphaBlending: true, shaderLanguage: stage.engine.isWebGPU ? 1 : 0 })
    mat.backFaceCulling = false; mat.disableDepthWrite = true; m.material = mat; m.alwaysSelectAsActiveMesh = true; m.isPickable = false; m.setEnabled(false)
    mat.onBindObservable.add(() => mat.getEffect()?.setVector3('eye', stage.camera.globalPosition))
    const mist = new DynamicTexture('mist', 64, stage.scene, true), g = mist.getContext() as unknown as CanvasRenderingContext2D, q = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    q.addColorStop(0, 'rgba(255,255,255,.5)'); q.addColorStop(0.5, 'rgba(255,255,255,.16)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); mist.hasAlpha = true; mist.update(true)
    const s = this.spray = new ParticleSystem('spray', 1400, stage.scene)
    s.particleTexture = mist; s.emitter = Vector3.Zero(); s.blendMode = ParticleSystem.BLENDMODE_STANDARD; s.emitRate = 0; s.updateSpeed = 1 / 60; s.minLifeTime = 0.35; s.maxLifeTime = 1.05
    s.addSizeGradient(0, 0.5, 0.8); s.addSizeGradient(1, 2.6, 4.2); s.gravity = new Vector3(0, -1.2, 0); s.preventAutoStart = true; s.start()
    // One burst serves many cars: every particle picks one of them, more often a fast one.
    s.startPositionFunction = (_, at) => { const r = this.pick(); this.now = r; at.set(r.x + (Math.random() - 0.5) * r.size, r.y + 0.2 + Math.random() * 0.25, r.z + (Math.random() - 0.5) * r.size) }
    s.startDirectionFunction = (_, to) => { const k = 0.35 + Math.random() * 0.4; to.set(this.now.vx * k + (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 1.8, this.now.vz * k + (Math.random() - 0.5) * 2.4) }
  }

  private rollers: Roller[] = []
  private now: Roller = { x: 0, y: 0, z: 0, vx: 0, vz: 0, size: 1 }
  private total = 0
  private pick() {
    let r = Math.random() * this.total
    for (const c of this.rollers) { r -= Math.hypot(c.vx, c.vz) * c.size; if (r <= 0) return c }
    return this.rollers[0]
  }

  /** `eye` and `cars` are in map coordinates; `amount` runs from 0 to 1. */
  update(amount: number, falling: boolean, eye: { x: number; y: number; z: number }, cars: Roller[], inside: boolean, dt: number) {
    const { origin, camera } = this.stage
    if (origin.x !== this.origin.x || origin.z !== this.origin.z) { this.spray.reset(); this.origin = { ...origin } }
    this.mesh.setEnabled(falling)
    const from = this.last; this.last = { x: eye.x, y: eye.y, z: eye.z }
    if (falling && from && dt > 0) {
      const mx = eye.x - from.x, my = eye.y - from.y, mz = eye.z - from.z, cut = Math.hypot(mx, mz) > 20
      const k = cut ? 0 : 1 / Math.max(dt, 0.004), wind = 1.6
      this.speed.x += ((wind - mx * k) - this.speed.x) * 0.25; this.speed.y += ((-FALL - my * k) - this.speed.y) * 0.25; this.speed.z += (-mz * k - this.speed.z) * 0.25
      this.shift.x = (this.shift.x + (wind * dt - mx) / BOX[0]) % 1; this.shift.y = (this.shift.y + (-FALL * dt - my) / BOX[1]) % 1; this.shift.z = (this.shift.z - mz / BOX[2]) % 1
      const night = this.stage.sky === 'night', m = this.material
      // Fractions must stay positive for the repeating box.
      m.setVector3('shift', new Vector3(this.shift.x + 2, this.shift.y + 2, this.shift.z + 2)); m.setVector3('streak', this.speed.scale(-0.022)); m.setFloat('inside', inside ? 2.2 : 0.6)
      m.setVector3('eye', camera.globalPosition); m.setVector4('tone', night ? { x: 0.5, y: 0.55, z: 0.62, w: 0.12 } as never : { x: 0.75, y: 0.8, z: 0.86, w: 0.24 } as never)
    }
    const s = this.spray
    this.rollers = amount > 0.4 ? cars.filter(c => Math.hypot(c.vx, c.vz) > 12 && Math.hypot(c.x - eye.x, c.z - eye.z) < 130).map(c => ({ ...c, x: c.x - origin.x, z: c.z - origin.z })) : []
    this.total = this.rollers.reduce((n, c) => n + Math.hypot(c.vx, c.vz) * c.size, 0)
    if (!this.rollers.length || dt <= 0) return
    const tone = this.stage.sky === 'night' ? 0.05 : 0.62
    s.color1 = new Color4(tone, tone * 1.02, tone * 1.05, 0.42 * amount); s.color2 = new Color4(tone, tone, tone * 1.02, 0.22 * amount); s.colorDead = new Color4(tone, tone, tone, 0)
    s.minEmitPower = 1; s.maxEmitPower = 1
    s.manualEmitCount = Math.min(28, Math.round(this.total * dt * 0.55 + Math.random()))
  }
}
