import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { hash, noise2 } from '../shared/math.ts'
import { COVER, type Terrain } from '../shared/terrain.ts'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'
import type { V3 } from './props.ts'
import type { Stage } from './stage.ts'

const CELL = 416, LOT = 26
type Colour = [number, number, number]
type Kind = 'home' | 'block' | 'hall' | 'church'
type House = { x: number; z: number; yaw: number; w: number; l: number; floors: number; kind: Kind; seed: number; radius: number }

/** Finish of a surface: windows in a wall, roof tiles, hall cladding, or plain. */
const WALL = 0, TILE = 1, HALL = 2, PLAIN = 3
const WALLS: Colour[] = [[0.78, 0.76, 0.7], [0.74, 0.67, 0.52], [0.68, 0.68, 0.66], [0.76, 0.6, 0.44], [0.6, 0.65, 0.62], [0.82, 0.81, 0.78]]
const ROOFS: Colour[] = [[0.33, 0.12, 0.07], [0.27, 0.1, 0.065], [0.1, 0.1, 0.11], [0.38, 0.16, 0.09]]
const HALLS: Colour[] = [[0.6, 0.62, 0.64], [0.36, 0.42, 0.48], [0.72, 0.72, 0.7], [0.24, 0.27, 0.3]]
const STRIPES: Colour[] = [[0.55, 0.07, 0.05], [0.04, 0.18, 0.42], [0.05, 0.3, 0.2], [0.65, 0.33, 0.03]]

