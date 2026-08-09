export interface ClamStatus {
  clamavDir: string | null
  valid: boolean
  problem: string | null
  engineVersion: string | null
  defsVersion: string | null
  defsDate: string | null
  defsAgeDays: number | null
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
  | { type: 'started'; target: string }
  | { type: 'total'; total: number; capped: boolean }
  | { type: 'progress'; scanned: number; infected: number; currentFile: string; phase: ScanPhase }
  | { type: 'found'; file: InfectedFile }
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
}
