import { useEffect, useRef } from 'react'
import type { LogLine } from '../App'

export function LogConsole({ lines }: { lines: LogLine[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    const el = ref.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [lines])

  return (
    <div
      className="log-console"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}
    >
      {lines.length === 0 ? (
        <span className="log-line dim">Engine output appears here.</span>
      ) : (
        lines.map((l) => (
          <span key={l.id} className={`log-line ${l.kind}`}>
            {l.line}
          </span>
        ))
      )}
    </div>
  )
}
