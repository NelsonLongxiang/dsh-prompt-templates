import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { loadPoints } from './api.ts'
import { rsiSeat } from './rsi-placement.ts'
import css from './RsiBadge.module.css'

type Seat = NonNullable<ReturnType<typeof rsiSeat>>
type Locale = PropsLocale<'promptTemplates'>

function Score({ sessionId, t }: Locale & { sessionId: string }) {
  const [total, setTotal] = useState<number | null>(null)
  useEffect(() => {
    let current = true
    void loadPoints(sessionId).then(points => {
      if (current) setTotal(points?.total ?? null)
    })
    return () => { current = false }
  }, [sessionId])
  const label = total === null ? t('rsi.unavailable') : t('rsi.total').replace('{score}', String(total))
  return (
    <span className={css.badge} title={label} role="status" aria-label={label}>
      <span className={css.dot} aria-hidden="true" />
      <span aria-hidden="true">RSI {total ?? '—'}</span>
    </span>
  )
}

function BadgeAt({ seat, sessionId, t }: Locale & { seat: Seat; sessionId?: string | undefined }) {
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
    <span ref={anchor} hidden={!show}>
      {show && <Score key={sessionId} sessionId={sessionId} t={t} />}
    </span>
  )
}

export function RsiRight({ sessionId, t }: PropsRuntime<'conversation.input.right'> & Locale) {
  return <BadgeAt seat="right" sessionId={sessionId} t={t} />
}

// The dock has an InputZone owner; the session still comes from the standard slot props.
export function RsiDock({ sessionId, t }: PropsRuntime<'conversation.input.dock'> & Locale) {
  return <BadgeAt seat="dock" sessionId={sessionId} t={t} />
}
