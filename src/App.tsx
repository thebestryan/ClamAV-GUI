import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { AppUpdateStatus, ClamStatus, InfectedFile, ScanEvent, ScanSummary } from './shared/types'
import { ScanView } from './views/ScanView'
import { UpdateView } from './views/UpdateView'
import { HistoryView } from './views/HistoryView'
import { SettingsView } from './views/SettingsView'
import { ClamGlyph, ClockIcon, RadarIcon, RefreshIcon, SlidersIcon } from './components/Icons'

export interface LogLine {
  id: number
  line: string
  kind: 'info' | 'warning' | 'error'
}

export interface ScanState {
  stage: 'idle' | 'running' | 'done'
  target: string
  threads: number
  paused: boolean
  phase: 'loading' | 'scanning'
  scanned: number
  total: number
  capped: boolean
  currentFile: string
  infected: InfectedFile[]
  log: LogLine[]
  result: {
    status: 'clean' | 'infected' | 'error' | 'cancelled'
    summary: ScanSummary | null
    durationMs: number
  } | null
}

const initialScan: ScanState = {
  stage: 'idle',
  target: '',
  threads: 1,
  paused: false,
  phase: 'loading',
  scanned: 0,
  total: 0,
  capped: false,
  currentFile: '',
  infected: [],
  log: [],
  result: null,
}

let logId = 0
const MAX_LOG = 500

function scanReducer(state: ScanState, event: ScanEvent | { type: 'reset' } | { type: 'markQuarantined'; path: string }): ScanState {
  switch (event.type) {
    case 'reset':
      return initialScan
    case 'started':
      return { ...initialScan, stage: 'running', target: event.target, threads: event.threads }
    case 'total':
      return { ...state, total: event.total, capped: event.capped }
    case 'progress':
      return {
        ...state,
        scanned: event.scanned,
        phase: event.phase,
        currentFile: event.currentFile || state.currentFile,
      }
    case 'found':
      return { ...state, infected: [...state.infected, event.file] }
    case 'paused':
      return { ...state, paused: true, currentFile: '' }
    case 'resumed':
      return { ...state, paused: false, phase: 'loading', threads: event.threads }
    case 'log':
      return {
        ...state,
        log: [...state.log.slice(-MAX_LOG + 1), { id: logId++, line: event.line, kind: event.kind }],
      }
    case 'done':
      return {
        ...state,
        stage: 'done',
        scanned: Math.max(state.scanned, event.summary?.scannedFiles ?? 0),
        infected: event.infected,
        result: { status: event.status, summary: event.summary, durationMs: event.durationMs },
      }
    case 'markQuarantined':
      return {
        ...state,
        infected: state.infected.map((f) => (f.path === event.path ? { ...f, quarantined: true } : f)),
      }
    default:
      return state
  }
}

type View = 'scan' | 'update' | 'history' | 'settings'

const NAV: { id: View; label: string; icon: () => React.ReactNode }[] = [
  { id: 'scan', label: 'Scan', icon: RadarIcon },
  { id: 'update', label: 'Update', icon: RefreshIcon },
  { id: 'history', label: 'History', icon: ClockIcon },
  { id: 'settings', label: 'Settings', icon: SlidersIcon },
]

function defsFreshness(status: ClamStatus | null): { tone: 'ok' | 'stale' | 'bad'; text: string } {
  if (!status || !status.valid || status.defsAgeDays === null) {
    return { tone: 'bad', text: status?.problem ?? 'ClamAV not found' }
  }
  const age = status.defsAgeDays
  const text = `defs ${status.defsVersion} · ${age === 0 ? 'today' : `${age}d old`}`
  if (age <= 7) return { tone: 'ok', text }
  if (age <= 30) return { tone: 'stale', text }
  return { tone: 'bad', text }
}

export interface DefsUpdateState {
  running: boolean
  outcome: 'ok' | 'failed' | null
  log: LogLine[]
}

