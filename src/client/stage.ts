import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine'
import { Engine } from '@babylonjs/core/Engines/engine'
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine'
import { Scene } from '@babylonjs/core/scene'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color'
import { Matrix, Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector'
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
import { SphericalPolynomial } from '@babylonjs/core/Maths/sphericalPolynomial'
import { CYCLE, lightAt, type Light, type Shown, type Weather } from '../shared/weather.ts'
import { lerp } from '../shared/math.ts'
import type { Road } from '../shared/road.ts'
import { Surface, type SurfaceCode } from './shader.ts'

export type Quality = 'low' | 'medium' | 'high' | 'ultra'
export type QualitySpec = {
  scale: number; msaa: number; clearWindows: boolean; shadowSize: number; cascades: number; shadowRange: number; ssao: boolean
  /** Depth of field around a car that is shown: 0 off, 1 to 3 finer. */
  focus: number
  /** Softness of shadow edges, 0 to 2. Edges that widen with distance cost 28 ms a frame here, so they are not used. */
  soft: number
  view: number; trees: number; treeDensity: number; nearTrees: number; grass: number; traffic: number; anisotropy: number
}
export const QUALITY: Record<Quality, QualitySpec> = {
  low: { scale: 0.7, msaa: 1, clearWindows: false, shadowSize: 1024, cascades: 2, shadowRange: 110, ssao: false, focus: 0, soft: 0, view: 5000, trees: 520, treeDensity: 0.5, nearTrees: 45, grass: 0, traffic: 7, anisotropy: 2 },
  medium: { scale: 0.85, msaa: 1, clearWindows: true, shadowSize: 1536, cascades: 3, shadowRange: 170, ssao: false, focus: 1, soft: 1, view: 6500, trees: 760, treeDensity: 0.75, nearTrees: 60, grass: 22, traffic: 10, anisotropy: 4 },
  high: { scale: 1, msaa: 4, clearWindows: true, shadowSize: 2048, cascades: 3, shadowRange: 240, ssao: false, focus: 2, soft: 2, view: 8000, trees: 1000, treeDensity: 1, nearTrees: 90, grass: 40, traffic: 13, anisotropy: 8 },
  ultra: { scale: 1, msaa: 4, clearWindows: true, shadowSize: 2048, cascades: 4, shadowRange: 380, ssao: true, focus: 3, soft: 2, view: 9000, trees: 1400, treeDensity: 1.15, nearTrees: 130, grass: 60, traffic: 16, anisotropy: 16 },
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
export const SKIES: Record<Shown, SkySpec> = {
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
varying dir: vec3f; var skySampler: sampler; var sky: texture_2d<f32>; var nextSampler: sampler; var next: texture_2d<f32>;
uniform sun: vec3f; uniform sunColor: vec3f; uniform turn: vec2f; uniform tint: vec3f; uniform tint2: vec3f; uniform blend: f32; uniform haze: vec3f; uniform mist: f32;
@fragment fn main(input: FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.dir);
  let u = atan2(d.z, d.x) / 6.2831853 + 0.5;
  let v = acos(clamp(max(d.y, 0.004), -1.0, 1.0)) / 3.14159265;
  let t = textureSampleLevel(sky, skySampler, vec2f(u + uniforms.turn.x, 1.0 - v), 0.0).rgb;
  let t2 = textureSampleLevel(next, nextSampler, vec2f(u + uniforms.turn.y, 1.0 - v), 0.0).rgb;
  var c = mix(pow(t, vec3f(2.2)) * uniforms.tint, pow(t2, vec3f(2.2)) * uniforms.tint2, uniforms.blend) * 9.0;
  let a = max(dot(d, uniforms.sun), 0.0);
  c += uniforms.sunColor * (smoothstep(0.99992, 0.99997, a) * 60.0 + pow(a, 900.0) * 2.0 + pow(a, 60.0) * 0.16);
  c = mix(c, uniforms.haze, uniforms.mist * exp(-max(d.y, 0.0) * 2.2));
  fragmentOutputs.color = vec4f(c, 1.0);
}`
ShaderStore.ShadersStore.skyVertexShader = `
attribute vec3 position; uniform mat4 viewProjection; uniform vec3 eye; varying vec3 dir;
void main() { dir = position; gl_Position = viewProjection * vec4(position * 9000.0 + eye, 1.0); }`
ShaderStore.ShadersStore.skyFragmentShader = `precision highp float;
varying vec3 dir; uniform sampler2D sky; uniform sampler2D next; uniform vec3 sun; uniform vec3 sunColor; uniform vec2 turn; uniform float blend; uniform vec3 tint; uniform vec3 tint2; uniform vec3 haze; uniform float mist;
void main() {
  vec3 d = normalize(dir);
  float u = atan(d.z, d.x) / 6.2831853 + 0.5;
  float v = acos(clamp(max(d.y, 0.004), -1.0, 1.0)) / 3.14159265;
  vec3 a1 = pow(texture2DLodEXT(sky, vec2(u + turn.x, 1.0 - v), 0.0).rgb, vec3(2.2)) * tint;
  vec3 a2 = pow(texture2DLodEXT(next, vec2(u + turn.y, 1.0 - v), 0.0).rgb, vec3(2.2)) * tint2;
  vec3 c = mix(a1, a2, blend) * 9.0;
  float a = max(dot(d, sun), 0.0);
  c += sunColor * (smoothstep(0.99992, 0.99997, a) * 60.0 + pow(a, 900.0) * 2.0 + pow(a, 60.0) * 0.16);
  c = mix(c, haze, mist * exp(-max(d.y, 0.0) * 2.2));
  gl_FragColor = vec4(c, 1.0);
}`

/** Distance haze whose colour is read from the sky's own horizon, so far terrain melts into it in every direction. */
const AIR: SurfaceCode = {
  uniforms: { u_air: 'vec4', u_beam: 'vec4', u_aim: 'vec4', u_tunA: 'vec4', u_tunB: 'vec4', u_tunC: 'vec4', u_tunD: 'float' },
  textures: ['t_horizon'],
  flags: ['LAMPS', 'TUNNEL'],
  final: `
float air_open = 1.0;
#ifdef TUNNEL
// Under a roof only its lamps and what falls in through the portals give light. The road's bend is a cubic curve.
vec2 tun_p = WORLD.xz - u_tunA.xy;
float tun_t = dot(tun_p, u_tunA.zw) / u_tunB.x;
float tun_side = dot(tun_p, vec2(u_tunA.w, -u_tunA.z));
float tun_d = tun_side - tun_t * (u_tunB.y + tun_t * (u_tunB.z + tun_t * u_tunB.w));
float tun_lean = (u_tunB.y + tun_t * (2.0 * u_tunB.z + tun_t * 3.0 * u_tunB.w)) / u_tunB.x;
// Walls and portals stand square to the road and not to the straight line between the portals.
tun_t = tun_t + tun_d * tun_lean / (1.0 + tun_lean * tun_lean) / u_tunB.x;
tun_d = (tun_side - tun_t * (u_tunB.y + tun_t * (u_tunB.z + tun_t * u_tunB.w))) / sqrt(1.0 + tun_lean * tun_lean);
float tun_up = WORLD.y - (u_tunC.x + tun_t * (u_tunC.y + tun_t * u_tunC.z));
float tun_end = min(tun_t, 1.0 - tun_t) * u_tunB.x;
float tun_in = step(0.0, tun_end) * step(abs(tun_d), u_tunD) * step(tun_up, 6.1);
air_open = mix(1.0, 0.03 + 0.97 * exp(-max(tun_end, 0.0) / 11.0), tun_in);
float tun_face = 0.62 + 0.38 * normalW.y;
float tun_lamp = 0.62 + 0.38 * cos(tun_t * u_tunB.x * 0.6283185);
finalColor = vec4(mix(finalEmissive, finalColor.rgb, air_open) + surfaceAlbedo * vec3(1.0, 0.84, 0.62) * (tun_in * tun_face * tun_lamp * u_tunC.w), finalColor.a);
#endif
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
air_fog = air_fog * air_open;
vec3 air_color = pow(air_tint, vec3(2.2)) * 9.0 * u_air.w;
finalColor = vec4(mix(finalColor.rgb, air_color, air_fog), finalColor.a);
`,
}

type Asset = { env: HDRCubeTexture; texture: Texture; strip: Uint8ClampedArray; poly: SphericalPolynomial }
type Look = { name: Shown; spec: SkySpec; turn: number; sun: Vector3; asset: Asset; ring: Float32Array; haze: number[]; mist: number; ambient: number }

/**
 * Light from all around for a mixture of two skies. The skies are turned differently, so half-way only the part that is
 * the same in every compass direction is left; the change of the mirrored sky then does not show on matt surfaces.
 */
function blendPoly(a: Look, b: Look, m: number, ambient: number) {
  const out = new SphericalPolynomial(), main = m < 0.5 ? a : b, own = Math.abs(1 - 2 * m)
  for (const [look, share] of [[a, 1 - m], [b, m]] as const) {
    const p = look.asset.poly, k = share * look.ambient / ambient, flat = p.xx.add(p.zz).scaleInPlace(0.5)
    out.y.addInPlace(p.y.scale(k)); out.yy.addInPlace(p.yy.scale(k)); out.xx.addInPlace(flat.scale(k)); out.zz.addInPlace(flat.scale(k))
  }
  const p = main.asset.poly, k = own * main.ambient / ambient, half = p.xx.subtract(p.zz).scaleInPlace(0.5 * k)
  out.xx.addInPlace(half); out.zz.subtractInPlace(half)
  for (const key of ['x', 'z', 'xy', 'yz', 'zx'] as const) out[key].addInPlace(p[key].scale(k))
  return out
}

export class Stage {
  readonly engine: AbstractEngine
  readonly scene: Scene
  readonly camera: FreeCamera
  /** Everything placed in map coordinates hangs below this node, which moves so that numbers near the camera stay small. */
  readonly world: TransformNode
  readonly origin = { x: 0, z: 0 }
  readonly spec: QualitySpec
  /** The light that is shown; while it changes, the stronger of the two. */
  sky: Shown = 'evening'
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
    const turnLight = ++this.turnLight, names = name === 'cycle' ? [...new Set(CYCLE.map(c => c[0]))] : [name]
    const looks = await Promise.all(names.map(n => this.look(n, weather)))
    if (turnLight !== this.turnLight) return
    this.weather = weather; this.looks = new Map(looks.map(l => [l.name, l])); this.cycling = name === 'cycle'
    // Lamp code is compiled now and not in the middle of the drive when it gets dark.
    for (const air of this.airs) air.setFlag('LAMPS', this.cycling || this.isDark(name as Shown))
    this.shown = ''
    if (this.cycling) this.drift(this.driftAt); else this.show(looks[0], looks[0], 0)
    // Skies that are no longer used make room.
    const kept = new Set(looks.map(l => l.asset))
    for (const [key, asset] of this.assets) void asset.then(a => { if (!kept.has(a) && turnLight === this.turnLight) { this.assets.delete(key); a.env.dispose(); a.texture.dispose() } }, () => { this.assets.delete(key) })
  }

  /** Moves the changing light to a time on the race clock, in seconds. */
  drift(seconds: number) {
    this.driftAt = seconds
    if (!this.cycling) return
    const { from, to, mix } = lightAt(seconds), key = `${from} ${to} ${Math.round(mix * 400)}`
    if (key === this.shown) return
    this.shown = key; this.show(this.looks.get(from)!, this.looks.get(to)!, mix)
  }
  private driftAt = 0
  private shown = ''
  private cycling = false
  private weather: Weather = 'clear'
  private looks = new Map<Shown, Look>()
  private readonly assets = new Map<string, Promise<Asset>>()
  private isDark(name: Shown) { return name === 'night' || name === 'sunset' || this.weather !== 'clear' }

  private asset(sky: string) {
    let asset = this.assets.get(sky)
    if (!asset) {
      const { scene } = this, base = '/textures/sky_' + sky
      this.assets.set(sky, asset = Promise.all([
        fetch(base + '.jpg').then(r => r.blob()).then(createImageBitmap),
        new Promise<HDRCubeTexture>((done, fail) => {
          const t: HDRCubeTexture = new HDRCubeTexture(base + '.hdr', scene, 128, false, true, false, true, () => done(t), m => fail(new Error(m)))
        }),
        new Promise<Texture>((done, fail) => { const t: Texture = new Texture(base + '.jpg', scene, true, true, Texture.BILINEAR_SAMPLINGMODE, () => done(t), m => fail(new Error(m))) }),
      ]).then(([image, env, texture]) => {
        texture.wrapU = Texture.WRAP_ADDRESSMODE; texture.wrapV = Texture.CLAMP_ADDRESSMODE
        // Average the strip just above the horizon into a one-dimensional lookup.
        const canvas = new OffscreenCanvas(HORIZON, 1), g = canvas.getContext('2d', { willReadFrequently: true })!
        g.drawImage(image, 0, image.height * 0.468, image.width, image.height * 0.028, 0, 0, HORIZON, 1); image.close()
        return { env, texture, strip: g.getImageData(0, 0, HORIZON, 1).data, poly: env.sphericalPolynomial! }
      }))
    }
    return asset
  }

  /** Everything that belongs to one light in one weather. */
  private async look(name: Shown, weather: Weather): Promise<Look> {
    // Rain and fog need clouds; at night the same clouds are only faintly lit.
    const sky = weather === 'clear' ? name : 'overcast', spec: SkySpec = { ...SKIES[sky] }
    let mist = 0
    if (name === 'night' && weather !== 'clear') Object.assign(spec, { gain: 0.075, power: 2, exposure: 0.48, tint: [0.55, 0.72, 1] })
    const late = name === 'evening' || name === 'sunset' ? 0.72 : 1
    if (weather === 'rain') { spec.density = 0.0009; spec.exposure *= 0.86 * late; spec.power *= 0.35; mist = 0.35 }
    if (weather === 'fog') { spec.density = 0.0085; spec.exposure *= 0.92 * late; spec.power *= 0.25; mist = 0.98 }
    const el = spec.elevation * Math.PI / 180, az = spec.azimuth * Math.PI / 180
    const sun = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    // Turn the panorama so that its sun lies in the wanted compass direction.
    const turn = spec.u - (Math.atan2(sun.z, sun.x) / (2 * Math.PI) + 0.5)
    const asset = await this.asset(sky), tint = spec.tint ?? [1, 1, 1], mean = [0, 0, 0], ring = new Float32Array(HORIZON * 3)
    const at = (i: number, c: number) => asset.strip[(i % HORIZON + HORIZON) % HORIZON * 4 + c] * tint[c] ** (1 / 2.2)
    for (let i = 0; i < HORIZON; i++) for (let c = 0; c < 3; c++) mean[c] += at(i, c) / HORIZON
    // Stored as light by compass direction, so that two skies can be mixed.
    for (let i = 0; i < HORIZON; i++) for (let c = 0; c < 3; c++) {
      const u = i + turn * HORIZON, k = Math.floor(u), f = u - k
      let sum = 0
      for (let j = -3; j <= 3; j++) sum += lerp(at(k + j, c), at(k + j + 1, c), f)
      ring[i * 3 + c] = ((sum / 7 * (1 - mist) + mean[c] * mist) / 255) ** 2.2 * spec.gain
    }
    return { name, spec, turn, sun, asset, ring, haze: mean.map(c => (c / 255) ** 2.2 * 9 * spec.gain), mist, ambient: spec.ambient * spec.gain }
  }

  /** Shows a mixture of two lights. Half-way the sun is dimmed, as by a passing cloud, and moves to its new place. */
  private show(a: Look, b: Look, m: number) {
    const { scene } = this, main = m < 0.5 ? a : b, x = a.spec, y = b.spec, bright = a === b ? 1 : Math.abs(1 - 2 * m)
    const spec: SkySpec = {
      ...main.spec, power: main.spec.power * main.spec.gain * bright, exposure: lerp(x.exposure, y.exposure, m), contrast: lerp(x.contrast, y.contrast, m),
      density: x.density * (y.density / x.density) ** m, grade: x.grade.map((v, i) => lerp(v, y.grade[i], m)) as SkySpec['grade'], bloom: x.bloom.map((v, i) => lerp(v, y.bloom[i], m)) as SkySpec['bloom'],
    }
    this.sunDir.copyFrom(main.sun)
    const top = Math.max(x.gain, y.gain), rim = new Uint8Array(HORIZON * 4)
    for (let i = 0; i < HORIZON; i++) { for (let c = 0; c < 3; c++) rim[i * 4 + c] = Math.min(255, 255 * (lerp(a.ring[i * 3 + c], b.ring[i * 3 + c], m) / top) ** (1 / 2.2)); rim[i * 4 + 3] = 255 }
    if (this.horizon) this.horizon.update(rim)
    else {
      this.horizon = RawTexture.CreateRGBATexture(rim, HORIZON, 1, scene, false, false, Texture.BILINEAR_SAMPLINGMODE)
      this.horizon.wrapU = Texture.WRAP_ADDRESSMODE
    }
    Object.assign(this.air, { density: spec.density, turn: 0, gain: top })
    const { env } = main.asset, ambient = lerp(a.ambient, b.ambient, m)
    env.rotationY = -main.turn * 2 * Math.PI
    env.sphericalPolynomial = a === b ? main.asset.poly : blendPoly(a, b, m, ambient)
    if (scene.environmentTexture !== env) scene.environmentTexture = env
    scene.environmentIntensity = ambient
    const haze = a.haze.map((v, i) => lerp(v, b.haze[i], m))
    this.haze = Math.max(...haze)
    this.buildSky(a, b, m, spec, haze)
    this.buildSun(spec)
    this.buildPost(spec)
    const changed = this.sky !== main.name || this.dark !== this.isDark(main.name)
    this.sky = main.name; this.dark = this.isDark(main.name)
    if (changed || a === b) for (const f of this.relit) f()
  }

  /** Brightness of the sky just above the horizon. */
  haze = 1
  private buildSky(a: Look, b: Look, m: number, spec: SkySpec, haze: number[]) {
    const { scene } = this
    if (!this.dome) {
      this.dome = CreateSphere('sky', { segments: 24, diameter: 2, sideOrientation: 1 }, scene)
      this.dome.infiniteDistance = false
      this.dome.alwaysSelectAsActiveMesh = true
      this.dome.isPickable = false
      this.domeMaterial = new ShaderMaterial('sky', scene, 'sky', {
        attributes: ['position'], uniforms: ['viewProjection', 'eye', 'sun', 'sunColor', 'turn', 'blend', 'tint', 'tint2', 'haze', 'mist'], samplers: ['sky', 'next'], shaderLanguage: this.engine.isWebGPU ? 1 : 0,
      })
      this.domeMaterial.backFaceCulling = false
      this.domeMaterial.disableDepthWrite = true
      this.dome.material = this.domeMaterial
      this.dome.renderingGroupId = 0
      this.dome.alphaIndex = -1
      this.domeMaterial.onBindObservable.add(() => this.domeMaterial.getEffect()?.setVector3('eye', this.camera.globalPosition))
    }
    const old = this.domeMaterial
    old.setTexture('sky', a.asset.texture); old.setTexture('next', b.asset.texture)
    old.setVector3('sun', this.sunDir)
    old.setVector3('eye', Vector3.Zero())
    const glow = spec.disk * spec.power / (13 * spec.gain)
    old.setVector3('sunColor', new Vector3(spec.sun[0] * glow, spec.sun[1] * glow, spec.sun[2] * glow))
    const tint = (l: Look) => new Vector3(...l.spec.tint ?? [1, 1, 1]).scaleInPlace(l.spec.gain)
    old.setVector2('turn', new Vector2(a.turn, b.turn)); old.setFloat('blend', m)
    old.setVector3('tint', tint(a)); old.setVector3('tint2', tint(b))
    old.setVector3('haze', new Vector3(haze[0], haze[1], haze[2])); old.setFloat('mist', lerp(a.mist, b.mist, m))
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
      g.getShadowMap()!.getCustomRenderList = (zone, list, n) => this.castersIn(zone, list as AbstractMesh[] | null, n)
      this.camera.maxZ = 12000
    }
    this.sun.direction = this.sunDir.scale(-1)
    this.sun.diffuse = new Color3(...spec.sun); this.sun.specular = this.sun.diffuse
    this.sun.intensity = spec.power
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
      const t = this.roof
      ub.updateFloat4('u_tunA', t[0] - this.origin.x, t[1] - this.origin.z, t[2], t[3]); ub.updateFloat4('u_tunB', t[4], t[5], t[6], t[7]); ub.updateFloat4('u_tunC', t[8], t[9], t[10], this.dark && this.sky === 'night' ? 1.7 : 3.4); ub.updateFloat('u_tunD', t[11])
    })
    air.setFlag('LAMPS', this.cycling || this.dark); air.setFlag('TUNNEL', this.roofed); this.airs.add(air); material.onDisposeObservable.add(() => { this.airs.delete(air) })
  }

  material(name: string) {
    const m = new PBRMaterial(name, this.scene)
    m.metallic = 0; m.roughness = 1
    this.addAir(m)
    return m
  }

  private readonly seenFrom = new Vector3(Infinity, 0, 0)
  private seenAt = -1
  private steady = false
  /**
   * The shadow casters that reach into one distance zone; the engine itself would draw all of them into every zone.
   * It asks before it moves the zones, so they are those of the last picture, and a jump of the camera switches this off for once.
   */
  private castersIn(zone: number, list: AbstractMesh[] | null, n: number) {
    if (!list) return null
    const frame = this.scene.getFrameId(), eye = this.camera.position
    if (frame !== this.seenAt) { this.steady = Vector3.Distance(eye, this.seenFrom) < 12; this.seenFrom.copyFrom(eye); this.seenAt = frame }
    const m = this.steady ? this.shadows.getCascadeTransformMatrix(zone)?.m : undefined
    if (!m) return null
    const wide = Math.hypot(m[0], m[4], m[8]), high = Math.hypot(m[1], m[5], m[9]), out: AbstractMesh[] = []
    for (let i = 0; i < n; i++) {
      const mesh = list[i]
      if (!mesh.alwaysSelectAsActiveMesh) {
        const { centerWorld: c, radiusWorld } = mesh.getBoundingInfo().boundingSphere, radius = radiusWorld + 14
        if (Math.abs(c.x * m[0] + c.y * m[4] + c.z * m[8] + m[12]) > 1 + radius * wide || Math.abs(c.x * m[1] + c.y * m[5] + c.z * m[9] + m[13]) > 1 + radius * high) continue
      }
      out.push(mesh)
    }
    return out
  }

  cast(mesh: AbstractMesh) { this.shadows.addShadowCaster(mesh, false) }

  /** Set before materials are made on roads that have tunnels. */
  roofed = false
  private roof = [0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0]
  private roofOf?: [number, number]
  /** Tells the surfaces where the nearest tunnel is, as a curve through both portals. */
  tunnel(road: Road, s: number) {
    const all = road.data.tunnels
    if (!all?.length) return
    const near = all.reduce((a, b) => Math.abs((b[0] + b[1]) / 2 - s) < Math.abs((a[0] + a[1]) / 2 - s) ? b : a)
    if (near === this.roofOf) return
    this.roofOf = near
    const [a, b] = near, f = { ...road.frame(a) }, g = { ...road.frame(b) }, l = Math.hypot(g.x - f.x, g.z - f.z), x = (g.x - f.x) / l, z = (g.z - f.z) / l
    // Sideways distance from the chord at a third and two thirds, and height in the middle, fix the curves.
    const at = (k: number) => { let s = a + (b - a) * k, q = road.frame(s); for (let i = 0; i < 4; i++) { s += k * l - ((q.x - f.x) * x + (q.z - f.z) * z); q = road.frame(s) } return { d: (q.x - f.x) * z - (q.z - f.z) * x, y: q.y } }
    const curve = (k: number) => { const p = at(k).d, q = at(1 - k).d, u = p / (k * (1 - k)), v = q / (k * (1 - k)), c = (v - u) / (1 - 2 * k), base = u - c * k; return [base, c - base, -c] }
    // Of a few curves the one that stays closest to the road.
    const error = (c: number[]) => Math.max(...[0.05, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.95].map(t => Math.abs(at(t).d - t * (c[0] + t * (c[1] + t * c[2])))))
    const [c1, c2, c3] = [0.12, 0.16, 0.2, 0.24, 0.28, 0.33].map(curve).sort((p, q) => error(p) - error(q))[0], m = at(0.5), rise = g.y - f.y, h = 4 * (m.y - f.y) - rise
    let wide = 0
    for (let s = a; s <= b; s += 10) wide = Math.max(wide, road.edge(road.lanes(s)))
    this.roof = [f.x, f.z, x, z, l, c1, c2, c3, f.y, h, rise - h, wide + 2.2]
  }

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
