/** Driven React props/effects; no browser or live host. CSS uses the existing client test loader. */
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import { RsiRefresh } from '../src/client/lesson-verdict.ts'
import { zh } from '../src/client/locales.ts'
register('./dsh-contract-loader.mjs', import.meta.url)
const { LessonRecallTail } = await import('../src/client/LessonRecallCard.tsx')
const { RsiRight } = await import('../src/client/RsiBadge.tsx')

// The repository's node client specs drive hooks directly, rather than importing a second UI runtime.
function hooks() {
  const dispatcher = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher
  const slots: any[] = []; let cursor = 0; const waiting: Array<() => void> = []
  const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  const use = {
    useState(initial: any) { const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slots[i].value, (v: any) => { slots[i].value = typeof v === 'function' ? v(slots[i].value) : v }] },
    useRef(initial: any) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useMemo(fn: () => unknown, deps: unknown[]) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { value: fn(), deps }; return slots[i].value },
    useEffect(fn: () => any, deps: unknown[]) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) { const prior = slots[i]; slots[i] = { deps, cleanup: prior?.cleanup }; waiting.push(() => { prior?.cleanup?.(); slots[i].cleanup = fn() }) } },
  }
  return {
    render(fn: () => any) { cursor = 0; const before = dispatcher.current; dispatcher.current = use; try { return fn() } finally { dispatcher.current = before } },
    commit() { for (const run of waiting.splice(0)) run() },
    close() { for (const slot of slots) slot?.cleanup?.() },
  }
}
function elements(value: any): any[] { if (Array.isArray(value)) return value.flatMap(elements); if (!React.isValidElement(value)) return []; const e = value as any; return [e, ...elements(e.props.children)] }
function textOf(value: any): string { if (Array.isArray(value)) return value.map(textOf).join(''); if (React.isValidElement(value)) return textOf((value as any).props.children); return value == null || typeof value === 'boolean' ? '' : String(value) }
function child(element: any, h: ReturnType<typeof hooks>) { return h.render(() => element.type(element.props)) }
const flush = async () => { await new Promise(resolve => setImmediate(resolve)) }
const t = (key: keyof typeof zh) => zh[key]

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
    reads++; return new Response(JSON.stringify({ points: { total: score, events: [] } }), { status: 200 })
  })
  const face = { sessionId: 's', t, subscribeScore: (id: string, reload: () => void) => bus.subscribe(changed => { if (changed === id) reload() }) }
  const badge = RsiRight(face as any) as any
  const outer = child(badge, badgeHooks)
  outer.ref.current = { closest: () => ({ clientWidth: 900 }) }; badgeHooks.commit()
  const scoreElement = child(badge, badgeHooks).props.children
  child(scoreElement, scoreHooks); scoreHooks.commit(); await flush()
  assert.ok(textOf(child(scoreElement, scoreHooks)).includes('RSI 50'))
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
  buttons[0].props.onClick(); buttons[1].props.onClick()
  await Promise.resolve(); assert.equal(posts, 1); assert.equal(reads, 1)
  view = child(card, cardHooks)
  assert.ok(elements(view).filter(e => e.type === 'button').every(e => e.props.disabled))
  release(); await flush(); await flush()
  assert.equal(posts, 1); assert.equal(reads, 2, 'confirmation invalidates the same visible session without a session switch')
  assert.ok(textOf(child(scoreElement, scoreHooks)).includes('RSI 53'))
  cardHooks.close(); scoreHooks.close(); bus.confirmed('s'); await flush(); assert.equal(reads, 2)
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
