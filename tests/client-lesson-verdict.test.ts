import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LessonVerdictAction, RsiRefresh, type VerdictAttempt } from '../src/client/lesson-verdict.ts'
import { attachLessonVerdict } from '../src/client/api.ts'
import { TemplateStore } from '../src/store.ts'
import { attachVerdict, newLessonState, observeForLessons, writeLesson } from '../src/lessons.ts'
import { extractFeatures } from '../src/event-features.ts'
import { replayPoints } from '../src/points.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('verdict POST sends the original ref and explicit idempotency key', async t => {
  const calls: { url: string; body: unknown }[] = []
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)); calls.push({ url: String(url), body })
    return json({ id: 'l/1', ...body, duplicate: false })
  })
  assert.equal((await attachLessonVerdict('l/1', 'pass', 'session:s;turn:7;recall:11', '550e8400-e29b-41d4-a716-446655440000')).ok, true)
  assert.deepEqual(calls, [{ url: '/plugins/dsh-prompt-templates/lessons/l%2F1/verdict', body: { verdict: 'pass', ref: 'session:s;turn:7;recall:11', key: '550e8400-e29b-41d4-a716-446655440000' } }])
})

test('a successful status without a readable matching verdict remains unconfirmed', async t => {
  for (const body of ['{', '{}', '{"id":"other","verdict":"pass","ref":"r"}']) {
    t.mock.method(globalThis, 'fetch', async () => new Response(body, { status: 200 }))
    const result = await attachLessonVerdict('l', 'pass', 'r', 'key')
    assert.equal(result.ok, false)
  }
})

test('pending double clicks write once; a lost receipt retries one UUID and scores once in SQLite', async () => {
  const store = new TemplateStore(':memory:')
  try {
    const state = newLessonState()
    observeForLessons(store, state, 's', 'call1', extractFeatures('bash', { command: 'node example.js' }, { isError: true }))
    const lesson = writeLesson(store, state, 's', 'When a check fails, read its result before changing the code.', '验')
    assert.equal(lesson.ok, true)
    if (!lesson.ok) return
    const calls: VerdictAttempt[] = []
    let release!: () => void, lost = true
    const hold = new Promise<void>(resolve => { release = resolve })
    const action = new LessonVerdictAction(lesson.id, 'session:s;turn:7;recall:11', async attempt => {
      calls.push(attempt)
      await hold
      const result = attachVerdict(store, attempt.lessonId, attempt.verdict, attempt.ref, attempt.key, 'synthetic-owner')
      if (lost) { lost = false; throw new Error('receipt lost after commit') }
      return result.ok ? { ok: true, value: result } : { ok: false, error: { code: result.code, message: result.error } }
    })
    const first = action.submit('pass')
    assert.notEqual(first, null)
    assert.equal(action.submit('pass'), null)
    assert.equal(action.submit('fail'), null)
    await Promise.resolve()
    assert.equal(calls.length, 1)
    assert.match(calls[0]!.key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    release()
    assert.equal((await first)!.ok, false)
    assert.equal(replayPoints(store.lessons.pointEvents('s')).total, 53)
    assert.equal(action.submit('fail'), null, 'an unresolved action must be retried, not silently replaced')
    const retried = action.retry()
    assert.equal(action.retry(), null, 'repeated retry clicks do not create another request')
    assert.equal((await retried)!.ok, true)
    assert.deepEqual(calls[1], calls[0])
    assert.equal(replayPoints(store.lessons.pointEvents('s')).total, 53)
    assert.equal(store.lessons.log('s').filter(row => row.kind === 'round-verdict').length, 1)
    assert.equal((await action.submit('fail'))!.ok, true)
    assert.notEqual(calls[2]!.key, calls[0]!.key, 'a later deliberate verdict gets a new UUID')
    assert.equal(replayPoints(store.lessons.pointEvents('s')).total, 48)
  } finally { store.close() }
})

test('score refresh is owned by the client instance and subscriptions are disposed', () => {
  const bus = new RsiRefresh(), other = new RsiRefresh(), seen: string[] = []
  const stop = bus.subscribe(id => seen.push(id))
  other.confirmed('other')
  bus.confirmed('s')
  stop(); bus.confirmed('s')
  assert.deepEqual(seen, ['s'])
})
