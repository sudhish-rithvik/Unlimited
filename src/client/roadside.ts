import type { Mesh } from '@babylonjs/core/Meshes/mesh'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { clamp } from '../shared/math.ts'
import { RAIL_OFFSET, Road, type Frame } from '../shared/road.ts'
import type { Terrain } from '../shared/terrain.ts'
import type { Ground } from './ground.ts'
import { ASPHALT, BLACK, Builder, CONCRETE, LAMP, propsMaterial, REFLECTOR, STEEL, WHITE, type Paint, type V3 } from './props.ts'
import { CHUNK } from './roadmesh.ts'
import { SIGNS, SignShop, type Sign } from './signs.ts'
import type { Stage } from './stage.ts'

const STEP = 6
/** W-beam section: distance towards the road and height. */
const BEAM: [number, number][] = [[0, 0.44], [0.015, 0.465], [0.075, 0.5], [0.08, 0.525], [0.075, 0.55], [0.012, 0.585], [0.012, 0.615], [0.075, 0.65], [0.08, 0.675], [0.075, 0.7], [0.015, 0.735], [0, 0.76]]
const BARRIER: [number, number][] = [[-0.3, 0], [-0.3, 0.08], [-0.17, 0.28], [-0.1, 0.9], [0.1, 0.9], [0.17, 0.28], [0.3, 0.08], [0.3, 0]]

/** Wall distance from the pavement, and height of the ceiling. */
export const TUNNEL = { wall: 1.7, height: 5.6 }
const LAMPS = 10, TILES: Paint = [0.72, 0.72, 0.68, 0]

type Placed = { s: number; side: 1 | -1; sign: Sign; over: number; height: number; gantry?: boolean; pole?: boolean; gore?: boolean }

/** Guardrails, delineators, signs, gantries and bridges over the motorway, built per road chunk. */
export class Roadside {
  private readonly chunks = new Map<number, Mesh[]>()
  private readonly signs: Placed[] = []
  private readonly shop: SignShop
  private readonly material: PBRMaterial
  private readonly stage: Stage
  private readonly terrain: Terrain
  private readonly road: Road
  private readonly ground: Ground

  constructor(stage: Stage, terrain: Terrain, ground: Ground) {
    this.stage = stage; this.terrain = terrain; this.road = terrain.road; this.ground = ground
    this.shop = new SignShop(stage)
    this.material = propsMaterial(stage)
    this.planSigns()
  }

