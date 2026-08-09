import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { spawn, execFile } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

// Works in both ESM and the bundled-CJS output (vite shims import.meta.url).
const appDir = path.dirname(fileURLToPath(import.meta.url))
import type {
  ClamStatus,
  HistoryEntry,
  InfectedFile,
  ScanEvent,
  ScanSummary,
  Settings,
  UpdateEvent,
} from '../src/shared/types'

const isE2E = process.env.CLAMAV_E2E === '1'

let mainWindow: BrowserWindow | null = null

// ---------------------------------------------------------------------------
// Settings & data files (stored in the per-user app data folder)
// ---------------------------------------------------------------------------

const userData = () => app.getPath('userData')
const settingsFile = () => path.join(userData(), 'settings.json')
const historyFile = () => path.join(userData(), 'history.json')
const quarantineDir = () => path.join(userData(), 'quarantine')

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2))
}

function getSettings(): Settings {
  return readJson<Settings>(settingsFile(), { clamavDir: null })
}

function getHistory(): HistoryEntry[] {
  return readJson<HistoryEntry[]>(historyFile(), [])
}

function addHistory(entry: HistoryEntry) {
  const list = getHistory()
  list.unshift(entry)
  writeJson(historyFile(), list.slice(0, 200))
}

// ---------------------------------------------------------------------------
// Locating ClamAV
// ---------------------------------------------------------------------------

function hasClamscan(dir: string): boolean {
  try {
    return fs.existsSync(path.join(dir, 'clamscan.exe'))
  } catch {
    return false
  }
}

/** Search likely locations for a ClamAV install containing clamscan.exe. */
function autoDetectClamavDir(): string | null {
  const candidates: string[] = []
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'clamav'))
  // Portable layout: sibling folders of the app named like "clamav*" or "ClamAV*"
  const parents = [path.resolve(app.getAppPath(), '..'), path.resolve(process.cwd(), '..')]
  for (const parent of parents) {
    try {
      for (const name of fs.readdirSync(parent)) {
        if (/clamav/i.test(name)) candidates.push(path.join(parent, name))
      }
    } catch {
      /* parent unreadable — skip */
    }
  }
  const valid = candidates.filter(hasClamscan)
  // Prefer the highest version when several installs are present
  valid.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  return valid[0] ?? null
}

function resolveClamavDir(): string | null {
  const configured = getSettings().clamavDir
  if (configured && hasClamscan(configured)) return configured
  return autoDetectClamavDir()
}

function databaseDir(clamavDir: string): string {
  return path.join(clamavDir, 'database')
}

let versionCache: { dir: string; line: string } | null = null

function clamscanVersion(clamavDir: string): Promise<string | null> {
  if (versionCache && versionCache.dir === clamavDir) return Promise.resolve(versionCache.line)
  return new Promise((resolve) => {
    execFile(
      path.join(clamavDir, 'clamscan.exe'),
      ['--version'],
      { timeout: 30000 },
      (err, stdout) => {
        if (err || !stdout) return resolve(null)
        const line = stdout.trim().split(/\r?\n/)[0]
        versionCache = { dir: clamavDir, line }
        resolve(line)
      },
    )
  })
}

