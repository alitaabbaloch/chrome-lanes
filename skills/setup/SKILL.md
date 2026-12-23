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
2. Call `list_connected_browsers`. The rows with NO NAME YET need a name.
3. Number them: 1, 2, 3. For each one, call `select_browser` with its deviceId and open a
   new tab at `https://example.com/?chrome-lanes=N`, where N is its number.
4. Ask the user, in one message: which Chrome window shows which number in the address
   bar, what to call each profile, and whether one is missing. Other names for a profile
   and what it is for are welcome, but optional. Never guess, not even from the order:
   "Browser 1" is only a position and changes. A missing profile is not open in Chrome,
   or its Claude extension is not signed in: once the user has opened it, go through
   steps 2 to 4 for that one.
5. Write the names to the file, with `aliases` and `use` where the user mentioned them.
6. Close the tabs you opened, each after selecting its profile again. Then call
   `list_connected_browsers` once more: every profile has its name now.
7. Tell the user that one sentence per session is enough from now on, for example "use the
   Work Chrome", and that every running session can use the new names at once.

One profile added, its name already said, and exactly one row with NO NAME YET: that is the
one. Save the name; no tab and no question needed.
Renaming: change `name`, and keep the old name in `aliases` if the user still uses it.
Extension reinstalled: that profile has a new deviceId. Put it in place of the old one.
