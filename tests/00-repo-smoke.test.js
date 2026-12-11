import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
process.env.ORANGE_MASTER_KEY = 'ee'.repeat(32);
process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-smoke-')), 'smoke.db');
process.env.ORANGE_DISABLE_WATCHER = '1';

const WALLET_EXPORTS = [
  'initSelfCustodyWallet',
  'payRequestStatusFromChain',
  'collectionHintFromObject',
  'displayFromObject',
];

test('Repo: server/facilitator.js vorhanden', () => {
  assert.ok(
    existsSync(join(root, 'server/facilitator.js')),
    'server/facilitator.js fehlt – git pull auf main (≥ v1.2) ausführen.',
  );
});

test('Repo: server/wallet.js enthält erwartete Exporte', () => {
  const src = readFileSync(join(root, 'server/wallet.js'), 'utf8');
  for (const name of WALLET_EXPORTS) {
    assert.match(
      src,
      new RegExp(`export (async )?function ${name}\\b`),
      `${name} fehlt in server/wallet.js – veralteter Stand auf dem Server? git pull origin main`,
    );
  }
});

test('Repo: Exporte aus server/wallet.js sind importierbar', async () => {
  const href = new URL(`../server/wallet.js?smoke=${Date.now()}`, import.meta.url).href;
  const w = await import(href);
  for (const name of WALLET_EXPORTS) {
    assert.equal(typeof w[name], 'function', `${name} ist keine Funktion (beschädigtes wallet.js?)`);
  }
});