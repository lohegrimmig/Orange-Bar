// Wallet-Modus: Non-Custodial (Standard) vs. Custodial (ORANGE_CUSTODIAL_MODE=1).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshImport } from './helpers/fresh-import.js';

const dataDir = mkdtempSync(join(tmpdir(), 'ob-mode-'));
process.env.ORANGE_DB_PATH = join(dataDir, 'mode.db');
process.env.ORANGE_MASTER_KEY = 'cd'.repeat(32);
delete process.env.ORANGE_CUSTODIAL_MODE;
delete process.env.ORANGE_BARKEEPER_MODE;
delete process.env.ORANGE_BARKEEPER_ALLOWLIST;

const { config } = await freshImport('server/config.js');
const {
  initSelfCustodyWallet, isSelfCustody, loadKeypair, getAddress,
} = await freshImport('server/wallet.js');
const { insertUser, insertCredential, now } = await freshImport('server/db.js');
const { walletSetupMessage } = await freshImport('server/proof.js');
const { Ed25519Keypair } = await import('@iota/iota-sdk/keypairs/ed25519');

before(() => {
  insertUser.run('u-nc', 'noncust', 'noncust', now(), 0);
  insertCredential.run('cred-1', 'u-nc', Buffer.alloc(32, 1), 0, '[]', 'singleDevice', 0, now());
});

after(() => {
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* */ }
});

describe('wallet mode config', () => {
  test('default is non-custodial', () => {
    assert.equal(config.custodialMode, false);
    assert.equal(config.walletMode, 'non-custodial');
  });
});

describe('non-custodial wallet init', () => {
  test('initSelfCustodyWallet stores address without server key', async () => {
    const kp = new Ed25519Keypair();
    const address = kp.getPublicKey().toIotaAddress();
    const pub = Buffer.from(kp.getPublicKey().toRawBytes());
    const { signature } = await kp.signPersonalMessage(
      new TextEncoder().encode(walletSetupMessage({ rpId: config.rpId, userId: 'u-nc', address })),
    );
    await initSelfCustodyWallet('u-nc', {
      address, publicKey: pub, credentialId: 'cred-1', wrapped: 'dGVzdC13cmFwcGVkLXNlZWQ=',
      proofSignature: signature,
    });
    assert.equal(getAddress('u-nc'), address);
    assert.equal(isSelfCustody('u-nc'), true);
    assert.equal(loadKeypair('u-nc'), null);
  });

  test('isSelfCustody ist false ohne Wallet', () => {
    assert.equal(isSelfCustody('u-no-wallet'), false);
  });
});