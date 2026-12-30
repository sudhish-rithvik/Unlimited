/**
 * Measures the frame rate at 1920x1080 while the autopilot drives.
 * Usage: node scripts/bench.mjs [url] [preset...]   (preset:webgl uses WebGL2; VSYNC=1 keeps vertical sync and counts late frames; SKY and WEATHER choose the conditions)
 */
import { chromium } from '@playwright/test'
const [url = 'http://localhost:3000/', ...presets] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', ...(process.env.VSYNC ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync'])] })
for (const preset of presets.length ? presets : ['low', 'medium', 'high', 'ultra']) {
  const [q, gl] = preset.split(':')
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.goto(`${url}?q=${q}&sky=${process.env.SKY ?? "evening"}&weather=${process.env.WEATHER ?? "clear"}&run=free${gl ? '&webgl' : ''}`)
  await page.waitForFunction(() => window.__game && document.getElementById('loading').hidden, undefined, { timeout: 60000 })
  const r = await page.evaluate(async () => {
    const g = window.__game; g.autopilot = true; g.fixedScale = true; g.place(8000, 1, 60)
    await new Promise(r => setTimeout(r, 2500))
    const times = []; let last = performance.now(); const end = last + 7000, from = g.v.s
    await new Promise(done => { const f = t => { times.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else done() }; requestAnimationFrame(f) })
    times.sort((a, b) => a - b); const total = times.reduce((a, b) => a + b, 0), at = p => times[Math.floor(times.length * p)]
    return { gpu: g.stage.gpu, frames: times.length, average: Math.round(1000 * times.length / total), median: +at(.5).toFixed(1), p95: +at(.95).toFixed(1), p99: +at(.99).toFixed(1), worst: +at(.9999).toFixed(1), late: times.filter(t => t > 25).length, metres: Math.round(g.v.s - from), meshes: g.stage.scene.getActiveMeshes().length, triangles: Math.round(g.stage.scene.getActiveIndices() / 3), heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6) }
  })
  console.log(preset, JSON.stringify(r))
  await page.close()
}
await browser.close()
