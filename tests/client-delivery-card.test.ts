/** Actual component handlers/effects with synthetic route replies. Not a real-browser receipt. */
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import { hooks, child, elements, textOf, flush } from './client-hook-driver.mjs'
import { createDeliveryFace } from '../src/client/delivery-client.ts'
import { RsiRefresh } from '../src/client/lesson-verdict.ts'
import { zh } from '../src/client/locales.ts'
import type { DeliveryRecord } from '../src/client/delivery-experience.ts'
register('./dsh-contract-loader.mjs', import.meta.url)
const { DeliveryTail, DeliveryRedBadge } = await import('../src/client/DeliveryExperience.tsx')
const { DeliverableCard } = await import('../src/client/DeliverableCard.tsx')
const t = (key: keyof typeof zh) => zh[key]
const makeRow = (id = 'd', member = 's'): DeliveryRecord => ({ deliverableId: id, ticketIds: [id], memberSession: member, team: 'canvas/team', at: id === 'd' ? '2026-01-01T00:00:00Z' : '2026-01-02T00:00:00Z', window: { start: '2026-01-01T00:00:00Z', end: '2026-01-02T00:00:00Z' }, result: 'Synthetic delivery ' + id, to: 'Owner', rework: 0 })
const timeline = { turnOrder: [1, 2, 3], turns: new Map([[1, { status: 'closed' }], [2, { status: 'closed' }], [3, { status: 'open' }]]) }
const useConversation = (select: any) => select({ views: { get: () => ({ timeline }) } })
const tailProps = (delivery: any) => ({ sessionId: 's', turn: { turn: 2, status: 'closed' }, seq: 90, t, delivery, useConversation })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const cardOf = (view: any, id = 'd') => elements(view).find(e => e.props.row?.deliverableId === id)
const presentation = (view: any) => { const element = elements(view).find(e => e.type === DeliverableCard); return element.type(element.props) }
const buttons = (view: any) => elements(view).filter(e => e.type === 'button')
const toggleButton = (view: any) => elements(view).find(e => e.type === 'button' && e.props['aria-expanded'] !== undefined)
const reads = (path: string, rows: DeliveryRecord[], status = 200, conflicts: unknown[] = []): Response => {
  if (path.endsWith('/teams')) return json({ teams: [{ id: '', primary: true, canvas: 'canvas/team' }] })
  if (!path.includes('/deliverables')) return json({ canvas: 'canvas/team', router: 'r', members: [{ sessionId: 's', role: 'member' }] })
  return json({ ok: status === 200, deliverables: rows, conflicts }, status)
}

