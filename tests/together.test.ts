import { expect, test } from 'claude-code/testing'
import { call, desktop, PERSONAL, run, WORK } from './desktop'

test('nothing is sent while an action on another profile is still running', { timeoutMs: 40_000 }, async ($, on) => {
  const { clock, seen, settle } = desktop(on, {
    runMs: e => (e.agentId === 'a' ? 90_000 : 500),
  })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  const t0 = clock.now()
  const long = call($, 'computer', { action: 'wait', tabId: 1, agentId: 'a', tool_use_id: 'long' })
  await clock.advance(1000)
  const short = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'short' })
  await settle([long, short])
  expect(seen.sent.map(s => [s.id, s.to])).toEqual([['long', WORK], ['short', PERSONAL]])
  expect((seen.sent[1]?.at ?? 0) - t0).toBeGreaterThan(90_000)
  expect((seen.sent[1]?.at ?? 0) - t0).toBeLessThan(96_000)
})

test('an action the app sends late still goes to its own profile', { timeoutMs: 40_000 }, async ($, on) => {
  // The app may first reconnect, wait for a dropped profile, or ask about the site.
  const { clock, seen, settle } = desktop(on, { preSendMs: () => 50_000, runMs: () => 500 })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  const slow = call($, 'computer', { action: 'key', tabId: 1, agentId: 'a', tool_use_id: 'slow' })
  await clock.advance(3_000)
  const other = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'other' })
  await settle([slow, other])
  expect(seen.sent.map(s => [s.id, s.to])).toEqual([['slow', WORK], ['other', PERSONAL]])
})

test('a slow change of profile keeps the others out until it is done', { timeoutMs: 40_000 }, async ($, on) => {
  // The app may wait for a click on its card before it changes the profile.
  let isSlow = false
  const { clock, seen, settle } = desktop(on, {
    pickMs: () => (isSlow ? 50_000 : 300),
    preSendMs: () => 2_000,
    runMs: () => 500,
  })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  isSlow = true
  const slow = call($, 'computer', { action: 'key', tabId: 1, agentId: 'a', tool_use_id: 'slow' })
  await clock.advance(2_000)
  isSlow = false
  const other = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'other' })
  await settle([slow, other])
  expect(seen.sent.map(s => [s.id, s.to])).toEqual([['slow', WORK], ['other', PERSONAL]])
})

test('the turn stays while the action runs, even when no wait can be started', { timeoutMs: 40_000 }, async ($, on) => {
  let isLow = false
  const { clock, seen, settle } = desktop(on, {
    preSendMs: () => 50_000,
    runMs: () => 500,
    canWait: () => !isLow,
  })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  isLow = true
  const slow = call($, 'computer', { action: 'key', tabId: 1, agentId: 'a', tool_use_id: 'slow' })
  await clock.advance(3_000)
  const other = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'other' })
  await settle([slow, other])
  expect(seen.sent.map(s => [s.id, s.to])).toEqual([['slow', WORK], ['other', PERSONAL]])
})

test('a turn lost on the way is reported, a turn kept is not', { timeoutMs: 40_000 }, async ($, on) => {
  const { clock, settle, kept } = desktop(on, { runMs: () => 20_000 })
  await settle([call($, 'select_browser', { deviceId: WORK })])
  const [fine] = await settle([run($, 'computer', { action: 'key', tabId: 1 })])
  expect(fine.context).toBe(undefined)
  const lost = run($, 'computer', { action: 'key', tabId: 1 })
  await clock.advance(3_000)
  // What a computer that slept for a while leaves behind: my turn has run out.
  kept.set('turns', { value: { held: [], waiting: [] }, version: 1_000 })
  const [r] = await settle([lost])
  expect(r.text).toBe('ok')
  expect((r.context ?? []).join(' ')).toMatch(/lost its hold on Chrome/)
})

test('two sessions on the same profile work side by side', async ($, on) => {
  const { seen, settle } = desktop(on, { runMs: () => 20_000 })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'b' })])
  await settle([
    call($, 'computer', { action: 'wait', tabId: 1, agentId: 'a', tool_use_id: 'a1' }),
    call($, 'computer', { action: 'wait', tabId: 2, agentId: 'b', tool_use_id: 'b1' }),
  ])
  expect(seen.most).toBe(2)
})

test('a session that died while holding the turn frees it by itself', { timeoutMs: 40_000 }, async ($, on) => {
  const { seen, settle, clock } = desktop(on, {
    store: { turns: { held: [{ id: 'dead', device: WORK, until: 1_050_000 }], waiting: [
      { id: 'dead2', device: WORK, since: 1, seen: 999_999 } ] } },
  })
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'x' })])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL])
  expect(clock.now()).toBeGreaterThan(1_050_000)
})

test('what a wrong clock left behind blocks nobody', async ($, on) => {
  const { seen, settle, clock } = desktop(on, {
    store: { turns: { held: [{ id: 'old', device: WORK, until: 90_000_000 }], waiting: [
      { id: 'old2', device: WORK, since: 1, seen: 90_000_000 } ] } },
  })
  const t0 = clock.now()
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'x' })])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL])
  expect(clock.now() - t0).toBeLessThan(10_000)
})

test('after ten minutes in the queue nothing is done, and Claude reads why', { timeoutMs: 60_000 }, async ($, on) => {
  const { clock, seen, settle } = desktop(on, {
    runMs: e => (e.agentId === 'a' ? 620_000 : 500),
  })
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  const t0 = clock.now()
  const long = call($, 'computer', { action: 'wait', tabId: 1, agentId: 'a', tool_use_id: 'long' })
  await clock.advance(1000)
  const [r] = await settle([call($, 'computer', { action: 'key', tabId: 2, agentId: 'b' })])
  expect(r.deny ?? r.text).toMatch(/kept Chrome busy for 10 minutes/)
  expect(clock.now() - t0).toBeLessThan(610_000)
  await settle([long])
  expect(seen.sent.map(s => s.id)).toEqual(['long'])
})
