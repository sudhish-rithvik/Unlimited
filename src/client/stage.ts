import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine'
import { Engine } from '@babylonjs/core/Engines/engine'
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine'
import { Scene } from '@babylonjs/core/scene'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color'
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight'
import { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator'
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator'
import { HDRCubeTexture } from '@babylonjs/core/Materials/Textures/hdrCubeTexture'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial'
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore'
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import type { Material } from '@babylonjs/core/Materials/material'
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder'
import type { Mesh } from '@babylonjs/core/Meshes/mesh'
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh'
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline'
import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline'
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration'
import '@babylonjs/core/Rendering/prePassRendererSceneComponent'
import '@babylonjs/core/Rendering/depthRendererSceneComponent'
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent'
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent'
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent'
import '@babylonjs/core/Meshes/thinInstanceMesh'
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.multiRender'
import '@babylonjs/core/Engines/Extensions/engine.multiRender'
import { Surface, type SurfaceCode } from './shader.ts'

export type Quality = 'low' | 'medium' | 'high' | 'ultra'
export type QualitySpec = {
  scale: number; msaa: number; shadowSize: number; cascades: number; shadowRange: number; ssao: boolean
  view: number; trees: number; treeDensity: number; nearTrees: number; grass: number; traffic: number; anisotropy: number
}
export const QUALITY: Record<Quality, QualitySpec> = {
  low: { scale: 0.7, msaa: 1, shadowSize: 1024, cascades: 2, shadowRange: 110, ssao: false, view: 5000, trees: 520, treeDensity: 0.5, nearTrees: 45, grass: 0, traffic: 7, anisotropy: 2 },
  medium: { scale: 0.85, msaa: 1, shadowSize: 1536, cascades: 3, shadowRange: 170, ssao: false, view: 6500, trees: 760, treeDensity: 0.75, nearTrees: 60, grass: 22, traffic: 10, anisotropy: 4 },
  high: { scale: 1, msaa: 4, shadowSize: 2048, cascades: 3, shadowRange: 240, ssao: false, view: 8000, trees: 1000, treeDensity: 1, nearTrees: 90, grass: 40, traffic: 13, anisotropy: 8 },
  ultra: { scale: 1, msaa: 4, shadowSize: 2048, cascades: 4, shadowRange: 380, ssao: true, view: 9000, trees: 1400, treeDensity: 1.15, nearTrees: 130, grass: 60, traffic: 16, anisotropy: 16 },
}

export type SkyName = 'day' | 'evening' | 'sunset' | 'overcast' | 'night'
type SkySpec = {
  /** Horizontal position and height of the sun or moon in the panorama. */
  u: number; elevation: number
  /** Compass direction the light should come from, in degrees clockwise from north. */
  azimuth: number
  sun: [number, number, number]; power: number; disk: number; ambient: number; exposure: number; density: number; gain: number; contrast: number
}
export const SKIES: Record<SkyName, SkySpec> = {
  day: { u: 0.5951, elevation: 47.86, azimuth: 150, sun: [1, 0.94, 0.84], power: 13, disk: 1, ambient: 1, exposure: 0.62, density: 0.000085, gain: 1, contrast: 1.16 },
  evening: { u: 0.6002, elevation: 19.12, azimuth: 285, sun: [1, 0.78, 0.52], power: 13, disk: 1, ambient: 1, exposure: 0.56, density: 0.00011, gain: 1, contrast: 1.16 },
  sunset: { u: 0.6046, elevation: 4, azimuth: 318, sun: [1, 0.5, 0.22], power: 7, disk: 1, ambient: 1, exposure: 0.62, density: 0.00013, gain: 1, contrast: 1.14 },
  overcast: { u: 0.5819, elevation: 30, azimuth: 200, sun: [1, 0.98, 0.95], power: 0.9, disk: 0, ambient: 1.15, exposure: 0.95, density: 0.0002, gain: 1, contrast: 1.1 },
  night: { u: 0.558, elevation: 50.32, azimuth: 160, sun: [0.6, 0.75, 1], power: 1.6, disk: 0.05, ambient: 0.6, exposure: 0.22, density: 0.00016, gain: 0.35, contrast: 1.1 },
}

const HORIZON = 128

ShaderStore.ShadersStoreWGSL.skyVertexShader = `
attribute position: vec3f; uniform viewProjection: mat4x4f; uniform eye: vec3f; varying dir: vec3f;
@vertex fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.dir = vertexInputs.position;
  vertexOutputs.position = uniforms.viewProjection * vec4f(vertexInputs.position * 9000.0 + uniforms.eye, 1.0);
}`
ShaderStore.ShadersStoreWGSL.skyFragmentShader = `
varying dir: vec3f; var skySampler: sampler; var sky: texture_2d<f32>;
uniform sun: vec3f; uniform sunColor: vec3f; uniform turn: f32; uniform gain: f32; uniform haze: vec3f;
@fragment fn main(input: FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.dir);
  let u = atan2(d.z, d.x) / 6.2831853 + 0.5 + uniforms.turn;
  let v = acos(clamp(max(d.y, 0.004), -1.0, 1.0)) / 3.14159265;
  let t = textureSampleLevel(sky, skySampler, vec2f(u, 1.0 - v), 0.0).rgb;
  var c = pow(t, vec3f(2.2)) * 9.0 * uniforms.gain;
  let a = max(dot(d, uniforms.sun), 0.0);
  c += uniforms.sunColor * (smoothstep(0.99992, 0.99997, a) * 60.0 + pow(a, 900.0) * 2.0 + pow(a, 60.0) * 0.16);
  fragmentOutputs.color = vec4f(c, 1.0);
}`
ShaderStore.ShadersStore.skyVertexShader = `
attribute vec3 position; uniform mat4 viewProjection; uniform vec3 eye; varying vec3 dir;
void main() { dir = position; gl_Position = viewProjection * vec4(position * 9000.0 + eye, 1.0); }`
ShaderStore.ShadersStore.skyFragmentShader = `precision highp float;
varying vec3 dir; uniform sampler2D sky; uniform vec3 sun; uniform vec3 sunColor; uniform float turn; uniform float gain; uniform vec3 haze;
void main() {
  vec3 d = normalize(dir);
  float u = atan(d.z, d.x) / 6.2831853 + 0.5 + turn;
  float v = acos(clamp(max(d.y, 0.004), -1.0, 1.0)) / 3.14159265;
  vec3 c = pow(texture2DLodEXT(sky, vec2(u, 1.0 - v), 0.0).rgb, vec3(2.2)) * 9.0 * gain;
  float a = max(dot(d, sun), 0.0);
  c += sunColor * (smoothstep(0.99992, 0.99997, a) * 60.0 + pow(a, 900.0) * 2.0 + pow(a, 60.0) * 0.16);
  gl_FragColor = vec4(c, 1.0);
}`

/** Distance haze whose colour is read from the sky's own horizon, so far terrain melts into it in every direction. */
const AIR: SurfaceCode = {
  uniforms: { u_air: 'vec4' },
  textures: ['t_horizon'],
  final: `
vec3 air_ray = WORLD - EYE;
float air_far = length(air_ray);
vec3 air_dir = air_ray / max(air_far, 0.001);
float air_low = exp(-max(WORLD.y - u_air.y, 0.0) * 0.0028);
float air_fog = 1.0 - exp(-pow(air_far * u_air.x * mix(0.55, 1.0, air_low), 1.35));
vec3 air_tint = TEX(t_horizon, vec2(ATAN2(air_dir.z, air_dir.x) / 6.2831853 + 0.5 + u_air.z, 0.5)).rgb;
vec3 air_color = pow(air_tint, vec3(2.2)) * 9.0 * u_air.w;
finalColor = vec4(mix(finalColor.rgb, air_color, air_fog), finalColor.a);
`,
}

export class Stage {
  readonly engine: AbstractEngine
  readonly scene: Scene
  readonly camera: FreeCamera
  /** Everything placed in map coordinates hangs below this node, which moves so that numbers near the camera stay small. */
  readonly world: TransformNode
  readonly origin = { x: 0, z: 0 }
  readonly spec: QualitySpec
  sky: SkyName = 'evening'
  sun!: DirectionalLight
  shadows!: CascadedShadowGenerator
  pipeline!: DefaultRenderingPipeline
  private dome!: Mesh
  private domeMaterial!: ShaderMaterial
  private horizon!: RawTexture
  private readonly air = { density: 0.0001, turn: 0, gain: 1 }
  private readonly sunDir = new Vector3(0, 1, 0)
  readonly gpu: string
  drawing = false

  static async create(canvas: HTMLCanvasElement, quality: Quality, forceWebGL = false) {
    let engine: AbstractEngine | undefined
    if (!forceWebGL && await WebGPUEngine.IsSupportedAsync.catch(() => false)) {
      try {
        const gpu = new WebGPUEngine(canvas, { antialias: false, powerPreference: 'high-performance', useHighPrecisionMatrix: true, adaptToDeviceRatio: false, enableAllFeatures: true, setMaximumLimits: true })
        await gpu.initAsync()
        engine = gpu
      } catch (error) { console.warn('WebGPU could not start; using WebGL2.', error) }
    }
    engine ??= new Engine(canvas, false, { powerPreference: 'high-performance', useHighPrecisionMatrix: true, stencil: false, disableWebGL2Support: false })
    return new Stage(engine, quality)
  }

  private constructor(engine: AbstractEngine, quality: Quality) {
    this.engine = engine
    this.gpu = engine.isWebGPU ? 'WebGPU' : 'WebGL2'
    this.spec = QUALITY[quality]
    this.scene = new Scene(engine)
    this.scene.clearColor = new Color4(0.5, 0.6, 0.7, 1)
    this.scene.autoClear = false
    this.scene.skipPointerMovePicking = true
    this.scene.skipFrustumClipping = false
    this.scene.ambientColor = Color3.Black()
    this.camera = new FreeCamera('camera', new Vector3(0, 5, 0), this.scene)
    this.camera.minZ = 0.12; this.camera.maxZ = 12000; this.camera.fov = 0.9
    this.camera.inputs.clear()
    this.world = new TransformNode('world', this.scene)
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  resize(scale = this.spec.scale) {
    // Phones and Retina panels have more pixels than a moving picture needs.
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
    const apply = () => { this.engine.setHardwareScalingLevel(1 / (ratio * scale)); this.engine.resize() }
    // The WebGPU canvas must not change size between drawing a frame and submitting it.
    if (this.drawing) this.engine.onEndFrameObservable.addOnce(apply); else apply()
  }

  async light(name: SkyName) {
    this.sky = name
    const { scene } = this, spec = SKIES[name], base = '/textures/sky_' + name
    const el = spec.elevation * Math.PI / 180, az = spec.azimuth * Math.PI / 180
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    // Turn the panorama so that its sun lies in the wanted compass direction.
    const theta = Math.atan2(this.sunDir.z, this.sunDir.x)
    const turn = spec.u - (theta / (2 * Math.PI) + 0.5)
    Object.assign(this.air, { density: spec.density, turn, gain: spec.gain })

    const [image, env] = await Promise.all([
      createImageBitmap(await (await fetch(base + '.jpg')).blob()),
      new Promise<HDRCubeTexture>((done, fail) => {
        const t: HDRCubeTexture = new HDRCubeTexture(base + '.hdr', scene, 128, false, true, false, true, () => done(t), m => fail(new Error(m)))
      }),
    ])
    env.rotationY = -turn * 2 * Math.PI
    scene.environmentTexture?.dispose()
    scene.environmentTexture = env
    scene.environmentIntensity = spec.ambient * spec.gain

    // Average the strip just above the horizon into a one-dimensional lookup.
    const canvas = new OffscreenCanvas(HORIZON, 1), g = canvas.getContext('2d', { willReadFrequently: true })!
    g.drawImage(image, 0, image.height * 0.468, image.width, image.height * 0.028, 0, 0, HORIZON, 1)
    const strip = g.getImageData(0, 0, HORIZON, 1).data
    const smooth = new Uint8Array(HORIZON * 4)
    for (let i = 0; i < HORIZON; i++) for (let c = 0; c < 4; c++) {
      let sum = 0
      for (let j = -3; j <= 3; j++) sum += strip[((i + j + HORIZON) % HORIZON) * 4 + c]
      smooth[i * 4 + c] = sum / 7
    }
    if (this.horizon) this.horizon.update(smooth)
    else {
      this.horizon = RawTexture.CreateRGBATexture(smooth, HORIZON, 1, scene, false, false, Texture.BILINEAR_SAMPLINGMODE)
      this.horizon.wrapU = Texture.WRAP_ADDRESSMODE
    }
    this.buildSky(base + '.jpg', spec, turn)
    this.buildSun(spec)
    this.buildPost(spec)
  }

  private buildSky(url: string, spec: SkySpec, turn: number) {
    const { scene } = this
    if (!this.dome) {
      this.dome = CreateSphere('sky', { segments: 24, diameter: 2, sideOrientation: 1 }, scene)
      this.dome.infiniteDistance = false
      this.dome.alwaysSelectAsActiveMesh = true
      this.dome.isPickable = false
      this.domeMaterial = new ShaderMaterial('sky', scene, 'sky', {
        attributes: ['position'], uniforms: ['viewProjection', 'eye', 'sun', 'sunColor', 'turn', 'gain', 'haze'], samplers: ['sky'], shaderLanguage: this.engine.isWebGPU ? 1 : 0,
      })
      this.domeMaterial.backFaceCulling = false
      this.domeMaterial.disableDepthWrite = true
      this.dome.material = this.domeMaterial
      this.dome.renderingGroupId = 0
      this.dome.alphaIndex = -1
      this.domeMaterial.onBindObservable.add(() => this.domeMaterial.getEffect()?.setVector3('eye', this.camera.globalPosition))
    }
    const old = this.domeMaterial
    const texture = new Texture(url, scene, true, true, Texture.BILINEAR_SAMPLINGMODE)
    texture.wrapU = Texture.WRAP_ADDRESSMODE; texture.wrapV = Texture.CLAMP_ADDRESSMODE
    old.setTexture('sky', texture)
    old.setVector3('sun', this.sunDir)
    old.setVector3('eye', Vector3.Zero())
    const glow = spec.disk * spec.power / 13
    old.setVector3('sunColor', new Vector3(spec.sun[0] * glow, spec.sun[1] * glow, spec.sun[2] * glow))
    old.setFloat('turn', turn)
    old.setFloat('gain', spec.gain)
    old.setVector3('haze', Vector3.Zero())
  }

  private buildSun(spec: SkySpec) {
    const { scene, spec: q } = this
    if (!this.sun) {
      this.sun = new DirectionalLight('sun', this.sunDir.scale(-1), scene)
      const g = new CascadedShadowGenerator(q.shadowSize, this.sun, true, this.camera)
      g.numCascades = q.cascades
      g.lambda = 0.82
      g.shadowMaxZ = q.shadowRange
      g.stabilizeCascades = true
      g.cascadeBlendPercentage = 0.08
      g.filter = ShadowGenerator.FILTER_PCF
      g.filteringQuality = q.shadowSize >= 2048 ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_LOW
      g.bias = 0.004; g.normalBias = 0.012
      g.depthClamp = true
      g.transparencyShadow = false
      this.shadows = g
      this.camera.maxZ = 12000
    }
    this.sun.direction = this.sunDir.scale(-1)
    this.sun.diffuse = new Color3(...spec.sun); this.sun.specular = this.sun.diffuse
    this.sun.intensity = spec.power * spec.gain
  }

  private buildPost(spec: SkySpec) {
    if (!this.pipeline) {
      const p = this.pipeline = new DefaultRenderingPipeline('post', true, this.scene, [this.camera])
      p.samples = this.spec.msaa
      p.fxaaEnabled = this.spec.msaa === 1
      p.bloomEnabled = true; p.bloomThreshold = 0.92; p.bloomWeight = 0.22; p.bloomKernel = 72; p.bloomScale = 0.5
      p.imageProcessing.toneMappingEnabled = true
      p.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES
      p.imageProcessing.vignetteEnabled = true; p.imageProcessing.vignetteWeight = 1.1; p.imageProcessing.vignetteColor = new Color4(0, 0, 0, 0)
      if (this.spec.ssao) {
        const ao = new SSAO2RenderingPipeline('ao', this.scene, { ssaoRatio: 0.5, blurRatio: 1 }, [this.camera])
        ao.radius = 1.6; ao.totalStrength = 1; ao.samples = 12; ao.maxZ = 120; ao.minZAspect = 0.4; ao.expensiveBlur = true
      }
    }
    this.pipeline.imageProcessing.exposure = spec.exposure
    this.pipeline.imageProcessing.contrast = spec.contrast
  }

  /** Gives a material distance haze and the shared environment. */
  addAir(material: Material) {
    if (!(material instanceof PBRMaterial) || material.pluginManager?.getPlugin('air')) return
    new Surface(material, 'air', AIR, { t_horizon: this.horizon }, ub => {
      ub.updateFloat4('u_air', this.air.density, 30, this.air.turn, this.air.gain)
    })
  }

  material(name: string) {
    const m = new PBRMaterial(name, this.scene)
    m.metallic = 0; m.roughness = 1
    this.addAir(m)
    return m
  }

  cast(mesh: AbstractMesh) { this.shadows.addShadowCaster(mesh, false) }

  /** Moves the coordinate origin when the camera has travelled far. Steps keep texture patterns aligned. */
  recentre(x: number, z: number) {
    const ox = Math.round(x / 1024) * 1024, oz = Math.round(z / 1024) * 1024
    if (Math.abs(x - this.origin.x) < 900 && Math.abs(z - this.origin.z) < 900) return
    this.origin.x = ox; this.origin.z = oz
    this.world.position.set(-ox, 0, -oz)
    this.world.computeWorldMatrix(true)
  }

  texture(file: string, options: { srgb?: boolean; aniso?: number; clamp?: boolean; invertY?: boolean } = {}) {
    const t = new Texture('/textures/' + file, this.scene, false, options.invertY ?? true, Texture.TRILINEAR_SAMPLINGMODE)
    t.anisotropicFilteringLevel = options.aniso ?? this.spec.anisotropy
    if (options.clamp) { t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE }
    return t
  }
}
export { Matrix }
