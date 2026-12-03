import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { loadPoints } from './api.ts'
import { startVisibleScoreRefresh } from './refresh.ts'
import { DeliveryRedBadge, type DeliveryInjected } from './DeliveryExperience.tsx'
import { rsiSeat } from './rsi-placement.ts'
import { ScoreOrb } from './ScoreOrb.tsx'
import css from './RsiBadge.module.css'

type Seat = 'left' | 'right' | 'dock'
type Locale = PropsLocale<'promptTemplates'>
export interface RsiBadgeFace extends DeliveryInjected {
  readonly subscribeScore: (sessionId: string, refresh: () => void) => () => void
}

function Score({ sessionId, subscribeScore, t, orb }: Locale & Pick<RsiBadgeFace, 'subscribeScore'> & { sessionId: string; orb: boolean }) {
  const [total, setTotal] = useState<number | null>(null)
  useEffect(() => {
    let current = true, generation = 0
    const refresh = (): void => {
      const request = ++generation
      // Keep the last displayed score in flight so a confirmed change can animate from it.
      void loadPoints(sessionId).then(points => {
        if (current && request === generation) setTotal(points?.total ?? null)
      })
    }
    const unsubscribe = subscribeScore(sessionId, refresh)
    refresh()
    const stopRefresh = startVisibleScoreRefresh(refresh)
    return () => { current = false; unsubscribe(); stopRefresh() }
  }, [sessionId, subscribeScore])
  const label = total === null ? t('rsi.unavailable') : t('rsi.total').replace('{score}', String(total))
  if (orb) return <ScoreOrb total={total} label={label} tone="blue" />
  return <span className={css.badge} data-gray={total === null} title={label} role="status" aria-label={label}>
    <span className={css.dot} aria-hidden="true" /><span aria-hidden="true">RSI {total ?? '—'}</span>
  </span>
}

function BadgeAt({ seat, sessionId, subscribeScore, delivery, t }: Locale & RsiBadgeFace & { seat: Seat; sessionId?: string | undefined }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState<number | null>(null)
  useEffect(() => {
    const composer = anchor.current?.closest('[data-composer-seat]')
    if (composer == null) return
    const measure = () => { setWidth(composer.clientWidth) }
    if (typeof ResizeObserver !== 'function') { if (composer.clientWidth === 0) setWidth(0); return }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(composer)
    return () => observer.disconnect()
  }, [])
  const placement = rsiSeat(width)
  const wide = placement === 'right'
  const show = !!sessionId && (wide ? seat !== 'dock' : placement === 'dock' ? seat === 'dock' : placement === 'compact-right' && seat === 'right')
  return <span ref={anchor} className={css.pair} hidden={!show}>
    {show && <>
      {(!wide || seat === 'left') && <DeliveryRedBadge key={sessionId + ':delivery'} sessionId={sessionId} delivery={delivery} t={t} orb={wide} />}
      {seat !== 'left' && <Score key={sessionId} sessionId={sessionId} subscribeScore={subscribeScore} t={t} orb={wide} />}
    </>}
  </span>
}

export function RsiLeft(props: PropsRuntime<'conversation.input.left'> & Locale & RsiBadgeFace) {
  return <BadgeAt {...props} seat="left" />
}
export function RsiRight(props: PropsRuntime<'conversation.input.right'> & Locale & RsiBadgeFace) {
  return <BadgeAt {...props} seat="right" />
}
export function RsiDock(props: PropsRuntime<'conversation.input.dock'> & Locale & RsiBadgeFace) {
  return <BadgeAt {...props} seat="dock" />
}
