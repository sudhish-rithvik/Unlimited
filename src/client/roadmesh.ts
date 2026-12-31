import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { INNER, Road, SLIP_HALF, type Frame } from '../shared/road.ts'
import type { Terrain } from '../shared/terrain.ts'
import { coverWeights, weather, type Ground } from './ground.ts'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'
import type { Stage } from './stage.ts'

/** Chunks hold a whole number of 18 m dash periods, so the paint lines up across joints. */
export const CHUNK = 198
const STEP = 6
export const STRIP = 15

const CODE: SurfaceCode = {
  // d: signed offset from the axis; s: distance in the chunk; lanes; index of the chunk.
  attributes: { a_road: 'vec4', a_along: 'vec4' },
  varyings: { v_road: 'vec4', v_along: 'vec4', v_far: 'float' },
  uniforms: { u_road: 'vec4' },
  textures: ['t_asphaltC', 't_asphaltN'],
  functions: `${NOISE}
float band(float x, float lo, float hi, float w) { return clamp((min(x + w * 0.5, hi) - max(x - w * 0.5, lo)) / w, 0.0, 1.0); }
`,
  vertexEnd: `
v_road = a_road; v_along = a_along; v_far = distance(vPosition, EYE);
`,
  surface: `
float rd_d = abs(v_road.x);
float rd_s = v_road.y;
float rd_q = rd_d - 2.75;
float rd_w = v_road.z * 3.75;
float rd_side = step(0.0, v_road.x);
float rd_seed = v_road.w + rd_side * 57.0;
float rd_fq = max(fwidth(rd_q), 0.0005);
float rd_fs = max(fwidth(rd_s), 0.0005);
float rd_near = 1.0 - smoothstep(25.0, 140.0, v_far);
vec2 rd_uv = vec2(v_road.x, rd_s);
vec3 rd_a = pow(TEX(t_asphaltC, rd_uv / 3.0).rgb, vec3(2.2));
vec3 rd_b = pow(TEX(t_asphaltC, rd_uv.yx / 11.0 + 0.37).rgb, vec3(2.2));
vec3 rd_c = pow(TEX(t_asphaltC, rd_uv / 33.0 + 0.11).rgb, vec3(2.2));
vec3 rd_n = TEX(t_asphaltN, rd_uv / 3.0).rgb;
float rd_grain = dot(rd_a, vec3(0.3333));
float rd_tone = dot(rd_b, vec3(0.3333)) * 0.5 + dot(rd_c, vec3(0.3333)) * 0.5;
vec3 rd_col = vec3(0.118, 0.118, 0.12) * (0.42 + 2.9 * mix(rd_tone, rd_grain, 0.35 + 0.35 * rd_near));

// Resurfaced stretches differ slightly in tone from lane to lane.
float rd_lane = clamp(floor(rd_q / 3.75), 0.0, 4.0);
float rd_in = step(0.0, rd_q) * step(rd_q, rd_w);
float rd_shoulder = step(rd_w, rd_q);
float rd_block = floor((rd_s + hash21(vec2(rd_lane, rd_seed)) * 198.0) / 66.0);
rd_col = rd_col * (0.9 + 0.2 * hash21(vec2(rd_block + rd_lane * 7.0, rd_seed)));
rd_col = rd_col * mix(vec3(1.0), vec3(1.16, 1.14, 1.1), rd_shoulder);

// Wheel tracks are polished and slightly darker; oil collects between them.
float rd_x = (fract(rd_q / 3.75) - 0.5) * 3.75;
float rd_wave = (vnoise(vec2(rd_s / 9.0, rd_lane + rd_seed)) - 0.5) * 0.24;
float rd_t = (abs(rd_x + rd_wave) - 0.82) / 0.3;
float rd_track = exp(-rd_t * rd_t) * rd_in;
float rd_o = (rd_x + rd_wave) / 0.33;
float rd_oil = exp(-rd_o * rd_o) * rd_in;
float rd_wear = 0.6 + 0.8 * vnoise(vec2(rd_s / 23.0, rd_lane * 3.0 + rd_seed));
rd_col = rd_col * (1.0 - 0.2 * rd_track * rd_wear - 0.13 * rd_oil * rd_wear);

// Repairs: rectangular patches with a bitumen edge.
float rd_cell = floor(rd_s / 18.0);
float rd_pick = hash21(vec2(rd_cell + rd_seed * 13.0, rd_lane + 3.0));
float rd_ph = 2.5 + 9.0 * hash21(vec2(rd_cell, rd_seed + 7.0));
float rd_py = fract(rd_s / 18.0) * 18.0 - 2.0;
float rd_has = step(0.955, rd_pick) * rd_in;
float rd_patch = band(rd_x, -1.55, 1.5, rd_fq) * band(rd_py, 0.0, rd_ph, rd_fs) * rd_has;
float rd_inner = band(rd_x, -1.5, 1.45, rd_fq) * band(rd_py, 0.05, rd_ph - 0.05, rd_fs) * rd_has;
rd_col = mix(rd_col, rd_col * 0.68, rd_patch);
float rd_tar = (rd_patch - rd_inner) * 0.7;

// Longitudinal joints between paved strips and a few sealed cracks.
float rd_joint = band(abs(fract((rd_q - 0.16) / 3.75 + 0.5) - 0.5) * 3.75, -0.012, 0.014, rd_fq) * step(0.0, rd_q) * step(rd_q, rd_w + 0.6);
rd_tar = max(rd_tar, rd_joint * 0.55);
float rd_crack = vnoise(vec2(rd_s * 0.9, rd_seed)) * 0.5 + vnoise(vec2(rd_s * 3.1, rd_seed + 4.0)) * 0.16;
float rd_cp = step(0.95, hash21(vec2(rd_cell * 1.3 + rd_seed, rd_lane + 11.0)));
rd_tar = max(rd_tar, band(rd_x - (rd_crack - 0.33) * 2.6, -0.011, 0.011, rd_fq) * rd_cp * 0.6 * rd_in);
rd_col = mix(rd_col, vec3(0.018), rd_tar);

// Dirt gathers at both edges.
float rd_edge = max(smoothstep(-0.25, -1.05, rd_q), smoothstep(rd_w + 1.6, rd_w + 3.1, rd_q) * (1.0 - step(0.5, v_along.z)));
rd_col = mix(rd_col, vec3(0.17, 0.15, 0.115) * (0.6 + 2.0 * rd_grain), rd_edge * (0.25 + 0.5 * vnoise(vec2(rd_s / 2.3, rd_d * 2.0))));

// Paint: 0.30 m edge lines and 0.15 m lane lines, 6 m long with 12 m gaps.
// Beside an exit road the outer line is broken.
float rd_gap = mix(band(fract(rd_s / 9.0) * 9.0, 0.0, 6.0, rd_fs), 0.6667, smoothstep(4.0, 9.0, rd_fs));
float rd_paint = band(rd_q, -0.32, -0.02, rd_fq) + band(rd_q, rd_w, rd_w + 0.3, rd_fq) * mix(1.0, rd_gap, step(0.5, v_along.z));
float rd_k = floor(rd_q / 3.75 + 0.5);
float rd_dash = band(rd_q - rd_k * 3.75, -0.075, 0.075, rd_fq) * step(0.5, rd_k) * step(rd_k * 3.75, rd_w - 1.6);
float rd_period = fract(rd_s / 18.0) * 18.0;
float rd_on = mix(band(rd_period, 6.0, 12.0, rd_fs), 0.3333, smoothstep(8.0, 18.0, rd_fs));
rd_paint = clamp(rd_paint + rd_dash * rd_on, 0.0, 1.0);
float rd_chip = mix(1.0, smoothstep(0.02, 0.13, rd_grain + 0.05), 0.55 * rd_near) * (0.84 + 0.16 * rd_tone * 5.0);
rd_paint = rd_paint * clamp(rd_chip, 0.0, 1.0);
rd_col = mix(rd_col, vec3(0.62, 0.62, 0.6), rd_paint * 0.93);

// Water darkens the surface and stands in the wheel tracks.
float rd_wet = u_road.x;
float rd_pool = smoothstep(0.35, 0.8, vnoise(vec2(rd_d * 0.8, rd_s / 7.0)) * 0.6 + rd_track * 0.5) * rd_wet;
rd_col = rd_col * mix(1.0, 0.42, rd_wet * (1.0 - rd_paint * 0.7));

vec2 rd_b2 = (rd_n.rg * 2.0 - 1.0) * (0.85 * rd_near + 0.12) * (1.0 - rd_paint * 0.5) * (1.0 - rd_pool);
vec3 rd_tan = vec3(v_along.x, 0.0, v_along.y);
vec3 rd_right = vec3(v_along.y, 0.0, -v_along.x);
normalW = normalize(normalW + rd_right * rd_b2.x + rd_tan * rd_b2.y);
surfaceAlbedo = rd_col;
float rd_r = mix(0.93, 0.78, rd_track * 0.7) - rd_tar * 0.25;
rd_r = mix(rd_r, 0.6, rd_paint);
g_rough = mix(rd_r, mix(0.42, 0.06, rd_pool), rd_wet);
`,
}
const code = { ...CODE, vertexEnd: undefined, world: 'v_road = a_road; v_along = a_along; v_far = distance(worldPos.xyz, EYE);\n' }

