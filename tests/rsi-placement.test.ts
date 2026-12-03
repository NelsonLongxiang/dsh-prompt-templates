import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rsiSeat } from '../src/client/rsi-placement.ts'

test('unknown width uses the compact right seat but a hidden composer has no seat', () => {
  for (const width of [null, NaN, Infinity]) assert.equal(rsiSeat(width), 'compact-right')
  for (const width of [0, -1]) assert.equal(rsiSeat(width), null)
})

test('RSI selects exactly one seat as a composer narrows and widens', () => {
  assert.deepEqual([720, 719, 340, 720].map(rsiSeat), ['right', 'dock', 'dock', 'right'])
})
