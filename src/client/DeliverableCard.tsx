/**
 * @module @nelsonlongxiang/dsh-prompt-templates/client/DeliverableCard
 *
 * §5.17: the delivery card shown at a completed turn's tail. The owner rates a delivery 1–5;
 * the red ball is the team's delivery experience.
 *
 * The score lives in a2a's delivery ledger, not here. This card only shows it and, when
 * writable, posts the click straight to a2a's route (same origin, cookies by default, no relay).
 * Until a2a's deliverables route is merged, the card is read-only: the buttons are disabled
 * and say why. It never fakes a working control.
 *
 * This component does not import any slot type: its props are its own, so it compiles before
 * the ui-chat client entry is added to devDependencies. Registering it into
 * `conversation.chat.turnTail` happens with S3 once that entry is available.
 */
import type { PointsWire } from './api.ts'

/** One delivery as the card shows it. */
export interface DeliverableCardModel {
  /** Opaque id from a2a's ledger; its format belongs to that ledger. */
  readonly deliverableId: string
  readonly title: string
  /** The owner's rating, or null when not yet rated. Read-only from a2a. */
  readonly experience: 1 | 2 | 3 | 4 | 5 | null
  /** True only when a2a's deliverables route is present and answered a probe. */
  readonly writable: boolean
  /** Why the card is read-only, shown to the owner. Null when writable. */
  readonly readonlyReason: string | null
}

/** What the card needs from its host. */
export interface DeliverableCardProps {
  readonly model: DeliverableCardModel
  /** Posts the rating to a2a. Only rendered when writable; the card never calls it otherwise. */
  readonly onRate?: (value: 1 | 2 | 3 | 4 | 5) => Promise<void>
  /** The session's RSI score, for the blue half of the card; null = not loaded. */
  readonly points?: PointsWire | null
  /** A pending click disables the row so a double click cannot post twice. */
  readonly pending?: boolean
}

const RATINGS: readonly (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5]

/**
 * Whether a model may show working buttons. Both must hold: the route answered, and no
 * read-only reason is set. A model that claims writable with a reason is treated as read-only.
 */
export function isWritable(model: DeliverableCardModel): boolean {
  return model.writable && model.readonlyReason === null
}

/**
 * The delivery card. Read-only unless `isWritable(model)` and a rate callback is given.
 * @param props - the model, the optional rate callback, the blue-ball points, and a pending flag.
 */
export function DeliverableCard({ model, onRate, points, pending = false }: DeliverableCardProps) {
  const writable = isWritable(model) && onRate !== undefined
  return (
    <section className="pt-deliverable-card" data-deliverable-id={model.deliverableId} data-writable={writable ? 'true' : 'false'}>
      <header className="pt-deliverable-card__title">{model.title}</header>
      <div className="pt-deliverable-card__row" role="group" aria-label="delivery experience">
        {RATINGS.map(value => (
          <button
            key={value}
            type="button"
            className="pt-deliverable-card__star"
            disabled={!writable || pending}
            aria-pressed={model.experience === value ? 'true' : 'false'}
            aria-label={String(value)}
            onClick={() => { if (writable && onRate !== undefined) void onRate(value) }}
          >
            {value}
          </button>
        ))}
      </div>
      {!writable && model.readonlyReason !== null && <p className="pt-deliverable-card__reason">{model.readonlyReason}</p>}
      {points !== undefined && points !== null && <span className="pt-deliverable-card__rsi" aria-label="RSI">RSI {points.total}</span>}
    </section>
  )
}
