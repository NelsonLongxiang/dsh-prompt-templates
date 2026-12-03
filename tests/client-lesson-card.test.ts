/** Driven React props/effects; no browser or live host. CSS uses the existing client test loader. */
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import { RsiRefresh } from '../src/client/lesson-verdict.ts'
import { recallReference } from '../src/client/lesson-recalls.ts'
import { zh } from '../src/client/locales.ts'
register('./dsh-contract-loader.mjs', import.meta.url)
const { LessonRecallTail } = await import('../src/client/LessonRecallCard.tsx')
const { RsiLeft, RsiRight, RsiDock } = await import('../src/client/RsiBadge.tsx')

import { hooks, elements, textOf, child, flush } from './client-hook-driver.mjs'
import { createDeliveryFace } from '../src/client/delivery-client.ts'
const t = (key: keyof typeof zh) => zh[key]

test('the visible composer selects red/blue orbs or one compact pair without duplicate seats', () => {
  const oldObserver = globalThis.ResizeObserver
  const widths = { clientWidth: 900 }
  const callbacks: (() => void)[] = []
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) { callbacks.push(callback) }
    observe() {} disconnect() {}
  } as any
  const face = { sessionId: 's', t, delivery: createDeliveryFace(new RsiRefresh()), subscribeScore: () => () => {} }
  const seats = [RsiLeft, RsiRight, RsiDock].map(component => ({ element: component(face as any), driver: hooks() }))
  const view = () => seats.map(({ element, driver }) => child(element, driver))
  const visible = () => view().map(el => el.props.hidden ? [] : el.props.children.props.children.filter(Boolean).map((e: any) => e.props.orb))
  try {
    assert.deepEqual(visible(), [[], [false, false], []], 'unknown width uses compact right only')
    view().forEach(el => { el.ref.current = { closest: () => widths } })
    seats.forEach(({ driver }) => driver.commit())
    assert.deepEqual(visible(), [[true], [true], []], 'wide composer uses red left and blue right')
    widths.clientWidth = 719; callbacks.forEach(measure => measure())
    assert.deepEqual(visible(), [[], [], [false, false]], 'narrow composer uses compact dock only')
    widths.clientWidth = 0; callbacks.forEach(measure => measure())
    assert.deepEqual(visible(), [[], [], []], 'hidden composer has no score seats')
  } finally {
    seats.forEach(({ driver }) => driver.close())
    globalThis.ResizeObserver = oldObserver
  }
})

test('actual card handlers suppress a pending second click and refresh the visible blue score after confirmation', async test => {
  const bus = new RsiRefresh(), cardHooks = hooks(), tailHooks = hooks(), badgeHooks = hooks(), scoreHooks = hooks()
  test.after(() => { cardHooks.close(); tailHooks.close(); badgeHooks.close(); scoreHooks.close() })
  const oldObserver = globalThis.ResizeObserver
  globalThis.ResizeObserver = class { observe() {} disconnect() {} } as any
  test.after(() => { globalThis.ResizeObserver = oldObserver })
  let score = 50, posts = 0, reads = 0, release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  test.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') { posts++; const b = JSON.parse(String(init.body)); await hold; score = 53; return new Response(JSON.stringify({ id: 'l', ...b }), { status: 200 }) }
    reads++; return new Response(JSON.stringify({ points: { total: score, events: [] }, recallResults: [{ recallSeq: 11, turn: 10, result: 'pass' }] }), { status: 200 })
  })
  const face = { sessionId: 's', t, delivery: createDeliveryFace(bus), subscribeScore: (id: string, reload: () => void) => bus.subscribe(changed => { if (changed === id) reload() }) }
  const badge = RsiRight(face as any) as any
  const outer = child(badge, badgeHooks)
  outer.ref.current = { closest: () => ({ clientWidth: 900 }) }; badgeHooks.commit()
  const scoreElement = child(badge, badgeHooks).props.children.props.children[1]
  const orbHooks = hooks(); test.after(() => orbHooks.close())
  const scoreView = () => child(child(scoreElement, scoreHooks), orbHooks)
  child(scoreElement, scoreHooks); scoreHooks.commit(); await flush()
  assert.equal(scoreView().props['aria-label'], '本会话 RSI 分 50'); orbHooks.commit()
  const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 7, status: 'closed' }, seq: 90, t,
    loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read the result first.', turn: 7, recallSeq: 11 }, { id: 'other-turn', key: '找', text: 'A different turn.', turn: 8, recallSeq: 12 }],
    verdictConfirmed: (id: string) => bus.confirmed(id),
  } as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  const cards = child(tail, tailHooks).props.children
  assert.equal(cards.length, 1, 'the tail does not rate another completed turn')
  const card = cards[0]
  let view = child(card, cardHooks); cardHooks.commit()
  let buttons = elements(view).filter(e => e.type === 'button')
  assert.deepEqual(buttons.map(b => b.props.children), ['判为正确 +3', '判为错误 −5'])
  assert.match(textOf(view), /系统判：做对 [+]1.*第 10 轮同类操作成功/)
  buttons[0].props.onClick(); buttons[1].props.onClick()
  await Promise.resolve(); assert.equal(posts, 1); assert.equal(reads, 2, 'the badge score read plus the tail reading point events to restore judged cards (S3b)')
  view = child(card, cardHooks)
  assert.ok(elements(view).filter(e => e.type === 'button').every(e => e.props.disabled))
  release(); await flush(); await flush()
  assert.equal(posts, 1); assert.equal(reads, 3, 'confirmation invalidates the same visible session without a session switch (the first two reads are the badge and the S3b restore)')
  assert.equal(scoreView().props['aria-label'], '本会话 RSI 分 53'); orbHooks.commit()
  assert.ok(textOf(scoreView()).includes('+3'), 'the orb animates the confirmed read-back delta')
  cardHooks.close(); scoreHooks.close(); bus.confirmed('s'); await flush(); assert.equal(reads, 3)
})

