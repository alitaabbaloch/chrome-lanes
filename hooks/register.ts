// Each session works in the Chrome profile it picked, whatever other sessions
// do. A connection to Chrome has ONE active profile, so each Chrome action waits
// for its turn, makes its session's own profile active, runs, and lets go when it
// has ended. The desktop app's connection is shared by all sessions; a session
// with one of its own waits for nobody else. No pick yet: the action is refused.
// How to take it out again: README.md

import type { EngineInterface, Register, ToolCallResult } from 'claude-code'
import type { Pin } from '../types'
import {
  FILE,
  findProfile,
  listProfiles,
  parseRegistry,
  type Found,
  type Registry,
} from './names'
import {
  askTurn,
  dropTurn,
  keepTurn,
  ownTurns,
  stopWaiting,
  type Turns,
  type TurnsFile,
} from './turns'

const SERVER = 'claude-in-chrome'
const PREFIX = 'mcp__claude-in-chrome__'
const CHROME = /^mcp__claude-in-chrome__/
/** This mod's name, as `next.origin` gives it for the mod's own calls. */
const SELF = 'chrome-lanes'

/** A turn ends after this unless renewed, so a session that died frees Chrome. */
const HOLD_MS = 30_000
/** The longest an action waits for its turn, all tries together. */
const MAX_WAIT_MS = 600_000

const SWITCH_OFF =
  'switch_browser is turned off: it waits for a click in Chrome and can move other ' +
  'sessions. Nothing was done. Use select_browser instead, with a deviceId from ' +
  'this list.\n'
const LOST =
  'Warning from chrome-lanes: this call lost its hold on Chrome before it ended ' +
  '(the computer slept, something stalled, or it ran for over ten minutes). Part of it ' +
  'may have gone to another Chrome profile, or not have run. Check the page before ' +
  'you go on.'
const WAY_OUT =
  ' Nothing was done. If this keeps happening, tell the user: the README of the ' +
  'plugin chrome-lanes says how to pause it or take it out.'

/**
 * True when this session has its own connection to Chrome. The desktop app's is
 * one for all sessions ('sdk'). Not known yet counts as that: waiting for other
 * sessions is slower, never wrong.
 */
let isOwn = false
const own = ownTurns()
const sharedTurns = ($: EngineInterface): TurnsFile => ({
  read: () => $.store.get('turns', { isVersioned: true }),
  write: async (turns, version) =>
    (await $.store.set('turns', turns, { ifVersion: version })).isSet,
})

/** One call in the turns. Whose connection it uses is settled once, at its start. */
type Me = { id: string; signal: AbortSignal; isOwn: boolean; file: TurnsFile }

type Call = { tool: string; tool_use_id?: string; agentId?: string } & Record<
  string,
  unknown
>

/** Why something failed: an Error, or what Claude Code says about a failed hook. */
const reason = (err: unknown): string => {
  const { message, kind } = (err ?? {}) as { message?: string; kind?: string }
  return message ?? (kind === 'timeout' ? 'it took too long' : String(err))
}

/** The folder of Windows itself; undefined on any other system. */
const windowsFolder = ($: EngineInterface) => $.env.get('SystemRoot')

/**
 * A wait that does not use up the hook's own time, as a timer would. Not every Linux
 * has /bin/sleep. Windows has no sleep: there the computer pings itself, and each ping
 * after the first takes a second. By its full path, as Windows would otherwise look for
 * the program in the project's folder first.
 */
async function pause($: EngineInterface, seconds: number): Promise<void> {
  const windows = await windowsFolder($)
  const pings = String(1 + Math.ceil(seconds))
  const ways = windows
    ? [[`${windows}\\System32\\PING.EXE`, '-n', pings, '127.0.0.1']]
    : [['/bin/sleep', String(seconds)], ['sleep', String(seconds)]]
  // A ping takes too long for a moment.
  const isLongEnough = !windows || seconds >= 0.1
  for (const way of isLongEnough ? ways : []) {
    try {
      if ((await $.process.run(way)).exitCode === 0) return
    } catch {
      // This computer does not have it.
    }
  }
  await $.clock.sleep(seconds * 1_000).catch(() => {})
}

