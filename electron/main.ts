import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import electronUpdater from 'electron-updater'
import { spawn, execFile } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

// Works in both ESM and the bundled-CJS output (vite shims import.meta.url).
const appDir = path.dirname(fileURLToPath(import.meta.url))
import type {
  AppUpdateStatus,
  ClamStatus,
  HistoryEntry,
  InfectedFile,
  ScanEvent,
  ScanSummary,
  Settings,
  UpdateEvent,
} from '../src/shared/types'

const { autoUpdater } = electronUpdater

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

const CPU_THREADS = Math.max(1, os.cpus().length)
const MAX_SCAN_THREADS = Math.max(1, CPU_THREADS - 4)
const DEFAULT_SCAN_THREADS = Math.max(1, Math.min(4, MAX_SCAN_THREADS))

function clampThreads(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_SCAN_THREADS
  return Math.max(1, Math.min(MAX_SCAN_THREADS, n))
}

function getSettings(): Settings {
  const raw = readJson<Partial<Settings>>(settingsFile(), {})
  return {
    clamavDir: typeof raw.clamavDir === 'string' && raw.clamavDir.trim() ? raw.clamavDir : null,
    scanThreads: clampThreads(raw.scanThreads),
  }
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

function hasClamd(dir: string): boolean {
  try {
    return fs.existsSync(path.join(dir, 'clamd.exe')) && fs.existsSync(path.join(dir, 'clamdscan.exe'))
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
      { timeout: 30000, cwd: clamavDir, windowsHide: true },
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
      cpuThreads: CPU_THREADS,
      maxScanThreads: MAX_SCAN_THREADS,
      supportsMultithread: false,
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
    cpuThreads: CPU_THREADS,
    maxScanThreads: MAX_SCAN_THREADS,
    supportsMultithread: hasClamd(dir),
  }
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

const MAX_DIR_RECURSION = 64

interface ScanSession {
  dir: string
  target: string
  startedAt: string
  legStarted: number
  elapsedMs: number
  scanned: number
  errorCount: number
  infected: InfectedFile[]
  infectedPaths: Set<string>
  scannedPaths: Set<string>
  filesPromise: Promise<{ files: string[]; total: number; capped: boolean }>
  allFiles: string[] | null
  paused: boolean
  pausing: boolean
  cancelled: boolean
  running: boolean
  listFilePath: string | null
  sim?: {
    timer: ReturnType<typeof setInterval> | null
    scanned: number
    infected: InfectedFile[]
    foundSent: boolean
  }
}

let session: ScanSession | null = null
let scanProc: ChildProcessWithoutNullStreams | null = null
let clamdProc: ChildProcessWithoutNullStreams | null = null
let clamdPingTimer: ReturnType<typeof setInterval> | null = null
let clamdConfPath: string | null = null

function normPath(filePath: string): string {
  const resolved = path.resolve(filePath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function sendScan(event: ScanEvent) {
  mainWindow?.webContents.send('scan:event', event)
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close((err) => (err ? reject(err) : resolve(port)))
    })
  })
}

function removeFileQuietly(filePath: string | null) {
  if (!filePath) return
  try {
    fs.unlinkSync(filePath)
  } catch {
    /* already removed */
  }
}

function cleanupClamdArtifacts() {
  if (clamdPingTimer) {
    clearInterval(clamdPingTimer)
    clamdPingTimer = null
  }
  removeFileQuietly(clamdConfPath)
  clamdConfPath = null
}

function cleanupSessionListFile(s: ScanSession | null) {
  if (!s?.listFilePath) return
  removeFileQuietly(s.listFilePath)
  s.listFilePath = null
}

function stopClamdGracefully(port: number, proc: ChildProcessWithoutNullStreams): Promise<void> {
  return new Promise((resolve) => {
    if (proc.exitCode !== null || proc.killed) {
      resolve()
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(killer)
      resolve()
    }
    proc.once('close', finish)
    const killer = setTimeout(() => {
      try {
        proc.kill()
      } catch {
        /* ignore */
      }
      finish()
    }, 2000)

    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write('SHUTDOWN\n')
      sock.end()
    })
    sock.on('error', () => {
      try {
        proc.kill()
      } catch {
        /* ignore */
      }
    })
  })
}

