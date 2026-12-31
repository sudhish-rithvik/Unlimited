import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer'
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder'
import { Road, type Frame } from '../shared/road.ts'
import { CURTAIN, KINDS, PAINT, type Kind, type Traffic, type TrafficCar } from '../shared/traffic.ts'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'
import type { Stage } from './stage.ts'

const BODY: SurfaceCode = {
  attributes: { a_tint: 'vec4', a_lamps: 'vec4', a_map: 'vec2', a_hurt: 'vec4' },
  uniforms: { u_half: 'vec4' },
  varyings: { v_tint: 'vec4', v_lamps: 'vec4', v_map: 'vec4', v_hurt: 'float' },
  flags: ['OPEN'],
  functions: NOISE,
  position: `
vec4 bo_d = vec4(u_half.y - positionUpdated.z, u_half.y + positionUpdated.z, u_half.x + positionUpdated.x, u_half.x - positionUpdated.x);
vec4 bo_f = a_hurt * (1.0 - smoothstep(vec4(0.0), vec4(1.1, 1.1, 0.5, 0.5), bo_d)) * (1.0 - smoothstep(1.2, 2.4, positionUpdated.y));
float bo_w = 0.75 + 0.45 * sin(positionUpdated.x * 9.0 + positionUpdated.y * 7.0) * sin(positionUpdated.z * 11.0 - positionUpdated.y * 5.0);
positionUpdated = positionUpdated + vec3((bo_f.z - bo_f.w) * 0.2, 0.0, (bo_f.y - bo_f.x) * 0.5) * bo_w;
`,
  textures: ['t_bodyC', 't_bodyM'],
  world: 'v_tint = a_tint; v_lamps = a_lamps; v_map = vec4(a_map, positionUpdated.x, bo_d.x); v_hurt = clamp(bo_f.x + bo_f.y + bo_f.z + bo_f.w, 0.0, 1.0);\n',
  surface: `
vec4 bo_c = TEX(t_bodyC, v_map.xy);
vec4 bo_m = TEX(t_bodyM, v_map.xy);
#ifdef OPEN
if (bo_m.b < 0.085 && max(bo_m.r, bo_m.g) < 0.1 && normalW.y < 0.93) { discard; }
#endif
vec3 bo_a = pow(bo_c.rgb, vec3(2.2));
float bo_paint = bo_c.a;
surfaceAlbedo = mix(bo_a, bo_a * v_tint.rgb, bo_paint);
g_rough = clamp(bo_m.b, 0.04, 1.0);
g_metal = 0.0;
float bo_both = min(bo_m.r, bo_m.g);
// The side view of the lamp also falls on the inside of the wheel arch behind it, which must stay dark.
float bo_nose = 1.0 - smoothstep(0.62, 0.7, v_map.w);
float bo_head = max(bo_m.r - bo_both, 0.0) * mix(1.0, bo_nose, step(v_map.w, u_half.y));
float bo_tail = max(bo_m.g - bo_both, 0.0);
float bo_turn = mix(v_lamps.z, v_lamps.w, step(0.0, v_map.z));
float bo_n = vnoise(v_map.xy * 260.0) * 0.7 + vnoise(v_map.xy * 900.0) * 0.3;
float bo_s = smoothstep(1.0 - v_hurt * 0.42, 1.06 - v_hurt * 0.36, bo_n + v_hurt * 0.15) * step(0.02, v_hurt);
surfaceAlbedo = mix(surfaceAlbedo * (1.0 - v_hurt * 0.4), vec3(0.09), bo_s);
g_rough = mix(g_rough, 0.7, bo_s);
vec3 bo_g = normalize(cross(dFdx(WORLD), dFdy(WORLD)));
normalW = normalize(mix(normalW, bo_g * sign(dot(bo_g, normalW)), v_hurt * 0.7));
g_glow = bo_head * vec3(1.0, 0.94, 0.82) * v_lamps.x + bo_tail * vec3(1.0, 0.025, 0.012) * v_lamps.y + bo_both * vec3(1.0, 0.32, 0.02) * bo_turn;
g_glow = g_glow * (1.0 - smoothstep(0.3, 0.6, v_hurt));
`,
  globals: { g_glow: 'vec3' },
  final: 'finalColor = vec4(finalColor.rgb + g_glow, finalColor.a);\n',
}

