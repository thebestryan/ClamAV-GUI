import type { ReactNode } from 'react'

interface SonarProps {
  mode: 'idle' | 'loading' | 'scanning' | 'clean' | 'infected'
  /** 0..1 fraction of files scanned, or null for indeterminate */
  progress: number | null
  blips: number
  children?: ReactNode
}

const SIZE = 300
const R_PROGRESS = 142
const CIRC = 2 * Math.PI * R_PROGRESS

/** Deterministic polar spread for detection blips (golden-angle spiral). */
function blipPosition(index: number): { x: number; y: number } {
  const angle = index * 2.399963
  const radius = 46 + ((index * 37) % 78)
  return {
    x: 150 + radius * Math.cos(angle),
    y: 150 + radius * Math.sin(angle),
  }
}

export function Sonar({ mode, progress, blips, children }: SonarProps) {
  const sweeping = mode === 'idle' || mode === 'loading' || mode === 'scanning'
  const arc = progress === null ? 0 : Math.min(1, Math.max(0, progress))
  return (
    <div className={`sonar sonar-${mode}`} style={{ width: SIZE, height: SIZE }}>
      {sweeping && <div className="sonar-sweep" aria-hidden />}
      <svg className="sonar-face" viewBox="0 0 300 300" aria-hidden>
        {[44, 82, 120].map((r) => (
          <circle key={r} className="sonar-ring" cx="150" cy="150" r={r} />
        ))}
        <line className="sonar-axis" x1="150" y1="10" x2="150" y2="290" />
        <line className="sonar-axis" x1="10" y1="150" x2="290" y2="150" />
        <circle className="sonar-rim" cx="150" cy="150" r={R_PROGRESS} />
        {progress !== null && (
          <circle
            className="sonar-progress"
            cx="150"
            cy="150"
            r={R_PROGRESS}
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - arc)}
            transform="rotate(-90 150 150)"
          />
        )}
        {Array.from({ length: Math.min(blips, 24) }, (_, i) => {
          const { x, y } = blipPosition(i)
          return <circle key={i} className="sonar-blip" cx={x} cy={y} r="4" />
        })}
      </svg>
      <div className="sonar-center">{children}</div>
    </div>
  )
}
