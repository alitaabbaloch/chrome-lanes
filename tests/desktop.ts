// The desktop app as the tests see it.
import { mock } from 'claude-code/testing'

export const WORK = 'aaaaaaaa-1111-4111-8111-111111111111'
export const PERSONAL = 'bbbbbbbb-2222-4222-8222-222222222222'
export const CLIENT = 'cccccccc-3333-4333-8333-333333333333'
export const NEW = 'dddddddd-4444-4444-8444-444444444444'
const NAMES = {
  profiles: [
    { name: 'Work', deviceId: WORK, aliases: ['Acme Corp'], use: 'Acme accounts' },
    { name: 'Personal Profile', deviceId: PERSONAL, aliases: ['Family'], use: 'private mail' },
    { name: 'Client', deviceId: CLIENT, aliases: [], use: '' },
  ],
}
type On = Parameters<typeof mock.store>[0]
type Options = {
  mode?: string
  /** The names file; null when there is none yet. */
  file?: string | null
  isWindows?: boolean
  /** The one program this computer can wait with, if not the usual one. */
  waitsWith?: string
  connected?: string[]
  preSendMs?: () => number
  runMs?: (e: Record<string, unknown>) => number
  pickMs?: () => number
  /** True when the profile is gone for a moment (it reconnects by itself). */
  isAway?: () => boolean
  store?: Record<string, unknown>
  /** What the app answers instead of changing the profile. */
  refusal?: string
  /** False: a wait cannot start (no memory left, say). */
  canWait?: () => boolean
  /** Which agent started which: child id to parent id. */
  parents?: Record<string, string>
  /** Throws to make the shared file fail at that point. */
  onStore?: (verb: 'get' | 'set') => void
}

/** The deviceIds as Claude wrote them: what auto mode has judged. */
const written = new Set<unknown>()