test('S3b: after a page refresh a card whose reference already has a verdict comes back locked, and a click does not score again', async test => {
  const cardHooks = hooks(), tailHooks = hooks(); test.after(() => { cardHooks.close(); tailHooks.close() })
  let posts = 0
  const reference = recallReference('s', 7, 90, 11)
  test.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') { posts++; return new Response('{}', { status: 200 }) }
    return new Response(JSON.stringify({ points: { total: 53, events: [{ kind: 'pass', delta: 3, at: '2026-12-02T00:00:00.000Z', ref: reference, idempotencyKey: 'k1' }] } }), { status: 200 })
  })
  const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 7, status: 'closed' }, seq: 90, t,
    loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read the result first.', turn: 7, recallSeq: 11 }], verdictConfirmed: () => {},
  } as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush(); await flush()
  const card = child(tail, tailHooks).props.children[0]
  const view = child(card, cardHooks); cardHooks.commit()
  const buttons = elements(view).filter(e => e.type === 'button')
  assert.equal(buttons.length, 2)
  assert.ok(buttons.every(b => b.props.disabled), 'both verdict buttons are locked for an already judged reference')
  assert.ok(textOf(view).includes('判决已保存'), 'the card shows the saved state rather than a fresh choice')
  buttons[0].props.onClick(); buttons[1].props.onClick(); await flush()
  assert.equal(posts, 0, 'a locked card never posts, so the same recall cannot be scored twice')
})

test('S3b: a card whose reference has no verdict yet stays clickable', async test => {
  const cardHooks = hooks(), tailHooks = hooks(); test.after(() => { cardHooks.close(); tailHooks.close() })
  let posts = 0
  test.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') { posts++; const b = JSON.parse(String(init.body)); return new Response(JSON.stringify({ id: 'l', ...b }), { status: 200 }) }
    return new Response(JSON.stringify({ points: { total: 53, events: [{ kind: 'pass', delta: 3, at: '2026-12-02T00:00:00.000Z', ref: recallReference('s', 7, 90, 99), idempotencyKey: 'other' }] } }), { status: 200 })
  })
  const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 7, status: 'closed' }, seq: 90, t,
    loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read the result first.', turn: 7, recallSeq: 11 }], verdictConfirmed: () => {},
  } as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush(); await flush()
  const card = child(tail, tailHooks).props.children[0]
  let view = child(card, cardHooks); cardHooks.commit()
  const buttons = elements(view).filter(e => e.type === 'button')
  assert.ok(buttons.every(b => !b.props.disabled), 'a verdict on a different reference does not lock this card')
  buttons[0].props.onClick(); await flush(); await flush()
  assert.equal(posts, 1, 'the unjudged card still records its verdict')
})

