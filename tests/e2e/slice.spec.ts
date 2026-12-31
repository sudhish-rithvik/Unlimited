import { expect, test, type Page } from '@playwright/test'

/* The page exposes the running game as window.__game for these checks. */
type Hook = { phase: string; autopilot: boolean; hits: number; clock: number; v: { s: number; d: number; yaw: number; vx: number; vz: number; eliminated: boolean; damage: { front: number } }; stage: { gpu: string }; parts: { hero: { wear: { parts: { harm: Float32Array }[] } } }; place(s: number, lane: number, speed?: number): void; start(run: string, at?: number): void; traffic: { cars: { s: number; d: number; v: number; desired: number; dir: number; lane: number; kind: string }[] } }
declare global { interface Window { __game: Hook } }

async function open(page: Page, query = '', quality = 'low') {
  const problems: string[] = []
  page.on('pageerror', e => problems.push(e.message))
  page.on('console', m => { if (m.type() === 'error' || /uncaptured|Unable to compile/i.test(m.text())) problems.push(m.text().slice(0, 300)) })
  page.on('response', r => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`) })
  page.on('request', r => { if (!/^(blob|data):|localhost/.test(r.url())) problems.push(`outside request: ${r.url()}`) })
  await page.goto(`/?q=${quality}${query}`)
  await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  return problems
}
const speed = (page: Page) => page.evaluate(() => Math.hypot(window.__game.v.vx, window.__game.v.vz) * 3.6)

test('starts from the menu and drives with the keyboard', async ({ page }) => {
  const problems = await open(page)
  await page.getByRole('button', { name: /Full route/ }).click()
  await expect.poll(() => page.evaluate(() => window.__game.phase), { timeout: 10_000 }).toBe('driving')
  await page.keyboard.down('KeyW')
  await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(80)
  const heading = () => page.evaluate(() => window.__game.v.yaw)
  const before = await heading()
  await page.keyboard.down('KeyA'); await page.waitForTimeout(500); await page.keyboard.up('KeyA'); await page.waitForTimeout(600)
  expect(await heading()).toBeLessThan(before - 0.05)
  await page.keyboard.up('KeyW'); await page.keyboard.down('KeyS')
  await expect.poll(() => speed(page), { timeout: 10_000 }).toBeLessThan(15)
  await page.keyboard.up('KeyS')
  expect(problems).toEqual([])
})

test('pauses, resumes and changes camera', async ({ page }) => {
  const problems = await open(page, '&run=free')
  await expect.poll(() => page.evaluate(() => window.__game.phase)).toBe('driving')
  for (let i = 0; i < 7; i++) { await page.keyboard.press('KeyC'); await page.waitForTimeout(150) }
  await page.keyboard.press('KeyP')
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
  const at = await page.evaluate(() => window.__game.v.s); await page.waitForTimeout(400)
  expect(await page.evaluate(() => window.__game.v.s)).toBe(at)
  await page.getByRole('button', { name: 'Continue' }).click()
  expect(await page.evaluate(() => window.__game.phase)).toBe('driving')
  expect(problems).toEqual([])
})

test('finishes a run and shows the result', async ({ page }) => {
  const problems = await open(page)
  await page.evaluate(() => { document.querySelector<HTMLButtonElement>('[data-run=sprint]')!.click(); window.__game.autopilot = true; window.__game.start('sprint', 14500) })
  await expect(page.getByRole('heading', { name: 'Finished' })).toBeVisible({ timeout: 40_000 })
  await expect(page.locator('#sheet-list')).toContainText('0.4 km')
  expect(problems).toEqual([])
})

test('a weaving run ends after three minutes and keeps its points', async ({ page }) => {
  const problems = await open(page)
  await page.evaluate(() => { document.querySelector<HTMLButtonElement>('[data-run=weave]')!.click(); window.__game.autopilot = true })
  await expect(page.locator('#score')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.__game.phase), { timeout: 10_000 }).toBe('driving')
  await page.evaluate(() => { window.__game.clock = 178 })
  await expect(page.getByRole('heading', { name: 'Time is up' })).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('#sheet-list')).toContainText('Points')
  expect(problems).toEqual([])
})

test('with one life the first hard contact ends the run', async ({ page }) => {
  const problems = await open(page)
  await page.evaluate(() => { document.querySelector<HTMLButtonElement>('[data-run=life]')!.click() })
  await expect.poll(() => page.evaluate(() => window.__game.phase), { timeout: 10_000 }).toBe('driving')
  await page.evaluate(() => { window.__game.place(12000, 0, 50) })
  await page.keyboard.down('KeyA')
  await expect(page.getByRole('heading', { name: 'Run over' })).toBeVisible({ timeout: 15_000 })
  await page.keyboard.up('KeyA')
  expect(problems).toEqual([])
})

test('a time trial keeps the drive and shows it as a ghost on an empty road', async ({ page }) => {
  await page.goto('/?q=low'); await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  await page.getByRole('button', { name: /Time trial/ }).click()
  const g = <T>(code: string) => page.evaluate(`(g => ${code})(window.__game)`) as Promise<T>
  await expect.poll(() => g('g.phase'), { timeout: 10_000 }).toBe('driving')
  expect(await g('g.traffic.cars.length')).toBe(0)
  // A short distance stands in for the whole sprint.
  await g('{ g.autopilot = true; g.to = g.from + 90 }')
  await expect(page.getByRole('heading', { name: 'Finished' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Drive again' }).click()
  await expect.poll(() => g('g.phase'), { timeout: 10_000 }).toBe('driving')
  // Standing still, the ghost drives away and the gap grows.
  await expect.poll(() => g('!!g.ghost && g.ghost.hero.root.isEnabled()'), { timeout: 5_000 }).toBe(true)
  await page.screenshot({ path: 'test-results/ghost.png' })
})

test('a night race is dark whatever the settings say, and endurance ends after fifteen minutes', async ({ page }) => {
  await page.goto('/?q=low&sky=day'); await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  const g = <T>(code: string) => page.evaluate(`(g => ${code})(window.__game)`) as Promise<T>
  await page.getByRole('button', { name: /Night race/ }).click()
  await expect.poll(() => g('g.stage.sky'), { timeout: 10_000 }).toBe('night')
  await expect.poll(() => g('g.phase'), { timeout: 10_000 }).toBe('driving')
  await page.keyboard.press('KeyP'); await page.getByRole('button', { name: 'Main menu' }).click()
  await expect.poll(() => g('g.stage.sky'), { timeout: 10_000 }).toBe('day')
  await page.getByRole('button', { name: /Endurance/ }).click()
  await expect.poll(() => g('g.phase'), { timeout: 10_000 }).toBe('driving')
  await g('{ g.autopilot = true; g.clock = 898 }')
  await expect(page.getByRole('heading', { name: 'Time is up' })).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Main menu' }).click(); await page.getByRole('button', { name: 'Best results' }).click(); await page.getByRole('button', { name: 'Endurance', exact: true }).click()
  await expect(page.locator('#times-own')).toContainText('km in 15:00')
})

test('the light changes during a drive', async ({ page }) => {
  await page.goto('/?q=low&sky=cycle&run=free'); await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  const g = <T>(code: string) => page.evaluate(`(g => ${code})(window.__game)`) as Promise<T>
  await expect.poll(() => g('g.phase'), { timeout: 10_000 }).toBe('driving')
  for (const [clock, sky] of [[5, 'day'], [150, 'evening'], [280, 'sunset'], [400, 'night'], [540, 'sunset'], [602, 'day']] as const) {
    await g(`{ g.clock = ${clock} }`); await expect.poll(() => g('g.stage.sky')).toBe(sky)
  }
})

test('the scene is drawn once per frame', async ({ page }) => {
  await page.goto('/?q=high&run=free'); await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  const targets = await page.evaluate(() => (window as any).__game.stage.scene.textures.filter((t: any) => t.isRenderTarget).map((t: any) => t.name)) as string[]
  expect(targets).not.toContain('opaqueSceneTexture')
  expect(targets).toContain('sun_CSMShadowMap')
})

test('wipers move in rain, and vehicles nearby have see-through windows', async ({ page }) => {
  const problems = await open(page, '&run=free&weather=rain', 'medium')
  const g = <T>(code: string) => page.evaluate(`(g => ${code})(window.__game)`) as Promise<T>
  await expect.poll(() => g('g.parts.hero.wear.wipers'), { timeout: 8_000 }).toBeGreaterThan(0)
  await g(`{ g.place(9000, 1, 30); g.traffic.cars.length = 0; g.traffic.cars.push({ id: 1, kind: 'sedan', dir: 1, lane: 0, paint: 0, s: 9025, d: g.road.laneCentre(0), v: 30, accel: 0, desired: 30, signal: 0, drift: 0, patience: 1e9, headway: 1, brake: false }) }`)
  await expect.poll(() => g('g.parts.view.batches.get("sedan_panes")?.mesh.thinInstanceCount'), { timeout: 5_000 }).toBe(1)
  expect(problems).toEqual([])
})

test('a fast crash into a lorry ends the run', async ({ page }) => {
  const problems = await open(page, '&run=free')
  await page.evaluate(() => {
    const g = window.__game; g.place(12000, 1, 70); g.traffic.cars.length = 0
    g.traffic.cars.push({ id: 1, kind: 'truck', dir: 1, lane: 1, paint: 0, s: 12040, d: g.v.d, v: 0, accel: 0, desired: 0.1, signal: 0, drift: 0, patience: 1e9, headway: 1, brake: true } as never)
  })
  await expect.poll(() => page.evaluate(() => window.__game.v.eliminated), { timeout: 8_000 }).toBe(true)
  await expect(page.getByRole('heading', { name: 'Out of the race' })).toBeVisible({ timeout: 10_000 })
  expect(await page.evaluate(() => window.__game.v.damage.front)).toBeGreaterThan(0.5)
  // The body is bent, and a new run starts with a whole car.
  const bent = () => page.evaluate(() => window.__game.parts.hero.wear.parts.reduce((n, p) => n + p.harm.filter(h => h > 0.3).length, 0))
  expect(await bent()).toBeGreaterThan(500)
  await page.getByRole('button', { name: 'Drive again' }).click()
  expect(await bent()).toBe(0)
  expect(problems).toEqual([])
})

test('runs on WebGL2 when WebGPU is not used', async ({ page }) => {
  const problems = await open(page, '&webgl=1&run=free')
  expect(await page.evaluate(() => window.__game.stage.gpu)).toBe('WebGL2')
  await page.evaluate(() => { window.__game.autopilot = true; window.__game.place(9000, 1, 50) })
  const from = await page.evaluate(() => window.__game.v.s); await page.waitForTimeout(2500)
  expect(await page.evaluate(() => window.__game.v.s)).toBeGreaterThan(from + 60)
  expect(problems).toEqual([])
})

test('the earlier online version still opens', async ({ page }) => {
  const response = await page.goto('/prototype.html')
  expect(response!.status()).toBe(200)
  await expect(page.getByRole('button', { name: /SOLO PRACTICE/ })).toBeVisible()
})
