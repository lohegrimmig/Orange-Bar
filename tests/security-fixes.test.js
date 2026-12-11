// Regressionstests für die Security-Review-Funde 1–4:
//   1. Wallet-Setup ohne Besitznachweis (fremde Adresse beanspruchen)
//   2. Zahlungsanfragen per beliebiger Tx auf "confirmed" setzen
//   3. Facilitator: Front-Running / fremde Digests / Beweis "verbrennen"
//   4. Mintly-HMAC-Secret fiel auf ORANGE_MASTER_KEY zurück
// Alles ohne Netzwerkzugriff.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'ob-secfix-'));
const MASTER = 'ee'.repeat(32);
process.env.ORANGE_DB_PATH = join(dir, 'test.db');
process.env.ORANGE_MASTER_KEY = MASTER;
process.env.ORANGE_DISABLE_WATCHER = '1';
delete process.env.ORANGE_CUSTODIAL_MODE;
delete process.env.ORANGE_MINTLY_LOGIN_SECRET;
delete process.env.ORANGE_ILF_LOGIN_SECRET;

const express = (await import('express')).default;
const { Ed25519Keypair } = await import('@iota/iota-sdk/keypairs/ed25519');
const { config } = await import('../server/config.js');
const {
  db, insertUser, insertCredential, insertPayRequest, getPayRequest, getWalletByUser,
  updatePayRequestStatus, now,
} = await import('../server/db.js');
const { initSelfCustodyWallet, getAddress } = await import('../server/wallet.js');
const { walletSetupMessage, paymentProofMessage } = await import('../server/proof.js');
const { bindPayRequestTx, checkPayRequestTx } = await import('../server/pay-binding.js');
const {
  issuePaymentNonce, verifyPayment, settlePayment,
} = await import('../server/facilitator.js');
const { walletRouter } = await import('../server/routes/wallet.js');
const { mintlyLoginSecretFromEnv } = await import('../server/lib/mintlyShopLink.js');
const { mintLoginAttestation } = await import('../server/routes/external.js');

const enc = (s) => new TextEncoder().encode(s);
const WRAPPED = 'dGVzdC13cmFwcGVkLXNlZWQtYmxvYg==';

function addUser(id) {
  insertUser.run(id, id, id, now(), 0);
  insertCredential.run(`cred-${id}`, id, Buffer.alloc(32, 1), 0, '[]', 'singleDevice', 0, now());
}

async function setupProof(kp, userId, address = kp.getPublicKey().toIotaAddress()) {
  const msg = walletSetupMessage({ rpId: config.rpId, userId, address });
  return (await kp.signPersonalMessage(enc(msg))).signature;
}

after(() => {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* */ }
});

