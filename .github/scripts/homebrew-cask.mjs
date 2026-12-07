import { readFile, writeFile } from 'node:fs/promises';
import { argv } from 'node:process';
import { fileURLToPath } from 'node:url';

const RELEASE_VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

function stanzaLine(stanza) {
  return new RegExp(`^  ${stanza} "([^"]*)"$`, 'gm');
}

function stanzaValue(cask, stanza) {
  const values = [...cask.matchAll(stanzaLine(stanza))].map(match => match[1]);
  if (values.length !== 1) {
    throw new Error(
      `The cask has ${values.length} ${stanza} stanzas, and only one can be bumped`
    );
  }
  return values[0];
}

function replaceStanza(cask, stanza, value) {
  stanzaValue(cask, stanza);
  return cask.replace(stanzaLine(stanza), `  ${stanza} "${value}"`);
}

function versionParts(version) {
  return version.split('.').map(Number);
}

export function isOlderVersion(version, than) {
  const parts = versionParts(version);
  const thanParts = versionParts(than);
  const differing = parts.findIndex((part, index) => part !== thanParts[index]);
  return differing !== -1 && parts[differing] < thanParts[differing];
}

export function bumpCask(cask, { version, sha256 }) {
  if (!RELEASE_VERSION.test(version)) {
    throw new Error(`${version} is not a release version like 0.1.11`);
  }
  if (!SHA256.test(sha256)) {
    throw new Error(`${sha256} is not a lowercase SHA-256 checksum`);
  }

  const currentVersion = stanzaValue(cask, 'version');
  if (
    RELEASE_VERSION.test(currentVersion) &&
    isOlderVersion(version, currentVersion)
  ) {
    throw new Error(
      `The cask is at ${currentVersion}, which is newer than ${version}`
    );
  }

  return replaceStanza(
    replaceStanza(cask, 'version', version),
    'sha256',
    sha256
  );
}

async function main([caskFile, version, sha256]) {
  if (!caskFile || !version || !sha256) {
    throw new Error('Usage: homebrew-cask.mjs <cask.rb> <version> <sha256>');
  }

  const cask = await readFile(caskFile, 'utf8');
  await writeFile(caskFile, bumpCask(cask, { version, sha256 }));
  console.log(`Set ${caskFile} to ${version} with sha256 ${sha256}`);
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  await main(argv.slice(2));
}
