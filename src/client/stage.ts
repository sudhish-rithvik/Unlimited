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
import '@babylonjs/core/Rendering/depthRendererSceneComponent'
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves'
import { DepthOfFieldEffectBlurLevel } from '@babylonjs/core/PostProcesses/depthOfFieldEffect'
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration'
import '@babylonjs/core/Rendering/prePassRendererSceneComponent'
import '@babylonjs/core/Rendering/depthRendererSceneComponent'
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent'
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent'
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent'
import '@babylonjs/core/Meshes/thinInstanceMesh'
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.multiRender'
import '@babylonjs/core/Engines/Extensions/engine.multiRender'
import type { Light, Weather } from '../shared/weather.ts'
import { Surface, type SurfaceCode } from './shader.ts'

export type Quality = 'low' | 'medium' | 'high' | 'ultra'
export type QualitySpec = {
  scale: number; msaa: number; shadowSize: number; cascades: number; shadowRange: number; ssao: boolean
  /** Depth of field around a car that is shown: 0 off, 1 to 3 finer. */
  focus: number
  /** Softness of shadow edges, 0 to 2. Edges that widen with distance cost 28 ms a frame here, so they are not used. */
  soft: number
  view: number; trees: number; treeDensity: number; nearTrees: number; grass: number; traffic: number; anisotropy: number
}
export const QUALITY: Record<Quality, QualitySpec> = {
  low: { scale: 0.7, msaa: 1, shadowSize: 1024, cascades: 2, shadowRange: 110, ssao: false, focus: 0, soft: 0, view: 5000, trees: 520, treeDensity: 0.5, nearTrees: 45, grass: 0, traffic: 7, anisotropy: 2 },
  medium: { scale: 0.85, msaa: 1, shadowSize: 1536, cascades: 3, shadowRange: 170, ssao: false, focus: 1, soft: 1, view: 6500, trees: 760, treeDensity: 0.75, nearTrees: 60, grass: 22, traffic: 10, anisotropy: 4 },
  high: { scale: 1, msaa: 4, shadowSize: 2048, cascades: 3, shadowRange: 240, ssao: false, focus: 2, soft: 2, view: 8000, trees: 1000, treeDensity: 1, nearTrees: 90, grass: 40, traffic: 13, anisotropy: 8 },
  ultra: { scale: 1, msaa: 4, shadowSize: 2048, cascades: 4, shadowRange: 380, ssao: true, focus: 3, soft: 2, view: 9000, trees: 1400, treeDensity: 1.15, nearTrees: 130, grass: 60, traffic: 16, anisotropy: 16 },
}

