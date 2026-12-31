import { Client } from '@colyseus/sdk'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { carOf } from '../../src/shared/vehicle.ts'

/* Two real browsers against the real server. */
type Hook = { conditions: { sky: string; weather: string }; rig: { view: string; heading: number }; autopilot: boolean; phase: string; watching: number; clock: number; v: { s: number; d: number; vx: number; vz: number; eliminated: boolean }; online?: { corrections: number; seq: number; others: Map<number, { s: number; x: number; z: number; out: boolean }>; error: { x: number; z: number }; room: unknown }; rivals: { pose(i: number): { x: number; z: number } | undefined }; now: { x: number; z: number } }
const game = <T>(page: Page, f: (g: Hook) => T) => page.evaluate(`(${f.toString()})(window.__game)`) as Promise<T>

async function open(page: Page, url: string, problems: string[]) {
  page.on('pageerror', e => problems.push(e.message))
  page.on('console', m => { if (m.type() === 'error') problems.push(m.text().slice(0, 300)) })
  await page.goto(url)
  await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
}

// Playwright leaves contexts opened by hand running, and two forgotten games slow down every later test.
test.afterEach(({ browser }) => Promise.all(browser.contexts().map(c => c.close())))

/** Two pages in one lobby, both ready to drive. */
async function pair(browser: Browser, problems: string[], weather?: string, run?: string, cars = ['concept', 'concept']) {
  const options = { viewport: { width: 960, height: 540 } }
  const [a, b] = await Promise.all([browser.newContext(options).then(c => c.newPage()), browser.newContext(options).then(c => c.newPage())])
  await open(a, `/?q=low&car=${cars[0]}`, problems)
  await a.getByRole('button', { name: /Race with friends/ }).click()
  await a.getByLabel('Your name').fill('Ada')
  await a.getByRole('button', { name: 'Create lobby' }).click()
  await expect(a.locator('#seats li')).toHaveCount(1)
  const link = await a.getByLabel('Invite link', { exact: true }).inputValue()
  await open(b, `${link}&q=low&car=${cars[1]}`, problems)
  await b.getByLabel('Your name').fill('Ben')
  await b.getByRole('button', { name: 'Join race' }).click()
  await expect(a.locator('#seats')).toContainText('Ben')
  for (const p of [a, b]) for (const [i, id] of cars.entries()) await expect(p.locator('#seats li').nth(i)).toContainText(carOf(id).name)
  await expect(a.getByRole('button', { name: 'Start race' })).toBeDisabled()
  if (weather) {
    await a.locator('#lobby-light').selectOption('night'); await a.locator('#lobby-weather').selectOption(weather)
    await expect(b.locator('#lobby-weather')).toHaveValue(weather); await expect(b.locator('#lobby-weather')).toBeDisabled()
  }
  if (run) { await a.locator('#lobby-run').selectOption(run); await expect(b.locator('#lobby-run')).toHaveValue(run) }
  await b.getByRole('button', { name: 'Ready', exact: true }).click()
  await a.getByRole('button', { name: 'Start race' }).click()
  for (const p of [a, b]) await expect.poll(() => game(p, g => g.phase), { timeout: 15_000 }).toBe('driving')
  return [a, b] as const
}

