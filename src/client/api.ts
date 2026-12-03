/**
 * Browser-side API over the host's `/plugins/dsh-prompt-templates` routes.
 * One fetch helper per verb; every response settles into the same
 * `{ ok: true; value } | { ok: false; error }` envelope the panel face
 * consumes, so callers never see transport details.
 */

import type { CategoryView, InjectionHistoryEntry, InjectionStatusView, TemplateInjectMode, TemplateView, SystemPromptPreview, WorkshopSyncStatus } from '../types.ts'

/** Business error carried by a failed call. */
export interface TemplateError {
  readonly code: string
  readonly message: string
}

/** Settled outcome of one template mutation. */
export type TemplateActionResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: TemplateError }

const BASE = '/plugins/dsh-prompt-templates'

/** Load the full template set (global + every session's). */
export async function listTemplates(): Promise<TemplateView[]> {
  const response = await fetch(`${BASE}/templates`, { cache: 'no-store' })
  if (!response.ok) return []
  const body = await response.json() as { items?: TemplateView[] }
  return [...body.items ?? []]
}

/** Poll a session's latest scheduled injection; null when none since boot (badges hide). */
export async function injectStatus(sessionId: string): Promise<InjectionStatusView | null> {
  const response = await fetch(`${BASE}/inject-status?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
  if (!response.ok) return null
  const body = await response.json() as { status?: InjectionStatusView | null }
  return body.status ?? null
}

/** Load a session recent scheduled injections, newest first (empty when none). */
export async function injectionHistory(sessionId: string): Promise<readonly InjectionHistoryEntry[]> {
  const response = await fetch(`${BASE}/inject-status?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
  if (!response.ok) return []
  const body = await response.json() as { history?: InjectionHistoryEntry[] }
  return [...body.history ?? []]
}

/**
 * Record one template a person sent from the panel (observer phase 1, schema v9). Best effort: an older host without the
 * route, or a network fault, never gets in the way of the send itself.
 */
export async function recordManualIntervention(sessionId: string, templateId: string, method: 'insert' | 'send' | 'interject'): Promise<void> {
  try {
    await fetch(`${BASE}/interventions/manual`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: sessionId, template_id: templateId, method }) })
  } catch { /* best effort */ }
}

/** Load every user category tab (global + all sessions'; the panel filters). */
export async function listCategories(): Promise<CategoryView[]> {
  const response = await fetch(`${BASE}/categories`, { cache: 'no-store' })
  if (!response.ok) return []
  const body = await response.json() as { items?: CategoryView[] }
  return [...body.items ?? []]
}

/** Create one category tab. */
export async function createCategory(request: {
  name: string
  scope: 'global' | 'session'
  session_id: string | null
}): Promise<TemplateActionResult> {
  return mutate('POST', '/categories', request)
}

/** Delete one category tab (its templates fall back to the default tab). */
export async function deleteCategory(name: string, scope: 'global' | 'session', sessionId: string | null): Promise<TemplateActionResult> {
  const params = new URLSearchParams({ scope })
  if (sessionId !== null) params.set('session_id', sessionId)
  return mutate('DELETE', `/categories/${encodeURIComponent(name)}?${params.toString()}`)
}

/** Create one template. */
export async function createTemplate(request: {
  name: string
  content: string
  scope: 'global' | 'session'
  session_id: string | null
  description?: string | null
  category?: string | null
  inject_enabled?: boolean
  inject_every?: number | null
  mode?: TemplateInjectMode
}): Promise<TemplateActionResult> {
  return mutate('POST', '/templates', request)
}

/** Patch one template by id. */
export async function updateTemplate(id: string, request: {
  system_prompt?: boolean
  confirm_global?: boolean
  name?: string
  content?: string
  description?: string | null
  position?: number
  category?: string | null
  inject_enabled?: boolean
  inject_every?: number | null
  mode?: TemplateInjectMode
}): Promise<TemplateActionResult> {
  return mutate('PATCH', `/templates/${encodeURIComponent(id)}`, request)
}

