import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { hash, noise2, random, smoothstep, wrapAngle } from '../shared/math.ts'
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial'
import { COVER, type Terrain } from '../shared/terrain.ts'
import type { Houses } from './houses.ts'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'
import type { Stage } from './stage.ts'

const CELL = 128
const SPECIES = ['beech', 'oak', 'spruce', 'pine'] as const
/** Metres covered by each billboard picture. */
const SPAN = [21.84, 17.68, 24.96, 20.8]

type Tree = { x: number; y: number; z: number; kind: number; size: number; turn: number; tint: number }
type Cell = { trees: Tree[]; mesh?: Mesh }

/** Far trees: one camera-facing picture each, expanded from a point in the vertex shader. */
const FAR: SurfaceCode = {
  attributes: { a_corner: 'vec4', a_tree: 'vec4' },
  varyings: { v_leaf: 'vec4', v_side: 'vec4' },
  uniforms: { u_tree: 'vec4' },
  textures: ['t_trees'],
  functions: NOISE,
  world: `
vec3 tr_c = worldPos.xyz;
vec3 tr_d = vec3(EYE.x - tr_c.x, 0.0, EYE.z - tr_c.z);
float tr_far = length(tr_d);
vec3 tr_f = tr_d / max(tr_far, 0.01);
vec3 tr_r = vec3(tr_f.z, 0.0, -tr_f.x);
float tr_sink = smoothstep(u_tree.y * 0.72, u_tree.y, tr_far);
worldPos = vec4(tr_c + tr_r * a_corner.x * a_tree.x + vec3(0.0, a_corner.y * a_tree.x - a_tree.x * 0.55 * tr_sink, 0.0), 1.0);
v_leaf = vec4(a_tree.y + (a_corner.x + 0.5) * 0.25, a_tree.w + a_corner.w * 0.5, a_tree.z, tr_far);
v_side = vec4(tr_f + tr_r * a_corner.x * 1.5 + vec3(0.0, a_corner.y * 0.9 + 0.1, 0.0), a_corner.y);
`,
  surface: `
vec4 tr_t = TEX(t_trees, v_leaf.xy);
float tr_keep = smoothstep(u_tree.x - 14.0, u_tree.x, v_leaf.w);
float tr_dots = hash21(floor(PIXEL));
if (tr_t.a < 0.42 || tr_keep < tr_dots) { discard; }
vec3 tr_col = pow(tr_t.rgb, vec3(2.2)) * mix(vec3(0.85, 0.78, 0.75), vec3(1.4, 1.02, 0.9), v_leaf.z);
surfaceAlbedo = tr_col;
normalW = normalize(v_side.xyz);
g_ao = 0.45 + 0.55 * smoothstep(0.0, 0.6, v_side.w);
g_rough = 0.95;
`,
}

/** Near trees fade in where the pictures fade out. */
const NEAR: SurfaceCode = {
  uniforms: { u_near: 'vec4' },
  functions: NOISE,
  surface: `
float nt_far = distance(vec2(WORLD.x, WORLD.z), vec2(EYE.x, EYE.z));
if (1.0 - smoothstep(u_near.x - 14.0, u_near.x, nt_far) < hash21(floor(PIXEL)) * 0.98 + 0.01) { discard; }
g_rough = 0.85;
g_ao = 0.85;
`,
}

export class Trees {
  private readonly cells = new Map<string, Cell>()
  private readonly near = new Map<string, Mesh>()
  private readonly material: PBRMaterial
  private readonly stage: Stage
  private readonly terrain: Terrain
  private readonly shades: Mesh[] = []
  private last = { x: 1e9, z: 1e9, heading: 0 }

  static async create(stage: Stage, terrain: Terrain) {
    const source = await LoadAssetContainerAsync('/models/trees.glb', stage.scene)
    const t = new Trees(stage, terrain)
    const leaf = stage.material('leaf'), bark = stage.material('bark')
    leaf.albedoTexture = stage.texture('foliage.webp', { invertY: false }); leaf.albedoTexture.hasAlpha = true
    leaf.transparencyMode = 1; leaf.alphaCutOff = 0.38; leaf.backFaceCulling = false; leaf.twoSidedLighting = false
    leaf.metallicF0Factor = 0.4; leaf.albedoColor = new Color3(1.12, 0.88, 0.85)
    leaf.subSurface.isTranslucencyEnabled = true; leaf.subSurface.translucencyIntensity = 0.35; leaf.subSurface.tintColor = new Color3(0.55, 0.75, 0.2)
    bark.albedoTexture = stage.texture('bark_c.jpg', { invertY: false })
    for (const m of [leaf, bark]) new Surface(m, 'neartree', NEAR, {}, ub => ub.updateFloat4('u_near', stage.spec.nearTrees, 0, 0, 0))
    source.addAllToScene()
    for (const mesh of source.meshes) {
      if (!mesh.name.includes('_') || !(mesh instanceof Mesh) || !mesh.getTotalVertices()) continue
      mesh.computeWorldMatrix(true); mesh.setParent(null); mesh.bakeCurrentTransformIntoVertices()
      mesh.material = mesh.name.endsWith('leaf') ? leaf : bark
      mesh.parent = stage.world; mesh.receiveShadows = true; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true
      mesh.setEnabled(false)
      t.near.set(mesh.name, mesh)
    }
    t.makeShadows()
    return t
  }

