/** The Chrome profile a session (or one of its subagents) works in. */
export type Pin = { name: string; deviceId: string }

declare module 'claude-code' {
  interface PluginState {
    'chrome-lanes': {
      /** One per agent id; the main conversation is "main". */
      pin: StateFamily<Pin>
    }
  }
}