const CODE: SurfaceCode = {
  // a_wall: metres along the wall, metres above the floor, width of the wall, finish. a_tone: colour, and storeys plus a random fraction.
  attributes: { a_wall: 'vec4', a_tone: 'vec4' },
  varyings: { v_wall: 'vec4', v_tone: 'vec4', v_far: 'float' },
  uniforms: { u_house: 'vec4' },
  globals: { g_glow: 'vec3' },
  functions: NOISE,
  world: 'v_wall = a_wall; v_tone = a_tone; v_far = distance(worldPos.xyz, EYE);\n',
  surface: `
g_glow = vec3(0.0, 0.0, 0.0);
float ho_soft = 0.012 + v_far * 0.0009;
float ho_seed = fract(v_tone.w);
float ho_dirt = vnoise(vec2(v_wall.x * 0.7 + ho_seed * 90.0, v_wall.y * 0.5));
vec3 ho_c = v_tone.rgb * (0.88 + 0.16 * ho_dirt) * mix(0.72, 1.0, smoothstep(0.0, 0.9, v_wall.y));
float ho_rough = 0.92;
if (v_wall.w < 0.5) {
  float ho_n = max(1.0, floor(v_wall.z / 2.9));
  vec2 ho_g = vec2(v_wall.x / v_wall.z * ho_n, v_wall.y / 2.8);
  vec2 ho_id = floor(ho_g);
  vec2 ho_p = (fract(ho_g) - vec2(0.5, 0.56)) * vec2(v_wall.z / ho_n, 2.8);
  float ho_pick = hash21(ho_id + vec2(ho_seed * 71.0, ho_seed * 37.0));
  float ho_on = step(ho_id.y + 0.5, floor(v_tone.w)) * step(0.0, v_wall.y);
  float ho_half = mix(0.5, 0.78, step(0.62, ho_pick));
  float ho_box = max(abs(ho_p.x) - ho_half, abs(ho_p.y) - 0.68);
  float ho_frame = smoothstep(ho_soft, -ho_soft, ho_box - 0.09) * ho_on;
  float ho_glass = smoothstep(ho_soft, -ho_soft, ho_box) * ho_on * smoothstep(0.0, ho_soft + 0.03, abs(ho_p.x) - 0.025);
  ho_c = mix(ho_c, vec3(0.75, 0.74, 0.71), ho_frame);
  float ho_sill = smoothstep(ho_soft, -ho_soft, max(abs(ho_p.x) - ho_half - 0.14, abs(ho_p.y + 0.82) - 0.05)) * ho_on;
  ho_c = mix(ho_c, vec3(0.42, 0.4, 0.38), ho_sill);
  // Some blinds are down.
  float ho_blind = step(0.8, fract(ho_pick * 7.3)) * step(0.68 - 1.36 * fract(ho_pick * 13.1), ho_p.y);
  ho_c = mix(ho_c, mix(vec3(0.03, 0.035, 0.04), vec3(0.5, 0.49, 0.45), ho_blind), ho_glass);
  ho_rough = mix(ho_rough, 0.12, ho_glass * (1.0 - ho_blind));
  float ho_lit = step(fract(ho_pick * 23.7), u_house.z * 0.42) * (1.0 - ho_blind);
  g_glow = mix(vec3(1.0, 0.62, 0.28), vec3(0.95, 0.82, 0.62), fract(ho_pick * 5.1)) * (ho_glass * ho_lit * (0.35 + 0.5 * fract(ho_pick * 3.3)) * u_house.w);
}
if (v_wall.w > 0.5 && v_wall.w < 1.5) {
  float ho_row = fract(v_wall.y / 0.34);
  float ho_col = fract(v_wall.x / 0.24 + floor(v_wall.y / 0.34) * 0.5);
  float ho_near = 1.0 - smoothstep(25.0, 110.0, v_far);
  ho_c = v_tone.rgb * (0.8 + 0.35 * vnoise(vec2(v_wall.x * 1.3 + ho_seed * 50.0, v_wall.y * 1.1)));
  ho_c = ho_c * (1.0 - ho_near * 0.45 * smoothstep(0.25, 0.0, ho_row)) * (1.0 - ho_near * 0.2 * smoothstep(0.14, 0.0, abs(ho_col - 0.5)));
  ho_rough = 0.8;
}
if (v_wall.w > 1.5 && v_wall.w < 2.5) {
  // Ribbed sheets, a band of windows below the roof and gates at the ground.
  float ho_near2 = 1.0 - smoothstep(30.0, 150.0, v_far);
  float ho_rib = abs(fract(v_wall.x / 0.3) - 0.5) * 2.0;
  ho_c = v_tone.rgb * (0.9 + 0.12 * ho_dirt) * (1.0 - 0.3 * ho_near2 * smoothstep(0.55, 0.8, ho_rib));
  ho_rough = 0.45;
  float ho_top = floor(v_tone.w) * 2.8;
  float ho_band = smoothstep(ho_soft, -ho_soft, abs(v_wall.y - ho_top + 1.9) - 0.55) * step(1.2, v_wall.x) * step(v_wall.x, v_wall.z - 1.2) * smoothstep(0.0, ho_soft + 0.05, abs(fract(v_wall.x / 2.4) - 0.5) * 2.4 - 0.05);
  float ho_shift = step(0.35, hash21(vec2(floor(v_wall.x / 9.6), ho_seed * 40.0)));
  ho_c = mix(ho_c, vec3(0.04, 0.05, 0.055), ho_band);
  ho_rough = mix(ho_rough, 0.12, ho_band);
  vec2 ho_q = vec2((fract(v_wall.x / 4.8) - 0.5) * 4.8, v_wall.y - 2.0);
  float ho_gate = smoothstep(ho_soft, -ho_soft, max(abs(ho_q.x) - 1.6, abs(ho_q.y) - 1.8)) * step(0.5, hash21(vec2(floor(v_wall.x / 4.8), ho_seed * 60.0)));
  ho_c = mix(ho_c, vec3(0.62, 0.62, 0.6) * (1.0 - 0.25 * ho_near2 * step(0.85, fract(v_wall.y / 0.5))), ho_gate);
  g_glow = vec3(0.85, 0.92, 1.0) * (ho_band * ho_shift * u_house.z * 0.3 * u_house.w);
}
surfaceAlbedo = ho_c;
g_rough = ho_rough;
`,
  final: 'finalColor = vec4(finalColor.rgb + g_glow, finalColor.a);\n',
}

class Shape {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly wall: number[] = []; readonly tone: number[] = []; readonly idx: number[] = []
  readonly o: V3
  constructor(o: V3) { this.o = o }
  /** Flat polygon with its corners in order; `uv` gives metres along the wall and above the floor. */
  face(points: V3[], uv: [number, number][], width: number, finish: number, colour: Colour, extra: number) {
    const [a, b, c] = points, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
    const s = this.pos.length / 3
    points.forEach((p, i) => { this.pos.push(p[0] - this.o[0], p[1] - this.o[1], p[2] - this.o[2]); this.nor.push(nx, ny, nz); this.wall.push(uv[i][0], uv[i][1], width, finish); this.tone.push(...colour, extra) })
    for (let i = 2; i < points.length; i++) this.idx.push(s, s + i, s + i - 1)
  }
}

/** Houses, blocks of flats, halls and churches on the land that the map marks as built up. */
export class Houses {
  private readonly stage: Stage
  private readonly terrain: Terrain
  private readonly material: PBRMaterial
  private readonly cells = new Map<string, Mesh | undefined>()
  private readonly lots = new Map<string, House | null>()

