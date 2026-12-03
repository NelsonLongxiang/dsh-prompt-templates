/** Conservative width budget for the complete composer, not the viewport. */
const RIGHT_MIN_WIDTH = 720

/** Unknown width uses the compact right seat; an explicitly hidden composer uses neither seat. */
export function rsiSeat(width: number | null): 'right' | 'dock' | 'compact-right' | null {
  if (width === null || !Number.isFinite(width)) return 'compact-right'
  if (width <= 0) return null
  return width >= RIGHT_MIN_WIDTH ? 'right' : 'dock'
}
