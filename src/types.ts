/**
 * Wire payload types shared by the host routes and the browser API. Field
 * names are snake_case end to end: the type is the protocol and no field
 * mapping can drift.
 * @module dsh-prompt-templates/types
 */

/** Why one lesson class contributes fewer (or no) texts to the next-step preview. */
export type SystemLessonReason = 'master-off' | 'depth-zero' | 'unapproved-type' | 'legacy-untyped' | 'no-lessons' | 'untagged' | 'no-right' | 'depth-limit' | 'balance-limit' | 'budget'
export interface SystemLessonSummary {
  readonly type: string
  readonly right: number
  readonly wrong: number
  readonly untagged: number
  readonly selected_right: number
  readonly selected_wrong: number
  readonly included_right: number
  readonly included_wrong: number
  readonly reasons: readonly SystemLessonReason[]
}
/** Current plugin contribution, never a claim about historical model requests or the full host prompt. */
export interface SystemPromptPreview {
  readonly session_id: string
  readonly captured_at: string
  readonly status: 'ready' | 'disabled' | 'empty' | 'unavailable'
  readonly enabled: boolean
  readonly lesson_depth: number
  readonly max_chars: number
  readonly order: number
  readonly text: string
  /** Same UTF-16 code-unit count used by the actual renderer's budget. */
  readonly chars: number
  readonly budget_applied: boolean
  readonly budget_details?: {
    readonly lessons: readonly { readonly type: string; readonly removed: number }[]
    /** Minimum budget that fits the untrimmed contribution at this capture, when within the allowed range. */
    readonly suggested_max_chars?: number
  }
  readonly templates: number
  readonly lessons: readonly SystemLessonSummary[]
  readonly error_code?: 'store-uninitialized' | 'read-failed' | 'service-unavailable'
}

/** Latest opt-in workshop sync observation. No credentials, repository paths or raw Git output. */
export interface WorkshopSyncEntry { name: string; category: string | null; reason?: string }
export interface WorkshopSyncResult {
  started_at: string; finished_at: string | null; commit: string | null
  status: 'disabled' | 'running' | 'ok' | 'skipped' | 'error'
  added: WorkshopSyncEntry[]; updated: WorkshopSyncEntry[]; skipped: WorkshopSyncEntry[]; error: string | null
}
export interface WorkshopSyncStatus { enabled: boolean; running: boolean; last: WorkshopSyncResult | null }

/** Scope partition of one template: global or private to one session. */
export type PromptScope = 'global' | 'session'

/**
 * Delivery mode of a scheduled injection: `inject` (default) rides the
 * pre-step waterfall as a model-only `<system-reminder>` (invisible in the
 * chat transcript by DSH design); `visible` stamps the message with the
 * user channel source so the chat view renders it as a normal user message
 * (with a header marker naming it as a scheduled injection).
 */
export type TemplateInjectMode = 'inject' | 'visible'

/** Canonical template record as stored by the backend. */
export interface TemplateView {
  readonly id: string
  readonly name: string
  readonly content: string
  readonly scope: PromptScope
  /** Owning session id; `null` for a global template. */
  readonly session_id: string | null
  readonly description: string | null
  readonly position: number
  /** Category name; `null` = one of the default tabs (全局/会话模板). */
  readonly category: string | null
  /** Auto-inject switch: the host injects this template every N rounds. */
  /** Owner opt-in to system prompt (v12); absent on older wire records means off. */
  readonly system_prompt?: boolean
  readonly inject_enabled: boolean
  /** Injection interval in rounds; `null` when never configured. */
  readonly inject_every: number | null
  /** Scheduled-injection delivery mode; defaults to `inject`. */
  readonly mode: TemplateInjectMode
  /**
   * Version label of the template's text (schema v9), e.g. `atelier-5.16.1` from a library pack; null for a template a
   * person wrote or edited. Editing the content without naming a version clears it.
   */
  readonly version?: string | null
  /** ISO timestamp without timezone, as emitted by the backend. */
  readonly created_at: string
  readonly updated_at: string
}

/** A user-created category tab. Default tabs (全局/会话模板) are implicit. */
export interface CategoryView {
  readonly name: string
  readonly scope: PromptScope
  /** Owning session id; `null` for a global category. */
  readonly session_id: string | null
}

/** Create payload; the backend validates scope/session consistency. */
export interface TemplateCreateRequest {
  readonly name: string
  readonly content: string
  readonly scope?: PromptScope
  readonly session_id?: string | null
  readonly description?: string | null
  readonly position?: number
  readonly category?: string | null
  readonly inject_enabled?: boolean
  readonly inject_every?: number | null
  readonly mode?: TemplateInjectMode
}

/** Update payload; every field optional. */
export interface TemplateUpdateRequest {
  readonly name?: string
  readonly content?: string
  readonly description?: string | null
  readonly position?: number
  readonly category?: string | null
  readonly inject_enabled?: boolean
  readonly inject_every?: number | null
  readonly mode?: TemplateInjectMode
  /** Version label of new content (v9); omitted with a content change clears the stored one. */
  readonly version?: string | null
  readonly system_prompt?: boolean
  readonly confirm_global?: boolean
}

/** Category create payload. */
export interface CategoryCreateRequest {
  readonly name: string
  readonly scope?: PromptScope
  readonly session_id?: string | null
}

/**
 * Client-facing summary of a session's latest scheduled injection, polled by
 * the panel/tab toolbar badge (`⟳N`). Lives here (not in inject.ts) because
 * the client bundles type-import it and must not pull the host-only module
 * graph (node:sqlite, dsh-agent) into the browser tsconfig project.
 */
export interface InjectionStatusView {
  /** The boundary turn the latest injection landed on (1-based, durable). */
  readonly turn: number
  /** Wall-clock epoch milliseconds of the injection. */
  readonly at: number
  /** Template names carried by that injection, in injection order. */
  readonly templates: readonly string[]
}

/**
 * One recent scheduled injection in a session's history (newest first),
 * rendered by the panel badge's history dropdown. Adds the injected bodies
 * to the status summary so the dropdown can show what actually went out.
 */
export interface InjectionHistoryEntry {
  /** The boundary turn this injection landed on (1-based, durable). */
  readonly turn: number
  /** Wall-clock epoch milliseconds of the injection. */
  readonly at: number
  /** Template names carried by this injection, in injection order. */
  readonly templates: readonly string[]
  /** The injected template bodies, joined in injection order. */
  readonly content: string
}
