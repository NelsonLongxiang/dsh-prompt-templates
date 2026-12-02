/** Existing Node client-spec driver: real component functions with controlled hook/effect commits, no DOM. */
import React from 'react'
export function hooks() {
  const dispatcher = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher
  const slots = []; let cursor = 0; const waiting = []
  const same = (a, b) => a.length === b.length && a.every((value, i) => Object.is(value, b[i]))
  const use = {
    useState(initial) { const i = cursor++; slots[i] ??= { value: typeof initial === 'function' ? initial() : initial }; return [slots[i].value, value => { slots[i].value = typeof value === 'function' ? value(slots[i].value) : value }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useMemo(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { value: fn(), deps }; return slots[i].value },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) { const prior = slots[i]; slots[i] = { deps, cleanup: prior?.cleanup }; waiting.push(() => { prior?.cleanup?.(); slots[i].cleanup = fn() }) } },
  }
  return {
    render(fn) { cursor = 0; const before = dispatcher.current; dispatcher.current = use; try { return fn() } finally { dispatcher.current = before } },
    commit() { for (const run of waiting.splice(0)) run() },
    close() { for (const slot of slots) slot?.cleanup?.() },
  }
}
export function elements(value) { if (Array.isArray(value)) return value.flatMap(elements); if (!React.isValidElement(value)) return []; return [value, ...elements(value.props.children)] }
export function textOf(value) { if (Array.isArray(value)) return value.map(textOf).join(''); if (React.isValidElement(value)) return textOf(value.props.children); return value == null || typeof value === 'boolean' ? '' : String(value) }
export function child(element, driver) { return driver.render(() => element.type(element.props)) }
export const flush = async () => { await new Promise(resolve => setImmediate(resolve)) }