/**
 * Collect files under a target for progress counting and pause/resume checkpoints.
 * Skips symlinks/junctions, caps recursion depth at MAX_DIR_RECURSION, and tracks
 * visited realpaths so cyclic junctions or volume mounts can never loop endlessly.
 */
async function collectFiles(
  target: string,
  opts?: { onCount?: (count: number) => void; shouldStop?: () => boolean },
): Promise<{ files: string[]; total: number; capped: boolean }> {
  let stat
  try {
    stat = await fsp.lstat(target)
  } catch {
    return { files: [], total: 0, capped: false }
  }
  if (stat.isSymbolicLink()) return { files: [], total: 0, capped: false }
  if (stat.isFile()) return { files: [target], total: 1, capped: false }

  const files: string[] = []
  const visitedDirs = new Set<string>()
  try {
    visitedDirs.add(normPath(await fsp.realpath(target)))
  } catch {
    visitedDirs.add(normPath(target))
  }

  let lastEmit = 0
  const stack: { dir: string; depth: number }[] = [{ dir: target, depth: 0 }]
  while (stack.length > 0) {
    if (opts?.shouldStop?.()) break
    const { dir, depth } = stack.pop() as { dir: string; depth: number }
    let entries
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (depth >= MAX_DIR_RECURSION) continue
        let realKey: string
        try {
          realKey = normPath(await fsp.realpath(full))
        } catch {
          continue
        }
        if (visitedDirs.has(realKey)) continue
        visitedDirs.add(realKey)
        stack.push({ dir: full, depth: depth + 1 })
      } else if (e.isFile()) {
        files.push(full)
      }
    }
    if (opts?.onCount) {
      const now = Date.now()
      if (now - lastEmit > 250) {
        lastEmit = now
        opts.onCount(files.length)
      }
    }
  }
  return { files, total: files.length, capped: false }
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

function finalizeSession(
  s: ScanSession,
  status: 'clean' | 'infected' | 'error' | 'cancelled',
  exitCode: number | null,
  summary: ScanSummary | null,
  addCurrentLegTime = true,
) {
  if (session !== s) return
  if (addCurrentLegTime && s.running) {
    s.elapsedMs += Date.now() - s.legStarted
  }
  cleanupClamdArtifacts()
  cleanupSessionListFile(s)
  if (s.sim?.timer) {
    clearInterval(s.sim.timer)
    s.sim.timer = null
  }
  scanProc = null
  clamdProc = null
  session = null

  const finalScanned = Math.max(s.scanned, summary?.scannedFiles ?? 0)
  const finalSummary: ScanSummary | null = summary
    ? {
        ...summary,
        scannedFiles: finalScanned,
        infectedCount: Math.max(summary.infectedCount, s.infected.length),
        errors: Math.max(summary.errors, s.errorCount),
      }
    : null
  sendScan({ type: 'progress', scanned: finalScanned, infected: s.infected.length, currentFile: '', phase: 'scanning' })
  sendScan({ type: 'done', status, exitCode, summary: finalSummary, infected: s.infected, durationMs: s.elapsedMs })
  addHistory({
    id: crypto.randomUUID(),
    date: s.startedAt,
    target: s.target,
    status,
    scannedFiles: finalScanned,
    infected: s.infected,
    durationMs: s.elapsedMs,
  })
}

async function enterPausedState(s: ScanSession) {
  if (session !== s) return
  s.elapsedMs += Date.now() - s.legStarted
  cleanupClamdArtifacts()
  cleanupSessionListFile(s)
  scanProc = null
  clamdProc = null
  s.running = false
  s.pausing = false

  if (s.cancelled) {
    finalizeSession(s, 'cancelled', null, null, false)
    return
  }

  if (!s.allFiles) {
    const collected = await s.filesPromise
    s.allFiles = collected.files
  }

  if (s.cancelled || session !== s) {
    if (session === s) finalizeSession(s, 'cancelled', null, null, false)
    return
  }

  const remaining = s.allFiles.filter((f) => !s.scannedPaths.has(normPath(f)))
  if (remaining.length === 0) {
    const finalStatus = s.infected.length > 0 ? 'infected' : 'clean'
    finalizeSession(s, finalStatus, finalStatus === 'infected' ? 1 : 0, null, false)
    return
  }

  s.paused = true
  sendScan({
    type: 'log',
    line: `Scan paused (${s.scanned.toLocaleString()} scanned, ${remaining.length.toLocaleString()} remaining).`,
    kind: 'info',
  })
  sendScan({ type: 'paused' })
}

