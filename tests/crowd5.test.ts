import { expect, test } from 'claude-code/testing'
import { crowd } from './desktop'

test('four busy sessions, three profiles: nothing lands in the wrong one (4242)', { timeoutMs: 50_000 }, async ($, on) => {
  const { sent, wrong, refused } = await crowd($, on, 4242, false)
  expect(wrong).toEqual([])
  expect(sent + refused.length).toBe(20)
  expect(refused.length).toBeLessThan(3)
})
