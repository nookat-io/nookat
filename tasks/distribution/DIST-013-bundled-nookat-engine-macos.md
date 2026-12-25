# [DIST-013] Finish the Nookat Engine on macOS

- **Status:** Partially done
- **Related:** DIST-004, DIST-015, DIST-017, ENGINE-009, TRAY-005, #74

## Problem

The Nookat Engine is a container engine that only Nookat controls, so a Mac without Docker needs nothing else.
Some tools still do not find it, and it does not follow Nookat's own start and quit.

## Current state

v0.1.13 shipped the engine as a separate Colima in `~/.nookat`:

- One button downloads the pinned Colima, Lima, Docker CLI, Compose and Buildx, starts the VM and connects to it (`src-tauri/src/services/engine_setup/`).
- `~/.colima`, `~/.lima` and `~/.ssh/config` stay untouched, and an engine the user already runs stays an option in Settings.
- With the user's consent the terminal gets a `nookat` Docker context, `docker`, `docker compose` and `docker buildx` (`src-tauri/src/services/terminal_setup/`).
- Settings reset and remove the engine (`src-tauri/src/services/engine_removal/`) and list the licenses of its programs.

The programs are downloaded and not bundled in the DMG, so the first setup needs the network.

## Scope

- Offer a privileged helper (`SMAppService`) that links `/var/run/docker.sock` to the engine socket, for Testcontainers and IDEs that look only there.
- Add settings to start the engine when Nookat starts and to stop it when Nookat quits.
- Bundle `docker-credential-osxkeychain` next to the Docker CLI.

## Notes

- The `/var/run/docker.sock` helper needs the Developer ID signature.
- Open question: bundle the programs in the DMG.
  It removes one download, but the VM image of about 330 MB still comes from the network, every bundled Mach-O needs our signature and the hardened runtime, and `limactl` must keep its virtualization entitlements.
- Never run the engine straight from `Nookat.app`.
  The updater replaces the whole bundle while Lima's host agent keeps running, and App Translocation runs an app opened from the DMG at a random read-only path.
- Alternatives considered:
  - Drive Lima directly without Colima: full control over names and paths, but Nookat would own Docker provisioning in the VM, the colima-core images, inotify propagation, Rosetta and networking.
  - Replace Colima with Apple container: it runs only on Apple silicon with macOS 26 and has no Docker API or Compose, so it is an additional engine in ENGINE-009.