async function getStatus(): Promise<ClamStatus> {
  const dir = resolveClamavDir()
  if (!dir) {
    return {
      clamavDir: null,
      valid: false,
      problem: 'ClamAV was not found. Set its folder in Settings.',
      engineVersion: null,
      defsVersion: null,
      defsDate: null,
      defsAgeDays: null,
    }
  }
  const db = databaseDir(dir)
  const hasDb = ['daily.cvd', 'daily.cld'].some((f) => fs.existsSync(path.join(db, f)))
  // Version output looks like: "ClamAV 1.5.1/27832/Wed Nov 26 03:13:55 2025"
  const line = await clamscanVersion(dir)
  let engineVersion: string | null = null
  let defsVersion: string | null = null
  let defsDate: string | null = null
  let defsAgeDays: number | null = null
  if (line) {
    const m = line.match(/^ClamAV ([^/]+)(?:\/(\d+)\/(.+))?$/)
    if (m) {
      engineVersion = m[1]
      defsVersion = m[2] ?? null
      if (m[3]) {
        const d = new Date(m[3])
        if (!Number.isNaN(d.getTime())) {
          defsDate = d.toISOString()
          defsAgeDays = Math.floor((Date.now() - d.getTime()) / 86_400_000)
        }
      }
    }
  }
  return {
    clamavDir: dir,
    valid: hasDb && !!engineVersion,
    problem: !hasDb
      ? 'No virus database found. Run an update to download definitions.'
      : !engineVersion
        ? 'clamscan.exe did not respond. Check the ClamAV folder in Settings.'
        : null,
    engineVersion,
    defsVersion,
    defsDate,
    defsAgeDays,
  }
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

let scanProc: ChildProcessWithoutNullStreams | null = null
let scanCancelled = false

function sendScan(event: ScanEvent) {
  mainWindow?.webContents.send('scan:event', event)
}

/** Count files under a target so scan progress has a denominator. */
async function countFiles(target: string, cap = 200_000): Promise<{ total: number; capped: boolean }> {
  let stat
  try {
    stat = await fsp.stat(target)
  } catch {
    return { total: 0, capped: false }
  }
  if (stat.isFile()) return { total: 1, capped: false }
  let count = 0
  const stack = [target]
  while (stack.length > 0) {
    const dir = stack.pop() as string
    let entries
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) stack.push(path.join(dir, e.name))
      else if (e.isFile()) {
        count++
        if (count >= cap) return { total: count, capped: true }
      }
    }
  }
  return { total: count, capped: false }
}

function parseSummary(text: string): ScanSummary | null {
  if (!text.includes('SCAN SUMMARY')) return null
  const grab = (re: RegExp) => text.match(re)?.[1] ?? null
  const num = (re: RegExp) => {
    const v = grab(re)
    return v === null ? 0 : Number(v)
  }
  const known = grab(/Known viruses: (\d+)/)
  return {
    knownViruses: known === null ? null : Number(known),
    scannedFiles: num(/Scanned files: (\d+)/),
    scannedDirs: num(/Scanned directories: (\d+)/),
    infectedCount: num(/Infected files: (\d+)/),
    dataScanned: grab(/Data scanned: (.+)/),
    errors: num(/Total errors: (\d+)/),
  }
}