export class RoadMesh {
  readonly material: PBRMaterial
  private readonly chunks = new Map<number, Mesh[]>()
  private readonly stage: Stage
  private readonly road: Road
  private readonly terrain: Terrain
  private readonly ground: Ground

  constructor(stage: Stage, terrain: Terrain, ground: Ground) {
    this.stage = stage; this.terrain = terrain; this.road = terrain.road; this.ground = ground
    const m = this.material = stage.material('asphalt')
    m.metallicF0Factor = 0.8
    new Surface(m, 'road', code, { t_asphaltC: stage.texture('asphalt_c.jpg', { aniso: 16 }), t_asphaltN: stage.texture('asphalt_n.jpg', { aniso: 16 }) },
      ub => ub.updateFloat4('u_road', weather.wet, 0, 0, 0))
  }

  /** Keeps the chunks around a position. Returns true while more are waiting to be built. */
  update(s: number, budget: number) {
    const first = Math.max(-2, Math.floor((s - 1400) / CHUNK)), last = Math.min(Math.ceil(this.road.length / CHUNK) + 1, Math.floor((s + this.stage.spec.view * 0.8) / CHUNK))
    for (const [i, meshes] of this.chunks) if (i < first - 1 || i > last + 1) { for (const m of meshes) m.dispose(); this.chunks.delete(i) }
    const centre = Math.floor(s / CHUNK)
    for (let r = 0; r <= last - first; r++) for (const i of r ? [centre + r, centre - r] : [centre]) {
      if (i < first || i > last || this.chunks.has(i)) continue
      if (budget-- <= 0) return true
      this.chunks.set(i, this.build(i))
    }
    return false
  }

