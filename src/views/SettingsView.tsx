import { useEffect, useState } from 'react'
import type { ClamStatus } from '../shared/types'
import { FolderIcon } from '../components/Icons'

interface SettingsViewProps {
  status: ClamStatus | null
  scanThreads: number
  onChangeThreads: (threads: number) => void
  onStatusChanged: () => void
}

export function SettingsView({ status, scanThreads, onChangeThreads, onStatusChanged }: SettingsViewProps) {
  const [dir, setDir] = useState('')
  const [saved, setSaved] = useState(false)
  const cpuThreads = status?.cpuThreads ?? 1
  const maxThreads = status?.maxScanThreads ?? 1
  const multiAvailable = (status?.supportsMultithread ?? false) && maxThreads > 1

  useEffect(() => {
    void window.clamav.getSettings().then((s) => setDir(s.clamavDir ?? ''))
  }, [])

  const save = async (value: string) => {
    setDir(value)
    await window.clamav.setSettings({ clamavDir: value.trim() || null })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
    onStatusChanged()
  }

  const browse = async () => {
    const picked = await window.clamav.pickTarget('folder')
    if (picked) await save(picked)
  }

  const autoDetect = async () => {
    const found = await window.clamav.autoDetect()
    await save(found ?? '')
  }

  const openQuarantine = async () => {
    const q = await window.clamav.getQuarantineDir()
    await window.clamav.openPath(q)
  }

  return (
    <div className="settings-view">
      <span className="eyebrow">Settings</span>

      <div className="setting">
        <label className="setting-label" htmlFor="clamav-dir">
          ClamAV folder
        </label>
        <p className="setting-help">
          The folder containing clamscan.exe and the database directory. Leave empty to detect
          automatically.
        </p>
        <div className="setting-controls">
          <input
            id="clamav-dir"
            className="text-input"
            value={dir}
            placeholder={status?.clamavDir ?? 'auto-detect'}
            onChange={(e) => setDir(e.target.value)}
            onBlur={(e) => void save(e.target.value)}
            spellCheck={false}
          />
          <button className="btn" onClick={() => void browse()}>
            <FolderIcon /> Browse
          </button>
          <button className="btn" onClick={() => void autoDetect()}>
            Auto-detect
          </button>
        </div>
        {saved && <span className="update-outcome ok">Saved.</span>}
      </div>

      <div className="setting">
        <label className="setting-label" htmlFor="scan-threads-setting">
          Concurrent scan threads
        </label>
        <p className="setting-help">
          Run background scans concurrently without opening extra windows. Up to{' '}
          <strong>{maxThreads}</strong> {maxThreads === 1 ? 'thread' : 'threads'} available on this
          machine ({cpuThreads} logical threads minus 4 reserved).
        </p>
        <div className="setting-controls thread-setting-controls">
          <input
            id="scan-threads-setting"
            className="thread-slider wide"
            type="range"
            min={1}
            max={maxThreads}
            value={multiAvailable ? scanThreads : 1}
            disabled={!multiAvailable}
            onChange={(e) => onChangeThreads(Number(e.target.value))}
          />
          <input
            className="text-input thread-number-input"
            type="number"
            min={1}
            max={maxThreads}
            value={multiAvailable ? scanThreads : 1}
            disabled={!multiAvailable}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (!Number.isNaN(v)) onChangeThreads(v)
            }}
            aria-label="Concurrent scan threads"
          />
          <span className="thread-setting-cap">max {maxThreads}</span>
        </div>
        <p className="setting-help thread-hint">
          Recommended by drive type (up to your machine’s max):{' '}
          <strong>NVMe SSD</strong> 16–28 · <strong>SATA SSD</strong> 8–12 ·{' '}
          <strong>HDD</strong> 2–4 (too many threads can slow down mechanical drives).
        </p>
        {status && !status.supportsMultithread && (
          <p className="setting-help">
            Multi-threaded scanning requires clamd.exe and clamdscan.exe in the ClamAV folder.
            Falling back to 1 thread.
          </p>
        )}
      </div>

      <div className="setting">
        <span className="setting-label">Engine</span>
        <div className="engine-facts">
          <span className={`status-chip ${status?.valid ? 'clean' : 'error'}`}>
            {status?.valid ? 'Ready' : 'Not ready'}
          </span>
          <span className="engine-fact">
            {status?.clamavDir ?? 'No install found'}
            {status?.engineVersion ? ` · ClamAV ${status.engineVersion}` : ''}
          </span>
        </div>
        {status?.problem && <p className="setting-help bad-text">{status.problem}</p>}
      </div>

      <div className="setting">
        <span className="setting-label">Quarantine</span>
        <p className="setting-help">
          Quarantined files are renamed and moved to an app-controlled folder so they can’t run.
        </p>
        <button className="btn" onClick={() => void openQuarantine()}>
          <FolderIcon /> Open quarantine folder
        </button>
      </div>
    </div>
  )
}