async function readRegistry($: EngineInterface): Promise<Registry> {
  try {
    const windows = await windowsFolder($)
    const home = windows ? await $.env.get('USERPROFILE') : await $.env.get('HOME')
    if (!home) throw new Error('no home folder')
    return parseRegistry(await $.fs.read(`${home}${FILE.slice(1)}`))
  } catch {
    return { profiles: [], note: '', isPaused: false, problem: 'it is missing' }
  }
}

const pinOf = async ($: EngineInterface, agentId = 'main'): Promise<Pin | undefined> =>
  (await $.state.get({ plugin: 'chrome-lanes', key: 'pin', id: agentId })).value

/** The pick of the nearest agent above this one that has one; the session's last. */
async function pinAbove(
  $: EngineInterface,
  agentId: string | undefined,
): Promise<Pin | undefined> {
  if (agentId !== undefined) {
    const agents = await $.agent.list().catch(() => [])
    const parentOf = (id: string) => agents.find(a => a.id === id)?.parentId
    let up = parentOf(agentId)
    for (let n = 0; up !== undefined && n < 8; n++) {
      const pin = await pinOf($, up)
      if (pin !== undefined) return pin
      up = parentOf(up)
    }
  }
  return pinOf($)
}

async function savePin($: EngineInterface, agentId: string | undefined, pin: Pin) {
  await $.state.set(
    { plugin: 'chrome-lanes', key: 'pin', id: agentId ?? 'main' },
    { name: pin.name, deviceId: pin.deviceId },
    { lasts: 'transcript' },
  )
  if (agentId === undefined) showPin($, pin)
}

/** The session's profile, and whether it shares its connection with others. */
const showPin = ($: EngineInterface, pin: Pin | undefined): void => {
  if (pin === undefined) return
  $.ui.status(`Chrome: ${pin.name} (${isOwn ? 'own' : 'shared'} connection)`)
}

/** Changes the turns; false when `change` answers undefined. */
async function editTurns(
  $: EngineInterface,
  me: Me,
  change: (stored: unknown, now: number) => Turns | undefined,
): Promise<boolean> {
  for (let tries = 0; tries < 20; tries++) {
    try {
      const now = await $.clock.now()
      const { value, version } = await me.file.read()
      const turns = change(value, now)
      if (turns === undefined) return false
      if (await me.file.write(turns, version)) return true
    } catch {
      // Another session is writing the file: try again.
    }
    await pause($, 0.05)
  }
  return false
}

/**
 * Ends my turn; false when it had already ended. After Stop the app may still
 * send what it was given, so then the turn is kept and runs out by itself.
 */
async function leave($: EngineInterface, me: Me): Promise<boolean> {
  let wasHeld = false
  await editTurns($, me, (stored, now) => {
    const kept = keepTurn(stored, me.id, now, HOLD_MS)
    wasHeld = kept !== undefined
    return me.signal.aborted ? kept : dropTurn(stored, me.id, now)
  })
  return wasHeld
}

/** Waits for this profile's turn. Answers why not, or nothing once held. */
async function takeTurn(
  $: EngineInterface,
  me: Me,
  device: string,
  deadline: number,
): Promise<string | undefined> {
  const { id, signal } = me
  const since = await $.clock.now()
  let seen = -Infinity
  let failures = 0
  for (;;) {
    const now = await $.clock.now()
    if (signal.aborted || now > deadline) {
      await editTurns($, me, stored => stopWaiting(stored, id, now))
      return signal.aborted
        ? 'Stopped while waiting for Chrome. Nothing was done.'
        : 'Sessions on other Chrome profiles kept Chrome busy for 10 minutes, so ' +
            'nothing was done. Try the same call again.'
    }
    try {
      const { value, version } = await me.file.read()
      const { turns, isGranted } = askTurn(value, { id, device, since }, now, HOLD_MS)
      if (isGranted || now - seen > 1_500) {
        const isSet = await me.file.write(turns, version)
        if (isSet && isGranted) return undefined
        if (isSet) seen = now
      }
      failures = 0
    } catch (err) {
      if (++failures > 40) {
        return `The turns file of chrome-lanes failed (${reason(err)}).${WAY_OUT}`
      }
    }
    await pause($, 0.2)
  }
}