test('pending deliveries collapse to one summary line, expand on click, collapse immediately on save, and disappear when zero remain', async ctx => {
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), cardHooks = hooks(), redHooks = hooks()
  ctx.after(() => { cardHooks.close(); tailHooks.close(); redHooks.close() })
  let rows: DeliveryRecord[] = [
    makeRow('d', 's'),
    { ...makeRow('done', 's'), ownerScore: 5 as const, scoredAt: '2026-01-03T00:00:00Z', scoredBy: 'browser-owner' },
    { ...makeRow('other', 'another-session'), ownerScore: 1 as const, scoredAt: '2026-01-03T00:00:00Z', scoredBy: 'browser-owner' },
  ]
  const posts: any[] = []; let getCount = 0, release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)); posts.push(body); await hold
      rows = [{ ...rows[0]!, ownerScore: body.score, ownerReason: body.reason, feedback: body.feedback, scoredAt: '2026-01-03T00:00:00Z', scoredBy: 'browser-owner' }, rows[1]!, rows[2]!]
      return json({ ok: true, deliverable: rows[0] })
    }
    getCount++; return reads(String(url), rows)
  })
  const red = { type: DeliveryRedBadge, props: { sessionId: 's', delivery, t } }
  child(red, redHooks); redHooks.commit()
  const tail = DeliveryTail(tailProps(delivery) as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  let section = child(tail, tailHooks)
  const summary = toggleButton(section)
  assert.ok(summary)
  assert.equal(summary.props['aria-expanded'], false)
  assert.equal(textOf(summary), '本会话交付 · 待评 1')
  assert.equal(elements(section).filter(e => e.props.row).length, 0, 'collapsed state renders only the single summary line')
  assert.equal(textOf(child(red, redHooks)), '33', 'red badge still replays full team (50 + 8 - 25 = 33)')
  assert.equal(getCount, 3, 'the two initial readers share the scheduled snapshot')
  summary.props.onClick()
  section = child(tail, tailHooks)
  assert.equal(toggleButton(section).props['aria-expanded'], true)
  assert.equal(elements(section).filter(e => e.props.row).length, 1, 'already-scored delivery stays out of chat')
  const card = cardOf(section)
  let view = child(card, cardHooks); cardHooks.commit()
  let form = presentation(view)
  const fields = elements(form).filter(e => e.type === 'textarea')
  fields[0].props.onChange({ currentTarget: { value: 'Synthetic reason' } }); fields[1].props.onChange({ currentTarget: { value: 'Synthetic feedback' } })
  form = presentation(child(card, cardHooks))
  assert.equal(buttons(form).length, 5)
  const original = buttons(form)
  original[3].props.onClick(); original[0].props.onClick(); await Promise.resolve()
  assert.equal(posts.length, 1)
  assert.deepEqual(posts[0], { teamId: '', id: 'd', score: 4, reason: 'Synthetic reason', feedback: 'Synthetic feedback' })
  assert.ok(buttons(presentation(child(card, cardHooks))).every(e => e.props.disabled))
  release(); await flush(); await flush()
  assert.equal(child(tail, tailHooks), null, 'when zero pending deliveries remain the whole block does not render')
  assert.equal(textOf(child(red, redHooks)), '37', 'red badge refreshes with the new score (50 + 4 + 8 - 25 = 37)')
  original[0].props.onClick(); await flush(); assert.equal(posts.length, 1, 'an old handler cannot submit the saved card again')
  const before = getCount; bus.deliveryConfirmed('another-team'); bus.confirmed('s'); await flush(); assert.equal(getCount, before)
  tailHooks.close(); redHooks.close(); bus.deliveryConfirmed(''); await flush(); assert.equal(getCount, before)
})

test('rating one of multiple pending deliveries removes only that card while keeping remaining cards expanded, and hides the block once all are rated', async ctx => {
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), firstCard = hooks(), secondCard = hooks()
  ctx.after(() => { firstCard.close(); secondCard.close(); tailHooks.close() })
  let rows: DeliveryRecord[] = [makeRow('d', 's'), makeRow('d2', 's')]
  ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      rows = rows.map(r => r.deliverableId === body.id ? { ...r, ownerScore: body.score, ownerReason: body.reason, feedback: body.feedback, scoredAt: '2026-01-03T00:00:00Z', scoredBy: 'browser-owner' } : r)
      return json({ ok: true, deliverable: rows.find(r => r.deliverableId === body.id) })
    }
    return reads(String(url), rows)
  })
  const tail = DeliveryTail(tailProps(delivery) as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  let section = child(tail, tailHooks)
  assert.equal(textOf(toggleButton(section)), '本会话交付 · 待评 2')
  assert.equal(elements(section).filter(e => e.props.row).length, 0)
  toggleButton(section).props.onClick()
  section = child(tail, tailHooks)
  assert.equal(elements(section).filter(e => e.props.row).length, 2)
  const c1 = cardOf(section, 'd')
  const v1 = child(c1, firstCard); firstCard.commit()
  buttons(presentation(v1))[4].props.onClick(); await flush(); await flush()
  section = child(tail, tailHooks)
  assert.equal(toggleButton(section).props['aria-expanded'], true, 'remaining pending deliveries stay expanded after one is rated')
  assert.equal(textOf(toggleButton(section)), '本会话交付 · 待评 1')
  assert.equal(cardOf(section, 'd'), undefined, 'rated delivery leaves the list immediately')
  const c2 = cardOf(section, 'd2')
  assert.ok(c2, 'remaining unrated delivery card stays rendered')
  const v2 = child(c2, secondCard); secondCard.commit()
  buttons(presentation(v2))[3].props.onClick(); await flush(); await flush()
  assert.equal(child(tail, tailHooks), null, 'entire block disappears once all pending deliveries are rated')
})

