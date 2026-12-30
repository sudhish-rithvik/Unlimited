import { defineConfig } from '@playwright/test'

const port = Number(process.env.TEST_PORT ?? 3177)
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // The GPU is shared, so more than two games at once would disturb each other's timing.
  workers: 2,
  fullyParallel: true,
  // Each online test opens two games itself, so these run one at a time after the others.
  projects: [{ name: 'solo', testMatch: ['slice.spec.ts', 'menu.spec.ts'] }, { name: 'online', testMatch: 'online.spec.ts', workers: 1, dependencies: ['solo'] }],
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', viewport: { width: 1280, height: 720 }, launchOptions: { args: ['--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] } },
  webServer: { command: 'npm run build && npm start', url: `http://localhost:${port}`, env: { PORT: String(port), TIMES_DB: ':memory:' }, reuseExistingServer: false, timeout: 60_000 },
})
