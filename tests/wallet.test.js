import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshImport } from './helpers/fresh-import.js';

const dir = mkdtempSync(join(tmpdir(), 'ob-test-'));
process.env.ORANGE_DB_PATH = join(dir, 'test.db');
process.env.ORANGE_MASTER_KEY = '22'.repeat(32);
process.env.ORANGE_CUSTODIAL_MODE = '1';
delete process.env.ORANGE_BARKEEPER_MODE;

const {
  createWalletForUser, loadKeypair, getAddress, isValidAddress, isBurnList,
  payRequestStatusFromChain, txStatusFromResponse,
  collectionHintFromObject, displayFromObject,
} = await freshImport('server/wallet.js');
const { insertUser, now } = await freshImport('server/db.js');

test('Wallet wird erzeugt und Keypair lässt sich wieder laden', () => {
  insertUser.run('user-1', 'tester', 'tester', now(), 0);
  const { address } = createWalletForUser('user-1');
  assert.match(address, /^0x[0-9a-f]{64}$/);
  assert.equal(getAddress('user-1'), address);

  const keypair = loadKeypair('user-1');
  assert.equal(keypair.getPublicKey().toIotaAddress(), address);
});

test('isBurnList: 1–50 verschiedene vollständige Objekt-IDs', () => {
  const id = (n) => '0x' + n.toString(16).padStart(64, 'a');
  const many = (n) => Array.from({ length: n }, (_, i) => id(i));
  assert.equal(isBurnList(many(1)), true);
  assert.equal(isBurnList(many(50)), true);
  assert.equal(isBurnList(many(51)), false);
  assert.equal(isBurnList([]), false);
  assert.equal(isBurnList(id(1)), false);
  assert.equal(isBurnList([id(1), id(1).toUpperCase().replace('0X', '0x')]), false);
  assert.equal(isBurnList(['0x12']), false);
});

test('isValidAddress erkennt gültige und ungültige Adressen', () => {
  assert.equal(isValidAddress('0x' + 'ab'.repeat(32)), true);
  assert.equal(isValidAddress('0x' + '0'.repeat(64)), true); // Burn-Adresse
  assert.equal(isValidAddress('0x1234'), false);
  assert.equal(isValidAddress('kein-hex'), false);
  assert.equal(isValidAddress(null), false);
});

test('payRequestStatusFromChain mappt Chain-Status', () => {
  assert.equal(payRequestStatusFromChain('success'), 'confirmed');
  assert.equal(payRequestStatusFromChain('failure'), 'failed');
  assert.equal(payRequestStatusFromChain('unknown'), 'pending');
  assert.equal(payRequestStatusFromChain('unknown', 'digest123'), 'confirmed');
  assert.equal(txStatusFromResponse({ effects: { status: { status: 'success' } } }), 'success');
});

test('collectionHintFromObject liest Sammlung aus Display/Feldern', () => {
  assert.equal(
    collectionHintFromObject({ display: { data: { collectionName: 'Pixel Worlds' } } }),
    'Pixel Worlds',
  );
  assert.equal(
    collectionHintFromObject({
      content: { dataType: 'moveObject', fields: { collection_name: 'On-chain Set' } },
    }),
    'On-chain Set',
  );
  assert.equal(
    collectionHintFromObject({ display: { data: { project_url: 'https://mintlylab.com/nfts' } } }),
    'Mintlylab',
  );
});

test('displayFromObject nutzt Display oder Move-Felder (Mintly ForgeCard)', () => {
  assert.equal(displayFromObject({ display: { data: { name: 'A', image_url: 'https://x/a.png' } } }).name, 'A');
  const mintly = displayFromObject({
    display: { data: null },
    content: {
      dataType: 'moveObject',
      fields: { name: 'Artefakt 13', image_url: 'https://mintlylab.com/x.png', rarity: 'common' },
    },
  });
  assert.equal(mintly.name, 'Artefakt 13');
  assert.equal(mintly.image_url, 'https://mintlylab.com/x.png');
  assert.equal(mintly.description, 'common');
});
test('isInsufficientFundsError erkennt leere Wallets (SDK-/Node-Meldungen)', async () => {
  const { isInsufficientFundsError } = await import('../server/wallet.js');
  assert.equal(isInsufficientFundsError(new Error('No valid gas coins found for the transaction.')), true);
  assert.equal(isInsufficientFundsError(new Error('InsufficientCoinBalance in command 0')), true);
  assert.equal(isInsufficientFundsError(new Error('fetch failed')), false);
  assert.equal(isInsufficientFundsError(new Error('Invalid signature')), false);
});
