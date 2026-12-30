export type Weather = 'clear' | 'rain' | 'fog'
export type Light = 'day' | 'evening' | 'sunset' | 'overcast' | 'night'
export const LIGHTS: Light[] = ['day', 'evening', 'sunset', 'overcast', 'night']

/** What the weather does to driving: `wet` lowers the grip, `pace` is how fast other traffic wants to go. */
export const WEATHER: Record<Weather, { wet: number; pace: number }> = {
  clear: { wet: 0, pace: 1 }, rain: { wet: 0.85, pace: 0.84 }, fog: { wet: 0.2, pace: 0.76 },
}
export const isWeather = (v: unknown): v is Weather => typeof v === 'string' && Object.hasOwn(WEATHER, v)
export const isLight = (v: unknown): v is Light => LIGHTS.includes(v as Light)