  private planSigns() {
    const { road } = this, { data } = road
    const refAt = (s: number) => data.refs.reduce((ref, [from, name]) => from <= s ? name : ref, data.ref)
    const exits = data.exits.filter(e => !e.kind)
    for (const side of [1, -1] as const) {
      const list = side > 0 ? exits : [...exits].reverse(), end = side > 0 ? data.to : data.from
      const towns = side > 0 ? data.towns : [...data.towns].reverse()
      list.forEach((e, i) => {
        const town = towns.find(t => (t.s - e.s) * side > 1600)
        const before = list[i - 1], room = before ? Math.abs(e.s - before.s) : Infinity, big = /Kreuz|Dreieck/.test(e.name)
        const at = (m: number) => e.s - side * m
        const inside = (s: number) => s > 60 && s < road.length - 60 && !road.tunnel(s, 25)
        const post = (m: number, sign: Sign, over: number, height: number, extra: Partial<Placed> = {}) => { if (inside(at(m))) this.signs.push({ s: at(m), side, sign, over, height, ...extra }) }
        if (room > 900) post(620, SIGNS.announce(e.name, e.ref, '600 m'), 4.6, 3.1)
        if (room > 420) {
          if (big || road.lanes(at(260)) > 3.4) {
            const lanes = Math.round(road.lanes(at(260)))
            post(260, SIGNS.through(refAt(at(260)), town ? [end, town.name] : [end], Math.min(3, lanes)), 0, 5.6, { gantry: true })
            post(260, SIGNS.turnoff(e.name, e.ref), 1, 5.6, { gantry: true })
          } else post(300, SIGNS.announce(e.name, e.ref, '300 m'), 4.6, 3.1)
          for (const b of [3, 2, 1]) post(b * 55 + 10, SIGNS.beacon(b), 1.1, 0.5, { pole: true })
        }
        // The last sign stands on the island where the exit road leaves.
        const slip = road.slips.find(q => q.side === side && q.name === e.name && e.s > q.from && e.s < q.to)
        post(slip ? (e.s - (side > 0 ? slip.from + 200 : slip.to - 200)) * side : -6, SIGNS.exit(e.name), slip ? 3.1 : 4.2, 2.1, { gore: true })
        const after = list[i + 1]
        if (after && Math.abs(after.s - e.s) > 1100) {
          const km = (s: number) => Math.max(1, Math.round(Math.abs(s - at(-430)) / road.length * data.realKm)), rows: [string, number][] = [[after.name, km(after.s)]]
          if (town && Math.abs(town.s - e.s) > 3600 && town.name !== after.name) rows.push([town.name, km(town.s)])
          rows.push([end, km(side > 0 ? road.length : 0)])
          post(-430, SIGNS.distances(refAt(at(-430)), rows.slice(0, 2)), 4.6, 2.6)
        }
      })
      data.limits.forEach(([s, value], i) => {
        const shown = side > 0 ? value : data.limits[i - 1]?.[1] ?? 0
        const where = s + side * 12
        if (where < 40 || side > 0 && i === 0 || road.tunnel(where, 5)) return
        this.signs.push({ s: where, side, sign: SIGNS.limit(shown), over: 1.5, height: 2.1, pole: true })
      })
    }
  }

  update(s: number, budget: number) {
    const range = Math.min(2600, this.stage.spec.view * 0.4)
    const first = Math.max(0, Math.floor((s - 700) / CHUNK)), last = Math.min(Math.ceil(this.road.length / CHUNK), Math.floor((s + range) / CHUNK))
    for (const [i, meshes] of this.chunks) if (i < first - 1 || i > last + 1) { for (const m of meshes) m.dispose(); this.chunks.delete(i) }
    for (let i = Math.floor(s / CHUNK), r = 0; r <= last - first + 1; r++) for (const j of r ? [i + r, i - r] : [i]) {
      if (j < first || j > last || this.chunks.has(j)) continue
      if (budget-- <= 0) return true
      this.chunks.set(j, this.build(j))
    }
    return false
  }

  private at(f: Frame, d: number, up: number): V3 {
    return [f.x + f.tz * d, f.y + Road.crossfall(f.bank, d) + up, f.z - f.tx * d]
  }

