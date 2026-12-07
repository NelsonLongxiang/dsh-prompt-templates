/** Same-origin a2a #1012 (ba64df28) reads and writes; unavailable reads produce no display model. */
import { deliveryExperience, isOwnerScore, type DeliveryRating, type DeliveryRecord, type DeliveryRequest, type DeliveryResult, type DeliverySnapshot } from './delivery-experience.ts'
const BASE = '/__dsh_a2a/superagent'
const object = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x)
const string = (x: unknown): x is string => typeof x === 'string' && x !== ''
const time = (x: unknown): x is string => string(x) && Number.isFinite(Date.parse(x))
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(string)
const rating = (x: unknown): x is DeliveryRating => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 5

export function readDeliveryRow(x: unknown): DeliveryRecord | null {
  if (!object(x) || !string(x.deliverableId) || !strings(x.ticketIds) || !x.ticketIds.includes(x.deliverableId)
    || (x.team !== null && !string(x.team)) || !string(x.memberSession) || !time(x.at)
    || !object(x.window) || !time(x.window.start) || !time(x.window.end) || !string(x.result) || !string(x.to)
    || typeof x.rework !== 'number' || !Number.isSafeInteger(x.rework) || x.rework < 0
    || (x.ownerScore !== undefined && !rating(x.ownerScore))) return null
  for (const key of ['ownerReason', 'feedback', 'scoredBy', 'displayId']) if (x[key] !== undefined && typeof x[key] !== 'string') return null
  if (x.scoredAt !== undefined && !time(x.scoredAt)) return null
  return { deliverableId: x.deliverableId, ticketIds: x.ticketIds, team: x.team, memberSession: x.memberSession,
    at: x.at, window: { start: x.window.start, end: x.window.end }, result: x.result, to: x.to, rework: x.rework,
    ...(rating(x.ownerScore) ? { ownerScore: x.ownerScore } : {}),
    ...(typeof x.ownerReason === 'string' ? { ownerReason: x.ownerReason } : {}),
    ...(typeof x.feedback === 'string' ? { feedback: x.feedback } : {}),
    ...(typeof x.scoredBy === 'string' ? { scoredBy: x.scoredBy } : {}),
    ...(typeof x.scoredAt === 'string' ? { scoredAt: x.scoredAt } : {}),
    ...(typeof x.displayId === 'string' ? { displayId: x.displayId } : {}),
  }
}
async function get(path: string): Promise<unknown> {
  const response = await fetch(BASE + path, { cache: 'no-store' })
  if (!response.ok) throw new Error('unavailable')
  return response.json()
}

/** Canvas and local session ids of one team, from the light member read; null when it is absent or unreadable. */
async function lightRoster(teamId: string): Promise<{ canvas: unknown; ids: unknown[] } | null> {
  try {
    const body = await get('/members?teamId=' + encodeURIComponent(teamId))
    if (!object(body) || !string(body.canvas) || (body.router !== null && !string(body.router)) || !Array.isArray(body.members)) return null
    const ids: unknown[] = [body.router]
    for (const member of body.members) {
      if (!object(member) || !string(member.sessionId)) return null
      if (member.remote !== true) ids.push(member.sessionId)
    }
    return { canvas: body.canvas, ids }
  } catch { return null }
}

/** The same two facts from the whole team state, for hosts without the light read (a2a 0.8.6 and older). */
async function fullRoster(teamId: string): Promise<{ canvas: unknown; ids: unknown[] } | null> {
  const state = await get('?teamId=' + encodeURIComponent(teamId))
  if (!object(state) || !object(state.settings) || !strings(state.settings.members)) return null
  return { canvas: state.settings.canvas, ids: [state.settings.router, ...state.settings.members] }
}