function recordSessionFound(s: ScanSession, filePath: string, signature: string, rawLine: string) {
  const key = normPath(filePath)
  s.scannedPaths.add(key)
  if (!s.infectedPaths.has(key)) {
    s.infectedPaths.add(key)
    s.scanned++
    const file: InfectedFile = { path: filePath, signature }
    s.infected.push(file)
    sendScan({ type: 'found', file })
    sendScan({ type: 'log', line: rawLine, kind: 'error' })
  }
}

function recordSessionClean(s: ScanSession, filePath: string, rawLine: string) {
  const key = normPath(filePath)
  if (!s.scannedPaths.has(key)) {
    s.scannedPaths.add(key)
    s.scanned++
    if (s.scanned % 25 === 1) sendScan({ type: 'log', line: rawLine, kind: 'info' })
  }
}

function startScan(target: string) {
  if (session) return
  const dir = resolveClamavDir()
  if (!dir) {
    sendScan({ type: 'log', line: 'ClamAV not found. Set its folder in Settings.', kind: 'error' })
    sendScan({ type: 'done', status: 'error', exitCode: null, summary: null, infected: [], durationMs: 0 })
    return
  }

  const configuredThreads = getSettings().scanThreads

  if (isE2E && target.endsWith('__simulate_infected__')) {
    simulateInfectedScan(dir, target, configuredThreads)
    return
  }

  const useMulti = configuredThreads > 1 && hasClamd(dir)
  const effectiveThreads = useMulti ? configuredThreads : 1

  const now = Date.now()
  const s: ScanSession = {
    dir,
    target,
    startedAt: new Date(now).toISOString(),
    legStarted: now,
    elapsedMs: 0,
    scanned: 0,
    errorCount: 0,
    infected: [],
    infectedPaths: new Set(),
    scannedPaths: new Set(),
    filesPromise: Promise.resolve({ files: [], total: 0, capped: false }),
    allFiles: null,
    paused: false,
    pausing: false,
    cancelled: false,
    running: true,
    listFilePath: null,
  }
  session = s

  sendScan({ type: 'started', target, threads: effectiveThreads })
  s.filesPromise = collectFiles(target, {
    onCount: (count) => {
      if (session === s) sendScan({ type: 'total', total: count, capped: false })
    },
    shouldStop: () => s.cancelled || session !== s,
  })
  void s.filesPromise.then(({ files, total, capped }) => {
    s.allFiles = files
    if (session === s) sendScan({ type: 'total', total, capped })
  })

  runScanLeg(s, effectiveThreads, null)
}

function runScanLeg(s: ScanSession, threads: number, listFilePath: string | null) {
  if (threads > 1 && hasClamd(s.dir)) {
    void startMultiThreadLeg(s, threads, listFilePath)
  } else {
    startSingleThreadLeg(s, listFilePath)
  }
}

