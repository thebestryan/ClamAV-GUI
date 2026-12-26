import type { AppUpdateStatus, ClamStatus } from '../shared/types'
import type { DefsUpdateState } from '../App'
import { LogConsole } from '../components/LogConsole'
import { RefreshIcon } from '../components/Icons'

interface UpdateViewProps {
  status: ClamStatus | null
  defsUpdate: DefsUpdateState
  appUpdate: AppUpdateStatus | null
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function describeAppUpdate(appUpdate: AppUpdateStatus | null): { text: string; tone: 'dim' | 'ok' | 'bad' } {
  if (!appUpdate) return { text: 'Checking version…', tone: 'dim' }
  switch (appUpdate.stage) {
    case 'idle':
      return { text: 'Checks GitHub Releases automatically when the app opens.', tone: 'dim' }
    case 'unsupported':
      return { text: appUpdate.reason, tone: 'dim' }
    case 'checking':
      return { text: 'Checking GitHub Releases for a newer version…', tone: 'dim' }
    case 'up-to-date':
      return { text: `You’re running the latest version (v${appUpdate.currentVersion}).`, tone: 'ok' }
    case 'available':
      return { text: `Update v${appUpdate.version} found — starting download…`, tone: 'ok' }
    case 'downloading':
      return {
        text: `Downloading update${appUpdate.version ? ` v${appUpdate.version}` : ''} (${appUpdate.percent}%)…`,
        tone: 'ok',
      }
    case 'downloaded':
      return {
        text: `Update v${appUpdate.version} is ready. Restart now or let it install automatically when you close the app.`,
        tone: 'ok',
      }
    case 'error':
      return { text: `Update check failed: ${appUpdate.message}`, tone: 'bad' }
  }
}

export function UpdateView({ status, defsUpdate, appUpdate }: UpdateViewProps) {
  const { running, outcome, log } = defsUpdate
  const age = status?.defsAgeDays
  const appDesc = describeAppUpdate(appUpdate)
  const appBusy = appUpdate?.stage === 'checking' || appUpdate?.stage === 'downloading' || appUpdate?.stage === 'available'
  const appUnsupported = appUpdate?.stage === 'unsupported'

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
          Checked automatically on startup via database.clamav.net (freshclam), or update manually
          anytime.
        </p>
        <button className="btn primary" disabled={running} onClick={() => void window.clamav.startUpdate()}>
          <RefreshIcon /> {running ? 'Updating…' : 'Update definitions'}
        </button>
        {outcome === 'ok' && <span className="update-outcome ok">Definitions are up to date.</span>}
        {outcome === 'failed' && (
          <span className="update-outcome bad">Update failed — see the log below.</span>
        )}
      </div>

      <span className="eyebrow">Application update</span>
      <div className="update-card app-update-card">
        <div className="app-update-row">
          <div className="stat">
            <span className="stat-value">v{appUpdate?.currentVersion ?? '—'}</span>
            <span className="stat-label">installed version</span>
          </div>
          {appUpdate?.stage === 'downloaded' ? (
            <button className="btn primary" onClick={() => void window.clamav.installAppUpdate()}>
              <RefreshIcon /> Restart &amp; install v{appUpdate.version}
            </button>
          ) : (
            <button
              className="btn"
              disabled={appBusy || appUnsupported}
              onClick={() => void window.clamav.checkForAppUpdate()}
            >
              <RefreshIcon /> {appBusy ? 'Checking…' : 'Check for app updates'}
            </button>
          )}
        </div>
        <span className={`update-outcome ${appDesc.tone}`}>{appDesc.text}</span>
      </div>

      <LogConsole lines={log} />
    </div>
  )
}
