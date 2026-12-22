# [CLI-001] Make Nookat usable from a CLI and a local API

- **Status:** Not started
- **Related:** #325, DIST-013, TRAY-005

## Problem

Everything Nookat does happens only through its window.
Containers, images, volumes and networks are already reachable from the `docker` CLI, because Nookat talks to a standard Docker API.
What Nookat adds on top is not: installing and starting the engine, VM settings, the app config, and the engine state Nookat tracks.
A developer cannot start the engine from a script before the tests, check its status from a terminal or a CI hook, or let an AI coding agent manage the local environment.
Docker Desktop (`docker desktop start|stop|status`), Rancher Desktop (`rdctl` and its local HTTP API) and OrbStack (`orb` and `orbctl`) all ship a CLI next to the GUI, so people expect one from a Docker Desktop alternative.

## Current state

- The backend is one crate, and `src-tauri/src/handlers/` exposes its logic only as Tauri commands.
- The logic itself lives in `src-tauri/src/services/`, which a CLI could reuse.
- The engine install, the VM start and the VM stop report their progress through Tauri events (`installation-progress`, `vm-startup-*`, `vm-stop-*`), which only the window receives.

## Scope

### Research first

Answer these questions in this file and agree on a design before anyone writes code.

- **Use cases:** which tasks people want to run without the window, beyond what `docker` and `colima` already do, ranked by value.
  If the answer is "almost nothing", close this task and say so.
- **Running app:** whether the CLI calls `services/` directly, or talks to the running app, which keeps one owner of the engine state but needs the app running or a headless mode.
- **Transport and access:** a Unix socket with a named pipe on Windows, or HTTP on localhost, how callers authenticate, and which users of the machine can reach it.
- **Code layout:** what it takes to move `entities/` and `services/` into a library that the app and the CLI share, with the three layers kept.
- **Long operations:** how the CLI shows progress and how the API streams it.
- **Distribution:** how the `nookat` binary reaches the PATH on each platform, and how a second binary is signed and notarized on macOS.
- **Tauri building blocks:** whether `tauri-plugin-cli`, `tauri-plugin-single-instance` or `nookat://` links cover part of this cheaply.
- **AI agents:** whether a stable `--json` output is enough, or an MCP server on top of the same API is worth building.
- **Compatibility:** how the API and the CLI output are versioned, so scripts do not break between releases.

### Then build

A `nookat` command and a local API over the existing `services/` layer, not a second implementation.
A rough shape, which the research confirms or replaces:

```text
nookat engine status
nookat engine start | stop | restart
nookat engine install
nookat config get <key>
nookat config set <key> <value>
nookat open containers
nookat --json ...
```

### Done when

- The research questions are answered here, with a recommended design and its trade-offs.
- The implementation is split into tasks, and each one has a release in `tasks/ROADMAP.md`.

## Notes

- DIST-013 puts `~/.nookat/bin` on the user's PATH, which is the natural place for the `nookat` command on macOS.
- Alternatives considered:
  - Point people to `docker` and `colima`: they cover the containers and the VM, but not what Nookat manages itself, and the research should show how big that gap is.
  - A CLI without an API: simpler, but agents, editors and the tray would have to run it and parse text.
  - Deep links only: cheap for "open this in Nookat", but they return no output and no status, so scripts cannot use them.
