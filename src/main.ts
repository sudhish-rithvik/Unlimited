import './style.css'
import { PAINTS } from './client/heroCar.ts'
import { Game, type Run, type Settings } from './client/game.ts'
import { Online, type Lobby } from './client/online.ts'
import { DEFAULT_KEYS } from './client/input.ts'
import { garage, keepResult, keySettings, result, showTimes } from './client/panels.ts'
import { carOf } from './shared/vehicle.ts'
import { ENDURE, routeOf, ROUTES, scored } from './shared/routes.ts'
import { endpoint } from './client/online.ts'
import { $, clock, drawRoute } from './client/hud.ts'

const query = new URLSearchParams(location.search)
const STORE = 'unlimited.settings'
const defaults: Settings = { car: 'concept', paint: 'carmine', sky: 'evening', traffic: 1, quality: 'high', steering: 1, automatic: true, abs: true, tc: true, esc: true, volume: 0.7, keys: DEFAULT_KEYS, weather: 'clear', route: 'a9' }
let saved: Partial<Settings> = {}
try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Settings> } catch { /* first visit or blocked storage */ }
const settings: Settings = { ...defaults, ...saved, keys: { ...DEFAULT_KEYS, ...saved.keys } }
if (query.has('q')) settings.quality = query.get('q') as Settings['quality']
if (query.has('sky')) settings.sky = query.get('sky') as Settings['sky']
if (query.has('weather')) settings.weather = query.get('weather') as Settings['weather']
if (query.has('car')) settings.car = query.get('car')!
if (routeOf(query.get('route'))) settings.route = query.get('route')!
const store = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)) } catch { /* storage is optional */ } }

const progress = (share: number, text: string) => { $('load-bar').style.width = `${share * 100}%`; $('load-text').textContent = text }

/** The route a lobby drives on, or undefined if there is no such lobby. */
async function routeOfRoom(id: string) {
  try { const r = await fetch(`${endpoint}/api/room/${encodeURIComponent(id)}`); return r.ok ? (await r.json() as { route: string }).route : undefined } catch { return undefined }
}

