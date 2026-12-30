import type { Road } from './road.ts'

/** `weave` counts points in traffic for three minutes; `life` ends for a driver with the first hard contact. */
export type Run = 'sprint' | 'full' | 'weave' | 'life'
export const RUNS: Run[] = ['sprint', 'full', 'weave', 'life']
export const isRun = (v: unknown): v is Run => RUNS.includes(v as Run)
/** Runs whose results are ordered by the most points or metres, not by the shortest time. */
export const scored = (run: string) => run === 'weave' || run === 'life'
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
]
export const routeOf = (key: unknown) => ROUTES.find(r => r.key === key)

/** Start and finish of a race on a road. */
export function span(road: Road, run: Run): [number, number] {
  const start = routeOf(road.data.key)?.sprint ?? [300, Math.min(8300, road.length - 90)]
  return run === 'sprint' ? start : run === 'weave' ? [start[0], road.length - 90] : [300, road.length - 90]
}
/** Name under which times are kept. The A9 came first and has no prefix. */
export const board = (route: string, run: string) => route === 'a9' ? run : `${route}-${run}`