function startSingleThreadLeg(s: ScanSession, listFilePath: string | null) {
  const args = [
    '--stdout',
    '--recursive',
    '--follow-dir-symlinks=0',
    '--follow-file-symlinks=0',
    `--max-dir-recursion=${MAX_DIR_RECURSION}`,
    ...(listFilePath ? [`--file-list=${listFilePath}`] : [s.target]),
  ]
  const proc = spawn(path.join(s.dir, 'clamscan.exe'), args, { cwd: s.dir, windowsHide: true })
  scanProc = proc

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
      recordSessionFound(s, found[1], found[2], line)
    } else if (line.endsWith(': OK')) {
      phase = 'scanning'
      recordSessionClean(s, line.slice(0, -4), line)
    } else if (line.endsWith(': Empty file')) {
      phase = 'scanning'
      recordSessionClean(s, line.slice(0, -12), line)
    } else if (/^(LibClamAV Warning|WARNING)/.test(line)) {
      sendScan({ type: 'log', line, kind: 'warning' })
    } else if (line.trim()) {
      sendScan({ type: 'log', line, kind: 'info' })
    }
    const now = Date.now()
    if (now - lastProgress > 150) {
      lastProgress = now
      const current = found
        ? found[1]
        : line.endsWith(': OK')
          ? line.slice(0, -4)
          : line.endsWith(': Empty file')
            ? line.slice(0, -12)
            : ''
      sendScan({ type: 'progress', scanned: s.scanned, infected: s.infected.length, currentFile: current, phase })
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
    if (s.pausing && !s.cancelled) {
      void enterPausedState(s)
      return
    }
    const summary = parseSummary(allOutput)
    const status = s.cancelled
      ? 'cancelled'
      : code === 0
        ? 'clean'
        : code === 1
          ? 'infected'
          : s.infected.length > 0
            ? 'infected'
            : 'error'
    finalizeSession(s, status, code, summary)
  })

  proc.on('error', (err) => {
    scanProc = null
    sendScan({ type: 'log', line: `Could not start clamscan: ${err.message}`, kind: 'error' })
    finalizeSession(s, 'error', null, null)
  })
}

