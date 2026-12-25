/**
 * @module @nelsonlongxiang/dsh-prompt-templates/owner-proof
 *
 * §5.17 condition 2: who may record an owner verdict (and with it, a point event).
 *
 * Reuses the host's own mechanism, the way dsh-open-a2a-net does (superagent/host/owner-proof.ts): the
 * Host Connection service already authenticated the very request — its admit checks the browser login and
 * the Host/Origin fence. Only its browser-owner Peer counts, never an API Peer: the single browserPeer on
 * DSH 0.2.2, or a Peer known to the host's device directory since DSH 0.3.0. The Connection is typed
 * structurally so this plugin takes no new dependency on the host package; a missing, older or failing
 * service fails closed (503), never open.
 */
import type { IncomingMessage } from 'node:http'

/** The Host Connection contract needed here, structural for an optional host service. */
export interface BrowserOwnerConnection {
  readonly browserPeer: { readonly id: string }
  admit(request: Pick<IncomingMessage, 'headers'>): { readonly peer: { readonly id: string } } | { readonly rejection: 401 | 403 }
}

/** The host's sign-in since DSH 0.3.0. */
export interface OwnerHost {
  /** Host Connection obtained from a context that injected `connection.authentication`; `admit` throws otherwise on 0.3.0. */
  readonly connection: unknown
  /** Whether the host's device directory knows this Peer (each browser login has its own Peer on 0.3.0; API clients do not). */
  readonly signedIn: (peer: object) => boolean
}

export type OwnerProof = { readonly ok: true; readonly peer: { readonly id: string } } | {
  readonly ok: false
  readonly status: 401 | 403 | 503
  readonly code: 'owner-proof' | 'owner-auth-unavailable'
  readonly error: string
}

const unavailable = (): OwnerProof => ({ ok: false, status: 503, code: 'owner-auth-unavailable', error: '当前 DSH 的浏览器主人鉴权服务不可用，未执行操作；请升级或恢复宿主鉴权服务后重试。' })

/**
 * Verify the unchanged incoming request as the host's authenticated browser owner. Never rebuild its
 * authority, trust proxy headers on its word, or accept an API operator for being authenticated.
 * @param connection - the Host Connection service, or whatever ctx.get returned.
 * @param request - the inbound request; only its headers are read.
 * @param ownerHost - DSH 0.3.0 sign-in host handle, or undefined on DSH 0.2.2.
 */
export function browserOwnerProof(
  connection: unknown,
  request: Pick<IncomingMessage, 'headers'>,
  ownerHost?: OwnerHost,
): OwnerProof {
  try {
    const found = ownerHost?.connection ?? connection
    if (found === null || typeof found !== 'object') return unavailable()
    const host = found as BrowserOwnerConnection
    if (typeof host.admit !== 'function' || typeof host.browserPeer?.id !== 'string' || host.browserPeer.id === '') return unavailable()
    const admission = host.admit(request)
    if (admission === null || typeof admission !== 'object') return unavailable()
    if ('rejection' in admission) {
      const rejection = admission.rejection
      if (rejection !== 401 && rejection !== 403) return unavailable()
      return { ok: false, status: rejection, code: 'owner-proof', error: rejection === 401
        ? '此请求没有有效的 DSH 浏览器登录，请在当前访问地址重新登录后重试。'
        : '此请求未通过 DSH 的 Host/Origin 来源校验，未执行操作。' }
    }
    if (typeof admission.peer?.id !== 'string' || admission.peer.id === '') return unavailable()
    if (admission.peer.id !== host.browserPeer.id && ownerHost?.signedIn(admission.peer) !== true) {
      return { ok: false, status: 403, code: 'owner-proof', error: '此操作只允许已登录的 DSH 浏览器主人；API 凭据不能代替浏览器主人确认。' }
    }
    return { ok: true, peer: { id: admission.peer.id } }
  } catch {
    // A disposed provider must not authorize the write, and its error may carry request details.
    return unavailable()
  }
}

/** Owner-delegate HTTP header shared with dsh-open-a2a-net user scope (#95 / a2a-net#951 S6). */
export const OWNER_DELEGATE_HEADER = 'x-dsh-owner-delegate'

/** Dedicated read-only actions a delegated caller may ask this plugin to verify. */
export type OwnerDelegateAction = 'lesson.read'

/** Server-bound action and target session passed to the upstream owner-delegate verifier. */
export interface OwnerDelegateCheckContext {
  readonly action: OwnerDelegateAction
  readonly sessionId: string
}

export type OwnerDelegateProof =
  | { readonly ok: true; readonly delegate: { readonly id: string; readonly name: string } }
  | {
      readonly ok: false
      readonly status: 400 | 401 | 403 | 503
      readonly code: 'owner-delegate' | 'owner-delegate-scope' | 'owner-delegate-unavailable' | 'on-behalf-of'
      readonly error: string
    }

/**
 * Structurally typed upstream owner-delegate verifier service (provided by the host / a2a plugin).
 * Token validity, revocation, expiry, action/session scope, and mandatory audit logging stay in that
 * authoritative service: this plugin never reads delegate credential files or invents its own auth/audit.
 */
export interface OwnerDelegateVerifier {
  verify(
    request: Pick<IncomingMessage, 'method' | 'url' | 'headers'>,
    context: OwnerDelegateCheckContext,
  ): OwnerDelegateProof
}

const DELEGATE_ERROR_STATUSES = new Set([400, 401, 403, 503])
const DELEGATE_ERROR_CODES = new Set(['owner-delegate', 'owner-delegate-scope', 'owner-delegate-unavailable', 'on-behalf-of'])

const delegateUnavailable = (): OwnerDelegateProof => ({
  ok: false,
  status: 503,
  code: 'owner-delegate-unavailable',
  error: '当前 DSH 的属主委托鉴权与审计服务不可用，未执行操作；请升级或恢复上游属主委托服务后重试。',
})

/** True whenever the request carries an owner-delegate header (even empty/malformed, so it never silently falls back). */
export function hasOwnerDelegateHeader(headers: Pick<IncomingMessage, 'headers'>['headers']): boolean {
  return headers[OWNER_DELEGATE_HEADER] !== undefined
}

/**
 * Verify an owner-delegate request through the upstream authoritative verifier.
 * Fails closed (503) if the verifier is absent, malformed, returns an unexpected shape, or throws.
 */
export function ownerDelegateProof(
  verifier: unknown,
  request: Pick<IncomingMessage, 'method' | 'url' | 'headers'>,
  context: OwnerDelegateCheckContext,
): OwnerDelegateProof {
  try {
    if (verifier === null || typeof verifier !== 'object') return delegateUnavailable()
    const svc = verifier as OwnerDelegateVerifier
    if (typeof svc.verify !== 'function') return delegateUnavailable()
    const result = svc.verify(request, context)
    if (result === null || typeof result !== 'object' || typeof result.ok !== 'boolean') return delegateUnavailable()
    if (result.ok) {
      const id = result.delegate?.id
      const name = result.delegate?.name
      if (typeof id !== 'string' || id === '' || typeof name !== 'string' || name === '') return delegateUnavailable()
      return { ok: true, delegate: { id, name } }
    }
    if (!DELEGATE_ERROR_STATUSES.has(result.status) || !DELEGATE_ERROR_CODES.has(result.code) || typeof result.error !== 'string' || result.error === '') {
      return delegateUnavailable()
    }
    return { ok: false, status: result.status, code: result.code, error: result.error }
  } catch {
    return delegateUnavailable()
  }
}
