import type { Road } from '../shared/road.ts'
import type { CarSpec, Damage } from '../shared/vehicle.ts'

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T
export const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

export class Hud {
  private readonly dial = ($<HTMLCanvasElement>('dial')).getContext('2d')!
  private readonly shown: Record<string, string> = {}
  private noticeTimer = 0
  private frame = 0

  private text(id: string, value: string) { if (this.shown[id] !== value) { this.shown[id] = value; $(id).textContent = value } }

  notice(message: string) {
    const n = $('notice'); n.textContent = message; n.classList.add('on')
    clearTimeout(this.noticeTimer); this.noticeTimer = window.setTimeout(() => n.classList.remove('on'), 2600)
  }
  count(value: string) { this.text('count', value) }

  update(spec: CarSpec, road: Road, shown: { speed: number; rpm: number; gear: number; s: number; damage: Damage; out: boolean }, time: number, from: number, to: number, timed: boolean, others: { s: number; d: number }[]) {
    if (this.frame++ % 2) return
    if (this.frame % 6 === 1) this.navigate(road, shown.s, others)
    this.gauge(shown, spec)
    this.text('time', this.goal || (timed ? clock(time) : 'Free drive'))
    const { s } = shown, left = Math.max(0, to - s)
    this.text('remaining', this.goal ? 'left' : timed ? `${(left / 1000).toFixed(1)} km to go` : `km ${(s / 1000).toFixed(1)}`)
    $('progress').style.width = `${Math.min(100, Math.max(0, (s - from) / (to - from) * 100))}%`
    $('progress').parentElement!.style.visibility = timed && !this.goal ? '' : 'hidden'
    const exit = road.data.exits.find(e => !e.kind && e.s > s)
    const key = exit ? `${exit.name}/${Math.round((exit.s - s) / 100)}` : ''
    if (this.shown.next !== key) {
      this.shown.next = key
      const b = document.createElement('b'); b.textContent = exit?.name ?? road.data.to
      $('next').replaceChildren(b, exit ? `${((exit.s - s) / 1000).toFixed(1)} km` : '')
    }
    const limit = road.limit(s); this.text('limit', limit ? String(limit) : '')
    this.condition(shown.damage, shown.out)
  }

  private last = 0
  private goal = ''
  /** Points and multiplier of a weaving run; other runs hide them. Every close pass is shown for a moment. */
  tally(run: string, score: { points: number; chain: number } | undefined, left: number | undefined, gap?: number) {
    this.goal = left === undefined ? '' : clock(Math.max(0, left))
    $('score').classList.toggle('ahead', gap !== undefined && gap < 0)
    if (gap !== undefined) { gap = Math.round(gap * 10) / 10 || 0; $('score').hidden = false; this.text('points', `${gap < 0 ? '−' : gap ? '+' : '±'}${Math.abs(gap).toFixed(1)} s`); this.text('chain', ''); return }
    if (run === 'convoy' && score) { $('score').hidden = false; this.text('points', `${(score.points / 1000).toFixed(1)} km`); this.text('chain', score.chain > 1 ? 'together' : 'apart'); return }
    if (!score) { if (!$('score').hidden) $('score').hidden = true; this.last = 0; return }
    $('score').hidden = false
    this.text('points', score.points.toLocaleString('de-DE')); this.text('chain', score.chain > 1 ? `×${score.chain}` : '')
    if (score.points > this.last) { const g = $('gain'); g.textContent = `+${score.points - this.last}`; g.classList.remove('on'); void g.offsetWidth; g.classList.add('on') }
    this.last = score.points
  }

  private readonly map = ($<HTMLCanvasElement>('map')).getContext('2d')!
  toggle() { $('hud').classList.toggle('bare') }

  /** Place in the race and quality of the connection. */
  online(place: number, of: number, ping: number) {
    this.text('place', place ? `${place}/${of}` : '')
    const bars = !ping ? 0 : ping < 60 ? 4 : ping < 110 ? 3 : ping < 200 ? 2 : Number.isFinite(ping) ? 1 : 0
    const key = `${bars}/${Number.isFinite(ping) ? Math.round(ping / 5) : 'x'}`; if (this.shown.link === key) return
    this.shown.link = key; $('link').dataset.bars = String(bars); $('link-text').textContent = !ping ? '' : Number.isFinite(ping) ? `${Math.max(1, Math.round(ping))} ms` : 'No answer'
  }