async function startMultiThreadLeg(s: ScanSession, threads: number, listFilePath: string | null) {
  let port: number
  try {
    port = await findFreePort()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    sendScan({ type: 'log', line: `Could not allocate local port for scanner: ${msg}`, kind: 'error' })
    finalizeSession(s, 'error', null, null)
    return
  }

  if (s.cancelled) {
    finalizeSession(s, 'cancelled', null, null)
    return
  }
  if (s.pausing) {
    await enterPausedState(s)
    return
  }

  const confPath = path.join(os.tmpdir(), `clamav-gui-clamd-${process.pid}-${Date.now()}.conf`)
  clamdConfPath = confPath
  try {
    fs.writeFileSync(
      confPath,
      [
        `TCPSocket ${port}`,
        'TCPAddr 127.0.0.1',
        `MaxThreads ${threads}`,
        `MaxQueue ${Math.max(200, threads * 4)}`,
        `MaxDirectoryRecursion ${MAX_DIR_RECURSION}`,
        'LogClean yes',
        'FollowDirectorySymlinks no',
        'FollowFileSymlinks no',
      ].join('\n'),
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    sendScan({ type: 'log', line: `Could not write scanner config: ${msg}`, kind: 'error' })
    finalizeSession(s, 'error', null, null)
    return
  }

  sendScan({ type: 'log', line: `Starting background scanner with ${threads} concurrent threads…`, kind: 'info' })

  const certsDir = path.join(s.dir, 'certs')
  const clamdArgs = [
    '--foreground',
    `--config-file=${confPath}`,
    `--datadir=${databaseDir(s.dir)}`,
    ...(fs.existsSync(certsDir) ? [`--cvdcertsdir=${certsDir}`] : []),
  ]
  const daemon = spawn(path.join(s.dir, 'clamd.exe'), clamdArgs, { cwd: s.dir, windowsHide: true })
  clamdProc = daemon

  let phase: 'loading' | 'scanning' = 'loading'
  let clamdTail = ''
  let scanTail = ''
  let scanOutput = ''
  let lastProgress = 0
  let scanStarted = false
  let legEnded = false

  const handleClamdLine = (line: string) => {
    if (!line) return
    const found = line.match(/^(.*): (.+) FOUND$/)
    if (found) {
      phase = 'scanning'
      recordSessionFound(s, found[1], found[2], line)
    } else if (line.endsWith(': OK')) {
      phase = 'scanning'
      recordSessionClean(s, line.slice(0, -4), line)
    } else if (line.endsWith(': Empty file')) {
      phase = 'scanning'
      recordSessionClean(s, line.slice(0, -12), line)
    } else if (/:\s+.+ERROR$/.test(line) || /^(LibClamAV Warning|WARNING|ERROR)/.test(line)) {
      const errMatch = line.match(/^(.*):\s+.+ERROR$/)
      if (errMatch) s.scannedPaths.add(normPath(errMatch[1]))
      if (/ERROR/.test(line)) s.errorCount++
      sendScan({ type: 'log', line, kind: 'warning' })
    }
    const now = Date.now()
    if (now - lastProgress > 150) {
      lastProgress = now
      const current = found
        ? found[1]
        : line.endsWith(': OK')
          ? line.slice(0, -4)
          : line.endsWith(': Empty file')
            ? line.slice(0, -12)
            : ''
      sendScan({ type: 'progress', scanned: s.scanned, infected: s.infected.length, currentFile: current, phase })
    }
  }

  const onClamdData = (chunk: Buffer) => {
    clamdTail += chunk.toString('utf-8')
    const lines = clamdTail.split(/\r\n|\n|\r/)
    clamdTail = lines.pop() ?? ''
    for (const line of lines) handleClamdLine(line)
  }
  daemon.stdout.on('data', onClamdData)
  daemon.stderr.on('data', onClamdData)

  daemon.on('error', (err) => {
    if (legEnded) return
    legEnded = true
    sendScan({ type: 'log', line: `Could not start background scanner (clamd): ${err.message}`, kind: 'error' })
    finalizeSession(s, 'error', null, null)
  })

  daemon.on('close', (code) => {
    if (clamdTail) {
      handleClamdLine(clamdTail)
      clamdTail = ''
    }
    if (!scanStarted && !legEnded) {
      legEnded = true
      if (s.pausing && !s.cancelled) {
        void enterPausedState(s)
      } else if (s.cancelled) {
        finalizeSession(s, 'cancelled', code, null)
      } else {
        sendScan({ type: 'log', line: `Background scanner exited unexpectedly (code ${code ?? 'unknown'}).`, kind: 'error' })
        finalizeSession(s, 'error', code, null)
      }
    }
  })

  const launchClient = () => {
    if (scanStarted || legEnded || s.cancelled || s.pausing) return
    scanStarted = true
    if (clamdPingTimer) {
      clearInterval(clamdPingTimer)
      clamdPingTimer = null
    }
    phase = 'scanning'
    sendScan({ type: 'progress', scanned: s.scanned, infected: s.infected.length, currentFile: '', phase })

    const clientArgs = [
      `--config-file=${confPath}`,
      '--multiscan',
      '--stdout',
      '--verbose',
      ...(listFilePath ? [`--file-list=${listFilePath}`] : [s.target]),
    ]
    const client = spawn(path.join(s.dir, 'clamdscan.exe'), clientArgs, { cwd: s.dir, windowsHide: true })
    scanProc = client

    const handleClientLine = (line: string) => {
      if (!line) return
      scanOutput += line + '\n'
      const found = line.match(/^(.*): (.+) FOUND$/)
      if (found) {
        recordSessionFound(s, found[1], found[2], line)
      } else if (/^(ERROR|WARNING|LibClamAV Warning)/.test(line)) {
        sendScan({ type: 'log', line, kind: 'warning' })
      }
    }

    const onClientData = (chunk: Buffer) => {
      scanTail += chunk.toString('utf-8')
      const lines = scanTail.split(/\r\n|\n|\r/)
      scanTail = lines.pop() ?? ''
      for (const line of lines) handleClientLine(line)
    }
    client.stdout.on('data', onClientData)
    client.stderr.on('data', onClientData)

    client.on('error', async (err) => {
      if (legEnded) return
      legEnded = true
      sendScan({ type: 'log', line: `Could not start clamdscan: ${err.message}`, kind: 'error' })
      await stopClamdGracefully(port, daemon)
      finalizeSession(s, 'error', null, null)
    })

    client.on('close', async (code) => {
      if (legEnded) return
      legEnded = true
      if (scanTail) {
        handleClientLine(scanTail)
        scanTail = ''
      }
      await stopClamdGracefully(port, daemon)
      if (clamdTail) {
        handleClamdLine(clamdTail)
        clamdTail = ''
      }
      if (s.pausing && !s.cancelled) {
        await enterPausedState(s)
        return
      }
      const summary = parseSummary(scanOutput)
      const status = s.cancelled
        ? 'cancelled'
        : code === 0
          ? 'clean'
          : code === 1
            ? 'infected'
            : s.infected.length > 0
              ? 'infected'
              : 'error'
      finalizeSession(s, status, code, summary)
    })
  }

  let pingInFlight = false
  clamdPingTimer = setInterval(() => {
    if (legEnded || scanStarted || s.cancelled || s.pausing || pingInFlight) return
    pingInFlight = true
    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write('PING\n')
    })
    sock.setTimeout(1000)
    sock.on('data', (buf) => {
      if (buf.toString('utf-8').includes('PONG')) {
        sock.destroy()
        pingInFlight = false
        launchClient()
      }
    })
    const reset = () => {
      pingInFlight = false
      sock.destroy()
    }
    sock.on('error', reset)
    sock.on('timeout', reset)
    sock.on('close', () => {
      pingInFlight = false
    })
  }, 300)
}