/** Inside of each kind: windscreen, rear end, window sill and half width; roof, open rear window, front and rear seat backs. */
const CABIN: Record<Kind, [number[], number[]]> = {
  hatch: [[0.63, -1.79, 0.95, 0.7], [1.42, 1, -0.3, -1.15]],
  sedan: [[0.68, -1.23, 0.92, 0.72], [1.38, 1, -0.17, -0.97]],
  estate: [[0.69, -2.01, 0.93, 0.72], [1.4, 1, -0.16, -0.96]],
  suv: [[0.74, -1.97, 1.09, 0.75], [1.58, 1, -0.12, -0.92]],
  van: [[1.64, 0.6, 1.42, 0.85], [2.3, 0, 0.75, -20]],
  bus: [[6.1, -6, 1.3, 1.15], [2.85, 1, 4.9, -20]],
  truck: [[8.1, 6.2, 1.92, 1.15], [2.9, 0, 6.8, -20]],
}
/**
 * Windows of the nearer vehicles, drawn over the holes that the body leaves. The view ray is followed through the cabin:
 * it ends on a seat, a person or the trim, or leaves through a window on the other side and shows what is really there.
 */
const PANES: SurfaceCode = {
  ...BODY, flags: [], uniforms: { ...BODY.uniforms, u_cabA: 'vec4', u_cabB: 'vec4' },
  varyings: { ...BODY.varyings, v_ray: 'vec3', v_in: 'vec3' },
  functions: NOISE + `
float ball(vec3 start, vec3 way, vec3 mid, vec3 size) {
  vec3 o = (start - mid) / size;
  vec3 d = way / size;
  float a = dot(d, d);
  float b = dot(o, d);
  float q = b * b - a * (dot(o, o) - 1.0);
  return mix(99.0, (-b - sqrt(max(q, 0.0))) / a, step(0.0, q));
}
float seat(vec3 start, vec3 way, float at, float high, float x) {
  float t = (at - start.z) / way.z;
  vec3 p = start + way * t;
  float back = step(abs(p.x - x), 0.25) * step(p.y, high);
  float head = step(length((p.xy - vec2(x, high + 0.07)) / vec2(0.13, 0.1)), 1.0);
  return mix(99.0, t, max(back, head) * step(0.0, t));
}
`,
  world: BODY.world + `v_in = positionUpdated;
vec3 pn_w = WORLD - EYE;
v_ray = vec3(dot(finalWorld[0].xyz, pn_w), dot(finalWorld[1].xyz, pn_w), dot(finalWorld[2].xyz, pn_w));
`,
  surface: `
vec4 bo_c = TEX(t_bodyC, v_map.xy);
vec4 bo_m = TEX(t_bodyM, v_map.xy);
if (bo_m.b >= 0.085 || max(bo_m.r, bo_m.g) >= 0.1 || normalW.y >= 0.93) { discard; }
vec3 pn_d = normalize(v_ray) + vec3(0.00001, 0.00002, 0.00001);
vec3 pn_p = v_in;
float pn_sill = u_cabA.z;
float pn_x = u_cabA.w * 0.52;
vec3 pn_c = vec3(0.012);
float pn_tx = max(0.0, (u_cabA.w * sign(pn_d.x) - pn_p.x) / pn_d.x);
float pn_tz = max(0.0, (mix(u_cabA.y, u_cabA.x, step(0.0, pn_d.z)) - pn_p.z) / pn_d.z);
float pn_ty = max(0.0, (mix(pn_sill - 0.35, u_cabB.x, step(0.0, pn_d.y)) - pn_p.y) / pn_d.y);
float pn_t = min(pn_tx, min(pn_ty, pn_tz));
vec3 pn_e = pn_p + pn_d * pn_t;
float pn_open = step(pn_sill + 0.02, pn_e.y) * step(pn_t, pn_ty - 0.0001);
float pn_end = step(pn_tz, pn_tx);
float pn_post = step(0.05, abs(pn_e.z - u_cabB.z - 0.08)) * step(u_cabA.y + 0.12, pn_e.z);
pn_open = pn_open * mix(pn_post, max(step(0.0, pn_d.z), u_cabB.y), pn_end);
float pn_s = min(seat(pn_p, pn_d, u_cabB.z, pn_sill + 0.2, pn_x), seat(pn_p, pn_d, u_cabB.z, pn_sill + 0.2, -pn_x));
pn_s = min(pn_s, min(seat(pn_p, pn_d, u_cabB.w, pn_sill + 0.12, pn_x), seat(pn_p, pn_d, u_cabB.w, pn_sill + 0.12, -pn_x)));
if (pn_s < pn_t) { pn_t = pn_s; pn_open = 0.0; pn_c = vec3(0.03, 0.03, 0.032); }
float pn_id = v_tint.a;
vec3 pn_m = vec3(-pn_x, pn_sill + 0.21, u_cabB.z + 0.17);
float pn_h = ball(pn_p, pn_d, pn_m, vec3(0.085, 0.125, 0.105));
float pn_b = ball(pn_p, pn_d, pn_m - vec3(0.0, 0.36, 0.02), vec3(0.23, 0.27, 0.14));
if (fract(pn_id * 7.31) > 0.55) {
  pn_m = vec3(pn_x, pn_sill + 0.18, u_cabB.z + 0.17);
  pn_h = min(pn_h, ball(pn_p, pn_d, pn_m, vec3(0.085, 0.125, 0.105)));
  pn_b = min(pn_b, ball(pn_p, pn_d, pn_m - vec3(0.0, 0.36, 0.02), vec3(0.22, 0.27, 0.14)));
}
if (pn_b > 0.0 && pn_b < pn_t) { pn_t = pn_b; pn_open = 0.0; pn_c = mix(vec3(0.03, 0.045, 0.08), vec3(0.16, 0.13, 0.11), fract(pn_id * 3.7)); }
if (pn_h > 0.0 && pn_h < pn_t) {
  pn_t = pn_h; pn_open = 0.0;
  vec3 pn_q = pn_p + pn_d * pn_h - pn_m;
  pn_c = mix(mix(vec3(0.36, 0.2, 0.13), vec3(0.12, 0.06, 0.035), fract(pn_id * 5.3)), vec3(0.025, 0.018, 0.012), step(0.02, pn_q.y - pn_q.z * 0.6));
}
surfaceAlbedo = pn_c * 0.6;
alpha = mix(1.0, 0.42, pn_open);
g_rough = 0.05;
g_metal = 0.0;
g_glow = vec3(0.0);
`,
}
const WHEEL: SurfaceCode = {
  attributes: { a_shade: 'vec4' }, varyings: { v_shade: 'vec4' }, world: 'v_shade = a_shade;\n',
  surface: 'surfaceAlbedo = v_shade.rgb;\ng_metal = smoothstep(0.12, 0.3, v_shade.g) * 0.7;\ng_rough = mix(0.85, 0.4, g_metal);\n',
}
/** Soft dark patch that grounds each vehicle where the shadow map is too coarse. */
const CONTACT: SurfaceCode = {
  attributes: { a_spot: 'vec2' }, varyings: { v_spot: 'vec2' }, world: 'v_spot = a_spot;\n',
  surface: `
vec2 co_p = abs(v_spot);
float co_e = max(co_p.x, 0.0);
float co_a = (1.0 - smoothstep(0.55, 1.0, co_e)) * (1.0 - smoothstep(0.78, 1.0, co_p.y));
surfaceAlbedo = vec3(0.0);
alpha = co_a * 0.72;
g_ao = 0.0;
`,
}

