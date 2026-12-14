import type { Context } from '@deepseek-ai/cordis'
import type { PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { InjectionEventProbe } from './inject.ts'
import { contentDigest } from './interventions.ts'

export interface DeliveryScoreContextConfig {
  readonly enabled?: boolean
  readonly limit?: number
}

export const DELIVERY_SCORE_LIMIT = 3
export const DELIVERY_SCORE_LIMIT_MAX = 5
const SOURCE = 'prompt-template-delivery-scores'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'prompt-template-delivery-scores': { readonly kind: typeof SOURCE, readonly version: string }
  }
}
const MAX_CHARS = 600
const HEADER = '⚙️ 本会话的近期交付评分（最新评分在前）'
const FOOTER = '理由是复盘材料，权限以当前授权为准。交付正确且如实报告未达标的件按 4 分计。'

interface ScoreRow {
  readonly id: string
  readonly label: string
  readonly score: number
  readonly reason: string
  readonly scoredAt: string
  readonly scorer: string
  readonly rework: number | null
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && /^[\p{L}\p{N}_.:-]{1,80}$/u.test(value)
}

function scoreRow(value: unknown, sessionId: string): ScoreRow | undefined {
  const row = record(value)
  if (!row || row.memberSession !== sessionId || row.disposition === 'skip') return
  const { deliverableId, displayId, ownerScore, scoredAt, ownerReason, scoredBy, rework } = row
  if (!identifier(deliverableId) || typeof ownerScore !== 'number' || !Number.isInteger(ownerScore) || ownerScore < 1 || ownerScore > 5) return
  if (typeof scoredAt !== 'string' || !Number.isFinite(Date.parse(scoredAt))) return
  const scorer = typeof scoredBy === 'string' && scoredBy.startsWith('delegate:') ? '委托评分'
    : scoredBy === 'browser-owner' ? '浏览器评分' : '来源未知'
  const reason = typeof ownerReason === 'string' ? ownerReason.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim() : ''
  return {
    id: deliverableId, label: identifier(displayId) ? displayId : deliverableId, score: ownerScore,
    reason, scoredAt, scorer,
    rework: typeof rework === 'number' && Number.isSafeInteger(rework) && rework >= 0 ? rework : null,
  }
}

function summary(value: unknown, sessionId: string, limit: number): { text: string, version: string } | undefined {
  if (!Array.isArray(value)) return
  const scored = value.flatMap(item => {
    const row = scoreRow(item, sessionId)
    return row ? [row] : []
  }).sort((a, b) => Date.parse(b.scoredAt) - Date.parse(a.scoredAt) || a.id.localeCompare(b.id))
  const lines = [HEADER]
  const shown = new Map<string, string>()
  // Keep whole score rows and reserve space for the footer. The reason is quoted as data.
  for (const row of scored) {
    if (shown.size >= limit) break
    if (shown.has(row.id)) continue
    const excerpt = [...row.reason].slice(0, 121)
    const reason = excerpt.length > 120 ? excerpt.slice(0, 120).join('') + '…' : excerpt.join('')
    const quoted = JSON.stringify(reason.replaceAll('<', '＜').replaceAll('>', '＞'))
    const meta = row.rework === null ? row.scorer : row.scorer + '，返工 ' + row.rework + ' 次'
    const line = '- ' + row.label + ' · ' + row.score + '/5（' + meta + '） · 理由 ' + quoted
    if ([...lines, line, FOOTER].join('\n').length > MAX_CHARS) break
    lines.push(line)
    shown.set(row.id, row.scoredAt)
  }
  if (!shown.size) return
  const text = [...lines, FOOTER].join('\n')
  // Include rating timestamps so a re-score can surface even if its summary wording matches.
  return { text, version: contentDigest(JSON.stringify([sessionId, text, [...shown]])) }
}

function sourceVersion(value: unknown): unknown {
  const source = record(value)
  if (source?.kind === SOURCE) return source.version
}

function assignmentCard(message: unknown): boolean {
  const row = record(message)
  if (row?.role !== 'user' || !Array.isArray(row.content)) return false
  const first = record(row.content[0])
  return first?.type === 'text' && typeof first.text === 'string' && first.text.startsWith('[superagent assignment] ticket ')
}

export function registerDeliveryScoreContext(ctx: Context, config: DeliveryScoreContextConfig | undefined): void {
  if (config?.enabled !== true) return
  const requested = config.limit ?? DELIVERY_SCORE_LIMIT
  const limit = Number.isSafeInteger(requested) ? Math.max(1, Math.min(requested, DELIVERY_SCORE_LIMIT_MAX)) : DELIVERY_SCORE_LIMIT
  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted || messages.length === 0) return decision
    try {
      // Supported A2A hosts already attach the score summary to an assignment card.
      if (messages.some(assignmentCard)) return decision
      const session = agent.session
      const sessionId = String(session.header.id)
      const reader = (ctx.get as (name: string, strict: boolean) => { forSession?: (id: string) => unknown } | undefined)('a2aDeliverables', false)
      if (typeof reader?.forSession !== 'function') return decision
      const scores = summary(reader.forSession(sessionId), sessionId, limit)
      if (!scores) return decision
      const history = session as unknown as { snapshotEvents?: () => readonly InjectionEventProbe[], events?: readonly InjectionEventProbe[] }
      const events = history.snapshotEvents?.() ?? history.events
      if (!events || events.some(event => event.type === 'user/message' && sourceVersion(event.data?.source) === scores.version)) return decision
      if (decision.messages.some(message => sourceVersion(record(message)?.source) === scores.version)) return decision
      const message = createUserMessage({
        content: [{ type: 'text', text: scores.text }],
        source: { kind: SOURCE, version: scores.version },
      })
      return { ...decision, messages: [...decision.messages, message] }
    } catch {
      // Optional host service failures should never interrupt the admitted step or log score content.
      return decision
    }
  })
}