/**
 * E2E-only pretend scan used to exercise the infected-results and pause/resume UI,
 * because Windows Defender blocks reading real EICAR files during automated tests.
 * Never runs outside CLAMAV_E2E=1.
 */
function runSimTimer(s: ScanSession) {
  if (!s.sim) return
  s.sim.timer = setInterval(() => {
    if (!s.sim || s.paused || s.cancelled) return
    s.sim.scanned += 16
    s.scanned = s.sim.scanned
    sendScan({
      type: 'progress',
      scanned: s.scanned,
      infected: s.sim.scanned >= 64 ? s.sim.infected.length : 0,
      currentFile: `R:\\Downloads\\file_${s.scanned}.bin`,
      phase: 'scanning',
    })
    if (s.sim.scanned >= 64 && !s.sim.foundSent) {
      s.sim.foundSent = true
      for (const f of s.sim.infected) {
        s.infected.push(f)
        sendScan({ type: 'found', file: f })
      }
    }
    if (s.sim.scanned >= 128) {
      if (s.sim.timer) clearInterval(s.sim.timer)
      s.sim.timer = null
      finalizeSession(s, 'infected', 1, {
        knownViruses: 8708924,
        scannedFiles: 128,
        scannedDirs: 4,
        infectedCount: s.sim.infected.length,
        dataScanned: '512.00 MB',
        errors: 0,
      })
    }
  }, 160)
}

function simulateInfectedScan(dir: string, target: string, threads: number) {
  const now = Date.now()
  const simInfected: InfectedFile[] = [
    { path: 'R:\\Downloads\\installer_crack.exe', signature: 'Win.Trojan.Generic-9937201-0' },
    { path: 'R:\\Downloads\\net_spread.exe', signature: 'Win.Worm.Conficker-7281-0' },
    { path: 'R:\\Downloads\\eicar.com', signature: 'Win.Test.EICAR_HDB-1' },
  ]
  const s: ScanSession = {
    dir,
    target,
    startedAt: new Date(now).toISOString(),
    legStarted: now,
    elapsedMs: 0,
    scanned: 0,
    errorCount: 0,
    infected: [],
    infectedPaths: new Set(),
    scannedPaths: new Set(),
    filesPromise: Promise.resolve({ files: [], total: 128, capped: false }),
    allFiles: [],
    paused: false,
    pausing: false,
    cancelled: false,
    running: true,
    listFilePath: null,
    sim: { timer: null, scanned: 0, infected: simInfected, foundSent: false },
  }
  session = s
  sendScan({ type: 'started', target, threads })
  sendScan({ type: 'total', total: 128, capped: false })
  runSimTimer(s)
}

