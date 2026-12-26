import type {
  AppUpdateStatus,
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
      setSettings: (settings: Partial<Settings>) => Promise<ClamStatus>
      autoDetect: () => Promise<string | null>
      getHistory: () => Promise<HistoryEntry[]>
      clearHistory: () => Promise<void>
      startScan: (target: string) => Promise<void>
      pauseScan: () => Promise<void>
      resumeScan: () => Promise<void>
      cancelScan: () => Promise<void>
      startUpdate: () => Promise<void>
      getAppUpdateStatus: () => Promise<AppUpdateStatus>
      checkForAppUpdate: () => Promise<void>
      installAppUpdate: () => Promise<void>
      quarantine: (filePath: string) => Promise<{ ok: boolean; error?: string }>
      showItem: (filePath: string) => Promise<void>
      openPath: (dirPath: string) => Promise<string>
      getQuarantineDir: () => Promise<string>
      pickTarget: (kind: 'file' | 'folder') => Promise<string | null>
      pathForFile: (file: File) => string
      onScanEvent: (callback: (event: ScanEvent) => void) => () => void
      onUpdateEvent: (callback: (event: UpdateEvent) => void) => () => void
      onAppUpdateStatus: (callback: (status: AppUpdateStatus) => void) => () => void
    }
  }
}

export {}
