# files

Files and pictures that chats of any model pass to one another.

| | |
|---|---|
| Category | `io` |
| Commands | `files` |
| Skill | [skills/files/SKILL.md](skills/files/SKILL.md), how an assistant uses it |
| Depends on | `core` (text kit), `chat` (who asks, the shelf), `rules` (what a chat may read and write), `project` if it is there (the isolated projects) |
| Data | `<YENA_DATA>/files/shared/` (every chat may read it), `<YENA_DATA>/files/index.json` (closed to chats) |
| Not exported | nothing |

A copy gets a short id (`f1`). `subchat start --files f1`, `team run --files f1`, `picture make --from f1` and `voice hear f1` take that id. What a subchat draws lands here by itself, and its report names it.

- `files put` copies only what the rules let a chat read. A file they ask about, or one outside yena and the projects, needs the user's yes. Closed files (keys, `.env`, module data) are refused.
- `files get` writes only into isolated projects, and for a subchat only into its own folders. It never replaces a file.
- At most 50 MB a file, 300 files and 1 GB in all. The oldest go first.

Other modules use `sharedFiles()` and `readShared()` from `src/public.ts`.

## Development

`mod check <folder>` compares the module with yena's layout, `mod test <folder>` runs its typecheck and tests, and `mod install <folder>` turns it on.