// ---------------------------------------------------------------- 1
describe('1 · Wallet-Setup verlangt Besitznachweis', () => {
  before(() => {
    for (const u of ['u-ok', 'u-attacker', 'u-attacker2', 'u-attacker3', 'u-attacker4']) addUser(u);
  });

  test('gültiger Nachweis → Wallet mit serverseitig abgeleiteter Adresse', async () => {
    const kp = new Ed25519Keypair();
    const address = kp.getPublicKey().toIotaAddress();
    const r = await initSelfCustodyWallet('u-ok', {
      address,
      publicKey: Buffer.from(kp.getPublicKey().toRawBytes()),
      credentialId: 'cred-u-ok',
      wrapped: WRAPPED,
      proofSignature: await setupProof(kp, 'u-ok'),
    });
    assert.equal(r.address, address);
    assert.equal(getAddress('u-ok'), address);
  });

  test('fremde Adresse zu eigenem Public Key → abgelehnt', async () => {
    const kp = new Ed25519Keypair();
    const victim = new Ed25519Keypair().getPublicKey().toIotaAddress();
    await assert.rejects(
      initSelfCustodyWallet('u-attacker', {
        address: victim,
        publicKey: Buffer.from(kp.getPublicKey().toRawBytes()),
        credentialId: 'cred-u-attacker',
        wrapped: WRAPPED,
        proofSignature: await setupProof(kp, 'u-attacker', victim),
      }),
      /passt nicht zum Public Key/,
    );
    assert.equal(getWalletByUser.get('u-attacker'), undefined);
  });

  test('öffentlicher Key + Adresse des Opfers ohne dessen Signatur → abgelehnt', async () => {
    const victim = new Ed25519Keypair();
    const attacker = new Ed25519Keypair();
    // Angreifer kennt Public Key (on-chain sichtbar), signiert aber mit eigenem Key.
    await assert.rejects(
      initSelfCustodyWallet('u-attacker2', {
        address: victim.getPublicKey().toIotaAddress(),
        publicKey: Buffer.from(victim.getPublicKey().toRawBytes()),
        credentialId: 'cred-u-attacker2',
        wrapped: WRAPPED,
        proofSignature: await setupProof(attacker, 'u-attacker2', victim.getPublicKey().toIotaAddress()),
      }),
      /Besitznachweis/,
    );
    await assert.rejects(
      initSelfCustodyWallet('u-attacker2', {
        address: victim.getPublicKey().toIotaAddress(),
        publicKey: Buffer.from(victim.getPublicKey().toRawBytes()),
        credentialId: 'cred-u-attacker2',
        wrapped: WRAPPED,
        proofSignature: '',
      }),
      /Besitznachweis/,
    );
    assert.equal(getWalletByUser.get('u-attacker2'), undefined);
  });

  test('Nachweis für einen anderen Nutzer ist nicht übertragbar', async () => {
    const kp = new Ed25519Keypair();
    const proofForOther = await setupProof(kp, 'u-someone-else');
    await assert.rejects(
      initSelfCustodyWallet('u-attacker3', {
        publicKey: Buffer.from(kp.getPublicKey().toRawBytes()),
        credentialId: 'cred-u-attacker3',
        wrapped: WRAPPED,
        proofSignature: proofForOther,
      }),
      /Besitznachweis/,
    );
  });

  test('HTTP: POST /api/wallet/setup ohne Nachweis → 400', async () => {
    const victim = new Ed25519Keypair();
    const res = await request('u-attacker4', 'POST', '/setup', {
      credentialId: 'cred-u-attacker4',
      address: victim.getPublicKey().toIotaAddress(),
      publicKeyB64: Buffer.from(victim.getPublicKey().toRawBytes()).toString('base64'),
      wrapped: WRAPPED,
    });
    assert.equal(res.status, 400);
    assert.equal(getWalletByUser.get('u-attacker4'), undefined);
  });
});

// ---------------------------------------------------------------- 2
// Mini-App: walletRouter mit festem req.user (ohne Cookie-Session).
let server;
let baseUrl;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = req.get('x-test-user');
    req.user = id ? db.prepare('SELECT * FROM users WHERE id = ?').get(id) : null;
    next();
  });
  app.use('/', walletRouter);
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

async function request(userId, method, path, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-test-user': userId },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

describe('2 · Zahlungsanfragen nur mit passender Transaktion', () => {
  const MERCHANT = '0x' + 'aa'.repeat(32);
  let payer;

  before(async () => {
    addUser('u-pay');
    payer = new Ed25519Keypair();
    await initSelfCustodyWallet('u-pay', {
      publicKey: Buffer.from(payer.getPublicKey().toRawBytes()),
      credentialId: 'cred-u-pay',
      wrapped: WRAPPED,
      proofSignature: await setupProof(payer, 'u-pay'),
    });
  });

  function newPayRequest(id) {
    insertPayRequest.run(id, 'https://game.example', MERCHANT, '5000000000', 'Schwert', now(), now() + 600, null);
  }

  test('fremde/beliebige Tx-Bytes mit payRequestId → 400, nichts wird ausgeführt', async () => {
    newPayRequest('pr-attack');
    const res = await request('u-pay', 'POST', '/tx/submit', {
      txBytesB64: Buffer.from('selbstueberweisung-1-nano').toString('base64'),
      signatureB64: 'AA==',
      payRequestId: 'pr-attack',
    });
    // 400 (nicht 502) beweist: abgelehnt, bevor das Netzwerk kontaktiert wurde.
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'pay-request-mismatch');
    assert.equal(getPayRequest.get('pr-attack').status, 'pending');
  });

  test('Bindung gilt nur für Nutzer, Anfrage und exakte Bytes', () => {
    newPayRequest('pr-a');
    newPayRequest('pr-b');
    const bytes = Buffer.from('gebaute-tx-bytes').toString('base64');
    bindPayRequestTx({ userId: 'u-pay', payRequestId: 'pr-a', txBytesB64: bytes, expiresAt: now() + 60 });
    assert.equal(checkPayRequestTx({ userId: 'u-pay', payRequestId: 'pr-a', txBytesB64: bytes }).ok, true);
    assert.equal(checkPayRequestTx({ userId: 'u-pay', payRequestId: 'pr-b', txBytesB64: bytes }).ok, false);
    assert.equal(checkPayRequestTx({ userId: 'u-other', payRequestId: 'pr-a', txBytesB64: bytes }).ok, false);
    const other = Buffer.from('andere-tx-bytes').toString('base64');
    assert.equal(checkPayRequestTx({ userId: 'u-pay', payRequestId: 'pr-a', txBytesB64: other }).ok, false);
  });

  test('abgelaufene Bindung zählt nicht', () => {
    newPayRequest('pr-exp');
    const bytes = Buffer.from('alte-bytes').toString('base64');
    bindPayRequestTx({ userId: 'u-pay', payRequestId: 'pr-exp', txBytesB64: bytes, expiresAt: now() - 1 });
    assert.equal(checkPayRequestTx({ userId: 'u-pay', payRequestId: 'pr-exp', txBytesB64: bytes }).ok, false);
  });

  test('NFT-Transfer kann keine Zahlungsanfrage erfüllen', async () => {
    newPayRequest('pr-nft');
    const res = await request('u-pay', 'POST', '/tx/build', {
      to: MERCHANT, objectId: '0x' + '12'.repeat(32), payRequestId: 'pr-nft',
    });
    assert.equal(res.status, 400);
  });

  test('Endzustand einer Anfrage wird nie überschrieben', () => {
    newPayRequest('pr-final');
    updatePayRequestStatus.run('rejected', null, 'pr-final');
    updatePayRequestStatus.run('confirmed', 'digest-x', 'pr-final');
    const pr = getPayRequest.get('pr-final');
    assert.equal(pr.status, 'rejected');
    assert.equal(pr.tx_digest, null);
  });
});

