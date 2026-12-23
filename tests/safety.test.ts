import { expect, test } from 'claude-code/testing'
import { call, desktop, PERSONAL, WORK } from './desktop'

test('a closed profile is refused, never replaced by another', async ($, on) => {
  const { seen, settle } = desktop(on, { connected: [WORK] })
  const [p] = await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  expect(p.deny ?? p.text).toMatch(/"Personal Profile" could not be made active/)
  const [r] = await settle([call($, 'computer', { action: 'key', tabId: 1 })])
  expect(r.deny ?? r.text).toMatch(/could not be made active/)
  expect(seen.sent.length).toBe(0)
})

test('a "no" to the change of profile is final: nobody is asked twice', async ($, on) => {
  const refusal = 'Permission denied by user. The user declined this browser.'
  const { seen, settle } = desktop(on, { refusal })
  const [r] = await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  expect(r.deny ?? r.text).toMatch(/The user declined this browser/)
  expect(seen.tries).toBe(1)
})

test('switch_browser is refused', async ($, on) => {
  const { settle } = desktop(on)
  const [r] = await settle([call($, 'switch_browser')])
  expect(r.deny ?? r.text).toMatch(/switch_browser is turned off/)
})

test('paused: the mod steps aside', async ($, on) => {
  const { seen, settle } = desktop(on, { file: '{"paused": true}' })
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'p' })])
  expect(seen.sent.length).toBe(1)
  expect(seen.picks.length).toBe(0)
})

test('a profile that drops for a moment is waited for, not replaced', async ($, on) => {
  let left = 2
  const { seen, settle } = desktop(on, { isAway: () => left-- > 0 })
  const [r] = await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  expect(r.isError).toBe(undefined)
  expect(seen.active).toBe(PERSONAL)
})

test('the action never runs twice when the mod itself fails after it', { timeoutMs: 20_000 }, async ($, on) => {
  let hasRun = false
  let failures = 0
  const { seen, settle } = desktop(on, {
    runMs: () => {
      hasRun = true
      return 500
    },
    // From the action on the turn cannot be given back.
    onStore: () => {
      if (hasRun) {
        failures++
        throw new Error('disk full')
      }
    },
  })
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  const [r] = await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'once' })])
  expect(failures).toBeGreaterThan(0)
  expect(seen.sent.map(s => s.id)).toEqual(['once'])
  expect(r.text).toBe('ok')
})

test('a broken turns file refuses within a minute instead of hanging', { timeoutMs: 20_000 }, async ($, on) => {
  let isBroken = false
  const { seen, settle, clock } = desktop(on, {
    onStore: () => {
      if (isBroken) throw new Error('disk error')
    },
  })
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  isBroken = true
  const t0 = clock.now()
  const [r] = await settle([call($, 'computer', { action: 'key', tabId: 1 })])
  expect(r.deny ?? r.text).toMatch(/turns file of chrome-lanes failed/)
  expect(r.deny ?? r.text).toMatch(/README of the plugin chrome-lanes says how to pause it/)
  expect(clock.now() - t0).toBeLessThan(60_000)
  expect(seen.sent.length).toBe(0)
})
