# [DIST-017] Move the Homebrew cask into homebrew/cask

- **Status:** Blocked
- **Blocked by:** the Apple Developer Program membership that DIST-008 needs to notarize the app, and Homebrew's notability threshold
- **Related:** DIST-008, LPAGE-001

## Problem

Installing from the Nookat tap takes the full name `nookat-io/tap/nookat`, because Homebrew 6 and later load casks from other taps only after the user trusts them.
In `homebrew/cask`, `brew install --cask nookat` works without that step, `brew search` finds Nookat, and Homebrew's autobump keeps the cask current.

## Current state

The cask lives in the `nookat-io/homebrew-tap` repository as `Casks/nookat.rb`.
`.github/workflows/homebrew-tap.yaml` pushes the version and checksum of every published release there, with the deploy key in the `HOMEBREW_TAP_DEPLOY_KEY` secret of the `homebrew-tap` environment.
The tap's CI runs `brew test-bot` on every push and pull request.

`brew audit --cask --new --strict --online nookat-io/tap/nookat`, which a submission must pass, fails on two counts:

- Gatekeeper rejects the app, because it is not notarized.
- The repository is not notable enough: a submission by the project's own team needs 90 forks, 90 watchers or 225 stars, and Nookat had 3, 1 and 20 on 2026-12-07.

## Scope

- Submit the cask to `homebrew/cask` as `Casks/n/nookat.rb` once the audit above passes, following its pull request checklist.
- In the same step, delete the cask from the tap and add `tap_migrations.json` with `{"nookat": "homebrew/cask"}`, so existing installs move to `homebrew/cask` on their next `brew update`.
- Delete `.github/workflows/homebrew-tap.yaml`, the `homebrew-tap` environment and the tap's deploy key, since Homebrew's autobump takes over.
- Change `brew install --cask nookat-io/tap/nookat` to `brew install --cask nookat` in the README and on the landing page.

## Notes

- DIST-008 removes the notarization caveat from the tap's cask, so the cask passes Gatekeeper before the submission.
- Homebrew's rules are in `Acceptable-Casks.md` and `Package-Acceptance-Policy.md` in the Homebrew documentation.
