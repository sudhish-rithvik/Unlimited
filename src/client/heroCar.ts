import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader'
import '@babylonjs/loaders/glTF/2.0'
import type { AssetContainer } from '@babylonjs/core/assetContainer'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh'
import type { VehicleState, CarSpec } from '../shared/vehicle.ts'
import type { Stage } from './stage.ts'
import { Wear } from './wear.ts'

export type Pose = {
  x: number; y: number; z: number; yaw: number; pitch: number; roll: number; steer: number
  wheels: { angle: number; ground: number }[]; brake: number; rpm: number; gear: number; speed: number
}
export const PAINTS = { carmine: '#7a0f14', silver: '#a7abb0', graphite: '#25282c', blue: '#0f2f63', green: '#123c2b', white: '#dfe1e0', orange: '#c2480e', yellow: '#d6a40a' }


/** Drawable player car: painted body, turning wheels, moving suspension, lamps and a live instrument panel. */
export class HeroCar {
  readonly root: TransformNode
  private readonly body: TransformNode
  private readonly wheels: TransformNode[]
  private readonly calipers: TransformNode[]
  private readonly rest: number[]
  private readonly steering?: TransformNode
  private readonly lamps: PBRMaterial[]
  private readonly spec: CarSpec
  private readonly dash?: DynamicTexture
  private glass?: PBRMaterial
  /** Surfaces of the cabin; at night the instruments and the ambient lamps light them a little. */
  private trim: PBRMaterial[] = []
  private dashAt = 0
  private readonly paints: [PBRMaterial, number][] = []
  private readonly inner: AbstractMesh[]
  readonly wear: Wear

  private static readonly files = new Map<string, Promise<AssetContainer>>()
  private static load(stage: Stage, name: string) {
    let file = HeroCar.files.get(name)
    // Glass is drawn by `wear.ts`. The file's own transmission would make the engine draw the whole scene twice in every frame.
    if (!file) { file = LoadAssetContainerAsync(`/models/${name}.glb`, stage.scene, { pluginOptions: { gltf: { extensionOptions: { KHR_materials_transmission: { enabled: false } } } } }); HeroCar.files.set(name, file); file.catch(() => HeroCar.files.delete(name)) }
    return file
  }

  /** A `ghost` can be seen through and casts no shadow. */
  static async create(stage: Stage, spec: CarSpec, paint: string, cockpit: boolean, ghost = false) {
    // Every car uses the wheels and brakes of the first one.
    const [base, own] = await Promise.all([HeroCar.load(stage, 'concept'), spec.id === 'concept' ? undefined : HeroCar.load(stage, spec.id)])
    return new HeroCar(stage, spec, base, own, paint, cockpit, ghost)
  }