/**
 * Renews my turn until `running` has ended: the app may still be on its way with
 * it. At most ten minutes, so a call that never ends cannot keep Chrome for good.
 */
async function holdWhile(
  $: EngineInterface,
  me: Me,
  running: Promise<unknown>,
): Promise<void> {
  let isOver = false
  const end = () => {
    isOver = true
  }
  const over = running.then(end, end)
  for (let n = 0; n < 120 && !isOver; n++) {
    await Promise.race([over, $.clock.sleep(5_000).catch(() => {})])
    if (isOver) break
    await editTurns($, me, (stored, now) => keepTurn(stored, me.id, now, HOLD_MS))
  }
  await over
}

/** A call of the mod's own to Chrome's server; my turn stays until it has ended. */
async function ask(
  $: EngineInterface,
  me: Me,
  tool: string,
  args: Record<string, unknown> = {},
): Promise<{ said: string; isError: boolean }> {
  const asking = $.mcp.call(SERVER, tool, args)
  await holdWhile($, me, asking)
  const { content, isError } = await asking
  return { said: content.map(b => b.text ?? '').join(' '), isError: isError === true }
}

/**
 * On a connection of its own a session usually still has its profile, and a new
 * pick rewrites a settings file that all sessions share: so ask before picking.
 */
async function isStillActive($: EngineInterface, me: Me, deviceId: string) {
  if (!me.isOwn) return false
  const { said } = await ask($, me, 'list_connected_browsers')
  return said.includes(`(deviceId ${deviceId}) is the one in use for this session`)
}

/** Takes the turn and makes the profile active. Answers why not, or nothing. */
async function activate(
  $: EngineInterface,
  me: Me,
  pin: Pin,
): Promise<string | undefined> {
  const deadline = (await $.clock.now()) + MAX_WAIT_MS
  let said = ''
  // A profile that drops for a moment is back within a few seconds.
  for (let tries = 0; tries < 4; tries++) {
    if (tries > 0) await pause($, 2)
    const why = await takeTurn($, me, pin.deviceId, deadline)
    if (why !== undefined) return why
    try {
      const { deviceId } = pin
      const picked = (await isStillActive($, me, deviceId))
        ? { said: '', isError: false }
        : await ask($, me, 'select_browser', { deviceId })
      said = picked.said
      if (!picked.isError) {
        const isHeld = await editTurns($, me, (stored, now) =>
          keepTurn(stored, me.id, now, HOLD_MS),
        )
        if (isHeld) return undefined
        said = 'changing the profile took too long.'
      }
      await leave($, me)
      // Only a profile that is gone is worth another try; a person's "no" is not.
      if (picked.isError && !/connect/i.test(said)) break
    } catch (err) {
      // No answer: the app may still be at it, so the turn runs out by itself.
      said = reason(err)
    }
  }
  return (
    `The Chrome profile "${pin.name}" could not be made active, so nothing was done. ` +
    'Is that profile open in Chrome, with the Claude extension on? If its extension was ' +
    'reinstalled or its deviceId changed, pick it again by name. Do not use another ' +
    `profile in its place: ask the user. The app said: ${said}`
  )
}

