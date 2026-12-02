import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createLessonRecallLoader, loadLessonRecalls, recallReference } from '../src/client/lesson-recalls.ts'
const text = 'When a check fails, read the result first.'
const sha = createHash('sha256').update(text).digest('hex')
const template = { id: 'l', scope: 'session', session_id: 's', content: text }
const row = { seq: 11, turn: 7, session_id: 's', template_id: 'l', kind: 'delivered', content_sha256: sha }
const body = { items: [{ id: 'l', key: '验', content_sha256: sha }], log: [row, { ...row, seq: 12, session_id: 'other' }, { ...row, seq: 13, kind: 'written' }, { ...row, seq: 14, content_sha256: 'old' }] }
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })

test('recall model requires the logged session, turn and identical text digest', async t => {
  t.mock.method(globalThis, 'fetch', async (url: unknown) => json(String(url).endsWith('/templates') ? { items: [template] } : body))
  assert.deepEqual(await loadLessonRecalls('s'), [{ id: 'l', key: '验', text, turn: 7, recallSeq: 11 }])
  assert.equal(recallReference('s /', 7, 90, 11), 'session:s%20%2F;turn:7;seq:90;recall:11')
})

test('changed text or unavailable log cannot create a writable recall model', async t => {
  t.mock.method(globalThis, 'fetch', async (url: unknown) => json(String(url).endsWith('/templates') ? { items: [{ ...template, content: 'new text' }] } : body))
  assert.deepEqual(await loadLessonRecalls('s'), [])
  t.mock.method(globalThis, 'fetch', async () => json({ items: [] }))
  assert.equal(await loadLessonRecalls('s'), null)
})

test('same-commit mounts share reads but the next completed turn reads fresh data', async t => {
  let reads = 0
  t.mock.method(globalThis, 'fetch', async (url: unknown) => { reads++; return json(String(url).endsWith('/templates') ? { items: [template] } : body) })
  const load = createLessonRecallLoader()
  const a = load('s'), b = load('s')
  assert.equal(a, b)
  await Promise.all([a, b]); assert.equal(reads, 2)
  await load('s'); assert.equal(reads, 4)
})
