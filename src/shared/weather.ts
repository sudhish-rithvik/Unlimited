export type Weather = 'clear' | 'rain' | 'fog'
/** A light that can be shown; `cycle` runs from day into night and back while the clock runs. */
export type Shown = 'day' | 'evening' | 'sunset' | 'overcast' | 'night'
export type Light = Shown | 'cycle'
export const LIGHTS: Light[] = ['day', 'evening', 'sunset', 'overcast', 'night', 'cycle']

/** What the weather does to driving: `wet` lowers the grip, `pace` is how fast other traffic wants to go. */
export const WEATHER: Record<Weather, { wet: number; pace: number }> = {
  clear: { wet: 0, pace: 1 }, rain: { wet: 0.85, pace: 0.84 }, fog: { wet: 0.2, pace: 0.76 },
}
export const isWeather = (v: unknown): v is Weather => typeof v === 'string' && Object.hasOwn(WEATHER, v)
export const isLight = (v: unknown): v is Light => LIGHTS.includes(v as Light)

/** Seconds each light stays; the change to the next one takes `FADE` seconds. Sunset is used again as dawn. */
export const CYCLE: [Shown, number][] = [['day', 90], ['evening', 90], ['sunset', 50], ['night', 130], ['sunset', 40]]
export const FADE = 40
export const CYCLE_TIME = CYCLE.reduce((sum, [, stay]) => sum + stay + FADE, 0)
/** The changing light at a time on the clock: from one light towards another, 0 to 1. Everyone in a race shares the clock. */
export function lightAt(seconds: number): { from: Shown; to: Shown; mix: number } {
  let t = Math.max(0, seconds) % CYCLE_TIME
  for (let i = 0; i < CYCLE.length; i++) {
    const [from, stay] = CYCLE[i], to = CYCLE[(i + 1) % CYCLE.length][0]
    if (t < stay) return { from, to, mix: 0 }
    if (t < stay + FADE) return { from, to, mix: (t - stay) / FADE }
    t -= stay + FADE
  }
  return { from: 'day', to: 'day', mix: 0 }
}
