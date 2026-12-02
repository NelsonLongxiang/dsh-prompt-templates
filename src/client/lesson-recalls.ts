/** Completed-turn cards use only logged recalls whose text still matches the recorded digest. */
import { listTemplates } from './api.ts'

export interface LessonRecall {
  readonly id: string
  readonly key: string
  readonly text: string
  readonly turn: number
  readonly recallSeq: number
}
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export async function loadLessonRecalls(sessionId: string): Promise<readonly LessonRecall[] | null> {
  try {
    const [response, templates] = await Promise.all([
      fetch('/plugins/dsh-prompt-templates/lessons?session_id=' + encodeURIComponent(sessionId) + '&limit=500', { cache: 'no-store' }),
      listTemplates(),
    ])
    if (!response.ok) return null
    const body: unknown = await response.json()
    if (!record(body) || !Array.isArray(body.items) || !Array.isArray(body.log)) return null
    const items = new Map(body.items.filter(record).filter(item => typeof item.id === 'string').map(item => [item.id, item]))
    const text = new Map<string, { text: string; sha: string }>()
    for (const template of templates) {
      if (template.scope !== 'session' || template.session_id !== sessionId || typeof template.content !== 'string') continue
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(template.content))
      text.set(template.id, { text: template.content, sha: [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('') })
    }
    const out: LessonRecall[] = []
    for (const row of body.log.filter(record)) {
      if ((row.kind !== 'delivered' && row.kind !== 'recalled') || row.session_id !== sessionId || typeof row.template_id !== 'string') continue
      if (typeof row.turn !== 'number' || !Number.isSafeInteger(row.turn) || row.turn < 0 || typeof row.seq !== 'number' || !Number.isSafeInteger(row.seq) || row.seq < 1) continue
      const item = items.get(row.template_id), content = text.get(row.template_id)
      if (!item || !content || typeof item.key !== 'string' || row.content_sha256 !== content.sha || item.content_sha256 !== content.sha) continue
      out.push({ id: row.template_id, key: item.key, text: content.text, turn: row.turn, recallSeq: row.seq })
    }
    return out
  } catch { return null }
}

/** Batch one commit's tail mounts; a later Turn always starts a fresh read. Owned by client apply. */
export function createLessonRecallLoader(): (sessionId: string) => Promise<readonly LessonRecall[] | null> {
  const scheduled = new Map<string, Promise<readonly LessonRecall[] | null>>()
  return (sessionId) => {
    const current = scheduled.get(sessionId)
    if (current) return current
    const next = Promise.resolve().then(() => {
      scheduled.delete(sessionId)
      return loadLessonRecalls(sessionId)
    })
    scheduled.set(sessionId, next)
    return next
  }
}

/** A durable reference to the recall row and the completed host Turn, without guessing another session. */
export function recallReference(sessionId: string, turn: number, closeSeq: number, recallSeq: number): string {
  return 'session:' + encodeURIComponent(sessionId) + ';turn:' + String(turn) + ';seq:' + String(closeSeq) + ';recall:' + String(recallSeq)
}
