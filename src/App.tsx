import { useCallback, useEffect, useReducer, useState } from 'react'
import type { ClamStatus, InfectedFile, ScanEvent, ScanSummary } from './shared/types'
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
      return { ...initialScan, stage: 'running', target: event.target }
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

export default function App() {
  const [view, setView] = useState<View>('scan')
  const [status, setStatus] = useState<ClamStatus | null>(null)
  const [scan, dispatch] = useReducer(scanReducer, initialScan)

  const refreshStatus = useCallback(() => {
    void window.clamav.getStatus().then(setStatus)
  }, [])

  useEffect(() => {
    refreshStatus()
    return window.clamav.onScanEvent(dispatch)
  }, [refreshStatus])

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
            <span className="pulse-dot" aria-hidden />
            scanning
          </span>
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
              onStart={startScan}
              onCancel={() => void window.clamav.cancelScan()}
              onReset={() => dispatch({ type: 'reset' })}
              onQuarantined={(path) => dispatch({ type: 'markQuarantined', path })}
              onGoUpdate={() => setView('update')}
            />
          )}
          {view === 'update' && <UpdateView status={status} onStatusChanged={refreshStatus} />}
          {view === 'history' && <HistoryView />}
          {view === 'settings' && <SettingsView status={status} onStatusChanged={refreshStatus} />}
        </main>
      </div>
    </div>
  )
}
