import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial'
import { COVER, type Terrain } from '../shared/terrain.ts'
import type { Weather } from '../shared/weather.ts'
import { NOISE, Surface, type SurfaceCode } from './shader.ts'
import type { Stage } from './stage.ts'

/** Weather shared by all outdoor surfaces. */
export const weather: { wet: number; kind: Weather } = { wet: 0, kind: 'clear' }

/**
 * Fields, meadow, woodland floor and verges. Vertex colour carries cover weights: r crops, g forest,
 * b bare or built, a distance from the pavement edge (coded as 0.5 + metres / 80).
 */
const CODE: SurfaceCode = {
  attributes: { a_cover: 'vec4' },
  varyings: { v_cover: 'vec4', v_map: 'vec4' },
  uniforms: { u_ground: 'vec4' },
  textures: ['t_grassC', 't_grassN', 't_soilC', 't_meadowC', 't_forestC', 't_forestN'],
  functions: NOISE,
  world: `
v_cover = a_cover;
float gr_far = distance(worldPos.xyz, EYE);
float gr_lift = a_cover.y * a_cover.y * 14.0 * smoothstep(u_ground.w * 0.6, u_ground.w * 1.05, gr_far);
worldPos = worldPos + vec4(0.0, gr_lift, 0.0, 0.0);
v_map = vec4(worldPos.x + u_ground.x, worldPos.z + u_ground.y, gr_lift, gr_far);
`,
  surface: `
vec2 gr_p = v_map.xy;
vec2 gr_l = WORLD.xz;
float gr_far = v_map.w;
float gr_out = (v_cover.w - 0.5) * 80.0;
float gr_near = 1.0 - smoothstep(18.0, 95.0, gr_far);
float gr_n1 = vnoise(gr_p / 41.0);
float gr_n2 = vnoise(gr_p / 7.3 + 31.0);
float gr_n3 = vnoise(gr_p / 260.0 + 7.0);

vec3 gr_gA = TEX(t_grassC, gr_l / 2.0).rgb;
vec3 gr_gB = TEX(t_grassC, gr_l.yx / 16.0).rgb;
vec3 gr_mA = TEX(t_meadowC, gr_l / 4.0).rgb;
vec3 gr_mB = TEX(t_meadowC, gr_l.yx / 32.0).rgb;
vec3 gr_sA = TEX(t_soilC, gr_l / 4.0).rgb;
vec3 gr_fA = TEX(t_forestC, gr_l / 4.0).rgb;
vec3 gr_grass = mix(pow(gr_gB, vec3(2.2)), pow(gr_gA, vec3(2.2)), 0.35 + 0.4 * gr_near);
vec3 gr_meadow = mix(pow(gr_mB, vec3(2.2)), pow(gr_mA, vec3(2.2)), 0.35 + 0.4 * gr_near) * vec3(0.52, 0.66, 0.45);
vec3 gr_soil = pow(gr_sA, vec3(2.2)) * vec3(1.35, 1.4, 1.5);
vec3 gr_wood = pow(gr_fA, vec3(2.2));
gr_grass = gr_grass * mix(vec3(0.72, 0.8, 0.7), vec3(1.12, 1.02, 0.8), gr_n1);
gr_grass = mix(gr_grass, gr_meadow, smoothstep(0.35, 0.8, gr_n2 * 0.55 + gr_n3 * 0.45) * 0.75);

// Fields: a skewed brick pattern of plots, each with one crop.
vec2 gr_w = gr_p + (vec2(vnoise(gr_p / 420.0), vnoise(gr_p / 420.0 + 90.0)) - 0.5) * 120.0;
float gr_turn = floor(gr_w.y / 1500.0 + gr_w.x / 2600.0) * 0.55 + 0.35;
vec2 gr_r = vec2(gr_w.x * cos(gr_turn) - gr_w.y * sin(gr_turn), gr_w.x * sin(gr_turn) + gr_w.y * cos(gr_turn));
float gr_col = floor(gr_r.x / 130.0);
float gr_row = floor(gr_r.y / 310.0 + hash21(vec2(gr_col, 5.0)) * 3.0);
float gr_kind = hash21(vec2(gr_col + 0.5, gr_row * 1.7 + 0.5));
float gr_shade = 0.86 + 0.28 * hash21(vec2(gr_row + 9.0, gr_col * 2.3));
vec3 gr_wheat = mix(vec3(0.33, 0.245, 0.105), vec3(0.42, 0.31, 0.15), gr_mB.g);
vec3 gr_maize = mix(vec3(0.035, 0.075, 0.014), vec3(0.075, 0.13, 0.03), gr_gB.g * 1.6);
vec3 gr_field = mix(gr_wheat, gr_maize, smoothstep(0.33, 0.331, gr_kind));
gr_field = mix(gr_field, gr_grass * vec3(0.9, 1.1, 0.75), smoothstep(0.56, 0.561, gr_kind));
gr_field = mix(gr_field, gr_soil * 1.1, smoothstep(0.78, 0.781, gr_kind));
gr_field = mix(gr_field, vec3(0.24, 0.225, 0.075), smoothstep(0.92, 0.921, gr_kind));
float gr_line = abs(fract(gr_r.x / 21.0) - 0.5) * 21.0;
float gr_tram = 1.0 - smoothstep(0.25, 0.5, abs(gr_line - 0.95));
float gr_seen = 1.0 - smoothstep(150.0, 700.0, gr_far);
gr_field = gr_field * gr_shade * (1.0 - 0.45 * gr_tram * gr_seen);
gr_field = gr_field * (0.9 + 0.2 * (1.0 - smoothstep(20.0, 160.0, gr_far)) * sin(gr_r.x * 8.378));
float gr_edge = min(abs(fract(gr_r.x / 130.0) - 0.0), 1.0 - fract(gr_r.x / 130.0)) * 130.0;
gr_field = mix(gr_grass, gr_field, smoothstep(0.8, 1.8, gr_edge));

vec3 gr_canopy = mix(vec3(0.022, 0.04, 0.012), vec3(0.05, 0.075, 0.022), vnoise(gr_p / 9.0)) * (0.55 + 0.9 * vnoise(gr_p / 4.1)) * (0.75 + 0.5 * gr_n1);
gr_wood = gr_wood * vec3(0.42, 0.4, 0.34);
gr_wood = mix(gr_wood, gr_canopy, smoothstep(1.5, 8.0, v_map.z));
vec3 gr_bare = mix(gr_soil * vec3(1.9, 2.0, 2.2), vec3(0.2, 0.19, 0.17), 0.5) * (0.75 + 0.5 * gr_n2);

float gr_soft = (gr_n2 - 0.5) * 0.5;
float gr_fc = smoothstep(0.35, 0.65, v_cover.x + gr_soft * 0.6);
float gr_ff = smoothstep(0.3, 0.62, v_cover.y + gr_soft);
vec3 gr_a = mix(gr_grass, gr_field, gr_fc);
gr_a = mix(gr_a, gr_bare * vec3(0.8, 0.9, 0.7), smoothstep(0.45, 0.8, v_cover.z + gr_soft * 0.5) * 0.35);
gr_a = mix(gr_a, gr_wood, gr_ff);
// Gravel strip beside the hard shoulder and in the central reserve.
float gr_strip = 1.0 - smoothstep(0.35, 1.25, gr_out + (gr_n2 - 0.5) * 0.9);
gr_a = mix(gr_a, gr_bare, gr_strip * 0.85);

vec3 gr_nm = TEX(t_grassN, gr_l / 2.0).rgb;
vec3 gr_nf = TEX(t_forestN, gr_l / 4.0).rgb;
vec2 gr_bump = (mix(gr_nm.rg, gr_nf.rg, gr_ff) * 2.0 - 1.0) * gr_near * 0.9;
normalW = normalize(normalW + vec3(gr_bump.x, 0.0, gr_bump.y));
float gr_can = smoothstep(1.5, 8.0, v_map.z);
normalW = normalize(normalW + vec3(vnoise(gr_p / 5.0) - 0.5, 0.0, vnoise(gr_p / 5.0 + 17.0) - 0.5) * 1.3 * gr_can);
g_ao = mix(1.0, 0.45, gr_ff * (1.0 - gr_can));
surfaceAlbedo = gr_a * mix(1.0, 0.55, u_ground.z * 0.8);
g_rough = mix(0.96, 0.7, u_ground.z);
`,
}

