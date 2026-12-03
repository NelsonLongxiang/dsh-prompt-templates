import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orbVisual } from '../src/client/score-orb.ts'

test('orb liquid height is clamped at 0 and 100 and scales in between', () => {
  assert.deepEqual([-7, 0, 53, 100, 112].map(n => orbVisual(null, n).ratio), [0, 0, 0.53, 1, 1])
  assert.equal(orbVisual(null, 0).gray, false, 'zero is a valid empty pool')
})

test('orb delta uses only the previous and next displayed totals', () => {
  assert.deepEqual(orbVisual(50, 53).delta, { direction: 'up', magnitude: 3 })
  assert.deepEqual(orbVisual(53, 48).delta, { direction: 'down', magnitude: 5 })
  assert.deepEqual(orbVisual(99, 105).delta, { direction: 'up', magnitude: 1 })
  assert.equal(orbVisual(50, 50).delta, null)
})

test('missing or non-finite scores look gray, never fake a number or jump from zero', () => {
  for (const total of [null, NaN, Infinity, -Infinity]) {
    assert.deepEqual(orbVisual(50, total), { score: null, ratio: 0, gray: true, delta: null })
    assert.equal(orbVisual(total, 50).delta, null)
  }
})
