import { clamp, smoothstep } from '../shared/math.ts'

/** Runs in the audio thread: eight cylinder pulses per two crank turns, shaped by two exhaust resonances. */
const WORKLET = `
class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'rpm', defaultValue: 850, automationRate: 'k-rate' }, { name: 'load', defaultValue: 0, automationRate: 'k-rate' }] }
  constructor() { super(); this.phase = 0; this.pulse = new Float32Array(8); this.rpm = 850; this.load = 0; this.a = [0, 0, 0, 0]; this.b = [0, 0, 0, 0]; this.lp = 0; this.dc = 0; this.last = 0; this.n = 0
    this.fire = [0, 1.02, 1.97, 3.03, 3.98, 5.05, 5.96, 7.01]; this.gain = [1, .86, .95, .8, 1.02, .9, .84, .97] }
  resonate(s, x, f, q) { const w = 2 * Math.PI * f / sampleRate, r = Math.exp(-w / (2 * q)); const y = x * (1 - r) + 2 * r * Math.cos(w) * s[0] - r * r * s[1]; s[1] = s[0]; s[0] = y; return y }
  process(_, outputs, p) {
    const out = outputs[0][0], rpm = p.rpm[0], load = p.load[0]
    for (let i = 0; i < out.length; i++) {
      this.rpm += (rpm - this.rpm) * .0012; this.load += (load - this.load) * .002
      const step = this.rpm / 60 / 2 / sampleRate; this.phase += step; if (this.phase >= 1) this.phase -= 1
      let x = 0; const at = this.phase * 8, width = .52 + .2 * (1 - this.load)
      for (let c = 0; c < 8; c++) { let d = at - this.fire[c]; if (d < 0) d += 8; if (d < 3) x += this.gain[c] * d / width * Math.exp(1 - d / width) * (d < width * 6 ? 1 : 0) }
      this.n = this.n * .82 + (Math.random() * 2 - 1) * .18
      const rough = this.n * (.25 + this.load * .9) * x
      x = (x - 1.1) * (.28 + .72 * this.load) + rough
      const f = this.rpm / 7200
      const low = this.resonate(this.a, x, 95 + 150 * f, 2.2), high = this.resonate(this.b, x, 420 + 900 * f, 1.6)
      let y = low * 5.5 + high * (1.2 + 3.4 * this.load) + x * .12 * this.load
      y = Math.tanh(y * (1 + this.load * 1.6)) * .6
      this.dc += (y - this.dc) * .0006; this.lp += (y - this.dc - this.lp) * (.25 + .5 * this.load)
      out[i] = this.lp
    }
    return true
  }
}
registerProcessor('engine', Engine)`

export type Sound = { cylinders: number; turbo: boolean; rpm: number; gear: number; load: number; speed: number; skid: number; inside: boolean; wet: number; rain: boolean; paved: boolean; tunnel: boolean; near: { distance: number; pan: number; speed: number; heavy: boolean }[] }

/** All sound is synthesised, so there are no recordings to license or load. */
export class Audio {
  private ctx?: AudioContext
  private master!: GainNode
  private engine?: AudioWorkletNode
  private engineGain!: GainNode
  private cabin!: BiquadFilterNode
  private echo!: GainNode
  private readonly noise: Record<string, { filter: BiquadFilterNode; gain: GainNode; pan?: StereoPannerNode }> = {}
  private buffer!: AudioBuffer
  volume = 0.7
  muted = false

