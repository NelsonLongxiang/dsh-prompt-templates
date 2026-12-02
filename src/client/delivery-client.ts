/** Plain injected callbacks, owned by one apply instance and shared by both badge seats and the tail. */
import { createDeliveryLoader } from './delivery-api.ts'
import { DeliveryOperations, type DeliveryAttempt } from './delivery-action.ts'
import type { DeliveryRecord, DeliveryRequest, DeliverySnapshot } from './delivery-experience.ts'
import type { RsiRefresh } from './lesson-verdict.ts'
export interface DeliveryFace {
  readonly load: (session: string) => Promise<DeliverySnapshot | null>
  readonly subscribe: (team: string, refresh: () => void) => () => void
  readonly submit: (request: DeliveryRequest, baseline: DeliveryRecord, editing: boolean) => DeliveryAttempt
  readonly retry: (team: string, id: string) => DeliveryAttempt | null
  readonly resume: (team: string, id: string) => DeliveryAttempt | null
}
export function createDeliveryFace(refresh: RsiRefresh): DeliveryFace {
  const operations = new DeliveryOperations(team => refresh.deliveryConfirmed(team))
  const load = createDeliveryLoader()
  return { load: async session => { const snapshot = await load(session); if (snapshot) operations.reconcile(snapshot); return snapshot }, subscribe: (team, listener) => refresh.subscribeDelivery(team, listener),
    submit: (request, baseline, editing) => operations.submit(request, baseline, editing),
    retry: (team, id) => operations.retry(team, id), resume: (team, id) => operations.resume(team, id) }
}