  constructor(stage: Stage, terrain: Terrain) {
    this.stage = stage; this.terrain = terrain
    const m = this.material = stage.material('houses'); m.backFaceCulling = false; m.twoSidedLighting = true
    new Surface(m, 'houses', CODE, {}, ub => {
      const { sky, dark } = stage
      ub.updateFloat4('u_house', 0, 0, sky === 'night' ? 1 : sky === 'sunset' ? 0.7 : dark ? 0.35 : sky === 'evening' ? 0.12 : 0, sky === 'night' ? 2.4 : 3)
    })
  }

  private built(x: number, z: number) { return this.terrain.coverAt(x, z) === COVER.built }

  /** How many of nine points around a place are built up. */
  private share(x: number, z: number, r: number) { let n = 0; for (const a of [-r, 0, r]) for (const b of [-r, 0, r]) if (this.built(x + a, z + b)) n++; return n }

  /** The building on one piece of land. It depends on nothing else, so trees can ask for it before it is drawn. */
  private lot(i: number, j: number): House | null {
    const key = `${i}/${j}`, known = this.lots.get(key)
    if (known !== undefined) return known
    if (this.lots.size > 20000) this.lots.clear()
    const house = this.plan(i, j)
    this.lots.set(key, house)
    return house
  }

  private plan(i: number, j: number): House | null {
    const { terrain } = this, { road } = terrain, bi = Math.floor(i / 2), bj = Math.floor(j / 2)
    const clear = (x: number, z: number, radius: number) => {
      const at = road.project(x, z, undefined, 320)
      if (!at) return true
      if (Math.abs(at.d) - road.edge(road.lanes(at.s)) - road.apron(at.s, Math.sign(at.d)) < radius + 16) return false
      return !road.data.overpasses.some(o => Math.abs(o.s - at.s) < (o.width / 2 + radius + 14) / Math.sin(Math.max(40, o.skew) * Math.PI / 180) + Math.abs(at.d) * Math.abs(Math.cos(Math.max(40, o.skew) * Math.PI / 180)))
    }
    // Four pieces of land together can hold a hall. Those stand towards the motorway.
    const cx = (bi * 2 + 1) * LOT, cz = (bj * 2 + 1) * LOT, trade = noise2(cx / 420, cz / 420, 51)
    const turn = Math.floor(noise2(cx / 500, cz / 500, 53) * 12) * Math.PI / 12
    if (trade > 0.48 && hash(bi, bj, 54) < 0.8) {
      const mid = road.project(cx, cz, undefined, 420)
      const all = this.share(cx, cz, 18) >= 6
      if (mid && all && clear(cx, cz, 25)) {
        if (i !== bi * 2 || j !== bj * 2) return null
        const f = road.frame(mid.s), seed = hash(bi, bj, 55)
        return { x: cx, z: cz, yaw: Math.atan2(f.tx, f.tz), w: 19 + seed * 6, l: 32 + hash(bi, bj, 56) * 8, floors: 3 + Math.floor(hash(bi, bj, 57) * 2), kind: 'hall', seed, radius: 24 }
      }
    }
    const x = (i + 0.5 + (hash(i, j, 61) - 0.5) * 0.24) * LOT, z = (j + 0.5 + (hash(i, j, 62) - 0.5) * 0.28) * LOT, seed = hash(i, j, 63)
    if (hash(i, j, 64) > 0.86 || this.share(x, z, 12) < 4 || !clear(x, z, 11)) return null
    const yaw = turn + (hash(i, j, 65) > 0.7 ? Math.PI / 2 : 0) + (seed - 0.5) * 0.12
    if (hash(Math.floor(i / 8), Math.floor(j / 8), 66) < 0.4 && (i & 7) === 4 && (j & 7) === 4) return { x, z, yaw: Math.PI / 2, w: 9, l: 20, floors: 2, kind: 'church', seed, radius: 14 }
    if (noise2(x / 260, z / 260, 67) > 0.68) return { x, z, yaw, w: 11 + seed * 2, l: 18 + hash(i, j, 68) * 4, floors: 3 + Math.floor(hash(i, j, 69) * 3), kind: 'block', seed, radius: 13 }
    return { x, z, yaw, w: 8.5 + seed * 2.5, l: 10 + hash(i, j, 68) * 4, floors: hash(i, j, 69) > 0.35 ? 2 : 1, kind: 'home', seed, radius: 9 }
  }

  /** Whether a building stands within `room` metres. */
  near(x: number, z: number, room: number) {
    const ci = Math.floor(x / LOT), cj = Math.floor(z / LOT)
    for (let i = ci - 2; i <= ci + 1; i++) for (let j = cj - 2; j <= cj + 1; j++) { const h = this.lot(i, j); if (h && Math.hypot(h.x - x, h.z - z) < h.radius + room) return true }
    return false
  }