  /** Must be called from a click or key press. */
  async start() {
    if (this.ctx) { await this.ctx.resume(); return }
    const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' })
    this.master = ctx.createGain(); this.master.gain.value = 0
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 6
    this.master.connect(limit).connect(ctx.destination)
    this.buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
    const d = this.buffer.getChannelData(0); let pink = 0
    for (let i = 0; i < d.length; i++) { pink = pink * 0.96 + (Math.random() * 2 - 1) * 0.12; d[i] = pink + (Math.random() * 2 - 1) * 0.18 }
    this.cabin = ctx.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 16000; this.cabin.connect(this.master)
    // Echo between tunnel walls: noise that dies away, duller towards its end.
    const room = ctx.createBuffer(2, ctx.sampleRate * 1.8, ctx.sampleRate)
    for (let c = 0; c < 2; c++) { const r = room.getChannelData(c); let dull = 0; for (let i = 0; i < r.length; i++) { const t = i / ctx.sampleRate; dull += (Math.random() * 2 - 1 - dull) * (0.75 * Math.exp(-t * 2.2) + 0.08); r[i] = dull * Math.exp(-t * 3.4) * (t < 0.012 ? 0 : 1) } }
    const hall = ctx.createConvolver(); hall.buffer = room; this.echo = ctx.createGain(); this.echo.gain.value = 0
    this.cabin.connect(this.echo).connect(hall).connect(this.master)
    for (const [name, type] of [['wind', 'bandpass'], ['road', 'lowpass'], ['skid', 'bandpass'], ['pass0', 'bandpass'], ['pass1', 'bandpass'], ['rain', 'highpass'], ['turbo', 'bandpass']] as const) {
      const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
      src.buffer = this.buffer; src.loop = true; src.loopStart = 0; filter.type = type; gain.gain.value = 0
      src.connect(filter).connect(gain)
      const pan = name.startsWith('pass') ? ctx.createStereoPanner() : undefined
      if (pan) gain.connect(pan).connect(this.cabin); else gain.connect(this.cabin)
      src.start(0, Math.random() * 2)
      this.noise[name] = { filter, gain, pan }
    }
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0; this.engineGain.connect(this.cabin)
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url)
    this.engine = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [1] })
    this.engine.connect(this.engineGain)
  }

  update(s: Sound, playing: boolean) {
    const ctx = this.ctx
    if (!ctx || !this.engine) return
    const t = ctx.currentTime, set = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, t, k)
    set(this.master.gain, playing && !this.muted ? this.volume : 0, 0.08)
    set(this.engine.parameters.get('rpm')!, s.rpm * s.cylinders / 8, 0.01); set(this.engine.parameters.get('load')!, s.load, 0.03)
    set(this.engineGain.gain, (0.24 + 0.3 * s.load) * (s.inside ? 0.72 : 1))
    set(this.cabin.frequency, s.inside ? 2600 : 16000, 0.1)
    set(this.echo.gain, s.tunnel ? s.inside ? 0.35 : 0.6 : 0, 0.15)
    const fast = clamp(s.speed / 90, 0, 1)
    const { wind, road, skid, rain, turbo } = this.noise
    // Drops on the roof are duller than rain in the open.
    set(rain.filter.frequency, s.inside ? 700 : 2400, 0.1); set(rain.gain.gain, s.rain ? s.inside ? 0.5 : 0.3 : 0, 0.6)
    const boost = s.turbo ? clamp((s.rpm - 1800) / 4200, 0, 1) * s.load : 0
    set(turbo.filter.frequency, 2600 + 5200 * clamp(s.rpm / 7000, 0, 1), 0.12); turbo.filter.Q.value = 14; set(turbo.gain.gain, boost * 0.32, boost > 0.1 ? 0.25 : 0.05)
    if (s.gear !== this.gear) { if (this.gear !== undefined && s.speed > 3) this.shift(); this.gear = s.gear }
    set(wind.filter.frequency, 380 + 900 * fast); wind.filter.Q.value = 0.5; set(wind.gain.gain, fast ** 2 * 0.75)
    set(road.filter.frequency, (s.paved ? 180 : 420) + 460 * fast); set(road.gain.gain, smoothstep(1, 40, s.speed) * (s.paved ? 0.34 : 0.95) + s.wet * fast * 0.4)
    set(skid.filter.frequency, 850 + 260 * fast); skid.filter.Q.value = 7; set(skid.gain.gain, s.paved ? s.skid * 1.5 : 0, 0.03)
    for (let i = 0; i < 2; i++) {
      const n = this.noise[`pass${i}`], o = s.near[i]
      set(n.gain.gain, o ? clamp(9 / Math.max(5, o.distance), 0, 1.4) * smoothstep(3, 45, o.speed) * (o.heavy ? 1.1 : 0.7) : 0, 0.05)
      if (o) { set(n.filter.frequency, (o.heavy ? 240 : 420) + o.speed * 7); n.filter.Q.value = 0.7; set(n.pan!.pan, clamp(o.pan, -0.9, 0.9)) }
    }
  }

  private gear?: number
  /** Short thump of the gearbox. */
  private shift() {
    const ctx = this.ctx
    if (!ctx || this.muted) return
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'triangle'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.08)
    g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1); o.connect(g).connect(this.cabin); o.start(t); o.stop(t + 0.12)
  }

  /** Two-tone horn. */
  horn() {
    const ctx = this.ctx
    if (!ctx || this.muted) return
    const t = ctx.currentTime, g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.02); g.gain.setValueAtTime(0.16, t + 0.42); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
    for (const hz of [415, 523]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(f); o.start(t); o.stop(t + 0.55) }
    f.connect(g).connect(this.cabin)
  }

  /** Quiet tick for buttons. Menus are silent until a first click has started the sound. */
  tick() {
    const ctx = this.ctx
    if (!ctx || this.muted) return
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'sine'; o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.04)
    g.gain.setValueAtTime(0.09 * this.volume, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.06)
  }

  /** Metal and glass hit; `force` runs from 0 to about 1.5. */
  impact(force: number) {
    const ctx = this.ctx
    if (!ctx || this.muted) return
    const t = ctx.currentTime
    for (const [type, f, q, level, length] of [['lowpass', 170, 1, 1.9, 0.28], ['bandpass', 900, 2, 1.1, 0.22], ['highpass', 3200, 1, 0.5, 0.4]] as const) {
      const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain()
      src.buffer = this.buffer; filter.type = type; filter.frequency.value = f * (0.8 + Math.random() * 0.4); filter.Q.value = q
      g.gain.setValueAtTime(level * clamp(force, 0.08, 1.3), t); g.gain.exponentialRampToValueAtTime(0.001, t + length * (0.6 + force))
      src.connect(filter).connect(g).connect(this.cabin); src.start(t, Math.random() * 2, length * 2.4)
    }
  }

  beep(high: boolean) {
    const ctx = this.ctx
    if (!ctx || this.muted) return
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime
    o.frequency.value = high ? 1046 : 523; o.type = 'triangle'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (high ? 0.7 : 0.25))
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.8)
  }
}
