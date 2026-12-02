/** One owner verdict action: pending clicks are ignored; an unconfirmed action retries its original body. */
import type { TemplateActionResult } from './api.ts'

export interface VerdictAttempt {
  readonly lessonId: string
  readonly verdict: 'pass' | 'fail'
  readonly ref: string
  readonly key: string
}

export class LessonVerdictAction {
  #attempt: VerdictAttempt | null = null
  #pending = false
  private readonly lessonId: string
  private readonly ref: string
  private readonly send: (attempt: VerdictAttempt) => Promise<TemplateActionResult>
  private readonly newKey: () => string
  constructor(lessonId: string, ref: string, send: (attempt: VerdictAttempt) => Promise<TemplateActionResult>, newKey: () => string = () => crypto.randomUUID()) {
    this.lessonId = lessonId
    this.ref = ref
    this.send = send
    this.newKey = newKey
  }
  submit(verdict: 'pass' | 'fail'): Promise<TemplateActionResult> | null {
    if (this.#pending || this.#attempt !== null) return null
    this.#attempt = { lessonId: this.lessonId, verdict, ref: this.ref, key: this.newKey() }
    return this.run(this.#attempt)
  }
  retry(): Promise<TemplateActionResult> | null {
    if (this.#pending || this.#attempt === null) return null
    return this.run(this.#attempt)
  }
  private run(attempt: VerdictAttempt): Promise<TemplateActionResult> {
    this.#pending = true
    return Promise.resolve().then(() => this.send(attempt)).catch((error: unknown): TemplateActionResult => ({
      ok: false, error: { code: 'unconfirmed', message: String(error) },
    })).then(result => {
      this.#pending = false
      if (result.ok) this.#attempt = null
      return result
    })
  }
}

/** Owned by one client apply; successful verdicts invalidate only their session's displayed score. */
export class RsiRefresh {
  private readonly listeners = new Set<(sessionId: string) => void>()
  private readonly deliveries = new Set<{ team: string; listener: () => void }>()
  subscribeDelivery(team: string, listener: () => void): () => void {
    const entry = { team, listener }
    this.deliveries.add(entry)
    return () => { this.deliveries.delete(entry) }
  }
  deliveryConfirmed(team: string): void {
    for (const entry of this.deliveries) if (entry.team === team) entry.listener()
  }
  subscribe(listener: (sessionId: string) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  confirmed(sessionId: string): void {
    for (const listener of this.listeners) listener(sessionId)
  }
}
