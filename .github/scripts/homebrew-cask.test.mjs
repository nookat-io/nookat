import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { bumpCask, isOlderVersion } from './homebrew-cask.mjs';

const OLD_SHA256 =
  'af0605ea61db580d5d41cff39745bbc6bdbe906678f1f31ccf188001161e139e';
const NEW_SHA256 =
  '4ec8aa3e08800f47752f01f1ee362a5e2957f7f987ad2d0749f709cbc90e0894';

const CASK = `cask "nookat" do
  version "0.1.9"
  sha256 "${OLD_SHA256}"

  url "https://github.com/nookat-io/nookat/releases/download/v#{version}/Nookat_#{version}_universal.dmg"
  name "Nookat"
  desc "Lightweight container management app"
  homepage "https://nookat.io/"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on :macos

  app "Nookat.app"
end
`;

describe('bumpCask', () => {
  it('changes only the version and the checksum', () => {
    const bumped = bumpCask(CASK, { version: '0.1.10', sha256: NEW_SHA256 });

    assert.equal(
      bumped,
      CASK.replace('version "0.1.9"', 'version "0.1.10"').replace(
        OLD_SHA256,
        NEW_SHA256
      )
    );
  });

  it('leaves the cask unchanged for the version it already has', () => {
    assert.equal(
      bumpCask(CASK, { version: '0.1.9', sha256: OLD_SHA256 }),
      CASK
    );
  });

  it('refuses to move the cask to an older release', () => {
    assert.throws(
      () => bumpCask(CASK, { version: '0.1.8', sha256: NEW_SHA256 }),
      /The cask is at 0\.1\.9, which is newer than 0\.1\.8/
    );
  });

  for (const version of ['v0.1.10', '0.2.0-beta.1', '0.1', '']) {
    it(`rejects the version "${version}"`, () => {
      assert.throws(
        () => bumpCask(CASK, { version, sha256: NEW_SHA256 }),
        /is not a release version/
      );
    });
  }

  for (const sha256 of [NEW_SHA256.toUpperCase(), NEW_SHA256.slice(1), '']) {
    it(`rejects the checksum "${sha256}"`, () => {
      assert.throws(
        () => bumpCask(CASK, { version: '0.1.10', sha256 }),
        /is not a lowercase SHA-256 checksum/
      );
    });
  }

  it('fails when the cask has a checksum per architecture', () => {
    const perArchitecture = CASK.replace(
      `  sha256 "${OLD_SHA256}"`,
      `  sha256 "${OLD_SHA256}"\n  sha256 "${OLD_SHA256}"`
    );

    assert.throws(
      () =>
        bumpCask(perArchitecture, { version: '0.1.10', sha256: NEW_SHA256 }),
      /The cask has 2 sha256 stanzas/
    );
  });

  it('fails when the cask has no version stanza', () => {
    assert.throws(
      () =>
        bumpCask(CASK.replace('  version "0.1.9"\n', ''), {
          version: '0.1.10',
          sha256: NEW_SHA256,
        }),
      /The cask has 0 version stanzas/
    );
  });
});

describe('isOlderVersion', () => {
  it('compares each part as a number', () => {
    assert.equal(isOlderVersion('0.1.9', '0.1.10'), true);
    assert.equal(isOlderVersion('0.1.10', '0.1.9'), false);
    assert.equal(isOlderVersion('0.2.0', '0.1.99'), false);
    assert.equal(isOlderVersion('0.1.10', '0.1.10'), false);
  });
});
