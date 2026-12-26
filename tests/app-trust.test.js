// Andere Apps: Freigabeliste, Marktplatz-Signatur und Projekt-Netzwerk. Ohne Netzwerkzugriff.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'ob-apptrust-'));
const GAME = 'https://game.example';
Object.assign(process.env, {
  ORANGE_DB_PATH: join(dir, 't.db'),
  ORANGE_MASTER_KEY: 'ab'.repeat(32),
  ORANGE_DISABLE_WATCHER: '1',
  ORANGE_TRUSTED_APPS: 'https://bridge.example',
  ORANGE_ILF_ENGINE_ORIGINS: GAME,
  ORANGE_MINTLY_LOGIN_SECRET: 's'.repeat(40),
});
delete process.env.ORANGE_CUSTODIAL_MODE;

const express = (await import('express')).default;
const { Ed25519Keypair } = await import('@iota/iota-sdk/keypairs/ed25519');
const { config } = await import('../server/config.js');
const { insertUser, insertCredential, now } = await import('../server/db.js');
const { initSelfCustodyWallet } = await import('../server/wallet.js');
const { walletSetupMessage } = await import('../server/proof.js');
const { walletRouter } = await import('../server/routes/wallet.js');
const { ilfRouter } = await import('../server/routes/ilf.js');

insertUser.run('u', 'u', 'u', now(), 0);
insertCredential.run('cred-u', 'u', Buffer.alloc(32, 1), 0, '[]', 'singleDevice', 0, now());
const kp = new Ed25519Keypair();
const address = kp.getPublicKey().toIotaAddress();
await initSelfCustodyWallet('u', {
  address, publicKey: Buffer.from(kp.getPublicKey().toRawBytes()), credentialId: 'cred-u',
  wrapped: 'dGVzdC13cmFwcGVkLXNlZWQtYmxvYg==',
  proofSignature: (await kp.signPersonalMessage(
    new TextEncoder().encode(walletSetupMessage({ rpId: config.rpId, userId: 'u', address })),
  )).signature,
});

const app = express();
app.use(express.json());
app.use((req, _res, next) => { req.user = { id: 'u', network: 'testnet' }; next(); });
app.use('/wallet', walletRouter);
app.use('/ilf', ilfRouter);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const realFetch = globalThis.fetch;
const post = async (path, body) => {
  const r = await realFetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
let outgoing = [];
globalThis.fetch = async (url) => {
  const u = String(url?.url || url);
  outgoing.push(u);
  if (u.endsWith('/auth/wallet/challenge')) return Response.json({ nonce: 'N1' });
  if (u.includes('/api/marketplace/chain/stages/')) {
    return Response.json({ owner: address, action: 'buy', chain: 'iota:mainnet', tx_bytes_b64: 'R0VQUlVFRlQ=' });
  }
  return Response.json({}, { status: 500 });
};

after(() => {
  globalThis.fetch = realFetch;
  server.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* */ }
});

test('Spiel-Verknüpfung: freigegebene App bekommt die Bestätigung', async () => {
  const r = await post('/ilf/shop-link/complete', {
    api: `${GAME}/api/shop/orange-bar/link/L1`, return: `${GAME}/spiel`,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = new URL(r.body.redirect);
  assert.equal(u.origin, GAME);
  assert.equal(u.searchParams.get('ob_address'), address);
});

test('Spiel-Verknüpfung: fremde App oder fremdes Rückkehrziel bekommt keine Bestätigung', async () => {
  for (const body of [
    { api: 'https://evil.example/api/shop/orange-bar/link/L1', return: 'https://evil.example/' },
    { api: 'https://evil.example/api', return: 'https://evil.example/' },
    { api: 'https://bridge.example/api', return: 'https://evil.example/' },
    { api: 'https://bridge.example/api', return: `${GAME}/` },
  ]) {
    outgoing = [];
    const r = await post('/ilf/shop-link/complete', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.redirect, undefined);
    assert.deepEqual(outgoing, []);
  }
});

test('Marktplatz: nur die geprüfte Transaktion, im Netzwerk des Angebots', async () => {
  const market = { marketStage: 'm'.repeat(43), engine: GAME, signatureB64: 'c2ln' };
  outgoing = [];
  const bad = await post('/wallet/tx/submit', { ...market, txBytesB64: 'QU5ERVJF' });
  assert.equal(bad.status, 502);
  assert.match(bad.body.error, /stimmt nicht/);
  assert.equal(outgoing.length, 1, 'andere Bytes dürfen nie ans Netzwerk gehen');

  outgoing = [];
  await post('/wallet/tx/submit', { ...market, txBytesB64: 'R0VQUlVFRlQ=' });
  assert.ok(outgoing.length > 1, 'geprüfte Bytes gehen ans Netzwerk');
  assert.ok(outgoing.slice(1).every((u) => u.includes('mainnet')), outgoing.join());
});