// ---------------------------------------------------------------- 3
describe('3 · Facilitator bindet Zahlungsbeweis an den Zahler', () => {
  const PAY_TO = '0x' + 'ab'.repeat(32);
  const AMOUNT = '10000000';
  const payer = new Ed25519Keypair();
  const attacker = new Ed25519Keypair();
  const PAYER_ADDR = payer.getPublicKey().toIotaAddress();

  function fakeTx({ digest, sender = PAYER_ADDR, timestampMs = Date.now(), amount = AMOUNT } = {}) {
    return {
      digest,
      timestampMs: String(timestampMs),
      transaction: { data: { sender } },
      effects: { status: { status: 'success' } },
      balanceChanges: [{ owner: { AddressOwner: PAY_TO }, coinType: '0x2::iota::IOTA', amount }],
    };
  }
  const fetcher = (tx) => async () => tx;
  const nonceFor = (resource = '/r') => issuePaymentNonce({
    network: 'testnet', payTo: PAY_TO, amountNanos: AMOUNT, resource,
  }).nonce;
  const sign = async (kp, nonce, digest) => (await kp.signPersonalMessage(
    enc(paymentProofMessage({ nonce, digest })),
  )).signature;
  const base = { network: 'testnet', payTo: PAY_TO, amountNanos: AMOUNT, resource: '/r' };

  test('Zahler mit gültiger Signatur → settle ok, danach Replay', async () => {
    const digest = 'DigestLegit1111111111111111';
    const nonce = nonceFor();
    const signature = await sign(payer, nonce, digest);
    const args = { ...base, digest, nonce, signature, fetchTx: fetcher(fakeTx({ digest })) };
    const r = await settlePayment(args);
    assert.equal(r.ok, true, r.error);
    assert.equal(r.payer, PAYER_ADDR);
    const again = await settlePayment(args);
    assert.equal(again.code, 'replay');
  });

  test('Front-Runner mit fremdem Digest (eigene Signatur) → signature', async () => {
    const digest = 'DigestVictim222222222222222';
    const nonce = nonceFor();
    const r = await settlePayment({
      ...base, digest, nonce, signature: await sign(attacker, nonce, digest), fetchTx: fetcher(fakeTx({ digest })),
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'signature');
  });

  test('gescheiterter Fremdversuch "verbrennt" den Beweis nicht', async () => {
    const digest = 'DigestNoBurn333333333333333';
    const tx = fakeTx({ digest });
    const n1 = nonceFor();
    const bad = await settlePayment({ ...base, digest, nonce: n1, signature: 'AA==', fetchTx: fetcher(tx) });
    assert.equal(bad.ok, false);
    const n2 = nonceFor();
    const good = await settlePayment({
      ...base, digest, nonce: n2, signature: await sign(payer, n2, digest), fetchTx: fetcher(tx),
    });
    assert.equal(good.ok, true, good.error);
  });

  test('ohne Nonce/Signatur → abgelehnt (keine Abwärtskompatibilität)', async () => {
    const digest = 'DigestNoNonce44444444444444';
    const r1 = await verifyPayment({ ...base, digest, fetchTx: fetcher(fakeTx({ digest })) });
    assert.equal(r1.code, 'nonce');
    const r2 = await verifyPayment({ ...base, digest, nonce: nonceFor(), fetchTx: fetcher(fakeTx({ digest })) });
    assert.equal(r2.code, 'signature');
  });

  test('Tx älter als die Nonce (alte Zahlung wiederverwenden) → stale', async () => {
    const digest = 'DigestOld555555555555555555';
    const nonce = nonceFor();
    const r = await verifyPayment({
      ...base, digest, nonce, signature: await sign(payer, nonce, digest),
      fetchTx: fetcher(fakeTx({ digest, timestampMs: Date.now() - 24 * 3600_000 })),
    });
    assert.equal(r.code, 'stale');
  });

  test('Nonce für andere Bedingungen (Betrag/Ressource/Empfänger) → nonce', async () => {
    const digest = 'DigestMismatch666666666666';
    const nonce = nonceFor('/andere-ressource');
    const sig = await sign(payer, nonce, digest);
    const tx = fetcher(fakeTx({ digest }));
    assert.equal((await verifyPayment({ ...base, digest, nonce, signature: sig, fetchTx: tx })).code, 'nonce');
    const n2 = nonceFor();
    const sig2 = await sign(payer, n2, digest);
    assert.equal((await verifyPayment({
      ...base, amountNanos: '1', digest, nonce: n2, signature: sig2, fetchTx: tx,
    })).code, 'nonce');
  });

  test('eine Nonce gilt nur einmal (auch mit neuer Zahlung)', async () => {
    const nonce = nonceFor();
    const d1 = 'DigestOnce1777777777777777';
    const d2 = 'DigestOnce2888888888888888';
    const r1 = await settlePayment({
      ...base, digest: d1, nonce, signature: await sign(payer, nonce, d1), fetchTx: fetcher(fakeTx({ digest: d1 })),
    });
    assert.equal(r1.ok, true, r1.error);
    const r2 = await settlePayment({
      ...base, digest: d2, nonce, signature: await sign(payer, nonce, d2), fetchTx: fetcher(fakeTx({ digest: d2 })),
    });
    assert.equal(r2.code, 'replay');
  });

  test('noch nicht finale Tx (ohne Zeitstempel) → pending', async () => {
    const digest = 'DigestPending9999999999999';
    const nonce = nonceFor();
    const tx = fakeTx({ digest });
    delete tx.timestampMs;
    const r = await verifyPayment({
      ...base, digest, nonce, signature: await sign(payer, nonce, digest), fetchTx: fetcher(tx),
    });
    assert.equal(r.code, 'pending');
  });
});

// ---------------------------------------------------------------- 4
describe('4 · Mintly-Login-Secret ist nie der Master-Key', () => {
  test('ohne eigenes Secret: Fehler statt Fallback auf ORANGE_MASTER_KEY', () => {
    delete process.env.ORANGE_MINTLY_LOGIN_SECRET;
    assert.throws(() => mintlyLoginSecretFromEnv(), /nicht konfiguriert/);
    assert.throws(() => mintLoginAttestation('0x' + '11'.repeat(32), 'n1', 'https://app.example/cb'), /nicht konfiguriert/);
  });

  test('Secret gleich Master-Key → abgelehnt', () => {
    process.env.ORANGE_MINTLY_LOGIN_SECRET = MASTER.toUpperCase();
    assert.throws(() => mintlyLoginSecretFromEnv(), /ORANGE_MASTER_KEY/);
  });

  test('zu kurzes Secret → abgelehnt', () => {
    process.env.ORANGE_MINTLY_LOGIN_SECRET = 'kurz';
    assert.throws(() => mintlyLoginSecretFromEnv(), /zu kurz/);
  });

  test('eigenes Secret wird für das HMAC verwendet', () => {
    const secret = 'mintly-shared-secret-'.padEnd(40, 'x');
    process.env.ORANGE_MINTLY_LOGIN_SECRET = secret;
    const address = '0x' + 'AB'.repeat(32);
    const { attest, exp } = mintLoginAttestation(address, 'nonce-1', 'https://app.example/cb');
    const expected = createHmac('sha256', secret).update(`${address.toLowerCase()}:nonce-1:${exp}`).digest('hex');
    assert.equal(attest, expected);
    const withMaster = createHmac('sha256', MASTER).update(`${address.toLowerCase()}:nonce-1:${exp}`).digest('hex');
    assert.notEqual(attest, withMaster);
    delete process.env.ORANGE_MINTLY_LOGIN_SECRET;
  });
});
