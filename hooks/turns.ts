// Turn-taking between all who share one connection to Chrome. It has ONE active
// profile, so "make my profile active, then send" must not be mixed with another
// one's. Turns on the same profile run side by side; turns on different profiles
// take it in order of arrival. Plain functions, no waiting.

/** A turn someone holds. It ends by itself at `until`, so a crash frees it. */
export type Turn = { id: string; device: string; until: number }
/** Someone waiting. Dropped when not seen for a while (its session is gone). */
export type Waiter = { id: string; device: string; since: number; seen: number }
export type Turns = { held: Turn[]; waiting: Waiter[] }

export const WAITER_GONE_MS = 8_000
/** No turn is given for this long, so one that says so was written by a wrong clock. */
export const TOO_LONG_MS = 60_000

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null

/** Reads what the store holds, leaving out what ended and anything malformed. */
export function cleanTurns(stored: unknown, now: number): Turns {
  const list = (key: string): Record<string, unknown>[] => {
    const v = isRecord(stored) ? stored[key] : undefined
    return Array.isArray(v) ? v.filter(isRecord) : []
  }
  const held = list('held') as unknown as Turn[]
  const waiting = list('waiting') as unknown as Waiter[]
  return {
    held: held.filter(
      t =>
        typeof t.device === 'string' && t.until > now && t.until <= now + TOO_LONG_MS,
    ),
    waiting: waiting.filter(
      w => typeof w.device === 'string' && Math.abs(now - w.seen) < WAITER_GONE_MS,
    ),
  }
}

/** Grants the turn, or puts the asker in the queue. */
export function askTurn(
  stored: unknown,
  me: { id: string; device: string; since: number },
  now: number,
  holdMs: number,
): { turns: Turns; isGranted: boolean } {
  const { held, waiting } = cleanTurns(stored, now)
  const others = waiting.filter(w => w.id !== me.id)
  const isMine = held.some(t => t.id === me.id && t.device === me.device)
  const isBusy = held.some(t => t.device !== me.device)
  const isBehind = others.some(
    w =>
      w.device !== me.device &&
      (w.since < me.since || (w.since === me.since && w.id < me.id)),
  )

  if (isMine || (!isBusy && !isBehind)) {
    const mine = { id: me.id, device: me.device, until: now + holdMs }
    return {
      turns: { held: [...held.filter(t => t.id !== me.id), mine], waiting: others },
      isGranted: true,
    }
  }
  return {
    turns: { held, waiting: [...others, { ...me, seen: now }] },
    isGranted: false,
  }
}

/** Sets when my turn ends; undefined when it had already ended. */
export function keepTurn(
  stored: unknown,
  id: string,
  now: number,
  holdMs: number,
): Turns | undefined {
  const { held, waiting } = cleanTurns(stored, now)
  if (!held.some(t => t.id === id)) return undefined
  return {
    held: held.map(t => (t.id === id ? { ...t, until: now + holdMs } : t)),
    waiting,
  }
}

/** Ends my turn. */
export function dropTurn(stored: unknown, id: string, now: number): Turns {
  const { held, waiting } = cleanTurns(stored, now)
  return { held: held.filter(t => t.id !== id), waiting }
}

/** Takes me out of the queue; a turn I hold stays. */
export function stopWaiting(stored: unknown, id: string, now: number): Turns {
  const { held, waiting } = cleanTurns(stored, now)
  return { held, waiting: waiting.filter(w => w.id !== id) }
}

/** Where the turns are kept: written only at the version they were read at. */
export type TurnsFile = {
  read: () => Promise<{ value?: unknown; version: number }>
  write: (turns: Turns, version: number) => Promise<boolean>
}

/** In memory, for a connection that only this session's own agents share. */
export function ownTurns(): TurnsFile {
  let kept: { value?: unknown; version: number } = { version: 0 }
  return {
    read: async () => kept,
    write: async (turns, version) => {
      if (kept.version !== version) return false
      kept = { value: turns, version: version + 1 }
      return true
    },
  }
}