export class Ground {
  readonly material: PBRMaterial
  constructor(stage: Stage) {
    const m = this.material = stage.material('ground')
    m.metallicF0Factor = 0.35
    const t = (f: string) => stage.texture(f, { aniso: Math.min(8, stage.spec.anisotropy) })
    new Surface(m, 'ground', CODE, {
      t_grassC: t('grass_c.jpg'), t_grassN: t('grass_n.jpg'), t_soilC: t('soil_c.jpg'), t_meadowC: t('meadow_c.jpg'), t_forestC: t('forest_c.jpg'), t_forestN: t('forest_n.jpg'),
    }, ub => ub.updateFloat4('u_ground', stage.origin.x, stage.origin.z, weather.wet, stage.spec.trees))
  }
}

/** Cover weights for one ground vertex. `out` is the distance from the pavement edge. */
export function coverWeights(terrain: Terrain, x: number, z: number, out: number, target: Float32Array, at: number) {
  // Verges are mown grass whatever the satellite map says underneath the road.
  const verge = out < 14 ? Math.max(0, (out - 9) / 5) : 1
  target[at] = verge ? terrain.coverShare(x, z, COVER.crop) * verge : 0
  target[at + 1] = verge ? terrain.coverShare(x, z, COVER.forest) * verge : 0
  target[at + 2] = verge ? (terrain.coverShare(x, z, COVER.built) + terrain.coverShare(x, z, COVER.bare)) * verge : 0
  target[at + 3] = 0.5 + Math.min(out, 30) / 80
}
