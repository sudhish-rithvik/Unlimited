import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh'
import type { Mesh } from '@babylonjs/core/Meshes/mesh'
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { clamp, smoothstep } from '../shared/math.ts'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'

/** Water drops scattered over cells of size 1: place inside the drop (xy), its rim (z) and how much of it is there (w). */
const DROPS = `
vec4 drops(vec2 p, float share, float time) {
  vec2 cell = floor(p);
  float pick = hash21(cell + vec2(17.0, 5.0));
  vec2 mid = vec2(0.5) + (vec2(hash21(cell), hash21(cell + vec2(9.0, 31.0))) - 0.5) * 0.5;
  float age = fract(time * 0.12 + hash21(cell + vec2(23.0, 47.0)));
  float size = (0.12 + 0.2 * hash21(cell + vec2(3.0, 71.0))) * smoothstep(0.0, 0.25, age) * (1.0 - 0.6 * smoothstep(0.8, 1.0, age)) + 0.001;
  vec2 off = (fract(p) - mid) / size;
  off = off * vec2(1.0, 0.85) + (vnoise(p * 3.0) - 0.5) * 0.35;
  float far = length(off);
  float there = (1.0 - smoothstep(0.85, 1.0, far)) * step(pick, share);
  return vec4(off, far, there);
}
`

/** Crumpled panels: faceted light, chipped paint and scratches where `a_harm` says the panel was hit. */
const PANEL: SurfaceCode = {
  keep: true,
  attributes: { a_harm: 'float' }, varyings: { v_harm: 'float', v_place: 'vec3' }, world: 'v_harm = a_harm; v_place = positionUpdated;\n',
  functions: NOISE,
  surface: `
vec3 we_n = normalize(cross(dFdx(WORLD), dFdy(WORLD)));
float we_s = sign(dot(we_n, normalW));
float we_h = clamp(v_harm, 0.0, 1.0);
// Tiny metal flakes under the lacquer glitter when seen from close by.
float we_far = distance(WORLD, EYE);
float we_near = 1.0 - smoothstep(3.0, 7.0, we_far);
if (we_near > 0.0) {
  vec3 we_f = floor(v_place * 700.0);
  vec3 we_q = vec3(hash21(we_f.xy + we_f.z * 1.7), hash21(we_f.yz + we_f.x * 2.3), hash21(we_f.zx + we_f.y * 3.1)) - 0.5;
  normalW = normalize(normalW + we_q * 0.09 * we_near);
}
normalW = normalize(mix(normalW, we_n * we_s, smoothstep(0.12, 0.7, we_h) * 0.75));
float we_t = v_place.y + vnoise(v_place.xz * 1.7) * 0.22;
float we_y = vnoise(vec2((v_place.z + v_place.x) * 3.5, we_t * 260.0)) * (0.55 + 0.45 * vnoise(vec2((v_place.z + v_place.x) * 5.0, v_place.y * 6.0)));
float we_c = vnoise(vec2((v_place.z - v_place.x) * 34.0, v_place.y * 34.0)) * 0.65 + vnoise(vec2((v_place.z + v_place.x) * 90.0, v_place.y * 90.0)) * 0.35;
float we_w = max(smoothstep(1.08 - we_h * 0.5, 1.12 - we_h * 0.44, we_y + we_h * 0.12), smoothstep(0.98 - we_h * 0.42, 1.03 - we_h * 0.4, we_c + we_h * 0.1)) * smoothstep(0.03, 0.2, we_h);
g_worn = we_w;
g_rough = 0.55;
g_metal = 0.5;
surfaceAlbedo = mix(surfaceAlbedo * (1.0 - we_h * 0.35), mix(vec3(0.03), vec3(0.17), we_c), we_w);
`,
}
const LAMP: SurfaceCode = {
  attributes: { a_harm: 'float' }, varyings: { v_harm: 'float' }, world: 'v_harm = a_harm;\n',
  final: 'finalColor = vec4(finalColor.rgb * (1.0 - smoothstep(0.25, 0.5, v_harm) * 0.93), finalColor.a);\n',
}
/**
 * Window glass. What shows through is dimmed by the way light takes inside the tinted pane, so windows seen at a flat angle
 * are darker and greener, while the mirror image on top comes from the material. In rain, drops cling to the pane and turn
 * the scene behind them upside down. After a hit, rays and rings spread from its point.
 */