/** The desktop app as it is today: ONE active profile for every session. */
export function desktop(on: On, o: Options = {}) {
  written.clear()
  const clock = mock.clock(on, { now: 1_000_000 })
  // The file all sessions share, written only at the version it was read at.
  const kept = new Map(
    Object.entries(o.store ?? {}).map(([k, value]) => [k, { value, version: 1 }]),
  )
  on('store.get', (_, e) => {
    o.onStore?.('get')
    const held = kept.get(e.key) ?? { value: undefined, version: 0 }
    return { ...held } as never
  })
  on('store.set', (_, e) => {
    o.onStore?.('set')
    const { value, ifVersion } = e as unknown as { value: unknown; ifVersion?: number }
    const version = kept.get(e.key)?.version ?? 0
    if (ifVersion !== version) return { value: { isSet: false, version } } as never
    kept.set(e.key, { value, version: version + 1 })
    return { value: { isSet: true, version: version + 1 } } as never
  })
  // On Windows a HOME of another program's is not where Claude Code keeps its files.
  mock.env(
    on,
    o.isWindows
      ? { SystemRoot: 'C:\\Windows', USERPROFILE: '/windows/me', HOME: '/other' }
      : { HOME: '/Users/me' },
  )
  const seen = {
    active: undefined as string | undefined,
    picks: [] as string[],
    lists: 0,
    sent: [] as { id: string; to: string | undefined; at: number }[],
    asked: [] as { tool: string; active: string | undefined; deviceId?: unknown }[],
    labels: [] as (string | undefined)[],
    files: new Set<string>(),
    tries: 0,
    running: 0,
    most: 0,
  }
  on('fs.read', (_, e) => {
    seen.files.add(String((e as { path: unknown }).path))
    if (o.file === null) throw new Error('no such file')
    return { value: o.file ?? JSON.stringify(NAMES) }
  })
  on('state.get', { plugin: 'engine', key: 'mode' }, () => ({
    value: { value: o.mode ?? 'auto', version: 1 },
  }))
  on('ui.status', (_, e) => {
    seen.labels.push((e as { text?: string }).text)
    return { value: undefined }
  })
  on('process.run', async (_, e) => {
    const [program, first, count] = e.argv
    const isPing = o.isWindows === true
    const usual = isPing ? 'C:\\Windows\\System32\\PING.EXE' : '/bin/sleep'
    if (o.canWait?.() === false || program !== (o.waitsWith ?? usual)) {
      throw new Error(`could not start ${program}`)
    }
    await clock.sleep(isPing ? (Number(count) - 1) * 1000 : Number(first) * 1000)
    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  const pick = async (deviceId: string) => {
    seen.tries++
    await clock.sleep(o.pickMs?.() ?? 300)
    if (o.refusal) return { isError: true, text: o.refusal }
    if (o.isAway?.() || !(o.connected ?? [WORK, PERSONAL, CLIENT, NEW]).includes(deviceId)) {
      return { isError: true, text: `No connected browser has deviceId "${deviceId}".` }
    }
    seen.active = deviceId
    seen.picks.push(deviceId)
    return { isError: false, text: 'Selected browser "Browser 3".' }
  }
  on('tool.describe', (_, e) => ({ description: e.description }))
  on('agent.list', () => ({
    value: Object.entries(o.parents ?? {}).map(([id, parentId]) => ({
      id,
      parentId,
      description: '',
      type: 'general-purpose',
      status: 'running' as const,
    })),
  }) as never)
  on('mcp.call', async (_, e) => {
    if (e.tool === 'list_connected_browsers') {
      seen.lists++
      await clock.sleep(100)
      const text =
        seen.active === undefined
          ? '4 browsers are connected and none is selected for this session.'
          : `4 browsers are connected; "Browser 1" (deviceId ${seen.active}) is the one in use for this session. No question is needed`
      return { value: { isError: false, content: [{ type: 'text', text }] } }
    }
    const { isError, text } = await pick(String(e.args.deviceId))
    return { value: { isError, content: [{ type: 'text', text }] } }
  })
  on('tool.check', (_, e) => {
    const input = (e as { input?: Record<string, unknown> }).input
    seen.asked.push({
      tool: String((e as { tool: string }).tool),
      active: seen.active,
      deviceId: input?.deviceId,
    })
    if (input?.deviceId !== undefined && !written.has(input.deviceId)) {
      const reason = "a hook changed this call's input after auto mode reviewed it"
      return { decision: 'deny', reason }
    }
    return { decision: 'allow' }
  })
  on('tool.run', async (_, e) => {
    const call = e as unknown as Record<string, unknown> & { tool: string }
    if (call.tool.endsWith('list_connected_browsers')) {
      const text = JSON.stringify([
        { deviceId: WORK, name: 'Browser 1' },
        { deviceId: NEW, name: 'Browser 2' },
      ])
      return { result: [{ type: 'text', text }], text }
    }
    if (call.tool.endsWith('select_browser')) {
      const { isError, text } = await pick(String(call.deviceId))
      return isError
        ? { result: text, text, isError: true as const }
        : { result: [{ type: 'text', text }], text }
    }
    seen.running++
    seen.most = Math.max(seen.most, seen.running)
    await clock.sleep(o.preSendMs?.() ?? 100)
    seen.sent.push({ id: String(call.tool_use_id), to: seen.active, at: clock.now() })
    await clock.sleep(o.runMs?.(call) ?? 1000)
    seen.running--
    return { result: [{ type: 'text', text: 'ok' }], text: 'ok' }
  })
  /** Moves time on until every call has ended. */
  const settle = async <R>(calls: Promise<R>[]): Promise<R[]> => {
    let left = calls.length
    for (const c of calls) void c.then(() => left--, () => left--)
    for (let i = 0; i < 2_000 && left > 0; i++) await clock.advance(1_000)
    return Promise.all(calls)
  }
  return { clock, seen, settle, kept }
}

type Any = Record<string, unknown>
export const T = 'mcp__claude-in-chrome__'
/** A session's call, from its permission check on. */
export const call = ($: any, tool: string, args: Any = {}): Promise<any> => {
  written.add(args.deviceId)
  return $.tool.call({ tool: T + tool, ...args })
}
/** A call already allowed: what the mod's last step answers, notes included. */
export const run = ($: any, tool: string, args: Any = {}): Promise<any> =>
  $.tool.run({ tool: T + tool, tool_use_id: 'direct', ...args })

/** How a session learns whose connection its Chrome tools come from. */
export const describe = ($: any, type: 'sdk' | 'stdio'): Promise<any> =>
  $.tool.describe({
    tool: `${T}computer`,
    description: 'x',
    provider: { plugin: 'mcp:claude-in-chrome', tier: 'user' },
    mcpServer: { type },
  })

/** Repeatable random numbers. */
export const random = (seed: number) => (n: number) =>
  (seed = (seed * 16807) % 2147483647) % n

/** Four sessions on three profiles, all busy at once; answers the misses. */
export async function crowd(
  $: any,
  on: On,
  seed: number,
  isPaused: boolean,
  rounds = 5,
): Promise<{ sent: number; wrong: string[]; refused: string[] }> {
  const rnd = random(seed)
  const { seen, settle } = desktop(on, {
    ...(isPaused ? { file: '{"paused": true}' } : {}),
    preSendMs: () => rnd(3_000),
    runMs: () => 200 + rnd(12_000),
    pickMs: () => 100 + rnd(2_000),
    isAway: () => !isPaused && rnd(20) === 0,
  })
  const want: Record<string, string> = {}
  const refused: string[] = []
  const work = [WORK, PERSONAL, CLIENT, WORK].map(async (deviceId, n) => {
    const agentId = `s${n}`
    if (!isPaused) await call($, 'select_browser', { deviceId, agentId })
    for (let i = 0; i < rounds; i++) {
      const tool_use_id = `${agentId}-${i}`
      want[tool_use_id] = deviceId
      // Today's workaround: pick again right before every action.
      if (isPaused) await call($, 'select_browser', { deviceId, agentId })
      const r = await call($, 'computer', { action: 'key', tabId: 1, agentId, tool_use_id })
      if (r.text !== 'ok') refused.push(tool_use_id)
    }
  })
  await settle(work)
  return {
    sent: seen.sent.length,
    wrong: seen.sent.filter(s => s.to !== want[s.id]).map(s => s.id),
    refused,
  }
}
