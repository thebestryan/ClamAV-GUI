/** Middle-truncate long paths so both the drive and the file name stay visible. */
export function truncatePath(path: string, max = 64): string {
  if (path.length <= max) return path
  const head = Math.ceil((max - 1) * 0.4)
  const tail = max - 1 - head
  return `${path.slice(0, head)}…${path.slice(-tail)}`
}