export type SkyName = Light
type SkySpec = {
  /** Horizontal position and height of the sun or moon in the panorama. */
  u: number; elevation: number
  /** Compass direction the light should come from, in degrees clockwise from north. */
  azimuth: number
  sun: [number, number, number]; power: number; disk: number; ambient: number; exposure: number; density: number; gain: number; contrast: number
  /** Colour correction of the picture; takes the brown town glow out of the night sky. */
  tint?: [number, number, number]
  /** Colour grading: hue and strength of the dark parts, hue and strength of the bright parts, saturation. */
  grade: [number, number, number, number, number]
  /** Bloom: brightness it starts at, and strength. */
  bloom: [number, number]
}
export const SKIES: Record<SkyName, SkySpec> = {
  day: { u: 0.5951, elevation: 47.86, azimuth: 150, sun: [1, 0.94, 0.84], power: 13, disk: 1, ambient: 1, exposure: 0.62, density: 0.000085, gain: 1, contrast: 1.16, grade: [215, 22, 42, 14, 12], bloom: [1.5, 0.2] },
  evening: { u: 0.6002, elevation: 19.12, azimuth: 285, sun: [1, 0.66, 0.36], power: 16, disk: 1, ambient: 1, exposure: 0.56, density: 0.00011, gain: 1, contrast: 1.16, tint: [1, 0.87, 0.74], grade: [225, 18, 30, 34, 18], bloom: [1.9, 0.24] },
  sunset: { u: 0.6046, elevation: 4, azimuth: 318, sun: [1, 0.5, 0.22], power: 7, disk: 1, ambient: 1, exposure: 0.62, density: 0.00013, gain: 1, contrast: 1.14, grade: [238, 30, 28, 34, 18], bloom: [1.6, 0.3] },
  overcast: { u: 0.5819, elevation: 30, azimuth: 200, sun: [1, 0.98, 0.95], power: 0.9, disk: 0, ambient: 1.15, exposure: 0.95, density: 0.0002, gain: 1, contrast: 1.1, grade: [210, 18, 48, 6, 4], bloom: [1.4, 0.2] },
  night: { u: 0.558, elevation: 50.32, azimuth: 160, sun: [0.6, 0.75, 1], power: 1.6, disk: 0.05, ambient: 1, exposure: 0.46, density: 0.00016, gain: 0.35, contrast: 1.12, tint: [0.42, 0.62, 1.05], grade: [222, 30, 40, 12, 6], bloom: [0.85, 0.34] },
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
uniform sun: vec3f; uniform sunColor: vec3f; uniform turn: f32; uniform gain: f32; uniform tint: vec3f; uniform haze: vec3f; uniform mist: f32;
@fragment fn main(input: FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.dir);
  let u = atan2(d.z, d.x) / 6.2831853 + 0.5 + uniforms.turn;
  let v = acos(clamp(max(d.y, 0.004), -1.0, 1.0)) / 3.14159265;
  let t = textureSampleLevel(sky, skySampler, vec2f(u, 1.0 - v), 0.0).rgb;
  var c = pow(t, vec3f(2.2)) * 9.0 * uniforms.gain * uniforms.tint;
  let a = max(dot(d, uniforms.sun), 0.0);
  c += uniforms.sunColor * (smoothstep(0.99992, 0.99997, a) * 60.0 + pow(a, 900.0) * 2.0 + pow(a, 60.0) * 0.16);
  c = mix(c, uniforms.haze, uniforms.mist * exp(-max(d.y, 0.0) * 2.2));
  fragmentOutputs.color = vec4f(c, 1.0);
}`
ShaderStore.ShadersStore.skyVertexShader = `
attribute vec3 position; uniform mat4 viewProjection; uniform vec3 eye; varying vec3 dir;
void main() { dir = position; gl_Position = viewProjection * vec4(position * 9000.0 + eye, 1.0); }`
ShaderStore.ShadersStore.skyFragmentShader = `precision highp float;
varying vec3 dir; uniform sampler2D sky; uniform vec3 sun; uniform vec3 sunColor; uniform float turn; uniform float gain; uniform vec3 tint; uniform vec3 haze; uniform float mist;
void main() {
  vec3 d = normalize(dir);
  float u = atan(d.z, d.x) / 6.2831853 + 0.5 + turn;
  float v = acos(clamp(max(d.y, 0.004), -1.0, 1.0)) / 3.14159265;
  vec3 c = pow(texture2DLodEXT(sky, vec2(u, 1.0 - v), 0.0).rgb, vec3(2.2)) * 9.0 * gain * tint;
  float a = max(dot(d, sun), 0.0);
  c += sunColor * (smoothstep(0.99992, 0.99997, a) * 60.0 + pow(a, 900.0) * 2.0 + pow(a, 60.0) * 0.16);
  c = mix(c, haze, mist * exp(-max(d.y, 0.0) * 2.2));
  gl_FragColor = vec4(c, 1.0);
}`

/** Distance haze whose colour is read from the sky's own horizon, so far terrain melts into it in every direction. */
const AIR: SurfaceCode = {
  uniforms: { u_air: 'vec4', u_beam: 'vec4', u_aim: 'vec4' },
  textures: ['t_horizon'],
  flags: ['LAMPS'],
  final: `
// Low beam of the car that is shown: bright close to the dark-light edge, wide near the car, little above the edge.

