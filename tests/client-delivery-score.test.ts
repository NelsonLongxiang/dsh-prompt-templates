import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deliveryDefault, deliveryExperience, latestCompletedTurn, nextDeliveryDefault, type ExperienceEntry } from '../src/client/delivery-experience.ts'
const item = (score?: 1 | 2 | 3 | 4 | 5, i = 0, rework = 0, source: string | undefined = 'browser-owner'): ExperienceEntry => ({ deliverableId: String(i).padStart(3, '0'), at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), rework, ...(score === undefined ? {} : { ownerScore: score }), ...(source === undefined ? {} : { scoredBy: source }) })

test('red replay clips at 100 before a later deduction: seven fives then one is 75', () => {
  const rows = [...Array.from({ length: 7 }, (_, i) => item(5, i)), item(1, 7)]
  assert.equal(deliveryExperience([...rows].reverse()), 75)
  assert.equal(deliveryExperience(rows), 75, 'reading again does not accumulate')
})
test('red replay clips at zero before a later gain: three ones then five is 8', () => {
  assert.equal(deliveryExperience([item(1, 0), item(1, 1), item(1, 2), item(5, 3)]), 8)
})
test('each delivery applies rework before its current valid score', () => {
  assert.equal(deliveryExperience([item(4, 0, 2)]), 44)
  assert.equal(deliveryExperience([item(undefined, 0, 12)]), 0)
  assert.equal(deliveryExperience([item(5, 0, 12)]), 8, 'the rating follows the rework floor')
  assert.equal(deliveryExperience([item(undefined, 0, Number.MAX_SAFE_INTEGER)]), 0, 'remaining negative rounds at zero do not require unbounded work')
})
test('only owner or nonempty delegate identities contribute ratings, while rework still deducts', () => {
  assert.equal(deliveryExperience([{ ...item(5), scoredBy: undefined }]), 50)
  assert.equal(deliveryExperience([item(5, 0, 2, 'agent')]), 40)
  assert.equal(deliveryExperience([item(5, 0, 0, 'delegate:')]), 50)
  assert.equal(deliveryExperience([item(5, 0, 0, 'delegate:reviewer')]), 58)
  assert.equal(deliveryExperience([]), 50)
})
test('at ties use the complete id, and replacing a rating recomputes instead of adding another event', () => {
  const rows = [...Array.from({ length: 7 }, (_, i) => ({ ...item(5, i), at: item().at })), { ...item(1, 7), at: item().at }]
  assert.equal(deliveryExperience(rows.reverse()), 75)
  assert.equal(deliveryExperience([item(4)]), 54)
  assert.equal(deliveryExperience([item(2)]), 32)
})
test('S5: default delivery pass starts at exactly 72 hours, only on an unrated zero-rework row', () => {
  const row = item(), due = Date.parse(row.at) + 72 * 60 * 60 * 1000
  assert.equal(nextDeliveryDefault([row], due - 1), due)
  assert.equal(deliveryDefault(row, due - 1), 'pending')
  assert.equal(deliveryExperience([row], due - 1), 50)
  assert.equal(nextDeliveryDefault([row], due), undefined)
  assert.equal(deliveryDefault(row, due), 'pass')
  assert.equal(deliveryExperience([row], due), 52)
  assert.equal(deliveryExperience([{ ...row, rework: 1 }], due), 45)
  assert.equal(deliveryExperience([{ ...row, ownerScore: 4 }], due), 54, 'owner rating replaces +2')
})

test('the target-neutral chat timeline selects one last closed turn, ignoring open and unloaded boundaries', () => {
  const timeline = { turnOrder: [1, 2, 3, 4], turns: new Map([[1, { status: 'closed' }], [2, { status: 'closed' }], [3, { status: 'open' }], [4, { status: 'unknown' }]]) }
  assert.equal(latestCompletedTurn(timeline as any), 2)
  assert.equal(latestCompletedTurn(undefined), null)
  assert.equal(latestCompletedTurn({ turnOrder: [], turns: new Map() }), null)
})