  private constructor(stage: Stage, spec: CarSpec, base: AssetContainer, source: AssetContainer | undefined, paint: string, cockpit: boolean, ghost: boolean) {
    this.spec = spec
    const copy = (from: AssetContainer, predicate?: (part: { name: string }) => boolean) => from.instantiateModelsToScene(n => n, true, { doNotInstantiate: true, predicate }).rootNodes[0] as TransformNode
    const gltf = copy(source ?? base)
    if (source) {
      const spare = copy(base, part => !/^(body|glass|interior|steering|plate)/.test(part.name)), hubs = new Map(gltf.getDescendants(false).map(n => [n.name, n as TransformNode]))
      const size = spec.radius / 0.384
      for (const n of spare.getChildren(undefined, true) as TransformNode[]) {
        const hub = hubs.get(`hub_${n.name.slice(-2)}`); if (!hub) continue
        n.parent = gltf; n.position.copyFrom(hub.position); n.scaling.set(0.95, size, size)
      }
      spare.dispose()
    }
    this.root = new TransformNode('car', stage.scene)
    this.root.parent = stage.world
    this.root.rotationQuaternion = Quaternion.Identity()
    this.body = new TransformNode('sprung', stage.scene)
    this.body.parent = this.root
    gltf.parent = this.body
    const nodes = new Map(gltf.getDescendants(false).map(n => [n.name, n as TransformNode]))
    const pick = (prefix: string) => ['FL', 'FR', 'RL', 'RR'].map(k => nodes.get(`${prefix}_${k}`)!)
    this.wheels = pick('wheel'); this.calipers = pick('caliper')
    this.rest = this.wheels.map(w => w.position.y)
    this.steering = nodes.get('steering')
    for (const n of [...this.wheels, ...this.calipers, ...this.steering ? [this.steering] : []]) n.rotationQuaternion = Quaternion.Identity()

    this.lamps = []
    for (const material of new Set(gltf.getChildMeshes().map(m => m.material))) {
      if (!(material instanceof PBRMaterial)) continue
      stage.addAir(material)
      material.maxSimultaneousLights = 2
      const name = material.name
      if (name.startsWith('Paint')) {
        material.albedoTexture = null
        this.paints.push([material, name.startsWith('Paint 1') ? 1 : 0.55])
        material.metallicTexture = null
        material.metallic = 0.6; material.roughness = 0.4
        // Lacquer over a coat with metal flakes, see the panel shader.
        material.clearCoat.isEnabled = true; material.clearCoat.intensity = 1; material.clearCoat.roughness = 0.02; material.clearCoat.indexOfRefraction = 1.55
      } else if (name === 'Glass') {
        material.subSurface.isRefractionEnabled = false; material.subSurface.isTranslucencyEnabled = false
        material.albedoColor = new Color3(0.012, 0.014, 0.015); material.metallic = 0; material.roughness = 0.03
        material.alpha = 0.99; material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
        material.backFaceCulling = true; this.glass = material
      } else if (name === 'Brakelight') this.lamps[0] = material
      else if (name === 'Headlight') { this.lamps[1] = material; material.emissiveIntensity = 1.4 }
      else if (name === 'Signallight') material.emissiveIntensity = 0
      else if (name === 'Dashboard' && cockpit) {
        this.dash = new DynamicTexture('dash', { width: 1024, height: 256 }, stage.scene, true)
        material.emissiveTexture = this.dash; material.emissiveColor = Color3.White(); material.emissiveIntensity = 1.6
      }
    }
    this.trim = [...new Set(gltf.getChildMeshes().map(m => m.material))].filter((m): m is PBRMaterial => m instanceof PBRMaterial && /^(Cabin|Leather|Accent|Lining)$/.test(m.name))
    this.setPaint(paint)
    this.inner = gltf.getChildMeshes().filter(m => /^(interior|steering)/.test(m.name))
    this.wear = new Wear(this.root, gltf.getChildMeshes().filter(m => /^(body|glass|interior)/.test(m.parent!.name) || /^(body|glass|interior)/.test(m.name)), spec.length, spec.width)
    for (const mesh of gltf.getChildMeshes()) {
      mesh.isPickable = false
      mesh.receiveShadows = !ghost
      if (ghost) { mesh.visibility = 0.38; if (mesh.material) mesh.material.needDepthPrePass = true; continue }
      if (/body|wheel|glass/.test(mesh.parent!.name + mesh.name) && mesh.material?.name !== 'Glass') stage.cast(mesh)
    }
  }

  /** The windscreen is clearer from the driver's seat than it looks from outside. */
  setInside(on: boolean) { this.wear.pane.inside = on; if (this.glass) this.glass.backFaceCulling = !on }

  colour = Color3.Gray()
  setPaint(hex: string) { const c = this.colour = Color3.FromHexString(hex).toLinearSpace(); for (const [m, k] of this.paints) m.albedoColor = c.scale(k) }

  /** Seats and dashboard cannot be made out from afar. */
  setInterior(on: boolean) { for (const m of this.inner) m.setEnabled(on) }

  /** Driving lights on. */
  lit = false
  setVisible(on: boolean) { this.root.setEnabled(on) }