function startScan(target: string) {
  if (scanProc) return
  const dir = resolveClamavDir()
  if (!dir) {
    sendScan({ type: 'log', line: 'ClamAV not found. Set its folder in Settings.', kind: 'error' })
    sendScan({ type: 'done', status: 'error', exitCode: null, summary: null, infected: [], durationMs: 0 })
    return
  }

  if (isE2E && target.endsWith('__simulate_infected__')) {
    simulateInfectedScan(target)
    return
  }

  const started = Date.now()
  scanCancelled = false
  sendScan({ type: 'started', target })

  void countFiles(target).then(({ total, capped }) => sendScan({ type: 'total', total, capped }))

  const proc = spawn(
    path.join(dir, 'clamscan.exe'),
    ['--stdout', '--recursive', '--follow-dir-symlinks=0', '--follow-file-symlinks=0', target],
    { windowsHide: true },
  )
  scanProc = proc

  let scanned = 0
  const infected: InfectedFile[] = []
  let phase: 'loading' | 'scanning' = 'loading'
  let tail = ''
  let allOutput = ''
  let lastProgress = 0

  const handleLine = (line: string) => {
    if (!line) return
    allOutput += line + '\n'
    const found = line.match(/^(.*): (.+) FOUND$/)
    if (found) {
      phase = 'scanning'
      scanned++
      const file: InfectedFile = { path: found[1], signature: found[2] }
      infected.push(file)
      sendScan({ type: 'found', file })
      sendScan({ type: 'log', line, kind: 'error' })
    } else if (line.endsWith(': OK')) {
      phase = 'scanning'
      scanned++
      // Sample clean results into the log so it shows life without flooding
      if (scanned % 25 === 1) sendScan({ type: 'log', line, kind: 'info' })
    } else if (/^(LibClamAV Warning|WARNING)/.test(line)) {
      sendScan({ type: 'log', line, kind: 'warning' })
    } else if (line.trim()) {
      sendScan({ type: 'log', line, kind: 'info' })
    }
    const now = Date.now()
    if (now - lastProgress > 150) {
      lastProgress = now
      const current = found ? found[1] : line.endsWith(': OK') ? line.slice(0, -4) : ''
      sendScan({ type: 'progress', scanned, infected: infected.length, currentFile: current, phase })
    }
  }

  const onData = (chunk: Buffer) => {
    tail += chunk.toString('utf-8')
    const lines = tail.split(/\r\n|\n|\r/)
    tail = lines.pop() ?? ''
    for (const line of lines) handleLine(line)
  }
  proc.stdout.on('data', onData)
  proc.stderr.on('data', onData)

  proc.on('close', (code) => {
    if (tail) handleLine(tail)
    scanProc = null
    const summary = parseSummary(allOutput)
    if (summary) scanned = Math.max(scanned, summary.scannedFiles)
    sendScan({ type: 'progress', scanned, infected: infected.length, currentFile: '', phase })
    const status = scanCancelled
      ? 'cancelled'
      : code === 0
        ? 'clean'
        : code === 1
          ? 'infected'
          : infected.length > 0
            ? 'infected'
            : 'error'
    const durationMs = Date.now() - started
    sendScan({ type: 'done', status, exitCode: code, summary, infected, durationMs })
    addHistory({
      id: crypto.randomUUID(),
      date: new Date(started).toISOString(),
      target,
      status,
      scannedFiles: summary?.scannedFiles ?? scanned,
      infected,
      durationMs,
    })
  })

  proc.on('error', (err) => {
    scanProc = null
    sendScan({ type: 'log', line: `Could not start clamscan: ${err.message}`, kind: 'error' })
    sendScan({ type: 'done', status: 'error', exitCode: null, summary: null, infected: [], durationMs: Date.now() - started })
  })
}

/**
 * E2E-only pretend scan used to exercise the infected-results UI, because
 * Windows Defender blocks reading real EICAR files during automated tests.
 * Never runs outside CLAMAV_E2E=1.
 */
function simulateInfectedScan(target: string) {
  const started = Date.now()
  sendScan({ type: 'started', target })
  sendScan({ type: 'total', total: 128, capped: false })
  const infected: InfectedFile[] = [
    { path: 'R:\\Downloads\\installer_crack.exe', signature: 'Win.Trojan.Generic-9937201-0' },
    { path: 'R:\\Downloads\\eicar.com', signature: 'Win.Test.EICAR_HDB-1' },
  ]
  let scanned = 0
  const timer = setInterval(() => {
    scanned += 16
    sendScan({ type: 'progress', scanned, infected: scanned >= 64 ? 2 : 0, currentFile: `R:\\Downloads\\file_${scanned}.bin`, phase: 'scanning' })
    if (scanned === 64) for (const f of infected) sendScan({ type: 'found', file: f })
    if (scanned >= 128) {
      clearInterval(timer)
      sendScan({
        type: 'done',
        status: 'infected',
        exitCode: 1,
        summary: { knownViruses: 8708924, scannedFiles: 128, scannedDirs: 4, infectedCount: 2, dataScanned: '512.00 MB', errors: 0 },
        infected,
        durationMs: Date.now() - started,
      })
    }
  }, 60)
}

function cancelScan() {
  if (!scanProc) return
  scanCancelled = true
  scanProc.kill()
}

// ---------------------------------------------------------------------------
// Updating definitions (freshclam)
// ---------------------------------------------------------------------------

let updateProc: ChildProcessWithoutNullStreams | null = null