/** Promote one session template to the global partition. */
export async function makeTemplateGlobal(id: string): Promise<TemplateActionResult> {
  return mutate('POST', `/templates/${encodeURIComponent(id)}/make-global`, {})
}

/** Delete one template by id. */
export async function deleteTemplate(id: string, confirmGlobal = false): Promise<TemplateActionResult> {
  return mutate('DELETE', `/templates/${encodeURIComponent(id)}`, { confirm_global: confirmGlobal })
}

/** One event-reminder rule's policy as the panel renders it (wire shape). */
export interface EventPolicyWire {
  readonly rule_id: string
  readonly rule_version: number
  readonly enabled: boolean
  readonly threshold: number
  readonly window_size: number
  readonly cooldown_turns: number
  readonly max_per_episode: number
  readonly mode: TemplateInjectMode
  readonly updated_at: string
}

/** Editable policy fields the panel sends (rule id/version are not editable). */
export interface EventPolicyPatch {
  readonly enabled?: boolean
  readonly threshold?: number
  readonly cooldown_turns?: number
}

/** One problem episode of one session, read-only in the panel (wire shape). */
export interface EventEpisodeWire {
  readonly episode_id: string
  readonly rule_id: string
  readonly state: string
  readonly evidence_revision: number
  readonly notify_count: number
  /** Times the pattern came back after a reminder (提醒后仍在重复, schema v8); absent from an older host. */
  readonly repeated_after_reminder?: number
  readonly summary: string
  readonly updated_at: string
}

/** Load the event rules plus the deployment master-switch state; null when unavailable. */
export async function eventPolicies(): Promise<{ items: EventPolicyWire[]; enabled: boolean } | null> {
  const response = await fetch(`${BASE}/event-policies`, { cache: 'no-store' })
  if (!response.ok) return null
  const body = await response.json() as { items?: EventPolicyWire[]; config?: { enabled?: boolean } }
  return { items: [...body.items ?? []], enabled: body.config?.enabled === true }
}

/** Flip the stored master switch (panel-owned; deployment config seeds it once). */
export function setEventMaster(enabled: boolean): Promise<TemplateActionResult> {
  return mutate('PATCH', '/event-policies/master', { enabled })
}

/** Flip or tune one event rule (partial patch). */
export function updateEventPolicy(ruleId: string, patch: EventPolicyPatch): Promise<TemplateActionResult> {
  return mutate('PATCH', `/event-policies/${encodeURIComponent(ruleId)}`, patch)
}

