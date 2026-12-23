// The names list: ~/.claude/chrome-lanes.json. A name, an alias (a project,
// say) or a deviceId leads to one Chrome profile. Only whole names match, so a
// near miss is refused with the list instead of landing in the wrong account.

export type Profile = {
  name: string
  deviceId: string
  aliases: string[]
  use: string
}
export type Registry = {
  profiles: Profile[]
  /** The user's own line about when to use Chrome, for every session to read. */
  note: string
  /** `"paused": true` in the file: the mod steps aside everywhere. */
  isPaused: boolean
  /** Why the file could not be used, if so. */
  problem?: string
}

/** What a name led to. */
export type Found = { name: string; deviceId: string; use: string; isUnnamed?: true }

export const FILE = '~/.claude/chrome-lanes.json'

/** Read when there is no name at all, so mostly right after the install. */
const NO_NAMES =
  `(No names saved yet in ${FILE}. The skill chrome-lanes:setup finds out with the user ` +
  'which profile is which. Until then list_connected_browsers shows the deviceIds, and ' +
  'select_browser takes one.)'

const DEVICE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
/** "the Work Chrome" and "work" are the same name. */
const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/\b(the|chrome|browser|profile)\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')

export function parseRegistry(json: string): Registry {
  let raw: unknown
  try {
    // Some Windows editors begin a file with an invisible mark.
    raw = JSON.parse(json.replace(/^\uFEFF/, ''))
  } catch {
    return { profiles: [], note: '', isPaused: false, problem: 'it is not valid JSON' }
  }
  const file = (raw ?? {}) as { paused?: unknown; note?: unknown; profiles?: unknown }
  const rows = Array.isArray(file.profiles) ? file.profiles : []
  const profiles = rows.map((row: unknown): Profile => {
    const r = (row ?? {}) as Record<string, unknown>
    return {
      name: str(r.name),
      deviceId: str(r.deviceId).toLowerCase(),
      aliases: Array.isArray(r.aliases) ? r.aliases.map(str).filter(Boolean) : [],
      use: str(r.use),
    }
  })
  return {
    profiles: profiles.filter(p => p.name !== '' && DEVICE.test(p.deviceId)),
    note: str(file.note),
    isPaused: file.paused === true,
  }
}

/** The one profile `asked` names, or undefined when none or several do. */
export function findProfile(registry: Registry, asked: unknown): Found | undefined {
  const id = str(asked).toLowerCase()
  const known = registry.profiles.find(p => p.deviceId === id)
  if (known) return known
  if (DEVICE.test(id)) {
    return { name: `unnamed ${id.slice(0, 8)}`, deviceId: id, use: '', isUnnamed: true }
  }
  const want = plain(id)
  // The app's own "Browser 2" is a position: never take it for a "Profile 2".
  const isPosition = /^(the)?(chrome)?browser\d+$/.test(id.replace(/[^\p{L}\p{N}]+/gu, ''))
  if (want === '' || isPosition) return undefined
  const hits = registry.profiles.filter(p =>
    [p.name, ...p.aliases, p.deviceId.slice(0, 8)].some(n => plain(n) === want),
  )
  return hits.length === 1 ? hits[0] : undefined
}

/** The list as Claude reads it; with `connected`, who is reachable now. */
export function listProfiles(registry: Registry, connected?: string[]): string {
  const rows = registry.profiles.map(p => {
    const also = p.aliases.length > 0 ? ` Also called: ${p.aliases.join(', ')}.` : ''
    const use = p.use === '' ? '' : ` Use for: ${p.use}`
    const state =
      connected === undefined || connected.includes(p.deviceId)
        ? ''
        : ' NOT CONNECTED NOW.'
    return `- ${p.name} (${p.deviceId}).${state}${also}${use}`
  })
  const isKnown = (id: string) => registry.profiles.some(p => p.deviceId === id)
  for (const id of connected ?? []) {
    if (isKnown(id)) continue
    rows.push(
      `- NO NAME YET: ${id}. The skill chrome-lanes:setup finds out with the user ` +
        'which Chrome profile this is, and saves its name. If an extension was ' +
        'reinstalled, a profile that is not connected now may be the same one under a ' +
        'new deviceId.',
    )
  }
  if (registry.problem) {
    rows.push(`(The names file ${FILE} could not be used: ${registry.problem}.)`)
  }
  if (registry.profiles.length === 0) rows.push(NO_NAMES)
  return rows.join('\n')
}
