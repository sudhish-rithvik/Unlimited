import { expect, test } from '@playwright/test'

type Hook = { conditions: { sky: string; weather: string }; stage: { sky: string }; phase: string; autopilot: boolean; assists: { tc: boolean }; input: { controls: { throttle: number } }; start(run: string, at?: number): void }
const game = <T>(page: import('@playwright/test').Page, f: (g: Hook) => T) => page.evaluate(`(${f.toString()})(window.__game)`) as Promise<T>

test('garage, settings, keys and best times', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', e => problems.push(e.message)); page.on('console', m => { if (m.type() === 'error') problems.push(m.text().slice(0, 300)) })
  await page.goto('/?q=low'); await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  const shot = (name: string) => page.screenshot({ path: `test-results/menu-${name}.png` })
  await shot('main')
  await page.getByRole('button', { name: 'Garage' }).click()
  await expect(page.locator('#car-data')).toContainText('PS')
  await page.getByRole('button', { name: 'Blue' }).click(); await expect(page.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'true')
  // Another car: its data, its body and its figures.
  await page.getByRole('button', { name: /Werra 600/ }).click()
  await expect(page.locator('#car-name')).toHaveText('Werra 600'); await expect(page.locator('#car-data')).toContainText('2.050 kg')
  await expect.poll(() => game(page, g => (g as unknown as { spec: { id: string } }).spec.id), { timeout: 15_000 }).toBe('werra')
  await shot('garage'); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByLabel('Traction control').selectOption('false')
  expect(await game(page, g => g.assists.tc)).toBe(false)
  // Light and weather change without loading the page again.
  await page.locator('#set-sky').selectOption('night'); await page.locator('#set-weather').selectOption('fog')
  await expect.poll(() => game(page, g => g.stage.sky)).toBe('night'); expect(await game(page, g => g.conditions)).toEqual({ sky: 'night', weather: 'fog' })
  // Throttle moves to J. Brake then takes J too, which swaps the two.
  await page.locator('[data-key=throttle]').click(); await page.keyboard.press('KeyJ'); await expect(page.locator('[data-key=throttle]')).toHaveText('J')
  await page.locator('[data-key=brake]').click(); await page.keyboard.press('KeyJ')
  await expect(page.locator('[data-key=brake]')).toHaveText('J'); await expect(page.locator('[data-key=throttle]')).toHaveText('S')
  await shot('settings'); await page.locator('#settings').getByRole('button', { name: 'Done' }).click()
  // The choices last, and the new key drives.
  await page.reload(); await expect(page.locator('#loading')).toBeHidden({ timeout: 20_000 })
  expect(await game(page, g => (g as unknown as { spec: { id: string } }).spec.id)).toBe('werra')
  await page.getByRole('button', { name: /Free drive/ }).click()
  await expect.poll(() => game(page, g => g.phase)).toBe('driving')
  await page.keyboard.down('KeyS'); await expect.poll(() => game(page, g => g.input.controls.throttle)).toBe(1); await page.keyboard.up('KeyS')
  await page.keyboard.press('KeyP'); await shot('pause')
  await page.locator('#sheet').getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByLabel('Quality')).toBeDisabled(); await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
  await page.getByRole('button', { name: 'Main menu' }).click()
  // A finish is kept.
  await page.getByRole('button', { name: /^Sprint/ }).click()
  await game(page, g => { g.autopilot = true; g.start('sprint', 14500) })
  await expect(page.getByRole('heading', { name: 'Finished' })).toBeVisible({ timeout: 40_000 })
  await expect(page.locator('#sheet-text')).toContainText('first result'); await shot('finish')
  await page.getByRole('button', { name: 'Main menu' }).click(); await page.getByRole('button', { name: 'Best results' }).click()
  await expect(page.locator('#times-own')).toContainText('Werra 600'); await expect(page.locator('#times-own')).toContainText('km/h'); await expect(page.locator('#times-all')).toContainText('No online finish yet.')
  await shot('times')
  expect(problems).toEqual([])
})