const GLASS: SurfaceCode = {
  keep: true,
  attributes: { a_harm: 'float' }, uniforms: { u_crack: 'vec4', u_pane: 'vec4', u_drop: 'vec4' }, varyings: { v_harm: 'float', v_place: 'vec3', v_turn: 'vec3' }, world: 'v_harm = a_harm; v_place = positionUpdated; v_turn = normalUpdated;\n',
  globals: { g_drop: 'vec4' },
  functions: NOISE + DROPS,
  surface: `
vec3 pa_v = normalize(EYE - WORLD);
float pa_c = abs(dot(pa_v, normalW));
float pa_way = 1.0 / sqrt(1.0 - (1.0 - pa_c * pa_c) / 2.31);
vec3 pa_t = pow(vec3(0.86, 0.95, 0.9), vec3(pa_way * u_pane.x));
alpha = 1.0 - dot(pa_t, vec3(0.3333)) * u_pane.y;
surfaceAlbedo = vec3(0.004, 0.009, 0.007);
g_drop = vec4(0.0);
if (u_drop.x > 0.01) {
  float pa_side = step(0.75, abs(v_turn.x));
  vec2 pa_p = mix(vec2(v_place.x, v_place.z), vec2(v_place.z, v_place.y), pa_side);
  g_drop = drops(pa_p * 34.0, u_drop.x * 0.6, u_drop.y);
  vec4 pa_big = drops(pa_p * 15.0 + vec2(3.7, 1.3), u_drop.x * 0.34, u_drop.y);
  g_drop = mix(g_drop, pa_big, step(g_drop.w, pa_big.w));
}
alpha = max(alpha, g_drop.w * u_drop.z);
vec2 cr_p = v_place.xz - u_crack.xy;
float cr_r = length(cr_p);
float cr_a = ATAN2(cr_p.y, cr_p.x) * 3.5 + vnoise(cr_p * 5.0) * 0.8;
float cr_i = floor(cr_a);
float cr_k = abs(fract(cr_a) - 0.3 - hash21(vec2(cr_i, 3.0)) * 0.4) * cr_r / 3.5;
float cr_l = u_crack.z * (0.35 + hash21(vec2(cr_i, 7.0)) * 0.9);
float cr_ray = (1.0 - smoothstep(0.0015, 0.005, cr_k)) * (1.0 - smoothstep(cr_l * 0.8, cr_l + 0.01, cr_r));
float cr_q = cr_r * 9.0 + hash21(vec2(cr_i, 11.0)) * 0.7;
float cr_ring = (1.0 - smoothstep(0.02, 0.06, abs(fract(cr_q) - 0.5))) * (1.0 - smoothstep(u_crack.z * 0.25, u_crack.z * 0.5, cr_r)) * step(0.45, hash21(vec2(cr_i, floor(cr_q))));
float cr_c = max(cr_ray, cr_ring) * step(0.01, u_crack.z);
surfaceAlbedo = mix(surfaceAlbedo, vec3(0.75), cr_c);
alpha = max(alpha, cr_c * 0.6);
g_worn = cr_c;
g_rough = 0.6;
g_metal = 0.0;
`,
  final: `
vec3 pa_up = u_pane.z * mix(vec3(0.05, 0.055, 0.05), vec3(1.0), smoothstep(-0.5, 0.7, -g_drop.y));
finalColor = vec4(mix(finalColor.rgb, pa_up, g_drop.w * 0.8 * min(1.0, 0.2 + u_pane.z * 2.0)), finalColor.a);
`,
}

