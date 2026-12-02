/** Owned by one client apply so a pending/uncertain score survives a tail moving to a newer Turn. */
import type { DeliveryRecord, DeliveryRequest, DeliveryResult } from './delivery-experience.ts'
import { isOwnerScore } from './delivery-experience.ts'
import { loadTeamDeliveries, scoreDelivery } from './delivery-api.ts'
export interface DeliveryAttempt { readonly request: DeliveryRequest; readonly job: Promise<DeliveryResult> }
interface Entry { request: DeliveryRequest; baseline: DeliveryRecord; phase: 'pending' | 'failed' | 'saved' | 'obsolete'; handle: DeliveryAttempt; result?: DeliveryResult }
export function sameDeliveryScore(row: DeliveryRecord, body: DeliveryRequest): boolean {
  return isOwnerScore(row.scoredBy) && row.deliverableId === body.id && row.ownerScore === body.score
    && (row.ownerReason ?? '') === (body.reason ?? '') && (row.feedback ?? '') === (body.feedback ?? '')
}
export const deliveryScoreVersion = (row: DeliveryRecord): string => JSON.stringify([row.ownerScore ?? null, row.ownerReason ?? '', row.feedback ?? '', row.scoredAt ?? '', row.scoredBy ?? ''])

/** Retry never silently replaces a newly observed external score. The route itself remains last-write-wins. */
export async function sendDeliveryScore(body: DeliveryRequest, baseline: DeliveryRecord, retry: boolean): Promise<DeliveryResult> {
  if (retry) {
    const snapshot = await loadTeamDeliveries(body.teamId)
    if (!snapshot) return { ok: false, code: 'unconfirmed', message: 'unconfirmed' }
    const current = snapshot.rows.find(row => row.deliverableId === body.id)
    if (current && sameDeliveryScore(current, body)) return { ok: true, row: current, duplicate: true }
    if (!current || deliveryScoreVersion(current) !== deliveryScoreVersion(baseline)) return { ok: false, code: 'changed', message: 'changed', ...(current ? { latest: current } : {}) }
  }
  return scoreDelivery(body)
}

export class DeliveryOperations {
  private readonly entries = new Map<string, Entry>()
  private readonly send: typeof sendDeliveryScore
  private readonly confirmed: (team: string) => void
  constructor(confirmed: (team: string) => void, send: typeof sendDeliveryScore = sendDeliveryScore) { this.confirmed = confirmed; this.send = send }
  reconcile(snapshot: import('./delivery-experience.ts').DeliverySnapshot): void {
    for (const entry of this.entries.values()) {
      if (entry.request.teamId !== snapshot.teamId || entry.phase !== 'failed' || entry.result?.ok !== false || entry.result.code !== 'unconfirmed') continue
      const row = snapshot.rows.find(value => sameDeliveryScore(value, entry.request))
      if (row) {
        entry.phase = 'saved'; entry.result = { ok: true, row, duplicate: true }
        entry.handle = { request: entry.request, job: Promise.resolve(entry.result) }
      }
    }
  }
  private key(team: string, id: string): string { return JSON.stringify([team, id]) }
  resume(team: string, id: string): DeliveryAttempt | null {
    const entry = this.entries.get(this.key(team, id))
    return entry?.phase === 'pending' || entry?.phase === 'failed' ? entry.handle : null
  }
  submit(body: DeliveryRequest, baseline: DeliveryRecord, editing: boolean): DeliveryAttempt {
    const key = this.key(body.teamId, body.id), prior = this.entries.get(key)
    if (prior && (prior.phase === 'pending' || prior.phase === 'failed' || prior.phase === 'saved' && !editing)) return prior.handle
    const request = { ...body }
    const entry: Entry = { request, baseline, phase: 'pending', handle: { request, job: Promise.resolve({ ok: false, code: 'unconfirmed', message: 'unconfirmed' }) } }
    this.entries.set(key, entry)
    return this.run(entry, false)
  }
  retry(team: string, id: string): DeliveryAttempt | null {
    const entry = this.entries.get(this.key(team, id))
    return !entry ? null : entry.phase !== 'failed' ? entry.handle : this.run(entry, true)
  }
  private run(entry: Entry, retry: boolean): DeliveryAttempt {
    entry.phase = 'pending'
    const job = Promise.resolve().then(() => this.send(entry.request, entry.baseline, retry)).catch((): DeliveryResult => ({ ok: false, code: 'unconfirmed', message: 'unconfirmed' })).then(result => {
      entry.result = result
      entry.phase = result.ok ? 'saved' : result.code === 'changed' ? 'obsolete' : 'failed'
      if (result.ok) this.confirmed(entry.request.teamId)
      return result
    })
    entry.handle = { request: entry.request, job }
    return entry.handle
  }
}
