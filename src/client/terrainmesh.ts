import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import type { Terrain } from '../shared/terrain.ts'
import { coverWeights, type Ground } from './ground.ts'
import { STRIP } from './roadmesh.ts'
import type { Stage } from './stage.ts'

const N = 32, W = N + 1, PAD = W + 2
const SIZES = [2048, 1024, 512, 256, 128]
/** A tile splits while the viewer is nearer than this many tile widths. */
const SPLIT = 1.35

type Tile = { mesh?: Mesh; used: number }

/** Quadtree of 32 × 32 height tiles around the viewer, with hanging skirts to close the joints between sizes. */
export class TerrainMesh {
  private readonly tiles = new Map<string, Tile>()
  private readonly stage: Stage
  private readonly terrain: Terrain
  private readonly ground: Ground
  private readonly indices: number[] = []
  private readonly visible = new Set<string>()
  private pass = 0

  constructor(stage: Stage, terrain: Terrain, ground: Ground) {
    this.stage = stage; this.terrain = terrain; this.ground = ground
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * W + i
      this.indices.push(a, a + 1, a + W, a + 1, a + W + 1, a + W)
    }
    // Skirt vertices follow the grid: bottom, top, left and right edges.
    const base = W * W
    for (let e = 0; e < 4; e++) for (let i = 0; i < N; i++) {
      const top = e === 0 ? i : e === 1 ? N * W + i : e === 2 ? i * W : i * W + N, next = top + (e < 2 ? 1 : W), low = base + e * W + i
      this.indices.push(top, next, low, next, low + 1, low, top, low, next, next, low, low + 1)
    }
  }

  /** Shows the right tiles for a position and builds up to `budget` missing ones. Returns true while some are missing. */
  update(x: number, z: number, budget: number) {
    this.pass++
    const wanted: [number, number, number, number][] = []
    const visit = (level: number, i: number, j: number) => {
      const size = SIZES[level], cx = (i + 0.5) * size, cz = (j + 0.5) * size
      const dx = Math.max(0, Math.abs(x - cx) - size / 2), dz = Math.max(0, Math.abs(z - cz) - size / 2), dist = Math.hypot(dx, dz)
      if (dist > this.stage.spec.view) return
      if (level < SIZES.length - 1 && dist < size * SPLIT / 2) for (let k = 0; k < 4; k++) visit(level + 1, i * 2 + (k & 1), j * 2 + (k >> 1))
      else wanted.push([level, i, j, dist])
    }
    const r = Math.ceil(this.stage.spec.view / SIZES[0]), ci = Math.floor(x / SIZES[0]), cj = Math.floor(z / SIZES[0])
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) visit(0, i, j)
    wanted.sort((a, b) => a[3] - b[3])
    this.visible.clear()
    let missing = false
    for (const [level, i, j] of wanted) {
      const key = `${level}/${i}/${j}`
      let tile = this.tiles.get(key)
      if (!tile) {
        if (budget <= 0) {
          missing = true
          // Until the tile is ready, keep showing whatever covered this place before.
          this.fallback(level, i, j)
          continue
        }
        budget--
        tile = { mesh: this.build(level, i, j), used: 0 }
        this.tiles.set(key, tile)
      }
      this.visible.add(key)
    }
    for (const [key, tile] of this.tiles) {
      const show = this.visible.has(key)
      if (show) tile.used = this.pass
      if (tile.mesh && tile.mesh.isEnabled(false) !== show) tile.mesh.setEnabled(show)
      if (!show && this.pass - tile.used > 600) { tile.mesh?.dispose(); this.tiles.delete(key) }
    }
    return missing
  }

  private fallback(level: number, i: number, j: number) {
    for (let l = level - 1, a = i >> 1, b = j >> 1; l >= 0; l--, a >>= 1, b >>= 1) {
      const key = `${l}/${a}/${b}`
      if (this.tiles.has(key)) { this.visible.add(key); return }
    }
    const down = (l: number, a: number, b: number): void => {
      const key = `${l}/${a}/${b}`
      if (this.tiles.has(key)) { this.visible.add(key); return }
      if (l < SIZES.length - 1) for (let k = 0; k < 4; k++) down(l + 1, a * 2 + (k & 1), b * 2 + (k >> 1))
    }
    if (level < SIZES.length - 1) down(level, i, j)
  }

  private build(level: number, ti: number, tj: number) {
    const { terrain, stage } = this, { road } = terrain
    const size = SIZES[level], cell = size / N, ox = ti * size, oz = tj * size
    const heights = new Float32Array(PAD * PAD), outs = new Float32Array(PAD * PAD).fill(1e4)
    const mid = road.project(ox + size / 2, oz + size / 2, undefined, size * 0.75 + 260)
    for (let j = 0; j < PAD; j++) for (let i = 0; i < PAD; i++) {
      const x = ox + (i - 1) * cell, z = oz + (j - 1) * cell, p = j * PAD + i
      const at = mid ? road.project(x, z) : undefined
      let y = terrain.ground(x, z, at)
      if (at) {
        const out = Math.abs(at.d) - road.edge(road.lanes(at.s))
        outs[p] = out
        // The road strip draws the first 15 m; this mesh ducks beneath it.
        const duck = STRIP - 1.45 * cell
        if (out < Math.max(duck, -4)) y -= cell > 12 ? cell * 0.35 : 1.6
      }
      heights[p] = y
    }
    const count = W * W + W * 4
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), cover = new Float32Array(count * 4)
    const base = heights[(N / 2 + 1) * PAD + N / 2 + 1]
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const v = j * W + i, p = (j + 1) * PAD + i + 1
      pos[v * 3] = i * cell - size / 2; pos[v * 3 + 1] = heights[p] - base; pos[v * 3 + 2] = j * cell - size / 2
      const nx = heights[p - 1] - heights[p + 1], nz = heights[p - PAD] - heights[p + PAD], ny = 2 * cell, l = Math.hypot(nx, ny, nz)
      nor[v * 3] = nx / l; nor[v * 3 + 1] = ny / l; nor[v * 3 + 2] = nz / l
      coverWeights(terrain, ox + i * cell, oz + j * cell, outs[p], cover, v * 4)
    }
    for (let e = 0; e < 4; e++) for (let i = 0; i < W; i++) {
      const from = e === 0 ? i : e === 1 ? N * W + i : e === 2 ? i * W : i * W + N, v = W * W + e * W + i
      for (let c = 0; c < 3; c++) { pos[v * 3 + c] = pos[from * 3 + c]; nor[v * 3 + c] = nor[from * 3 + c] }
      pos[v * 3 + 1] -= cell * 0.7 + 1
      for (let c = 0; c < 4; c++) cover[v * 4 + c] = cover[from * 4 + c]
    }
    const mesh = new Mesh('terrain', stage.scene), data = new VertexData()
    data.positions = pos; data.normals = nor; data.indices = this.indices
    data.applyToMesh(mesh)
    mesh.setVerticesData('a_cover', cover, false, 4)
    mesh.parent = stage.world; mesh.position.set(ox + size / 2, base, oz + size / 2)
    mesh.material = this.ground.material; mesh.receiveShadows = level >= 3; mesh.isPickable = false
    return mesh
  }
}
