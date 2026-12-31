import { Track } from '../shared/ghost.ts'
import { CARS, carOf } from '../shared/vehicle.ts'
import type { Entry } from '../../server/times.ts'
import type { Run, Settings } from './game.ts'
import { board, scored } from '../shared/routes.ts'
import { PAINTS } from './heroCar.ts'
import { $, clock } from './hud.ts'
import { BINDABLE, DEFAULT_KEYS, keyName, type Bindable, type Input } from './input.ts'
import { endpoint } from './online.ts'

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', name = '') => { const n = document.createElement(tag); n.textContent = text; if (name) n.className = name; return n }

/** Garage: choice of car, its data and its paint. The car itself stands behind the panel. */
export function garage(settings: Settings, changed: () => void) {
  const show = () => {
    const spec = carOf(settings.car), power = Math.max(...spec.torque.map(([rpm, nm]) => nm * rpm / 9549)), pull = Math.max(...spec.torque.map(([, nm]) => nm))
    $('car-name').textContent = spec.name; $('car-kind').textContent = spec.category
    const rows: [string, string][] = [
      ['Power', `${Math.round(power)} kW (${Math.round(power * 1.35962)} PS)`], ['Torque', `${pull} Nm`], ['Weight', `${spec.mass.toLocaleString('de-DE')} kg`],
      ['Drive', { rwd: 'Rear wheels', fwd: 'Front wheels', awd: 'All wheels' }[spec.drive]], ['Gears', String(spec.gears.length)],
      ['0 to 100 km/h', `${spec.measured.to100.toFixed(1)} s`], ['0 to 200 km/h', `${spec.measured.to200.toFixed(1)} s`], ['100 to 0 km/h', `${Math.round(spec.measured.stop)} m`],
    ]
    $('car-data').replaceChildren(...rows.flatMap(([a, b]) => [node('dt', a), node('dd', b)]))
    $('cars').replaceChildren(...CARS.map(c => {
      const b = node('button', c.name, 'plain'); b.type = 'button'; b.ariaPressed = String(c === spec); b.append(node('span', c.category))
      b.onclick = () => { settings.car = c.id; show(); changed(); $('cars').querySelector<HTMLElement>('[aria-pressed=true]')?.focus() }
      return b
    }))
  }
  const draw = () => $('paints').replaceChildren(...Object.entries(PAINTS).map(([name, colour]) => {
    const b = node('button', '', 'paint'); b.type = 'button'; b.style.background = colour; b.title = b.ariaLabel = name[0].toUpperCase() + name.slice(1); b.ariaPressed = String(settings.paint === name)
    b.onclick = () => { settings.paint = name as Settings['paint']; draw(); changed(); $('paints').querySelector<HTMLElement>('[aria-pressed=true]')?.focus() }
    return b
  }))
  show(); draw()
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
type Own = { time: number; top: number; at: string; score?: number; car?: string }
const STORE = 'unlimited.times'
const read = (): Partial<Record<string, Own[]>> => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Record<string, Own[]>> } catch { return {} } }

const GHOST = 'unlimited.ghost'
type Kept = { time: number; car: string; paint: string; marks: number[] }
/** The best time trial on a route, to drive against. */
export const ghosts = {
  read(route: string): (Omit<Kept, 'marks'> & { track: Track }) | undefined {
    try { const g = (JSON.parse(localStorage.getItem(GHOST) ?? '{}') as Record<string, Kept>)[route], track = g && Track.unpack(g.marks); return track && { time: g.time, car: g.car, paint: g.paint, track } } catch { return undefined }
  },
  keep(route: string, time: number, car: string, paint: string, track: Track) {
    try { const all = JSON.parse(localStorage.getItem(GHOST) ?? '{}') as Record<string, Kept>; all[route] = { time: Math.round(time * 1000) / 1000, car, paint, marks: track.pack() }; localStorage.setItem(GHOST, JSON.stringify(all)) } catch { /* storage is optional */ }
  },
}

/** Keeps a result and returns true if it is the best one so far. */
export function keepResult(route: string, run: Run, r: { time: number; top: number; score: number; car: string }) {
  const all = read(), key = board(route, run), list = all[key] ?? [], before = list[0], points = scored(run)
  const better = (a: Own, b: Own) => points ? (b.score ?? 0) - (a.score ?? 0) || a.time - b.time : a.time - b.time
  const own: Own = { time: r.time, top: r.top, car: r.car, at: new Date().toISOString().slice(0, 10), ...points && { score: r.score } }
  all[key] = [...list, own].sort(better).slice(0, 10)
  try { localStorage.setItem(STORE, JSON.stringify(all)) } catch { /* storage is optional */ }
  return { best: !before || better(own, before) < 0, before }
}
/** The figure a run is ranked by. */
export const result = (run: Run, r: { time: number; score?: number }) => run === 'weave' ? `${(r.score ?? 0).toLocaleString('de-DE')} points` : run === 'life' ? `${((r.score ?? 0) / 1000).toFixed(1)} km` : run === 'endure' ? `${((r.score ?? 0) / 1000).toFixed(1)} km in ${clock(r.time)}` : clock(r.time)

const table = (body: HTMLElement, rows: string[][], empty: string) => {
  if (!rows.length) { const tr = node('tr'), td = node('td', empty); td.colSpan = 5; tr.append(td); body.replaceChildren(tr); return }
  body.replaceChildren(...rows.map((r, i) => { const tr = node('tr'); tr.append(node('td', String(i + 1)), ...r.map(c => node('td', c))); return tr }))
}
let asked = 0
export async function showTimes(route: string, run: Run) {
  const turn = ++asked
  for (const b of document.querySelectorAll<HTMLElement>('[data-times]')) b.ariaPressed = String(b.dataset.times === run)
  table($('times-own'), (read()[board(route, run)] ?? []).map(t => [result(run, t), carOf(t.car).name, `${Math.round(t.top * 3.6)} km/h`, t.at]), 'No finish yet.')
  table($('times-all'), [], 'Loading')
  try {
    const r = await fetch(`${endpoint}/api/times/${route}/${run}`); if (!r.ok) throw new Error(String(r.status))
    const list = await r.json() as Entry[]
    if (turn === asked) table($('times-all'), list.map(t => [t.name, result(run, t), carOf(t.car).name, `${Math.round(t.top * 3.6)} km/h`]), 'No online finish yet.')
  } catch { if (turn === asked) table($('times-all'), [], 'The race server does not answer.') }
}