test('already-rated deliveries render nothing even with conflicts, while reworked deliveries (scoredAt < window.end) count as pending and can be re-rated', async ctx => {
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), cardHooks = hooks(), redHooks = hooks()
  ctx.after(() => { cardHooks.close(); tailHooks.close(); redHooks.close() })
  let rows: DeliveryRecord[] = [
    { ...makeRow('d', 's'), ownerScore: 4 as const, ownerReason: 'first pass', scoredAt: '2026-01-02T00:00:00Z', scoredBy: 'browser-owner' },
  ]
  const conflicts = [{ deliverableId: 'c1', code: 'declaration-conflict' }]
  const posts: any[] = []
  ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)); posts.push(body)
      rows = [{ ...rows[0]!, ownerScore: body.score, ownerReason: body.reason, feedback: body.feedback, scoredAt: '2026-01-05T00:00:00Z', scoredBy: 'browser-owner' }]
      return json({ ok: true, deliverable: rows[0] })
    }
    return reads(String(url), rows, 200, conflicts)
  })
  const red = { type: DeliveryRedBadge, props: { sessionId: 's', delivery, t } }
  child(red, redHooks); redHooks.commit()
  const tail = DeliveryTail(tailProps(delivery) as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  assert.equal(child(tail, tailHooks), null, 'zero pending renders nothing even when conflicts exist')
  assert.equal(textOf(child(red, redHooks)), '54')
  // Rework extends window.end past scoredAt -> row re-enters pending state.
  rows = [{ ...rows[0]!, rework: 1, window: { start: '2026-01-01T00:00:00Z', end: '2026-01-04T00:00:00Z' } }]
  bus.deliveryConfirmed(''); await flush(); await flush()
  let section = child(tail, tailHooks)
  assert.ok(section)
  assert.equal(toggleButton(section).props['aria-expanded'], false)
  assert.equal(textOf(toggleButton(section)), '本会话交付 · 待评 1')
  toggleButton(section).props.onClick()
  section = child(tail, tailHooks)
  const card = cardOf(section, 'd')
  const view = child(card, cardHooks); cardHooks.commit()
  const form = presentation(view)
  assert.ok(textOf(form).includes('已评 4/5'))
  assert.equal(buttons(form).length, 5, 'reworked pending row opens directly editable')
  assert.equal(buttons(form)[3].props['aria-pressed'], true)
  buttons(form)[1].props.onClick(); await flush(); await flush()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].score, 2)
  assert.equal(posts[0].reason, 'first pass')
  assert.equal(child(tail, tailHooks), null, 'after re-rating, reworked row disappears from chat')
  assert.equal(textOf(child(red, redHooks)), '27', 'red replay: 50 - 5 (rework) - 18 (score 2) = 27')
})

test('a delivery rated earlier in the same apply instance can be re-rated after rework without reusing the cached save handle', async ctx => {
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), firstCard = hooks(), secondCard = hooks()
  ctx.after(() => { firstCard.close(); secondCard.close(); tailHooks.close() })
  let rows: DeliveryRecord[] = [makeRow('d', 's')]
  const posts: any[] = []
  ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)); posts.push(body)
      const scoredAt = posts.length === 1 ? '2026-01-03T00:00:00Z' : '2026-01-06T00:00:00Z'
      rows = [{ ...rows[0]!, ownerScore: body.score, ownerReason: body.reason, feedback: body.feedback, scoredAt, scoredBy: 'browser-owner' }]
      return json({ ok: true, deliverable: rows[0] })
    }
    return reads(String(url), rows)
  })
  const tail = DeliveryTail(tailProps(delivery) as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  toggleButton(child(tail, tailHooks)).props.onClick()
  const c1 = cardOf(child(tail, tailHooks), 'd')
  buttons(presentation(child(c1, firstCard)))[3].props.onClick()
  firstCard.commit(); await flush(); await flush()
  assert.equal(posts.length, 1)
  assert.equal(child(tail, tailHooks), null)
  tailHooks.commit()
  // Rework extends window.end past first scoredAt.
  rows = [{ ...rows[0]!, rework: 1, window: { start: '2026-01-01T00:00:00Z', end: '2026-01-05T00:00:00Z' } }]
  bus.deliveryConfirmed(''); await flush(); await flush()
  let section = child(tail, tailHooks)
  assert.equal(textOf(toggleButton(section)), '本会话交付 · 待评 1')
  toggleButton(section).props.onClick()
  const c2 = cardOf(child(tail, tailHooks), 'd')
  const v2 = child(c2, secondCard); secondCard.commit()
  buttons(presentation(v2))[4].props.onClick(); await flush(); await flush()
  assert.equal(posts.length, 2, 'reworked delivery sends a fresh POST instead of reusing the prior saved handle')
  assert.equal(posts[1].score, 5)
  assert.equal(child(tail, tailHooks), null)
})