/** Light of the low beams on the road, drawn as one soft patch ahead of each car. */
const POOL: SurfaceCode = {
  attributes: { a_spot: 'vec2' }, varyings: { v_spot: 'vec2' }, world: 'v_spot = a_spot;\n',
  surface: `
float po_y = v_spot.y * 0.5 + 0.5;
float po_w = v_spot.x / (0.25 + 0.75 * po_y);
surfaceAlbedo = vec3(0.0);
alpha = exp(-po_w * po_w * 3.5) * smoothstep(0.0, 0.12, po_y) * (1.0 - smoothstep(0.35, 1.0, po_y)) * (1.0 - smoothstep(0.8, 1.0, abs(v_spot.x)));
`,
}

type Batch = { mesh: Mesh; matrix: Float32Array; tint?: Float32Array; lamps?: Float32Array; hurt?: Float32Array; count: number }
const MAX = 160

/** Draws all traffic with one instanced mesh per vehicle type and detail level. */
export class TrafficView {
  private readonly batches = new Map<string, Batch>()
  private readonly tints = new Map<string, [number, number, number]>()
  private readonly stage: Stage
  private readonly road: Road
  private readonly spin = new Map<number, number>()

  static async create(stage: Stage, road: Road) {
    const source = await LoadAssetContainerAsync('/models/traffic.glb', stage.scene)
    const view = new TrafficView(stage, road)
    const materials = new Map<Kind, PBRMaterial>(), holed = new Map<Kind, [PBRMaterial, PBRMaterial]>()
    // The simplest quality keeps the windows painted on, and so do vehicles far away.
    const clear = stage.spec.clearWindows
    for (const kind of Object.keys(KINDS) as Kind[]) {
      const sheets = { t_bodyC: stage.texture(`traffic/${kind}_c.webp`, { invertY: false }), t_bodyM: stage.texture(`traffic/${kind}_m.jpg`, { invertY: false }) }
      const half = (ub: UniformBuffer) => ub.updateFloat4('u_half', KINDS[kind].width / 2, KINDS[kind].length / 2, 0, 0)
      const painted = (open: boolean) => {
        const m = stage.material('traffic')
        new Surface(m, 'traffic', BODY, sheets, half).setFlag('OPEN', open)
        m.clearCoat.isEnabled = stage.spec.msaa > 1; m.clearCoat.intensity = 0.7; m.clearCoat.roughness = 0.06
        return m
      }
      materials.set(kind, painted(false))
      if (!clear) continue
      const pane = stage.material('panes'), [a, b] = CABIN[kind]
      pane.transparencyMode = 2; pane.alpha = 0.99
      new Surface(pane, 'panes', PANES, sheets, ub => { half(ub); ub.updateFloat4('u_cabA', a[0], a[1], a[2], a[3]); ub.updateFloat4('u_cabB', b[0], b[1], b[2], b[3]) })
      holed.set(kind, [painted(true), pane])
    }
    const wheel = stage.material('wheel')
    new Surface(wheel, 'wheel', WHEEL)
    source.addAllToScene()
    for (const mesh of [...source.meshes]) {
      if (!(mesh instanceof Mesh) || !mesh.getTotalVertices()) continue
      const name = mesh.name
      mesh.computeWorldMatrix(true); mesh.setParent(null); mesh.bakeCurrentTransformIntoVertices()
      if (name.startsWith('wheel')) {
        const colours = mesh.getVerticesData('color')!, n = mesh.getTotalVertices(), four = new Float32Array(n * 4), size = colours.length / n
        for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) four[i * 4 + c] = colours[i * size + c]; four[i * 4 + 3] = 1 }
        mesh.setVerticesData('a_shade', four, false, 4); mesh.useVertexColors = false
        // Colours with an alpha part would make the engine draw the wheels as see-through, without depth.
        mesh.hasVertexAlpha = false
        mesh.material = wheel
      } else {
        mesh.setVerticesData('a_map', mesh.getVerticesData('uv')!, false, 2)
        const kind = name.split('_')[0] as Kind, open = name.endsWith('_0') ? holed.get(kind) : undefined
        mesh.material = open?.[0] ?? materials.get(kind)!
        if (open) {
          const panes = mesh.clone(`${kind}_panes`)
          panes.makeGeometryUnique(); panes.material = open[1]; panes.alphaIndex = 5
          view.add(`${kind}_panes`, panes, true, MAX)
        }
      }
      view.add(name, mesh, !name.startsWith('wheel'), name.startsWith('wheel') ? MAX * 10 : MAX)
      // Near and middle distance models both cast shadows; the cascades end before the far ones matter.
      stage.cast(mesh)
    }
    const spot = CreateGround('contact', { width: 2, height: 2, subdivisions: 1 }, stage.scene)
    const uv = spot.getVerticesData('position')!, at = new Float32Array(uv.length / 3 * 2)
    for (let i = 0; i < at.length / 2; i++) { at[i * 2] = uv[i * 3]; at[i * 2 + 1] = uv[i * 3 + 2] }
    spot.setVerticesData('a_spot', at, false, 2)
    const dark = stage.material('contact')
    dark.albedoColor = Color3.Black(); dark.transparencyMode = 2; dark.alpha = 0.99; dark.metallicF0Factor = 0; dark.zOffset = -2; dark.disableLighting = true
    dark.environmentIntensity = 0
    new Surface(dark, 'contact', CONTACT)
    spot.material = dark
    view.add('contact', spot, false, MAX * 2)
    const pool = spot.clone('pool'), lit = stage.material('pool'); pool.makeGeometryUnique(); pool.setVerticesData('a_spot', at, false, 2)
    lit.albedoColor = Color3.Black(); lit.transparencyMode = 2; lit.alpha = 0.99; lit.alphaMode = 1; lit.metallicF0Factor = 0; lit.zOffset = -3; lit.disableLighting = true; lit.environmentIntensity = 0
    lit.emissiveColor = new Color3(1, 0.92, 0.8); lit.emissiveIntensity = 0.3
    new Surface(lit, 'pool', POOL); pool.material = lit
    view.add('pool', pool, false, MAX)
    return view
  }

  private constructor(stage: Stage, road: Road) { this.stage = stage; this.road = road }

  private add(name: string, mesh: Mesh, painted: boolean, max: number) {
    mesh.parent = this.stage.world; mesh.isPickable = false; mesh.receiveShadows = true; mesh.alwaysSelectAsActiveMesh = true
    const b: Batch = { mesh, matrix: new Float32Array(max * 16), count: 0 }
    mesh.thinInstanceSetBuffer('matrix', b.matrix, 16, false)
    if (painted) {
      b.tint = new Float32Array(max * 4); b.lamps = new Float32Array(max * 4); b.hurt = new Float32Array(max * 4)
      mesh.thinInstanceSetBuffer('a_hurt', b.hurt, 4, false)
      mesh.thinInstanceSetBuffer('a_tint', b.tint, 4, false); mesh.thinInstanceSetBuffer('a_lamps', b.lamps, 4, false)
    }
    mesh.thinInstanceCount = 0
    this.batches.set(name, b)
  }

  private tint(hex: string) {
    let t = this.tints.get(hex)
    if (!t) { const c = Color3.FromHexString(hex).toLinearSpace(); t = [c.r, c.g, c.b]; this.tints.set(hex, t) }
    return t
  }

  /** `lead` is how far, in seconds, to draw ahead of the last simulation step. */
  update(traffic: Traffic, eye: { x: number; z: number }, extra: { x: number; y: number; z: number; yaw: number; length: number; width: number }[], lead: number, time: number, dt: number) {
    const ax = Math.round(eye.x / 64) * 64, az = Math.round(eye.z / 64) * 64, night = this.stage.dark
    for (const b of this.batches.values()) { b.count = 0; b.mesh.position.set(ax, 0, az) }
    const contact = this.batches.get('contact')!
    const ground = (x: number, y: number, z: number, yaw: number, length: number, width: number, nx: number, nz: number) => {
      const s = Math.sin(yaw), c = Math.cos(yaw)
      write(contact.matrix, contact.count++, c * width, -s * width, s * length, c * length, x - ax, y + 0.012, z - az, -(nx * c - nz * s) * width, -(nx * s + nz * c) * length)
    }
    const pool = this.batches.get('pool')!, dark = this.stage.sky === 'night'
    for (const car of traffic.cars) {
      const b = traffic.body(car), spec = KINDS[car.kind]
      const x = b.x + (car.loose ? 0 : b.vx * lead), z = b.z + (car.loose ? 0 : b.vz * lead)
      const far = Math.hypot(x - eye.x, z - eye.z)
      const f = this.road.frame(car.s + (car.loose ? 0 : car.v * car.dir * lead), frame)
      const u = car.d >= 0 ? 1 : -1, fall = Road.crossfall(f.bank, car.d) / Math.max(1, Math.abs(car.d)) * u
      const y = f.y + fall * car.d
      const lod = far < 85 ? 0 : 1, body = this.batches.get(`${car.kind}_${lod}`)
      if (!body || body.count >= MAX) continue
      const s = Math.sin(b.yaw), c = Math.cos(b.yaw)
      // Rise along the body's forward and right directions, from road grade and crossfall.
      const right = fall * (c * f.tz + s * f.tx) + f.grade * (c * f.tx - s * f.tz), ahead = f.grade * (s * f.tx + c * f.tz) + fall * (s * f.tz - c * f.tx)
      const sway = car.loose ? 0 : Math.sin(time * 1.3 + car.id) * 0.0025
      const i = body.count++
      write(body.matrix, i, c, -s, s, c, x - ax, y, z - az, right + sway, ahead)
      body.tint!.set(this.tint((car.kind === 'truck' ? CURTAIN : PAINT)[car.paint]), i * 4)
      body.tint![i * 4 + 3] = car.id * 0.618 % 1
      const blink = time * 1.5 % 1 < 0.5 ? 1 : 0, hazard = car.loose ? 1 : 0
      body.lamps!.set([night ? 9 : 2.2, car.brake ? 8 : night ? 2.4 : 0.12, (car.signal < 0 || hazard ? 6 : 0) * blink, (car.signal > 0 || hazard ? 6 : 0) * blink], i * 4)
      body.hurt!.set(car.harm ?? WHOLE, i * 4)
      if (dark && far < 420 && !car.loose && pool.count < MAX) { const l = spec.length / 2 + 13; write(pool.matrix, pool.count++, c * 5.5, -s * 5.5, s * 13, c * 13, x + s * l - ax, y + ahead * l + 0.03, z + c * l - az, right * 5.5, ahead * 13) }
      if (far < 260) {
        ground(x, y, z, b.yaw, spec.length / 2 + 0.25, spec.width / 2 + 0.22, right, ahead)
        const turned = (this.spin.get(car.id) ?? 0) + Math.hypot(b.vx, b.vz) / spec.radius * dt
        this.spin.set(car.id, turned % (Math.PI * 200))
        const heavy = spec.length > 10, wheels = this.batches.get(`${heavy ? 'wheel_truck' : 'wheel_car'}_${lod}`)!, k = spec.radius / (heavy ? 0.5 : 0.33)
        for (const from of spec.wheels) for (const side of [-1, 1]) {
          const lz = spec.length / 2 - from, lx = side * (spec.width / 2 - (heavy ? 0.2 : 0.13))
          wheelMatrix(wheels.matrix, wheels.count++, c, s, turned, k, -side, x - ax + c * lx + s * lz, y + spec.radius + right * lx + ahead * lz, z - az - s * lx + c * lz)
        }
      }
    }
    for (const e of extra) ground(e.x, e.y, e.z, e.yaw, e.length / 2 + 0.12, e.width / 2 + 0.05, 0, this.road.frame(this.road.project(e.x, e.z)?.s ?? 0, frame).grade)
    if (this.spin.size > 500) { const live = new Set(traffic.cars.map(c => c.id)); for (const id of this.spin.keys()) if (!live.has(id)) this.spin.delete(id) }
    for (const kind of Object.keys(KINDS)) {
      const body = this.batches.get(`${kind}_0`), panes = this.batches.get(`${kind}_panes`)
      if (!body || !panes) continue
      panes.count = body.count
      panes.matrix.set(body.matrix.subarray(0, body.count * 16))
      for (const k of ['tint', 'lamps', 'hurt'] as const) panes[k]!.set(body[k]!.subarray(0, body.count * 4))
    }
    for (const b of this.batches.values()) {
      b.mesh.setEnabled(b.count > 0)
      if (!b.count) continue
      b.mesh.thinInstanceCount = b.count
      b.mesh.thinInstanceBufferUpdated('matrix')
      if (b.tint) { b.mesh.thinInstanceBufferUpdated('a_tint'); b.mesh.thinInstanceBufferUpdated('a_lamps'); b.mesh.thinInstanceBufferUpdated('a_hurt') }
    }
  }
}
const frame = {} as Frame
const WHOLE = [0, 0, 0, 0]

