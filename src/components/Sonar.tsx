import { useState } from 'react'
import type { ReactNode } from 'react'
import type { InfectedFile } from '../shared/types'

interface SonarProps {
  mode: 'idle' | 'loading' | 'scanning' | 'paused' | 'clean' | 'infected'
  /** 0..1 fraction of files scanned, or null for indeterminate */
  progress: number | null
  threats?: InfectedFile[]
  children?: ReactNode
}

type ThreatKind =
  | 'trojan'
  | 'worm'
  | 'ransomware'
  | 'spyware'
  | 'adware'
  | 'phishing'
  | 'backdoor'
  | 'virus'
  | 'test'
  | 'generic'

const SIZE = 300
const R_PROGRESS = 142
const CIRC = 2 * Math.PI * R_PROGRESS
const MAX_BLIPS = 24

function classifyThreat(signature: string): ThreatKind {
  const s = signature.toLowerCase()
  if (/trojan|trj|dropper|downloader|banker|\brat\b/.test(s)) return 'trojan'
  if (/worm/.test(s)) return 'worm'
  if (/ransom|crypt|locker/.test(s)) return 'ransomware'
  if (/spy|keylog|stealer|monitor/.test(s)) return 'spyware'
  if (/adware|pua|pup|unwanted/.test(s)) return 'adware'
  if (/phish|scam|fraud/.test(s)) return 'phishing'
  if (/rootkit|backdoor|exploit|cve/.test(s)) return 'backdoor'
  if (/virus|macro|infect/.test(s)) return 'virus'
  if (/eicar|test/.test(s)) return 'test'
  return 'generic'
}

/** Deterministic PRNG seeded with a per-scan random integer so render stays pure. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Pick a random spot inside the radar ring band, avoiding existing blips when possible. */
function randomBlipPosition(
  existing: { x: number; y: number }[],
  rand: () => number,
): { x: number; y: number } {
  let best = { x: 150, y: 80 }
  let bestMinDist = -1
  for (let attempt = 0; attempt < 18; attempt++) {
    const angle = rand() * Math.PI * 2
    // Keep outside the center label (~62px) and inside the outer ring (~126px)
    const radius = 64 + Math.sqrt(rand()) * 60
    const x = 150 + radius * Math.cos(angle)
    const y = 150 + radius * Math.sin(angle)
    if (existing.length === 0) return { x, y }
    let minDist = Infinity
    for (const p of existing) {
      const d = Math.hypot(p.x - x, p.y - y)
      if (d < minDist) minDist = d
    }
    if (minDist >= 24) return { x, y }
    if (minDist > bestMinDist) {
      bestMinDist = minDist
      best = { x, y }
    }
  }
  return best
}

