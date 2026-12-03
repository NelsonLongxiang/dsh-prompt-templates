/** Owner-only verdict controls at the host's completed-Turn tail. The route enforces owner authority. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slots.ts'
import { attachLessonVerdict, invalidatePoints, loadPoints, type PointsWire, type RecallResultWire, type TemplateActionResult } from './api.ts'
import { startVisibleScoreRefresh } from './refresh.ts'
import { LessonVerdictAction } from './lesson-verdict.ts'
import { recallReference, type LessonRecall } from './lesson-recalls.ts'
import css from './LessonRecallCard.module.css'

export interface LessonRecallFace {
  readonly loadRecalls: (sessionId: string) => Promise<readonly LessonRecall[] | null>
  readonly verdictConfirmed: (sessionId: string) => void
}
type Locale = PropsLocale<'promptTemplates'>
type Tail = PropsRuntime<'conversation.chat.turnTail'> & Locale & LessonRecallFace

/**
 * The references this session already has a verdict on. Null when the score could not be read (older
 * host, bad status, malformed payload): a failed read never locks a card, so the owner can still judge.
 */
export type JudgedRefs = ReadonlySet<string> | null

/** Only a pass or a fail is a verdict on the reference; recurrence and graduate events carry other refs. */
export function judgedReferences(points: { readonly events: readonly { readonly kind: string; readonly ref: string | null }[] } | null): JudgedRefs {
  if (points === null) return null
  const refs = new Set<string>()
  for (const event of points.events) {
    if ((event.kind === 'pass' || event.kind === 'fail') && event.ref !== null) refs.add(event.ref)
  }
  return refs
}

function VerdictCard({ model, reference, sessionId, verdictConfirmed, alreadyJudged, system, t }: Locale & Pick<LessonRecallFace, 'verdictConfirmed'> & { model: LessonRecall; reference: string; sessionId: string; alreadyJudged: boolean; system: RecallResultWire | undefined }) {
  const action = useMemo(() => new LessonVerdictAction(model.id, reference, a => attachLessonVerdict(a.lessonId, a.verdict, a.ref, a.key)), [model.id, reference])
  // S3b: a verdict already recorded for this reference survives a page refresh — the card comes back
  // locked, so a second click cannot score the same recall again under a new key.
  const [state, setState] = useState<'idle' | 'pending' | 'failed' | 'saved'>(alreadyJudged ? 'saved' : 'idle')
  const [code, setCode] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // The score may arrive after the card mounted: a reference that turns out judged locks the card then,
  // and only forward — an idle card never goes back once it has been submitted or is in flight.
  useEffect(() => { if (alreadyJudged) setState(previous => previous === 'idle' ? 'saved' : previous) }, [alreadyJudged])
  const accept = (job: Promise<TemplateActionResult> | null): void => {
    if (job === null) return
    setState('pending')
    void job.then(result => {
      // Refresh the owning session even if its card was unmounted while the request completed.
      if (result.ok) { invalidatePoints(sessionId); verdictConfirmed(sessionId) }
      if (alive.current) { setCode(result.ok ? null : result.error.code); setState(result.ok ? 'saved' : 'failed') }
    })
  }
  const systemText = t(system?.result === 'pass' ? 'recall.systemPass' : system?.result === 'pass-unscored' ? 'recall.systemDaily' : system?.result === 'fail' ? 'recall.systemFail' : 'recall.noEvidence')
  const evidence = system?.turn == null ? '' : ' ' + t(system.result === 'fail' ? 'recall.evidenceFail' : 'recall.evidencePass').replace('{turn}', String(system.turn))
  return <section className={css.card} data-lesson-recall={model.recallSeq} aria-busy={state === 'pending'}>
    <header>{t('recall.title').replace('{turn}', String(model.turn))} · {model.key}</header>
    <p className={css.text}>{model.text}</p>
    {state !== 'saved' && !alreadyJudged && <p>{systemText}{evidence}</p>}
    <div className={css.actions}>
      <button type="button" disabled={state !== 'idle'} onClick={() => { if (state === 'idle') accept(action.submit('pass')) }}>{t('recall.pass')}</button>
      <button type="button" disabled={state !== 'idle'} onClick={() => { if (state === 'idle') accept(action.submit('fail')) }}>{t('recall.fail')}</button>
      {state === 'failed' && <button type="button" onClick={() => accept(action.retry())}>{t('recall.retry')}</button>}
    </div>
    {state === 'pending' && <p role="status">{t('recall.pending')}</p>}
    {state === 'failed' && <p role="alert">{t(code === 'owner-proof' ? 'recall.refused' : code === 'owner-auth-unavailable' ? 'recall.authUnavailable' : 'recall.failed')}</p>}
    {state === 'saved' && <p role="status">{t('recall.saved')}</p>}
  </section>
}

function CompletedRecalls({ sessionId, turn, seq, loadRecalls, verdictConfirmed, t }: Tail) {
  const [models, setModels] = useState<readonly LessonRecall[] | null>(null)
  // S3b: read the session's point events once per tail; each card is judged on its own recall reference.
  const [points, setPoints] = useState<PointsWire | null>(null)
  const judged = judgedReferences(points)
  useEffect(() => {
    let current = true
    const refresh = () => { void loadPoints(sessionId).then(value => { if (current && value !== null) setPoints(value) }) }
    refresh()
    const stopRefresh = models?.length ? startVisibleScoreRefresh(refresh) : () => {}
    return () => { current = false; stopRefresh() }
  }, [sessionId, Boolean(models?.length) && typeof window !== 'undefined'])
  useEffect(() => {
    let current = true
    void loadRecalls(sessionId).then(rows => { if (current) setModels(rows?.filter(row => row.turn === turn.turn) ?? null) })
    return () => { current = false }
  }, [sessionId, turn.turn, loadRecalls])
  return <>{models?.map(model => {
    const reference = recallReference(sessionId, turn.turn, seq, model.recallSeq)
    return reference.length > 500 ? null : <VerdictCard key={model.recallSeq} model={model} reference={reference} sessionId={sessionId} verdictConfirmed={verdictConfirmed} alreadyJudged={judged?.has(reference) ?? false} system={points?.recallResults?.find(item => item.recallSeq === model.recallSeq)} t={t} />
  })}</>
}

export function LessonRecallTail(props: Tail) {
  if (props.turn.status !== 'closed') return null
  return <CompletedRecalls key={String(props.sessionId) + ':' + String(props.turn.turn) + ':' + String(props.seq)} {...props} />
}
