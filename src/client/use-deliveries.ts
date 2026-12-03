/** Per-visible-session reads; every successful delivery mutation invalidates its team, without polling. */
import { useEffect, useRef, useState } from 'react'
import type { DeliveryFace } from './delivery-client.ts'
import { deliveryExperience, nextDeliveryDefault, type DeliverySnapshot } from './delivery-experience.ts'
export function useDeliveries(sessionId: string, face: DeliveryFace): { value: DeliverySnapshot | null; reload: () => void; now: number } {
  const refreshRef = useRef<() => void>(() => {})
  const [loaded, setLoaded] = useState<{ session: string; value: DeliverySnapshot | null } | null>(null)
  useEffect(() => {
    let current = true, generation = 0
    let unsubscribe = (): void => {}
    const refresh = (): void => {
      const request = ++generation
      const publish = (value: DeliverySnapshot | null): void => {
        if (!current || request !== generation) return
        unsubscribe()
        unsubscribe = value === null ? () => {} : face.subscribe(value.teamId, refresh)
        setLoaded({ session: sessionId, value })
      }
      void face.load(sessionId).then(publish, () => publish(null))
    }
    refreshRef.current = refresh
    const target = typeof window === 'undefined' ? undefined : window
    target?.addEventListener('focus', refresh)
    refresh()
    return () => { current = false; refreshRef.current = () => {}; unsubscribe(); target?.removeEventListener('focus', refresh) }
  }, [sessionId, face])
  const snapshot = loaded?.session === sessionId ? loaded.value : null
  const [, tick] = useState(0)
  const now = Date.now()
  const due = snapshot ? nextDeliveryDefault(snapshot.rows, now) : undefined
  useEffect(() => {
    if (due === undefined) return
    const timer = setTimeout(() => tick(n => n + 1), Math.max(0, due - Date.now()))
    return () => clearTimeout(timer)
  }, [due])
  return { value: snapshot ? { ...snapshot, total: deliveryExperience(snapshot.rows, now) } : null, reload: () => refreshRef.current(), now }
}