function ThreatBlipIcon({ kind }: { kind: ThreatKind }) {
  switch (kind) {
    case 'trojan':
      // Tiny horsehead silhouette
      return (
        <path
          className="sonar-blip-icon"
          d="M-4 6 L-3.5 1.5 L-5.5 0.5 L-4.5 -2 L-1.5 -5.5 L-0.5 -7.5 L1 -5.5 L3.5 -4.5 L5.5 -2 L4.5 0.5 L2 0 L1.5 2 L3.5 6 Z"
        />
      )
    case 'worm':
      // Tiny squiggly worm with head dot
      return (
        <g className="sonar-blip-stroke">
          <path d="M-6 3 C-4.5 -2, -1.5 -2, 0 1.5 C1.5 5, 4.5 4.5, 5.5 -1" />
          <circle className="sonar-blip-icon" cx="5.5" cy="-2.2" r="1.7" />
        </g>
      )
    case 'ransomware':
      // Tiny padlock
      return (
        <g>
          <path className="sonar-blip-stroke" d="M-2.8 -1 V-3.5 A2.8 2.8 0 0 1 2.8 -3.5 V-1" />
          <rect className="sonar-blip-icon" x="-4.5" y="-1" width="9" height="6.5" rx="1.4" />
        </g>
      )
    case 'spyware':
      // Tiny eye
      return (
        <g>
          <path className="sonar-blip-stroke" d="M-6.5 0 Q0 -5 6.5 0 Q0 5 -6.5 0 Z" />
          <circle className="sonar-blip-icon" cx="0" cy="0" r="2" />
        </g>
      )
    case 'adware':
      // Tiny megaphone
      return (
        <path
          className="sonar-blip-icon"
          d="M-5.5 -1.5 L-1.5 -1.5 L4.5 -5 L4.5 5 L-1.5 1.5 L-3.5 1.5 L-3 4.8 L-4.8 4.8 L-5.5 1.5 Z"
        />
      )
    case 'phishing':
      // Tiny fishhook
      return (
        <g className="sonar-blip-stroke">
          <circle cx="1.5" cy="-5.2" r="1.3" />
          <path d="M1.5 -3.8 V2.2 A3.2 3.2 0 0 1 -4.8 2.2 L-3.2 0.6" />
        </g>
      )
    case 'backdoor':
      // Tiny bug / beetle
      return (
        <g>
          <ellipse className="sonar-blip-icon" cx="0" cy="1" rx="3.4" ry="4.4" />
          <circle className="sonar-blip-icon" cx="0" cy="-4.4" r="1.8" />
          <path
            className="sonar-blip-stroke"
            d="M-3.4 -0.5 L-6 -2 M-3.6 1.5 L-6.2 1.8 M-3.2 3.5 L-5.6 5.2 M3.4 -0.5 L6 -2 M3.6 1.5 L6.2 1.8 M3.2 3.5 L5.6 5.2"
          />
        </g>
      )
    case 'virus':
      // Tiny spiky virus
      return (
        <g>
          <circle className="sonar-blip-icon" cx="0" cy="0" r="3.4" />
          <path
            className="sonar-blip-stroke"
            d="M0 -6.2 V-3.4 M0 3.4 V6.2 M-6.2 0 H-3.4 M3.4 0 H6.2 M-4.4 -4.4 L-2.4 -2.4 M2.4 2.4 L4.4 4.4 M4.4 -4.4 L2.4 -2.4 M-2.4 2.4 L-4.4 4.4"
          />
        </g>
      )
    case 'test':
      // Tiny lab flask
      return (
        <path
          className="sonar-blip-icon"
          d="M-2 -6 H2 V-4.6 H1.2 V-1.5 L4.8 4.6 A1.1 1.1 0 0 1 3.8 6.2 H-3.8 A1.1 1.1 0 0 1 -4.8 4.6 L-1.2 -1.5 V-4.6 H-2 Z"
        />
      )
    default:
      // Tiny skull
      return (
        <g>
          <path
            className="sonar-blip-icon"
            d="M0 -5.6 A4.8 4.6 0 0 1 4.8 -1 C4.8 1.2 3.5 2.5 2.6 3.2 V5.2 H-2.6 V3.2 C-3.5 2.5 -4.8 1.2 -4.8 -1 A4.8 4.6 0 0 1 0 -5.6 Z"
          />
          <circle className="sonar-blip-cutout" cx="-1.8" cy="-0.8" r="1.15" />
          <circle className="sonar-blip-cutout" cx="1.8" cy="-0.8" r="1.15" />
        </g>
      )
  }
}

export function Sonar({ mode, progress, threats = [], children }: SonarProps) {
  const sweeping = mode === 'idle' || mode === 'loading' || mode === 'scanning'
  const arc = progress === null ? 0 : Math.min(1, Math.max(0, progress))
  const [scanSeed] = useState(() => Math.floor(Math.random() * 0x7fffffff))

  const rand = mulberry32(scanSeed)
  const placed: { x: number; y: number }[] = []
  const blips = threats.slice(0, MAX_BLIPS).map((file, i) => {
    const pos = randomBlipPosition(placed, rand)
    placed.push(pos)
    return {
      key: `${file.path}|${file.signature}|${i}`,
      file,
      kind: classifyThreat(file.signature),
      x: pos.x,
      y: pos.y,
    }
  })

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
        {blips.map((b) => (
          <g
            key={b.key}
            className="sonar-blip"
            data-threat-kind={b.kind}
            transform={`translate(${b.x.toFixed(1)}, ${b.y.toFixed(1)})`}
          >
            <title>{`${b.file.signature} (${b.kind})\n${b.file.path}`}</title>
            <circle className="sonar-blip-halo" r="10.5" />
            <ThreatBlipIcon kind={b.kind} />
          </g>
        ))}
      </svg>
      <div className="sonar-center">{children}</div>
    </div>
  )
}
