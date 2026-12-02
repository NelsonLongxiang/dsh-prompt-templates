import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { loadPoints } from './api.ts'
import { DeliveryRedBadge, type DeliveryInjected } from './DeliveryExperience.tsx'
import { rsiSeat } from './rsi-placement.ts'
import css from './RsiBadge.module.css'

type Seat = NonNullable<ReturnType<typeof rsiSeat>>
type Locale = PropsLocale<'promptTemplates'>
export interface RsiBadgeFace extends DeliveryInjected {
  readonly subscribeScore: (sessionId: string, refresh: () => void) => () => void
}

function Score({ sessionId, subscribeScore, t }: Locale & Pick<RsiBadgeFace, 'subscribeScore'> & { sessionId: string }) {
  const [total, setTotal] = useState<number | null>(null)
  useEffect(() => {
    let current = true, generation = 0
    const refresh = (): void => {
      const request = ++generation
      setTotal(null)
      void loadPoints(sessionId).then(points => {
        if (current && request === generation) setTotal(points?.total ?? null)
      })
    }
    const unsubscribe = subscribeScore(sessionId, refresh)
    refresh()
    return () => { current = false; unsubscribe() }
  }, [sessionId, subscribeScore])
  const label = total === null ? t('rsi.unavailable') : t('rsi.total').replace('{score}', String(total))
  return (
    <span className={css.badge} title={label} role="status" aria-label={label}>
      <span className={css.dot} aria-hidden="true" />
      <span aria-hidden="true">RSI {total ?? '—'}</span>
    </span>
  )
}

function BadgeAt({ seat, sessionId, subscribeScore, delivery, t }: Locale & RsiBadgeFace & { seat: Seat; sessionId?: string | undefined }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [placement, setPlacement] = useState<Seat | null>(null)
  useEffect(() => {
    const composer = anchor.current?.closest('[data-composer-seat]')
    if (composer == null || typeof ResizeObserver !== 'function') return
    const measure = () => { setPlacement(rsiSeat(composer.clientWidth)) }
    const observer = new ResizeObserver(measure)
    observer.observe(composer)
    measure()
    return () => observer.disconnect()
  }, [])
  const show = placement === seat && sessionId !== undefined && sessionId !== ''
  return (
    <span ref={anchor} className={css.pair} hidden={!show}>
      {show && <><DeliveryRedBadge key={sessionId + ":delivery"} sessionId={sessionId} delivery={delivery} t={t} /><Score key={sessionId} sessionId={sessionId} subscribeScore={subscribeScore} t={t} /></>}
    </span>
  )
}

export function RsiRight({ sessionId, subscribeScore, delivery, t }: PropsRuntime<'conversation.input.right'> & Locale & RsiBadgeFace) {
  return <BadgeAt seat="right" sessionId={sessionId} subscribeScore={subscribeScore} delivery={delivery} t={t} />
}

// The dock has an InputZone owner; the session still comes from the standard slot props.
export function RsiDock({ sessionId, subscribeScore, delivery, t }: PropsRuntime<'conversation.input.dock'> & Locale & RsiBadgeFace) {
  return <BadgeAt seat="dock" sessionId={sessionId} subscribeScore={subscribeScore} delivery={delivery} t={t} />
}
