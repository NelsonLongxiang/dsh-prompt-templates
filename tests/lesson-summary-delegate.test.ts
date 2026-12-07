/**
 * #95 / a2a-net#951 S6: minimal read-only per-seat lesson summary projection,
 * upstream owner-delegate verification seam, HTTP route `/lessons/summary`,
 * and in-process `ctx.promptTemplates.lessonSummary`.
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { rmSync } from 'node:fs'
import http from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import * as host from '../src/index.ts'
import {
  LESSON_SUMMARY_RECENT_DEFAULT,
  LESSON_SUMMARY_RECENT_MAX,
  lessonSummaryOf,
  newLessonState,
  proposeLessonType,
  decideLessonType,
  writeLesson,
  type LessonSummaryRecentItem,
} from '../src/lessons.ts'
import {
  OWNER_DELEGATE_HEADER,
  hasOwnerDelegateHeader,
  ownerDelegateProof,
  type OwnerDelegateCheckContext,
  type OwnerDelegateProof,
  type OwnerDelegateVerifier,
} from '../src/owner-proof.ts'
import { TemplateStore } from '../src/store.ts'
import { createTestDirectory } from './temp-dir.mjs'

interface RegisteredRoute {
  kind: string
  path: string
  handler: (req: EventEmitter & { method: string; url: string; headers: Record<string, string | string[] | undefined> }, res: MockResponse) => void
}

interface MockResponse {
  writeHead(code: number, headers: Record<string, string>): MockResponse
  end(payload?: string): void
}

interface JsonResponse {
  status: number
  headers: Record<string, string>
  body: any
}

async function send(
  handler: RegisteredRoute['handler'],
  method: string,
  url: string,
  headers: Record<string, string | string[] | undefined> = {},
  body?: unknown,
): Promise<JsonResponse> {
  const req = new EventEmitter() as EventEmitter & {
    method: string
    url: string
    headers: Record<string, string | string[] | undefined>
  }
  req.method = method
  req.url = url
  req.headers = headers
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no response for ${method} ${url}`)), 2000)
    const res: MockResponse & { status: number; headers: Record<string, string> } = {
      status: 0,
      headers: {},
      writeHead(code, h) {
        this.status = code
        this.headers = h
        return this
      },
      end(payload) {
        clearTimeout(timer)
        try {
          resolve({ status: this.status, headers: this.headers, body: payload ? JSON.parse(payload) : null })
        } catch (error) {
          reject(error)
        }
      },
    }
    handler(req, res)
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
    req.emit('end')
  })
}

async function mountHost(t: test.TestContext, opts: {
  connection?: unknown
  ownerDelegate?: unknown
} = {}) {
  const dir = createTestDirectory('lesson-summary-delegate-')
  const dbPath = join(dir, 'templates.db')
  const ctx = new Context()
  let registered: RegisteredRoute | undefined
  const webServer = {
    register(route: RegisteredRoute) {
      registered = route
      return () => {}
    },
  }
  ;(ctx as unknown as { provide(name: string, value: unknown): void }).provide('webServer', webServer)
  if (opts.connection !== undefined) {
    ;(ctx as unknown as { provide(name: string, value: unknown): void }).provide('connection', opts.connection)
  }
  if (opts.ownerDelegate !== undefined) {
    ;(ctx as unknown as { provide(name: string, value: unknown): void }).provide('a2aOwnerDelegate', opts.ownerDelegate)
  }
  host.apply(ctx, { dbPath })
  assert.ok(registered !== undefined, 'plugin should register its prefix route')
  const store = new TemplateStore(dbPath)
  // Two handles are open on this database: the one above, and the one `host.apply` opened for the plugin (it closes
  // its own through a ctx.effect on dispose, which a bare `new Context()` never triggers). Both have to be gone
  // before the directory can be removed.
  t.after(() => store.close())
  t.after(() => ctx.fiber.dispose())
  // Windows: `t.after` runs in registration order, so the cleanup is registered AFTER both closes. Registered the
  // other way round, rmSync deletes a directory SQLite still holds and Windows refuses with EPERM (Linux allows
  // unlinking an open file, which is why only Windows went red).
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { ctx, dbPath, store, handler: registered.handler }
}

const RECENT_KEYS = ['id', 'index', 'key', 'outcome', 'type', 'updated_at', 'version']

test('#95 lessonSummaryOf counts right/wrong/untagged against current content digest, isolates seats, and leaks no text/logs/evidence', t => {
  const dir = createTestDirectory('lesson-summary-unit-')
  const store = new TemplateStore(join(dir, 'templates.db'))
  t.after(() => store.close())
  // Windows: cleanup is registered after store.close() on purpose — `t.after` runs in registration order.
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const secretBodyA = 'SECRET_LESSON_BODY_ALPHA_NEVER_EXPOSED'
  const secretEvidenceA = 'SECRET_EVIDENCE_REF_PR_999'
  const secretBodyB = 'SECRET_OTHER_SEAT_BODY_BETA'

  const state = newLessonState()
  // Seat A: one right, one wrong, one overwritten (was wrong -> now untagged), plus one non-lesson template and one global template
  const r1 = writeLesson(store, state, 'seat-a', `${secretBodyA} right`, '找', undefined, secretEvidenceA, 'right')
  assert.equal(r1.ok, true)
  const r2 = writeLesson(store, state, 'seat-a', `${secretBodyA} wrong`, '验', undefined, 'ev-wrong', 'wrong')
  assert.equal(r2.ok, true)
  const r3a = writeLesson(store, state, 'seat-a', `${secretBodyA} old-wrong`, '落', undefined, undefined, 'wrong')
  assert.equal(r3a.ok, true)
  // Overwrite 落 with new content and NO outcome: old outcome must NOT count as current outcome
  const r3b = writeLesson(store, state, 'seat-a', `${secretBodyA} rewritten-untagged`, '落')
  assert.equal(r3b.ok, true)

  // Non-lesson templates that must never appear in lesson summary
  store.create({ name: '普通模板', content: 'NOT_A_LESSON', scope: 'session', session_id: 'seat-a' })
  store.create({ name: '体会·收', content: 'GLOBAL_NOT_SEAT', scope: 'global' })
  // Another seat's lesson that must never bleed into seat-a or seat-missing
  const rb = writeLesson(store, newLessonState(), 'seat-b', secretBodyB, '收', undefined, undefined, 'right')
  assert.equal(rb.ok, true)

  // Pin deterministic timestamps including a same-second tie between 找 and 验
  store.db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run('2026-12-04 10:00:05', r1.id)
  store.db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run('2026-12-04 10:00:05', r2.id)
  store.db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run('2026-12-04 10:00:01', r3b.id)

  const summary = lessonSummaryOf(store, 'seat-a')
  assert.equal(summary.session_id, 'seat-a')
  assert.deepEqual(summary.counts, { total: 3, right: 1, wrong: 1, untagged: 1 })
  assert.equal(summary.updated_at, '2026-12-04 10:00:05')
  assert.equal(summary.recent.length, 3)

  // Same-second tie-breaker is stable key ascending, followed by older item
  const expectedTiedOrder = ['找', '验'].sort((a, b) => a.localeCompare(b))
  assert.deepEqual(summary.recent.map(r => r.key), [...expectedTiedOrder, '落'])
  assert.equal(summary.recent.find(r => r.key === '找')?.outcome, 'right')
  assert.equal(summary.recent.find(r => r.key === '验')?.outcome, 'wrong')
  assert.equal(summary.recent.find(r => r.key === '落')?.outcome, null)

  // Strict field allowlist & zero leakage of prompt text, evidence, raw logs, or seat-b data
  for (const item of summary.recent as readonly LessonSummaryRecentItem[]) {
    assert.deepEqual(Object.keys(item).sort(), RECENT_KEYS)
  }
  const serialized = JSON.stringify(summary)
  for (const forbidden of [secretBodyA, secretEvidenceA, secretBodyB, 'NOT_A_LESSON', 'GLOBAL_NOT_SEAT', 'seat-b', 'ev-wrong']) {
    assert.equal(serialized.includes(forbidden), false, `summary must not leak ${forbidden}`)
  }

  // Wrong / empty seat returns zero counts and leaks nothing
  const missing = lessonSummaryOf(store, 'seat-missing')
  assert.deepEqual(missing, {
    session_id: 'seat-missing',
    counts: { total: 0, right: 0, wrong: 0, untagged: 0 },
    updated_at: null,
    recent: [],
  })
  assert.deepEqual(lessonSummaryOf(store, '   '), {
    session_id: '   ',
    counts: { total: 0, right: 0, wrong: 0, untagged: 0 },
    updated_at: null,
    recent: [],
  })
})

test('#95 lessonSummaryOf enforces default recent cap (10), explicit limit, and hard max cap (20)', t => {
  const dir = createTestDirectory('lesson-summary-cap-')
  const store = new TemplateStore(join(dir, 'templates.db'))
  t.after(() => store.close())
  // Windows: cleanup is registered after store.close() on purpose — `t.after` runs in registration order.
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const state = newLessonState()
  // Create 25 lessons on one seat (7 built-in + 18 approved custom types)
  const builtins = ['收', '放', '找', '落', '验', '记', '续']
  for (let i = 0; i < builtins.length; i += 1) {
    const res = writeLesson(store, state, 'seat-many', `lesson body ${i}`, builtins[i]!, undefined, undefined, i % 2 === 0 ? 'right' : 'wrong')
    assert.equal(res.ok, true)
    store.db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run(`2026-12-04 10:00:${String(i).padStart(2, '0')}`, res.id)
  }
  for (let i = 0; i < 18; i += 1) {
    const typeName = `t${String(i).padStart(2, '0')}`
    const proposed = proposeLessonType(store, 'seat-many', typeName, `custom lesson type ${i}`, 1)
    assert.equal(proposed.ok, true)
    assert.equal(decideLessonType(store, 'seat-many', typeName, true).ok, true)
    const res = writeLesson(store, state, 'seat-many', `custom body ${i}`, typeName, undefined, undefined, i % 3 === 0 ? 'right' : undefined)
    assert.equal(res.ok, true)
    store.db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run(`2026-12-04 10:01:${String(i).padStart(2, '0')}`, res.id)
  }

  const def = lessonSummaryOf(store, 'seat-many')
  assert.equal(def.counts.total, 25)
  assert.equal(def.recent.length, LESSON_SUMMARY_RECENT_DEFAULT)
  assert.equal(def.updated_at, '2026-12-04 10:01:17')
  assert.equal(def.recent[0]?.key, 't17')

  const small = lessonSummaryOf(store, 'seat-many', { limit: 3 })
  assert.equal(small.recent.length, 3)
  assert.deepEqual(small.recent.map(r => r.key), ['t17', 't16', 't15'])

  const clamped = lessonSummaryOf(store, 'seat-many', { limit: 999 })
  assert.equal(clamped.recent.length, LESSON_SUMMARY_RECENT_MAX)
})

test('#95 ownerDelegateProof fails closed on missing, malformed, or throwing upstream verifier', () => {
  const req = { method: 'GET', url: '/plugins/dsh-prompt-templates/lessons/summary?session_id=s1', headers: { [OWNER_DELEGATE_HEADER]: 'tok' } }
  const ctx: OwnerDelegateCheckContext = { action: 'lesson.read', sessionId: 's1' }

  assert.equal(hasOwnerDelegateHeader({}), false)
  assert.equal(hasOwnerDelegateHeader({ [OWNER_DELEGATE_HEADER]: '' }), true)

  for (const bad of [
    undefined,
    null,
    {},
    { verify: () => null },
    { verify: () => ({ ok: true, delegate: { id: '', name: 'x' } }) },
    { verify: () => ({ ok: false, status: 500, code: 'owner-delegate', error: 'bad status' }) },
    { verify: () => ({ ok: false, status: 403, code: 'unknown-code', error: 'bad code' }) },
    { verify: () => { throw new Error('boom secret') } },
  ]) {
    const out = ownerDelegateProof(bad, req, ctx)
    assert.equal(out.ok, false)
    if (!out.ok) {
      assert.equal(out.status, 503)
      assert.equal(out.code, 'owner-delegate-unavailable')
      assert.equal(out.error.includes('boom secret'), false)
    }
  }
})

test('#95 GET /lessons/summary enforces delegate auth, target seat binding, audit failure, browser fallback, and leaves existing routes unchanged', async t => {
  const audits: Array<{ token: string; action: string; sessionId: string; method?: string; url?: string }> = []
  let auditFails = false

  const verifier: OwnerDelegateVerifier = {
    verify(req, context): OwnerDelegateProof {
      const token = String(req.headers[OWNER_DELEGATE_HEADER] ?? '')
      if (token === 'valid-seat-a') {
        if (context.action !== 'lesson.read' || context.sessionId !== 'seat-a') {
          return { ok: false, status: 403, code: 'owner-delegate-scope', error: '此操作不在属主委托的动作或目标席位范围内。' }
        }
        if (auditFails) {
          return { ok: false, status: 503, code: 'owner-delegate', error: '属主代理的审计记录写不进去，未执行操作。' }
        }
        audits.push({ token, action: context.action, sessionId: context.sessionId, method: req.method, url: req.url })
        return { ok: true, delegate: { id: 'del-1', name: 'coach' } }
      }
      if (token === 'revoked-tok' || token === 'expired-tok' || token === 'invalid-tok') {
        return { ok: false, status: 403, code: 'owner-delegate', error: '属主委托无效、已撤销或已过期。' }
      }
      return { ok: false, status: 403, code: 'owner-delegate', error: '属主委托无效。' }
    },
  }

  const browserConnection = {
    browserPeer: { id: 'browser-owner-1' },
    admit(req: { headers: Record<string, string | string[] | undefined> }) {
      if (req.headers['cookie'] === 'owner=1') return { peer: { id: 'browser-owner-1' } }
      if (req.headers['authorization'] === 'Bearer api-peer') return { peer: { id: 'api-peer-1' } }
      return { rejection: 401 as const }
    },
  }

  const { ctx, store, handler } = await mountHost(t, { connection: browserConnection, ownerDelegate: verifier })
  const secretLesson = 'CONFIDENTIAL_PROMPT_BODY_NEVER_RETURNED'
  const state = newLessonState()
  const w1 = writeLesson(store, state, 'seat-a', `${secretLesson} 1`, '找', undefined, 'SECRET_EV_1', 'right')
  const w2 = writeLesson(store, state, 'seat-a', `${secretLesson} 2`, '验', undefined, 'SECRET_EV_2', 'wrong')
  assert.equal(w1.ok && w2.ok, true)

  // 1. Valid audited owner delegate -> 200 minimal summary + audit recorded with bound action & sessionId
  const ok = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&limit=5', {
    [OWNER_DELEGATE_HEADER]: 'valid-seat-a',
  })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.session_id, 'seat-a')
  assert.deepEqual(ok.body.counts, { total: 2, right: 1, wrong: 1, untagged: 0 })
  assert.equal(ok.body.recent.length, 2)
  assert.equal(typeof ok.body.updated_at, 'string')
  assert.equal(JSON.stringify(ok.body).includes(secretLesson), false)
  assert.equal(JSON.stringify(ok.body).includes('SECRET_EV_'), false)
  assert.equal(audits.length, 1)
  assert.deepEqual(audits[0], {
    token: 'valid-seat-a',
    action: 'lesson.read',
    sessionId: 'seat-a',
    method: 'GET',
    url: '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&limit=5',
  })

  // 2. Invalid, revoked, and expired delegates -> 403, zero lesson data, zero audit rows added
  for (const badToken of ['invalid-tok', 'revoked-tok', 'expired-tok', '']) {
    const res = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
      [OWNER_DELEGATE_HEADER]: badToken,
    })
    assert.equal(res.status, 403, `expected 403 for token=${badToken}`)
    assert.equal(res.body.counts, undefined)
    assert.equal(res.body.recent, undefined)
  }

  // 3. Wrong target seat for scoped delegate -> 403 owner-delegate-scope, zero data
  const wrongSeat = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-b', {
    [OWNER_DELEGATE_HEADER]: 'valid-seat-a',
  })
  assert.equal(wrongSeat.status, 403)
  assert.equal(wrongSeat.body.error.code, 'owner-delegate-scope')
  assert.equal(wrongSeat.body.counts, undefined)

  // 4. Audit write failure -> 503 fail-closed, zero data
  auditFails = true
  const auditDown = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
    [OWNER_DELEGATE_HEADER]: 'valid-seat-a',
  })
  auditFails = false
  assert.equal(auditDown.status, 503)
  assert.equal(auditDown.body.error.code, 'owner-delegate')
  assert.equal(auditDown.body.counts, undefined)

  // 5. No delegate header -> falls into browser owner proof (same-origin browser passes; missing header/API peer/unauth fail closed)
  const browserOk = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
    'sec-fetch-site': 'same-origin',
    cookie: 'owner=1',
  })
  assert.equal(browserOk.status, 200)
  assert.deepEqual(browserOk.body.counts, { total: 2, right: 1, wrong: 1, untagged: 0 })

  const noHeader = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {})
  assert.equal(noHeader.status, 403)
  const apiPeer = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
    'sec-fetch-site': 'same-origin',
    authorization: 'Bearer api-peer',
  })
  assert.equal(apiPeer.status, 403)
  const unauthBrowser = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
    'sec-fetch-site': 'same-origin',
  })
  assert.equal(unauthBrowser.status, 401)

  // 6. Strict read-only method & query validation (never falls through to PATCH /lessons/:id)
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const res = await send(handler, method, '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
      [OWNER_DELEGATE_HEADER]: 'valid-seat-a',
    }, { pinned: true })
    assert.equal(res.status, 405, `expected 405 for ${method} /lessons/summary`)
  }
  for (const badQuery of [
    '/plugins/dsh-prompt-templates/lessons/summary',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=%20seat-a%20',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&session_id=seat-b',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&limit=0',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&limit=-1',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&limit=abc',
    '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a&limit=2&limit=3',
  ]) {
    const res = await send(handler, 'GET', badQuery, { [OWNER_DELEGATE_HEADER]: 'valid-seat-a' })
    assert.equal(res.status, 400, `expected 400 for ${badQuery}`)
  }

  // 7. Existing panel read route and owner-only verdict write route remain unchanged
  const panelRead = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons?session_id=seat-a')
  assert.equal(panelRead.status, 200)
  assert.equal(Array.isArray(panelRead.body.items), true)
  assert.equal(Array.isArray(panelRead.body.log), true)
  assert.ok(panelRead.body.points !== undefined)

  const delegateVerdict = await send(handler, 'POST', `/plugins/dsh-prompt-templates/lessons/${encodeURIComponent(w1.id)}/verdict`, {
    [OWNER_DELEGATE_HEADER]: 'valid-seat-a',
  }, { verdict: 'pass', ref: 'PR #1' })
  assert.equal(delegateVerdict.status, 403, 'verdict write must stay browser-owner-only even with a valid delegate header')

  // 8. In-process PromptTemplatesService seam exposes the same minimal summary without body text
  const svcSummary = ctx.promptTemplates.lessonSummary('seat-a', { limit: 1 })
  assert.deepEqual(svcSummary.counts, { total: 2, right: 1, wrong: 1, untagged: 0 })
  assert.equal(svcSummary.recent.length, 1)
  assert.equal(JSON.stringify(svcSummary).includes(secretLesson), false)
})

test('#95 GET /lessons/summary with delegate header fails closed (503) when a2aOwnerDelegate service is absent, never falling back to browser auth', async t => {
  const browserConnection = {
    browserPeer: { id: 'browser-owner-1' },
    admit() { return { peer: { id: 'browser-owner-1' } } },
  }
  const { store, handler } = await mountHost(t, { connection: browserConnection })
  writeLesson(store, newLessonState(), 'seat-a', 'body text', '找', undefined, undefined, 'right')

  // Even when a browser cookie + same-origin header are present, sending X-DSH-Owner-Delegate without the upstream verifier must fail closed 503
  const res = await send(handler, 'GET', '/plugins/dsh-prompt-templates/lessons/summary?session_id=seat-a', {
    [OWNER_DELEGATE_HEADER]: 'any-token',
    'sec-fetch-site': 'same-origin',
    cookie: 'owner=1',
  })
  assert.equal(res.status, 503)
  assert.equal(res.body.error.code, 'owner-delegate-unavailable')
  assert.equal(res.body.counts, undefined)
})

test('#95 / a2a-net#951 S6: real HTTP wire contract forwards caller/on-behalf-of headers, honors 400 on-behalf-of and 503 unavailable, sets no-store, and refuses empty delegate header without browser fallback', async t => {
  const seen: Array<{
    method?: string
    url?: string
    delegate?: string | string[]
    caller?: string | string[]
    onBehalfOf?: string | string[]
    action: string
    sessionId: string
  }> = []
  let storeUnavailable = false

  const verifier: OwnerDelegateVerifier = {
    verify(req, context): OwnerDelegateProof {
      seen.push({
        method: req.method,
        url: req.url,
        delegate: req.headers[OWNER_DELEGATE_HEADER],
        caller: req.headers['x-dsh-owner-caller'],
        onBehalfOf: req.headers['x-dsh-on-behalf-of'],
        action: context.action,
        sessionId: context.sessionId,
      })
      if (storeUnavailable) {
        return { ok: false, status: 503, code: 'owner-delegate-unavailable', error: '属主代理凭证库读不出来，未执行操作。' }
      }
      const token = typeof req.headers[OWNER_DELEGATE_HEADER] === 'string' ? req.headers[OWNER_DELEGATE_HEADER] : ''
      if (token !== 'dshod_s6_valid') {
        return { ok: false, status: 403, code: 'owner-delegate', error: '属主代理凭证无效，未执行操作。' }
      }
      const obo = req.headers['x-dsh-on-behalf-of']
      if (obo !== undefined) {
        try {
          const parsed = JSON.parse(String(obo)) as { id?: unknown; name?: unknown }
          if (typeof parsed?.id !== 'string' || typeof parsed?.name !== 'string') throw new Error('bad')
        } catch {
          return { ok: false, status: 400, code: 'on-behalf-of', error: '代办人请求头必须包含有效的 id 和 name。' }
        }
      }
      return { ok: true, delegate: { id: 'del-s6', name: 'coach' } }
    },
  }

  const browserConnection = {
    browserPeer: { id: 'browser-owner-1' },
    admit() { return { peer: { id: 'browser-owner-1' } } },
  }
  const { store, handler } = await mountHost(t, { connection: browserConnection, ownerDelegate: verifier })
  const trickySeat = 'seat/alpha&beta'
  const state = newLessonState()
  writeLesson(store, state, trickySeat, 'PRIVATE_LESSON_TEXT_NEVER_ON_WIRE', '找', undefined, undefined, 'right')
  writeLesson(store, state, trickySeat, 'PRIVATE_LESSON_TEXT_2', '记', undefined, undefined, 'wrong')

  const server = http.createServer((req, res) => {
    handler(req as unknown as Parameters<typeof handler>[0], res as unknown as Parameters<typeof handler>[1])
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const summaryPath = `/plugins/dsh-prompt-templates/lessons/summary?session_id=${encodeURIComponent(trickySeat)}&limit=5`

  // 1. Real HTTP GET with user-serve headers + encoded session_id + valid X-DSH-On-Behalf-Of -> 200, no-store, no body text
  const oboHeader = JSON.stringify({ id: 'owner-1', name: 'boss' })
  const okResp = await fetch(`${baseUrl}${summaryPath}`, {
    headers: {
      'X-DSH-Owner-Delegate': 'dshod_s6_valid',
      'X-DSH-Owner-Caller': 'user-serve:inst-1',
      'X-DSH-On-Behalf-Of': oboHeader,
    },
  })
  const okText = await okResp.text()
  const okBody = JSON.parse(okText)
  assert.equal(okResp.status, 200)
  assert.equal(okResp.headers.get('cache-control'), 'no-store')
  assert.equal(okBody.session_id, trickySeat)
  assert.deepEqual(okBody.counts, { total: 2, right: 1, wrong: 1, untagged: 0 })
  assert.equal(okBody.recent.length, 2)
  assert.equal(okText.includes('PRIVATE_LESSON_TEXT'), false)
  assert.deepEqual(seen.at(-1), {
    method: 'GET',
    url: summaryPath,
    delegate: 'dshod_s6_valid',
    caller: 'user-serve:inst-1',
    onBehalfOf: oboHeader,
    action: 'lesson.read',
    sessionId: trickySeat,
  })

  // 2. Malformed X-DSH-On-Behalf-Of -> 400 on-behalf-of (matches a2a-net#951 S6 verifier)
  const badObo = await fetch(`${baseUrl}${summaryPath}`, {
    headers: {
      'X-DSH-Owner-Delegate': 'dshod_s6_valid',
      'X-DSH-Owner-Caller': 'user-serve:inst-1',
      'X-DSH-On-Behalf-Of': 'not-json',
    },
  })
  const badOboBody = await badObo.json() as { error?: { code?: string }; counts?: unknown }
  assert.equal(badObo.status, 400)
  assert.equal(badObo.headers.get('cache-control'), 'no-store')
  assert.equal(badOboBody.error?.code, 'on-behalf-of')
  assert.equal(badOboBody.counts, undefined)

  // 3. Unreadable delegate store / audit failure -> 503 owner-delegate-unavailable
  storeUnavailable = true
  const down = await fetch(`${baseUrl}${summaryPath}`, {
    headers: { 'X-DSH-Owner-Delegate': 'dshod_s6_valid' },
  })
  storeUnavailable = false
  const downBody = await down.json() as { error?: { code?: string }; counts?: unknown }
  assert.equal(down.status, 503)
  assert.equal(downBody.error?.code, 'owner-delegate-unavailable')
  assert.equal(downBody.counts, undefined)

  // 4. Empty X-DSH-Owner-Delegate header with valid browser cookies must stay in delegate branch (403), never fall back to browser auth
  const emptyDel = await fetch(`${baseUrl}${summaryPath}`, {
    headers: {
      'X-DSH-Owner-Delegate': '',
      'sec-fetch-site': 'same-origin',
      cookie: 'owner=1',
    },
  })
  const emptyDelBody = await emptyDel.json() as { error?: { code?: string }; counts?: unknown }
  assert.equal(emptyDel.status, 403)
  assert.equal(emptyDelBody.error?.code, 'owner-delegate')
  assert.equal(emptyDelBody.counts, undefined)
})
