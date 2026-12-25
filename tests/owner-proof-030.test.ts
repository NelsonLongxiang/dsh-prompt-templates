import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import * as host from '../src/index.ts'
import { browserOwnerProof } from '../src/owner-proof.ts'
import { createTestDirectory } from './temp-dir.mjs'

const BASE = '/plugins/dsh-prompt-templates'
const OWNER_HEADERS = { 'sec-fetch-site': 'same-origin' }

interface Route {
  handler: (req: unknown, res: unknown) => void
}
type Tool = { execute(args: unknown, exec: unknown): Promise<Record<string, unknown>> }

async function send(
  route: Route,
  url: string,
  method = 'GET',
  payload?: unknown,
  headers: Record<string, string> = OWNER_HEADERS,
): Promise<{ status: number; body: any }> {
  const req = new EventEmitter() as EventEmitter & { method: string; url: string; headers: Record<string, string> }
  req.headers = headers
  req.method = method
  req.url = url
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no response for ${url}`)), 2000)
    const res = {
      status: 0,
      writeHead(code: number) {
        this.status = code
        return this
      },
      end(data: string) {
        clearTimeout(timer)
        resolve({ status: this.status, body: data ? JSON.parse(data) : null })
      },
    }
    route.handler(req, res)
    if (payload !== undefined) req.emit('data', Buffer.from(JSON.stringify(payload)))
    req.emit('end')
  })
}

const agentOf = (sessionId: string): unknown => ({
  session: { header: { id: sessionId }, snapshotEvents: () => [] },
})

/**
 * Simulates DSH 0.3.0 Host Connection:
 * - `admit` reaches `connection.authentication` via the caller's Cordis context (`this.ctx`), so a caller that did not
 *   inject `connection.authentication` fails with Cordis's missing-inject error.
 * - Each browser login has its own Peer (`fixture-login`), registered in `deviceHub`; `browserPeer` is a distinct
 *   in-process Peer that no browser login matches.
 * - API clients authenticate to a Peer (`fixture-api-client`) that is not in `deviceHub`.
 */
async function mount030Host(
  ctx: Context,
  options: { withDeviceHub?: boolean; throwingDeviceHub?: boolean } = {},
): Promise<{ browser: { id: string }; api: { id: string }; signInFiber: ReturnType<Context['plugin']> }> {
  const browser = { id: 'fixture-login' }
  const api = { id: 'fixture-api-client' }

  class SignIn extends Service {
    constructor(owner: Context) {
      super(owner, 'connection.authentication' as never)
    }
    authenticate(request: { headers: Record<string, string | string[] | undefined> }): { peer: { id: string } } | { rejection: 401 | 403 } {
      const cookie = request.headers['cookie']
      if (cookie === 'dsh-auth-test=1') return { peer: browser }
      if (cookie === 'fixture-api-operator=1') return { peer: api }
      if (cookie === 'bad-origin=1') return { rejection: 403 }
      return { rejection: 401 }
    }
  }

  class Connection extends Service {
    static override inject = ['connection.authentication']
    readonly browserPeer = { id: 'fixture-in-process' }
    constructor(owner: Context) {
      super(owner, 'connection' as never)
    }
    admit(request: { headers: Record<string, string | string[] | undefined> }): ReturnType<SignIn['authenticate']> {
      const auth = this.ctx['connection.authentication' as never] as SignIn
      return auth.authenticate(request)
    }
  }

  const signInFiber = ctx.plugin(SignIn)
  await signInFiber
  await ctx.plugin(Connection)
  if (options.throwingDeviceHub) {
    ctx.provide('deviceHub' as never, {
      lookup() {
        throw new Error('deviceHub disposed')
      },
    } as never)
  } else if (options.withDeviceHub !== false) {
    ctx.provide('deviceHub' as never, {
      lookup: (peer: unknown) => (peer === browser ? { kind: 'desktop' } : undefined),
    } as never)
  }
  return { browser, api, signInFiber }
}

test('DSH 0.3.0 host: browser login succeeds on verdict, graduation-holds and summary; API client is 403; unauthenticated is 401', async () => {
  const dir = createTestDirectory('pt-owner-030-')
  const ctx = new Context()
  const routes: Route[] = []
  const tools = new Map<string, Tool>()
  ctx.provide('webServer' as never, { register(route: Route) { routes.push(route); return () => {} } } as never)
  ctx.provide('tools' as never, { register: (tool: { name: string }) => { tools.set(tool.name, tool as never) } } as never)
  const { signInFiber } = await mount030Host(ctx)
  const pluginFiber = await ctx.plugin(host, { lessons: { enabled: true }, dbPath: join(dir, 'db.sqlite3') })
  try {
    const route = routes[0]!
    assert.ok(route)

    // Create a lesson via lesson_write
    const written = await tools.get('lesson_write')?.execute(
      { text: '当核对宿主鉴权时，先确认是否声明了 connection.authentication。', type: '找' },
      { agent: agentOf('sess-030') },
    )
    const id = String(written?.['id'])
    assert.ok(id)

    // 1. Unauthenticated -> 401 owner-proof, nothing written
    const noLogin = await send(route, `${BASE}/lessons/${id}/verdict`, 'POST', { verdict: 'pass', ref: 'PR #1' }, OWNER_HEADERS)
    assert.equal(noLogin.status, 401)
    assert.equal(noLogin.body.error.code, 'owner-proof')

    // 2. API client -> 403 owner-proof, nothing written
    const apiClient = await send(
      route,
      `${BASE}/lessons/${id}/verdict`,
      'POST',
      { verdict: 'pass', ref: 'PR #1' },
      { ...OWNER_HEADERS, cookie: 'fixture-api-operator=1' },
    )
    assert.equal(apiClient.status, 403)
    assert.equal(apiClient.body.error.code, 'owner-proof')

    // 3. Cross-site even with valid browser login -> 403 owner-proof, nothing written
    const crossSite = await send(
      route,
      `${BASE}/lessons/${id}/verdict`,
      'POST',
      { verdict: 'pass', ref: 'PR #1' },
      { 'sec-fetch-site': 'cross-site', cookie: 'dsh-auth-test=1' },
    )
    assert.equal(crossSite.status, 403)
    assert.equal(crossSite.body.error.code, 'owner-proof')

    // Verify nothing was written by any refused call
    const before = (await send(route, `${BASE}/lessons?session_id=sess-030`)).body
    assert.deepEqual(before.items[0].verdicts, { pass: 0, fail: 0, latest: null })
    assert.equal(before.points.total, 50)

    // 4. Logged-in browser owner -> 200 across verdict, graduation-holds, and lessons/summary
    const ok = await send(
      route,
      `${BASE}/lessons/${id}/verdict`,
      'POST',
      { verdict: 'pass', ref: 'PR #1' },
      { ...OWNER_HEADERS, cookie: 'dsh-auth-test=1' },
    )
    assert.equal(ok.status, 200)
    assert.equal(ok.body.ok, true)

    const after = (await send(route, `${BASE}/lessons?session_id=sess-030`)).body
    assert.equal(after.items[0].verdicts.pass, 1)
    assert.equal(after.points.total, 53)

    const holds = await send(
      route,
      `${BASE}/lessons/${id}/graduation-holds`,
      'GET',
      undefined,
      { ...OWNER_HEADERS, cookie: 'dsh-auth-test=1' },
    )
    assert.equal(holds.status, 200)
    assert.deepEqual(holds.body.hits, [])

    const summary = await send(
      route,
      `${BASE}/lessons/summary?session_id=sess-030`,
      'GET',
      undefined,
      { ...OWNER_HEADERS, cookie: 'dsh-auth-test=1' },
    )
    assert.equal(summary.status, 200)
    assert.equal(summary.body.counts.total, 1)

    // 5. After connection.authentication disposes, ownerHost clears and writes fail closed (503)
    await signInFiber.dispose()
    const disposed = await send(
      route,
      `${BASE}/lessons/${id}/verdict`,
      'POST',
      { verdict: 'pass', ref: 'PR #2' },
      { ...OWNER_HEADERS, cookie: 'dsh-auth-test=1' },
    )
    assert.equal(disposed.status, 503)
    assert.equal(disposed.body.error.code, 'owner-auth-unavailable')
  } finally {
    await pluginFiber.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('DSH 0.3.0 host: missing deviceHub refuses distinct peer with 403; throwing deviceHub fails closed with 503', async () => {
  for (const mode of ['missing', 'throwing'] as const) {
    const dir = createTestDirectory(`pt-owner-030-${mode}-`)
    const ctx = new Context()
    const routes: Route[] = []
    const tools = new Map<string, Tool>()
    ctx.provide('webServer' as never, { register(route: Route) { routes.push(route); return () => {} } } as never)
    ctx.provide('tools' as never, { register: (tool: { name: string }) => { tools.set(tool.name, tool as never) } } as never)
    await mount030Host(ctx, mode === 'missing' ? { withDeviceHub: false } : { throwingDeviceHub: true })
    const pluginFiber = await ctx.plugin(host, { lessons: { enabled: true }, dbPath: join(dir, 'db.sqlite3') })
    try {
      const route = routes[0]!
      const written = await tools.get('lesson_write')?.execute(
        { text: '缺少设备目录或设备目录抛错时必须拒写。', type: '验' },
        { agent: agentOf('sess-fail-closed') },
      )
      const id = String(written?.['id'])
      const res = await send(
        route,
        `${BASE}/lessons/${id}/verdict`,
        'POST',
        { verdict: 'pass', ref: 'PR #1' },
        { ...OWNER_HEADERS, cookie: 'dsh-auth-test=1' },
      )
      assert.equal(res.status, mode === 'missing' ? 403 : 503, mode)
      assert.equal(res.body.error.code, mode === 'missing' ? 'owner-proof' : 'owner-auth-unavailable', mode)
      const after = (await send(route, `${BASE}/lessons?session_id=sess-fail-closed`)).body
      assert.equal(after.items[0].verdicts.pass, 0)
    } finally {
      await pluginFiber.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('browserOwnerProof reads admission.rejection once and handles 401/403 cleanly', () => {
  let reads = 0
  const conn = {
    browserPeer: { id: 'bp' },
    admit() {
      return {
        get rejection(): 401 {
          reads += 1
          return (reads === 1 ? 401 : 999) as 401
        },
      }
    },
  }
  const proof = browserOwnerProof(conn, { headers: OWNER_HEADERS })
  assert.equal(proof.ok, false)
  assert.equal(proof.status, 401)
  assert.equal(proof.code, 'owner-proof')
  assert.equal(reads, 1)
})