/** Confirm local canvas membership, including the known primary id ''. Never choose a default team. */
export async function deliveryTeam(sessionId: string): Promise<string | null> {
  const body = await get('/teams')
  if (!object(body) || !Array.isArray(body.teams)) return null
  const ids = new Set<string>(), matches: string[] = []
  for (const row of body.teams) {
    if (!object(row) || row.remote === true) continue
    if (typeof row.id !== 'string' || ids.has(row.id)) return null
    ids.add(row.id)
    if (!string(row.canvas)) continue
    const roster = await lightRoster(row.id) ?? await fullRoster(row.id)
    if (roster === null || roster.canvas !== row.canvas) return null
    if (roster.ids.includes(sessionId)) matches.push(row.id)
  }
  return matches.length === 1 ? matches[0]! : null
}

/** #140: team delivery experience scores only the latest 20 deliveries by timestamp (weights unchanged). */
export const DELIVERY_EXPERIENCE_WINDOW = 20

function recentDeliveries(rows: readonly DeliveryRecord[], limit = DELIVERY_EXPERIENCE_WINDOW): DeliveryRecord[] {
  if (rows.length <= limit) return [...rows]
  return [...rows]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.deliverableId < b.deliverableId ? -1 : a.deliverableId > b.deliverableId ? 1 : 0))
    .slice(-limit)
}

/** A valid empty ledger is 50; a missing route, failed body or unknown team is null. */
export async function loadTeamDeliveries(teamId: string): Promise<DeliverySnapshot | null> {
  try {
    const body = await get('/deliverables?teamId=' + encodeURIComponent(teamId))
    if (!object(body) || body.ok !== true || !Array.isArray(body.deliverables) || !Array.isArray(body.conflicts)) return null
    const rows: DeliveryRecord[] = [], ids = new Set<string>()
    for (const value of body.deliverables) {
      const row = readDeliveryRow(value)
      if (!row || ids.has(row.deliverableId)) return null
      ids.add(row.deliverableId); rows.push(row)
    }
    for (const conflict of body.conflicts) if (!object(conflict) || !string(conflict.deliverableId) || conflict.code !== 'declaration-conflict') return null
    if (body.conflicts.some(conflict => object(conflict) && ids.has(String(conflict.deliverableId)))) return null
    return { teamId, rows, conflicts: body.conflicts.length, total: deliveryExperience(recentDeliveries(rows)) }
  } catch { return null }
}

export async function loadDeliverySnapshot(sessionId: string): Promise<DeliverySnapshot | null> {
  try {
    const team = await deliveryTeam(sessionId)
    return team === null ? null : await loadTeamDeliveries(team)
  } catch { return null }
}

/** Coalesce one render commit's readers, without retaining a stale team/ledger across subsequent reads. */
export function createDeliveryLoader(): (sessionId: string) => Promise<DeliverySnapshot | null> {
  const scheduled = new Map<string, Promise<DeliverySnapshot | null>>()
  return sessionId => {
    const current = scheduled.get(sessionId)
    if (current) return current
    const next = Promise.resolve().then(() => { scheduled.delete(sessionId); return loadDeliverySnapshot(sessionId) })
    scheduled.set(sessionId, next)
    return next
  }
}

/** Send exactly the captured scoring fields. HTTP 200 with ok:false remains failure. */
export async function scoreDelivery(body: DeliveryRequest): Promise<DeliveryResult> {
  try {
    const response = await fetch(BASE + '/deliverables', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const value: unknown = await response.json().catch(() => null)
    if (!response.ok || !object(value) || value.ok !== true) return { ok: false, status: response.status,
      code: object(value) && typeof value.code === 'string' ? value.code : response.ok ? 'unconfirmed' : 'http:' + String(response.status),
      message: object(value) && typeof value.error === 'string' ? value.error : 'unconfirmed' }
    const row = readDeliveryRow(value.deliverable)
    if (!row || (!isOwnerScore(row.scoredBy) && value.duplicate !== true) || row.deliverableId !== body.id || row.ownerScore !== body.score || (row.ownerReason ?? '') !== (body.reason ?? '') || (row.feedback ?? '') !== (body.feedback ?? '')) {
      return { ok: false, code: 'unconfirmed', message: 'unconfirmed' }
    }
    return { ok: true, row, duplicate: value.duplicate === true }
  } catch { return { ok: false, code: 'unconfirmed', message: 'unconfirmed' } }
}