  /** Navigation: the road from 120 m behind to 1.1 km ahead, driving direction up. */
  private navigate(road: Road, s: number, others: { s: number; d: number }[]) {
    const g = this.map, w = 300, h = 300, from = Math.max(0, s - 120), to = Math.min(road.length, s + 1100), here = road.frame(s), k = 0.225
    const at = (q: { x: number; z: number }) => { const dx = q.x - here.x, dz = q.z - here.z; return [w / 2 + (dx * here.tz - dz * here.tx) * k, h - 40 - (dx * here.tx + dz * here.tz) * k] as const }
    g.clearRect(0, 0, w, h); g.lineCap = g.lineJoin = 'round'
    for (const [width, colour] of [[17, 'rgba(8,10,13,.62)'], [9, '#e9ecee']] as const) { g.lineWidth = width; g.strokeStyle = colour; g.beginPath(); for (let q = from; q <= to; q += 20) g.lineTo(...at(road.frame(q))); g.stroke() }
    for (const e of road.data.exits) if (e.s > from && e.s < to) { const [x, y] = at(road.frame(e.s)); g.fillStyle = '#0b4aa2'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.stroke() }
    const dot = (q: { s: number }, colour: string, r: number) => { if (q.s < from || q.s > to) return; const [x, y] = at(road.frame(q.s)); g.fillStyle = colour; g.strokeStyle = '#0b0d10'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke() }
    for (const o of others) dot(o, '#ff4b36', 9)
    dot({ s }, '#ffb21a', 11)
  }

  onPick: (index: number) => void = () => {}

  /** Order in an online race with the gap to the leader. While watching, a click on a name shows that driver. */
  standings(rows: { index: number; name: string; me: boolean; seen: boolean; note: string }[], pick: boolean) {
    const key = JSON.stringify([rows, pick]); if (this.shown.standings === key) return
    this.shown.standings = key
    $('standings').replaceChildren(...rows.map((r, i) => {
      const li = document.createElement('li'), place = document.createElement('b'), note = document.createElement('span'); li.classList.toggle('me', r.me); li.classList.toggle('seen', r.seen)
      place.textContent = String(i + 1); note.textContent = r.note; li.append(place, r.name, note)
      if (pick && !r.me) { li.classList.add('pick'); li.onclick = () => this.onPick(r.index) }
      return li
    }))
  }

  private condition(d: Damage, out: boolean) {
    const paint = (id: string, value: number) => {
      const key = String(Math.round(value * 10)); if (this.shown[id] === key) return
      this.shown[id] = key
      $<SVGPathElement>(id).style.fill = value < 0.05 ? '' : `hsl(${Math.max(0, 48 - value * 52)} 95% 55%)`
    }
    paint('d-front', d.front); paint('d-rear', d.rear); paint('d-left', d.left); paint('d-right', d.right); paint('d-engine', Math.max(d.engine, d.cooling * 0.7))
    const names: [keyof Damage, string][] = [['engine', 'Engine'], ['cooling', 'Radiator'], ['transmission', 'Gearbox'], ['steering', 'Steering'], ['suspension', 'Suspension'], ['wheels', 'Wheels']]
    const worst = names.filter(([k]) => d[k] > 0.15).sort((a, b) => d[b[0]] - d[a[0]])[0]
    this.text('d-text', out ? 'Out of the race' : worst ? `${worst[1]} damaged` : '')
  }

