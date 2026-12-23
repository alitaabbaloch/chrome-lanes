import { expect, test } from 'claude-code/testing'
import { call, desktop, PERSONAL, CLIENT, run, WORK } from './desktop'

test('without a pick nothing runs, and Claude reads the names', async ($, on) => {
  const { seen, settle } = desktop(on)
  const [r] = await settle([call($, 'navigate', { url: 'https://x.com', tabId: 1 })])
  expect(r.deny ?? r.text).toMatch(/has not picked a Chrome profile/)
  expect(r.deny ?? r.text).toMatch(/Personal Profile .*Family/)
  expect(seen.sent.length).toBe(0)
  expect(seen.picks.length).toBe(0)
})

test('right after the install Claude is sent to the setup, and sees who has no name', async ($, on) => {
  const { seen, settle } = desktop(on, { file: null })
  const [r] = await settle([call($, 'navigate', { url: 'https://x.com', tabId: 1 })])
  expect(r.deny ?? r.text).toMatch(/No names saved yet .*chrome-lanes:setup/)
  expect(seen.sent.length).toBe(0)
  const [l] = await settle([run($, 'list_connected_browsers')])
  expect((l.context ?? []).join('\n')).toMatch(/NO NAME YET: aaaaaaaa.*\n.*NO NAME YET: dddddddd/)
})

test('a pick shows the profile, and later calls go there', async ($, on) => {
  const { seen, settle } = desktop(on)
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  expect(seen.active).toBe(PERSONAL)
  expect(seen.labels).toEqual(['Chrome: Personal Profile (shared connection)'])
  seen.active = WORK // another part of the app takes Chrome away
  await settle([call($, 'navigate', { url: 'https://x.com', tabId: 1, tool_use_id: 'n1' })])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL])
})

test('a name is answered with its deviceId, words around it or not', async ($, on) => {
  const { seen, settle } = desktop(on)
  for (const [name, deviceId] of [
    ['the Family Chrome', PERSONAL],
    ['personal', PERSONAL],
    ['bbbbbbbb', PERSONAL],
    [PERSONAL.toUpperCase(), PERSONAL],
    ['Acme Corp browser', WORK],
  ] as const) {
    const [r] = await settle([call($, 'select_browser', { deviceId: name })])
    expect(r.deny ?? r.text).toContain(`repeat this call with deviceId "${deviceId}"`)
  }
  expect(seen.tries).toBe(0)
})

test('auto mode sees each call exactly as Claude wrote it', async ($, on) => {
  const { seen, settle } = desktop(on)
  for (const deviceId of ['family', PERSONAL]) {
    await settle([call($, 'select_browser', { deviceId })])
  }
  expect(seen.asked.map(a => a.deviceId)).toEqual([PERSONAL])
  expect(seen.active).toBe(PERSONAL)
})

test('a name that slips past the first step changes nothing', async ($, on) => {
  const { seen, settle } = desktop(on)
  const [r] = await settle([run($, 'select_browser', { deviceId: 'Family' })])
  expect(r.deny ?? r.text).toMatch(/has not picked a Chrome profile/)
  expect([seen.tries, seen.labels.length]).toEqual([0, 0])
})

test('a position, an empty name or a name two profiles share picks nothing', async ($, on) => {
  const twice = JSON.stringify({ profiles: [
    { name: 'One', deviceId: WORK, aliases: ['Shop'] },
    { name: 'Two', deviceId: PERSONAL, aliases: ['shop'] },
  ] })
  const { seen, settle } = desktop(on, { file: twice })
  for (const deviceId of ['Browser 1', 'the browser', '', 'Shop']) {
    const [r] = await settle([call($, 'select_browser', { deviceId })])
    expect(r.deny ?? r.text).toMatch(/No single Chrome profile is called/)
  }
  expect(seen.picks.length).toBe(0)
})

