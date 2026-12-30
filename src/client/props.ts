import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'
import type { Stage } from './stage.ts'

export type V3 = [number, number, number]
/** Colour and finish: 0 painted, 1 galvanised steel, 2 concrete, 3 reflector. */
export type Paint = [number, number, number, number]
export const STEEL: Paint = [0.46, 0.48, 0.49, 1], WHITE: Paint = [0.74, 0.74, 0.72, 0], BLACK: Paint = [0.02, 0.02, 0.022, 0]
export const CONCRETE: Paint = [0.75, 0.75, 0.73, 2], ASPHALT: Paint = [0.09, 0.09, 0.095, 0], REFLECTOR: Paint = [0.9, 0.9, 0.9, 3]

const CODE: SurfaceCode = {
  attributes: { a_paint: 'vec4' },
  varyings: { v_paint: 'vec4', v_place: 'vec4' },
  uniforms: { u_props: 'vec4' },
  textures: ['t_concreteC', 't_concreteN'],
  functions: NOISE,
  world: 'v_paint = a_paint; v_place = vec4(worldPos.x + u_props.x, worldPos.y, worldPos.z + u_props.y, distance(worldPos.xyz, EYE));\n',
  surface: `
vec3 pr_p = v_place.xyz;
vec3 pr_w = abs(normalW);
float pr_top = step(0.7, pr_w.y);
float pr_h = mix(pr_p.y, pr_p.z, pr_top);
vec2 pr_uv = vec2(mix(pr_p.x, pr_p.z, step(pr_w.z, pr_w.x) * (1.0 - pr_top)), pr_h) / 4.0;
vec3 pr_c = pow(TEX(t_concreteC, pr_uv).rgb, vec3(2.2));
vec3 pr_n = TEX(t_concreteN, pr_uv).rgb;
float pr_steel = 1.0 - step(0.5, abs(v_paint.w - 1.0));
float pr_conc = 1.0 - step(0.5, abs(v_paint.w - 2.0));
float pr_refl = step(2.5, v_paint.w);
float pr_dirt = vnoise(pr_p.xz * 1.7 + pr_p.y * 3.0) * 0.6 + vnoise(pr_p.xz * 9.0 + pr_p.y * 11.0) * 0.4;
float pr_streak = vnoise(vec2((pr_p.x + pr_p.z) * 6.0, pr_p.y * 0.7));
vec3 pr_a = v_paint.rgb * (0.86 + 0.2 * pr_dirt);
pr_a = mix(pr_a, v_paint.rgb * pr_c * 3.1 * (0.72 + 0.4 * pr_streak), pr_conc);
pr_a = mix(pr_a, v_paint.rgb * (0.78 + 0.3 * pr_dirt), pr_steel);
surfaceAlbedo = pr_a;
g_metal = pr_steel * 0.75;
g_rough = mix(mix(0.55, 0.42 + 0.22 * pr_dirt, pr_steel), 0.9, pr_conc);
g_rough = mix(g_rough, 0.15, pr_refl);
normalW = normalize(normalW + (vec3(pr_n.r, pr_n.g, pr_n.r) * 2.0 - 1.0) * 0.35 * pr_conc);
`,
}

export function propsMaterial(stage: Stage): PBRMaterial {
  const m = stage.material('props')
  m.backFaceCulling = false; m.twoSidedLighting = true
  new Surface(m, 'props', CODE, { t_concreteC: stage.texture('concrete_c.jpg'), t_concreteN: stage.texture('concrete_n.jpg') },
    ub => ub.updateFloat4('u_props', stage.origin.x, stage.origin.z, 0, 0))
  return m
}

/** Collects simple shapes into one mesh so that a stretch of roadside costs a single draw call. */
export class Builder {
  readonly pos: number[] = []
  readonly nor: number[] = []
  readonly paint: number[] = []
  readonly idx: number[] = []
  readonly x: number; readonly y: number; readonly z: number
  constructor(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z }

  quad(a: V3, b: V3, c: V3, d: V3, paint: Paint) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
    const s = this.pos.length / 3
    for (const p of [a, b, c, d]) { this.pos.push(p[0] - this.x, p[1] - this.y, p[2] - this.z); this.nor.push(nx, ny, nz); this.paint.push(...paint) }
    this.idx.push(s, s + 2, s + 1, s, s + 3, s + 2)
  }

  /** Box from a base centre, half sizes and a heading. `taper` shrinks the top; `lean` moves it. */
  box(x: number, y: number, z: number, hx: number, h: number, hz: number, yaw: number, paint: Paint, taper = 1) {
    const s = Math.sin(yaw), c = Math.cos(yaw)
    const p = (a: number, b: number, up: number, k: number): V3 => [x + (c * a * hx + s * b * hz) * k, y + up, z + (-s * a * hx + c * b * hz) * k]
    const lo = [p(-1, -1, 0, 1), p(1, -1, 0, 1), p(1, 1, 0, 1), p(-1, 1, 0, 1)], hi = [p(-1, -1, h, taper), p(1, -1, h, taper), p(1, 1, h, taper), p(-1, 1, h, taper)]
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(lo[j], lo[i], hi[i], hi[j], paint) }
    this.quad(hi[3], hi[2], hi[1], hi[0], paint)
    this.quad(lo[0], lo[1], lo[2], lo[3], paint)
  }

  /** Smooth surface through rows of points, such as a guardrail beam. */
  sweep(rows: V3[][], paint: Paint, smooth = true) {
    if (rows.length < 2) return
    const n = rows[0].length
    if (!smooth) { for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n - 1; i++) this.quad(rows[r][i], rows[r + 1][i], rows[r + 1][i + 1], rows[r][i + 1], paint); return }
    const start = this.pos.length / 3
    for (let r = 0; r < rows.length; r++) for (let i = 0; i < n; i++) {
      const p = rows[r][i], a = rows[Math.max(0, r - 1)][i], b = rows[Math.min(rows.length - 1, r + 1)][i], c = rows[r][Math.max(0, i - 1)], d = rows[r][Math.min(n - 1, i + 1)]
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1
      this.pos.push(p[0] - this.x, p[1] - this.y, p[2] - this.z); this.nor.push(nx / l, ny / l, nz / l); this.paint.push(...paint)
    }
    for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n - 1; i++) {
      const a = start + r * n + i
      this.idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n)
    }
  }

  mesh(stage: Stage, material: PBRMaterial, name: string) {
    if (!this.idx.length) return undefined
    const mesh = new Mesh(name, stage.scene), data = new VertexData()
    data.positions = this.pos; data.normals = this.nor; data.indices = this.idx
    data.applyToMesh(mesh)
    mesh.setVerticesData('a_paint', new Float32Array(this.paint), false, 4)
    mesh.parent = stage.world; mesh.position.set(this.x, this.y, this.z)
    mesh.material = material; mesh.receiveShadows = true; mesh.isPickable = false
    return mesh
  }
}