test('401 and owner/delegate/auth gate failures explain the refusal without success or score notifications', async ctx => {
  for (const [status, code, key] of [[401, 'owner-proof', 'delivery.signIn'], [403, 'owner-proof', 'delivery.refused'], [403, 'owner-delegate-scope', 'delivery.delegateScope'], [503, 'owner-auth-unavailable', 'delivery.authUnavailable']] as const) {
    const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), cardHooks = hooks(); let notices = 0
    const stop = bus.subscribeDelivery('', () => { notices++ })
    ctx.after(() => { stop(); tailHooks.close(); cardHooks.close() })
    ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => init?.method === 'POST' ? json({ ok: false, code }, status) : reads(String(url), [makeRow()]))
    const tail = DeliveryTail(tailProps(delivery) as any) as any
    child(tail, tailHooks); tailHooks.commit(); await flush()
    toggleButton(child(tail, tailHooks)).props.onClick()
    const card = cardOf(child(tail, tailHooks))
    let view = child(card, cardHooks); cardHooks.commit()
    buttons(presentation(view))[4].props.onClick(); await flush()
    view = child(card, cardHooks)
    assert.equal(toggleButton(child(tail, tailHooks)).props['aria-expanded'], true, 'failed submission keeps card expanded for retry')
    assert.ok(textOf(view).includes(zh[key])); assert.equal(textOf(view).includes(zh['delivery.saved']), false)
    assert.equal(notices, 0); assert.ok(buttons(presentation(view)).every(e => e.props.disabled))
    stop(); tailHooks.close(); cardHooks.close()
  }
})

test('a lost receipt retries the same intent by readback, without posting another score', async ctx => {
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), cardHooks = hooks()
  ctx.after(() => { tailHooks.close(); cardHooks.close() })
  let rows = [makeRow()], posts = 0
  ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') { posts++; const body = JSON.parse(String(init.body)); rows = [{ ...rows[0]!, ownerScore: body.score, ownerReason: body.reason, feedback: body.feedback, scoredBy: 'browser-owner', scoredAt: '2026-01-02T00:00:00Z' }]; return new Response('{', { status: 200 }) }
    return reads(String(url), rows)
  })
  const tail = DeliveryTail(tailProps(delivery) as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  toggleButton(child(tail, tailHooks)).props.onClick()
  const card = cardOf(child(tail, tailHooks)); let view = child(card, cardHooks); cardHooks.commit()
  buttons(presentation(view))[4].props.onClick(); await flush()
  view = child(card, cardHooks)
  assert.ok(textOf(view).includes(zh['delivery.failed']))
  const retry = buttons(view).find(e => e.props.children === zh['delivery.retry']); assert.ok(retry)
  retry.props.onClick(); retry.props.onClick(); await flush(); await flush()
  assert.equal(posts, 1)
  assert.equal(child(tail, tailHooks), null, 'confirmed retry collapses and removes the rated delivery from chat')
})

test('older/open tails do not mount a list; failed reads render neither a red placeholder nor delivery cards', async ctx => {
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), redHooks = hooks()
  ctx.after(() => { tailHooks.close(); redHooks.close() })
  assert.equal(DeliveryTail({ ...tailProps(delivery), turn: { turn: 1, status: 'closed' } } as any), null)
  assert.equal(DeliveryTail({ ...tailProps(delivery), turn: { turn: 3, status: 'open' } } as any), null)
  ctx.mock.method(globalThis, 'fetch', async (url: unknown) => reads(String(url), [], 503))
  const tail = DeliveryTail(tailProps(delivery) as any) as any, red = { type: DeliveryRedBadge, props: { sessionId: 's', delivery, t } }
  child(tail, tailHooks); tailHooks.commit(); child(red, redHooks); redHooks.commit(); await flush()
  assert.equal(child(tail, tailHooks), null); assert.equal(child(red, redHooks), null)
})
