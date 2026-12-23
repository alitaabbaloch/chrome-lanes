import { expect, test } from 'claude-code/testing'
import { crowd } from './desktop'

test('four busy sessions, three profiles: nothing lands in the wrong one (7)', { timeoutMs: 50_000 }, async ($, on) => {
  const { sent, wrong, refused } = await crowd($, on, 7, false)
  expect(wrong).toEqual([])
  expect(sent + refused.length).toBe(20)
  expect(refused.length).toBeLessThan(3)
})

test('the same crowd without the mod does go wrong (so this test can see it)', { timeoutMs: 50_000 }, async ($, on) => {
  const { sent, wrong } = await crowd($, on, 7, true)
  expect(sent).toBe(20)
  expect(wrong.length).toBeGreaterThan(0)
})
