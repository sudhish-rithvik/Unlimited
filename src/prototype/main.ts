import './style.css'
import { Client, type Room } from '@colyseus/sdk'
import coordinates from '../a9.json'
import { addDriver, advance, cars, clamp, DISTANCE, drive, idle, newRace, start, STEP, type Driver, type Race } from '../race'
import { createWorld } from './world'

function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}

const menu = element('menu')
const worldCanvas = element<HTMLCanvasElement>('world')
const nameField = element<HTMLInputElement>('driver-name')
const notice = element('notice')
const invite = new URL(window.location.href).searchParams.get('room')
const endpoint = import.meta.env.VITE_RACE_SERVER || (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:3000` : location.origin)
const client = new Client(endpoint)
const controls = idle()
const inputs = new Map([['local', controls]])
let race = newRace()
let room: Room | undefined
let host = ''
let self = 'local'
let selected = 0
let view = 'chase'
let watchId = ''
let predicted: Driver | undefined
let snapshotAt = 0
let busy = false
let generation = 0
let uiKey = ''
let world: Awaited<ReturnType<typeof createWorld>> | undefined
const menuRace = newRace()
const preview = addDriver(menuRace, 'preview', 'Driver', 0)
preview.s = 16
preview.x = 8.95
nameField.value = localStorage.getItem('unlimited-driver') ?? ''

function message(value: string) {
  notice.textContent = value
  notice.hidden = !value
}

function clearControls() {
  Object.assign(controls, idle())
}

const controlsForKey: Record<string, keyof typeof controls> = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
}
const held = new Set<string>()
function updateControls() {
  clearControls()
  for (const code of held) controls[controlsForKey[code]] = true
}
window.addEventListener('keydown', event => {
  if (menu.classList.contains('playing') && event.code in controlsForKey) {
    event.preventDefault()
    held.add(event.code)
    updateControls()
  }
  if (race.phase === 'race' && event.code === 'KeyC' && !event.repeat) switchView()
})
window.addEventListener('keyup', event => { held.delete(event.code); updateControls() })
window.addEventListener('blur', () => { held.clear(); clearControls() })
worldCanvas.addEventListener('pointermove', event => {
  if (view === 'passenger' && event.buttons) world?.look(event.movementX, event.movementY)
})

function chooseCar(index: number) {
  selected = (index + cars.length) % cars.length
  const car = cars[selected]
  preview.car = selected
  element('car-index').textContent = `0${selected + 1} / 0${cars.length}`
  element('car-type').textContent = car.type
  element('car-name').textContent = car.name
  element('car-spec').textContent = `${car.speed} KM/H TOP SPEED`
  for (const [i, button] of [...element('swatches').children].entries()) {
    button.setAttribute('aria-pressed', String(i === selected))
  }
  room?.send('car', selected)
}

for (const [index, car] of cars.entries()) {
  const button = document.createElement('button')
  button.style.backgroundColor = car.color
  button.setAttribute('aria-label', car.name)
  button.onclick = () => chooseCar(index)
  element('swatches').append(button)
}
element('prev-car').onclick = () => chooseCar(selected - 1)
element('next-car').onclick = () => chooseCar(selected + 1)
chooseCar(0)

function drawMap() {
  const canvas = element<HTMLCanvasElement>('route')
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#30353e'
  for (let x = 0; x < canvas.width; x += 15) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke()
  }
  for (let y = 0; y < canvas.height; y += 15) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke()
  }
  const [endX, endY] = coordinates[coordinates.length - 1]
  const length = Math.hypot(endX, endY)
  const scaled = coordinates.filter((_, i) => i % 10 === 0).map(([x, z]) => [
    28 + (x * endX + z * endY) / length ** 2 * 274,
    54 + (x * endY - z * endX) / length ** 2 * 390,
  ])
  ctx.beginPath()
  for (const [x, y] of scaled) ctx.lineTo(x, y)
  ctx.strokeStyle = '#ff7855'; ctx.lineWidth = 2; ctx.stroke()
  for (const [x, y] of [scaled[0], scaled[scaled.length - 1]]) {
    ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#ffac91'; ctx.fill()
  }
}
drawMap()

function nickname() {
  const name = nameField.value.trim() || 'Driver'
  localStorage.setItem('unlimited-driver', nameField.value.trim())
  return name
}

function reset() {
  generation++
  const connection = room
  room = undefined
  void connection?.leave().catch(() => {})
  race = newRace()
  self = 'local'
  host = ''
  predicted = undefined
  watchId = ''
  view = 'chase'
  held.clear()
  clearControls()
  message('')
  uiKey = ''
  syncUI()
}

async function connect(id: string | null) {
  if (busy || room || !world) return
  busy = true
  const current = ++generation
  const button = element<HTMLButtonElement>('multiplayer')
  button.disabled = true
  message(id ? 'Joining private lobby…' : 'Creating private lobby…')
  try {
    const options = { name: nickname(), car: selected }
    const connection = await (id ? client.joinById(id, options) : client.create('a9', options))
    if (current !== generation) { await connection.leave(); return }
    room = connection
    self = room.sessionId
    connection.onMessage('snapshot', (data: { race: Race; host: string }) => {
      if (room !== connection) return
      race = data.race
      host = data.host
      snapshotAt = performance.now()
      const authoritative = race.drivers.find(driver => driver.id === self)
      if (race.phase === 'race' && authoritative?.status === 'driving') {
        const previous = predicted
        predicted = { ...authoritative }
        if (previous && Math.abs(previous.s - predicted.s) < 12 && Math.abs(previous.x - predicted.x) < 2 && previous.lastHit === predicted.lastHit) {
          predicted.s = previous.s * 0.77 + predicted.s * 0.23
          predicted.x = previous.x * 0.77 + predicted.x * 0.23
          predicted.speed = previous.speed * 0.75 + predicted.speed * 0.25
        }
      } else predicted = undefined
      syncUI()
    })
    connection.onLeave(() => {
      if (room !== connection) return
      reset()
      message('Connection lost. Reopen the invite or create a new lobby.')
    })
    connection.send('hello')
    message('')
    syncUI()
  } catch {
    if (current === generation) message(id ? 'Unable to join. The lobby may be closed, full, or already racing.' : 'Multiplayer server unavailable. Solo practice is available.')
  } finally {
    busy = false
    button.disabled = !world
  }
}

function actionLabel(invited: boolean) {
  const button = element('multiplayer')
  button.firstChild!.textContent = invited ? 'JOIN PRIVATE LOBBY ' : 'CREATE PRIVATE LOBBY '
}

actionLabel(Boolean(invite))
element('multiplayer').onclick = () => { void connect(new URL(location.href).searchParams.get('room')) }
element('practice').onclick = () => {
  if (!world) return
  reset()
  addDriver(race, self, nickname(), selected)
  start(race)
  syncUI()
}
element('start').onclick = () => room?.send('start')
element('share').onclick = async () => {
  if (!room) return
  const url = new URL(location.href)
  url.searchParams.set('room', room.roomId)
  try {
    await navigator.clipboard.writeText(url.href)
    message('Invite link copied.')
  } catch {
    const field = element<HTMLInputElement>('invite')
    field.hidden = false
    field.value = url.href
    field.select()
    message('Copy the selected invite link.')
  }
}
for (const id of ['home', 'exit', 'leave', 'return']) element(id).onclick = reset

function ranked() {
  return [...race.drivers].sort((a, b) => {
    if (a.id === race.winner) return -1
    if (b.id === race.winner) return 1
    if (a.status !== b.status) {
      if (a.status === 'crashed') return 1
      if (b.status === 'crashed') return -1
    }
    return b.s - a.s
  })
}

function syncUI() {
  const playing = race.phase !== 'lobby'
  menu.classList.toggle('playing', playing)
  element('hero').hidden = playing
  element('garage').hidden = playing
  element('hud').hidden = !playing
  element('actions').hidden = !!room
  element('lobby').hidden = !room
  element('results').hidden = race.phase !== 'results'
  const key = JSON.stringify([race.phase, host, room?.roomId, race.winner, race.drivers.map(d => [d.id, d.name, d.car, d.status])])
  if (key === uiKey) return
  uiKey = key
  if (room && !playing) {
    element('room-count').textContent = `${race.drivers.length} / 8`
    element('start').hidden = host !== self
    element('members').replaceChildren(...race.drivers.map(driver => {
      const li = document.createElement('li')
      li.append(driver.name + (driver.id === self ? ' (you)' : ''))
      const info = document.createElement('small')
      info.textContent = driver.id === host ? 'HOST' : cars[driver.car].name
      li.append(info)
      return li
    }))
  }
  if (race.phase === 'results') {
    const winner = race.drivers.find(driver => driver.id === race.winner)
    element('winner').textContent = winner?.id === self ? 'You win' : `${winner?.name ?? 'Driver'} wins`
    element('result-detail').textContent = winner?.status === 'finished' ? 'Arrived in Nürnberg' : 'Furthest distance before elimination'
    element('standings').replaceChildren(...ranked().map(driver => {
      const li = document.createElement('li')
      li.textContent = `${driver.name} · ${(clamp(driver.s, 0, DISTANCE) / 1000).toFixed(2)} km`
      return li
    }))
  }
}

function survivors() {
  return ranked().filter(driver => driver.status === 'driving')
}

function nextDriver(direction: number) {
  const drivers = survivors()
  if (!drivers.length) return
  const index = drivers.findIndex(driver => driver.id === watchId)
  watchId = drivers[(Math.max(0, index) + direction + drivers.length) % drivers.length].id
}

function switchView() {
  const own = race.drivers.find(driver => driver.id === self)
  view = view === 'passenger' ? (own?.status === 'driving' ? 'chase' : 'spectator') : 'passenger'
}
element('previous').onclick = () => nextDriver(-1)
element('next').onclick = () => nextDriver(1)
element('camera').onclick = switchView

const conditions = ['body', 'engine', 'steering', 'tires'] as const
for (const condition of conditions) {
  const label = document.createElement('label')
  label.append(condition.toUpperCase())
  const meter = document.createElement('meter')
  meter.id = `damage-${condition}`
  meter.max = 1
  meter.low = 0.35
  meter.high = 0.69
  meter.optimum = 1
  label.append(meter)
  element('condition').append(label)
}

let lastHud = 0
function updateHud(driver: Driver, own: Driver, now: number) {
  if (now - lastHud < 85) return
  lastHud = now
  const seconds = Math.floor(Math.max(0, race.time))
  element('race-timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  element<HTMLProgressElement>('progress').value = clamp(driver.s, 0, DISTANCE)
  element('remaining').textContent = `${((DISTANCE - clamp(driver.s, 0, DISTANCE)) / 1000).toFixed(1)} KM TO GO`
  element('speed').textContent = String(Math.round(driver.speed * 3.6)).padStart(3, '0')
  for (const condition of conditions) element<HTMLMeterElement>(`damage-${condition}`).value = 1 - driver[condition]
  const countdown = element('countdown')
  const countdownText = race.phase === 'countdown' ? String(Math.ceil(-race.time)) : race.phase === 'race' && race.time < 0.65 ? 'GO' : ''
  countdown.hidden = !countdownText
  countdown.textContent = countdownText
  element('event').textContent = race.phase === 'race' && race.time - own.lastHit < 2.6 ? own.incident.toUpperCase() : ''
  element('watch').hidden = own.status !== 'crashed' || !survivors().length
  element('watching').textContent = `${view === 'passenger' ? 'RIDING WITH' : 'WATCHING'} ${driver.name.toUpperCase()}`
  element('camera').textContent = view === 'passenger' ? 'EXTERIOR VIEW' : 'PASSENGER VIEW'
  element('leaderboard').replaceChildren(...ranked().map((entry, index) => {
    const li = document.createElement('li')
    if (entry.id === self) li.className = 'me'
    const status = document.createElement('span')
    status.textContent = entry.status === 'crashed' ? 'OUT' : entry.status === 'finished' ? 'FIN' : `${(Math.max(0, entry.s) / 1000).toFixed(1)} KM`
    li.append(`${index + 1}  ${entry.name}`, status)
    return li
  }))
}

let sound: { audio: AudioContext; oscillator: OscillatorNode; gain: GainNode } | undefined
let audible = false
element('sound').onclick = async () => {
  if (!sound) {
    const audio = new AudioContext()
    const oscillator = audio.createOscillator()
    oscillator.type = 'sawtooth'
    const filter = audio.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 275
    const gain = audio.createGain()
    gain.gain.value = 0
    oscillator.connect(filter).connect(gain).connect(audio.destination)
    oscillator.start()
    sound = { audio, oscillator, gain }
  }
  await sound.audio.resume()
  audible = !audible
  element('sound').querySelector('span')!.textContent = audible ? 'ON' : 'OFF'
  const label = audible ? 'Mute engine audio' : 'Enable engine audio'
  element('sound').setAttribute('aria-label', label)
  element('sound').title = label
}

for (const id of ['practice', 'multiplayer']) element<HTMLButtonElement>(id).disabled = true
message('Loading 3D preview…')
try {
  world = await createWorld(worldCanvas)
  for (const id of ['practice', 'multiplayer']) element<HTMLButtonElement>(id).disabled = false
  message(invite ? 'Enter your name and join the private lobby.' : '')
  let accumulator = 0
  let lastSend = 0
  world.engine.runRenderLoop(() => {
    const now = performance.now()
    const dt = Math.min(world!.engine.getDeltaTime() / 1000, 0.085)
    if (room && race.phase === 'race' && now - lastSend > 48) {
      lastSend = now
      room.send('input', controls)
    }
    if (!room) {
      accumulator += dt
      while (accumulator >= STEP) {
        advance(race, inputs)
        accumulator -= STEP
      }
      syncUI()
    } else if (predicted && race.phase === 'race') drive(predicted, controls, dt)
    const own = race.drivers.find(driver => driver.id === self)
    let rpm = 0
    if (race.phase === 'lobby' || !own) {
      world!.render(menuRace, preview, 'menu', 0)
    } else {
      let focus = predicted ?? own
      let camera = view
      if (own.status === 'crashed') {
        const available = survivors()
        const watched = available.find(driver => driver.id === watchId) ?? available[0]
        if (watched) {
          if (!watchId && view === 'chase') view = 'spectator'
          watchId = watched.id
          focus = watched
          camera = view
        } else camera = 'chase'
      }
      const elapsed = room && race.phase === 'race' ? clamp((now - snapshotAt) / 1000, 0, 0.16) : 0
      const visualRace = elapsed ? { ...race, drivers: race.drivers.map(driver => driver.status === 'driving' && driver.id !== predicted?.id
        ? { ...driver, s: driver.s + driver.speed * elapsed, x: driver.x + driver.lateral * elapsed } : driver) } : race
      if (focus !== predicted) focus = visualRace.drivers.find(driver => driver.id === focus.id) ?? focus
      world!.render(visualRace, focus, camera, race.time + elapsed)
      updateHud(focus, own, now)
      rpm = race.phase === 'race' ? 47 + focus.speed * 2.1 : 0
    }
    if (sound) {
      sound.oscillator.frequency.setTargetAtTime(Math.max(44, rpm), sound.audio.currentTime, 0.09)
      sound.gain.gain.setTargetAtTime(audible && rpm ? 0.056 : 0, sound.audio.currentTime, 0.12)
    }
  })
} catch (error) {
  console.error(error)
  message('3D could not start. Open Unlimited in a browser with hardware acceleration enabled.')
}