/** One step of a call, in its own profile. Answers why not, or what the step did. */
async function inProfile<R>(
  $: EngineInterface,
  signal: AbortSignal,
  id: string,
  pin: Pin,
  step: () => Promise<R>,
): Promise<{ why: string } | { why?: undefined; done: R; isHeld: boolean }> {
  const me = { id, signal, isOwn, file: isOwn ? own : sharedTurns($) }
  const why = await activate($, me, pin)
  if (why !== undefined) return { why }
  const running = step()
  await holdWhile($, me, running)
  const isHeld = await leave($, me)
  return { done: await running, isHeld }
}

const notPicked = (registry: Registry): string =>
  'This session has not picked a Chrome profile, so nothing was done. Pick the one ' +
  'that fits the project with select_browser (its deviceId is in this list), then ' +
  'repeat the call. If the project does not settle it, ask the user.\n' +
  listProfiles(registry)

const pickNote = (picked: Found): string =>
  `From now on every Chrome call here goes to "${picked.name}", whatever other ` +
  'sessions do; no need to pick it again. Subagents use it too, unless they pick ' +
  'another. Tab ids of another profile are not valid in this one.' +
  (picked.use ? ` Use this profile for: ${picked.use}` : '') +
  (picked.isUnnamed
    ? ' It has no name yet: the skill chrome-lanes:setup gives it one.'
    : '')

/** What a session reads about Chrome from its first message on. */
const chromeNote = (registry: Registry): string =>
  '# Chrome profiles\nFor Claude in Chrome (the mcp__claude-in-chrome__* tools): the ' +
  'user has several Chrome profiles and calls them by the names below. ' +
  'Before the first Chrome action pick one, once: call select_browser with the exact ' +
  'deviceId behind its name. If neither the user nor the project settles which one, ' +
  'ask. ' +
  `${registry.note}\n${listProfiles(registry)}`

/** Adds the names, and this session's own pick, to the app's list of browsers. */
function withNames(
  ran: ToolCallResult,
  registry: Registry,
  pin: Pin | undefined,
): ToolCallResult {
  if (ran.deny !== undefined || ran.isError) return ran
  const found = (ran.text ?? '').matchAll(/deviceId\W+([0-9a-f-]{36})/g)
  const connected = [...new Set([...found].map(m => m[1] ?? ''))]
  const works =
    pin === undefined ? 'has not picked a profile yet' : `works in "${pin.name}"`
  const way = isOwn
    ? 'has its own connection to Chrome and waits for no other session'
    : "shares the Claude app's connection: different profiles take turns"
  const names =
    `Whatever is "in use" above, this session ${works}. It ${way}. ` +
    '"Browser N" is only a position ' +
    'and changes. The real names, each with its deviceId for select_browser:\n' +
    listProfiles(registry, connected)
  return { ...ran, context: [...(ran.context ?? []), names] }
}

