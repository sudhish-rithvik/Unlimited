import type { Road } from './road.ts'
import type { Light } from './weather.ts'

/**
 * `trial` is the sprint on an empty road and `night` the sprint in the dark. `endure` is for distance in fifteen minutes.
 * `weave` counts points in traffic for three minutes. `life` ends for a driver with the first hard contact.
 * `convoy` is only for friends: it counts the distance they drive together.
 */
export type Run = 'sprint' | 'full' | 'trial' | 'night' | 'endure' | 'weave' | 'life' | 'convoy'
export const RUNS: Run[] = ['sprint', 'full', 'trial', 'night', 'endure', 'weave', 'life', 'convoy']
export const isRun = (v: unknown): v is Run => RUNS.includes(v as Run)
/** Runs whose results are ordered by the most points or metres, not by the shortest time. */
export const scored = (run: string) => run === 'weave' || run === 'life' || run === 'endure'
/** Length of an endurance run in seconds. */
export const ENDURE = 900
/** A convoy is together while its last car is at most this many metres behind the first. */
export const CONVOY = 250
export const lightOf = (run: string, light: Light): Light => run === 'night' ? 'night' : light
export const trafficOf = (run: string, density: number) => run === 'trial' ? 0 : density
/** With one life, a change of speed above this in m/s puts the car out, and so does falling this far behind the leader. */
export const LIFE = { contact: 2.5, behind: 1500 }
/** `sprint` is where the short race lies, in metres along the road. Distances shown in the menu come from the map itself. */
export type RouteInfo = { key: string; from: string; to: string; shield: string; sprint: [number, number]; about: string }

export const ROUTES: RouteInfo[] = [
  { key: 'a9', from: 'München', to: 'Nürnberg', shield: '9', sprint: [6900, 14900], about: 'through the Holledau hills' },
  { key: 'a8', from: 'München', to: 'Stuttgart', shield: '8', sprint: [28000, 36000], about: 'across the Swabian Jura' },
  { key: 'a3', from: 'Frankfurt', to: 'Köln', shield: '3', sprint: [6000, 14000], about: 'over the Taunus' },
  { key: 'a13', from: 'Berlin', to: 'Dresden', shield: '13', sprint: [6000, 14000], about: 'through the pine woods of Brandenburg' },
  { key: 'a1', from: 'Hamburg', to: 'Bremen', shield: '1', sprint: [6000, 14000], about: 'across the North German Plain' },
  { key: 'fm', from: 'Frankfurt', to: 'München', shield: '3', sprint: [12000, 20000], about: 'through the Spessart forest' },
  { key: 'a24', from: 'Berlin', to: 'Hamburg', shield: '24', sprint: [14000, 22000], about: 'through the Prignitz' },
  { key: 'bm', from: 'Berlin', to: 'München', shield: '9', sprint: [60000, 68000], about: 'over the Franconian Forest' },
  { key: 'hm', from: 'Hamburg', to: 'München', shield: '7', sprint: [60000, 68000], about: 'through the Kassel hills' },
]
export const routeOf = (key: unknown) => ROUTES.find(r => r.key === key)

/** Start and finish of a race on a road. */
export function span(road: Road, run: Run): [number, number] {
  const start = routeOf(road.data.key)?.sprint ?? [300, Math.min(8300, road.length - 90)]
  return run === 'sprint' || run === 'trial' || run === 'night' ? start : run === 'weave' ? [start[0], road.length - 90] : [300, road.length - 90]
}
/** Name under which times are kept. The A9 came first and has no prefix. */
export const board = (route: string, run: string) => route === 'a9' ? run : `${route}-${run}`