/** Right and forward axes on the map plus their rise. */
function write(m: Float32Array, i: number, rx: number, rz: number, fx: number, fz: number, x: number, y: number, z: number, ry: number, fy: number) {
  const o = i * 16
  m[o] = rx; m[o + 1] = ry; m[o + 2] = rz; m[o + 3] = 0
  m[o + 4] = -ry * rx - fy * fx; m[o + 5] = 1; m[o + 6] = -ry * rz - fy * fz; m[o + 7] = 0
  m[o + 8] = fx; m[o + 9] = fy; m[o + 10] = fz; m[o + 11] = 0
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1
}
/** Wheel turning about its axle. The outer face of the loaded model points along local -x. */
function wheelMatrix(m: Float32Array, i: number, c: number, s: number, turned: number, k: number, side: number, x: number, y: number, z: number) {
  const o = i * 16, a = Math.cos(turned) * k, b = Math.sin(turned) * k
  m[o] = c * k * side; m[o + 1] = 0; m[o + 2] = -s * k * side; m[o + 3] = 0
  // Up and forward axes rotate forwards over the top.
  m[o + 4] = s * b; m[o + 5] = a; m[o + 6] = c * b; m[o + 7] = 0
  m[o + 8] = s * a * side; m[o + 9] = -b * side; m[o + 10] = c * a * side; m[o + 11] = 0
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1
}
