/**
 * @module @nelsonlongxiang/dsh-prompt-templates/owner-proof
 *
 * §5.17 condition 2: who may record an owner verdict (and with it, a point event).
 *
 * Reuses the host's own mechanism, the way dsh-open-a2a-net does (superagent/host/owner-proof.ts): the
 * Host Connection service already authenticated the very request — its admit checks the browser login and
 * the Host/Origin fence. Only its browser-owner Peer counts; an API Peer is authenticated too, and is
 * still not the person at the browser. The Connection is typed structurally so this plugin takes no new
 * dependency on the host package; a missing, older or failing service fails closed (503), never open.
 */
import type { IncomingMessage } from 'node:http'

/** The Host Connection contract needed here, structural for an optional host service. */
export interface BrowserOwnerConnection {
  readonly browserPeer: { readonly id: string }
  admit(request: Pick<IncomingMessage, 'headers'>): { readonly peer: { readonly id: string } } | { readonly rejection: 401 | 403 }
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
 */
export function browserOwnerProof(connection: unknown, request: Pick<IncomingMessage, 'headers'>): OwnerProof {
  try {
    if (connection === null || typeof connection !== 'object') return unavailable()
    const host = connection as BrowserOwnerConnection
    if (typeof host.admit !== 'function' || typeof host.browserPeer?.id !== 'string' || host.browserPeer.id === '') return unavailable()
    const admission = host.admit(request)
    if (admission === null || typeof admission !== 'object') return unavailable()
    if ('rejection' in admission) {
      if (admission.rejection !== 401 && admission.rejection !== 403) return unavailable()
      return { ok: false, status: admission.rejection, code: 'owner-proof', error: admission.rejection === 401
        ? '此请求没有有效的 DSH 浏览器登录，请在当前访问地址重新登录后重试。'
        : '此请求未通过 DSH 的 Host/Origin 来源校验，未执行操作。' }
    }
    if (typeof admission.peer?.id !== 'string' || admission.peer.id === '') return unavailable()
    if (admission.peer.id !== host.browserPeer.id) return { ok: false, status: 403, code: 'owner-proof', error: '此操作只允许已登录的 DSH 浏览器主人；API 凭据不能代替浏览器主人确认。' }
    return { ok: true, peer: { id: admission.peer.id } }
  } catch {
    // A disposed provider must not authorize the write, and its error may carry request details.
    return unavailable()
  }
}
