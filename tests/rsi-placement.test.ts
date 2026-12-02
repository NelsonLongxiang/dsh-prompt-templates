import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rsiSeat } from '../src/client/rsi-placement.ts'

test('RSI badges stay hidden until the composer has a usable width', () => {
  for (const width of [null, 0, -1, NaN, Infinity]) assert.equal(rsiSeat(width), null)
})

test('RSI selects exactly one seat as a composer narrows and widens', () => {
  assert.deepEqual([720, 719, 340, 720].map(rsiSeat), ['right', 'dock', 'dock', 'right'])
})
