// End-to-end test: launches the built Electron app with Playwright, runs a real
// clamscan over a small test folder, and screenshots each UI state.
//
// Usage: node scripts/e2e.mjs [--shots-dir <dir>]
// Requires `npm run build` (dist/ and dist-electron/) to have run first.

import { _electron as electron } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

const argIndex = process.argv.indexOf('--shots-dir')
const shotsDir = argIndex > -1 ? process.argv[argIndex + 1] : 'e2e-shots'
const scanDir = path.resolve(shotsDir, 'scan-target')
mkdirSync(scanDir, { recursive: true })
writeFileSync(path.join(scanDir, 'clean-a.txt'), 'nothing to see here\n')
writeFileSync(path.join(scanDir, 'clean-b.txt'), 'plain text file\n')

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

// VSCode terminals export ELECTRON_RUN_AS_NODE=1, which turns electron.exe
// into plain Node and breaks the launch — always strip it.
const env = { ...process.env, CLAMAV_E2E: '1' }
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({ args: ['.'], env })
const page = await app.firstWindow()
await page.waitForSelector('.scan-idle', { timeout: 15000 })
const shot = (name) => page.screenshot({ path: path.join(shotsDir, name) })

// 1. Idle screen renders with branding and working engine status
await page.waitForSelector('.defs-chip', { timeout: 10000 })
await page.waitForFunction(
  () => document.querySelector('.defs-line')?.textContent?.includes('engine'),
  { timeout: 15000 },
)
check('idle renders', true)
check(
  'wordmark says ClamAV GUI',
  (await page.textContent('.wordmark-name'))?.replace(/\s+/g, ' ').trim() === 'ClamAV GUI',
)
const defsText = await page.textContent('.defs-chip')
check('engine detected', /engine \d/.test(defsText ?? ''), defsText?.trim())
await shot('1-idle.png')

// 2. Real scan of a clean folder (drives the actual clamscan.exe)
await page.evaluate((target) => window.clamav.startScan(target), scanDir)
await page.waitForSelector('.scan-running', { timeout: 10000 })
check('scan starts, UI switches to running', true)
await shot('2-scanning-loading.png')
await page.waitForSelector('.scan-results', { timeout: 180000 })
const verdictTitle = await page.textContent('.verdict-title')
check('clean scan verdict', verdictTitle === 'No threats found', verdictTitle ?? '')
const statValue = await page.textContent('.stat-row.wide .stat:first-child .stat-value')
check('scanned file count shown', statValue === '2', `scanned=${statValue}`)
await shot('3-results-clean.png')

// 3. Simulated infected scan (CLAMAV_E2E gate) to exercise the threat UI —
//    Windows Defender blocks real EICAR files, so detection events are injected.
await page.click('.verdict .btn.primary') // New scan
await page.waitForSelector('.scan-idle')
await page.evaluate(() => window.clamav.startScan('R:\\__simulate_infected__'))
await page.waitForSelector('.sonar-blip', { timeout: 15000 })
await page.click('button:has-text("Pause scan")')
await page.waitForSelector('button:has-text("Resume scan")', { timeout: 5000 })
check('pause stops scan and shows resume button', true)
const trojanBlips = await page.locator('.sonar-blip[data-threat-kind="trojan"]').count()
const wormBlips = await page.locator('.sonar-blip[data-threat-kind="worm"]').count()
check('trojan & worm radar blips rendered', trojanBlips === 1 && wormBlips === 1, `trojan=${trojanBlips}, worm=${wormBlips}`)
await shot('4-scanning-threats.png')
await page.click('button:has-text("Resume scan")')
await page.waitForSelector('.scan-results', { timeout: 30000 })
const infectedRows = await page.locator('.infected-row').count()
check('infected results listed', infectedRows === 3, `${infectedRows} rows`)
check(
  'threat verdict shown',
  (await page.textContent('.verdict-title')) === 'Threats detected',
)
await shot('5-results-infected.png')

// 4. History recorded both scans
await page.click('.rail-item:has-text("History")')
await page.waitForSelector('.history-row', { timeout: 10000 })
const historyRows = await page.locator('.history-row').count()
check('history has entries', historyRows >= 1, `${historyRows} rows`)
await shot('6-history.png')

// 5. Update + Settings views render
await page.click('.rail-item:has-text("Update")')
await page.waitForSelector('.update-card')
check('update view renders', true)
await shot('7-update.png')
await page.click('.rail-item:has-text("Settings")')
await page.waitForSelector('.settings-view')
const engineFact = await page.textContent('.engine-fact')
check('settings shows detected install', /clamav/i.test(engineFact ?? ''), engineFact?.trim())
const expectedMaxThreads = Math.max(1, os.cpus().length - 4)
const settingsSliderMax = await page.getAttribute('#scan-threads-setting', 'max')
check('thread setting max is cpu - 4', Number(settingsSliderMax) === expectedMaxThreads, `max=${settingsSliderMax}`)
await shot('8-settings.png')

await app.close()

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length > 0 ? 1 : 0)
