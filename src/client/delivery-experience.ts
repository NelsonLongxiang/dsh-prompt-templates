import type { ConversationTimelineSnapshot } from '@deepseek-ai/dsh-client-ui-conversation/client'

/** Red experience replays the current team ledger; it never mutates or persists a counter. */
export type DeliveryRating = 1 | 2 | 3 | 4 | 5
export interface ExperienceEntry {
  readonly deliverableId: string
  readonly at: string
  readonly rework: number
  readonly ownerScore?: DeliveryRating
  readonly scoredBy?: string
}
export interface DeliveryRecord extends ExperienceEntry {
  readonly ticketIds: readonly string[]
  readonly team: string | null
  readonly memberSession: string
  readonly window: { readonly start: string; readonly end: string }
  readonly result: string
  readonly to: string
  readonly ownerReason?: string
  readonly feedback?: string
  readonly scoredAt?: string
  readonly displayId?: string
}
export interface DeliverySnapshot {
  readonly teamId: string
  readonly rows: readonly DeliveryRecord[]
  readonly conflicts: number
  readonly total: number
}
export interface DeliveryRequest {
  readonly teamId: string
  readonly id: string
  readonly score: DeliveryRating
  readonly reason?: string
  readonly feedback?: string
}
export type DeliveryResult = { readonly ok: true; readonly row: DeliveryRecord; readonly duplicate: boolean }
  | { readonly ok: false; readonly code: string; readonly status?: number; readonly message: string; readonly latest?: DeliveryRecord }

/** Select the last actually closed loaded Turn, not a guessed timestamp/window match. */
export function latestCompletedTurn(timeline: ConversationTimelineSnapshot | undefined): number | null {
  if (!timeline) return null
  for (let i = timeline.turnOrder.length - 1; i >= 0; i--) {
    const turn = timeline.turnOrder[i]!
    if (timeline.turns.get(turn)?.status === 'closed') return turn
  }
  return null
}

/** Only the ledger's external owner signal contributes; legacy un-attributed scores do not. */
export function isOwnerScore(source: string | undefined): boolean {
  return source === 'browser-owner' || (source !== undefined && /^delegate:[^\s]+$/.test(source))
}

/** Pending chat rating: unrated, or reworked after its latest rating (scoredAt earlier than window.end). */
export function needsDeliveryRating(row: Pick<DeliveryRecord, 'ownerScore' | 'scoredAt' | 'window'>): boolean {
  if (row.ownerScore === undefined) return true
  if (row.scoredAt === undefined) return false
  const scored = Date.parse(row.scoredAt), end = Date.parse(row.window.end)
  return Number.isFinite(scored) && Number.isFinite(end) && scored < end
}

/** Current snapshot order: delivery at/id, rework rounds first, then the latest attributed score. */
export function deliveryExperience(entries: readonly ExperienceEntry[]): number {
  const points: Record<DeliveryRating, number> = { 1: -25, 2: -18, 3: -6, 4: 4, 5: 8 }
  const clip = (n: number): number => Math.min(100, Math.max(0, n))
  const ordered = [...entries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.deliverableId < b.deliverableId ? -1 : a.deliverableId > b.deliverableId ? 1 : 0))
  let total = 50
  for (const row of ordered) {
    // Further -5 rounds leave zero unchanged; this also bounds work for a large cumulative count.
    for (let i = 0; i < row.rework && total > 0; i++) total = clip(total - 5)
    if (row.ownerScore !== undefined && isOwnerScore(row.scoredBy)) total = clip(total + points[row.ownerScore])
  }
  return total
}