/** Load one session's recent problem episodes (empty when none or unavailable). */
export async function eventEpisodes(sessionId: string): Promise<EventEpisodeWire[]> {
  const response = await fetch(`${BASE}/event-episodes?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
  if (!response.ok) return []
  const body = await response.json() as { items?: EventEpisodeWire[] }
  return [...body.items ?? []]
}

/** One lesson's pin state as the panel needs it (体会, schema v11). */
export interface LessonPinWire {
  readonly id: string
  /** What follows 体会·: the type, or the number of a legacy lesson. */
  readonly key: string
  /** lesson-rN: N-1 rewrites; null when the owner edited it. */
  readonly version: string | null
  readonly pinned: boolean
  /** §5.16: wrong or right as the session tagged the current text; null when untagged or on an older host. */
  readonly outcome: 'wrong' | 'right' | null
  /** §5.16: the latest keep's evidence after the last write, else the write's evidence; null when none. */
  readonly latestEvidence: string | null
  /** Recall rounds (RSI): opened by a recall, closed by a write, or missed. Zeros on a host that predates rounds. */
  readonly rounds: { readonly opened: number; readonly closed: number; readonly missed: number; readonly kept: number }
  /** The last rewrites of this lesson changed nothing of substance (owner 2026-11-21: shown, never blocked). */
  readonly churn: boolean
  /** B4a: calls in this lesson's situation before its first recall and after, and how many failed (zeros on older hosts). */
  readonly recurrence: RecurrenceWire
  /** B2b: the evidence attached to the lesson's current text, or null. */
  readonly evidence: string | null
  /** B3b: external verdicts the owner attached to its rounds (zeros on an older host). */
  readonly verdicts: VerdictsWire
}

/** B3b: a lesson's external verdicts. */
export interface VerdictsWire {
  readonly pass: number
  readonly fail: number
  readonly latest: { readonly verdict: 'pass' | 'fail'; readonly ref: string } | null
}

/** §5.17: one point event of the session's RSI score. */
export interface PointEventWire {
  readonly kind: 'pass' | 'fail' | 'auto-pass' | 'recurrence' | 'graduate' | 'improvement'
  readonly delta: number
  readonly at: string
  readonly ref: string | null
  readonly idempotencyKey: string
}

/** §5.17: the session's RSI score — the total held between 0 and 100, and the events it was replayed from. */
export interface RecallResultWire {
  readonly recallSeq: number
  readonly turn: number | null
  readonly result: 'pass' | 'fail' | 'pass-unscored'
}

export interface PointsWire {
  readonly total: number
  readonly events: readonly PointEventWire[]
  readonly recallResults?: readonly RecallResultWire[]
}

const POINT_KINDS: readonly string[] = ['pass', 'fail', 'auto-pass', 'recurrence', 'graduate', 'improvement']

/**
 * Load the visible session's RSI score (§5.17). Null when the host predates points or cannot be reached: the
 * caller shows "unavailable", never a made-up 50. Only well-formed events are kept; a malformed one is dropped.
 */
const pointReads = new Map<string, Promise<PointsWire | null>>()
/** Multiple visible consumers may refresh the same session; share the in-flight read only. */
export function loadPoints(sessionId: string): Promise<PointsWire | null> {
  const existing = pointReads.get(sessionId)
  if (existing) return existing
  const pending = readPoints(sessionId).finally(() => { if (pointReads.get(sessionId) === pending) pointReads.delete(sessionId) })
  pointReads.set(sessionId, pending)
  return pending
}

/** A confirmed write must not reuse a read that started before it. */
export function invalidatePoints(sessionId: string): void { pointReads.delete(sessionId) }

async function readPoints(sessionId: string): Promise<PointsWire | null> {
  try {
    const response = await fetch(`${BASE}/lessons?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
    if (!response.ok) return null
    const body = await response.json() as { points?: { total?: unknown; events?: unknown }; recallResults?: unknown }
    const points = body.points
    if (typeof points !== 'object' || points === null || typeof points.total !== 'number' || !Number.isFinite(points.total) || points.total < 0 || points.total > 100 || !Array.isArray(points.events)) return null
    const events: PointEventWire[] = []
    for (const item of points.events as Array<Record<string, unknown>>) {
      if (typeof item !== 'object' || item === null || !POINT_KINDS.includes(String(item.kind))) continue
      if (typeof item.delta !== 'number' || typeof item.at !== 'string' || typeof item.idempotencyKey !== 'string') continue
      events.push({ kind: item.kind as PointEventWire['kind'], delta: item.delta, at: item.at, ref: typeof item.ref === 'string' ? item.ref : null, idempotencyKey: item.idempotencyKey })
    }
    const recallResults: RecallResultWire[] = []
    if (Array.isArray(body.recallResults)) for (const row of body.recallResults as Array<Record<string, unknown>>) {
      if (row === null || typeof row !== 'object' || !Number.isSafeInteger(row.recallSeq) || (row.recallSeq as number) < 1) continue
      if (row.turn !== null && (!Number.isSafeInteger(row.turn) || (row.turn as number) < 0)) continue
      if (row.result === 'pass' || row.result === 'fail' || row.result === 'pass-unscored') {
        recallResults.push({ recallSeq: row.recallSeq as number, turn: row.turn as number | null, result: row.result })
      }
    }
    return Array.isArray(body.recallResults) ? { total: points.total, events, recallResults } : { total: points.total, events }
  } catch {
    return null
  }
}

/** Matching calls and their failures, before a lesson's first recall and after it. */
export interface RecurrenceWire {
  readonly before: { readonly hits: number; readonly fails: number }
  readonly after: { readonly hits: number; readonly fails: number }
}

