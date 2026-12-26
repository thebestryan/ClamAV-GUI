export interface ClamStatus {
  clamavDir: string | null
  valid: boolean
  problem: string | null
  engineVersion: string | null
  defsVersion: string | null
  defsDate: string | null
  defsAgeDays: number | null
  cpuThreads: number
  maxScanThreads: number
  supportsMultithread: boolean
}

export interface InfectedFile {
  path: string
  signature: string
  quarantined?: boolean
}

export interface ScanSummary {
  knownViruses: number | null
  scannedFiles: number
  scannedDirs: number
  infectedCount: number
  dataScanned: string | null
  errors: number
}

export type ScanPhase = 'loading' | 'scanning'

export type ScanEvent =
  | { type: 'started'; target: string; threads: number }
  | { type: 'total'; total: number; capped: boolean }
  | { type: 'progress'; scanned: number; infected: number; currentFile: string; phase: ScanPhase }
  | { type: 'found'; file: InfectedFile }
  | { type: 'paused' }
  | { type: 'resumed'; threads: number }
  | { type: 'log'; line: string; kind: 'info' | 'warning' | 'error' }
  | {
      type: 'done'
      status: 'clean' | 'infected' | 'error' | 'cancelled'
      exitCode: number | null
      summary: ScanSummary | null
      infected: InfectedFile[]
      durationMs: number
    }

export type UpdateEvent =
  | { type: 'started' }
  | { type: 'log'; line: string; kind: 'info' | 'warning' | 'error' }
  | { type: 'done'; ok: boolean; exitCode: number | null }

export type AppUpdateStatus =
  | { stage: 'idle'; currentVersion: string }
  | { stage: 'unsupported'; currentVersion: string; reason: string }
  | { stage: 'checking'; currentVersion: string }
  | { stage: 'up-to-date'; currentVersion: string }
  | { stage: 'available'; currentVersion: string; version: string }
  | { stage: 'downloading'; currentVersion: string; version: string; percent: number }
  | { stage: 'downloaded'; currentVersion: string; version: string }
  | { stage: 'error'; currentVersion: string; message: string }

export interface HistoryEntry {
  id: string
  date: string
  target: string
  status: 'clean' | 'infected' | 'error' | 'cancelled'
  scannedFiles: number
  infected: InfectedFile[]
  durationMs: number
}

export interface Settings {
  clamavDir: string | null
  scanThreads: number
}