  update(x: number, z: number, budget: number) {
    const range = Math.min(2200, this.stage.spec.view * 0.35), r = Math.ceil(range / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), todo: [number, number, number][] = []
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z)
      if (d < range && !this.cells.has(`${i}/${j}`)) todo.push([d, i, j])
    }
    todo.sort((a, b) => a[0] - b[0])
    for (const [, i, j] of todo.slice(0, budget)) this.cells.set(`${i}/${j}`, this.build(i, j))
    if (todo.length) for (const [key, mesh] of this.cells) {
      const [i, j] = key.split('/').map(Number)
      if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) > range + CELL * 1.5) { mesh?.dispose(); this.cells.delete(key) }
    }
    return todo.length > budget
  }

  private build(ci: number, cj: number) {
    const k = CELL / LOT, list: House[] = []
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const h = this.lot(ci * k + i, cj * k + j); if (h) list.push(h) }
    if (!list.length) return undefined
    const { stage, terrain } = this, o: V3 = [(ci + 0.5) * CELL, terrain.ground(list[0].x, list[0].z), (cj + 0.5) * CELL], shape = new Shape(o)
    for (const h of list) this.raise(h, shape)
    const mesh = new Mesh('houses', stage.scene), data = new VertexData()
    data.positions = shape.pos; data.normals = shape.nor; data.indices = shape.idx; data.applyToMesh(mesh)
    mesh.setVerticesData('a_wall', new Float32Array(shape.wall), false, 4); mesh.setVerticesData('a_tone', new Float32Array(shape.tone), false, 4)
    mesh.parent = stage.world; mesh.position.set(...o); mesh.material = this.material; mesh.receiveShadows = true; mesh.isPickable = false
    const road = terrain.road.project(o[0], o[2], undefined, 500)
    if (road && Math.abs(road.d) < 420) stage.cast(mesh)
    return mesh
  }

  private raise(h: House, shape: Shape) {
    const sin = Math.sin(h.yaw), cos = Math.cos(h.yaw), pick = <T>(list: T[], k: number) => list[Math.floor(k * 97.3 % 1 * list.length)]
    const corner = (a: number, b: number) => this.terrain.ground(h.x + cos * a + sin * b, h.z - sin * a + cos * b)
    const feet = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => corner(a * h.w / 2, b * h.l / 2)), floor = Math.max(...feet) + 0.15, low = Math.min(...feet) - 1.5 - floor
    // Across, up and along the building.
    const p = (a: number, up: number, b: number): V3 => [h.x + cos * a + sin * b, floor + up, h.z - sin * a + cos * b]
    const colour = pick(h.kind === 'hall' ? HALLS : WALLS, h.seed), roof = pick(ROOFS, h.seed + 0.317), extra = h.floors + h.seed * 0.98
    const block = (x0: number, x1: number, z0: number, z1: number, from: number, to: number, finish: number, tint: Colour, ends = finish) => {
      const wall = (a: V3, b: V3, wide: number, f: number) => shape.face([a, b, [b[0], floor + to, b[2]], [a[0], floor + to, a[2]]], [[0, from], [wide, from], [wide, to], [0, to]], wide, f, tint, extra)
      wall(p(x0, from, z0), p(x0, from, z1), z1 - z0, finish); wall(p(x1, from, z1), p(x1, from, z0), z1 - z0, finish)
      wall(p(x1, from, z0), p(x0, from, z0), x1 - x0, ends); wall(p(x0, from, z1), p(x1, from, z1), x1 - x0, ends)
    }
    const lid = (x0: number, x1: number, z0: number, z1: number, up: number, tint: Colour) => shape.face([p(x0, up, z0), p(x0, up, z1), p(x1, up, z1), p(x1, up, z0)], [[0, 1], [0, 1], [0, 1], [0, 1]], 1, PLAIN, tint, extra)
    const w = h.w / 2, l = h.l / 2, eaves = h.floors * 2.8 + 0.35
    /** Pitched roof with overhanging, solid edges, and the gable walls below it. */
    const pitched = (w: number, z0: number, z1: number, from: number, slope: number) => {
      const over = 0.5, ridge = from + w * slope, long = Math.hypot(w + over, (w + over) * slope), e = from - over * slope, thick = 0.2
      for (const side of [-1, 1]) {
        const a = p(side * (w + over), e, z0 - over), b = p(side * (w + over), e, z1 + over), c = p(0, ridge, z1 + over), d = p(0, ridge, z0 - over), len = z1 - z0 + over * 2
        const lift = (q: V3): V3 => [q[0], q[1] + thick, q[2]]
        shape.face([lift(a), lift(b), lift(c), lift(d)], [[0, 0], [len, 0], [len, long], [0, long]], len, TILE, roof, extra)
        shape.face([a, b, lift(b), lift(a)], [[0, 1], [0, 1], [0, 1], [0, 1]], 1, PLAIN, [0.45, 0.44, 0.42], extra)
        for (const [s, t] of [[a, d], [b, c]]) shape.face([s, t, lift(t), lift(s)], [[0, 1], [0, 1], [0, 1], [0, 1]], 1, PLAIN, [0.5, 0.48, 0.45], extra)
      }
      for (const z of [z0, z1]) shape.face([p(-w, from, z), p(w, from, z), p(0, ridge, z)], [[0, from], [w * 2, from], [w, ridge]], w * 2, WALL, colour, extra)
      return ridge
    }
    if (h.kind === 'hall') {
      const stripe = pick(STRIPES, h.seed + 0.71)
      block(-w, w, -l, l, low, eaves, HALL, colour); block(-w - 0.08, w + 0.08, -l - 0.08, l + 0.08, eaves - 0.75, eaves + 0.5, PLAIN, stripe); lid(-w, w, -l, l, eaves, [0.34, 0.34, 0.34])
      // Roof units and a small office at one corner.
      for (let k = 0; k < 4; k++) { const a = (k % 2 - 0.5) * w * 0.9, b = (k - 1.5) * l * 0.42; block(a - 1.1, a + 1.1, b - 1.6, b + 1.6, eaves, eaves + 1.3, PLAIN, [0.55, 0.56, 0.57]); lid(a - 1.1, a + 1.1, b - 1.6, b + 1.6, eaves + 1.3, [0.5, 0.5, 0.5]) }
      block(w, w + 5, -l, -l + 11, low, 5.9, WALL, [0.7, 0.7, 0.68]); lid(w, w + 5, -l, -l + 11, 5.9, [0.3, 0.3, 0.3])
      return
    }
    block(-w, w, -l, l, low, eaves, WALL, colour)
    if (h.kind === 'block') {
      block(-w - 0.12, w + 0.12, -l - 0.12, l + 0.12, eaves - 0.05, eaves + 0.55, PLAIN, [0.5, 0.5, 0.48]); lid(-w, w, -l, l, eaves + 0.2, [0.28, 0.28, 0.28])
      block(-1.6, 1.6, -2, 2, eaves, eaves + 2.4, PLAIN, colour); lid(-1.6, 1.6, -2, 2, eaves + 2.4, [0.28, 0.28, 0.28])
      // Balconies on the sunny side.
      for (let f = 1; f < h.floors; f++) for (const b of [-l * 0.5, l * 0.5]) { const y = f * 2.8; block(w, w + 1.4, b - 1.9, b + 1.9, y - 0.05, y + 0.95, PLAIN, [0.62, 0.62, 0.6]); lid(w, w + 1.4, b - 1.9, b + 1.9, y + 0.1, [0.4, 0.4, 0.4]) }
      return
    }
    const ridge = pitched(w, -l, l, eaves, h.kind === 'church' ? 1.15 : 0.72 + h.seed * 0.28)
    if (h.kind === 'church') {
      const t = 2.7, z0 = -l - t * 2, top = eaves + 15, tip = top + 10
      block(-t, t, z0, -l, low, top, PLAIN, colour)
      for (const [a, b, c, d] of [[-t, z0, t, z0], [t, z0, t, -l], [t, -l, -t, -l], [-t, -l, -t, z0]]) shape.face([p(a * 1.12, top - 0.2, b), p(c * 1.12, top - 0.2, d), p(0, tip, z0 + t)], [[0, 0], [t * 2, 0], [t, 10]], t * 2, TILE, [0.12, 0.2, 0.17], extra)
      return
    }
    const cx = w * 0.3 * (h.seed > 0.5 ? 1 : -1), cz = l * 0.4
    block(cx - 0.35, cx + 0.35, cz - 0.35, cz + 0.35, eaves, ridge + 0.8, PLAIN, [0.4, 0.22, 0.17]); lid(cx - 0.42, cx + 0.42, cz - 0.42, cz + 0.42, ridge + 0.8, [0.3, 0.3, 0.3])
    // A garage beside some of the houses.
    if (h.seed > 0.35) { block(w, w + 3.4, -l + 1, -l + 7, low, 2.7, PLAIN, colour); lid(w - 0.1, w + 3.6, -l + 0.8, -l + 7.2, 2.75, [0.3, 0.3, 0.3]) }
  }
}