function pauseScan() {
  if (!session || !session.running || session.pausing || session.cancelled) return
  if (session.sim) {
    if (session.sim.timer) {
      clearInterval(session.sim.timer)
      session.sim.timer = null
    }
    session.elapsedMs += Date.now() - session.legStarted
    session.running = false
    session.paused = true
    sendScan({ type: 'log', line: `Scan paused (${session.scanned} scanned).`, kind: 'info' })
    sendScan({ type: 'paused' })
    return
  }
  session.pausing = true
  if (clamdPingTimer) {
    clearInterval(clamdPingTimer)
    clamdPingTimer = null
  }
  scanProc?.kill()
  clamdProc?.kill()
}

function resumeScan() {
  if (!session || !session.paused || session.running || session.cancelled) return
  const s = session
  const configuredThreads = getSettings().scanThreads
  const effectiveThreads = configuredThreads > 1 && hasClamd(s.dir) ? configuredThreads : 1

  if (s.sim) {
    s.paused = false
    s.running = true
    s.legStarted = Date.now()
    sendScan({ type: 'resumed', threads: effectiveThreads })
    sendScan({ type: 'log', line: 'Resuming scan…', kind: 'info' })
    runSimTimer(s)
    return
  }

  const remaining = (s.allFiles ?? []).filter((f) => !s.scannedPaths.has(normPath(f)))
  if (remaining.length === 0) {
    const finalStatus = s.infected.length > 0 ? 'infected' : 'clean'
    finalizeSession(s, finalStatus, finalStatus === 'infected' ? 1 : 0, null, false)
    return
  }

  const listPath = path.join(os.tmpdir(), `clamav-gui-files-${process.pid}-${Date.now()}.txt`)
  try {
    fs.writeFileSync(listPath, remaining.join('\n') + '\n', 'utf-8')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    sendScan({ type: 'log', line: `Could not write resume file list: ${msg}`, kind: 'error' })
    finalizeSession(s, 'error', null, null, false)
    return
  }

  s.listFilePath = listPath
  s.paused = false
  s.running = true
  s.legStarted = Date.now()
  sendScan({ type: 'resumed', threads: effectiveThreads })
  sendScan({ type: 'log', line: `Resuming scan (${remaining.length.toLocaleString()} files remaining)…`, kind: 'info' })
  runScanLeg(s, effectiveThreads, listPath)
}

function cancelScan() {
  if (!session) return
  session.cancelled = true
  session.pausing = false
  if (session.paused || session.sim) {
    finalizeSession(session, 'cancelled', null, null, !session.paused)
    return
  }
  if (clamdPingTimer) {
    clearInterval(clamdPingTimer)
    clamdPingTimer = null
  }
  scanProc?.kill()
  clamdProc?.kill()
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
  const certsDir = path.join(dir, 'certs')
  if (fs.existsSync(certsDir)) args.push(`--cvdcertsdir=${certsDir}`)
  const conf = path.join(dir, 'freshclam.conf')
  if (fs.existsSync(conf)) args.unshift(`--config-file=${conf}`)

  sendUpdate({ type: 'started' })
  const proc = spawn(path.join(dir, 'freshclam.exe'), args, { cwd: dir, windowsHide: true })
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
// App self-update (electron-updater via GitHub Releases)
// ---------------------------------------------------------------------------

let appUpdateStatus: AppUpdateStatus = {
  stage: 'idle',
  currentVersion: app.getVersion(),
}
let silentAppCheck = false

function setAppUpdateStatus(next: AppUpdateStatus) {
  appUpdateStatus = next
  mainWindow?.webContents.send('appUpdate:status', next)
}

function setupAutoUpdater() {
  const currentVersion = app.getVersion()
  if (!app.isPackaged) {
    appUpdateStatus = {
      stage: 'unsupported',
      currentVersion,
      reason: 'App self-updates are enabled in installed builds.',
    }
    return
  }

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    setAppUpdateStatus({ stage: 'checking', currentVersion })
  })
  autoUpdater.on('update-available', (info) => {
    silentAppCheck = false
    setAppUpdateStatus({ stage: 'available', currentVersion, version: info.version })
  })
  autoUpdater.on('update-not-available', () => {
    silentAppCheck = false
    setAppUpdateStatus({ stage: 'up-to-date', currentVersion })
  })
  autoUpdater.on('download-progress', (progress) => {
    const version =
      appUpdateStatus.stage === 'available' || appUpdateStatus.stage === 'downloading'
        ? appUpdateStatus.version
        : ''
    setAppUpdateStatus({
      stage: 'downloading',
      currentVersion,
      version,
      percent: Math.round(progress.percent),
    })
  })
  autoUpdater.on('update-downloaded', (info) => {
    silentAppCheck = false
    setAppUpdateStatus({ stage: 'downloaded', currentVersion, version: info.version })
  })
  autoUpdater.on('error', (err) => {
    if (silentAppCheck) {
      silentAppCheck = false
      setAppUpdateStatus({ stage: 'idle', currentVersion })
      return
    }
    const raw = err instanceof Error ? err.message : String(err)
    const firstLine = raw.split(/\r?\n/)[0]?.slice(0, 180) || 'Could not check for updates.'
    setAppUpdateStatus({ stage: 'error', currentVersion, message: firstLine })
  })
}

