import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampPoints, decodePointEvent, encodePointEvent, graduatesOnAutoPass, graduatesOnPass, hasGraduated, POINTS_START, POINT_RULES, replayPoints } from '../src/points.ts'

const at = (minutes: number): string => new Date(Date.UTC(2026, 11, 2, 0, minutes)).toISOString()
const row = (kind: 'pass' | 'fail' | 'recurrence' | 'graduate' | 'improvement', key: string, minutes = 0, ref: string | null = null): { origin: string; at: string } =>
  ({ origin: encodePointEvent(kind, ref, key), at: at(minutes) })

test("§5.17 the rules are the owner's table, and recording a wrong lesson is not itself a deduction", () => {
  assert.deepEqual(POINT_RULES, { pass: 3, 'auto-pass': 1, fail: -5, recurrence: -5, graduate: 10, improvement: 10 })
  assert.equal(POINTS_START, 50)
})

test('§5.17 a session with no point events starts at 50', () => {
  assert.deepEqual(replayPoints([]), { total: 50, events: [] })
})

test('§5.17 owner pass adds 3 and owner fail subtracts 5', () => {
  const { total, events } = replayPoints([row('pass', 'k1'), row('fail', 'k2')])
  assert.equal(total, 48)
  assert.deepEqual(events.map(event => [event.kind, event.delta]), [['pass', 3], ['fail', -5]])
})

test('S5: auto graduation excludes a repeated date, an expired day, and successes before a recurrence', () => {
  const item = (kind: 'auto-pass' | 'recurrence', day: number, key: string) => ({ origin: encodePointEvent(kind, null, key), at: new Date(Date.UTC(2030, 3, day)).toISOString() })
  const a = item('auto-pass', 1, 'a'), b = item('auto-pass', 2, 'b'), c = item('auto-pass', 3, 'c')
  const eligible = (rows: readonly (typeof a)[], now = c.at) => graduatesOnAutoPass(replayPoints(rows).events, now, rows)
  assert.equal(eligible([a, b, c]), true)
  assert.equal(eligible([a, b, item('auto-pass', 2, 'again')]), false)
  assert.equal(eligible([a, b, item('auto-pass', 16, 'late')], item('auto-pass', 16, 'late').at), false)
  assert.equal(eligible([a, b, item('recurrence', 2, 'r'), c]), false)
  assert.equal(eligible([a, b, c, row('graduate', 'graduated')]), false)
})

test('§5.17 the total is held between 0 and 100', () => {
  assert.equal(replayPoints([row('fail', 'a'), row('fail', 'b'), row('fail', 'c'), row('fail', 'd'), row('fail', 'e'), row('fail', 'f'), row('fail', 'g'), row('fail', 'h'), row('fail', 'i'), row('fail', 'j'), row('fail', 'k')]).total, 0)
  const many: Array<{ origin: string; at: string }> = []
  for (let i = 0; i < 20; i += 1) many.push(row('improvement', `k${String(i)}`, i))
  assert.equal(replayPoints(many).total, 100)
  assert.equal(clampPoints(Number.NaN), 50)
})

test('§5.17 the bounds hold event by event: points earned past 100 or below 0 are not banked', () => {
  const keys = (n: number, from = 0): string[] => Array.from({ length: n }, (_, i) => `k${String(from + i)}`)
  // 20 passes reach 110 unclamped; the score stops at 100, so 3 fails leave 85 (not 95).
  const high = [...keys(20).map(k => row('pass', k)), ...keys(3, 20).map(k => row('fail', k))]
  assert.equal(replayPoints(high).total, 85)
  // 12 fails reach -10 unclamped; the score stops at 0, so 3 passes leave 9 (not 0).
  const low = [...keys(12).map(k => row('fail', k)), ...keys(3, 12).map(k => row('pass', k))]
  assert.equal(replayPoints(low).total, 9)
})

test('§5.17 a replayed idempotency key counts once, whichever row came first', () => {
  const { total, events } = replayPoints([row('pass', 'same'), row('fail', 'same', 1)])
  assert.equal(total, 53)
  assert.equal(events.length, 1)
  assert.equal(events[0]?.kind, 'pass')
})

test('§5.17 rows of other kinds and malformed origins are not point events', () => {
  assert.equal(decodePointEvent('pass:https://x', at(0)), null)
  assert.equal(decodePointEvent('unknown::k', at(0)), null)
  assert.equal(decodePointEvent(null, at(0)), null)
  assert.deepEqual(replayPoints([{ origin: 'written', at: at(0) }, { origin: 'none:why', at: at(1) }]).events, [])
})

