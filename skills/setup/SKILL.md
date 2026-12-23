---
name: setup
description: Gives the user's Chrome profiles names, so that a session can pick one by name. Use after installing Chrome Lanes, when a Chrome profile was added or should be renamed, when its Claude extension was reinstalled, when list_connected_browsers says NO NAME YET, or when the user wants to pause or resume Chrome Lanes.
---

# Name the Chrome profiles

Chrome does not tell Claude what a profile is called. But the Claude extension in each
profile has a fixed deviceId, and `~/.claude/chrome-lanes.json` says whose it is:

```json
{
  "profiles": [
    {
      "name": "Work",
      "deviceId": "aaaaaaaa-1111-4111-8111-111111111111",
      "aliases": ["Acme"],
      "use": "Acme's accounts"
    }
  ]
}
```

`aliases` (other names for it, such as a project) and `use` (what it is for) are optional.
So are two lines beside `profiles`: `"note"`, a sentence of the user's that every session
reads, and `"paused": true`, with which the mod steps aside in all sessions at once.

1. Read that file if it exists. Keep whatever the user does not ask to change. If it says
   `"paused": true`, the next steps cannot work: ask the user whether to resume first.
2. Call `list_connected_browsers`. If the answer does not contain "The real names", the
   mod is not running here: stop, and tell the user to update Claude Code to 2.1.352 or
   newer and to restart it. Otherwise the rows with NO NAME YET need a name.
3. Number them: 1, 2, 3. For each one, also if it is the only one, call `select_browser`
   with its deviceId and open a new tab at `https://example.com/?chrome-lanes=N`, where N
   is its number. If the list says of one `"onThisComputer": false`, ask the user about it
   first.
4. Ask the user, in one message: which Chrome window shows which number in the address
   bar, what to call each profile, and whether one is missing. Other names for a profile
   and what it is for are welcome, but optional. Never guess: not from the order, as
   "Browser 1" is only a position and changes, and not because only one is left.
   A missing profile is not open in Chrome, or its Claude extension is not signed in: once
   the user has opened it, go through steps 2 to 4 for that one.
5. Write the names to the file, with `aliases` and `use` where the user mentioned them. If
   a name is only a word like "Chrome" or a number, ask for a more telling one.
6. Close the tabs you opened, each after selecting its profile again. Then call
   `list_connected_browsers` once more: every profile has its name now.
7. This session is still on the profile it selected last. Say which one that is, and ask
   which one to use here. Tell the user that one sentence per session is enough from now
   on, for example "use the Work Chrome", and that running sessions know the new names too.

Renaming: change `name`, and keep the old name in `aliases` if the user still uses it.

Extension reinstalled: the profile has a new deviceId and shows up with NO NAME YET. Go
through steps 3 and 4 for it. Once the user has said which profile it is, put the new
deviceId in place of the old one. A session that had picked it before must pick it again.

Pause or resume: put `"paused": true` into the file, or take it out. If there is no file
yet, `{ "paused": true }` is enough.
