# Chrome Lanes

Several Claude sessions, several Chrome profiles. Each session stays in its own lane.

A mod (plugin) for [Claude Code](https://code.claude.com/docs/en/overview), for people who use Claude in Chrome with more than one Chrome profile.

## The problem

All sessions of the Claude desktop app share one connection to Chrome, and that connection has one active profile. When a session picks another profile, every other session moves with it, in the middle of its work and without a warning. A click meant for your work account can land in your private one. ([#88057](https://github.com/anthropics/claude-code/issues/88057), [#15193](https://github.com/anthropics/claude-code/issues/15193))

Claude also does not see what your profiles are called. It sees "Browser 1" and "Browser 2", and those numbers change. ([#74902](https://github.com/anthropics/claude-code/issues/74902))

## What this mod does

- **Each session keeps its own profile.** Before every Chrome action the mod makes the session's profile active again, and keeps sessions on other profiles waiting until that action has ended.
- **You pick a profile by name.** "Use the Work Chrome", once per session.
- **Nothing is guessed.** If a session has not picked a profile, the name is unknown, or the profile is closed, the action is refused and Claude is told why.

| Four sessions at once, on three profiles | Actions in the wrong profile |
| --- | --- |
| Without the mod | 17 of 32 |
| With the mod | 0 of 32 |

These numbers come from [`tests/bench.py`](tests/bench.py): real Claude Code sessions with a stand-in for Chrome. You can run it yourself, without an account. In a real Chrome, three sessions that worked at the same time (YouTube, Wikipedia, a map, clicking and typing) made 244 calls, and none went to the wrong profile.

## Install

**Desktop app:** click **+** next to the prompt box, then **Plugins** and **Add marketplace**. Enter `alitaabbaloch/chrome-lanes` and add the plugin `chrome-lanes`.

**Terminal:** run this in your shell. It also installs the mod for the desktop app.

```
claude plugin install chrome-lanes --marketplace alitaabbaloch/chrome-lanes
```

Then restart Claude, so that every session has the mod. A session without it still moves the others.

Now tell Claude: **"Set up my Chrome profiles."** It opens a tab with a number in each profile, and you say what each one is called. You do this once.

You need Claude Code 2.1.352 or newer. In the desktop app, type `/status` to see the version.

## Daily use

- "Use the Work Chrome." Once per session.
- "I added a Chrome profile, call it Shop."
- "Rename Shop to Client."

The names are in the file `chrome-lanes.json` in the folder `.claude` of your home folder. You can also edit it yourself ([format](skills/setup/SKILL.md)). Running sessions use a change at once.

## Good to know

- Sessions on the same profile work at the same moment. Sessions on different profiles take turns, one action at a time. A batch of actions counts as one.
- A wait is as long as the other session's action. After 10 minutes of waiting, the action is refused and Claude is told to try again.
- Each action takes about half a second longer.
- `switch_browser` is turned off, because it can move the other sessions.
- In a terminal (`claude --chrome`) each session has a connection of its own. Sessions do not wait for each other there. The mod adds the names, and makes sure that the profile is still the right one.
- Cowork and the chat in the desktop app use the same connection, but mods do not run there. Do not let them use Chrome while your sessions do.
- Mods do not run in WSL sessions. The mod covers the sessions of one computer.

This is a workaround. Once Claude Code keeps the profile per session by itself, you no longer need it.

## Tested with

- A real Chrome on macOS: the desktop app with Claude Code 2.1.355, three sessions on three profiles.
- Windows, Linux and macOS: the unit tests and the bench run [on GitHub](https://github.com/alitaabbaloch/chrome-lanes/actions) for each change, with the stable and the latest Claude Code.
- Not tested yet with a real Chrome: Windows, Linux, and Claude Code in a terminal. If you try it there, please [tell me how it went](https://github.com/alitaabbaloch/chrome-lanes/issues).

## Pause or remove it

- Pause it in all sessions at once: put `"paused": true` into `chrome-lanes.json`.
- Remove it: `claude plugin uninstall chrome-lanes@chrome-lanes`, then delete that file.

## What it does on your computer

- It reads the names file, and keeps the turns and each session's pick in Claude Code's own storage.
- While it waits it runs `/bin/sleep`, or on Windows `ping 127.0.0.1`.
- It sends nothing anywhere, and it does not read your Chrome data.
- It never approves an action. It can only wait, pick the session's profile again, or refuse.

[MIT license](LICENSE). Not made by Anthropic.