/** Shared by all windows: brightness of the sky seen through drops, and how many drops there are (0 to 1). */
export const sheen = { light: 1, rain: 0 }

type Part = { mesh: Mesh; to: Matrix; back: Matrix; rest: Float32Array; at: Float32Array; harm: Float32Array; plate: boolean }
/** Space taken by a number plate, in the car's frame. */
type Plate = { x: [number, number]; y: [number, number]; z: [number, number] }
const wave = (x: number, y: number, z: number) => Math.sin(x * 17 + z * 9) * Math.sin(y * 21 + x * 5) * 0.6 + Math.sin(z * 31 - y * 13) * Math.sin(x * 27) * 0.4

/** Bends the car's panels where they are hit and keeps the marks until the car is repaired. */
export class Wear {
  private readonly parts: Part[] = []
  private readonly half: { x: number; z: number }
  private readonly plates: Plate[] = []
  private readonly crack = { x: 0, z: 0, size: 0 }
  /** Tint and clearness of the windows; from the seats they are almost clear. */
  readonly pane = { tint: 2.2, clear: 0.72, inside: false }
  private touched = false
  private static readonly dressed = new WeakSet<PBRMaterial>()

  /** `root` must still stand unrotated at its starting pose, so that parts can be placed in the car's own frame. */
  constructor(root: TransformNode, meshes: AbstractMesh[], length: number, width: number) {
    this.half = { x: width / 2, z: length / 2 }
    const inverse = root.computeWorldMatrix(true).clone().invert()
    for (const m of meshes) {
      const mesh = m as Mesh, source = mesh.getVerticesData('position')
      if (!source) continue
      mesh.makeGeometryUnique()
      const rest = new Float32Array(source), harm = new Float32Array(rest.length / 3), to = mesh.computeWorldMatrix(true).multiply(inverse)
      mesh.setVerticesData('position', new Float32Array(rest), true); mesh.setVerticesData('a_harm', harm, true, 1)
      this.parts.push({ mesh, to, back: Matrix.Invert(to), rest, at: new Float32Array(rest), harm, plate: /^(Plate|Blue|Gap)$/.test(mesh.material?.name ?? '') })
      const material = mesh.material
      if (material?.name === 'Plate') for (const end of [-1, 1]) {
        const box: Plate = { x: [9, -9], y: [9, -9], z: [9, -9] }, o = new Vector3()
        for (let i = 0; i < rest.length; i += 3) {
          Vector3.TransformCoordinatesFromFloatsToRef(rest[i], rest[i + 1], rest[i + 2], to, o)
          if (o.z * end > 0) for (const k of ['x', 'y', 'z'] as const) { box[k][0] = Math.min(box[k][0], o[k] - 0.012); box[k][1] = Math.max(box[k][1], o[k] + 0.012) }
        }
        if (box.x[0] < box.x[1]) this.plates.push(box)
      }
      if (!(material instanceof PBRMaterial) || Wear.dressed.has(material)) continue
      Wear.dressed.add(material)
      if (material.name === 'Glass') new Surface(material, 'cracked', GLASS, {}, ub => {
        const g = this.pane
        ub.updateFloat4('u_crack', this.crack.x, this.crack.z, this.crack.size, 0); ub.updateFloat4('u_pane', g.inside ? 0.5 : g.tint, g.inside ? 0.985 : g.clear, sheen.light, 0); ub.updateFloat4('u_drop', sheen.rain, performance.now() / 1000 % 1000, (g.inside ? 0.55 : 0.9) * (0.25 + 0.75 * Math.min(1, sheen.light * 2)), 0)
      })
      else if (/light$/.test(material.name)) new Surface(material, 'lamp', LAMP)
      else if (/^Paint/.test(material.name)) new Surface(material, 'panel', PANEL)
    }
  }