  private build(index: number) {
    const { road, terrain, stage } = this, s0 = index * CHUNK, s1 = Math.min(s0 + CHUNK, road.length)
    const base = road.frame(s0 + CHUNK / 2), out: Mesh[] = []
    const b = new Builder(base.x, base.y, base.z)
    const add = (m: Mesh | undefined, cast = false) => { if (m) { out.push(m); if (cast) stage.cast(m) } }
    const steps: Frame[] = []
    for (let s = s0; s <= s1 + 0.01; s += STEP) steps.push(road.frame(s, {} as Frame))

    // Outer guardrails. Ends slope into the ground.
    for (const side of [1, -1] as const) {
      let run: V3[][] = []
      const flush = () => { b.sweep(run, STEEL); run = [] }
      for (let i = 0; i < steps.length; i++) {
        const s = s0 + i * STEP, f = steps[i], here = road.outerRail(s, side), next = road.outerRail(s + STEP, side), back = road.outerRail(s - STEP, side)
        if (!here && !next && !back) { flush(); continue }
        if (!here && !(i && back) && !next) { flush(); continue }
        const drop = here ? 0 : 0.86, face = road.edge(f.lanes) + RAIL_OFFSET
        run.push(BEAM.map(([t, h]) => this.at(f, side * (face - t), h - drop)))
        if (side < 0) run[run.length - 1].reverse()
        if (here) for (const q of [0, STEP / 2]) {
          const g = q ? road.frame(s + q) : f, p = this.at(g, side * (road.edge(g.lanes) + RAIL_OFFSET + 0.09), -0.25)
          if (s + q < s1) b.box(p[0], p[1], p[2], 0.05, 0.98, 0.03, Math.atan2(g.tx, g.tz), STEEL)
        }
        if (!here && !next) flush()
      }
      flush()
    }

    // Central reserve: concrete barrier where the road is widest, otherwise a double steel rail.
    if (road.lanes(s0 + CHUNK / 2) > 3.5) b.sweep(steps.map(f => BARRIER.map(([d, h]) => this.at(f, d, h + 0.04))), CONCRETE, false)
    else {
      for (const side of [1, -1]) b.sweep(steps.map(f => { const row = BEAM.map(([t, h]) => this.at(f, side * (0.42 + t), h + 0.05)); return side > 0 ? row.reverse() : row }), STEEL)
      steps.forEach((f, i) => { if (i < steps.length - 1) for (const q of [0, 3]) { const g = q ? road.frame(s0 + i * STEP + q) : f, p = this.at(g, 0, -0.1); b.box(p[0], p[1], p[2], 0.4, 0.05, 0.03, Math.atan2(g.tx, g.tz), STEEL); b.box(p[0], p[1], p[2], 0.05, 0.82, 0.04, Math.atan2(g.tx, g.tz), STEEL); const u = this.at(g, 0, 0.62); b.box(u[0], u[1], u[2], 0.41, 0.06, 0.03, Math.atan2(g.tx, g.tz), STEEL) } })
    }

    // Delineator posts every 50 m.
    for (let s = Math.ceil(s0 / 50) * 50; s < s1; s += 50) for (const side of [1, -1] as const) {
      const f = road.frame(s), d = side * (road.edge(f.lanes) + road.apron(s, side) + (road.outerRail(s, side) ? 1.25 : 0.55)), x = f.x + f.tz * d, z = f.z - f.tx * d
      const y = terrain.ground(x, z, { s, d }) - 0.05, yaw = Math.atan2(f.tx, f.tz)
      b.box(x, y, z, 0.06, 1.07, 0.05, yaw, WHITE, 0.92)
      b.box(x, y + 0.76, z, 0.0605, 0.2, 0.0505, yaw, BLACK, 0.99)
      for (const face of [1, -1]) b.box(x - f.tx * 0.05 * face, y + 0.79, z - f.tz * 0.05 * face, 0.022, 0.14, 0.006, yaw, REFLECTOR)
    }

    for (const [a, z] of road.data.tunnels ?? []) if (a < s1 && z > s0) this.tunnel(a, z, s0, s1, b)
    for (const p of this.signs) if (p.s >= s0 && p.s < s1) this.putSign(p, b, out)
    // Bridges stand in their own chunk; decks reach well beyond the road.
    const slope = new Builder(base.x, base.y, base.z)
    for (const o of road.data.overpasses) if (o.s >= s0 && o.s < s1) this.bridge(o, b, slope)
    add(b.mesh(stage, this.material, 'roadside'), true)
    if (slope.idx.length) {
      const m = slope.mesh(stage, this.ground.material, 'embankment')!
      const cover = new Float32Array(slope.pos.length / 3 * 4)
      for (let i = 3; i < cover.length; i += 4) cover[i] = 0.87
      m.setVerticesData('a_cover', cover, false, 4)
      add(m)
    }
    return out
  }