async function checkForAppUpdates(silent = false) {
  if (!app.isPackaged) {
    setAppUpdateStatus(appUpdateStatus)
    return
  }
  if (appUpdateStatus.stage === 'checking' || appUpdateStatus.stage === 'downloading') return
  silentAppCheck = silent
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    if (silent) {
      silentAppCheck = false
      setAppUpdateStatus({ stage: 'idle', currentVersion: app.getVersion() })
      return
    }
    const raw = err instanceof Error ? err.message : String(err)
    const firstLine = raw.split(/\r?\n/)[0]?.slice(0, 180) || 'Could not check for updates.'
    setAppUpdateStatus({ stage: 'error', currentVersion: app.getVersion(), message: firstLine })
  }
}

function installAppUpdate() {
  if (!app.isPackaged || appUpdateStatus.stage !== 'downloaded') return
  scanProc?.kill()
  clamdProc?.kill()
  cleanupClamdArtifacts()
  cleanupSessionListFile(session)
  updateProc?.kill()
  autoUpdater.quitAndInstall(false, true)
}

function runStartupAutoChecks() {
  if (!app.isPackaged || isE2E) return
  // Check for app updates from GitHub Releases silently in the background.
  void checkForAppUpdates(true)
  // Check / refresh virus definitions automatically via freshclam.
  void getStatus().then((st) => {
    if (st.clamavDir && !updateProc && !session) {
      startUpdate()
    }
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
  ipcMain.handle('settings:set', (_e, settings: Partial<Settings>) => {
    const prev = getSettings()
    const next: Settings = {
      clamavDir: settings.clamavDir !== undefined ? (settings.clamavDir?.trim() || null) : prev.clamavDir,
      scanThreads: settings.scanThreads !== undefined ? clampThreads(settings.scanThreads) : prev.scanThreads,
    }
    if (next.clamavDir !== prev.clamavDir) versionCache = null
    writeJson(settingsFile(), next)
    return getStatus()
  })
  ipcMain.handle('settings:autodetect', () => autoDetectClamavDir())
  ipcMain.handle('history:get', () => getHistory())
  ipcMain.handle('history:clear', () => writeJson(historyFile(), []))
  ipcMain.handle('scan:start', (_e, target: string) => startScan(target))
  ipcMain.handle('scan:pause', () => pauseScan())
  ipcMain.handle('scan:resume', () => resumeScan())
  ipcMain.handle('scan:cancel', () => cancelScan())
  ipcMain.handle('update:start', () => startUpdate())
  ipcMain.handle('appUpdate:get', () => appUpdateStatus)
  ipcMain.handle('appUpdate:check', () => checkForAppUpdates(false))
  ipcMain.handle('appUpdate:install', () => installAppUpdate())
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
  const iconPath = path.join(appDir, '../assets/icon.ico')
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#081820',
    title: 'ClamAV GUI',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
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
  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(() => runStartupAutoChecks(), 1500)
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  setupAutoUpdater()
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  scanProc?.kill()
  clamdProc?.kill()
  cleanupClamdArtifacts()
  cleanupSessionListFile(session)
  updateProc?.kill()
  app.quit()
})
