import { useEffect, useRef, useState } from 'react'
import type { ClamStatus } from '../shared/types'
import type { LogLine } from '../App'
import { LogConsole } from '../components/LogConsole'
import { RefreshIcon } from '../components/Icons'

interface UpdateViewProps {
  status: ClamStatus | null
  onStatusChanged: () => void
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function UpdateView({ status, onStatusChanged }: UpdateViewProps) {
  const [running, setRunning] = useState(false)
  const [outcome, setOutcome] = useState<'ok' | 'failed' | null>(null)
  const [log, setLog] = useState<LogLine[]>([])
  const nextId = useRef(0)

  useEffect(() => {
    return window.clamav.onUpdateEvent((event) => {
      if (event.type === 'started') {
        setRunning(true)
        setOutcome(null)
        setLog([])
      } else if (event.type === 'log') {
        setLog((prev) => {
          const entry = { id: nextId.current++, line: event.line, kind: event.kind }
          // freshclam redraws its download bar with \r; collapse consecutive
          // progress frames into a single updating line.
          const isProgress = /^(Time:|Downloading)/.test(event.line)
          const last = prev[prev.length - 1]
          if (isProgress && last && /^(Time:|Downloading)/.test(last.line)) {
            return [...prev.slice(0, -1), entry]
          }
          return [...prev.slice(-499), entry]
        })
      } else if (event.type === 'done') {
        setRunning(false)
        setOutcome(event.ok ? 'ok' : 'failed')
        onStatusChanged()
      }
    })
  }, [onStatusChanged])

  const age = status?.defsAgeDays
  return (
    <div className="update-view">
      <span className="eyebrow">Virus definitions</span>
      <div className="update-card">
        <div className="update-figures">
          <div className="stat">
            <span className="stat-value">{status?.defsVersion ?? '—'}</span>
            <span className="stat-label">definitions release</span>
          </div>
          <div className="stat">
            <span className="stat-value">{formatDate(status?.defsDate ?? null)}</span>
            <span className="stat-label">published</span>
          </div>
          <div className={`stat${age !== null && age !== undefined && age > 7 ? ' threat' : ''}`}>
            <span className="stat-value">{age === null || age === undefined ? '—' : `${age}d`}</span>
            <span className="stat-label">age</span>
          </div>
        </div>
        <p className="update-hint">
          Updates download from database.clamav.net with freshclam. A full refresh after a long gap can
          take several minutes.
        </p>
        <button className="btn primary" disabled={running} onClick={() => void window.clamav.startUpdate()}>
          <RefreshIcon /> {running ? 'Updating…' : 'Update definitions'}
        </button>
        {outcome === 'ok' && <span className="update-outcome ok">Definitions updated.</span>}
        {outcome === 'failed' && (
          <span className="update-outcome bad">Update failed — see the log below.</span>
        )}
      </div>
      <LogConsole lines={log} />
    </div>
  )
}
