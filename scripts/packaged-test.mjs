// Smoke test for the packaged build: launches release/win-unpacked/ClamAV GUI.exe
// and checks the app boots and finds its bundled ClamAV.
import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import process from 'node:process'

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({
  executablePath: path.resolve('release/win-unpacked/ClamAV GUI.exe'),
  env,
})
const page = await app.firstWindow()
await page.waitForSelector('.scan-idle', { timeout: 20000 })
await page.waitForFunction(
  () => document.querySelector('.defs-line')?.textContent?.includes('engine'),
  { timeout: 20000 },
)
const chip = (await page.textContent('.defs-chip'))?.trim()
await page.click('.rail-item:has-text("Settings")')
await page.waitForSelector('.engine-fact')
const engineFact = (await page.textContent('.engine-fact'))?.trim()
await page.screenshot({ path: 'e2e-shots/10-packaged.png' })
await app.close()

console.log('status chip:', chip)
console.log('engine:', engineFact)
const ok = /engine 1\.5/.test(chip ?? '') && /resources[\\/]clamav/i.test(engineFact ?? '')
console.log(ok ? 'PASS packaged app boots and uses bundled ClamAV' : 'FAIL — see output above')
process.exit(ok ? 0 : 1)
