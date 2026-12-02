/** Conservative width budget for the complete composer, not the viewport. */
const RIGHT_MIN_WIDTH = 720

/** Unknown or hidden composers do not show a badge. Only one seat is eligible at a given width. */
export function rsiSeat(width: number | null): 'right' | 'dock' | null {
  if (width === null || !Number.isFinite(width) || width <= 0) return null
  return width >= RIGHT_MIN_WIDTH ? 'right' : 'dock'
}
