import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampPoints, decodePointEvent, encodePointEvent, graduationEvent, graduatesNow, hasGraduated, POINTS_START, POINT_RULES, replayPoints } from '../src/points.ts'

const at = (minutes: number): string => new Date(Date.UTC(2026, 11, 2, 0, minutes)).toISOString()
const row = (kind: 'pass' | 'fail' | 'recurrence' | 'graduate' | 'improvement', key: string, minutes = 0, ref: string | null = null): { origin: string; at: string } =>
  ({ origin: encodePointEvent(kind, ref, key), at: at(minutes) })

test("§5.17 the rules are the owner's table, and recording a wrong lesson is not itself a deduction", () => {
  assert.deepEqual(POINT_RULES, { pass: 3, fail: -5, recurrence: -5, graduate: 10, improvement: 10 })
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

test('§5.17 the total is held between 0 and 100', () => {
  assert.equal(replayPoints([row('fail', 'a'), row('fail', 'b'), row('fail', 'c'), row('fail', 'd'), row('fail', 'e'), row('fail', 'f'), row('fail', 'g'), row('fail', 'h'), row('fail', 'i'), row('fail', 'j'), row('fail', 'k')]).total, 0)
  const many: Array<{ origin: string; at: string }> = []
  for (let i = 0; i < 20; i += 1) many.push(row('improvement', `k${String(i)}`, i))
  assert.equal(replayPoints(many).total, 100)
  assert.equal(clampPoints(Number.NaN), 50)
})

test('§5.17 the total is held at the bound after every event: 20 passes then 3 fails is 85, not 95', () => {
  const rows = [
    ...Array.from({ length: 20 }, (_, i) => row('pass', `pass-${String(i)}`, i)),
    ...Array.from({ length: 3 }, (_, i) => row('fail', `fail-${String(i)}`, 20 + i)),
  ]
  assert.equal(replayPoints(rows).total, 85, 'the passes stop at 100, and each fail then takes its 5')
})

test('§5.17 the lower bound works the same way: 12 fails then 3 passes is 9, not 0', () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, i) => row('fail', `fail-${String(i)}`, i)),
    ...Array.from({ length: 3 }, (_, i) => row('pass', `pass-${String(i)}`, 12 + i)),
  ]
  assert.equal(replayPoints(rows).total, 9, 'the fails stop at 0, and each pass then adds its 3')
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

test('§5.17 graduation needs three owner passes in a row, and fourteen quiet days after the third', () => {
  const history = ['a', 'b', 'c'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(i))!)
  const day = 24 * 60 * 60 * 1000
  assert.equal(graduatesNow(history, new Date(Date.parse(at(2)) + 14 * day - 1).toISOString()), false, 'one tick short of fourteen days: not yet')
  assert.equal(graduatesNow(history, new Date(Date.parse(at(2)) + 14 * day).toISOString()), true, 'fourteen days after the third pass')
  assert.equal(graduatesNow(history.slice(0, 2), new Date(Date.parse(at(1)) + 14 * day).toISOString()), false, 'two passes are not three')
})

test('§5.17 a fail between passes breaks the streak', () => {
  const history = ['a', 'b', 'c', 'd'].map((key, i) => decodePointEvent(encodePointEvent(i === 2 ? 'fail' : 'pass', null, key), at(i))!)
  assert.equal(graduatesNow(history, new Date(Date.parse(at(3)) + 15 * (24 * 60 * 60 * 1000)).toISOString()), false)
})

test('§5.17 a recurrence after the third pass holds graduation back, however old the passes are', () => {
  const history = [...['a', 'b', 'c'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(i))!), decodePointEvent(encodePointEvent('recurrence', 'call-9', 'r'), at(4))!]
  assert.equal(graduatesNow(history, new Date(Date.parse(at(4)) + 20 * (24 * 60 * 60 * 1000)).toISOString()), false, 'the lesson is not quiet: it came back')
  const quietAgain = [...history, ...['d', 'e', 'f'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(5 + i))!)]
  assert.equal(graduatesNow(quietAgain, new Date(Date.parse(at(7)) + 14 * (24 * 60 * 60 * 1000)).toISOString()), true, 'a new streak of three, quiet for fourteen days')
})

test('§5.17 a lesson graduates once, keyed by the lesson', () => {
  const history = ['a', 'b', 'c'].map((key, i) => decodePointEvent(encodePointEvent('pass', null, key), at(i))!)
  const now = new Date(Date.parse(at(2)) + 14 * (24 * 60 * 60 * 1000)).toISOString()
  assert.deepEqual(graduationEvent('lesson-7', history, now), { kind: 'graduate', delta: POINT_RULES.graduate, at: now, ref: 'lesson-7', idempotencyKey: 'graduate-lesson-7' })
  const graduated = [...history, graduationEvent('lesson-7', history, now)!]
  assert.equal(hasGraduated(graduated), true)
  assert.equal(graduationEvent('lesson-7', graduated, now), null, 'already graduated: nothing more to record')
})