test('two players meet by invite, race and see each other', async ({ browser }) => {
  const problems: string[] = [], [a, b] = await pair(browser, problems, 'rain')
  // The host's choice reaches both.
  for (const p of [a, b]) expect(await game(p, g => g.conditions)).toEqual({ sky: 'night', weather: 'rain' })
  // One sets off first: two autopilots side by side may pick the same free lane and touch, which rightly causes corrections.
  await game(a, g => { g.autopilot = true })
  await expect.poll(() => game(a, g => g.v.s - g.online!.others.get(1)!.s), { timeout: 15_000 }).toBeGreaterThan(40)
  await game(b, g => { g.autopilot = true })
  await expect.poll(() => game(b, g => Math.hypot(g.v.vx, g.v.vz)), { timeout: 10_000 }).toBeGreaterThan(20)
  await expect(a.locator('#standings li')).toHaveCount(2)
  // Each browser shows the other car close to where that player sees it.
  const [own, seen] = await Promise.all([game(b, g => ({ x: g.now.x, z: g.now.z })), game(a, g => g.rivals.pose(1)!)])
  expect(Math.hypot(own.x - seen.x, own.z - seen.z)).toBeLessThan(12)
  await expect(a.locator('#place')).toHaveText('1/2'); await expect(b.locator('#place')).toHaveText('2/2'); await expect(a.locator('#link-text')).toHaveText(/^\d+ ms$/)
  await a.screenshot({ path: 'test-results/online.png' })
  // Undisturbed driving needs hardly any corrections.
  const fixes = await game(a, g => ({ n: g.online!.corrections, seq: g.online!.seq }))
  console.log(`corrections ${fixes.n} in ${fixes.seq} inputs`)
  expect(fixes.n).toBeLessThan(4)
  // A lost connection comes back and the race goes on.
  const before = await game(b, g => { void (g.online!.room as unknown as { leave(consented: boolean): void }).leave(false); return g.online!.seq })
  await expect(a.locator('#standings li')).toHaveCount(2)
  await expect.poll(() => game(b, g => g.online ? g.online.seq : -1), { timeout: 15_000 }).toBeGreaterThan(before + 240)
  await expect.poll(async () => { const [o, s] = await Promise.all([game(b, g => g.v.s), game(a, g => g.online!.others.get(1)!.s)]); return Math.abs(o - s) }, { timeout: 10_000 }).toBeLessThan(25)
  expect(await game(b, g => g.phase)).toBe('driving')
  // One leaves; the other drives on.
  await b.keyboard.press('KeyP')
  await b.getByRole('button', { name: 'Main menu' }).click()
  await expect(b.locator('#menu')).toBeVisible()
  await expect(a.locator('#standings')).toContainText('Left')
  expect(await game(a, g => g.phase)).toBe('driving')
  expect(problems).toEqual([])
})

test('a crashed player rides along in the other car', async ({ browser }) => {
  const problems: string[] = [], [a, b] = await pair(browser, problems)
  await game(a, g => { g.autopilot = true })
  await b.keyboard.down('KeyW')
  await expect.poll(() => game(b, g => Math.hypot(g.v.vx, g.v.vz)), { timeout: 15_000 }).toBeGreaterThan(45)
  // Swerve from barrier to barrier at full throttle until the car gives up.
  for (let i = 0; i < 20 && !await game(b, g => g.v.eliminated); i++) {
    const key = i % 2 ? 'KeyD' : 'KeyA'
    await b.keyboard.down(key); await b.waitForTimeout(1600); await b.keyboard.up(key)
  }
  expect(await game(b, g => g.v.eliminated)).toBe(true)
  await b.keyboard.up('KeyW')
  await expect.poll(() => game(b, g => g.watching), { timeout: 8_000 }).toBe(0)
  await expect(a.locator('#standings')).toContainText('Out')
  await b.screenshot({ path: 'test-results/watch.png' })
  for (let i = 0; i < 5; i++) await b.keyboard.press('KeyC')
  await b.waitForTimeout(500)
  await b.screenshot({ path: 'test-results/passenger.png' })
  // With nobody left racing the result appears, and the lobby can be opened again.
  await a.keyboard.press('KeyP')
  await a.getByRole('button', { name: 'Main menu' }).click()
  await expect(b.getByRole('heading', { name: 'Out of the race' })).toBeVisible({ timeout: 10_000 })
  await expect(b.locator('#sheet-list')).toContainText('Ada')
  await b.screenshot({ path: 'test-results/results.png' })
  await b.getByRole('button', { name: 'Back to the lobby' }).click()
  await expect(b.getByRole('button', { name: 'Start race' })).toBeEnabled()
  await expect(b.locator('#seats li')).toHaveCount(1)
  expect(problems).toEqual([])
})

