import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DELIVERY_EXPERIENCE_WINDOW, loadDeliverySnapshot, loadTeamDeliveries, scoreDelivery, createDeliveryLoader } from '../src/client/delivery-api.ts'
import { DeliveryOperations, sendDeliveryScore } from '../src/client/delivery-action.ts'
import { deliveryExperience, type DeliveryRecord, type DeliveryRequest, type DeliveryResult } from '../src/client/delivery-experience.ts'
const base = '/__dsh_a2a/superagent'
const row: DeliveryRecord = { deliverableId: 'd', ticketIds: ['d'], memberSession: 's', team: 'canvas/team', at: '2026-01-01T00:00:00Z', window: { start: '2026-01-01T00:00:00Z', end: '2026-01-01T00:01:00Z' }, result: 'Synthetic delivery', to: 'Owner', rework: 0 }
const request: DeliveryRequest = { teamId: '', id: 'd', score: 4, reason: 'Synthetic reason', feedback: 'Synthetic feedback' }
const scored = (body: DeliveryRequest): DeliveryRecord => ({ ...row, ownerScore: body.score, ownerReason: body.reason ?? '', feedback: body.feedback ?? '', scoredAt: '2026-01-02T00:00:00Z', scoredBy: 'browser-owner' })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const ledger = (rows: readonly DeliveryRecord[] = []) => ({ ok: true, deliverables: rows, conflicts: [] })

