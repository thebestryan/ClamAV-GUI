const base = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export function RadarIcon() {
  return (
    <svg {...base}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" opacity="0.55" />
      <path d="M12 12 L18.4 5.6" />
      <circle cx="15.5" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function RefreshIcon() {
  return (
    <svg {...base}>
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 5v6h-6" />
    </svg>
  )
}

export function ClockIcon() {
  return (
    <svg {...base}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </svg>
  )
}

export function SlidersIcon() {
  return (
    <svg {...base}>
      <path d="M5 4v7M5 15v5M12 4v3M12 11v9M19 4v11M19 19v1" />
      <circle cx="5" cy="13" r="2" />
      <circle cx="12" cy="9" r="2" />
      <circle cx="19" cy="17" r="2" />
    </svg>
  )
}

export function FolderIcon() {
  return (
    <svg {...base}>
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h9A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18Z" />
    </svg>
  )
}

export function FileIcon() {
  return (
    <svg {...base}>
      <path d="M6 3.5h8L19 8.5v12h-13Z" />
      <path d="M14 3.5v5h5" />
    </svg>
  )
}

export function LocateIcon() {
  return (
    <svg {...base}>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </svg>
  )
}

export function ShieldIcon() {
  return (
    <svg {...base}>
      <path d="M12 3l7.5 3v6c0 4.5-3.2 7.7-7.5 9-4.3-1.3-7.5-4.5-7.5-9V6Z" />
    </svg>
  )
}

export function AlertIcon() {
  return (
    <svg {...base}>
      <path d="M12 4 21 20H3Z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.2" r="0.4" fill="currentColor" />
    </svg>
  )
}

/** Stylized clam shell — the app's namesake mark. */
export function ClamGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 4C6.5 4 3 8 3 13.5 3 16 4.5 18.5 6.5 20c-.4-1.6.2-3.4 1.4-4.4"
        stroke="var(--teal)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M12 4c5.5 0 9 4 9 9.5 0 2.5-1.5 5-3.5 6.5.4-1.6-.2-3.4-1.4-4.4"
        stroke="var(--teal)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M7.9 15.6C9 14.6 10.4 14 12 14s3 .6 4.1 1.6"
        stroke="var(--teal)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="12" cy="9.5" r="2" fill="var(--teal)" />
    </svg>
  )
}