test('S3b: when the score cannot be read the card is not locked by mistake', async test => {
  for (const respond of [() => new Response('{}', { status: 500 }), () => new Response('{', { status: 200 }), () => new Response(JSON.stringify({ points: { total: 53 } }), { status: 200 }), () => new Response(JSON.stringify({}), { status: 200 })]) {
    const cardHooks = hooks(), tailHooks = hooks(); test.after(() => { cardHooks.close(); tailHooks.close() })
    let posts = 0
    test.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
      if (init?.method === 'POST') { posts++; const b = JSON.parse(String(init.body)); return new Response(JSON.stringify({ id: 'l', ...b }), { status: 200 }) }
      return respond()
    })
    const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 7, status: 'closed' }, seq: 90, t,
      loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read the result first.', turn: 7, recallSeq: 11 }], verdictConfirmed: () => {},
    } as any) as any
    child(tail, tailHooks); tailHooks.commit(); await flush(); await flush()
    const card = child(tail, tailHooks).props.children[0]
    const view = child(card, cardHooks); cardHooks.commit()
    const buttons = elements(view).filter(e => e.type === 'button')
    assert.ok(buttons.every(b => !b.props.disabled), 'a failed or malformed read leaves the card clickable')
    buttons[1].props.onClick(); await flush(); await flush()
    assert.equal(posts, 1, 'the owner can still judge when the score was unreadable')
  }
})

test('a failed card keeps its original body for explicit retry and does not refresh scores early', async test => {
  const cardHooks = hooks(), tailHooks = hooks(); test.after(() => { cardHooks.close(); tailHooks.close() })
  const bodies: unknown[] = []; let confirmed = 0
  test.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)); bodies.push(body)
    return bodies.length === 1 ? new Response('{', { status: 200 }) : new Response(JSON.stringify({ id: 'l', ...body }), { status: 200 })
  })
  const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 8, status: 'closed' }, seq: 91, t,
    loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read first.', turn: 8, recallSeq: 12 }], verdictConfirmed: () => { confirmed++ },
  } as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  const card = child(tail, tailHooks).props.children[0]
  let view = child(card, cardHooks); cardHooks.commit()
  elements(view).find(e => e.type === 'button').props.onClick(); await flush()
  view = child(card, cardHooks)
  assert.equal(confirmed, 0)
  assert.ok(elements(view).some(e => e.props.role === 'alert'))
  const retry = elements(view).find(e => e.type === 'button' && e.props.children === '重试本次判决')
  assert.ok(retry); retry.props.onClick(); retry.props.onClick(); await flush()
  assert.equal(bodies.length, 2); assert.deepEqual(bodies[0], bodies[1]); assert.equal(confirmed, 1)
})

test('a saved verdict cannot be scored again from the same card', async test => {
  const cardHooks = hooks(), tailHooks = hooks(); test.after(() => { cardHooks.close(); tailHooks.close() })
  let posts = 0
  test.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method !== 'POST') return new Response(JSON.stringify({ points: { total: 50, events: [] } }), { status: 200 })
    posts++; return new Response(JSON.stringify({ id: 'l', ...JSON.parse(String(init?.body)) }), { status: 200 })
  })
  const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 9, status: 'closed' }, seq: 92, t,
    loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read first.', turn: 9, recallSeq: 13 }], verdictConfirmed: () => {},
  } as any) as any
  child(tail, tailHooks); tailHooks.commit(); await flush()
  const card = child(tail, tailHooks).props.children[0]
  let view = child(card, cardHooks); cardHooks.commit()
  elements(view).find(e => e.type === 'button').props.onClick(); await flush()
  view = child(card, cardHooks)
  assert.ok(textOf(view).includes(zh['recall.saved']))
  const buttons = elements(view).filter(e => e.type === 'button')
  assert.equal(buttons.length, 2)
  assert.ok(buttons.every(b => b.props.disabled), 'a stray click on a saved card must not score a second verdict')
  buttons[0].props.onClick(); await flush()
  assert.equal(posts, 1)
})

test('a refused verdict says who may do it, and an auth outage says it is unavailable', async test => {
  for (const [code, text] of [['owner-proof', zh['recall.refused']], ['owner-auth-unavailable', zh['recall.authUnavailable']], ['http:500', zh['recall.failed']]] as const) {
    const cardHooks = hooks(), tailHooks = hooks()
    test.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: { code, message: 'x' } }), { status: code === 'owner-proof' ? 403 : 503 }))
    const tail = LessonRecallTail({ sessionId: 's', turn: { turn: 10, status: 'closed' }, seq: 93, t,
      loadRecalls: async () => [{ id: 'l', key: '验', text: 'Read first.', turn: 10, recallSeq: 14 }], verdictConfirmed: () => { throw new Error('a refusal must not refresh the score') },
    } as any) as any
    child(tail, tailHooks); tailHooks.commit(); await flush()
    const card = child(tail, tailHooks).props.children[0]
    let view = child(card, cardHooks); cardHooks.commit()
    elements(view).find(e => e.type === 'button').props.onClick(); await flush()
    view = child(card, cardHooks)
    const alert = elements(view).find(e => e.props.role === 'alert')
    assert.ok(alert, code); assert.equal(textOf(alert), text, code)
    cardHooks.close(); tailHooks.close()
  }
})
