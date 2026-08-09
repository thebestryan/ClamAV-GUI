import type {
  ClamStatus,
  HistoryEntry,
  ScanEvent,
  Settings,
  UpdateEvent,
} from './shared/types'

declare global {
  interface Window {
    clamav: {
      getStatus: () => Promise<ClamStatus>
      getSettings: () => Promise<Settings>
      setSettings: (settings: Settings) => Promise<ClamStatus>
      autoDetect: () => Promise<string | null>
      getHistory: () => Promise<HistoryEntry[]>
      clearHistory: () => Promise<void>
      startScan: (target: string) => Promise<void>
      cancelScan: () => Promise<void>
      startUpdate: () => Promise<void>
      quarantine: (filePath: string) => Promise<{ ok: boolean; error?: string }>
      showItem: (filePath: string) => Promise<void>
      openPath: (dirPath: string) => Promise<string>
      getQuarantineDir: () => Promise<string>
      pickTarget: (kind: 'file' | 'folder') => Promise<string | null>
      pathForFile: (file: File) => string
      onScanEvent: (callback: (event: ScanEvent) => void) => () => void
      onUpdateEvent: (callback: (event: UpdateEvent) => void) => () => void
    }
  }
}

export {}