test('confirmed primary empty id is valid; a successful empty ledger is 50 and shared mounts coalesce', async t => {
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    const path = String(url); calls.push(path)
    if (path.endsWith('/teams')) return json({ teams: [{ id: '', primary: true, canvas: 'canvas/team' }] })
    if (path === base + '/members?teamId=') return json({ teamId: '', canvas: 'canvas/team', router: 'router', members: [{ sessionId: 'router', role: 'router' }, { sessionId: 's', role: 'member' }] })
    assert.equal(path, base + '/deliverables?teamId='); return json(ledger())
  })
  const load = createDeliveryLoader(), a = load('s'), b = load('s')
  assert.equal(a, b)
  assert.equal((await a)?.total, 50); assert.equal((await b)?.teamId, ''); assert.equal(calls.length, 3)
})
test('a host without the light member read falls back to the whole team state', async t => {
  for (const light of [json({ ok: false }, 404), new Response('<!doctype html>', { status: 200 }), json({ settings: {} })]) {
    const calls: string[] = []
    t.mock.method(globalThis, 'fetch', async (url: unknown) => {
      const path = String(url); calls.push(path.slice(base.length))
      if (path.endsWith('/teams')) return json({ teams: [{ id: '', canvas: 'canvas/team' }] })
      if (path.includes('/members')) return light.clone()
      if (path === base + '?teamId=') return json({ settings: { canvas: 'canvas/team', router: 'router', members: ['s'] } })
      return json(ledger())
    })
    assert.equal((await loadDeliverySnapshot('s'))?.total, 50)
    assert.deepEqual(calls, ['/teams', '/members?teamId=', '?teamId=', '/deliverables?teamId='])
  }
})
test('the light read never counts a remote member row or a roster for another canvas', async t => {
  let canvas = 'canvas/team', remote = true
  const calls: string[] = []
  // The loader swallows errors into null, so a ledger read must be recorded here and asserted outside the mock.
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    const path = String(url); calls.push(path.slice(base.length))
    if (path.endsWith('/teams')) return json({ teams: [{ id: '', canvas: 'canvas/team' }] })
    if (path.includes('/deliverables')) return json(ledger())
    return json({ teamId: '', canvas, router: null, members: [{ sessionId: 's', role: 'member', ...(remote ? { remote } : {}) }] })
  })
  assert.equal(await loadDeliverySnapshot('s'), null)
  canvas = 'canvas/other'; remote = false
  assert.equal(await loadDeliverySnapshot('s'), null)
  assert.deepEqual(calls, ['/teams', '/members?teamId=', '/teams', '/members?teamId='])
})
test('the router counts as a member on both reads and the team id is encoded', async t => {
  for (const light of [true, false]) {
    const calls: string[] = []
    t.mock.method(globalThis, 'fetch', async (url: unknown) => {
      const path = String(url); calls.push(path.slice(base.length))
      if (path.endsWith('/teams')) return json({ teams: [{ id: 'a&b', canvas: 'canvas/team' }] })
      if (path.includes('/deliverables')) return json(ledger())
      if (path.includes('/members')) return light ? json({ canvas: 'canvas/team', router: 's', members: [] }) : json({}, 404)
      return json({ settings: { canvas: 'canvas/team', router: 's', members: [] } })
    })
    assert.equal((await loadDeliverySnapshot('s'))?.teamId, 'a&b')
    assert.deepEqual(calls, ['/teams', '/members?teamId=a%26b', ...(light ? [] : ['?teamId=a%26b']), '/deliverables?teamId=a%26b'])
  }
})
test('unknown, remote-only or ambiguous membership never falls back to the primary team', async t => {
  let mode = 'unknown', deliveries = 0
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    const path = String(url)
    if (path.endsWith('/teams')) return json({ teams: mode === 'remote' ? [{ id: 'remote:x', remote: true }] : [{ id: '', canvas: 'a' }, ...(mode === 'ambiguous' ? [{ id: '1234abcd', canvas: 'b' }] : [])] })
    if (path.includes('/deliverables')) { deliveries++; return json(ledger()) }
    return json({ settings: { canvas: path.endsWith('1234abcd') ? 'b' : 'a', router: 'r', members: mode === 'ambiguous' ? ['s'] : [] } })
  })
  for (mode of ['unknown', 'remote', 'ambiguous']) assert.equal(await loadDeliverySnapshot('s'), null)
  assert.equal(deliveries, 0)
})
test('404, 503, network errors and unreadable or incomplete ledgers never become a default score', async t => {
  for (const failure of [404, 503, 'network', '{', '{}', JSON.stringify({ ok: true, deliverables: [row, row], conflicts: [] })]) {
    t.mock.method(globalThis, 'fetch', async (url: unknown) => {
      const path = String(url)
      if (path.endsWith('/teams')) return json({ teams: [{ id: '', canvas: 'canvas/team' }] })
      if (!path.includes('/deliverables')) return json({ settings: { canvas: 'canvas/team', router: 's', members: [] } })
      if (failure === 'network') throw new Error('offline')
      return typeof failure === 'number' ? json({}, failure) : new Response(failure, { status: 200 })
    })
    assert.equal(await loadDeliverySnapshot('s'), null)
  }
})
test('POST sends only the route fields and validates duplicate receipts; 200 business failure stays failure', async t => {
  const bodies: Record<string, unknown>[] = []
  let denied = false, legacy = false
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(String(url), base + '/deliverables'); assert.equal(init?.method, 'POST')
    const body = JSON.parse(String(init.body)); bodies.push(body)
    return denied ? json({ ok: false, code: 'storage', error: 'unconfirmed' }) : json({ ok: true, duplicate: true, deliverable: { ...scored(body), ...(legacy ? { scoredBy: undefined } : {}) } })
  })
  const result = await scoreDelivery(request)
  assert.equal(result.ok && result.duplicate, true)
  assert.deepEqual(bodies[0], request); assert.equal('key' in bodies[0]!, false); assert.equal('ref' in bodies[0]!, false)
  legacy = true
  const old = await scoreDelivery(request)
  assert.equal(old.ok && old.duplicate, true, 'a duplicate of an existing unattributed score is still a successful receipt')
  if (old.ok) assert.equal(deliveryExperience([old.row]), 50, 'successful duplicate does not invent score attribution')
  denied = true; assert.equal((await scoreDelivery(request)).ok, false)
})
test('gate failures preserve status/code and never claim success', async t => {
  for (const [status, code] of [[401, 'owner-proof'], [403, 'owner-proof'], [403, 'owner-delegate-scope'], [503, 'owner-auth-unavailable']] as const) {
    t.mock.method(globalThis, 'fetch', async () => json({ ok: false, code }, status))
    const result = await scoreDelivery(request)
    assert.equal(result.ok, false)
    if (!result.ok) { assert.equal(result.status, status); assert.equal(result.code, code) }
  }
})
test('retry reads back an identical committed result without another POST and refuses known concurrent changes', async t => {
  let current = scored(request), posts = 0
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') { posts++; return json({ ok: true, deliverable: current }) }
    return json(ledger([current]))
  })
  const same = await sendDeliveryScore(request, row, true)
  assert.equal(same.ok && same.duplicate, true); assert.equal(posts, 0)
  current = { ...current, ownerScore: 1, ownerReason: 'A different owner update' }
  const changed = await sendDeliveryScore(request, row, true)
  assert.equal(changed.ok, false); if (!changed.ok) assert.equal(changed.code, 'changed')
  assert.equal(posts, 0)
})
test('operations survive tail remounts, freeze failed requests, lock saved cards and allow explicit editing', async () => {
  let release!: (result: DeliveryResult) => void, writes = 0, notices = 0
  const ops = new DeliveryOperations(() => { notices++ }, async () => { writes++; return new Promise(resolve => { release = resolve }) })
  const first = ops.submit(request, row, false)
  assert.equal(ops.submit({ ...request, score: 1 }, row, false), first)
  assert.equal(ops.resume('', 'd'), first)
  await Promise.resolve(); assert.equal(writes, 1)
  release({ ok: false, code: 'unconfirmed', message: 'lost' }); await first.job
  assert.equal(ops.submit({ ...request, score: 1 }, row, true), first)
  const retry = ops.retry('', 'd')!; assert.deepEqual(retry.request, request); assert.equal(ops.retry('', 'd'), retry)
  await Promise.resolve(); release({ ok: true, row: scored(request), duplicate: true }); await retry.job
  assert.equal(notices, 1); assert.equal(ops.submit(request, row, false), retry)
  const edit = ops.submit({ ...request, score: 2 }, scored(request), true)
  await Promise.resolve(); release({ ok: true, row: scored({ ...request, score: 2 }), duplicate: false }); await edit.job
  assert.equal(writes, 3); assert.equal(notices, 2)
})

