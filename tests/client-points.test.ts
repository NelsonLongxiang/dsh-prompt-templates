/** The client RSI score loader (§5.17): request shape, and how an older host or a malformed payload settles. Not a browser test. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadPoints } from '../src/client/api.ts'

type Call = { url: string; init?: RequestInit }
function stubFetch(respond: (call: Call) => Response): { calls: Call[]; restore: () => void } {
  const original = globalThis.fetch
  const calls: Call[] = []
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const call = { url: String(url), init }
    calls.push(call)
    return respond(call)
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}
function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } })
}

test('§5.17 loadPoints reads the session score from GET /lessons', async () => {
  const stub = stubFetch(() => json(200, { items: [], points: { total: 48, events: [
    { kind: 'pass', delta: 3, at: '2026-12-02T00:00:00.000Z', ref: 'PR #1', idempotencyKey: 'k1' },
    { kind: 'fail', delta: -5, at: '2026-12-02T00:01:00.000Z', ref: null, idempotencyKey: 'k2' },
  ] } }))
  try {
    assert.deepEqual(await loadPoints('s1'), { total: 48, events: [
      { kind: 'pass', delta: 3, at: '2026-12-02T00:00:00.000Z', ref: 'PR #1', idempotencyKey: 'k1' },
      { kind: 'fail', delta: -5, at: '2026-12-02T00:01:00.000Z', ref: null, idempotencyKey: 'k2' },
    ] })
    assert.equal(stub.calls[0]?.url, '/plugins/dsh-prompt-templates/lessons?session_id=s1')
  } finally { stub.restore() }
})

test('§5.17 loadPoints is null on an older host (no points), a bad status, or a malformed payload — never a made-up score', async () => {
  for (const payload of [{ items: [] }, { items: [], points: { total: 'x' } }, { items: [], points: null }]) {
    const stub = stubFetch(() => json(200, payload))
    try { assert.equal(await loadPoints('s1'), null) } finally { stub.restore() }
  }
  const failing = stubFetch(() => json(500, {}))
  try { assert.equal(await loadPoints('s1'), null) } finally { failing.restore() }
  const broken = stubFetch(() => { throw new Error('network') })
  try { assert.equal(await loadPoints('s1'), null) } finally { broken.restore() }
})

test('§5.17 loadPoints keeps real zero and rejects scores outside the range', async () => {
  for (const [total, expected] of [[0, { total: 0, events: [] }], [100, { total: 100, events: [] }], [-1, null], [101, null]] as const) {
    const stub = stubFetch(() => json(200, { points: { total, events: [] } }))
    try { assert.deepEqual(await loadPoints('s1'), expected) } finally { stub.restore() }
  }
})

test('§5.17 loadPoints drops malformed events and keeps the well-formed ones', async () => {
  const stub = stubFetch(() => json(200, { points: { total: 50, events: [
    { kind: 'mystery', delta: 1, at: 'x', idempotencyKey: 'a' },
    { kind: 'pass', delta: '3', at: 'x', idempotencyKey: 'b' },
    { kind: 'graduate', delta: 10, at: '2026-12-02T00:00:00.000Z', ref: 7, idempotencyKey: 'c' },
  ] } }))
  try {
    assert.deepEqual(await loadPoints('s1'), { total: 50, events: [{ kind: 'graduate', delta: 10, at: '2026-12-02T00:00:00.000Z', ref: null, idempotencyKey: 'c' }] })
  } finally { stub.restore() }
})