#ifdef LAMPS
vec3 air_lit = WORLD - u_beam.xyz;
float air_ld = max(length(air_lit), 0.01);
vec3 air_lv = air_lit / air_ld;
float air_fwd = dot(air_lv.xz, u_aim.xy);
float air_side = dot(air_lv.xz, vec2(u_aim.y, -u_aim.x)) / max(air_fwd, 0.05);
float air_up = air_lv.y - u_aim.z * max(air_fwd, 0.0);
float air_wide = mix(2.2, 11.0, smoothstep(4.0, 45.0, air_ld));
float air_low2 = smoothstep(0.012, -0.012, air_up - max(air_side, 0.0) * 0.05);
float air_beam = smoothstep(0.02, 0.3, air_fwd) * (exp(-air_side * air_side * air_wide) * (0.05 + 0.95 * air_low2)) / (1.0 + air_ld * air_ld / 2200.0);
float air_face = 0.3 + 0.7 * max(dot(normalW, -air_lv), 0.0);
finalColor = vec4(finalColor.rgb + surfaceAlbedo * vec3(1.0, 0.93, 0.82) * (air_beam * air_face * u_beam.w), finalColor.a);
#endif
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
  private readonly beam = [0, 0, 0, 0, 0, 1, 0, 0]
  /** Called after the light has changed. */
  readonly relit: (() => void)[] = []
  private turnLight = 0
  /** Everyone drives with lights on. */
  dark = false
  private readonly airs = new Set<Surface>()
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

  /** Lamps of the shown car, in map coordinates. `power` 0 switches them off. */
  lamps(x: number, y: number, z: number, yaw: number, pitch: number, power: number) {
    this.beam.splice(0, 8, x - this.origin.x, y, z - this.origin.z, power, Math.sin(yaw), Math.cos(yaw), Math.sin(pitch) - 0.004, 0)
  }

  /** Changes light and weather; can be called at any time. */
  async light(name: SkyName, weather: Weather = 'clear') {
    const turnLight = ++this.turnLight
    // Rain and fog need clouds; at night the same clouds are only faintly lit.
    const sky = weather === 'clear' ? name : 'overcast'
    const { scene } = this, base = '/textures/sky_' + sky, spec: SkySpec = { ...SKIES[sky] }
    let mist = 0
    if (name === 'night' && weather !== 'clear') Object.assign(spec, { gain: 0.075, power: 2, exposure: 0.48, tint: [0.55, 0.72, 1] })
    const late = name === 'evening' || name === 'sunset' ? 0.72 : 1
    if (weather === 'rain') { spec.density = 0.0009; spec.exposure *= 0.86 * late; spec.power *= 0.35; mist = 0.35 }
    if (weather === 'fog') { spec.density = 0.0085; spec.exposure *= 0.92 * late; spec.power *= 0.25; mist = 0.98 }
    const el = spec.elevation * Math.PI / 180, az = spec.azimuth * Math.PI / 180
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    // Turn the panorama so that its sun lies in the wanted compass direction.
    const theta = Math.atan2(this.sunDir.z, this.sunDir.x)
    const turn = spec.u - (theta / (2 * Math.PI) + 0.5)
    const [image, env] = await Promise.all([
      createImageBitmap(await (await fetch(base + '.jpg')).blob()),
      new Promise<HDRCubeTexture>((done, fail) => {
        const t: HDRCubeTexture = new HDRCubeTexture(base + '.hdr', scene, 128, false, true, false, true, () => done(t), m => fail(new Error(m)))
      }),
    ])
    if (turnLight !== this.turnLight) { env.dispose(); image.close(); return }
    this.sky = name
    Object.assign(this.air, { density: spec.density, turn, gain: spec.gain })
    env.rotationY = -turn * 2 * Math.PI
    scene.environmentTexture?.dispose()
    scene.environmentTexture = env
    scene.environmentIntensity = spec.ambient * spec.gain

    // Average the strip just above the horizon into a one-dimensional lookup.
    const canvas = new OffscreenCanvas(HORIZON, 1), g = canvas.getContext('2d', { willReadFrequently: true })!
    g.drawImage(image, 0, image.height * 0.468, image.width, image.height * 0.028, 0, 0, HORIZON, 1)
    const strip = g.getImageData(0, 0, HORIZON, 1).data
    if (spec.tint) for (let i = 0; i < strip.length; i++) if (i % 4 < 3) strip[i] = strip[i] * spec.tint[i % 4] ** (1 / 2.2)
    const smooth = new Uint8Array(HORIZON * 4), mean = [0, 0, 0, 0]
    for (let i = 0; i < strip.length; i++) mean[i % 4] += strip[i] / HORIZON
    for (let i = 0; i < HORIZON; i++) for (let c = 0; c < 4; c++) {
      let sum = 0
      for (let j = -3; j <= 3; j++) sum += strip[((i + j + HORIZON) % HORIZON) * 4 + c]
      smooth[i * 4 + c] = (sum / 7 * (1 - mist) + mean[c] * mist)
    }
    if (this.horizon) this.horizon.update(smooth)
    else {
      this.horizon = RawTexture.CreateRGBATexture(smooth, HORIZON, 1, scene, false, false, Texture.BILINEAR_SAMPLINGMODE)
      this.horizon.wrapU = Texture.WRAP_ADDRESSMODE
    }
    const haze = mean.slice(0, 3).map(c => (c / 255) ** 2.2 * 9 * spec.gain)
    this.haze = Math.max(...haze)
    this.buildSky(base + '.jpg', spec, turn, haze, mist)
    this.buildSun(spec)
    this.buildPost(spec)
    this.dark = name === 'night' || name === 'sunset' || weather !== 'clear'
    for (const air of this.airs) air.setFlag('LAMPS', this.dark)
    for (const f of this.relit) f()
  }

  /** Brightness of the sky just above the horizon. */
  haze = 1
  private skyTexture?: Texture
  private buildSky(url: string, spec: SkySpec, turn: number, haze: number[], mist: number) {
    const { scene } = this
    if (!this.dome) {
      this.dome = CreateSphere('sky', { segments: 24, diameter: 2, sideOrientation: 1 }, scene)
      this.dome.infiniteDistance = false
      this.dome.alwaysSelectAsActiveMesh = true
      this.dome.isPickable = false
      this.domeMaterial = new ShaderMaterial('sky', scene, 'sky', {
        attributes: ['position'], uniforms: ['viewProjection', 'eye', 'sun', 'sunColor', 'turn', 'gain', 'tint', 'haze', 'mist'], samplers: ['sky'], shaderLanguage: this.engine.isWebGPU ? 1 : 0,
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
    old.setTexture('sky', texture); this.skyTexture?.dispose(); this.skyTexture = texture
    old.setVector3('sun', this.sunDir)
    old.setVector3('eye', Vector3.Zero())
    const glow = spec.disk * spec.power / 13
    old.setVector3('sunColor', new Vector3(spec.sun[0] * glow, spec.sun[1] * glow, spec.sun[2] * glow))
    old.setFloat('turn', turn)
    old.setFloat('gain', spec.gain); old.setVector3('tint', new Vector3(...spec.tint ?? [1, 1, 1]))
    old.setVector3('haze', new Vector3(haze[0], haze[1], haze[2])); old.setFloat('mist', mist)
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
      g.filteringQuality = [ShadowGenerator.QUALITY_LOW, ShadowGenerator.QUALITY_MEDIUM, ShadowGenerator.QUALITY_HIGH][q.soft]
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
      p.bloomEnabled = true; p.bloomKernel = 72; p.bloomScale = 0.5
      p.depthOfFieldBlurLevel = [DepthOfFieldEffectBlurLevel.Low, DepthOfFieldEffectBlurLevel.Low, DepthOfFieldEffectBlurLevel.Medium, DepthOfFieldEffectBlurLevel.High][this.spec.focus]
      p.imageProcessing.colorCurves = new ColorCurves(); p.imageProcessing.colorCurvesEnabled = true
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
    this.pipeline.bloomThreshold = spec.bloom[0]; this.pipeline.bloomWeight = spec.bloom[1]
    const c = this.pipeline.imageProcessing.colorCurves!, [dark, darkness, bright, brightness, colour] = spec.grade
    c.shadowsHue = dark; c.shadowsDensity = darkness; c.highlightsHue = bright; c.highlightsDensity = brightness; c.globalSaturation = colour
  }

  /**
   * Blurs what lies before and behind `distance` metres, as a camera with an open lens does; 0 switches it off.
   * It draws the depth of the whole scene once more, so it is kept for moments when a car is shown and not raced.
   */
  focus(distance: number, stop = 1.2) {
    const p = this.pipeline, on = distance > 0 && this.spec.focus > 0
    if (!p) return
    if (on) { const f = p.depthOfField; f.focalLength = 50; f.fStop = stop; f.focusDistance = distance * 1000 }
    if (p.depthOfFieldEnabled !== on) { p.depthOfFieldEnabled = on; if (!on) this.scene.disableDepthRenderer(this.camera) }
  }

  /** Gives a material distance haze and the shared environment. */
  addAir(material: Material) {
    if (!(material instanceof PBRMaterial) || material.pluginManager?.getPlugin('air')) return
    const air = new Surface(material, 'air', AIR, { t_horizon: this.horizon }, ub => {
      ub.updateFloat4('u_air', this.air.density, 30, this.air.turn, this.air.gain)
      const b = this.beam
      ub.updateFloat4('u_beam', b[0], b[1], b[2], b[3]); ub.updateFloat4('u_aim', b[4], b[5], b[6], b[7])
    })
    air.setFlag('LAMPS', this.dark); this.airs.add(air); material.onDisposeObservable.add(() => { this.airs.delete(air) })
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