const timedRow = (id: string, minuteOffset: number, score: 1 | 2 | 3 | 4 | 5): DeliveryRecord => {
  const at = new Date(Date.UTC(2026, 0, 1, 0, minuteOffset, 0)).toISOString()
  return { ...row, deliverableId: id, ticketIds: [id], at, ownerScore: score, scoredBy: 'browser-owner', scoredAt: at }
}

test('#140 delivery experience drops the earliest row when 21 deliveries exist (ordered by time, weights unchanged)', async t => {
  assert.equal(DELIVERY_EXPERIENCE_WINDOW, 20)
  // Earliest row (minute 0) has score 1 (-25); next 10 have score 4 (+4 each); latest 10 have score 3 (-6 each).
  // All 21 would score 50 - 25 + 40 - 60 = 5; latest 20 scores 50 + 40 - 60 = 30.
  const ordered: DeliveryRecord[] = [
    timedRow('d00', 0, 1),
    ...Array.from({ length: 10 }, (_, i) => timedRow(`d${String(i + 1).padStart(2, '0')}`, i + 1, 4)),
    ...Array.from({ length: 10 }, (_, i) => timedRow(`d${String(i + 11).padStart(2, '0')}`, i + 11, 3)),
  ]
  assert.equal(deliveryExperience(ordered), 5)
  assert.equal(deliveryExperience(ordered.slice(1)), 30)
  // Return shuffled / reversed order from the API to ensure windowing sorts by timestamp rather than array position.
  const shuffled = [...ordered.slice(11), ordered[0]!, ...ordered.slice(1, 11)]
  t.mock.method(globalThis, 'fetch', async () => json(ledger(shuffled)))
  const snap = await loadTeamDeliveries('')
  assert.ok(snap !== null)
  assert.equal(snap.rows.length, 21, 'snapshot retains full row list for UI cards')
  assert.equal(snap.total, 30, 'earliest delivery drops out of the 20-item experience window')
})

test('#140 delivery experience with fewer than 20 deliveries matches full deliveryExperience identically', async t => {
  const nineteen: DeliveryRecord[] = [
    timedRow('e00', 0, 1),
    ...Array.from({ length: 9 }, (_, i) => timedRow(`e${String(i + 1).padStart(2, '0')}`, i + 1, 4)),
    ...Array.from({ length: 9 }, (_, i) => timedRow(`e${String(i + 10).padStart(2, '0')}`, i + 10, 3)),
  ]
  assert.equal(nineteen.length, 19)
  const reversed = [...nineteen].reverse()
  t.mock.method(globalThis, 'fetch', async () => json(ledger(reversed)))
  const snap = await loadTeamDeliveries('')
  assert.ok(snap !== null)
  assert.equal(snap.rows.length, 19)
  assert.equal(snap.total, deliveryExperience(nineteen))
})
