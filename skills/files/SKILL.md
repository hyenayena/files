---
name: files
description: Pass a file or picture to another chat, subchat or team, or show the user a picture, with the files console command. Use when work for another model needs a file, or when a report names files like f1.
commands: files
---

# Files between chats

Console tool: `mcp__yena__run_command`.

- `files put <path> [name]`: copies a file to where every chat can read it and gives its id (`f1`) and path.
- `files list`: the files so far.
- `files show <id>`: shows a picture to the user in the chat.
- `files get <id> <folder>`: copies one into a folder of an isolated project. The user is asked. Nothing is replaced.
- `files remove <id>`: removes one. The user is asked.

Hand files over by id: `subchat start --files f1,f2 …`. A model that cannot read files gets a text file's content in its task, and pictures go along where the model sees them.

A subchat's pictures come back by themselves: its report lists their ids. Show the user the one that matters, not all of them.

Do not put a file here that the other chat can read by its own path: name the path instead.