test('a spectator joins a running race, chooses drivers and looks around', async ({ browser, baseURL }) => {
  const problems: string[] = [], options = { viewport: { width: 960, height: 540 } }
  const a = await browser.newContext(options).then(c => c.newPage())
  await open(a, '/?q=low', problems)
  await a.getByRole('button', { name: /Race with friends/ }).click()
  await a.getByLabel('Your name').fill('Ada')
  await a.getByRole('button', { name: 'Create lobby' }).click()
  await expect(a.locator('#seats li')).toHaveCount(1)
  const link = await a.getByLabel('Invite link', { exact: true }).inputValue()
  // The second car belongs to a player without a picture, who just stands there.
  const idle = await new Client(baseURL!).joinById(new URL(link).searchParams.get('room')!, { name: 'Cy', paint: 'blue' })
  for (const type of ['lobby', 's', 't']) idle.onMessage(type, () => {})
  idle.send('me', { ready: true })
  await a.getByRole('button', { name: 'Start race' }).click()
  await expect.poll(() => game(a, g => g.phase), { timeout: 15_000 }).toBe('driving')
  await game(a, g => { g.autopilot = true })

  const b = await browser.newContext(options).then(c => c.newPage())
  // Joining by code instead of opening the link.
  await open(b, '/?q=low', problems)
  await b.getByRole('button', { name: /Race with friends/ }).click()
  await b.getByLabel(/^Code or invite link/).fill(new URL(link).searchParams.get('room')!)
  await b.getByLabel('Your name').fill('Ben')
  await b.getByRole('button', { name: 'Only watch' }).click()
  await expect.poll(() => game(b, g => g.phase), { timeout: 10_000 }).toBe('driving')
  await expect(b.locator('#standings li')).toHaveCount(2)
  await expect(a.locator('#standings li')).toHaveCount(2)
  // Ada leads, so key 1 shows Ada and a click on the second row shows Cy.
  await b.keyboard.press('Digit1')
  await expect.poll(() => game(b, g => g.watching)).toBe(0)
  await expect(b.locator('#standings li.seen')).toContainText('Ada')
  await b.locator('#standings li').nth(1).click()
  await expect.poll(() => game(b, g => g.watching)).toBe(1)
  await b.keyboard.press('KeyN')
  await expect.poll(() => game(b, g => g.watching)).toBe(0)
  const [own, seen] = await Promise.all([game(a, g => ({ x: g.now.x, z: g.now.z })), game(b, g => g.rivals.pose(0)!)])
  expect(Math.hypot(own.x - seen.x, own.z - seen.z)).toBeLessThan(12)
  // From the passenger seat, dragging turns the view and it stays there.
  while (await game(b, g => g.rig.view) !== 'passenger') await b.keyboard.press('KeyC')
  await b.waitForTimeout(400)
  await b.screenshot({ path: 'test-results/seat.png' })
  const before = await game(b, g => g.rig.heading)
  await b.mouse.move(400, 250); await b.mouse.down(); await b.mouse.move(650, 250, { steps: 5 }); await b.mouse.up()
  await b.waitForTimeout(500)
  expect(Math.abs(Math.atan2(Math.sin(await game(b, g => g.rig.heading) - before), Math.cos(await game(b, g => g.rig.heading) - before)))).toBeGreaterThan(0.5)
  await b.screenshot({ path: 'test-results/seat-look.png' })
  await b.keyboard.press('KeyT')
  await expect.poll(() => game(b, g => g.rig.view)).toBe('cinematic')
  // The automatic cameras follow the car that moves.
  expect(await game(b, g => g.watching)).toBe(0)
  await b.waitForTimeout(700); await b.screenshot({ path: 'test-results/roadside.png' })
  await expect.poll(() => game(b, g => g.rig.view), { timeout: 10_000 }).toBe('aerial')
  await b.waitForTimeout(700); await b.screenshot({ path: 'test-results/aerial.png' })
  // Everyone racing leaves: the spectator sees the result.
  await idle.leave()
  await a.keyboard.press('KeyP'); await a.getByRole('button', { name: 'Main menu' }).click()
  await expect(b.getByRole('heading', { name: 'Race over' })).toBeVisible({ timeout: 10_000 })
  expect(problems).toEqual([])
})

test('guests get the map of the host, by link and by code', async ({ browser }) => {
  const problems: string[] = [], page = () => browser.newContext({ viewport: { width: 960, height: 540 } }).then(c => c.newPage())
  const route = (p: Page) => p.evaluate(() => (window as unknown as { __game: { road: { data: { key: string } } } }).__game.road.data.key)
  const host = await page(); await open(host, '/?q=low&route=a1', problems)
  await expect(host.locator('#set-route')).toHaveValue('a1')
  await host.getByRole('button', { name: /Race with friends/ }).click(); await host.getByRole('button', { name: 'Create lobby' }).click()
  await expect(host.locator('#seats li')).toHaveCount(1)
  const link = await host.getByLabel('Invite link', { exact: true }).inputValue()
  const guest = await page(); await open(guest, `${link}&q=low`, problems); expect(await route(guest)).toBe('a1')
  await guest.context().close()
  // With only the code, the page loads the other map and joins by itself.
  const late = await page(); await open(late, '/?q=low', problems); expect(await route(late)).toBe('a9')
  await late.getByRole('button', { name: /Race with friends/ }).click(); await late.getByLabel('Your name').fill('Cem')
  await late.locator('#room-code').fill(new URL(link).searchParams.get('room')!); await late.getByRole('button', { name: 'Join race' }).click()
  await expect(host.locator('#seats')).toContainText('Cem', { timeout: 20_000 }); expect(await route(late)).toBe('a1')
  // The own choice stays.
  await late.getByRole('button', { name: 'Leave' }).click(); expect(await late.evaluate(() => (JSON.parse(localStorage.getItem('unlimited.settings') ?? '{}') as { route?: string }).route ?? 'a9')).toBe('a9')
  expect(problems).toEqual([])
})

