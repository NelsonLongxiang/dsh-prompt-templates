/**
 * Quick prompt templates plugin, browser half: the shell.overlay panel and
 * the composer entry that toggles it and inserts template content into the
 * draft. Data flows through the host's `/plugins/dsh-prompt-templates`
 * HTTP routes; panel transitions and inserts route through ctx.promptPanel
 * (the controller holds the panel entry's bound store actions). The panel
 * face is created ONCE per apply — a per-render face object would mint
 * fresh `refresh` identities on every inject evaluation, invalidating the
 * panel's load callback and re-running its effect in a loop. The
 * settings-driven default-open rides the promptTemplates settings
 * namespace (absent when the host exposes no settings document — the panel
 * then just starts closed).
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
// Type-only: pulls the ui-layout SlotMap merge (shell.overlay).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pulls the ui-conversation SlotMap merge (conversation.input.right) and the input resolver.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the UI renderer's Context merge (ctx.slots).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: pulls the right-sidebar Context merges (ctx.sidebarRightTabs)
// and the SlotMap merge (sidebar.right.pane.tab).
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { TemplateView } from '../types.ts'
import {
  listTemplates,
  listCategories,
  injectStatus,
  injectionHistory,
  eventPolicies,
  setEventMaster,
  updateEventPolicy,
  eventEpisodes,
  createCategory,
  deleteCategory,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  makeTemplateGlobal,
} from './api.ts'
import { PromptPanel } from './Panel.tsx'
import { PanelButton } from './PanelButton.tsx'
import { RsiDock, RsiLeft, RsiRight, type RsiBadgeFace } from './RsiBadge.tsx'
import { LessonRecallTail, type LessonRecallFace } from './LessonRecallCard.tsx'
import { DeliveryTail } from './DeliveryExperience.tsx'
import { createDeliveryFace } from './delivery-client.ts'
import { RsiRefresh } from './lesson-verdict.ts'
import { createLessonRecallLoader } from './lesson-recalls.ts'
import { LessonKnot, type LessonKnotFace } from './LessonKnot.tsx'
import { LessonRibbon, type LessonRibbonFace } from './LessonRibbon.tsx'
import { RibbonBus } from './ribbon.ts'
import { PromptTab } from './PromptTab.tsx'
import { createLibrarySelection } from './library-state.ts'
import { PROMPT_TEMPLATES_ID, promptTemplatesTabDefinition } from './tab.ts'
import { createPromptPanelPrefsStore, createPromptPanelStore } from './store.ts'

import { PromptPanelController, type IPromptPanel } from './service.ts'
import type { PromptPanelActions } from './service.ts'
import type { PromptPanelFace, PromptPanelToggleFace, TemplateLibraryFace, PanelPosition } from './slots.ts'
import { en, zh, type PromptTemplateKey } from './locales.ts'

export { PromptPanel } from './Panel.tsx'
export { PanelButton } from './PanelButton.tsx'
export { PromptTab } from './PromptTab.tsx'
export { PROMPT_TEMPLATES_KIND, PROMPT_TEMPLATES_ID, promptTemplatesTabDefinition } from './tab.ts'
export { PromptPanelController } from './service.ts'
export type { PromptPanelProps } from './Panel.tsx'
export type { PanelButtonProps } from './PanelButton.tsx'
export type { PromptTabProps } from './PromptTab.tsx'
export type { PromptPanelFace, PromptPanelToggleFace, TemplateLibraryFace } from './slots.ts'
export type { IPromptPanel } from './service.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Cross-entry panel face: toggle + insert + settings-driven default open. */
    promptPanel: IPromptPanel
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The quick-prompt panel and composer entry copy. */
    promptTemplates: PromptTemplateKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'promptTemplates'

/** Required services: slots, sessions, locale, conversation, and settings scope. */
export const inject = ['slots', 'sessions', 'locale', 'conversation']

