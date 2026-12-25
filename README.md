# Agent Floor 3D HQ

![Teaser: four agents typing at their desks and passing messages, with made-up projects](docs/teaser.gif)

[Watch the 5-second video](docs/teaser.mp4)

![A 3D office at night with small characters working at desks, one per coding agent, using made-up projects](docs/office.jpg)

Watch your Claude Code sessions work in a 3D office instead of staring at a waiting chat. Each project gets its own office, each agent gets a desk, and subagents walk in as new teammates.

**It only watches.** It never types for you, and it never answers a permission prompt.

Built on [Agent Floor](https://github.com/develop212/agent-floor) by develop212 (MIT). The office, characters and agent connections are their work. This version adds the features under **What this version adds**.

Made by Sandbox_Dev PH: repetitive manual work, turned into simple apps.

## What it does
- A character for every agent, showing if it is thinking, working, waiting for you or done
- An office for every project, named after its folder
- Subagents get their own desks and report back
- Click anyone to see what they are doing
- Day and night mode, drag to look around

## What this version adds
- **Square floor.** New offices fill a square (2x2, 4x4, 8x8) instead of one long line.
- **Coffee breaks.** An agent that finished, or is waiting for you, walks to the pantry with a cup. A green check means it is done. An orange **!** means it needs your answer.
- **Realistic pantry.** A first try at a more realistic look, only in the pantry for now. **Simple pantry** switches it off for slower PCs.
- **Server room** with CPU use, GPU use and GPU temperature (Windows only).
- **Your notes as a 3D graph** in the server room, if you use Obsidian or any folder of Markdown files (optional).

![The server room: a graph of made-up notes with CPU and GPU readings above it](docs/server-room.jpg)

## Try it
Made and tested on Windows 11. You need [Node.js](https://nodejs.org) 22 and [Git](https://git-scm.com).

```
git clone https://github.com/g1tgeeks/agent-floor-3d-hq.git
cd agent-floor-3d-hq
npm install
npm run build
node bin/agent-floor.mjs
```

A window opens. Click **Watch demo** to see it with pretend agents.

## Connect Claude Code

```
node bin/agent-floor.mjs setup claude --write
```

This adds hooks to `~/.claude/settings.json` and keeps a backup next to it (`settings.json.bak`). Start a new Claude Code session and a character walks in. Keep the folder where it is, because the hooks point to it.

Only Claude Code running **on your own computer** shows up. Chats on claude.ai and cloud sessions do not.

**To disconnect:** open `~/.claude/settings.json` and remove the hook entries that mention `agent-floor`.

Codex and Cursor connections come from the original project (`setup codex`, `setup cursor --write`). I have not tested them.

## Show your notes (optional)
Make a file named `config.json` in the `.agent-floor` folder inside your user folder:

```
{ "vault": "C:\\Users\\you\\Documents\\My Vault" }
```

Use double backslashes. You can also set the `AGENT_FLOOR_VAULT` environment variable. Close Agent Floor from its tray icon and open it again.

It reads your notes to find the links between them. Only note names, folder names and links are shown, never the text. Nothing is written to your notes. Without this setting, no notes are read.

## CPU temperature (optional)
Windows does not share the CPU temperature, so it shows **not available** unless you run [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) as admin and turn on **Options > Remote Web Server > Run** (port 8085). If it lets you pick an address, choose `127.0.0.1`. Otherwise other devices on your network may be able to open that page.

## Good to know
- **What you type can appear on screen.** Prompts, file names and commands show above the characters, and note names show in the server room. Check before you record or share your screen. **Hide names** hides note names only.
- It runs on your computer and only listens on `127.0.0.1`.
- The people are still cartoon style.
- Run the tests with `npm test`.

## Credits and license
[MIT](LICENSE). The original Agent Floor is by [develop212](https://github.com/develop212/agent-floor). Pantry models and textures are CC0 from Poly Haven, listed in [ATTRIBUTIONS.md](ATTRIBUTIONS.md). Use it freely, with no warranty.