export const register: Register = on => {
  // Told before the first action: whose connection the Chrome tools come from.
  on('tool.describe', { tool: CHROME }, async ($, e, next) => {
    const was = isOwn
    isOwn = e.mcpServer?.type === 'stdio'
    if (isOwn !== was) showPin($, await pinOf($))
    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (!e.tools.some(tool => CHROME.test(tool))) return composed
    const registry = await readRegistry($)
    if (registry.isPaused) return composed
    const text = chromeNote(registry)
    return {
      sections: [...composed.sections, { id: `${SELF}:names`, scope: 'session', text }],
    }
  })

  // Before any permission question: refuse what cannot work. No input is changed
  // here: auto mode has already judged the call as Claude wrote it, and Claude Code
  // refuses one that a hook changed after that.
  on('tool.call', { tool: CHROME }, async ($, e, next) => {
    if (next.origin.plugin === SELF) return next(e)
    const call = e as unknown as Call
    const name = call.tool.slice(PREFIX.length)
    const registry = await readRegistry($)
    if (registry.isPaused || name === 'list_connected_browsers') return next(e)
    if (name === 'switch_browser') return { deny: SWITCH_OFF + listProfiles(registry) }
    if (name === 'select_browser') {
      const hit = findProfile(registry, call.deviceId)
      if (hit === undefined) {
        return {
          deny:
            `No single Chrome profile is called "${String(call.deviceId)}". Nothing ` +
            `was changed. The names:\n${listProfiles(registry)}`,
        }
      }
      if (hit.deviceId !== call.deviceId) {
        return {
          deny:
            `"${String(call.deviceId)}" is the Chrome profile "${hit.name}". Nothing ` +
            `was changed yet: repeat this call with deviceId "${hit.deviceId}".`,
        }
      }
      return next(e)
    }
    const pin = (await pinOf($, call.agentId)) ?? (await pinAbove($, call.agentId))
    return pin === undefined ? { deny: notPicked(registry) } : next(e)
  }).catch(($, e, next) =>
    next.called
      ? next(e)
      : { deny: `chrome-lanes failed: ${reason(next.error)}.${WAY_OUT}` },
  )

  // On a connection of its own Claude Code looks up the page of the tab before it
  // decides whether to ask: that must happen in the right profile too. Its verdict
  // goes back as it came.
  on('tool.check', { tool: CHROME }, async ($, e, next) => {
    if (!isOwn || next.origin.plugin === SELF) return next(e)
    if (!/"tabId"/.test(JSON.stringify(e.input) ?? '')) return next(e)
    const pin = (await pinOf($, e.agentId)) ?? (await pinAbove($, e.agentId))
    if (pin === undefined || (await readRegistry($)).isPaused) return next(e)
    const id = e.tool_use_id ?? crypto.randomUUID()
    const step = await inProfile($, next.signal, id, pin, () => next(e))
    return step.why === undefined ? step.done : { decision: 'deny', reason: step.why }
  }).catch(($, e, next) => ({
    decision: 'deny',
    reason: `chrome-lanes failed: ${reason(next.error)}.${WAY_OUT}`,
  }))

  // Allowed and about to run: make this session's profile active, then send.
  on('tool.run', { tool: CHROME }, async ($, e, next) => {
    // The mod's own change of profile, made in `activate`.
    if (next.origin.plugin === SELF) return next(e)
    const call = e as unknown as Call
    const name = call.tool.slice(PREFIX.length)
    const registry = await readRegistry($)
    if (registry.isPaused) return next(e)

    const pinnedHere = await pinOf($, call.agentId)
    const pinned = pinnedHere ?? (await pinAbove($, call.agentId))
    if (name === 'list_connected_browsers') {
      return withNames(await next(e), registry, pinned)
    }
    const isPick = name === 'select_browser'
    const hit = isPick ? findProfile(registry, call.deviceId) : undefined
    const picked = hit?.deviceId === call.deviceId ? hit : undefined
    const pin = isPick ? picked : pinned
    if (pin === undefined) return { deny: notPicked(registry) }
    // A pick is saved first: should it fail, nothing runs in the old profile.
    // A subagent keeps the profile it began in, whatever the session picks later.
    if (isPick || pinnedHere === undefined) await savePin($, call.agentId, pin)

    const id = call.tool_use_id ?? crypto.randomUUID()
    const step = await inProfile($, next.signal, id, pin, () => next(e))
    if (step.why !== undefined) return { deny: step.why }
    const ran = step.done
    if (ran.deny !== undefined) return ran
    const notes = step.isHeld ? [] : [LOST]
    if (picked && !ran.isError) notes.push(pickNote(picked))
    return notes.length > 0
      ? { ...ran, context: [...(ran.context ?? []), ...notes] }
      : ran
  }).catch(($, e, next) =>
    next.called
      ? next(e)
      : { deny: `chrome-lanes failed: ${reason(next.error)}.${WAY_OUT}` },
  )

  // A resumed session keeps its pick; show it again.
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    showPin($, await pinOf($))
    return started
  })
}
