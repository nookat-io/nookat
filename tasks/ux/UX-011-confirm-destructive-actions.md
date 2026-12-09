# [UX-011] Confirm every action that destroys data or a running container

- **Status:** Partially done
- **Related:** #341, UX-002, UX-015, VOLUME-004

## Problem

Nookat asked for confirmation in the wrong places.
Deleting a volume or force-deleting a running container from a row menu happened on the first click; that part is fixed, and the rest of the problem below remains.
Deleting an image, which can be pulled again, and stopping the engine VM, which starts again, both ask first.
The Force Delete item sits directly under Logs with no separator, so one misclick removes a running container together with its writable layer.
Docker refuses to remove a volume that a container still uses, but an unused volume with data, such as the files a removed MinIO container left behind, disappears in one click.

## Current state

- Every delete that destroys a volume or kills a running container asks first.
  The container row menu, the Compose group row menu and the toolbar use `src/components/containers/dialogs/ContainerForceDeleteDialog.tsx`, and the volume row menu and toolbar use `src/components/volumes/volume-delete-dialog.tsx`.
  Both name every object in `src/components/common/deletion-list.tsx`, and a dialog opened from a row menu gives the focus back to that menu when it closes (`src/hooks/use-return-focus.ts`).
- Deleting several stopped containers, from the toolbar or from the menu of a stopped Compose group, still happens without asking.
- A selection that mixes container states offers every action that fits at least one of them, in the toolbar and in the Compose group menu.
  Each action is sent only for the containers it fits, and its toast counts the skipped ones by state.
- Dead containers delete without force, and paused, restarting and stopping containers go through `ContainerForceDeleteDialog`.
- Seven confirm dialogs exist side by side.
  Five build on `src/components/common/ConfirmDialog.tsx`: `src/components/images/dialogs/DeleteConfirmDialog.tsx`, `src/components/images/dialogs/PruneConfirmDialog.tsx`, `src/components/containers/dialogs/ContainerPruneConfirmDialog.tsx`, `ContainerForceDeleteDialog.tsx` and `volume-delete-dialog.tsx`.
  The image row delete in `src/components/images/images-table.tsx` and the volume prune in `src/components/volumes/volume-actions.tsx` have their own markup.
- The image prune dialog names every image it removes, with its size, in the same `DeletionList`; the container prune dialog does not list the containers it removes.
- Settings > Engine shows Stop Engine as an outline button in the engine header, with its own warning dialog (`src/components/settings/engine-settings/components/engine-actions.tsx`).
- The row menus have no separators, and the destructive item is not set apart from the others.

## Scope

- Apply one rule everywhere: an action that destroys data or a running workload asks first, and an action that can be undone does not.
- Confirm before deleting a volume, a running container or several containers, and before every prune.
- Replace the seven dialogs with one destructive confirm component that names every affected object.
- For volumes, show the size and the containers that mount them in that dialog.
- Ask to type the volume name before deleting a named volume.
- Run reversible actions such as Stop Engine without a dialog, and report them with a toast.
- Put destructive menu items last, behind a separator, in every row menu.

## Notes

- The one-click deletes of volumes and running containers were a data-loss bug, so their confirmation shipped as a standalone fix before the rest of this task.
- The containers that mount a volume can be read from the mounts already in the engine state; VOLUME-004 shows the same list on the volumes page.
- UX-002 adds a Delete shortcut for the selection, which must go through the same confirmation.
