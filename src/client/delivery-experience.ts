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

const DEFAULT_PASS_MS = 72 * 60 * 60 * 1000

export function deliveryDefault(row: ExperienceEntry, now: number): 'pass' | 'pending' | null {
  if (row.ownerScore !== undefined || row.rework !== 0) return null
  const due = Date.parse(row.at) + DEFAULT_PASS_MS
  return Number.isFinite(due) ? now >= due ? 'pass' : 'pending' : null
}

export function nextDeliveryDefault(entries: readonly ExperienceEntry[], now: number): number | undefined {
  let next = Infinity
  for (const row of entries) if (deliveryDefault(row, now) === 'pending') next = Math.min(next, Date.parse(row.at) + DEFAULT_PASS_MS)
  return Number.isFinite(next) ? next : undefined
}

/** Current snapshot order: delivery at/id, rework first, then owner rating or unopposed default. */
export function deliveryExperience(entries: readonly ExperienceEntry[], now = Date.now()): number {
  const points: Record<DeliveryRating, number> = { 1: -25, 2: -18, 3: -6, 4: 4, 5: 8 }
  const clip = (n: number): number => Math.min(100, Math.max(0, n))
  const ordered = [...entries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.deliverableId < b.deliverableId ? -1 : a.deliverableId > b.deliverableId ? 1 : 0))
  let total = 50
  for (const row of ordered) {
    // Further -5 rounds leave zero unchanged; this also bounds work for a large cumulative count.
    for (let i = 0; i < row.rework && total > 0; i++) total = clip(total - 5)
    if (row.ownerScore !== undefined && isOwnerScore(row.scoredBy)) total = clip(total + points[row.ownerScore])
    else if (deliveryDefault(row, now) === 'pass') total = clip(total + 2)
  }
  return total
}