  update(p: Pose, now: number) {
    this.root.position.set(p.x, p.y - this.spec.cg, p.z)
    Quaternion.RotationYawPitchRollToRef(p.yaw, 0, 0, this.root.rotationQuaternion!)
    // Pitch and roll act on the body around the centre of gravity; wheels stay on the road.
    this.body.rotationQuaternion ??= Quaternion.Identity()
    Quaternion.RotationYawPitchRollToRef(0, -p.pitch, -p.roll, this.body.rotationQuaternion)
    // Rotate about the centre of gravity rather than the ground point.
    const up = new Vector3(0, this.spec.cg, 0), turned = up.clone()
    up.rotateByQuaternionToRef(this.body.rotationQuaternion, turned)
    this.body.position.set(-turned.x, this.spec.cg - turned.y, -turned.z)
    const inverse = this.body.rotationQuaternion.conjugate()
    for (let i = 0; i < 4; i++) {
      const wheel = this.wheels[i], front = i < 2, left = i % 2 === 0
      const steer = front ? p.steer : 0
      const q = Quaternion.RotationAxis(Vector3.UpReadOnly, -steer)
      this.calipers[i].rotationQuaternion!.copyFrom(q)
      q.multiplyToRef(Quaternion.RotationAxis(Vector3.RightReadOnly, p.wheels[i].angle), wheel.rotationQuaternion!)
      // Suspension travel: distance from the sprung body to the road at this corner.
      const lz = (front ? 1 : -1) * this.spec.wheelbase / 2, lx = (left ? -1 : 1) * this.spec.track / 2
      const corner = new Vector3(lx, p.wheels[i].ground + this.rest[i] - (p.y - this.spec.cg), lz)
      corner.subtractInPlace(this.body.position).rotateByQuaternionToRef(inverse, corner)
      const travel = Math.max(this.rest[i] - 0.09, Math.min(this.rest[i] + 0.1, corner.y))
      wheel.position.y = travel; this.calipers[i].position.y = travel
    }
    if (this.steering) Quaternion.RotationAxisToRef(new Vector3(0, 0.36, -0.93).normalize(), p.steer * 6, this.steering.rotationQuaternion!)
    if (this.lamps[0]) this.lamps[0].emissiveIntensity = p.brake > 0.05 ? 6 : this.lit ? 2 : 0.35
    const glow = this.lit && this.wear.pane.inside ? 0.05 : 0
    for (const m of this.trim) m.emissiveColor.set(m.albedoColor.r * glow + glow * 0.012, m.albedoColor.g * glow * 0.8 + glow * 0.007, m.albedoColor.b * glow * 0.6 + glow * 0.004)
    if (this.lamps[1]) this.lamps[1].emissiveIntensity = this.lit ? 7 : 1.4
    if (this.dash && now - this.dashAt > 60) { this.dashAt = now; this.drawDash(p) }
  }

  /** Speed, engine revs, gear and pedal positions on the panel behind the steering wheel. */
  private drawDash(p: Pose) {
    const t = this.dash!, g = t.getContext() as unknown as CanvasRenderingContext2D, amber = '#ffa21a', font = '"DIN Alternate","Bahnschrift",sans-serif'
    g.fillStyle = '#040506'; g.fillRect(0, 0, 1024, 256)
    const n = 26, f = Math.min(1, p.rpm / this.spec.redline)
    for (let i = 0; i < n; i++) {
      const on = i / n < f, hot = i >= n - 4
      g.fillStyle = on ? hot ? '#ff3a22' : amber : hot ? '#3a100a' : '#2a1d08'
      g.fillRect(190 + i * 25, 26, 19, 38)
    }
    g.textBaseline = 'alphabetic'; g.fillStyle = '#ffe9c8'; g.textAlign = 'right'
    g.font = `700 150px ${font}`; g.fillText(String(Math.round(Math.abs(p.speed) * 3.6)), 600, 212)
    g.textAlign = 'left'; g.font = `500 36px ${font}`; g.fillStyle = amber; g.fillText('km/h', 616, 212)
    g.font = `700 130px ${font}`; g.fillStyle = '#ffe9c8'; g.textAlign = 'center'; g.fillText(p.gear < 0 ? 'R' : String(p.gear), 795, 206)
    g.font = `500 28px ${font}`; g.fillStyle = amber; g.fillText('rpm', 185, 108); g.fillText(String(Math.round(p.rpm / 50) * 50), 185, 144)
    t.update(false)
  }
}

export const poseOf = (v: VehicleState, speed: number): Pose => ({
  x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch, roll: v.roll, steer: v.steer,
  wheels: v.wheels.map(w => ({ angle: w.angle, ground: w.ground })), brake: v.brake, rpm: v.rpm, gear: v.gear, speed,
})
