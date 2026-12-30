import type { CarSpec } from '../shared/vehicle.ts'
import type { Entry } from '../../server/times.ts'
import type { Run, Settings } from './game.ts'
import { PAINTS } from './heroCar.ts'
import { $, clock } from './hud.ts'
import { BINDABLE, DEFAULT_KEYS, keyName, type Bindable, type Input } from './input.ts'
import { endpoint } from './online.ts'

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', name = '') => { const n = document.createElement(tag); n.textContent = text; if (name) n.className = name; return n }

/** Garage: the car's data and its paint. The car itself stands behind the panel. */
export function garage(spec: CarSpec, settings: Settings, changed: () => void) {
  const power = Math.max(...spec.torque.map(([rpm, nm]) => nm * rpm / 9549)), pull = Math.max(...spec.torque.map(([, nm]) => nm))
  $('car-name').textContent = spec.name; $('car-kind').textContent = spec.category
  const rows: [string, string][] = [
    ['Power', `${Math.round(power)} kW (${Math.round(power * 1.35962)} PS)`], ['Torque', `${pull} Nm`], ['Weight', `${spec.mass.toLocaleString('de-DE')} kg`],
    ['Drive', { rwd: 'Rear wheels', fwd: 'Front wheels', awd: 'All wheels' }[spec.drive]], ['Gears', String(spec.gears.length)],
    ['0 to 100 km/h', `${spec.measured.to100.toFixed(1)} s`], ['0 to 200 km/h', `${spec.measured.to200.toFixed(1)} s`], ['100 to 0 km/h', `${Math.round(spec.measured.stop)} m`],
  ]
  $('car-data').replaceChildren(...rows.flatMap(([a, b]) => [node('dt', a), node('dd', b)]))
  const draw = () => $('paints').replaceChildren(...Object.entries(PAINTS).map(([name, colour]) => {
    const b = node('button', '', 'paint'); b.type = 'button'; b.style.background = colour; b.title = b.ariaLabel = name[0].toUpperCase() + name.slice(1); b.ariaPressed = String(settings.paint === name)
    b.onclick = () => { settings.paint = name as Settings['paint']; draw(); changed(); $('paints').querySelector<HTMLElement>('[aria-pressed=true]')?.focus() }
    return b
  }))
  draw()
}

/** Key settings. Choosing a key that is in use swaps the two actions. */
export function keySettings(input: Input, settings: Settings, changed: () => void) {
  const list = $('keys')
  const draw = () => {
    list.replaceChildren(...(Object.keys(BINDABLE) as Bindable[]).map(action => {
      const label = node('label', BINDABLE[action]), b = node('button', keyName(settings.keys[action]), 'key'); b.type = 'button'; b.dataset.key = action
      b.onclick = () => {
        b.textContent = 'Press a key'; b.classList.add('wait')
        const done = () => { window.removeEventListener('keydown', take, true); b.removeEventListener('blur', cancel) }
        const cancel = () => { done(); draw() }
        const take = (e: KeyboardEvent) => {
          e.preventDefault(); e.stopImmediatePropagation(); done()
          if (e.code !== 'Escape' && !/^(Digit[1-8]|Meta|Control|Alt|OS)/.test(e.code)) {
            const other = (Object.keys(BINDABLE) as Bindable[]).find(k => settings.keys[k] === e.code)
            if (other) settings.keys[other] = settings.keys[action]
            settings.keys[action] = e.code; input.bind(settings.keys); changed()
          }
          draw(); list.querySelector<HTMLElement>(`[data-key=${action}]`)?.focus()
        }
        window.addEventListener('keydown', take, true); b.addEventListener('blur', cancel)
      }
      label.append(b); return label
    }))
  }
  $('keys-reset').onclick = () => { Object.assign(settings.keys, DEFAULT_KEYS); input.bind(settings.keys); changed(); draw() }
  draw()
}

// Own best times stay in this browser. The server's list holds online races only, because it timed those itself.
type Own = { time: number; top: number; at: string }
const STORE = 'unlimited.times'
const read = (): Partial<Record<Run, Own[]>> => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Record<Run, Own[]>> } catch { return {} } }

/** Keeps a finish and returns true if it is the best one so far. */
export function keepTime(run: Run, time: number, top: number) {
  const all = read(), list = all[run] ?? [], best = !list.length || time < list[0].time
  all[run] = [...list, { time, top, at: new Date().toISOString().slice(0, 10) }].sort((a, b) => a.time - b.time).slice(0, 10)
  try { localStorage.setItem(STORE, JSON.stringify(all)) } catch { /* storage is optional */ }
  return best
}
export const bestTime = (run: Run) => read()[run]?.[0]?.time

const table = (body: HTMLElement, rows: string[][], empty: string) => {
  if (!rows.length) { const tr = node('tr'), td = node('td', empty); td.colSpan = 4; tr.append(td); body.replaceChildren(tr); return }
  body.replaceChildren(...rows.map((r, i) => { const tr = node('tr'); tr.append(node('td', String(i + 1)), ...r.map(c => node('td', c))); return tr }))
}
let asked = 0
export async function showTimes(run: Run) {
  const turn = ++asked
  for (const b of document.querySelectorAll<HTMLElement>('[data-times]')) b.ariaPressed = String(b.dataset.times === run)
  table($('times-own'), (read()[run] ?? []).map(t => [clock(t.time), `${Math.round(t.top * 3.6)} km/h`, t.at]), 'No finish yet.')
  table($('times-all'), [], 'Loading')
  try {
    const r = await fetch(`${endpoint}/api/times/${run}`); if (!r.ok) throw new Error(String(r.status))
    const list = await r.json() as Entry[]
    if (turn === asked) table($('times-all'), list.map(t => [t.name, clock(t.time), `${Math.round(t.top * 3.6)} km/h`]), 'No online finish yet.')
  } catch { if (turn === asked) table($('times-all'), [], 'The race server does not answer.') }
}
