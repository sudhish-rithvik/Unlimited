import { clamp } from '../shared/math.ts'
import { idleControls, type Controls } from '../shared/vehicle.ts'

export type Action = 'camera' | 'pause' | 'reset' | 'mute' | 'hud' | 'next'
const KEYS: Record<string, string> = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake', KeyE: 'up', KeyQ: 'down', KeyC: 'camera', KeyB: 'behind', Escape: 'pause', KeyP: 'pause', KeyR: 'reset', KeyM: 'mute', KeyH: 'hud', KeyN: 'next', Tab: 'next',
}

/** Keyboard and gamepad driving input. Keys are ramped so that a tap gives a small correction. */
export class Input {
  private readonly held = new Set<string>()
  private readonly pads = new Set<string>()
  private steer = 0
  private shift = 0
  private lookX = 0
  private lookY = 0
  onAction: (a: Action) => void = () => {}
  /** False while menus own the keyboard. */
  active = false
  source: 'keyboard' | 'gamepad' = 'keyboard'
  readonly controls: Controls = idleControls()
  look = { x: 0, y: 0, behind: false }

  constructor() {
    window.addEventListener('keydown', e => {
      const k = KEYS[e.code]
      if (!k || e.repeat || e.metaKey || e.ctrlKey || (e.target as HTMLElement)?.closest?.('input,select,textarea')) return
      if (this.active) e.preventDefault()
      this.source = 'keyboard'
      if (k === 'up') this.shift = 1; else if (k === 'down') this.shift = -1
      else if (k === 'camera' || k === 'pause' || k === 'reset' || k === 'mute' || k === 'hud' || k === 'next') this.onAction(k)
      else this.held.add(k)
    })
    window.addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) this.held.delete(k) })
    window.addEventListener('blur', () => this.held.clear())
  }

  private pressed(pad: Gamepad, index: number, name: string) {
    const down = pad.buttons[index]?.pressed ?? false, was = this.pads.has(name)
    if (down) this.pads.add(name); else this.pads.delete(name)
    return down && !was
  }

  /** Call once per simulation tick. */
  poll(dt: number, speed: number) {
    const c = this.controls, held = this.held
    const want = +held.has('right') - +held.has('left')
    const rate = want === 0 ? 5.5 : Math.sign(want) !== Math.sign(this.steer) && this.steer ? 7 : 2.6 - clamp(speed / 90, 0, 1)
    this.steer += clamp(want - this.steer, -rate * dt, rate * dt)
    c.throttle = +held.has('throttle'); c.brake = +held.has('brake'); c.steer = this.steer; c.handbrake = held.has('handbrake'); c.shift = this.shift
    this.shift = 0
    let lx = 0, ly = 0, behind = held.has('behind')
    const pad = navigator.getGamepads?.().find(p => p?.connected && p.mapping === 'standard')
    if (pad) {
      const dead = (v: number, d = 0.09) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d)
      const x = dead(pad.axes[0]), rt = pad.buttons[7]?.value ?? 0, lt = pad.buttons[6]?.value ?? 0
      if (Math.abs(x) + rt + lt > 0.05) this.source = 'gamepad'
      if (this.source === 'gamepad') {
        c.steer = Math.sign(x) * Math.abs(x) ** 1.6; c.throttle = rt; c.brake = lt; c.handbrake = pad.buttons[0]?.pressed ?? false
        if (this.pressed(pad, 2, 'down')) c.shift = -1
        if (this.pressed(pad, 1, 'up')) c.shift = 1
        lx = dead(pad.axes[2], 0.14); ly = dead(pad.axes[3], 0.14); behind ||= pad.buttons[11]?.pressed ?? false
      }
      if (this.pressed(pad, 3, 'camera')) this.onAction('camera')
      if (this.pressed(pad, 9, 'pause')) this.onAction('pause')
      if (this.pressed(pad, 8, 'reset')) this.onAction('reset')
    }
    this.lookX += (lx - this.lookX) * Math.min(1, dt * 10); this.lookY += (ly - this.lookY) * Math.min(1, dt * 10)
    this.look.x = this.lookX; this.look.y = this.lookY; this.look.behind = behind
    return c
  }

  rumble(strong: number, ms = 160) {
    const pad = this.source === 'gamepad' ? navigator.getGamepads?.().find(p => p?.connected) : undefined
    void pad?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(strong * 0.6, 0, 1) }).catch(() => {})
  }
}
