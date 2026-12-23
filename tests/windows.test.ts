import { expect, test } from 'claude-code/testing'
import { call, desktop, PERSONAL, WORK } from './desktop'

test('on Windows too, a session reads the names and waits for its turn', { timeoutMs: 40_000 }, async ($, on) => {
  const { clock, seen, settle } = desktop(on, {
    isWindows: true,
    runMs: e => (e.agentId === 'a' ? 60_000 : 500),
  })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  const files = [...seen.files].map(f => f.replaceAll('\\', '/').replace(/^[A-Z]:/, ''))
  expect(files).toEqual(['/windows/me/.claude/chrome-lanes.json'])
  const t0 = clock.now()
  const long = call($, 'computer', { action: 'wait', tabId: 1, agentId: 'a', tool_use_id: 'long' })
  await clock.advance(1_000)
  const short = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'short' })
  await settle([long, short])
  expect(seen.sent.map(s => [s.id, s.to])).toEqual([['long', WORK], ['short', PERSONAL]])
  expect((seen.sent[1]?.at ?? 0) - t0).toBeGreaterThan(60_000)
  expect((seen.sent[1]?.at ?? 0) - t0).toBeLessThan(70_000)
})

test('a Linux without /bin/sleep waits just as long', { timeoutMs: 40_000 }, async ($, on) => {
  const { clock, seen, settle } = desktop(on, {
    waitsWith: 'sleep',
    runMs: e => (e.agentId === 'a' ? 60_000 : 500),
  })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  const t0 = clock.now()
  const long = call($, 'computer', { action: 'wait', tabId: 1, agentId: 'a', tool_use_id: 'long' })
  await clock.advance(1_000)
  const short = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'short' })
  await settle([long, short])
  expect(seen.sent.map(s => s.id)).toEqual(['long', 'short'])
  expect((seen.sent[1]?.at ?? 0) - t0).toBeGreaterThan(60_000)
  expect((seen.sent[1]?.at ?? 0) - t0).toBeLessThan(66_000)
})