function sendUpdate(event: UpdateEvent) {
  mainWindow?.webContents.send('update:event', event)
}

function startUpdate() {
  if (updateProc) return
  const dir = resolveClamavDir()
  if (!dir) {
    sendUpdate({ type: 'log', line: 'ClamAV not found. Set its folder in Settings.', kind: 'error' })
    sendUpdate({ type: 'done', ok: false, exitCode: null })
    return
  }
  const args = [`--datadir=${databaseDir(dir)}`]
  const conf = path.join(dir, 'freshclam.conf')
  if (fs.existsSync(conf)) args.unshift(`--config-file=${conf}`)

  sendUpdate({ type: 'started' })
  const proc = spawn(path.join(dir, 'freshclam.exe'), args, { windowsHide: true })
  updateProc = proc

  let tail = ''
  const onData = (chunk: Buffer) => {
    tail += chunk.toString('utf-8')
    const lines = tail.split(/\r\n|\n|\r/)
    tail = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const kind = /error|failed|can't/i.test(line) ? 'error' : /warning/i.test(line) ? 'warning' : 'info'
      sendUpdate({ type: 'log', line, kind })
    }
  }
  proc.stdout.on('data', onData)
  proc.stderr.on('data', onData)
  proc.on('close', (code) => {
    updateProc = null
    versionCache = null
    sendUpdate({ type: 'done', ok: code === 0, exitCode: code })
  })
  proc.on('error', (err) => {
    updateProc = null
    sendUpdate({ type: 'log', line: `Could not start freshclam: ${err.message}`, kind: 'error' })
    sendUpdate({ type: 'done', ok: false, exitCode: null })
  })
}

// ---------------------------------------------------------------------------
// Quarantine
// ---------------------------------------------------------------------------

async function quarantineFile(filePath: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const dir = quarantineDir()
    await fsp.mkdir(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dest = path.join(dir, `${stamp}_${path.basename(filePath)}.quarantined`)
    await fsp.rename(filePath, dest)
    const meta = `${dest}.json`
    await fsp.writeFile(meta, JSON.stringify({ originalPath: filePath, quarantinedAt: new Date().toISOString() }, null, 2))
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// ---------------------------------------------------------------------------
// IPC wiring
// ---------------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('status:get', () => getStatus())
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:set', (_e, settings: Settings) => {
    versionCache = null
    writeJson(settingsFile(), settings)
    return getStatus()
  })
  ipcMain.handle('settings:autodetect', () => autoDetectClamavDir())
  ipcMain.handle('history:get', () => getHistory())
  ipcMain.handle('history:clear', () => writeJson(historyFile(), []))
  ipcMain.handle('scan:start', (_e, target: string) => startScan(target))
  ipcMain.handle('scan:cancel', () => cancelScan())
  ipcMain.handle('update:start', () => startUpdate())
  ipcMain.handle('quarantine:file', (_e, filePath: string) => quarantineFile(filePath))
  ipcMain.handle('shell:showItem', (_e, filePath: string) => shell.showItemInFolder(filePath))
  ipcMain.handle('shell:openPath', (_e, dirPath: string) => shell.openPath(dirPath))
  ipcMain.handle('quarantine:dir', () => quarantineDir())
  ipcMain.handle('dialog:pick', async (_e, kind: 'file' | 'folder') => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: kind === 'folder' ? ['openDirectory'] : ['openFile'],
      title: kind === 'folder' ? 'Choose a folder to scan' : 'Choose a file to scan',
    })
    return result.canceled ? null : result.filePaths[0]
  })
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#081820',
    title: 'ClamAV GUI',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#081820',
      symbolColor: '#7fa3b2',
      height: 40,
    },
    webPreferences: {
      preload: path.join(appDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mainWindow.setMenuBarVisibility(false)

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    void mainWindow.loadFile(path.join(appDir, '../dist/index.html'))
  }
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  scanProc?.kill()
  updateProc?.kill()
  app.quit()
})
