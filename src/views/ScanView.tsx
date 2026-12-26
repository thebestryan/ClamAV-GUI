import { useState } from 'react'
import type { DragEvent } from 'react'
import type { ClamStatus } from '../shared/types'
import type { ScanState } from '../App'
import { Sonar } from '../components/Sonar'
import { truncatePath } from '../lib/truncate'
import { LogConsole } from '../components/LogConsole'
import { AlertIcon, FileIcon, FolderIcon, LocateIcon, ShieldIcon } from '../components/Icons'

interface ScanViewProps {
  scan: ScanState
  status: ClamStatus | null
  selectedTarget: string | null
  onSelectTarget: (target: string | null) => void
  onStart: (target: string) => void
  onPause: () => void
  onResume: () => void
  onCancel: () => void
  onReset: () => void
  onQuarantined: (path: string) => void
  onGoUpdate: () => void
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

export function ScanView(props: ScanViewProps) {
  const { scan } = props
  if (scan.stage === 'running') return <Running {...props} />
  if (scan.stage === 'done') return <Results {...props} />
  return <Idle {...props} />
}

function Idle({ status, selectedTarget, onSelectTarget, onStart, onGoUpdate }: ScanViewProps) {
  const [dragging, setDragging] = useState(false)
  const ready = status?.valid ?? false

  const pick = async (kind: 'file' | 'folder') => {
    const target = await window.clamav.pickTarget(kind)
    if (target) onSelectTarget(target)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    const path = window.clamav.pathForFile(file)
    if (path) onSelectTarget(path)
  }

  return (
    <div className="scan-idle">
      <div
        className={`dropzone${dragging ? ' dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <Sonar mode="idle" progress={null}>
          {selectedTarget ? (
            <>
              <span className="sonar-idle-title">Ready to scan</span>
              <span className="sonar-idle-sub">click start below</span>
            </>
          ) : (
            <>
              <span className="sonar-idle-title">Drop anything here</span>
              <span className="sonar-idle-sub">file or folder</span>
            </>
          )}
        </Sonar>
      </div>
      {selectedTarget && (
        <div className="selected-target">
          <span className="selected-target-path" title={selectedTarget}>
            {truncatePath(selectedTarget, 64)}
          </span>
          <button
            className="selected-target-clear"
            onClick={() => onSelectTarget(null)}
            title="Clear selection"
            aria-label="Clear selection"
          >
            ×
          </button>
        </div>
      )}
      <div className="idle-actions">
        {selectedTarget && (
          <button className="btn primary" disabled={!ready} onClick={() => onStart(selectedTarget)}>
            Start scan
          </button>
        )}
        <button
          className={selectedTarget ? 'btn' : 'btn primary'}
          disabled={!ready}
          onClick={() => void pick('folder')}
        >
          <FolderIcon /> {selectedTarget ? 'Change folder' : 'Scan a folder'}
        </button>
        <button className="btn" disabled={!ready} onClick={() => void pick('file')}>
          <FileIcon /> {selectedTarget ? 'Change file' : 'Scan a file'}
        </button>
      </div>
      {status && !status.valid && (
        <div className="notice bad">
          <AlertIcon />
          <span>{status.problem}</span>
        </div>
      )}
      {status?.valid && status.defsAgeDays !== null && status.defsAgeDays > 7 && (
        <button className="notice stale as-button" onClick={onGoUpdate}>
          <AlertIcon />
          <span>
            Virus definitions are {status.defsAgeDays} days old — update recommended
          </span>
        </button>
      )}
    </div>
  )
}

function Running({ scan, onPause, onResume, onCancel }: ScanViewProps) {
  const progress = scan.total === 0 || (scan.phase === 'loading' && !scan.paused && scan.scanned === 0)
    ? null
    : scan.scanned / scan.total
  const sonarMode = scan.paused ? 'paused' : scan.phase === 'loading' ? 'loading' : 'scanning'
  return (
    <div className="scan-running">
      <div className="running-grid">
        <Sonar mode={sonarMode} progress={progress} threats={scan.infected}>
          {scan.paused ? (
            <>
              <span className="sonar-count">{scan.scanned.toLocaleString()}</span>
              <span className="sonar-count-label">paused</span>
            </>
          ) : scan.phase === 'loading' ? (
            <>
              <span className="sonar-count-label">{scan.scanned > 0 ? 'resuming' : 'preparing'}</span>
              <span className="sonar-loading-text">Loading virus database…</span>
            </>
          ) : (
            <>
              <span className="sonar-count">{scan.scanned.toLocaleString()}</span>
              <span className="sonar-count-label">files scanned</span>
            </>
          )}
        </Sonar>
        <div className="running-side">
          <span className="eyebrow">
            {scan.paused ? 'Paused' : 'Scanning'} · {scan.threads} {scan.threads === 1 ? 'thread' : 'threads'}
          </span>
          <span className="target-path" title={scan.target}>
            {truncatePath(scan.target)}
          </span>
          <div className="stat-row">
            <div className="stat">
              <span className="stat-value">
                {scan.total > 0 ? `${scan.total.toLocaleString()}${scan.capped ? '+' : ''}` : '—'}
              </span>
              <span className="stat-label">files found</span>
            </div>
            <div className={`stat${scan.infected.length > 0 ? ' threat' : ''}`}>
              <span className="stat-value">{scan.infected.length}</span>
              <span className="stat-label">threats</span>
            </div>
          </div>
          <span className="current-file" title={scan.currentFile}>
            {scan.paused
              ? 'Paused — click Resume scan to continue where you left off.'
              : scan.phase === 'loading'
                ? ' '
                : truncatePath(scan.currentFile, 72)}
          </span>
          <div className="running-actions">
            {scan.paused ? (
              <button className="btn primary" onClick={onResume}>
                Resume scan
              </button>
            ) : (
              <button className="btn" onClick={onPause}>
                Pause scan
              </button>
            )}
            <button className="btn danger-outline" onClick={onCancel}>
              Stop scan
            </button>
          </div>
        </div>
      </div>
      <LogConsole lines={scan.log} />
    </div>
  )
}

const VERDICT: Record<string, { title: string; sub: string }> = {
  clean: { title: 'No threats found', sub: 'Everything scanned came back clean.' },
  infected: { title: 'Threats detected', sub: 'Review the files below and quarantine what you don’t trust.' },
  cancelled: { title: 'Scan stopped', sub: 'The scan was stopped before it finished.' },
  error: { title: 'Scan failed', sub: 'The engine reported a problem. Check the log below.' },
}

function Results({ scan, onReset, onQuarantined }: ScanViewProps) {
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const result = scan.result
  if (!result) return null
  const verdict = VERDICT[result.status]

  const quarantine = async (path: string) => {
    setBusy(path)
    const res = await window.clamav.quarantine(path)
    setBusy(null)
    if (res.ok) onQuarantined(path)
    else setErrors((prev) => ({ ...prev, [path]: res.error ?? 'Could not move the file.' }))
  }

  return (
    <div className="scan-results">
      <div className={`verdict ${result.status}`}>
        <div className="verdict-icon">
          {result.status === 'clean' ? <ShieldIcon /> : <AlertIcon />}
        </div>
        <div className="verdict-text">
          <span className="verdict-title">{verdict.title}</span>
          <span className="verdict-sub">{verdict.sub}</span>
        </div>
        <button className="btn primary" onClick={onReset}>
          New scan
        </button>
      </div>

      <div className="stat-row wide">
        <div className="stat">
          <span className="stat-value">{scan.scanned.toLocaleString()}</span>
          <span className="stat-label">files scanned</span>
        </div>
        <div className={`stat${scan.infected.length > 0 ? ' threat' : ''}`}>
          <span className="stat-value">{scan.infected.length}</span>
          <span className="stat-label">threats</span>
        </div>
        <div className="stat">
          <span className="stat-value">{result.summary?.dataScanned ?? '—'}</span>
          <span className="stat-label">data scanned</span>
        </div>
        <div className="stat">
          <span className="stat-value">{formatDuration(result.durationMs)}</span>
          <span className="stat-label">duration</span>
        </div>
        {(result.summary?.errors ?? 0) > 0 && (
          <div className="stat">
            <span className="stat-value">{result.summary?.errors}</span>
            <span className="stat-label">unreadable</span>
          </div>
        )}
      </div>

      <span className="target-path dim" title={scan.target}>
        {truncatePath(scan.target, 80)}
      </span>

      {scan.infected.length > 0 && (
        <div className="infected-list">
          {scan.infected.map((f) => (
            <div className="infected-row" key={f.path}>
              <div className="infected-info">
                <span className="sig">{f.signature}</span>
                <span className="path" title={f.path}>
                  {f.path}
                </span>
                {errors[f.path] && <span className="row-error">{errors[f.path]}</span>}
              </div>
              <div className="infected-actions">
                <button
                  className="btn small"
                  onClick={() => void window.clamav.showItem(f.path)}
                  disabled={f.quarantined}
                >
                  <LocateIcon /> Show in folder
                </button>
                <button
                  className="btn small danger-outline"
                  onClick={() => void quarantine(f.path)}
                  disabled={f.quarantined || busy === f.path}
                >
                  {f.quarantined ? 'Quarantined' : busy === f.path ? 'Moving…' : 'Quarantine'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <details className="log-details">
        <summary>Engine log</summary>
        <LogConsole lines={scan.log} />
      </details>
    </div>
  )
}
