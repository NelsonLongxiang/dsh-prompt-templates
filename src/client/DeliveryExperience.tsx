/** Team red score and the current session's delivery cards. Route failures have no visible fallback. */
import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slots.ts'
import type { DeliveryFace } from './delivery-client.ts'
import type { DeliveryAttempt } from './delivery-action.ts'
import { deliveryScoreVersion, sameDeliveryScore } from './delivery-action.ts'
import { isOwnerScore, latestCompletedTurn, needsDeliveryRating, type DeliveryRating, type DeliveryRecord, type DeliveryResult } from './delivery-experience.ts'
import { useDeliveries } from './use-deliveries.ts'
import { DeliverableCard } from './DeliverableCard.tsx'
import { ScoreOrb } from './ScoreOrb.tsx'
import cardCss from './DeliverableCard.module.css'
import css from './RsiBadge.module.css'

type Locale = PropsLocale<'promptTemplates'>
export interface DeliveryInjected { readonly delivery: DeliveryFace }
export function DeliveryRedBadge({ sessionId, delivery, t, orb = false }: Locale & DeliveryInjected & { sessionId: string; orb?: boolean }) {
  const { value } = useDeliveries(sessionId, delivery)
  if (!value) return null
  const label = t('delivery.total').replace('{score}', String(value.total))
  if (orb) return <ScoreOrb key={value.teamId} total={value.total} label={label} tone="red" />
  return <span className={css.badge} role="status" title={label} aria-label={label}>
    <span className={css.redDot} aria-hidden="true" /><span aria-hidden="true">{value.total}</span>
  </span>
}

