import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase'
import type { Material } from '@babylonjs/core/Materials/material'
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines'
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture'
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer'

type Type = 'float' | 'vec2' | 'vec3' | 'vec4'
const SIZE = { float: 1, vec2: 2, vec3: 3, vec4: 4 }
const WGSL = { float: 'f32', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f' }

/**
 * Surface code is written once in a small GLSL subset and turned into WGSL for WebGPU, so no shader
 * translator has to be downloaded at run time. Names carry their role: `u_` uniform, `v_` varying,
 * `a_` attribute, `g_` value shared between functions, `t_` texture read with TEX(name, uv).
 * Names must not start with `gl_`, which GLSL reserves. Not supported: conditional expressions, writes to swizzles, and changing a function's parameters.
 */
export type SurfaceCode = {
  attributes?: Record<string, Type>
  uniforms?: Record<string, Type>
  varyings?: Record<string, Type>
  globals?: Record<string, Type>
  textures?: string[]
  /** Names that `#ifdef` can test, see `setFlag`. */
  flags?: string[]
  /** Keep the material's own metal and roughness, and mix in `g_metal` and `g_rough` by `g_worn`. */
  keep?: boolean
  functions?: string
  /** Changes `positionUpdated` before the world transform. */
  position?: string
  /** Changes `worldPos`. */
  world?: string
  vertexEnd?: string
  /** Changes `surfaceAlbedo`, `normalW`, `g_rough`, `g_metal` and `g_ao`. */
  surface?: string
  /** Changes `finalColor` (linear light). */
  final?: string
}

export function toWgsl(code: string, stage: 'vertex' | 'fragment') {
  return code
    .replace(/^\s*(float|vec[234])\s+(\w+)\(([^)]*)\)\s*\{/gm, (_, type: Type, name, args: string) =>
      `fn ${name}(${args.split(',').filter(a => a.trim()).map(a => { const [t, n] = a.trim().split(/\s+/); return `${n}: ${WGSL[t as Type]}` }).join(', ')}) -> ${WGSL[type]} {`)
    .replace(/\b(float|vec[234])\s+(\w+)\s*=/g, (_, type: Type, name) => `var ${name}: ${WGSL[type]} =`)
    .replace(/\b(vec[234])\(/g, '$1f(')
    .replace(/\bfloat\(/g, 'f32(')
    .replace(/\bTEX\((\w+),/g, 'textureSample($1, $1Sampler,')
    .replace(/\bTEXBIAS\((\w+),/g, 'textureSampleBias($1, $1Sampler,')
    .replace(/\bATAN2\(/g, 'atan2(')
    .replace(/\bEYE\b/g, 'scene.vEyePosition.xyz')
    .replace(/\bWORLD\b/g, stage === 'fragment' ? 'fragmentInputs.vPositionW' : 'worldPos.xyz')
    .replace(/\bPIXEL\b/g, 'fragmentInputs.position.xy')
    .replace(/\bu_(\w+)/g, 'uniforms.u_$1')
    .replace(/\bv_(\w+)/g, stage === 'fragment' ? 'fragmentInputs.v_$1' : 'vertexOutputs.v_$1')
    .replace(/\ba_(\w+)/g, 'vertexInputs.a_$1')
    .replace(/\bdFdx\b/g, 'dpdx').replace(/\bdFdy\b/g, 'dpdy')
}
export const toGlsl = (code: string, stage: 'vertex' | 'fragment') => code
  .replace(/\bTEX(BIAS)?\(/g, 'texture2D(').replace(/\bATAN2\(/g, 'atan(').replace(/\bEYE\b/g, 'vEyePosition.xyz')
  .replace(/\bWORLD\b/g, stage === 'fragment' ? 'vPositionW' : 'worldPos.xyz').replace(/\bPIXEL\b/g, 'gl_FragCoord.xy')

const entries = (r?: Record<string, Type>) => Object.entries(r ?? {}) as [string, Type][]

export class Surface extends MaterialPluginBase {
  private readonly code: SurfaceCode
  private readonly bind: (ub: UniformBuffer) => void
  private readonly textures: Record<string, BaseTexture>
  private readonly key: string
  private flags: Record<string, boolean> = {}

  constructor(material: Material, name: string, code: SurfaceCode, textures: Record<string, BaseTexture> = {}, bind: (ub: UniformBuffer) => void = () => {}) {
    super(material, name, 200, { [`S_${name}`]: false, ...Object.fromEntries((code.flags ?? []).map(f => [f, false])) }, false)
    this.code = code; this.textures = textures; this.bind = bind; this.key = `S_${name}`
    this._pluginManager._addPlugin(this)
    this._enable(true)
  }

  override isCompatible() { return true }
  override getClassName() { return this.key }
  override prepareDefines(defines: MaterialDefines) { (defines as unknown as Record<string, boolean>)[this.key] = true; Object.assign(defines, this.flags) }
  /** Switches a part of the code inside `#ifdef` on or off. The shader is compiled again. */
  setFlag(name: string, on: boolean) { if (!!this.flags[name] !== on) { this.flags[name] = on; this.markAllDefinesAsDirty() } }
  override isReadyForSubMesh() { return Object.values(this.textures).every(t => t.isReady()) }
  override getSamplers(samplers: string[]) { samplers.push(...this.code.textures ?? []) }
  override getAttributes(attributes: string[]) { attributes.push(...Object.keys(this.code.attributes ?? {})) }
  override getUniforms() {
    const list = entries(this.code.uniforms)
    const plain = list.map(([n, t]) => `uniform ${t} ${n};`).join('\n')
    return { ubo: list.map(([name, type]) => ({ name, size: SIZE[type], type })), vertex: plain, fragment: plain }
  }
  override bindForSubMesh(ub: UniformBuffer) {
    this.bind(ub)
    for (const name in this.textures) ub.setTexture(name, this.textures[name])
  }

  override getCustomCode(shaderType: string, language = 0): Record<string, string> | null {
    const c = this.code, wgsl = language === 1, stage = shaderType as 'vertex' | 'fragment'
    if (stage !== 'vertex' && stage !== 'fragment') return null
    const tr = (code = '') => wgsl ? toWgsl(code, stage) : toGlsl(code, stage)
    const varyings = entries(c.varyings).map(([n, t]) => wgsl ? `varying ${n}: ${WGSL[t]};` : `varying ${t} ${n};`).join('\n')
    if (stage === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: entries(c.attributes).map(([n, t]) => wgsl ? `attribute ${n}: ${WGSL[t]};` : `attribute ${t} ${n};`).join('\n') + '\n' + varyings,
      CUSTOM_VERTEX_UPDATE_POSITION: tr(c.position),
      CUSTOM_VERTEX_UPDATE_WORLDPOS: tr(c.world) + '\n',
      CUSTOM_VERTEX_MAIN_END: tr(c.vertexEnd),
    }
    const globals: [string, Type][] = c.surface ? [['g_rough', 'float'], ['g_metal', 'float'], ['g_ao', 'float'], ...(c.keep ? [['g_worn', 'float'] as [string, Type]] : []), ...entries(c.globals)] : entries(c.globals)
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: varyings + '\n'
        + (c.textures ?? []).map(n => wgsl ? `var ${n}Sampler: sampler;\nvar ${n}: texture_2d<f32>;` : `uniform sampler2D ${n};`).join('\n') + '\n'
        + globals.map(([n, t]) => wgsl ? `var<private> ${n}: ${WGSL[t]};` : `${t} ${n};`).join('\n') + '\n' + tr(c.functions),
      ...c.surface ? {
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: `g_rough = 1.0; g_metal = 0.0; g_ao = 1.0;${c.keep ? ' g_worn = 0.0;' : ''}\n${tr(c.surface)}`,
        CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: c.keep ? 'metallicRoughness.r = mix(metallicRoughness.r, g_metal, g_worn); metallicRoughness.g = mix(metallicRoughness.g, g_rough, g_worn);' : 'metallicRoughness.r = g_metal; metallicRoughness.g = g_rough;',
        CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: 'finalIrradiance = finalIrradiance * g_ao; finalRadianceScaled = finalRadianceScaled * g_ao;',
      } : {},
      ...c.final ? { CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: tr(c.final) } : {},
    }
  }
}

/** Shared by several surfaces. */
export const NOISE = `
float hash21(vec2 p) { vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031); vec3 r = q + dot(q, q.yzx + 33.33); return fract((r.x + r.y) * r.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
`