async function main() {
  // An invited player loads the host's map; the own choice stays as it is.
  const invited = query.get('room'), route = routeOf(invited && await routeOfRoom(invited)) ?? routeOf(settings.route) ?? ROUTES[0]
  const game = await Game.create(route.key, $<HTMLCanvasElement>('view'), settings, query.has('webgl'), progress)
  Object.assign(window, { __game: game })
  await new Promise<void>(done => { const wait = () => { if (game.busy || !game.stage.scene.isReady()) setTimeout(wait, 60); else done() }; wait() })
  game.held = false
  progress(1, 'Ready')
  $('loading').hidden = true
  const { road } = game
  $('gpu').textContent = `Drawn with ${game.stage.gpu}.`
  $('route-facts').textContent = `${(road.length / 1000).toFixed(1)} km, compressed from ${road.data.realKm} km of the real motorway`
  $('credits').textContent = `${road.data.attribution} · Isar 710 and all wheels: "Car Concept" by Eric Chadwick, © 2024 Darmstadt Graphics Group (CC BY 4.0), modified`
  const pick = $<HTMLSelectElement>('set-route')
  pick.replaceChildren(...ROUTES.map(r => new Option(`${r.from} to ${r.to}`, r.key, false, r === route)))
  pick.addEventListener('change', () => { settings.route = pick.value; store(); query.delete('route'); query.delete('room'); location.search = query.toString() })
  $('route-shield').textContent = route.shield; $('sprint-text').textContent = `${((route.sprint[1] - route.sprint[0]) / 1000).toFixed(0)} km ${route.about}`
  $('full-text').textContent = `${(road.length / 1000).toFixed(1)} km, ${route.from} to ${route.to}`; $('times-route').textContent = `${route.from} to ${route.to}`
  $('route-map').ariaLabel = `Map of the route from ${route.from} to ${route.to}`
  drawRoute($<HTMLCanvasElement>('route-map'), road)

  const select = (id: string, value: string, change: (v: string) => boolean) => {
    const el = $<HTMLSelectElement>(id); el.value = value
    el.addEventListener('change', () => { const reload = change(el.value); store(); if (reload) { query.delete('q'); location.search = query.toString() } else game.apply(settings) })
  }
  garage(settings, () => { store(); game.apply(settings) })
  keySettings(game.input, settings, store)
  select('set-sky', settings.sky, v => { settings.sky = v as Settings['sky']; return false })
  select('set-weather', settings.weather, v => { settings.weather = v as Settings['weather']; return false })
  // This rebuilds materials and buffers, so the page starts again with the new choice.
  select('set-quality', settings.quality, v => { settings.quality = v as Settings['quality']; return true })
  select('set-traffic', String(settings.traffic), v => { settings.traffic = +v; return false })
  select('set-steer', String(settings.steering), v => { settings.steering = +v; return false })
  for (const [id, key] of [['set-gears', 'automatic'], ['set-abs', 'abs'], ['set-tc', 'tc'], ['set-esc', 'esc']] as const) select(id, String(settings[key]), v => { settings[key] = v === 'true'; return false })
  const volume = $<HTMLInputElement>('set-volume'); volume.value = String(settings.volume)
  volume.addEventListener('input', () => { settings.volume = +volume.value; store(); game.apply(settings) })

  let last: Run = 'sprint', online: Online | undefined
  const menu = () => {
    online?.leave(); online = undefined; game.endOnline(); game.toMenu()
    $('menu').hidden = false; $('hud').hidden = $('sheet').hidden = $('lobby').hidden = $('standings').hidden = true
    if (query.has('room')) { query.delete('room'); history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`) }
  }
  // Garage, settings and best times open over the menu, the settings also over the pause sheet.
  document.addEventListener('click', e => { if ((e.target as Element).closest?.('button')) game.audio.tick() })
  const open = (id: string) => {
    const running = game.phase !== 'menu'
    for (const p of document.querySelectorAll<HTMLElement>('.panel')) p.hidden = p.id !== id
    if (id) $(id).classList.toggle('over', running)
    if (id === 'settings') {
      $<HTMLSelectElement>('set-quality').disabled = running
      for (const k of ['set-sky', 'set-weather', 'set-steer', 'set-gears', 'set-abs', 'set-tc', 'set-esc']) $<HTMLSelectElement>(k).disabled = !!online
      $('settings-note').textContent = online ? 'Driving help, light and weather stay as they were in the lobby. Quality can be changed in the main menu.' : running ? 'Quality can be changed in the main menu.' : ''
    }
    if (id === 'times') void showTimes(route.key, 'sprint')
    if (id) { if (!running) $('menu').hidden = true; $(id).querySelector<HTMLElement>('button, select')?.focus() }
    else if (!running) $('menu').hidden = false
  }
  for (const b of document.querySelectorAll<HTMLElement>('[data-open]')) b.addEventListener('click', () => open(b.dataset.open!))
  for (const b of document.querySelectorAll<HTMLElement>('[data-close]')) b.addEventListener('click', () => open(''))
  for (const b of document.querySelectorAll<HTMLElement>('[data-times]')) b.addEventListener('click', () => void showTimes(route.key, b.dataset.times as Run))
  window.addEventListener('keydown', e => { if (e.code === 'Escape' && document.querySelector('.panel:not([hidden])') && !document.querySelector('.key.wait')) { e.stopImmediatePropagation(); open('') } }, true)

  const go = (run: Run) => {
    if (game.loading) { void game.loading.then(() => go(run)); return }
    last = run
    void game.audio.start().catch(error => console.warn('Sound is unavailable.', error))
    $('menu').hidden = true; $('sheet').hidden = true; $('hud').hidden = false
    ;(document.activeElement as HTMLElement | null)?.blur()
    game.start(run)
  }
  const sheet = (title: string, text: string, rows: [string, string][], action: string, press: () => void) => {
    $('sheet-title').textContent = title; $('sheet-text').textContent = text
    $('sheet-list').replaceChildren(...rows.flatMap(([a, b]) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; return [dt, dd] }))
    const b = $<HTMLButtonElement>('sheet-main'); b.hidden = false; b.textContent = action; b.onclick = press
    $('sheet-settings').hidden = action !== 'Continue'; $('sheet-restart').hidden = action !== 'Continue' || !!online
    $('sheet').hidden = false; b.focus()
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-run]')) b.addEventListener('click', () => go(b.dataset.run as Run))
  $('sheet-restart').addEventListener('click', () => go(last))
  $('sheet-menu').addEventListener('click', menu)
  game.onPause = paused => { if (paused) sheet(online ? 'The race goes on' : 'Paused', online && !online.spectator ? 'Your car rolls on without you.' : '', [], 'Continue', () => game.pause()); else $('sheet').hidden = true }
  game.onOver = r => {
    // Points and distance count after a crash too; a time needs the finish.
    const points = scored(last), kept = last !== 'free' && (points || r.finished) ? keepResult(route.key, last, { ...r, car: game.spec.id }) : undefined
    const title = r.finished && (last === 'weave' || last === 'endure' && r.time >= ENDURE) ? 'Time is up' : r.finished ? 'Finished' : last === 'life' ? 'Run over' : 'Out of the race'
    const text = !kept ? `${r.cause}. The car could not go on.` : !kept.before ? 'Your first result on this route.' : kept.best ? points ? `Your best result. Before: ${result(last, kept.before)}.` : `Your best time, ${(kept.before.time - r.time).toFixed(1)} s faster than before.` : `Your best is ${result(last, kept.before)}.`
    const extra: [string, string][] = last === 'weave' ? [['Points', r.score.toLocaleString('de-DE')], ['Close passes', String(r.passes)], ['Longest chain', `×${r.chain}`]] : []
    sheet(title, text, [...extra,
    ['Time', clock(r.time)], ['Distance', `${(r.distance / 1000).toFixed(1)} km`], ['Average', `${Math.round(r.distance / Math.max(1, r.time) * 3.6)} km/h`], ['Top speed', `${Math.round(r.top * 3.6)} km/h`], ['Impacts', String(r.hits)],
  ], 'Drive again', () => go(last)) }

  // Online lobby
  const NAME = 'unlimited.name', nameField = $<HTMLInputElement>('my-name'), mainButton = $<HTMLButtonElement>('lobby-main'), say = (t: string) => { $('lobby-text').textContent = t }
  try { nameField.value = localStorage.getItem(NAME) ?? '' } catch { /* storage is optional */ }
  const me = () => ({ name: nameField.value, paint: settings.paint, car: game.spec.id, automatic: settings.automatic, steering: settings.steering, abs: settings.abs, tc: settings.tc, esc: settings.esc })
  /** The room asked for, from the address or the field. */
  const codeField = $<HTMLInputElement>('room-code')
  const wanted = () => query.get('room') ?? (/room=([\w-]+)/.exec(codeField.value)?.[1] ?? codeField.value.trim())
  codeField.addEventListener('input', () => { if (!online) showLobby(false) })
  const showLobby = (focus = true) => { $('menu').hidden = true; $('lobby').hidden = false; $('lobby-open').hidden = !online; mainButton.hidden = false; mainButton.disabled = false; $('lobby-watch').hidden = !!online || !wanted(); $('code-field').hidden = !!online || query.has('room'); if (!online) { mainButton.textContent = wanted() ? 'Join race' : 'Create lobby'; say(''); if (focus) nameField.focus() } }
  const LOBBY = ['lobby-run', 'lobby-traffic', 'lobby-light', 'lobby-weather']
  const drawLobby = (l: Lobby) => {
    if (!online) return
    $('watchers').textContent = l.watchers.length ? `Watching: ${l.watchers.join(', ')}` : ''
    const own = l.players[online.index], hosting = online.hosting, waiting = l.players.filter(p => p.id !== l.host && !p.ready).length
    $('seats').replaceChildren(...l.players.map(p => {
      const li = document.createElement('li'), dot = document.createElement('i'), state = document.createElement('span')
      dot.style.background = PAINTS[p.paint as keyof typeof PAINTS]; state.textContent = !p.connected ? 'Reconnecting' : p.id === l.host ? 'Host' : p.ready ? 'Ready' : 'Not ready'
      const car = document.createElement('small'); car.textContent = carOf(p.car).name; li.append(dot, p.name, car, state); return li
    }))
    const url = new URL(location.pathname, location.origin); url.searchParams.set('room', online.room.roomId); $<HTMLInputElement>('invite').value = url.href; $('lobby-code').textContent = `Code: ${online.room.roomId}`
    const run = $<HTMLSelectElement>('lobby-run'), traffic = $<HTMLSelectElement>('lobby-traffic')
    run.value = l.run; traffic.value = String(l.density); $<HTMLSelectElement>('lobby-light').value = l.light; $<HTMLSelectElement>('lobby-weather').value = l.weather
    for (const id of LOBBY) $<HTMLSelectElement>(id).disabled = !hosting || id === 'lobby-light' && l.run === 'night' || id === 'lobby-traffic' && l.run === 'trial'
    const alone = l.run === 'convoy' && l.players.length < 2
    mainButton.textContent = hosting ? 'Start race' : own?.ready ? 'Not ready' : 'Ready'
    mainButton.disabled = hosting && (waiting > 0 || alone)
    say(hosting ? waiting ? `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'} to be ready.` : alone ? 'A convoy needs at least two cars. Send the invite link to your friends.' : l.players.length > 1 ? 'Everyone is ready.' : 'Send the invite link to your friends, or start alone.' : own?.ready || online.spectator ? 'Waiting for the host to start.' : '')
    mainButton.hidden = online.spectator
  }
  const results = (l: Lobby) => {
    if (!online) return
    const place = l.order.indexOf(online.index) + 1, own = l.players[online.index]
    const drove = game.to - game.from, joint = l.players[0]?.points ?? 0
    sheet(l.run === 'convoy' ? `${Math.round(Math.min(1, joint / drove) * 100)} % together` : own?.finish ? `Place ${place} of ${l.players.length}` : own?.out ? 'Out of the race' : 'Race over', `${l.run === 'convoy' ? `${(joint / 1000).toFixed(1)} of ${(drove / 1000).toFixed(1)} km as a convoy. ` : ''}${online.hosting ? '' : 'The host can open the lobby again.'}`,
      l.order.map((i, n) => { const p = l.players[i]; return [`${n + 1}. ${p.name}`, l.run === 'weave' ? `${p.points.toLocaleString('de-DE')} points` : l.run === 'life' ? `${p.out ? 'Out' : p.left ? 'Left' : 'Last on the road'}, km ${(p.s / 1000).toFixed(1)}` : p.finish ? clock(p.finish) : `${p.left ? 'Left' : p.out ? 'Out' : 'Not finished'}, km ${(p.s / 1000).toFixed(1)}`] as [string, string] }),
      'Back to the lobby', () => online?.send('again'))
    $<HTMLButtonElement>('sheet-main').hidden = !online.hosting
  }
  let shown: Lobby['phase'] = 'lobby'
  const connect = async (watch = false) => {
    mainButton.disabled = true; say('Connecting')
    await game.loading
    try { localStorage.setItem(NAME, nameField.value) } catch { /* storage is optional */ }
    const code = wanted(), theirs = code && !query.has('room') ? await routeOfRoom(code) : undefined
    // A lobby on another route: load its map, then join by itself.
    if (theirs && theirs !== route.key) { query.set('room', code); query.set('join', watch ? 'watch' : 'race'); location.search = query.toString(); return }
    try {
      const made = online = await Online.open(game.terrain, game.spec, { ...me(), watch }, wanted() || undefined)
      shown = 'lobby'
      made.onLobby = l => {
        if (online !== made) return
        if (l.phase === 'lobby') {
          if (shown !== 'lobby') { game.endOnline(); game.toMenu(); $('hud').hidden = $('sheet').hidden = $('standings').hidden = true }
          showLobby(); drawLobby(l)
        } else if ((l.phase === 'countdown' || l.phase === 'race') && shown !== 'countdown' && shown !== 'race') {
          void game.audio.start().catch(error => console.warn('Sound is unavailable.', error))
          $('lobby').hidden = $('sheet').hidden = $('menu').hidden = true; $('hud').hidden = $('standings').hidden = false
          ;(document.activeElement as HTMLElement | null)?.blur()
          game.startOnline(made, l)
        } else if (l.phase === 'results') { game.phase = 'over'; game.input.active = false; $('lobby').hidden = $('menu').hidden = true; results(l) }
        shown = l.phase
      }
      made.onDrop = down => { if (!$('hud').hidden) game.hud.notice(down ? 'Connection lost, trying again' : 'Connected again'); else say(down ? 'Connection lost, trying again.' : '') }
      made.onEnd = text => { if (online !== made) return; online = undefined; menu(); if (text) { showLobby(); say(text) } }
      if (made.lobby) made.onLobby(made.lobby)
    } catch (error) {
      console.warn(error); online = undefined; mainButton.disabled = false
      say(wanted() ? 'Could not join. The lobby may be closed, full or already racing. A running race can still be watched.' : 'The race server does not answer. Racing alone still works.')
    }
  }
  $('friends').addEventListener('click', () => showLobby())
  $('lobby-form').addEventListener('submit', e => { e.preventDefault(); if (!online) void connect(); else if (online.spectator) return; else if (online.hosting) online.send('start'); else online.send('me', { ...me(), ready: !online.lobby?.players[online.index]?.ready }) })
  $('lobby-watch').addEventListener('click', () => { if (!online) void connect(true) })
  $('lobby-leave').addEventListener('click', menu)
  nameField.addEventListener('change', () => online?.send('me', me()))
  for (const id of LOBBY) $(id).addEventListener('change', () => online?.send('settings', { run: $<HTMLSelectElement>('lobby-run').value, density: +$<HTMLSelectElement>('lobby-traffic').value, light: $<HTMLSelectElement>('lobby-light').value, weather: $<HTMLSelectElement>('lobby-weather').value }))
  $('copy').addEventListener('click', async () => {
    const field = $<HTMLInputElement>('invite')
    try { await navigator.clipboard.writeText(field.value); say('Invite link copied.') } catch { field.select(); say('Copy the marked link.') }
  })

  $('menu').hidden = false
  if (query.has('room')) {
    showLobby(); const how = query.get('join')
    if (how) { query.delete('join'); history.replaceState(null, '', `${location.pathname}?${query}`); void connect(how === 'watch') }
  }
  if (query.has('run')) go(query.get('run') as Run)
}

main().catch((error: unknown) => {
  console.error(error)
  $('loading').hidden = false
  $('load-text').textContent = `The game could not start: ${error instanceof Error ? error.message : String(error)}`
})
