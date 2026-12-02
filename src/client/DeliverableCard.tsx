/** One canonical a2a delivery. The containing reader hides this card when the route is unavailable. */
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { DeliveryRating } from './delivery-experience.ts'
import css from './DeliverableCard.module.css'
export interface DeliverableCardModel {
  readonly deliverableId: string
  readonly title: string
  readonly experience: DeliveryRating | null
  readonly writable: boolean
  readonly readonlyReason: string | null
}
export interface DeliverableCardProps extends PropsLocale<'promptTemplates'> {
  readonly model: DeliverableCardModel
  readonly onRate?: (value: DeliveryRating) => void
  readonly onEdit?: () => void
  readonly editing?: boolean
  readonly pending?: boolean
  readonly reason: string
  readonly feedback: string
  readonly onReason: (value: string) => void
  readonly onFeedback: (value: string) => void
}
const RATINGS: readonly DeliveryRating[] = [1, 2, 3, 4, 5]
export function isWritable(model: DeliverableCardModel): boolean { return model.writable && model.readonlyReason === null }
export function DeliverableCard({ model, onRate, onEdit, editing = false, pending = false, reason, feedback, onReason, onFeedback, t }: DeliverableCardProps) {
  const writable = isWritable(model)
  const controls = writable && onRate !== undefined && editing
  return <section className={css.card} data-deliverable-id={model.deliverableId} aria-busy={pending}>
    <header>{model.title}</header>
    {model.experience !== null && <p role="status">{t('delivery.scored').replace('{score}', String(model.experience))}</p>}
    {controls && <>
      <label className={css.field}>{t('delivery.reason')}<textarea value={reason} maxLength={2000} disabled={pending} onChange={e => onReason(e.currentTarget.value)} /></label>
      <label className={css.field}>{t('delivery.feedback')}<textarea value={feedback} maxLength={2000} disabled={pending} onChange={e => onFeedback(e.currentTarget.value)} /></label>
      <div className={css.ratings} role="group" aria-label={t('delivery.choose')}>
        {RATINGS.map(value => <button key={value} type="button" disabled={pending} aria-label={t('delivery.rate').replace('{score}', String(value))}
          aria-pressed={model.experience === value} onClick={() => { if (!pending) onRate(value) }}>{value}</button>)}
      </div>
    </>}
    {writable && !editing && onEdit !== undefined && <button type="button" disabled={pending} onClick={() => { if (!pending) onEdit() }}>{t('delivery.edit')}</button>}
    {!writable && model.readonlyReason !== null && <p>{model.readonlyReason}</p>}
  </section>
}
