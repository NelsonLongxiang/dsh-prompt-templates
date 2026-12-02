/** Owner-only verdict controls at the host's completed-Turn tail. The route enforces owner authority. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from './slots.ts'
import { attachLessonVerdict, type TemplateActionResult } from './api.ts'
import { LessonVerdictAction } from './lesson-verdict.ts'
import { recallReference, type LessonRecall } from './lesson-recalls.ts'
import css from './LessonRecallCard.module.css'

export interface LessonRecallFace {
  readonly loadRecalls: (sessionId: string) => Promise<readonly LessonRecall[] | null>
  readonly verdictConfirmed: (sessionId: string) => void
}
type Locale = PropsLocale<'promptTemplates'>
type Tail = PropsRuntime<'conversation.chat.turnTail'> & Locale & LessonRecallFace

function VerdictCard({ model, reference, sessionId, verdictConfirmed, t }: Locale & Pick<LessonRecallFace, 'verdictConfirmed'> & { model: LessonRecall; reference: string; sessionId: string }) {
  const action = useMemo(() => new LessonVerdictAction(model.id, reference, a => attachLessonVerdict(a.lessonId, a.verdict, a.ref, a.key)), [model.id, reference])
  const [state, setState] = useState<'idle' | 'pending' | 'failed' | 'saved'>('idle')
  const [code, setCode] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const accept = (job: Promise<TemplateActionResult> | null): void => {
    if (job === null) return
    setState('pending')
    void job.then(result => {
      // Refresh the owning session even if its card was unmounted while the request completed.
      if (result.ok) verdictConfirmed(sessionId)
      if (alive.current) { setCode(result.ok ? null : result.error.code); setState(result.ok ? 'saved' : 'failed') }
    })
  }
  return <section className={css.card} data-lesson-recall={model.recallSeq} aria-busy={state === 'pending'}>
    <header>{t('recall.title').replace('{turn}', String(model.turn))} · {model.key}</header>
    <p className={css.text}>{model.text}</p>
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
  useEffect(() => {
    let current = true
    void loadRecalls(sessionId).then(rows => { if (current) setModels(rows?.filter(row => row.turn === turn.turn) ?? null) })
    return () => { current = false }
  }, [sessionId, turn.turn, loadRecalls])
  return <>{models?.map(model => {
    const reference = recallReference(sessionId, turn.turn, seq, model.recallSeq)
    return reference.length > 500 ? null : <VerdictCard key={model.recallSeq} model={model} reference={reference} sessionId={sessionId} verdictConfirmed={verdictConfirmed} t={t} />
  })}</>
}

export function LessonRecallTail(props: Tail) {
  if (props.turn.status !== 'closed') return null
  return <CompletedRecalls key={String(props.sessionId) + ':' + String(props.turn.turn) + ':' + String(props.seq)} {...props} />
}