/** Load a session's lessons with their pin state (empty when none, unavailable, or the host predates lessons). */
export async function listLessonPins(sessionId: string): Promise<LessonPinWire[]> {
  try {
    const response = await fetch(`${BASE}/lessons?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
    if (!response.ok) return []
    const body = await response.json() as { items?: Array<{ id?: unknown; key?: unknown; version?: unknown; outcome?: unknown; latest_evidence?: unknown; pinned?: unknown; churn?: unknown; evidence?: unknown; verdicts?: { pass?: unknown; fail?: unknown; latest?: { verdict?: unknown; ref?: unknown } | null }; recurrence?: { before?: { hits?: unknown; fails?: unknown }; after?: { hits?: unknown; fails?: unknown } }; rounds?: { opened?: unknown; closed?: unknown; missed?: unknown; kept?: unknown } }> }
    const n = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : 0
    return (body.items ?? []).filter(item => typeof item.id === 'string').map(item => ({
      id: item.id as string, key: typeof item.key === 'string' ? item.key : '', version: typeof item.version === 'string' ? item.version : null, pinned: item.pinned === true,
      outcome: item.outcome === 'wrong' || item.outcome === 'right' ? item.outcome : null,
      latestEvidence: typeof item.latest_evidence === 'string' && item.latest_evidence !== '' ? item.latest_evidence : null,
      rounds: { opened: n(item.rounds?.opened), closed: n(item.rounds?.closed), missed: n(item.rounds?.missed), kept: n(item.rounds?.kept) },
      churn: item.churn === true,
      recurrence: {
        before: { hits: n(item.recurrence?.before?.hits), fails: n(item.recurrence?.before?.fails) },
        after: { hits: n(item.recurrence?.after?.hits), fails: n(item.recurrence?.after?.fails) },
      },
      evidence: typeof item.evidence === 'string' && item.evidence !== '' ? item.evidence : null,
      verdicts: {
        pass: n(item.verdicts?.pass), fail: n(item.verdicts?.fail),
        latest: (item.verdicts?.latest?.verdict === 'pass' || item.verdicts?.latest?.verdict === 'fail') && typeof item.verdicts.latest.ref === 'string'
          ? { verdict: item.verdicts.latest.verdict, ref: item.verdicts.latest.ref } : null,
      },
    }))
  } catch {
    return []
  }
}

/** One workshop card's yield in a session: injections, and how their card rounds ended. */
export interface CardStatWire {
  readonly template_id: string
  readonly injected: number
  readonly lessons: number
  readonly none: number
  readonly missed: number
  /** Card rounds recorded not applicable: the session had no lesson tools. */
  readonly na: number
  /** B4a: calls in the situations of this card's lessons after they were recalled, and how many failed. */
  readonly recurrence: { readonly hits: number; readonly fails: number }
}

/** A session's workshop-card yields (empty when none, unavailable, or the host predates card rounds). */
export async function listCardStats(sessionId: string): Promise<CardStatWire[]> {
  try {
    const response = await fetch(`${BASE}/lessons?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
    if (!response.ok) return []
    const body = await response.json() as { cards?: Array<Record<string, unknown>> }
    const n = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : 0
    return (body.cards ?? []).filter(card => typeof card['template_id'] === 'string')
      .map(card => {
        const rec = (card['recurrence'] ?? {}) as Record<string, unknown>
        return { template_id: card['template_id'] as string, injected: n(card['injected']), lessons: n(card['lessons']), none: n(card['none']), missed: n(card['missed']), na: n(card['na']), recurrence: { hits: n(rec['hits']), fails: n(rec['fails']) } }
      })
  } catch {
    return []
  }
}

/** A lesson type the session proposed (lesson_type_propose), waiting for the owner. */
export interface PendingLessonTypeWire {
  readonly name: string
  readonly description: string
}

/** The session's proposed lesson types still waiting for the owner (empty when none or unavailable). */
export async function listPendingLessonTypes(sessionId: string): Promise<PendingLessonTypeWire[]> {
  try {
    const response = await fetch(`${BASE}/lessons?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
    if (!response.ok) return []
    const body = await response.json() as { types?: Array<{ name?: unknown; description?: unknown; builtin?: unknown; status?: unknown }> }
    return (body.types ?? []).filter(type => type.builtin !== true && type.status === 'pending' && typeof type.name === 'string')
      .map(type => ({ name: type.name as string, description: typeof type.description === 'string' ? type.description : '' }))
  } catch {
    return []
  }
}

/** The owner approves or rejects a proposed lesson type of one session. */
export function decideLessonType(sessionId: string, name: string, approved: boolean): Promise<TemplateActionResult> {
  return mutate('PATCH', `/lesson-types/${encodeURIComponent(name)}?session_id=${encodeURIComponent(sessionId)}`, { approved })
}

/** The owner pins or unpins one lesson; a full pin quota settles as error code `pinned-full`. */
/** B5b: what the server reports it loaded (version, schema, features); null when unavailable or an older host. */
export interface ServerVersionWire {
  readonly version: string
  readonly schema: number | null
  readonly loaded_at: string | null
}

export async function getServerVersion(): Promise<ServerVersionWire | null> {
  try {
    const response = await fetch(`${BASE}/version`, { cache: 'no-store' })
    if (!response.ok) return null
    const body = await response.json() as { version?: unknown; schema?: unknown; loaded_at?: unknown }
    if (typeof body.version !== 'string' || body.version === '') return null
    return { version: body.version, schema: typeof body.schema === 'number' ? body.schema : null, loaded_at: typeof body.loaded_at === 'string' ? body.loaded_at : null }
  } catch {
    return null
  }
}

/** B3b: the owner attaches an external verdict (pass or fail, with a link) to the lesson's latest round. */
export async function attachLessonVerdict(templateId: string, verdict: 'pass' | 'fail', ref: string, key?: string): Promise<TemplateActionResult> {
  const result = await mutate('POST', `/lessons/${encodeURIComponent(templateId)}/verdict`, { verdict, ref, ...(key === undefined ? {} : { key }) })
  if (!result.ok) return result
  const value = result.value as { id?: unknown; verdict?: unknown; ref?: unknown } | null | undefined
  if (!value || value.id !== templateId || value.verdict !== verdict || typeof value.ref !== 'string' || value.ref === '') {
    return { ok: false, error: { code: 'unconfirmed', message: 'The verdict response could not be confirmed.' } }
  }
  return result
}

export function setLessonPinned(templateId: string, pinned: boolean): Promise<TemplateActionResult> {
  return mutate('PATCH', `/lessons/${encodeURIComponent(templateId)}`, { pinned })
}

/** Explicit on-demand GET: never enables a switch or requests a model response. */
export async function getSystemPromptPreview(sessionId: string): Promise<SystemPromptPreview | null> {
  try {
    const response = await fetch(`${BASE}/system-preview?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
    if (!response.ok) return null
    const body = await response.json() as { preview?: SystemPromptPreview }
    const view = body.preview
    if (!view || view.session_id !== sessionId || typeof view.text !== 'string' || view.chars !== view.text.length || !Array.isArray(view.lessons) || !['ready','disabled','empty','unavailable'].includes(view.status)) return null
    return view
  } catch { return null }
}

/** Read-only observation; never starts a synchronization run. */
export async function getWorkshopSyncStatus(): Promise<WorkshopSyncStatus | null> {
  try {
    const response = await fetch(`${BASE}/workshop-sync`, { cache: 'no-store' })
    if (!response.ok) return null
    const body = await response.json() as WorkshopSyncStatus
    if (typeof body.enabled !== 'boolean' || typeof body.running !== 'boolean') return null
    if (body.last && (!Array.isArray(body.last.added) || !Array.isArray(body.last.updated) || !Array.isArray(body.last.skipped))) return null
    return body
  } catch { return null }
}

/** Run one mutating request and settle it into the action envelope. */
async function mutate(method: string, path: string, body?: unknown): Promise<TemplateActionResult> {
  try {
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: TemplateError } | null
      return {
        ok: false,
        error: payload?.error ?? { code: `http:${response.status}`, message: response.statusText },
      }
    }
    return { ok: true, value: await response.json().catch(() => undefined) }
  } catch (error) {
    return { ok: false, error: { code: 'network-error', message: String(error) } }
  }
}
