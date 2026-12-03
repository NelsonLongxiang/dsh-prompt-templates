/** Presentation only: never derive a new ledger score on the client. */
export function orbScore(total: number | null): number | null {
  return total === null || !Number.isFinite(total) ? null : Math.min(100, Math.max(0, total))
}

export function orbVisual(previous: number | null, current: number | null) {
  const score = orbScore(current), before = orbScore(previous)
  const change = score === null || before === null ? 0 : score - before
  return {
    score,
    ratio: (score ?? 0) / 100,
    gray: score === null,
    delta: change === 0 ? null : { direction: change > 0 ? 'up' as const : 'down' as const, magnitude: Math.abs(change) },
  }
}
