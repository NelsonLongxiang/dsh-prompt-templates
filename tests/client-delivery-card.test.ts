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
const cardOf = (view: any) => elements(view).find(e => e.props.row?.deliverableId === 'd')
const presentation = (view: any) => { const element = elements(view).find(e => e.type === DeliverableCard); return element.type(element.props) }
const buttons = (view: any) => elements(view).filter(e => e.type === 'button')
const reads = (path: string, rows: DeliveryRecord[], status = 200): Response => {
  if (path.endsWith('/teams')) return json({ teams: [{ id: '', primary: true, canvas: 'canvas/team' }] })
  if (!path.includes('/deliverables')) return json({ settings: { canvas: 'canvas/team', router: 'r', members: ['s'] } })
  return json({ ok: status === 200, deliverables: rows, conflicts: [] }, status)
}

test('one latest tail shows this member only; a rating refreshes the whole-team red score, locks, and explicit edit replaces it', async ctx => {
  ctx.mock.method(Date, 'now', () => Date.parse('2026-01-05T00:00:00Z'))
  const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), cardHooks = hooks(), redHooks = hooks()
  ctx.after(() => { cardHooks.close(); tailHooks.close(); redHooks.close() })
  let rows = [makeRow(), { ...makeRow('other', 'another-session'), ownerScore: 1 as const, scoredBy: 'browser-owner' }]
  const posts: any[] = []; let getCount = 0, release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)); posts.push(body); await hold
      rows = [{ ...rows[0]!, ownerScore: body.score, ownerReason: body.reason, feedback: body.feedback, scoredAt: '2026-01-03T00:00:00Z', scoredBy: 'browser-owner' }, rows[1]!]
      return json({ ok: true, deliverable: rows[0] })
    }
    getCount++; return reads(String(url), rows)
  })
  const red = { type: DeliveryRedBadge, props: { sessionId: 's', delivery, t } }
  child(red, redHooks); redHooks.commit()
  const tail = DeliveryTail(tailProps(delivery) as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  let section = child(tail, tailHooks), card = cardOf(section)
  assert.equal(elements(section).filter(e => e.props.row).length, 1)
  assert.equal(textOf(child(red, redHooks)), '27', 'the other member contributes −25 and this mature delivery defaults to +2')
  assert.equal(getCount, 3, 'the two initial readers share the scheduled snapshot')
  let view = child(card, cardHooks); cardHooks.commit()
  assert.match(textOf(view), /系统默认通过 [+]2/)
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
  card = cardOf(child(tail, tailHooks)); form = presentation(child(card, cardHooks))
  assert.ok(textOf(form).includes('已评 4/5')); assert.deepEqual(buttons(form).map(e => e.props.children), ['修改评分'])
  assert.equal(textOf(child(red, redHooks)), '29')
  assert.doesNotMatch(textOf(child(card, cardHooks)), /系统默认通过/)
  original[0].props.onClick(); await flush(); assert.equal(posts.length, 1, 'an old handler cannot submit the saved card again')
  buttons(form)[0].props.onClick(); form = presentation(child(card, cardHooks))
  assert.equal(buttons(form)[3].props['aria-pressed'], true)
  buttons(form)[1].props.onClick(); await flush(); await flush()
  card = cardOf(child(tail, tailHooks)); form = presentation(child(card, cardHooks))
  assert.ok(textOf(form).includes('已评 2/5')); assert.equal(posts.length, 2)
  assert.equal(textOf(child(red, redHooks)), '7', 'the current rating replaces the old rating instead of adding a second contribution')
  const before = getCount; bus.deliveryConfirmed('another-team'); bus.confirmed('s'); await flush(); assert.equal(getCount, before)
  tailHooks.close(); redHooks.close(); bus.deliveryConfirmed(''); await flush(); assert.equal(getCount, before)
})

test('401 and owner/delegate/auth gate failures explain the refusal without success or score notifications', async ctx => {
  for (const [status, code, key] of [[401, 'owner-proof', 'delivery.signIn'], [403, 'owner-proof', 'delivery.refused'], [403, 'owner-delegate-scope', 'delivery.delegateScope'], [503, 'owner-auth-unavailable', 'delivery.authUnavailable']] as const) {
    const bus = new RsiRefresh(), delivery = createDeliveryFace(bus), tailHooks = hooks(), cardHooks = hooks(); let notices = 0
    const stop = bus.subscribeDelivery('', () => { notices++ })
    ctx.after(() => { stop(); tailHooks.close(); cardHooks.close() })
    ctx.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => init?.method === 'POST' ? json({ ok: false, code }, status) : reads(String(url), [makeRow()]))
    const tail = DeliveryTail(tailProps(delivery) as any) as any
    child(tail, tailHooks); tailHooks.commit(); await flush()
    const card = cardOf(child(tail, tailHooks))
    let view = child(card, cardHooks); cardHooks.commit()
    buttons(presentation(view))[4].props.onClick(); await flush()
    view = child(card, cardHooks)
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
  const card = cardOf(child(tail, tailHooks)); let view = child(card, cardHooks); cardHooks.commit()
  buttons(presentation(view))[4].props.onClick(); await flush()
  view = child(card, cardHooks)
  assert.ok(textOf(view).includes(zh['delivery.failed']))
  const retry = buttons(view).find(e => e.props.children === zh['delivery.retry']); assert.ok(retry)
  retry.props.onClick(); retry.props.onClick(); await flush(); await flush()
  view = child(cardOf(child(tail, tailHooks)), cardHooks)
  assert.equal(posts, 1); assert.ok(textOf(view).includes(zh['delivery.saved'])); assert.ok(textOf(presentation(view)).includes('已评 5/5'))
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