type Mode = 'idle' | 'editing' | 'pending' | 'failed' | 'saved' | 'view'
function ScoreCard({ row, teamId, delivery, reload, onRated, t }: Locale & DeliveryInjected & { row: DeliveryRecord; teamId: string; reload: () => void; onRated?: () => void }) {
  const needsRating = needsDeliveryRating(row)
  const [mode, setMode] = useState<Mode>(needsRating ? (row.ownerScore === undefined ? 'idle' : 'editing') : 'view')
  const [reason, setReason] = useState(row.ownerReason ?? '')
  const [feedback, setFeedback] = useState(row.feedback ?? '')
  const [error, setError] = useState<Exclude<DeliveryResult, { ok: true }> | null>(null)
  const [receipt, setReceipt] = useState<{ base: DeliveryRecord; row: DeliveryRecord } | null>(null)
  const [attempt, setAttempt] = useState<DeliveryAttempt | null>(null)
  const alive = useRef(true), attached = useRef<Promise<DeliveryResult> | null>(null), baseline = useRef(row), onRatedRef = useRef(onRated)
  onRatedRef.current = onRated
  const shown = receipt?.base === row ? receipt.row : row
  const effective = mode === 'idle' && !needsRating ? 'view'
    : mode === 'failed' && error?.code === 'unconfirmed' && attempt && sameDeliveryScore(row, attempt.request) ? 'saved' : mode
  const accept = (handle: DeliveryAttempt | null): void => {
    if (!handle || attached.current === handle.job) return
    attached.current = handle.job
    setAttempt(handle); setReason(handle.request.reason ?? ''); setFeedback(handle.request.feedback ?? ''); setMode('pending'); setError(null)
    void handle.job.then(result => {
      if (!alive.current) return
      if (result.ok) { setReceipt({ base: row, row: result.row }); setMode('saved'); setError(null); onRatedRef.current?.() }
      else { setError(result); setMode(result.code === 'changed' ? 'view' : 'failed'); if (result.latest) setReceipt({ base: row, row: result.latest }) }
    })
  }
  useEffect(() => {
    alive.current = true
    accept(delivery.resume(teamId, row.deliverableId))
    return () => { alive.current = false }
  }, [delivery, teamId, row.deliverableId])
  const rate = (score: DeliveryRating): void => {
    if ((effective !== 'idle' && effective !== 'editing') || reason.length > 2000 || feedback.length > 2000) return
    if (effective === 'editing' && deliveryScoreVersion(shown) !== deliveryScoreVersion(baseline.current)) {
      setError({ ok: false, code: 'changed', message: 'changed' }); setMode('view'); return
    }
    accept(delivery.submit({ teamId, id: row.deliverableId, score, reason, feedback }, baseline.current, effective === 'editing'))
  }
  const edit = (): void => {
    if (effective !== 'saved' && effective !== 'view') return
    baseline.current = shown; setReason(shown.ownerReason ?? ''); setFeedback(shown.feedback ?? ''); setError(null); setMode('editing')
  }
  let failure = t('delivery.failed')
  if (error?.status === 401) failure = t('delivery.signIn')
  else if (error?.code === 'owner-delegate-scope') failure = t('delivery.delegateScope')
  else if (error?.code === 'owner-proof' || error?.status === 403) failure = t('delivery.refused')
  else if (error?.code === 'owner-auth-unavailable') failure = t('delivery.authUnavailable')
  else if (error?.status === 503) failure = t('delivery.unavailable')
  else if (error?.code === 'changed') failure = t('delivery.changed')
  const editable = effective === 'idle' || effective === 'editing' || effective === 'pending' || effective === 'failed'
  return <div>
    <p>{shown.result}</p>
    <DeliverableCard model={{ deliverableId: shown.deliverableId, title: t('delivery.id').replace('{id}', shown.displayId || shown.deliverableId), experience: shown.ownerScore ?? null, writable: true, readonlyReason: null }}
      t={t} onRate={rate} onEdit={edit} editing={editable} pending={effective === 'pending' || effective === 'failed'} reason={reason} feedback={feedback} onReason={setReason} onFeedback={setFeedback} />
    {shown.ownerScore !== undefined && !isOwnerScore(shown.scoredBy) && <p>{t('delivery.legacy')}</p>}
    {!editable && shown.ownerReason && <p>{shown.ownerReason}</p>}
    {!editable && shown.feedback && <p>{shown.feedback}</p>}
    {(reason.length > 2000 || feedback.length > 2000) && <p role="alert">{t('delivery.tooLong')}</p>}
    {effective === 'pending' && <p role="status">{t('delivery.pending')}</p>}
    {effective === 'saved' && <p role="status">{t('delivery.saved')}</p>}
    {error && effective !== 'saved' && <p role="alert">{failure}</p>}
    {effective === 'failed' && <button type="button" onClick={() => accept(delivery.retry(teamId, row.deliverableId))}>{t('delivery.retry')}</button>}
    {error?.code === 'changed' && <button type="button" onClick={reload}>{t('delivery.refresh')}</button>}
  </div>
}
function SessionDeliveries({ sessionId, delivery, t }: Locale & DeliveryInjected & { sessionId: string }) {
  const { value, reload } = useDeliveries(sessionId, delivery)
  const [expanded, setExpanded] = useState(false)
  const [ratedWindows, setRatedWindows] = useState<Readonly<Record<string, string>>>({})
  const rows = value
    ? value.rows.filter(row => row.memberSession === sessionId && needsDeliveryRating(row) && ratedWindows[row.deliverableId] !== row.window.end).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    : []
  const loaded = value !== null
  useEffect(() => {
    if (loaded && rows.length === 0) setExpanded(false)
  }, [loaded, rows.length])
  if (!value || rows.length === 0) return null
  const summary = t('delivery.pendingSummary').replace('{count}', String(rows.length))
  return <section aria-label={t('delivery.title')}>
    <button type="button" className={cardCss.summary} aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>{summary}</button>
    {expanded && <>
      {rows.map(row => <ScoreCard key={JSON.stringify([value.teamId, row.deliverableId])} row={row} teamId={value.teamId} delivery={delivery} reload={reload}
        onRated={() => setRatedWindows(prev => ({ ...prev, [row.deliverableId]: row.window.end }))} t={t} />)}
      {value.conflicts > 0 && <p>{t('delivery.conflicts')}</p>}
    </>}
  </section>
}
export function DeliveryTail(props: PropsRuntime<'conversation.chat.turnTail'> & Locale & DeliveryInjected) {
  const last = props.useConversation(snapshot => latestCompletedTurn(snapshot.views.get('chat')?.timeline))
  if (props.turn.status !== 'closed' || last !== props.turn.turn) return null
  return <SessionDeliveries key={props.sessionId} sessionId={props.sessionId} delivery={props.delivery} t={props.t} />
}