test('two different cars race, each with its own body and behaviour', async ({ browser }) => {
  const problems: string[] = [], [a, b] = await pair(browser, problems, undefined, undefined, ['kaede', 'werra'])
  const cars = (p: Page) => game(p, g => { const h = g as unknown as { spec: { id: string }; rivals: { spec(i: number): { id: string } | undefined } }; return [h.spec.id, h.rivals.spec(0)?.id ?? '', h.rivals.spec(1)?.id ?? ''] })
  await expect.poll(() => cars(a), { timeout: 10_000 }).toEqual(['kaede', '', 'werra']); await expect.poll(() => cars(b), { timeout: 10_000 }).toEqual(['werra', 'kaede', ''])
  await game(a, g => { g.autopilot = true })
  await expect.poll(() => game(a, g => g.v.s - g.online!.others.get(1)!.s), { timeout: 15_000 }).toBeGreaterThan(40)
  await game(b, g => { g.autopilot = true })
  await expect.poll(() => game(b, g => Math.hypot(g.v.vx, g.v.vz)), { timeout: 10_000 }).toBeGreaterThan(30)
  await b.screenshot({ path: 'test-results/online-cars.png' })
  // Browser and server calculate each car with the same data, otherwise every step would need a correction.
  for (const p of [a, b]) { const f = await game(p, g => ({ n: g.online!.corrections, seq: g.online!.seq })); console.log(`corrections ${f.n} in ${f.seq} inputs`); expect(f.n).toBeLessThan(4) }
  expect(problems).toEqual([])
})

test('last car standing ends with the first hard contact of the other car', async ({ browser }) => {
  const problems: string[] = [], [a, b] = await pair(browser, problems, undefined, 'life')
  await game(a, g => { g.autopilot = true })
  // The other car waits until the road beside it is free, so that it can only hit the barrier.
  await expect.poll(() => game(a, g => g.v.s - g.online!.others.get(1)!.s), { timeout: 15_000 }).toBeGreaterThan(60)
  await b.keyboard.down('KeyW')
  await expect.poll(() => game(b, g => Math.hypot(g.v.vx, g.v.vz)), { timeout: 15_000 }).toBeGreaterThan(35)
  await b.keyboard.down('KeyA')
  for (const p of [a, b]) await expect(p.locator('#sheet-list')).toContainText('Last on the road', { timeout: 15_000 })
  await b.keyboard.up('KeyA'); await b.keyboard.up('KeyW')
  expect(await game(a, g => g.v.eliminated)).toBe(false)
  await expect(a.locator('#sheet-list')).toContainText('Out')
  await a.screenshot({ path: 'test-results/life.png' })
  expect(problems).toEqual([])
})

test('a convoy counts the way driven together', async ({ browser }) => {
  const problems: string[] = [], [a, b] = await pair(browser, problems, undefined, 'convoy')
  await game(a, g => { g.autopilot = true })
  await expect.poll(() => game(a, g => g.v.s - g.online!.others.get(1)!.s), { timeout: 15_000 }).toBeGreaterThan(40)
  await game(b, g => { g.autopilot = true })
  await expect(a.locator('#chain')).toHaveText('together'); await expect(b.locator('#points')).toHaveText(/0,[1-9] km|0\.[1-9] km/, { timeout: 20_000 })
  // One car stays behind, and the convoy is torn apart.
  await game(b, g => { g.autopilot = false })
  await expect(a.locator('#chain')).toHaveText('apart', { timeout: 25_000 })
  await a.screenshot({ path: 'test-results/convoy.png' })
  expect(problems).toEqual([])
})

test('a weaving race is counted by the server and ordered by points', async ({ browser }) => {
  const problems: string[] = [], [a, b] = await pair(browser, problems, undefined, 'weave')
  await game(a, g => { g.autopilot = true })
  await expect(a.locator('#score')).toBeVisible(); await expect(a.locator('#time')).toHaveText(/^2:\d\d/)
  await expect.poll(() => game(a, g => (g.online as unknown as { points: number }).points), { timeout: 40_000 }).toBeGreaterThan(0)
  // The other browser is told the same points and puts the scoring car first.
  await expect.poll(() => game(b, g => (g.online!.others.get(0) as unknown as { points: number }).points)).toBeGreaterThan(0)
  await expect(b.locator('#standings li').first()).toContainText('Ada'); await expect(b.locator('#place')).toHaveText('2/2')
  await a.screenshot({ path: 'test-results/weave.png' })
  expect(problems).toEqual([])
})
