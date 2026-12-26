# Chrome Lanes

Several Claude sessions, several Chrome profiles. Each session stays in its own lane.

A mod (plugin) for [Claude Code](https://code.claude.com/docs/en/overview), for people who use Claude in Chrome with more than one Chrome profile.

https://github.com/user-attachments/assets/f9572f9e-5ed8-40cd-a9dc-6b632f1cc65a

## The problem

All sessions of the Claude desktop app share one connection to Chrome, and that connection has one active profile. When a session picks another profile, every other session moves with it, in the middle of its work and without a warning. A click meant for your work account can land in your private one. ([#88057](https://github.com/anthropics/claude-code/issues/88057), [#15193](https://github.com/anthropics/claude-code/issues/15193))

Claude also does not see what your profiles are called. It sees "Browser 1" and "Browser 2", and those numbers change. ([#74902](https://github.com/anthropics/claude-code/issues/74902))

## What this mod does

- **Each session keeps its own profile.** Before every Chrome action the mod makes the session's profile active again, and sessions on other profiles wait until that action has ended.
- **You pick a profile by name.** "Use the Work Chrome", once per session.
- **The mod never guesses.** If a session has not picked a profile, the name is unknown, or the profile is closed, the action is refused and Claude is told why.

A worst case, simulated: four sessions on three profiles, all busy at the same time.

| | Actions in the wrong profile |
| --- | --- |
| Mod paused | 14 to 24 of 32 |
| Mod on | 0 of 32 |

These are real Claude Code sessions on Windows, Linux and macOS, with stand-ins for Chrome and for the model. So you can run it yourself without an account: `python3 tests/bench.py`.

In a real Chrome on a Mac, three sessions worked at the same time for about ten minutes: YouTube, Wikipedia, a map, more than 200 clicks and 1,800 typed characters. All of it landed in the right profile.

## Install

**You need Claude Code 2.1.352 or newer.** Check that first: type `/status` in the desktop app and read the row **Claude Code**, or run `claude --version` in a terminal. An older version installs the mod too, but then the mod does nothing.

1. **Add the mod.**
   - Desktop app: click **+** next to the prompt box, then **Add plugins** (or **Plugins**, then **Browse plugins** or **Manage plugins**). Choose **Add marketplace** and enter `alitaabbaloch/chrome-lanes`. Then install **Chrome Lanes** for your user account, so that it works in every project.
   - Terminal: run this in your shell. It installs the mod for the desktop app too.

     ```
     claude plugin install chrome-lanes --marketplace alitaabbaloch/chrome-lanes
     ```
2. **Restart Claude**, so that every session has the mod.
3. **Name your profiles.** Tell Claude: "Set up my Chrome profiles." It opens a tab with a number in each profile, and you say what each one is called. You do this once.

## Daily use

- "Use the Work Chrome." Once per session.
- "I added a Chrome profile, call it Shop."
- "Rename Shop to Client."
- "Pause Chrome Lanes." This works in all sessions at once.

Every session has to be told its profile once, also one that runs without you, such as a scheduled task or `claude -p`. Put "Use the Work Chrome" into its prompt or into the project's `CLAUDE.md`. Otherwise its Chrome actions are refused.

The names are in the file `chrome-lanes.json` in the folder `.claude` of your home folder. You can also edit it yourself ([format](skills/setup/SKILL.md)). Running sessions see a change at once. Only a session that had already picked the changed profile has to pick it again.

## Good to know

- Sessions on the same profile work at the same moment. Sessions on different profiles take turns, one action at a time. A batch of actions counts as one.
- A wait is as long as the other session's action. After 10 minutes of waiting, the action is refused and Claude is told to try again.
- Each action takes about half a second longer (measured on one Mac).
- `switch_browser` is turned off, because it can move the other sessions.
- In a terminal (`claude --chrome`) each session should have a connection of its own. Then sessions do not wait for each other. The mod adds the names, and makes sure that the profile is still the right one.

## Limits

- **A session without the mod still moves the others.** That can be a session you did not restart, a project for which the mod is not installed, an older Claude Code, or an SSH or WSL session.
- **Cowork and the chat in the desktop app** use the same connection, but mods do not run there. Do not let them use Chrome while your sessions do.
- **Very long actions and sleep.** An action that runs for more than ten minutes loses its turn, for example when a question in Chrome stays unanswered. So does an action during which the computer goes to sleep. It can then land in the wrong profile. Claude gets a warning afterwards and is told to check the page.
- **One computer.** Sessions on another computer do not take turns with yours.

This is a workaround. Once Claude Code keeps the profile per session by itself, you no longer need it.

## Tested with

- A real Chrome on macOS: the desktop app with Claude Code 2.1.355, three sessions on three profiles. That was the version right before this release. The automated tests cover what changed since then.
- Windows, Linux and macOS: the unit tests and the simulation above run [on GitHub](https://github.com/alitaabbaloch/chrome-lanes/actions) for each change, with the stable and the latest Claude Code.
- Not tested yet with a real Chrome: Windows, Linux, Claude Code in a terminal, and the VS Code panel. If you try it there, please [tell me how it went](https://github.com/alitaabbaloch/chrome-lanes/issues).

## Pause or remove it

Pause it: tell Claude "Pause Chrome Lanes", or put the line `"paused": true,` into `chrome-lanes.json` yourself:

```json
{
  "paused": true,
  "profiles": []
}
```

Keep your own list where this example has `[]`. To go on, take the line out again.

Remove it: in the desktop app under **+**, **Plugins**, **Manage plugins**, or under **Customize** in the sidebar. In a terminal with `claude plugin uninstall chrome-lanes@chrome-lanes`. Then restart Claude and delete `chrome-lanes.json`.

## What it does on your computer

- It reads the names file, and shows your profile names to Claude.
- It keeps the turns and each session's pick in Claude Code's own storage.
- While it waits it runs `sleep`, or on Windows `ping 127.0.0.1`.
- It sends nothing over the network, and it does not read your Chrome data.
- It never approves an action for you. It can wait, make the session's profile active again, or refuse.

[MIT license](LICENSE). Not made by Anthropic.
