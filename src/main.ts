import './style.css'
import { PAINTS } from './client/heroCar.ts'
import { Game, type Run, type Settings } from './client/game.ts'
import { $, clock, drawRoute } from './client/hud.ts'

const query = new URLSearchParams(location.search)
const STORE = 'unlimited.settings'
const defaults: Settings = { paint: 'carmine', sky: 'evening', traffic: 1, quality: 'high', steering: 1, automatic: true, volume: 0.7 }
let saved: Partial<Settings> = {}
try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Settings> } catch { /* first visit or blocked storage */ }
const settings: Settings = { ...defaults, ...saved }
if (query.has('q')) settings.quality = query.get('q') as Settings['quality']
if (query.has('sky')) settings.sky = query.get('sky') as Settings['sky']
const store = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)) } catch { /* storage is optional */ } }

const progress = (share: number, text: string) => { $('load-bar').style.width = `${share * 100}%`; $('load-text').textContent = text }

async function main() {
  const game = await Game.create($<HTMLCanvasElement>('view'), settings, query.has('webgl'), progress)
  Object.assign(window, { __game: game })
  await new Promise<void>(done => { const wait = () => { if (game.busy || !game.stage.scene.isReady()) setTimeout(wait, 60); else done() }; wait() })
  progress(1, 'Ready')
  $('loading').hidden = true
  const { road } = game
  $('gpu').textContent = game.stage.gpu
  $('route-facts').textContent = `${(road.length / 1000).toFixed(1)} km, compressed from ${road.data.realKm} km of the real motorway`
  $('credits').textContent = `${road.data.attribution} · Car: "Car Concept" by Eric Chadwick, © 2024 Darmstadt Graphics Group (CC BY 4.0), modified`
  drawRoute($<HTMLCanvasElement>('route-map'), road)

  const select = (id: string, value: string, change: (v: string) => boolean) => {
    const el = $<HTMLSelectElement>(id); el.value = value
    el.addEventListener('change', () => { const reload = change(el.value); store(); if (reload) { query.delete('q'); query.delete('sky'); location.search = query.toString() } else game.apply(settings) })
  }
  for (const name of Object.keys(PAINTS)) $('set-paint').append(new Option(name[0].toUpperCase() + name.slice(1), name))
  // These rebuild materials or buffers, so the page starts again with the new choice.
  select('set-paint', settings.paint, v => { settings.paint = v as Settings['paint']; return true })
  select('set-sky', settings.sky, v => { settings.sky = v as Settings['sky']; return true })
  select('set-quality', settings.quality, v => { settings.quality = v as Settings['quality']; return true })
  select('set-traffic', String(settings.traffic), v => { settings.traffic = +v; return false })
  select('set-steer', String(settings.steering), v => { settings.steering = +v; return false })
  select('set-gears', settings.automatic ? 'auto' : 'manual', v => { settings.automatic = v === 'auto'; return false })
  const volume = $<HTMLInputElement>('set-volume'); volume.value = String(settings.volume)
  volume.addEventListener('input', () => { settings.volume = +volume.value; store(); game.apply(settings) })

  let last: Run = 'sprint'
  const menu = () => { game.toMenu(); $('menu').hidden = false; $('hud').hidden = true; $('sheet').hidden = true }
  const go = (run: Run) => {
    last = run
    void game.audio.start().catch(error => console.warn('Sound is unavailable.', error))
    $('menu').hidden = true; $('sheet').hidden = true; $('hud').hidden = false
    ;(document.activeElement as HTMLElement | null)?.blur()
    game.start(run)
  }
  const sheet = (title: string, text: string, rows: [string, string][], action: string, press: () => void) => {
    $('sheet-title').textContent = title; $('sheet-text').textContent = text
    $('sheet-list').replaceChildren(...rows.flatMap(([a, b]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; return [dt, dd] }))
    const b = $<HTMLButtonElement>('sheet-main'); b.textContent = action; b.onclick = press
    $('sheet').hidden = false; b.focus()
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-run]')) b.addEventListener('click', () => go(b.dataset.run as Run))
  $('sheet-menu').addEventListener('click', menu)
  game.onPause = paused => { if (paused) sheet('Paused', '', [], 'Continue', () => game.pause()); else $('sheet').hidden = true }
  game.onOver = r => sheet(r.finished ? 'Finished' : 'Out of the race', r.finished ? '' : `${r.cause}. The car could not go on.`, [
    ['Time', clock(r.time)], ['Distance', `${(r.distance / 1000).toFixed(1)} km`], ['Average', `${Math.round(r.distance / Math.max(1, r.time) * 3.6)} km/h`], ['Top speed', `${Math.round(r.top * 3.6)} km/h`], ['Impacts', String(r.hits)],
  ], 'Drive again', () => go(last))

  $('menu').hidden = false
  if (query.has('run')) go(query.get('run') as Run)
}

main().catch((error: unknown) => {
  console.error(error)
  $('loading').hidden = false
  $('load-text').textContent = `The game could not start: ${error instanceof Error ? error.message : String(error)}`
})