  private constructor(stage: Stage, terrain: Terrain) {
    this.stage = stage; this.terrain = terrain
    const m = this.material = stage.material('trees')
    m.metallicF0Factor = 0.2; m.backFaceCulling = false
    const texture = stage.texture('billboards.webp', { invertY: false, clamp: true, aniso: 2 })
    new Surface(m, 'trees', FAR, { t_trees: texture }, ub => ub.updateFloat4('u_tree', stage.spec.nearTrees, stage.spec.trees, 0, 0))
  }

  /**
   * Shadows come from two crossed pictures per tree. They cost four triangles instead of two thousand in
   * every cascade, and the shadow map cannot show the difference. Nothing is drawn in the main view.
   */
  private makeShadows() {
    const m = new StandardMaterial('tree shadow', this.stage.scene)
    m.diffuseTexture = this.stage.texture('billboards.webp', { invertY: false, clamp: true, aniso: 1 }); m.diffuseTexture.hasAlpha = true
    m.transparencyMode = 1; m.alphaCutOff = 0.4; m.backFaceCulling = false; m.disableColorWrite = true; m.disableDepthWrite = true
    SPECIES.forEach((name, k) => {
      const mesh = new Mesh(`${name} shadow`, this.stage.scene), vd = new VertexData(), h = SPAN[k] / 2, u = k / 4
      vd.positions = [-h, 0, 0, h, 0, 0, h, h * 2, 0, -h, h * 2, 0, 0, 0, -h, 0, 0, h, 0, h * 2, h, 0, h * 2, -h]
      vd.uvs = [0, 0.5].flatMap(v => [u, v + 0.5, u + 0.25, v + 0.5, u + 0.25, v, u, v])
      vd.normals = Array.from({ length: 24 }, (_, i) => +(i % 3 === 1)); vd.indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]
      vd.applyToMesh(mesh)
      mesh.material = m; mesh.parent = this.stage.world; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true
      this.stage.cast(mesh); this.shades.push(mesh)
    })
  }

  /** Trees keep clear of these. */
  houses?: Houses

  update(x: number, z: number, heading: number, budget: number) {
    const range = this.stage.spec.trees, r = Math.ceil(range / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL)
    const todo: [number, number, number][] = []
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z)
      if (d < range + CELL * 0.7 && !this.cells.has(`${i}/${j}`)) todo.push([d, i, j])
    }
    todo.sort((a, b) => a[0] - b[0])
    for (const [, i, j] of todo.slice(0, budget)) this.cells.set(`${i}/${j}`, this.build(i, j))
    if (Math.hypot(x - this.last.x, z - this.last.z) > 14 || Math.abs(wrapAngle(heading - this.last.heading)) > 0.25 || todo.length) {
      this.last = { x, z, heading }
      this.refresh(x, z, heading)
      for (const [key, cell] of this.cells) {
        const [i, j] = key.split('/').map(Number)
        if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) > range + CELL * 2.5) { cell.mesh?.dispose(); this.cells.delete(key) }
      }
    }
    return todo.length > budget
  }

  private build(ci: number, cj: number): Cell {
    const { terrain, stage } = this, { road } = terrain, rand = random(Math.floor(hash(ci, cj, 77) * 4e9)), trees: Tree[] = []
    const x0 = ci * CELL, z0 = cj * CELL, mid = road.project(x0 + CELL / 2, z0 + CELL / 2, undefined, 1500)
    const near = !!mid && Math.abs(mid.d) < 140, density = stage.spec.treeDensity
    const pitch = 5.6 / Math.sqrt(density), n = Math.floor(CELL / pitch)
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = x0 + (i + rand()) * pitch, z = z0 + (j + rand()) * pitch, roll = rand(), kindRoll = rand(), sizeRoll = rand(), turn = rand() * 6.283, tint = rand()
      const cover = terrain.coverAt(x, z)
      const forest = cover === COVER.forest
      // Woods are full; elsewhere single trees follow hedgerows and villages.
      const hedge = noise2(x / 90, z / 90, 21)
      const chance = forest ? (near ? 0.92 : 0.6) : cover === COVER.built ? 0.045 : cover === COVER.grass ? (hedge > 0.66 ? 0.12 : 0.006) : cover === COVER.crop ? (hedge > 0.8 ? 0.02 : 0.0004) : 0
      let bush = false
      let at: ReturnType<typeof road.project>
      if (near) {
        at = road.project(x, z)
        if (at) {
          const out = Math.abs(at.d) - road.edge(road.lanes(at.s)) - road.apron(at.s, Math.sign(at.d))
          if (out < 10) continue
          // Planted scrub and rows of trees along the motorway fence.
          const belt = noise2(at.s / 120, Math.sign(at.d) * 7, 9)
          if (out < 24 && !forest) { bush = roll < smoothstep(0.42, 0.62, belt) * 0.55; if (!bush) continue } else if (roll > chance) continue
          if (road.data.overpasses.some(o => Math.abs(o.s - at!.s) < 26 / Math.sin(Math.max(40, o.skew) * Math.PI / 180))) continue
        } else if (roll > chance) continue
      } else if (roll > chance) continue
      if (cover === COVER.built && this.houses?.near(x, z, 2.5)) continue
      // Spruce and pine stand in blocks; broadleaves take the edges.
      const conifer = noise2(x / 210, z / 210, 31) + (forest ? 0.12 : -0.35)
      const kind = conifer > 0.56 ? (noise2(x / 300, z / 300, 41) > 0.5 ? 2 : 3) : kindRoll < 0.6 ? 0 : 1
      const size = bush ? 0.16 + sizeRoll * 0.3 : forest ? 0.62 + sizeRoll * 0.42 : 0.4 + sizeRoll * 0.5
      trees.push({ x, y: terrain.ground(x, z, near ? at : undefined) - 0.1, z, kind: bush ? kindRoll < 0.5 ? 0 : 1 : kind, size, turn, tint })
    }
    return { trees, mesh: trees.length ? this.pictures(trees, x0 + CELL / 2, z0 + CELL / 2) : undefined }
  }

  private pictures(trees: Tree[], cx: number, cz: number) {
    const n = trees.length, pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), corner = new Float32Array(n * 16), data = new Float32Array(n * 16), idx = new Uint32Array(n * 6)
    const cy = trees[0].y
    let lo = Infinity, hi = -Infinity
    trees.forEach((t, i) => {
      const span = SPAN[t.kind] * t.size, u = t.kind / 4, row = t.turn > 3.14 ? 0.5 : 0
      lo = Math.min(lo, t.y); hi = Math.max(hi, t.y + span)
      for (let k = 0; k < 4; k++) {
        const v = i * 4 + k, a = k === 1 || k === 2 ? 0.5 : -0.5, b = k > 1 ? 1 : 0
        pos.set([t.x - cx, t.y - cy - 0.15 * t.size, t.z - cz], v * 3); nor[v * 3 + 1] = 1
        corner.set([a, b, 0, 1 - b], v * 4)
        data.set([span, u, t.tint, row], v * 4)
      }
      idx.set([0, 1, 2, 0, 2, 3].map(q => q + i * 4), i * 6)
    })
    const mesh = new Mesh('trees', this.stage.scene), vd = new VertexData()
    vd.positions = pos; vd.normals = nor; vd.indices = idx
    vd.applyToMesh(mesh)
    mesh.setVerticesData('a_corner', corner, false, 4); mesh.setVerticesData('a_tree', data, false, 4)
    mesh.setBoundingInfo(new BoundingInfo(new Vector3(-CELL / 2 - 12, lo - cy - 14, -CELL / 2 - 12), new Vector3(CELL / 2 + 12, hi - cy, CELL / 2 + 12)))
    mesh.parent = this.stage.world; mesh.position.set(cx, cy, cz); mesh.material = this.material; mesh.isPickable = false
    return mesh
  }

  /** Rewrites the instance lists of the modelled trees around the viewer. */
  private refresh(x: number, z: number, heading: number) {
    const near = this.stage.spec.nearTrees + 16, reach = Math.max(near, this.stage.spec.shadowRange), fx = Math.sin(heading), fz = Math.cos(heading), ax = Math.round(x / 64) * 64, az = Math.round(z / 64) * 64
    const lists: number[][] = SPECIES.map(() => []), shades: number[][] = SPECIES.map(() => [])
    const r = Math.ceil(reach / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL)
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) for (const t of this.cells.get(`${i}/${j}`)?.trees ?? []) {
      const dx = t.x - x, dz = t.z - z, far = dx * dx + dz * dz
      // Trees well behind the viewer cannot be seen; their shadows may still reach forward a little.
      if (far > reach * reach || dx * fx + dz * fz < -60) continue
      const c = Math.cos(t.turn) * t.size, s = Math.sin(t.turn) * t.size
      const m = [c, 0, -s, 0, 0, t.size, 0, 0, s, 0, c, 0, t.x - ax, t.y, t.z - az, 1]
      shades[t.kind].push(...m)
      if (far < near * near && dx * fx + dz * fz > -16 - Math.sqrt(far) * 0.15) lists[t.kind].push(...m)
    }
    SPECIES.forEach((name, k) => {
      const shade = this.shades[k]
      shade.setEnabled(shades[k].length > 0)
      if (shades[k].length) { shade.position.set(ax, 0, az); shade.thinInstanceSetBuffer('matrix', new Float32Array(shades[k]), 16, false) }
      for (const part of ['leaf', 'wood']) {
        const mesh = this.near.get(`${name}_${part}`)
        if (!mesh) continue
        mesh.setEnabled(lists[k].length > 0)
        if (!lists[k].length) continue
        mesh.position.set(ax, 0, az)
        mesh.thinInstanceSetBuffer('matrix', new Float32Array(lists[k]), 16, false)
      }
    })
  }
}