  private putSign(p: Placed, b: Builder, out: Mesh[]) {
    const { road, terrain, stage } = this, f = road.frame(p.s), edge = road.edge(f.lanes), yaw = Math.atan2(f.tx, f.tz) + (p.side < 0 ? Math.PI : 0)
    const facing = [Math.sin(yaw), Math.cos(yaw)]
    const show = (x: number, y: number, z: number) => {
      const m = this.shop.place(p.sign, x, y, z, yaw)
      out.push(m); stage.cast(m)
    }
    if (p.gantry) {
      // Two panels share one portal: the through sign sits over the left lanes, the turn-off over the right.
      const level = Math.max(this.at(f, p.side * edge, 0)[1], this.at(f, p.side * 3, 0)[1])
      const right = p.over > 0, d = right ? edge - 3.2 - p.sign.w / 2 + 1.4 : 3 + p.sign.w / 2 + 0.6
      const c = this.at(f, p.side * d, 0), y = level + p.height + p.sign.h / 2
      show(c[0] - facing[0] * 0.24, y, c[2] - facing[1] * 0.24)
      if (!right) return
      const post = (e: number) => this.at(f, p.side * e, -0.3), a = post(edge + 1.7 + road.apron(p.s, p.side)), i = post(0)
      const top = level + p.height + 2.2
      for (const q of [a, i]) b.box(q[0], q[1], q[2], 0.19, top + 0.45 - q[1], 0.19, yaw, STEEL)
      const mid: V3 = [(a[0] + i[0]) / 2, 0, (a[2] + i[2]) / 2], half = Math.hypot(a[0] - i[0], a[2] - i[2]) / 2
      for (const h of [0.35, -1.5]) for (const w of [0, 0.5]) b.box(mid[0] + facing[0] * w, top + h, mid[2] + facing[1] * w, half + 0.2, 0.13, 0.065, yaw, STEEL)
      for (let k = 0; k <= 12; k++) { const t = k / 12, x = a[0] + (i[0] - a[0]) * t, z = a[2] + (i[2] - a[2]) * t; b.box(x + facing[0] * 0.25, top - 1.5, z + facing[1] * 0.25, 0.04, 1.9, 0.25, yaw, STEEL) }
      return
    }
    const over = p.pole ? p.over : p.over + p.sign.w / 2 - 1.4, d = p.side * (edge + over + (p.gore && road.apron(p.s, p.side) > 11.5 ? 0 : road.apron(p.s, p.side))), x = f.x + f.tz * d, z = f.z - f.tx * d
    const foot = terrain.ground(x, z, { s: p.s, d }), y = Math.max(foot, this.at(f, p.side * edge, 0)[1] - 0.4) + p.height + p.sign.h / 2
    show(x, y, z)
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), posts = p.pole ? [0] : [-0.3, 0.3]
    for (const q of posts) {
      const px = x + rx * p.sign.w * q + facing[0] * 0.09, pz = z + rz * p.sign.w * q + facing[1] * 0.09, py = terrain.ground(px, pz)
      const r = p.pole ? 0.035 : 0.075
      b.box(px, py - 0.4, pz, r, y + p.sign.h * 0.46 - py + 0.4, r, yaw, STEEL)
    }
    // Plain back so that the panel is solid from behind.
    if (!p.sign.round) b.box(x + facing[0] * 0.035, y - p.sign.h * 0.49, z + facing[1] * 0.035, p.sign.w * 0.488, p.sign.h * 0.98, 0.02, yaw, STEEL)
  }

  /** Walls, roof and lamps over both carriageways, for the part of a tunnel that lies in one chunk. */
  private tunnel(from: number, to: number, s0: number, s1: number, b: Builder) {
    const { road } = this, a = Math.max(from, s0), z = Math.min(to, s1), n = Math.max(1, Math.ceil((z - a) / STEP)), steps: Frame[] = []
    for (let i = 0; i <= n; i++) steps.push(road.frame(a + (z - a) * i / n, {} as Frame))
    const wall = (f: Frame) => road.edge(f.lanes) + TUNNEL.wall, top = TUNNEL.height
    const strip = (section: (f: Frame) => [number, number][], paint: Paint) => b.sweep(steps.map(f => section(f).map(([d, h]) => this.at(f, d, h))), paint, false)
    for (const side of [1, -1]) {
      // Inside: a kerb, a light band as in most German tunnels, and plain concrete above it.
      strip(f => [[side * (wall(f) - 0.35), -0.3], [side * (wall(f) - 0.35), 0.22], [side * wall(f), 0.24]], CONCRETE)
      strip(f => [[side * wall(f), 0.2], [side * wall(f), 3.1]], TILES)
      strip(f => [[side * wall(f), 3.1], [side * wall(f), top - 0.7], [side * (wall(f) - 0.7), top], [side * 0.3, top]], CONCRETE)
      strip(f => [[side * 0.3, top], [side * 0.3, 3.1]], CONCRETE)
      strip(f => [[side * 0.3, 3.1], [side * 0.3, 0.9]], TILES)
      // Outside: wall with a parapet.
      strip(f => [[side * (wall(f) + 0.6), -4], [side * (wall(f) + 0.6), top + 1.2], [side * (wall(f) + 0.25), top + 1.2], [side * (wall(f) + 0.25), top + 0.6]], CONCRETE)
    }
    strip(f => [[-wall(f) - 0.25, top + 0.6], [wall(f) + 0.25, top + 0.6]], CONCRETE)
    // Portals: the cut through walls and roof, with a raised edge above the road.
    for (const end of [from, to]) if (end >= a && end <= z) {
      const f = road.frame(end), w = wall(f), h = top + 1.6, yaw = Math.atan2(f.tx, f.tz)
      const face = (l: number, r: number, low: number, high: number) => {
        const p = [this.at(f, l, low), this.at(f, r, low), this.at(f, r, high), this.at(f, l, high)]; b.quad(p[0], p[1], p[2], p[3], CONCRETE)
      }
      face(-w - 0.6, -w, -4, top); face(w, w + 0.6, -4, top); face(-0.3, 0.3, -0.3, top)
      const c = this.at(f, 0, top); b.box(c[0], c[1], c[2], w + 0.9, h - top, 0.45, yaw, CONCRETE)
    }
    // Lamps over both carriageways, closer together behind the portals where eyes have to adapt.
    for (let s = Math.ceil(a / LAMPS) * LAMPS; s < z; s += LAMPS) for (const side of [1, -1]) {
      const f = road.frame(s), q = this.at(f, side * (road.edge(f.lanes) * 0.5 + 0.5), top - 0.16), yaw = Math.atan2(f.tx, f.tz), near = Math.min(s - from, to - s) < 70
      b.box(q[0], q[1] + 0.06, q[2], 0.24, 0.1, near ? 2.6 : 1.5, yaw, STEEL); b.box(q[0], q[1], q[2], 0.17, 0.06, near ? 2.5 : 1.4, yaw, LAMP)
    }
  }

  private bridge(o: { s: number; skew: number; width: number }, b: Builder, slope: Builder) {
    const { road, terrain } = this, f = road.frame(o.s, {} as Frame), edge = road.edge(f.lanes)
    const skew = clamp(o.skew, 40, 90) * Math.PI / 180, along = Math.atan2(f.tx, f.tz) + skew
    const ux = Math.sin(along), uz = Math.cos(along), rx = Math.cos(along), rz = -Math.sin(along), hw = o.width / 2 + 0.9
    const top = f.y + Math.max(Road.crossfall(f.bank, edge), Road.crossfall(f.bank, -edge)) + 6.6, half = (edge + 7.5) / Math.sin(skew)
    const p = (t: number, w: number, y: number): V3 => [f.x + ux * t + rx * w, y, f.z + uz * t + rz * w]
    // Deck with a shallow camber: slab, edge beams and girders.
    const N = 10, rise = (t: number) => top + 0.5 * (1 - (t / half) ** 2)
    const rows = Array.from({ length: N + 1 }, (_, i) => -half + 2 * half * i / N)
    const sweep = (section: [number, number][], paint = CONCRETE) => b.sweep(rows.map(t => section.map(([w, h]) => p(t, w, rise(t) + h))), paint, false)
    sweep([[-hw, 0], [-hw, -0.45], [-hw + 0.7, -0.5], [-hw + 0.8, -1.25], [-hw + 1.5, -1.25], [-hw + 1.6, -0.5], [hw - 1.6, -0.5], [hw - 1.5, -1.25], [hw - 0.8, -1.25], [hw - 0.7, -0.5], [hw, -0.45], [hw, 0.22], [hw - 0.4, 0.22], [hw - 0.4, 0.02]].map(([w, h]) => [w, h]))
    sweep([[-hw + 0.4, 0.02], [-hw + 0.4, 0.22], [-hw, 0.22], [-hw, 0]])
    sweep([[hw - 0.4, 0.02], [-hw + 0.4, 0.02]], ASPHALT)
    for (const side of [-1, 1]) {
      const w = side * (hw - 0.14)
      for (const h of [0.55, 0.85, 1.2]) sweep([[w - 0.025, h], [w + 0.025, h], [w + 0.025, h + 0.05], [w - 0.025, h + 0.05], [w - 0.025, h]], STEEL)
      for (let t = -half; t <= half; t += 2) { const q = p(t, w, rise(t) + 0.2); b.box(q[0], q[1], q[2], 0.03, 1.05, 0.03, along, STEEL) }
    }
    // Round piers beside both shoulders and in the central reserve.
    const pier = (d: number) => {
      const t = d / Math.sin(skew), g = road.frame(o.s), y0 = g.y - 1.2
      for (const w of o.width > 8 ? [-hw + 1.6, 0, hw - 1.6] : [-hw + 1.7, hw - 1.7]) {
        const q = p(t, w, 0), h = rise(t) - 1.25 - y0
        b.pillar(q[0], y0, q[2], 0.36, h, CONCRETE)
      }
    }
    pier(0); if (f.lanes > 2.5) { pier(edge + 2.4); pier(-edge - 2.4) }
    // Abutments, then banks that carry the crossing road down to the land.
    for (const side of [-1, 1]) {
      const t0 = side * half, q = p(t0 + side * 0.6, 0, 0), foot = Math.min(f.y - 1, terrain.ground(q[0], q[2]) - 1)
      b.box(q[0], foot, q[2], hw + 0.3, rise(t0) - 0.02 - foot, 0.7, along, CONCRETE)
      const bank: V3[][] = [], strip: V3[][] = []
      for (let k = 0, t = 0; k < 26; k++, t += 8) {
        const y = top - 0.02 - Math.min(t, 40) ** 2 * 0.0006 - Math.max(0, t - 40) * 0.05, c = p(t0 + side * t, 0, 0), gy = terrain.ground(c[0], c[2])
        const h = y - gy, reach = hw + 0.8 + Math.max(0, h + 1) * 1.6
        bank.push([[-reach, y - Math.max(0, h + 1)], [-hw - 0.8, y - 0.1], [hw + 0.8, y - 0.1], [reach, y - Math.max(0, h + 1)]].map(([w, yy]) => p(t0 + side * t, w * side, yy)))
        strip.push([[-o.width / 2, y], [o.width / 2, y]].map(([w, yy]) => p(t0 + side * t, w * side, Math.max(yy, gy + 0.05))))
        if (h < -0.4) break
      }
      slope.sweep(bank, CONCRETE, false)
      // A cone of earth in front of the abutment.
      const nose = p(t0 - side * 4.6, 0, 0), ny = terrain.ground(nose[0], nose[2]) - 0.3
      slope.sweep([[p(t0 + side * 0.5, -(hw + 4) * side, rise(t0) - 3.4), p(t0 + side * 0.5, (hw + 4) * side, rise(t0) - 3.4)], [p(t0 - side * 4.6, -(hw + 6) * side, ny), p(t0 - side * 4.6, (hw + 6) * side, ny)]], CONCRETE, false)
      b.sweep(strip, ASPHALT, false)
    }
  }
}
