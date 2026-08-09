import { useEffect, useState } from 'react'
import type { HistoryEntry } from '../shared/types'
import { truncatePath } from '../lib/truncate'

const STATUS_LABEL: Record<HistoryEntry['status'], string> = {
  clean: 'Clean',
  infected: 'Threats',
  cancelled: 'Stopped',
  error: 'Failed',
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function HistoryView() {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)

  useEffect(() => {
    void window.clamav.getHistory().then(setEntries)
  }, [])

  const clear = async () => {
    await window.clamav.clearHistory()
    setEntries([])
  }

  return (
    <div className="history-view">
      <div className="view-head">
        <span className="eyebrow">Scan history</span>
        {entries !== null && entries.length > 0 && (
          <button className="btn small" onClick={() => void clear()}>
            Clear history
          </button>
        )}
      </div>
      {entries !== null && entries.length === 0 && (
        <div className="empty-state">No scans yet. Results land here after every scan.</div>
      )}
      <div className="history-list">
        {entries?.map((e) => (
          <details className="history-row" key={e.id}>
            <summary>
              <span className={`status-chip ${e.status}`}>{STATUS_LABEL[e.status]}</span>
              <span className="history-target" title={e.target}>
                {truncatePath(e.target, 72)}
              </span>
              <span className="history-meta">
                {e.scannedFiles.toLocaleString()} files · {formatWhen(e.date)}
              </span>
            </summary>
            {e.infected.length > 0 ? (
              <ul className="history-infected">
                {e.infected.map((f) => (
                  <li key={f.path}>
                    <span className="sig">{f.signature}</span>
                    <span className="path">{f.path}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="history-none">Nothing detected.</span>
            )}
          </details>
        ))}
      </div>
    </div>
  )
}