/** The promptTemplates settings section (registered host-side; optional). */
/**
 * Client plugin body: the shell.overlay panel owns the store; the controller
 * bridges its actions to the composer entry and performs inserts.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-prompt-templates: dictionaries')

  const controller = new PromptPanelController()
  controller.bind({ sessions: ctx.sessions, conversation: ctx.conversation })
  ctx.effect(() => ctx.reflect.provide('promptPanel', controller), 'ui-prompt-templates: panel service')


  // The library verbs, created exactly once and shared by BOTH surfaces:
  // the floating panel face and the sidebar tab body. The `refresh`
  // identity feeds the load-effect dependency arrays, so a fresh object per
  // inject evaluation would loop the effects. refresh pulls EVERYTHING and
  // the component groups rows — a server-side session_id filter would hide
  // the global rows (their session_id is NULL and never matches).
  const verbs: TemplateLibraryFace = {
    librarySelection: createLibrarySelection(),
    refresh: listTemplates,
    refreshCategories: listCategories,
    createCategory: (request) => {
      return createCategory(request)
    },
    removeCategory: (name, scope, sessionId) => {
      return deleteCategory(name, scope, sessionId)
    },
    create: (request) => {
      return createTemplate(request)
    },
    update: (id: string, request: { name?: string; content?: string; description?: string | null }) => {
      return updateTemplate(id, request)
    },
    remove: (id: string, confirmGlobal?: boolean) => {
      return deleteTemplate(id, confirmGlobal)
    },
    makeGlobal: (id: string) => {
      return makeTemplateGlobal(id)
    },
    insert: (sessionId: string, content: string) => {
      controller.insert(sessionId as SessionId, content)
    },
    send: (sessionId: string, content: string) => {
      controller.send(sessionId as SessionId, content)
    },
    interject: (sessionId: string, content: string) => {
      controller.interject(sessionId as SessionId, content)
    },
    injectStatus,
    injectionHistory,
    eventPolicies,
    setEventMaster,
    updateEventPolicy,
    eventEpisodes,
  }

  // Persisted prefs binding, filled by the overlay seat's inject (the seat
  // owns the store instance; the face reads through these closures).
  let prefsActions: { setPosition: (x: number, y: number) => void; resetPosition: () => void } | undefined
  let prefsSnapshot: (() => { panel: { x: number; y: number } | null }) | undefined

  const panelFace: PromptPanelFace = {
    ...verbs,
    targetSession: (): string | null => controller.targetSession() ?? null,
    targetVersion: (): number => controller.targetVersion(),
    subscribeTarget: (notify: () => void): (() => void) => controller.subscribeTarget(notify),
    panelPosition: (): PanelPosition | null => prefsSnapshot?.().panel ?? null,
    savePanelPosition: (position: PanelPosition) => {
      prefsActions?.setPosition(position.x, position.y)
    },
    resetPanelPosition: () => {
      prefsActions?.resetPosition()
    },
  }


  // The shell.overlay entry: root scope, owns the panel store; the inject
  // hook hands the bound actions to the controller and the shared face.
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'prompt-templates',
    order: 10,
    locale: NS,
    store: createPromptPanelStore,
    inject: (actions: PromptPanelActions, store?): PromptPanelFace => {
      // attach is a side effect on the controller; the face is the data verbs.
      controller.attach(actions)
      if (store !== undefined) {
        const s = store as unknown as { actions: { setPosition: (x: number, y: number) => void; resetPosition: () => void }; getSnapshot: () => { panel: { x: number; y: number } | null } }
        prefsActions = s.actions
        prefsSnapshot = () => s.getSnapshot()
      }
      return panelFace
    },
  }, PromptPanel))

  // §5.16 lesson ribbon: the header knot (session scope) fetches the visible session's lessons and measures where the
  // conversation header ends; the overlay entry draws the always-on ribbon there. Both are additions to list slots:
  // nothing of the host's own rows or buttons is replaced.
  const ribbonBus = new RibbonBus()
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'prompt-templates-lesson-ribbon',
    order: 20,
    locale: NS,
    inject: (): LessonRibbonFace => ({
      bus: ribbonBus,
      targetSession: () => controller.targetSession() ?? null,
      subscribeTarget: (notify: () => void) => controller.subscribeTarget(notify),
    }),
  }, LessonRibbon))
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
    name: 'conversation.session.header.utilities',
    id: 'prompt-templates-lesson-knot',
    order: 50,
    locale: NS,
    inject: (): LessonKnotFace => ({
      bus: ribbonBus,
      openPanel: (sessionId: string) => { controller.setTargetSession(sessionId as SessionId); controller.toggle() },
    }),
  }, LessonKnot))

  // The composer entry: session scope, attaches the panel to this composer's
  // session at click time and toggles it via the controller.
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'prompt-templates',
    order: 10,
    locale: NS,
    inject: (): PromptPanelToggleFace => ({
      toggle: () => { controller.toggle() },
      attachSession: (sessionId: string) => { controller.setTargetSession(sessionId as SessionId) },
    }),
  }, PanelButton))

  const rsiRefresh = new RsiRefresh()
  const delivery = createDeliveryFace(rsiRefresh)
  const scoreFace: RsiBadgeFace = {
    delivery,
    subscribeScore: (sessionId, refresh) => rsiRefresh.subscribe(changed => { if (changed === sessionId) refresh() }),
  }
  const recallFace: LessonRecallFace = {
    loadRecalls: createLessonRecallLoader(),
    verdictConfirmed: sessionId => rsiRefresh.confirmed(sessionId),
  }
  ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
    name: 'conversation.chat.turnTail', id: 'prompt-templates-lesson-recall', order: 30, locale: NS,
    inject: () => recallFace,
  }, LessonRecallTail))
  ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
    name: 'conversation.chat.turnTail', id: 'prompt-templates-deliveries', order: 40, locale: NS,
    inject: () => ({ delivery }),
  }, DeliveryTail))
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left', id: 'prompt-templates-delivery-score', order: 11, locale: NS,
    inject: () => scoreFace,
  }, RsiLeft))
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right', id: 'prompt-templates-rsi-score', order: 11, locale: NS,
    inject: () => scoreFace,
  }, RsiRight))
  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock', id: 'prompt-templates-rsi-score', order: 10, locale: NS,
    inject: () => scoreFace,
  }, RsiDock))

  // The right-sidebar tab: a page type (opened by kind from the guide '+'
  // picker) whose body lands in the session-scoped
  // 'sidebar.right.pane.tab' seat under the definition's own id — the
  // body's standard props carry the sessionId of the session the sidebar
  // is viewing, so no composer attachment is needed. Optional injection:
  // on a base without the sidebar services the whole block (type AND
  // body) simply never activates, and the floating panel keeps working.
  ctx.inject(['sidebarRightTabs'], (ctx) => {
    const t = ctx.locale.bind(NS)
    ctx.effect(() => ctx.sidebarRightTabs.register(promptTemplatesTabDefinition(t)), 'ui-prompt-templates: sidebar tab type')
    ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: PROMPT_TEMPLATES_ID,
      locale: NS,
      inject: (): TemplateLibraryFace => verbs,
    }, PromptTab))
  })
}