test('the "Browser 2" of the app is never taken for a "Profile 2"', async ($, on) => {
  const file = JSON.stringify({ profiles: [{ name: 'Profile 2', deviceId: WORK }] })
  const { seen, settle } = desktop(on, { file })
  for (const deviceId of ['Browser 2', 'the browser 2', 'Chrome Browser #2']) {
    const [r] = await settle([call($, 'select_browser', { deviceId })])
    expect(r.deny ?? r.text).toMatch(/No single Chrome profile is called/)
  }
  const [r] = await settle([call($, 'select_browser', { deviceId: 'profile 2' })])
  expect(r.deny ?? r.text).toContain(`repeat this call with deviceId "${WORK}"`)
  expect(seen.tries).toBe(0)
})

test('a pick says how long it lasts and what the profile is for', async ($, on) => {
  const { settle } = desktop(on)
  const [r] = await settle([run($, 'select_browser', { deviceId: PERSONAL })])
  const read = (r.context ?? []).join(' ')
  expect(read).toMatch(/From now on every Chrome call here goes to "Personal Profile"/)
  expect(read).toMatch(/Use this profile for: private mail/)
})

test('a wrong name is refused with the list', async ($, on) => {
  const { seen, settle } = desktop(on)
  const [r] = await settle([call($, 'select_browser', { deviceId: 'Famly' })])
  expect(r.deny ?? r.text).toMatch(/No single Chrome profile is called "Famly"/)
  expect(seen.picks.length).toBe(0)
})

test('the list of browsers comes with names, and says which has none', async ($, on) => {
  const { settle } = desktop(on)
  const [r] = await settle([run($, 'list_connected_browsers')])
  const read = (r.context ?? []).join('\n')
  expect(read).toMatch(/Work \(aaaaaaaa/)
  expect(read).toMatch(/Personal Profile .*NOT CONNECTED NOW/)
  expect(read).toMatch(/NO NAME YET: dddddddd/)
  expect(read).toMatch(/this session has not picked a profile yet/)
})

test('a broken names file still takes deviceIds', async ($, on) => {
  const { seen, settle } = desktop(on, { file: '{oops' })
  const [r] = await settle([run($, 'select_browser', { deviceId: PERSONAL })])
  expect(seen.active).toBe(PERSONAL)
  expect((r.context ?? []).join(' ')).toMatch(/no name yet/)
})

test('a names file saved by a Windows editor is read too', async ($, on) => {
  const file = '\uFEFF' + JSON.stringify({ profiles: [{ name: 'Work', deviceId: WORK }] })
  const { settle } = desktop(on, { file })
  const [r] = await settle([call($, 'select_browser', { deviceId: 'work' })])
  expect(r.deny ?? r.text).toContain(`repeat this call with deviceId "${WORK}"`)
})

test('a subagent may use another profile without moving the main session', async ($, on) => {
  const { seen, settle } = desktop(on)
  await settle([call($, 'select_browser', { deviceId: WORK })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'sub' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: 'main' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, agentId: 'sub', tool_use_id: 'sub1' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, agentId: 'other', tool_use_id: 'oth' })])
  expect(seen.sent.map(s => s.to)).toEqual([WORK, PERSONAL, WORK])
})

test('an agent started by a subagent works in the profile of that subagent', async ($, on) => {
  const { seen, settle } = desktop(on, { parents: { child: 'sub', sub: 'top' } })
  await settle([call($, 'select_browser', { deviceId: WORK })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL, agentId: 'top' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, agentId: 'child', tool_use_id: '1' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '2' })])
  expect(seen.sent.map(s => s.to)).toEqual([PERSONAL, WORK])
})

test('a subagent stays in the profile it began in when the session changes its own', async ($, on) => {
  const { seen, settle } = desktop(on)
  await settle([call($, 'select_browser', { deviceId: WORK })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, agentId: 'sub', tool_use_id: '1' })])
  await settle([call($, 'select_browser', { deviceId: PERSONAL })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, agentId: 'sub', tool_use_id: '2' })])
  await settle([call($, 'computer', { action: 'key', tabId: 1, tool_use_id: '3' })])
  expect(seen.sent.map(s => s.to)).toEqual([WORK, WORK, PERSONAL])
})

test('a resumed session shows its profile again', async ($, on) => {
  const { seen, settle } = desktop(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await settle([call($, 'select_browser', { deviceId: CLIENT })])
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const label = 'Chrome: Client (shared connection)'
  expect(seen.labels).toEqual([label, label])
})
