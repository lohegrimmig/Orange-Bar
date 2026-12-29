// Weiterer Passkey: nur mit Besitznachweis, nie überschreiben, letzter Wallet-Passkey bleibt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';

process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-enroll-')), 'test.db');
process.env.ORANGE_MASTER_KEY = '6c'.repeat(32);
process.env.ORANGE_DISABLE_WATCHER = '1';

const express = (await import('express')).default;
const cookieParser = (await import('cookie-parser')).default;
const db = await import('../server/db.js');
const { config } = await import('../server/config.js');
const { initSelfCustodyWallet } = await import('../server/wallet.js');
const { walletSetupMessage, walletEnrollMessage } = await import('../server/proof.js');
const client = await import('../public/iota-sign.js');
const { sessionMiddleware } = await import('../server/session.js');
const { walletRouter } = await import('../server/routes/wallet.js');
const { authRouter } = await import('../server/routes/auth.js');

const blob = (n) => Buffer.alloc(60, n).toString('base64');
const sign = async (pair, text) => (await pair.signPersonalMessage(new TextEncoder().encode(text))).signature;

test('Zweiter Passkey: freischalten, entfernen, Schutz vor Aussperren', async (t) => {
  const userId = 'u1';
  const pair = new Ed25519Keypair();
  const address = pair.toIotaAddress();
  db.insertUser.run(userId, 'enroll', 'enroll', db.now(), 0);
  for (const c of ['alt', 'neu']) db.insertCredential.run(c, userId, Buffer.alloc(32), 0, '[]', 'singleDevice', 0, db.now());
  db.insertSession.run('tok', userId, db.now() + 3600);
  await initSelfCustodyWallet(userId, {
    address, publicKey: Buffer.from(pair.getPublicKey().toRawBytes()), credentialId: 'alt', wrapped: blob(1),
    proofSignature: await sign(pair, walletSetupMessage({ rpId: config.rpId, userId, address })),
  });

  const app = express();
  app.use(express.json(), cookieParser(), sessionMiddleware);
  app.use('/api/wallet', walletRouter);
  app.use('/api/auth', authRouter);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => server.close());
  const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', Cookie: 'ob_session=tok' }, body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const enroll = async (credentialId, wrapped, signer, signed = wrapped) => call('POST', '/wallet/custody/enroll', {
    credentialId, wrapped,
    proofSignatureB64: signer && await sign(signer, walletEnrollMessage({ rpId: config.rpId, userId, credentialId, wrapped: signed })),
  });
  const ready = async () => Object.fromEntries((await call('GET', '/auth/credentials')).body.credentials.map((c) => [c.id, c.walletReady]));

  const sample = { rpId: 'x', userId, credentialId: 'neu', wrapped: blob(2) };
  assert.equal(client.walletEnrollMessage(sample), walletEnrollMessage(sample));

  assert.deepEqual(await ready(), { alt: true, neu: false });
  const blocked = await call('DELETE', '/auth/credentials/alt');
  assert.equal(blocked.status, 400);
  assert.equal(blocked.body.code, 'last-wallet-passkey');

  assert.equal((await enroll('neu', blob(2), null)).status, 400, 'ohne Nachweis');
  assert.equal((await enroll('neu', blob(2), new Ed25519Keypair())).status, 400, 'fremder Schlüssel');
  assert.equal((await enroll('neu', blob(2), pair, blob(3))).status, 400, 'Nachweis für anderen Blob');
  assert.deepEqual(await ready(), { alt: true, neu: false });

  assert.equal((await enroll('neu', blob(2), pair)).status, 200);
  assert.equal((await enroll('alt', blob(4), pair)).status, 400, 'nie überschreiben');
  assert.equal(db.getSelfCustodyKey.get(userId, 'alt').wrapped, blob(1));

  assert.equal((await call('DELETE', '/auth/credentials/alt')).status, 200);
  assert.deepEqual(db.getSelfCustodyKeys.all(userId).map((k) => k.credential_id), ['neu']);
});
