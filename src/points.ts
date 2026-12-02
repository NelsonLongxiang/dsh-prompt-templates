/**
 * @module @nelsonlongxiang/dsh-prompt-templates/points
 *
 * §5.17: one session's RSI score. The rules are constants here (owner's scoring plan, 2026-12-01);
 * changing them is the owner's call, and the session being scored cannot change them.
 *
 * Events are rows of the existing `lesson_log` (kind `point-event`), append-only like every other
 * row there; the total is replayed from them, so no counter column can drift. Older verdicts carry
 * no point event (they were recorded before points existed) and are not scored retroactively.
 */

/** How a point event came about. */
export type PointKind = 'pass' | 'fail' | 'recurrence' | 'graduate' | 'improvement'

/** The owner's scoring table (points per event). Recording a wrong lesson is itself 0: the deduction */
/** falls on the mistake, never on writing it down. */
export const POINT_RULES: Readonly<Record<PointKind, number>> = {
  pass: 3,
  fail: -5,
  recurrence: -5,
  graduate: 10,
  improvement: 10,
}

/** Every session starts here, and the total is held between these bounds day to day. */
export const POINTS_START = 50
export const POINTS_MIN = 0
export const POINTS_MAX = 100

/** Graduation: this many owner passes in a row, with no recurrence in this many days. */
export const GRADUATE_PASS_STREAK = 3
export const GRADUATE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

/** One point event as replayed from the log. */
export interface PointEvent {
  readonly kind: PointKind
  readonly delta: number
  readonly at: string
  /** What the event refers to: the verdict's reference, the hit's call, the a2a event id. */
  readonly ref: string | null
  /** Makes a replayed submission count once. */
  readonly idempotencyKey: string
}

/** A session's score. */
export interface Points {
  readonly total: number
  readonly events: readonly PointEvent[]
}

/** The log row's kind for a point event. */
export const POINT_EVENT_KIND = 'point-event'

/** One line, so it survives the `origin` column; the key is client-chosen (a UUID) or derived server-side. */
export const IDEMPOTENCY_KEY_MAX = 128

/** No colon: `origin` is `<kind>:<ref>:<key>`, and a key that carried the separator could not be told from the reference. */
const IDENTITY = /^[A-Za-z0-9._-]+$/

/**
 * Encode a point event into the log row's `origin`. `ref` keeps only its first line: it is display
 * context, the idempotency key is what makes the event unique.
 */
export function encodePointEvent(kind: PointKind, ref: string | null, idempotencyKey: string): string {
  if (!IDENTITY.test(idempotencyKey) || idempotencyKey.length > IDEMPOTENCY_KEY_MAX) {
    throw new Error(`idempotency key must be 1..${String(IDEMPOTENCY_KEY_MAX)} of [A-Za-z0-9._-]`)
  }
  const line = (ref ?? '').split(/\r?\n/)[0] ?? ''
  return `${kind}:${line}:${idempotencyKey}`
}

/** Decode a point event from a log row; null for a row that is not a well-formed point event. */
export function decodePointEvent(origin: string | null, at: string): PointEvent | null {
  if (origin === null) return null
  const m = /^(pass|fail|recurrence|graduate|improvement):(.*):([A-Za-z0-9._-]+)$/.exec(origin)
  if (m === null) return null
  const kind = m[1] as PointKind
  // The regex guarantees all three groups on a match; a truthiness check narrows m[2] to string
  // (empty and undefined both read back as null) under noUncheckedIndexedAccess.
  return { kind, delta: POINT_RULES[kind], at, ref: m[2] ? m[2] : null, idempotencyKey: m[3]! }
}

/**
 * Replay point events into a score. An idempotency key counts once, whichever row came first; the
 * others are left out of the total and of the list, so a double click or a retried request is invisible.
 * The total is held between the bounds after every event, not only at the end: points given up while a
 * lesson sat at a bound are not handed back when the next event moves the other way.
 */
export function replayPoints(rows: ReadonlyArray<{ readonly origin: string | null; readonly at: string }>): Points {
  const seen = new Set<string>()
  const events: PointEvent[] = []
  let total = POINTS_START
  for (const row of rows) {
    const event = decodePointEvent(row.origin, row.at)
    if (event === null || seen.has(event.idempotencyKey)) continue
    seen.add(event.idempotencyKey)
    events.push(event)
    total = clampPoints(total + event.delta)
  }
  return { total, events }
}

/** Hold a total between the bounds. */
export function clampPoints(total: number): number {
  if (!Number.isFinite(total)) return POINTS_START
  return Math.max(POINTS_MIN, Math.min(POINTS_MAX, Math.trunc(total)))
/**
 * Whether the lesson graduates now (§5.17, deferred): the last `GRADUATE_PASS_STREAK` verdicts the
 * owner gave it are passes, the last of them is at least `GRADUATE_WINDOW_MS` old, and no fail and no
 * recurrence came after it. Judged when the session's score is read, not when the pass is recorded: on
 * the day the third pass lands it is not fourteen days quiet yet. `history` is this lesson's own point
 * events, oldest first; a lesson that already graduated does not again.
 */
export function graduatesNow(history: ReadonlyArray<PointEvent>, now: string): boolean {
  if (hasGraduated(history)) return false
  const last = history[history.length - 1]
  if (last === undefined || last.kind !== 'pass' || Date.parse(now) - Date.parse(last.at) < GRADUATE_WINDOW_MS) return false
  // Walk back over the owner's passes; a fail or a recurrence since the streak began breaks it.
  let streak = 0
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const kind = history[i]!.kind
    if (kind === 'pass') { streak += 1; if (streak === GRADUATE_PASS_STREAK) return true } else return false
  }
  return false
}

/** Whether the lesson already graduated: it does so once. */
export function hasGraduated(history: ReadonlyArray<PointEvent>): boolean {
  return history.some(event => event.kind === 'graduate')
}

/**
 * The graduation a lesson earns now, as the point event to record for it, or null when it earns none.
 * The event names the lesson (`ref`) and is keyed by it, so a lesson graduates once whatever read
 * notices it first.
 */
export function graduationEvent(lessonId: string, history: ReadonlyArray<PointEvent>, now: string): PointEvent | null {
  if (!graduatesNow(history, now)) return null
  return { kind: 'graduate', delta: POINT_RULES.graduate, at: now, ref: lessonId, idempotencyKey: `graduate-${lessonId}` }
}
