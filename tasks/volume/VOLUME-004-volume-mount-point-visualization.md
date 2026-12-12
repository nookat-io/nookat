# [VOLUME-004] Show which containers use a volume

- **Status:** Partially done
- **Related:** VOLUME-003, CONTAINER-007

## Problem

Users cannot see which containers mount a volume, or where inside each container it is mounted.
Without that they cannot tell whether a volume is safe to remove, or why a container sees certain data.

## Current state

- The Volumes table (`src/components/volumes/volumes-table.tsx`) shows each volume's host mountpoint path.
- The In Use and Unused filters (`src/components/volumes/volume-filter.ts`) rely on `in_use`, which `VolumesService::get_volumes` in `src-tauri/src/services/volumes.rs` reads from the daemon's `dangling=false` volume list.
  The daemon says only whether a volume is referenced, not by which containers.
- `usersByVolume` in `src/components/volumes/volume-utils.ts` matches the `mounts` of the containers in the engine state to volume names, without extra Docker calls.
  The volume delete dialog lists the containers that keep an in-use volume, and the row menu of an in-use volume says how many containers use it.
- No component shows a container's mounts, or the path a container mounts a volume at.

## Scope

- In the Volumes table, show the containers that use a volume, with the path each one mounts it at and whether it is read-only.
- Link each container to its row on the Containers page.
- Show a container's mounts (volumes, bind mounts and tmpfs) in the container details from CONTAINER-007.

## Notes

- A graph view of volumes and containers was part of the original ticket; a list is enough to start.