  /** `x` right and `z` forward of the car's centre; `strength` is the speed lost in the hit, in m/s. */
  hit(x: number, z: number, strength: number) {
    const { half } = this, end = Math.abs(z) / half.z > Math.abs(x) / half.x, deep = clamp(strength / 17, 0, 1) ** 0.8 * (end ? 0.42 : 0.2)
    const px = clamp(x, -half.x, half.x), pz = clamp(z, -half.z, half.z), py = 0.55
    const ix = end ? -px / half.x * 0.25 : -Math.sign(px), iz = end ? -Math.sign(pz) : 0
    const wide = 0.4 + deep * 2.2, mark = clamp(0.22 + strength / 9, 0, 1), limit = end ? 0.5 : 0.24, q = new Vector3(), o = new Vector3()
    this.touched = true
    /** How much a point of the bodywork gives way: share of the full dent, way inwards and way up. */
    const bend = (x: number, y: number, z: number) => {
      // An end-on hit reaches across the whole nose or tail; a side hit stays local.
      const far = Math.hypot((x - px) * (end ? 0.6 : 1), (y - py) * 0.75, z - pz) / wide
      if (far >= 1) return
      const fall = 1 - smoothstep(0, 1, far)
      return { fall, push: deep * fall * (0.85 + wave(x, y, z) * 0.5), buckle: wave(z, x, y) * deep * fall * 0.16 }
    }
    // A number plate stays in one piece and rests on the highest points of the dent below it.
    const plates = this.plates.map(({ x, y, z }) => {
      let push = Infinity, fall = 0
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 4; j++) { const b = bend(x[0] + (x[1] - x[0]) * i / 12, y[0] + (y[1] - y[0]) * j / 4, (z[0] + z[1]) / 2); push = Math.min(push, b?.push ?? 0); fall = Math.max(fall, b?.fall ?? 0) }
      return { x, y, z, moved: { fall, push, buckle: 0 } }
    })
    for (const p of this.parts) {
      let changed = false
      for (let i = 0; i < p.harm.length; i++) {
        Vector3.TransformCoordinatesFromFloatsToRef(p.rest[i * 3], p.rest[i * 3 + 1], p.rest[i * 3 + 2], p.to, o)
        const plate = p.plate ? plates.find(k => o.x > k.x[0] && o.x < k.x[1] && o.y > k.y[0] && o.y < k.y[1] && o.z > k.z[0] && o.z < k.z[1]) : undefined
        const b = plate ? plate.moved.fall ? plate.moved : undefined : bend(o.x, o.y, o.z)
        if (!b) continue
        Vector3.TransformCoordinatesFromFloatsToRef(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2], p.to, q)
        q.x += ix * b.push; q.z += iz * b.push; q.y += b.buckle
        const moved = Vector3.Distance(q, o)
        if (moved > limit) q.subtractInPlace(o).scaleInPlace(limit / moved).addInPlace(o)
        p.harm[i] = Math.min(1, p.harm[i] + mark * b.fall)
        Vector3.TransformCoordinatesToRef(q, p.back, q)
        p.at[i * 3] = q.x; p.at[i * 3 + 1] = q.y; p.at[i * 3 + 2] = q.z
        changed = true
      }
      if (changed) { p.mesh.updateVerticesData('position', p.at); p.mesh.updateVerticesData('a_harm', p.harm) }
    }
    if (strength > 7 && z > 0) {
      if (!this.crack.size) { this.crack.x = -px * 0.5; this.crack.z = 0.95 }
      this.crack.size = Math.max(this.crack.size, clamp(strength / 14, 0.4, 1.3))
    }
  }

  repair() {
    if (!this.touched) return
    this.touched = false; this.crack.size = 0
    for (const p of this.parts) { p.at.set(p.rest); p.harm.fill(0); p.mesh.updateVerticesData('position', p.at); p.mesh.updateVerticesData('a_harm', p.harm) }
  }
}