  private build(index: number) {
    const { road, terrain, stage } = this, s0 = index * CHUNK, rows = CHUNK / STEP + 1
    const base = road.frame(s0 + CHUNK / 2), bx = base.x, by = base.y, bz = base.z
    const frames: Frame[] = []
    for (let r = 0; r < rows; r++) frames.push(road.frame(s0 + r * STEP, {} as Frame))

    // Pavement: four strips per carriageway, plus a short vertical lip at the outer edge.
    const pos: number[] = [], roadAt: number[] = [], along: number[] = [], idx: number[] = []
    for (const side of [1, -1]) {
      const start = pos.length / 3, cols = 5
      for (const [r, f] of frames.entries()) {
        const edge = road.edge(f.lanes)
        for (let c = 0; c < cols; c++) {
          const d = side * [1.5, INNER, (INNER + edge) / 2, edge, edge + 0.02][c]
          const y = f.y + Road.crossfall(f.bank, d) - (c === 4 ? 0.3 : 0)
          pos.push(f.x + f.tz * d - bx, y - by, f.z - f.tx * d - bz)
          roadAt.push(d, r * STEP, f.lanes, ((index % 97) + 97) % 97)
          along.push(f.tx, f.tz, road.slip(s0 + r * STEP, side) === undefined ? 0 : 1, 0)
        }
      }
      grid(idx, start, rows, cols, side > 0)
    }
    // Exit roads are painted as a motorway of one lane. The part that lies on the pavement is left out.
    for (const slip of road.slips) if (slip.from < s0 + CHUNK && slip.to > s0) {
      const a = Math.max(slip.from, s0), b = Math.min(slip.to, s0 + CHUNK), n = Math.max(1, Math.round((b - a) / 5)), start = pos.length / 3, { side } = slip
      for (let r = 0; r <= n; r++) {
        const s = a + (b - a) * r / n, f = road.frame(s), edge = road.edge(f.lanes), c = road.slip(s, side) ?? -SLIP_HALF, y = f.y + Road.crossfall(f.bank, side * edge)
        const right = Math.max(c + SLIP_HALF, 0), left = Math.min(right, Math.max(c - SLIP_HALF, 0))
        for (const [out, drop] of [[left, left > 0.01 ? 0.3 : 0], [left, 0], [(left + right) / 2, 0], [right, 0], [right + 0.02, 0.3]]) {
          const d = side * (edge + out)
          pos.push(f.x + f.tz * d - bx, y - drop - by, f.z - f.tx * d - bz)
          roadAt.push(side * (INNER + 1.875 + out - c), s - s0, 1, (((index % 97) + 97) % 97) + 0.4); along.push(f.tx, f.tz, 0, 0)
        }
      }
      grid(idx, start, n + 1, 5, side > 0)
    }
    const pavement = this.mesh('road', pos, idx, this.material, bx, by, bz)
    pavement.setVerticesData('a_road', new Float32Array(roadAt), false, 4)
    pavement.setVerticesData('a_along', new Float32Array(along), false, 4)

    // Central reserve and both verges use the ground surface.
    const gp: number[] = [], gi: number[] = [], cover: number[] = [], w = new Float32Array(4)
    for (const side of [1, -1]) {
      const outs = [-0.05, 0.4, 1.2, 3, 4.5, 6.5, 9, 12, STRIP], start = gp.length / 3
      for (const f of frames) {
        const edge = road.edge(f.lanes), s = s0 + frames.indexOf(f) * STEP
        for (const out of outs) {
          const d = side * (edge + out), x = f.x + f.tz * d, z = f.z - f.tx * d
          gp.push(x - bx, terrain.ground(x, z, { s, d }) - by, z - bz)
          coverWeights(terrain, x, z, out, w, 0); cover.push(...w)
        }
      }
      grid(gi, start, rows, outs.length, side > 0)
    }
    const start = gp.length / 3, across = [-1.6, -0.9, 0, 0.9, 1.6]
    for (const f of frames) for (const d of across) {
      gp.push(f.x + f.tz * d - bx, f.y + Road.crossfall(f.bank, d) + (Math.abs(d) < 1 ? 0.07 : -0.02) - by, f.z - f.tx * d - bz)
      cover.push(0, 0, 0, 0.5 + (Math.abs(d) < 1 ? 0.7 : 0) / 80)
    }
    grid(gi, start, rows, across.length, true)
    const verge = this.mesh('verge', gp, gi, this.ground.material, bx, by, bz)
    verge.setVerticesData('a_cover', new Float32Array(cover), false, 4)
    return [pavement, verge]
  }

  private mesh(name: string, positions: number[], indices: number[], material: PBRMaterial, x: number, y: number, z: number) {
    const mesh = new Mesh(name, this.stage.scene), data = new VertexData(), normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    if (normals[1] < 0) for (let i = 0; i < normals.length; i++) normals[i] = -normals[i]
    data.positions = positions; data.indices = indices; data.normals = normals
    data.applyToMesh(mesh)
    mesh.parent = this.stage.world; mesh.position.set(x, y, z)
    mesh.material = material; mesh.receiveShadows = true; mesh.isPickable = false
    mesh.freezeNormals()
    return mesh
  }
}

/** Triangles for a rows × cols vertex grid; `flip` picks the winding so that the top side faces up. */
export function grid(indices: number[], start: number, rows: number, cols: number, flip: boolean) {
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = start + r * cols + c, b = a + 1, d = a + cols, e = d + 1
    if (flip) indices.push(a, b, d, b, e, d); else indices.push(a, d, b, b, d, e)
  }
}
