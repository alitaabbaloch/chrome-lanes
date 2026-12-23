import { expect, test } from 'claude-code/testing'
import { call, describe, desktop, PERSONAL, run, WORK, T } from './desktop'

// A session with a connection to Chrome of its own ('stdio'), not the app's ('sdk').
const busy = {
  turns: { held: [{ id: 'other', device: WORK, until: 9_000_000 }], waiting: [] },
}

test('with a connection of its own a session waits for no other session', async ($, on) => {
  const { clock, seen, settle, kept } = desktop(on, { store: busy })
  await describe($, 'stdio')
  const t0 = clock.now()
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'x' })])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL])
  expect(clock.now() - t0).toBeLessThan(10_000)
  // The file all sessions share stays as it was.
  expect(kept.get('turns')).toEqual({ value: busy.turns, version: 1 })
})

test('on the connection of the app it does wait', { timeoutMs: 40_000 }, async ($, on) => {
  const store = { turns: { held: [{ id: 'other', device: WORK, until: 1_060_000 }], waiting: [] } }
  const { clock, seen, settle } = desktop(on, { store })
  await describe($, 'stdio')
  await describe($, 'sdk')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'x' })])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL])
  expect(clock.now()).toBeGreaterThan(1_060_000)
})

test('its own agents on two profiles still take turns', { timeoutMs: 40_000 }, async ($, on) => {
  const { clock, seen, settle } = desktop(on, { preSendMs: () => 20_000, runMs: () => 500 })
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: WORK, agentId: 'a' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'b' })])
  const slow = call($, 'computer', { action: 'key', tabId: 1, agentId: 'a', tool_use_id: 'slow' })
  await clock.advance(3_000)
  const other = call($, 'computer', { action: 'key', tabId: 2, agentId: 'b', tool_use_id: 'other' })
  await settle([slow, other])
  expect(seen.sent.map(s => [s.id, s.to])).toEqual([['slow', WORK], ['other', PERSONAL]])
})

test('a profile still in use is not picked again; one that was lost is', async ($, on) => {
  const { seen, settle } = desktop(on)
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  const after = seen.picks.length
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '1' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '2' })])
  expect(seen.picks.length).toBe(after)
  seen.active = undefined // the network dropped
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '3' })])
  seen.active = WORK // it came back on what another session picked last
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '4' })])
  expect(seen.picks.slice(after)).toEqual([PERSONAL, PERSONAL])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL, PERSONAL, PERSONAL, PERSONAL])
})

test('the page of the tab is looked up in the right profile, before anyone is asked', async ($, on) => {
  const { seen, settle } = desktop(on)
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  seen.active = WORK // the network dropped: back on what another session picked last
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '1' })])
  const { tool, active } = seen.asked[seen.asked.length - 1] ?? {}
  expect([tool, active]).toEqual([`${T}computer`, PERSONAL])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL])
})

test('a closed profile is refused before anyone is asked', async ($, on) => {
  let isGone = false
  const { seen, settle } = desktop(on, { isAway: () => isGone })
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  isGone = true
  seen.active = undefined
  const asked = seen.asked.length
  const [r] = await settle([call($, 'computer', { action: 'key', tabId: 1 })])
  expect(r.deny ?? r.text).toMatch(/"Personal Profile" could not be made active/)
  expect(seen.asked.length).toBe(asked)
  expect(seen.sent.length).toBe(0)
})

test('a page check that fails refuses; it does not let the call through', async ($, on) => {
  let reads = -Infinity
  const { seen, settle } = desktop(on)
  on('state.get', { plugin: 'chrome-lanes', key: 'pin' }, (_, e, next) => {
    if (++reads === 2) return { deny: 'boom' } as never
    return next(e)
  })
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  reads = 0
  const [r] = await settle([call($, 'computer', { action: 'key', tabId: 1 })])
  expect(r.deny ?? r.text).toMatch(/chrome-lanes failed: .*boom/)
  expect(seen.sent.length).toBe(0)
})

test('a call keeps its turn where it took it when the connection changes', { timeoutMs: 40_000 }, async ($, on) => {
  const { clock, settle } = desktop(on, { runMs: () => 12_000 })
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  const long = run($, 'computer', { action: 'key', tabId: 1 })
  await clock.advance(3_000)
  await describe($, 'sdk') // the app's connection takes over in the middle
  const [r] = await settle([long])
  expect([r.text, r.context]).toEqual(['ok', undefined])
})

test('the label says whose connection it is, and follows a change', async ($, on) => {
  const { seen, settle } = desktop(on)
  await describe($, 'stdio')
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  await describe($, 'sdk')
  expect(seen.labels).toEqual([
    'Chrome: Personal Profile (own connection)',
    'Chrome: Personal Profile (shared connection)',
  ])
})

const composed = async ($: any, tools: string[]): Promise<string> => {
  const { sections } = await $.prompt.compose({
    model: 'm', promptModel: 'm', surfaces: [], tools, outputStyle: null, traits: [],
  })
  return sections.map((s: { text: string }) => s.text).join('\n')
}

test('a session with Chrome reads the names, and the line of the user, from the start', async ($, on) => {
  const file = JSON.stringify({
    note: 'Chrome is my default browser.',
    profiles: [{ name: 'Personal Profile', deviceId: PERSONAL, aliases: ['Family'], use: 'private mail' }],
  })
  desktop(on, { file })
  on('prompt.compose', () => ({ sections: [{ id: 'intro', scope: 'shared', text: 'INTRO' }] }))
  const read = await composed($, ['Bash', `${T}computer`])
  expect(read).toMatch(/^INTRO/)
  expect(read).toMatch(/the user has several Chrome profiles/)
  // The app's switch is the user's: no text may talk a session out of it.
  expect(read).not.toMatch(/switched off/)
  expect(read).toMatch(/Chrome is my default browser\./)
  expect(read).toMatch(/Personal Profile .*Family.*private mail/)
  expect(await composed($, ['Bash'])).toBe('INTRO')
})

test('paused: no note either', async ($, on) => {
  desktop(on, { file: '{"paused": true}' })
  on('prompt.compose', () => ({ sections: [{ id: 'intro', scope: 'shared', text: 'INTRO' }] }))
  expect(await composed($, [`${T}computer`])).toBe('INTRO')
})
