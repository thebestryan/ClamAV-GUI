// Manual test: click "Update definitions" in the real app and watch freshclam run.
import { _electron as electron } from 'playwright-core'
import path from 'node:path'
import process from 'node:process'

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({ args: ['.'], env })
const page = await app.firstWindow()
await page.waitForSelector('.rail-item', { timeout: 15000 })
await page.click('.rail-item:has-text("Update")')
await page.waitForSelector('.update-card')
await page.click('.update-card .btn.primary')
console.log('update started…')

const done = await page
  .waitForSelector('.update-outcome', { timeout: 600000 })
  .then((el) => el.textContent())
  .catch(() => 'TIMEOUT after 10 minutes')
console.log('outcome:', done)
await page.screenshot({ path: path.join('e2e-shots', '9-update-result.png') })
const log = await page.$$eval('.log-console .log-line', (els) => els.slice(-12).map((e) => e.textContent))
console.log(log.join('\n'))
await app.close()