  private gauge(v: { speed: number; rpm: number; gear: number }, spec: CarSpec) {
    const g = this.dial, c = 220, from = Math.PI * 0.75, span = Math.PI * 1.5, max = Math.ceil(spec.redline / 1000 + 0.6) * 1000
    g.clearRect(0, 0, 440, 440)
    g.fillStyle = 'rgba(10,12,15,.52)'; g.beginPath(); g.arc(c, c, 214, 0, 7); g.fill()
    const red = from + span * spec.redline / max
    g.lineWidth = 10; g.strokeStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.arc(c, c, 188, from, red); g.stroke()
    g.strokeStyle = '#ff4b36'; g.beginPath(); g.arc(c, c, 188, red, from + span); g.stroke()
    const now = from + span * Math.min(1, v.rpm / max), hot = v.rpm > spec.redline * 0.93
    g.strokeStyle = hot ? '#ff4b36' : '#ffb21a'; g.beginPath(); g.arc(c, c, 188, from, now); g.stroke()
    g.fillStyle = '#e9ecee'; g.font = '600 26px "DIN Alternate","Bahnschrift",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
    for (let i = 0; i <= max / 1000; i++) { const a = from + span * i * 1000 / max; g.fillText(String(i), c + Math.cos(a) * 158, c + Math.sin(a) * 158) }
    g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.moveTo(c + Math.cos(now) * 128, c + Math.sin(now) * 128); g.lineTo(c + Math.cos(now) * 196, c + Math.sin(now) * 196); g.stroke()
    g.fillStyle = '#fff'; g.font = '700 104px "DIN Alternate","Bahnschrift",sans-serif'; g.fillText(String(Math.round(Math.abs(v.speed) * 3.6)), c, c - 4)
    g.font = '500 24px "DIN Alternate","Bahnschrift",sans-serif'; g.fillStyle = '#b9c0c6'; g.fillText('km/h', c, c + 58)
    g.font = '700 58px "DIN Alternate","Bahnschrift",sans-serif'; g.fillStyle = hot ? '#ff4b36' : '#fff'; g.fillText(v.gear < 0 ? 'R' : String(v.gear), c, c + 122)
  }
}

/** Route outline for the menu, turned so that the drive goes from left to right. */
export function drawRoute(canvas: HTMLCanvasElement, road: Road) {
  const g = canvas.getContext('2d')!, { data } = road, w = canvas.width, h = canvas.height, n = data.x.length - 1
  const turn = Math.atan2(data.z[n] - data.z[0], data.x[n] - data.x[0]), c = Math.cos(turn), q = Math.sin(turn)
  const u = data.x.map((x, i) => x * c + data.z[i] * q), v = data.x.map((x, i) => x * q - data.z[i] * c)
  const u0 = Math.min(...u), u1 = Math.max(...u), v0 = Math.min(...v), v1 = Math.max(...v), k = Math.min((w - 60) / (u1 - u0), (h - 64) / Math.max(1, v1 - v0))
  const px = (i: number) => w / 2 + (u[i] - (u0 + u1) / 2) * k, py = (i: number) => h / 2 + (v[i] - (v0 + v1) / 2) * k
  g.clearRect(0, 0, w, h); g.lineJoin = g.lineCap = 'round'
  for (const [width, colour] of [[9, 'rgba(0,0,0,.45)'], [4, '#ffb21a']] as const) { g.lineWidth = width; g.strokeStyle = colour; g.beginPath(); for (let i = 0; i <= n; i += 8) g.lineTo(px(i), py(i)); g.lineTo(px(n), py(n)); g.stroke() }
  g.font = '500 17px "DIN Alternate","Bahnschrift",sans-serif'; g.textBaseline = 'middle'
  let free = -Infinity
  const mark = (i: number, name: string, r: number) => {
    const x = px(i), y = py(i); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill()
    if (!name) return
    // Names stand on the emptier side and are left out where they would touch the one before.
    const half = g.measureText(name).width / 2, at = Math.max(half + 4, Math.min(w - half - 4, x)); if (at - half < free) return
    free = at + half + 8; g.textAlign = 'center'; g.fillStyle = '#e4e7e9'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 4
    g.fillText(name, at, y > h / 2 ? y - 26 : y + 26); g.shadowBlur = 0
  }
  mark(0, '', 6); mark(n, '', 6)
  for (const t of data.towns) mark(Math.round(t.s / data.step), t.name, 3.5)
}