test('§5.17 the reference keeps its first line and round-trips; an empty one reads back null', () => {
  const event = decodePointEvent(encodePointEvent('pass', 'review #12\nmore', 'k'), at(0))
  assert.deepEqual(event, { kind: 'pass', delta: 3, at: at(0), ref: 'review #12', idempotencyKey: 'k' })
  assert.equal(decodePointEvent(encodePointEvent('fail', null, 'k'), at(0))?.ref, null)
})

test('§5.17 an idempotency key outside the accepted shape is refused', () => {
  assert.throws(() => encodePointEvent('pass', null, ''), /idempotency key/)
  assert.throws(() => encodePointEvent('pass', null, 'has space'), /idempotency key/)
  assert.throws(() => encodePointEvent('pass', null, 'hit:3'), /idempotency key/, 'the separator cannot be part of the key')
  assert.throws(() => encodePointEvent('pass', null, 'x'.repeat(129)), /idempotency key/)
})

test('§5.17 graduation needs three owner passes in a row', () => {
  const one = [{ ...decodePointEvent(encodePointEvent('pass', null, 'a'), at(0))! }]
  const two = [...one, { ...decodePointEvent(encodePointEvent('pass', null, 'b'), at(1))! }]
  assert.equal(graduatesOnPass(one, at(2)), false)
  assert.equal(graduatesOnPass(two, at(2)), false)
})

test('§5.17 a fail between passes breaks the streak', () => {
  const history = ['a', 'b', 'c', 'd'].map((key, i) => decodePointEvent(encodePointEvent(i === 2 ? 'fail' : 'pass', null, key), at(i))!)
  assert.equal(graduatesOnPass(history, at(4)), false)
})

test('§5.17 a recurrence within 14 days before the third pass holds graduation back', () => {
  const within = (['r', 'a', 'b'] as const).map((key, i) => decodePointEvent(encodePointEvent(key === 'r' ? 'recurrence' : 'pass', null, key), at(i))!)
  within.push({ ...decodePointEvent(encodePointEvent('pass', null, 'c'), at(3))! })
  assert.equal(graduatesOnPass(within, at(3)), false)
})

test('§5.17 a recurrence 14 days before the third pass no longer holds it back', () => {
  const old = decodePointEvent(encodePointEvent('recurrence', null, 'r'), new Date(Date.parse(at(0)) - 14 * 24 * 60 * 60 * 1000 - 1000).toISOString())!
  const history = [old, ...['a', 'b', 'c'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(i))!)]
  assert.equal(graduatesOnPass(history, at(2)), true)
})

test('§5.17 S2b: the same reference passed three times is one piece of evidence and does not graduate', () => {
  const same = [1, 2, 3].map(i => decodePointEvent(encodePointEvent('pass', 'PR #1', `k${i}`), at(i))!)
  assert.equal(graduatesOnPass(same, at(3)), false, 'three passes on PR #1: no graduation')
  const twoSame = [decodePointEvent(encodePointEvent('pass', 'PR #1', 'a'), at(0))!, decodePointEvent(encodePointEvent('pass', 'PR #1', 'b'), at(1))!]
  assert.equal(graduatesOnPass(twoSame, at(2)), false, 'two on the same reference: not a streak of evidence')
})

test('§5.17 S2b: three passes on three different references graduate', () => {
  const distinct = ['PR #1', 'PR #2', 'PR #3'].map((ref, i) => decodePointEvent(encodePointEvent('pass', ref, `k${i}`), at(i))!)
  assert.equal(graduatesOnPass(distinct, at(2)), true)
  const mixed = ['PR #1', 'PR #1', 'PR #2', 'PR #3'].map((ref, i) => decodePointEvent(encodePointEvent('pass', ref, `k${i}`), at(i))!)
  assert.equal(graduatesOnPass(mixed, at(3)), true, 'a repeat older than the last three no longer blocks')
})

test('§5.17 S2b: a pass with no reference is its own evidence and a fail still resets', () => {
  const nulls = ['a', 'b', 'c'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(i))!)
  assert.equal(graduatesOnPass(nulls, at(2)), true, 'three passes without a reference graduate (older verdicts carry none)')
  const reset = ['PR #1', 'PR #2', 'PR #3'].map((ref, i) => decodePointEvent(encodePointEvent(i === 1 ? 'fail' : 'pass', ref, `k${i}`), at(i))!)
  assert.equal(graduatesOnPass(reset, at(2)), false, 'a fail between passes resets the streak')
})

test('§5.17 a lesson graduates once', () => {
  const history = ['a', 'b', 'c'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(i))!)
  assert.equal(graduatesOnPass(history, at(2)), true)
  const graduated = [...history, { ...decodePointEvent(encodePointEvent('graduate', null, 'g'), at(2))!, delta: POINT_RULES.graduate }]
  assert.equal(hasGraduated(graduated), true)
  assert.equal(graduatesOnPass([...graduated, { ...decodePointEvent(encodePointEvent('pass', null, 'd'), at(3))! }], at(3)), false)
})
