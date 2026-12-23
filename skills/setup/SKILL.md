---
name: setup
description: Gives the user's Chrome profiles names, so that a session can pick one by name. Use after installing Chrome Lanes, when a Chrome profile was added or should be renamed, when its Claude extension was reinstalled, or when list_connected_browsers says NO NAME YET.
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

1. Read that file if it exists. Keep whatever the user does not ask to change.
2. Call `list_connected_browsers`. The rows with NO NAME YET need a name. If a profile is
   missing there, it is not open in Chrome or its Claude extension is not signed in: tell
   the user, and call it again when they have opened it.
3. Number the profiles without a name: 1, 2, 3. For each one, call `select_browser` with
   its deviceId and open a new tab at `https://example.com/?chrome-lanes=1`, with its own
   number at the end.
4. Ask the user which Chrome window shows which number in the address bar, and what to
   call each profile. Never guess, not even from the order: "Browser 1" is only a position
   and changes.
5. Write the names to the file, with `aliases` and `use` where the user mentioned them.
6. Close the tabs you opened, each after selecting its profile again. Then call
   `list_connected_browsers` once more: every profile has its name now.
7. Tell the user that one sentence per session is enough from now on, for example "use the
   Work Chrome", and that every running session can use the new names at once.

Renaming: change `name`, and keep the old name in `aliases` if the user still uses it.
Extension reinstalled: that profile has a new deviceId. Put it in place of the old one.