export default function App() {
  const [view, setView] = useState<View>('scan')
  const [status, setStatus] = useState<ClamStatus | null>(null)
  const [scanThreads, setScanThreads] = useState<number>(1)
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null)
  const [scan, dispatch] = useReducer(scanReducer, initialScan)
  const [defsUpdate, setDefsUpdate] = useState<DefsUpdateState>({
    running: false,
    outcome: null,
    log: [],
  })
  const [appUpdate, setAppUpdate] = useState<AppUpdateStatus | null>(null)
  const updateLogId = useRef(0)

  const refreshStatus = useCallback(() => {
    void window.clamav.getStatus().then(setStatus)
  }, [])

  useEffect(() => {
    refreshStatus()
    void window.clamav.getSettings().then((s) => setScanThreads(s.scanThreads))
    void window.clamav.getAppUpdateStatus().then(setAppUpdate)
    const unsubScan = window.clamav.onScanEvent(dispatch)
    const unsubAppUpdate = window.clamav.onAppUpdateStatus(setAppUpdate)
    const unsubDefs = window.clamav.onUpdateEvent((event) => {
      if (event.type === 'started') {
        setDefsUpdate({ running: true, outcome: null, log: [] })
      } else if (event.type === 'log') {
        setDefsUpdate((prev) => {
          const entry = { id: updateLogId.current++, line: event.line, kind: event.kind }
          const isProgress = /^(Time:|Downloading)/.test(event.line)
          const last = prev.log[prev.log.length - 1]
          const nextLog =
            isProgress && last && /^(Time:|Downloading)/.test(last.line)
              ? [...prev.log.slice(0, -1), entry]
              : [...prev.log.slice(-499), entry]
          return { ...prev, log: nextLog }
        })
      } else if (event.type === 'done') {
        setDefsUpdate((prev) => ({ ...prev, running: false, outcome: event.ok ? 'ok' : 'failed' }))
        refreshStatus()
      }
    })
    return () => {
      unsubScan()
      unsubAppUpdate()
      unsubDefs()
    }
  }, [refreshStatus])

  const changeThreads = useCallback((next: number) => {
    const max = status?.maxScanThreads ?? 1
    const clamped = Math.max(1, Math.min(max, Math.round(next)))
    setScanThreads(clamped)
    void window.clamav.setSettings({ scanThreads: clamped })
  }, [status?.maxScanThreads])

  const startScan = useCallback((target: string) => {
    void window.clamav.startScan(target)
  }, [])

  const fresh = defsFreshness(status)

  return (
    <div id="app">
      <header className="titlebar">
        <span className="wordmark">
          <ClamGlyph />
          <span className="wordmark-name">
            ClamAV <em>GUI</em>
          </span>
        </span>
        {scan.stage === 'running' && (
          <span className="titlebar-activity">
            <span className={`pulse-dot${scan.paused ? ' paused' : ''}`} aria-hidden />
            {scan.paused ? 'paused' : 'scanning'}
          </span>
        )}
        {scan.stage !== 'running' && defsUpdate.running && (
          <span className="titlebar-activity">
            <span className="pulse-dot" aria-hidden />
            checking definitions
          </span>
        )}
        {appUpdate?.stage === 'downloading' && (
          <span className="titlebar-activity">
            <span className="pulse-dot" aria-hidden />
            downloading update {appUpdate.version ? `v${appUpdate.version} ` : ''}({appUpdate.percent}%)
          </span>
        )}
        {appUpdate?.stage === 'downloaded' && (
          <button
            className="titlebar-update-pill"
            onClick={() => void window.clamav.installAppUpdate()}
            title="Restart ClamAV GUI and install the downloaded update"
          >
            Update v{appUpdate.version} ready — Restart to update
          </button>
        )}
      </header>
      <div className="body">
        <nav className="rail" aria-label="Main">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={`rail-item${view === item.id ? ' active' : ''}`}
              onClick={() => setView(item.id)}
              aria-current={view === item.id ? 'page' : undefined}
            >
              {item.icon()}
              <span>{item.label}</span>
            </button>
          ))}
          <div className="rail-spacer" />
          <button
            className={`defs-chip ${fresh.tone}`}
            onClick={() => setView('update')}
            title="Virus definition status — open Update"
          >
            <span className="defs-dot" aria-hidden />
            <span className="defs-text">
              <span className="defs-line">{status?.engineVersion ? `engine ${status.engineVersion}` : 'engine —'}</span>
              <span className="defs-line dim">{fresh.text}</span>
            </span>
          </button>
        </nav>
        <main className="view">
          {view === 'scan' && (
            <ScanView
              scan={scan}
              status={status}
              selectedTarget={selectedTarget}
              onSelectTarget={setSelectedTarget}
              onStart={startScan}
              onPause={() => void window.clamav.pauseScan()}
              onResume={() => void window.clamav.resumeScan()}
              onCancel={() => void window.clamav.cancelScan()}
              onReset={() => {
                setSelectedTarget(null)
                dispatch({ type: 'reset' })
              }}
              onQuarantined={(path) => dispatch({ type: 'markQuarantined', path })}
              onGoUpdate={() => setView('update')}
            />
          )}
          {view === 'update' && (
            <UpdateView
              status={status}
              defsUpdate={defsUpdate}
              appUpdate={appUpdate}
            />
          )}
          {view === 'history' && <HistoryView />}
          {view === 'settings' && (
            <SettingsView
              status={status}
              scanThreads={scanThreads}
              onChangeThreads={changeThreads}
              onStatusChanged={refreshStatus}
            />
          )}
        </main>
      </div>
    </div>
  )
}
