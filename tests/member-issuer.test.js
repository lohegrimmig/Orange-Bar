// Aussteller-Seite für Vereine: einrichten, beitreten, ausstellen, verlängern, sperren.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';

Object.assign(process.env, {
  ORANGE_DB_PATH: join(mkdtempSync(join(tmpdir(), 'ob-club-')), 't.db'), ORANGE_MASTER_KEY: '66'.repeat(32), ORANGE_CUSTODIAL_MODE: '1',
});
const { state } = await import('./helpers/fake-chain.js');
const { db, insertUser, listVaultCredentials, getVaultCredential, getEntitlement, now } = await import('../server/db.js');
const { createWalletForUser } = await import('../server/wallet.js');
const { createProject } = await import('../server/projects.js');
const { decrypt } = await import('../server/crypto.js');
const { verifyCredentialJwt } = await import('../server/identity/vc.js');
const { evaluateAndGrant, policyCheckLive } = await import('../server/identity/policy.js');
const { issuerRouter } = await import('../server/routes/issuer.js');
const { signMemberCredential } = await import('../public/identity-oid4.js');
const { decodeIotaPrivateKey } = await import('@iota/iota-sdk/cryptography');
const express = (await import('express')).default;

const keys = {};
for (const u of ['verein', 'anna', 'ben', 'fremd']) {
  insertUser.run(u, u, u, now(), 0);
  createWalletForUser(u);
  const kp = keys[u] = new Ed25519Keypair();
  db.prepare('UPDATE wallets SET self_custody = 1, address = ?, public_key = ? WHERE user_id = ?')
    .run(kp.toIotaAddress(), Buffer.from(kp.getPublicKey().toRawBytes()), u);
}
const seed = (u) => decodeIotaPrivateKey(keys[u].getSecretKey()).secretKey;

let server; let base;
before(async () => {
  const app = express().use(express.json())
    .use((req, _res, next) => { const id = req.get('x-user'); if (id) req.user = { id, network: 'testnet' }; next(); })
    .use('/', issuerRouter);
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const call = async (user, path, body, method) => {
  const r = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(user ? { 'x-user': user } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, ...await r.json() };
};
const sendTx = async (user, txBytesB64, signer = user) => call(user, '/tx', {
  txBytesB64, signatureB64: (await keys[signer].signTransaction(new Uint8Array(Buffer.from(txBytesB64, 'base64')))).signature,
});
const me = () => call('verein', '/');
const member = async (label) => (await me()).members.find((m) => m.label === label);
const issue = async (ids, months = 12, signer = 'verein') => {
  const { items } = await call('verein', '/issue/prepare', { memberIds: ids, months });
  const { issuer } = await me();
  return call('verein', '/issue/submit', {
    items: await Promise.all(items.map(async (i) => ({ memberId: i.memberId, jwt: await signMemberCredential(i.signingInput, issuer.did, seed(signer)) }))),
  });
};
const credential = (user) => {
  const row = listVaultCredentials.all(user)[0];
  return row && decrypt(getVaultCredential.get(row.id, user).ciphertext).toString('utf8');
};
let code; let project;

test('Nur angemeldet und mit Self-Custody', async () => {
  assert.equal((await call(null, '/')).status, 401);
  db.prepare("UPDATE wallets SET self_custody = 0 WHERE user_id = 'fremd'").run();
  assert.equal((await call('fremd', '/setup/prepare', { name: 'X' })).code, 'not-self-custody');
});

test('Einrichten: Name geprüft, fremde Unterschrift abgelehnt, nach Abbruch keine zweite Zahlung', async () => {
  for (const name of ['', '   ', 'x'.repeat(61)]) assert.equal((await call('verein', '/setup/prepare', { name })).code, 'bad-name');
  const { txBytesB64 } = await call('verein', '/setup/prepare', { name: 'SV Test' });
  assert.equal((await sendTx('verein', txBytesB64, 'ben')).status, 400);
  assert.equal((await sendTx('verein', txBytesB64)).ok, true);
  state.lag = true;
  assert.equal((await call('verein', '/setup/finish', { name: 'SV Test' })).code, 'not-ready');
  state.lag = false;
  assert.equal((await call('verein', '/setup/prepare', { name: 'SV Test' })).ready, true, 'Tab geschlossen → DID wird wiedergefunden');
  assert.equal((await call('verein', '/setup/finish', { name: 'SV Test' })).ok, true);
  assert.equal((await call('verein', '/setup/prepare', { name: 'Zweiter' })).code, 'issuer-exists');
  assert.equal(state.txs, 1);
  code = (await me()).issuer.joinCode;
  createProject('verein', { name: 'App', allowedOrigins: [] });
  project = { ...db.prepare('SELECT * FROM projects').get(), network: 'testnet' };
});

test('Beitreten: Name verschlüsselt, Anfrage nicht überschreibbar, zurückziehbar', async () => {
  assert.equal((await call('anna', '/join/falsch')).code, 'bad-link');
  await call('anna', `/join/${code}`, { label: 'Anna\u202E  A.' });
  await call('anna', `/join/${code}`, { label: 'Vorstand' });
  assert.deepEqual((await me()).members.map((m) => [m.label, m.status]), [['Anna A.', 'requested']]);
  assert.ok(!db.prepare('SELECT label_ciphertext l FROM issuer_members').get().l.includes('Anna'));
  await call('ben', `/join/${code}`, { label: 'Ben' });
  await call('ben', `/join/${code}`, undefined, 'DELETE');
  assert.equal(await member('Ben'), undefined);
  await call('ben', `/join/${code}`, { label: 'Ben' });
});

test('Ausstellen: nur mit Vereinsschlüssel und unverändertem Inhalt', async () => {
  const anna = await member('Anna A.');
  assert.equal((await issue([anna.id], 12, 'ben')).status, 400, 'fremder Schlüssel');
  assert.equal((await call('verein', '/issue/prepare', { memberIds: [anna.id], months: 999 })).code, 'bad-validity');

  const { items: [item] } = await call('verein', '/issue/prepare', { memberIds: [anna.id], months: 12 });
  const { issuer } = await me();
  const [h, p] = item.signingInput.split('.');
  const original = JSON.parse(Buffer.from(p, 'base64url'));
  for (const change of [
    (x) => { x.exp += 10 * 365 * 86400; }, (x) => { delete x.vc.credentialStatus; }, (x) => { x.vc.credentialSubject.rolle = 'Vorstand'; },
  ]) {
    const x = structuredClone(original); change(x);
    const jwt = await signMemberCredential(`${h}.${Buffer.from(JSON.stringify(x)).toString('base64url')}`, issuer.did, seed('verein'));
    assert.equal((await call('verein', '/issue/submit', { items: [{ memberId: anna.id, jwt }] })).code, 'credential-mismatch');
  }
  assert.equal(listVaultCredentials.all('anna').length, 0);

  const ben = await member('Ben');
  assert.equal((await issue([anna.id, ben.id])).issued, 2);
  const { payload } = await verifyCredentialJwt(credential('anna'));
  assert.equal(payload.vc.credentialSubject.memberOf, 'SV Test');
  assert.doesNotMatch(JSON.stringify(payload), /Anna/);
  assert.equal((await call('anna', `/join/${code}`)).membership.status, 'issued');
});

test('Browser unterschreibt nichts anderes als eigene Mitgliedsnachweise', async () => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sign = (payload) => signMemberCredential(`${b({ alg: 'EdDSA' })}.${b(payload)}`, 'did:iota:0x1', seed('verein'));
  await assert.rejects(sign({ iss: 'did:iota:0x1', vc: { type: ['VerifiableCredential', 'AgeCredential'] } }));
  await assert.rejects(sign({ iss: 'did:iota:0x2', vc: { type: ['VerifiableCredential', 'MemberCredential'] } }));
});

const grant = async (user, p = project) => {
  const jwt = credential(user);
  return evaluateAndGrant({ project: p, userId: user, policyId: 'cred:MemberCredential', vcPayload: (await verifyCredentialJwt(jwt)).payload, jwt });
};

test('Gilt automatisch nur in Projekten desselben Kontos', async () => {
  assert.equal((await grant('anna')).ok, true);
  assert.equal((await grant('ben')).ok, true);
  assert.equal((await grant('anna', { ...project, barkeeper_id: 'fremd' })).code, 'untrusted-issuer');
  assert.equal((await grant('anna', { ...project, network: 'mainnet' })).code, 'demo-on-mainnet');
});

test('Verlängern ersetzt den Nachweis und behält den Sperrlisten-Platz', async () => {
  const before_ = (await verifyCredentialJwt(credential('anna'))).payload;
  assert.equal((await issue([(await member('Anna A.')).id], 24)).issued, 1);
  assert.equal(listVaultCredentials.all('anna').length, 1);
  const { payload } = await verifyCredentialJwt(credential('anna'));
  assert.ok(payload.exp > before_.exp);
  assert.deepEqual(payload.vc.credentialStatus, before_.vc.credentialStatus);
});

test('Sperren: erst die Blockchain zählt, dann sofort wirksam; andere bleiben gültig', async () => {
  const anna = await member('Anna A.');
  assert.equal((await call('verein', `/members/${anna.id}`, undefined, 'DELETE')).code, 'still-valid');
  const { txBytesB64 } = await call('verein', '/revoke/prepare', { memberIds: [anna.id] });
  assert.equal((await member('Anna A.')).status, 'issued', 'vorbereitet ist nicht gesperrt');
  await sendTx('verein', txBytesB64);
  assert.equal((await member('Anna A.')).status, 'revoked');
  await assert.rejects(verifyCredentialJwt(credential('anna')), /gesperrt/);
  assert.equal(getEntitlement.get('anna', project.id, 'cred:MemberCredential'), undefined);
  assert.equal((await policyCheckLive(project, 'ben', ['cred:MemberCredential'])).ok, true);
  assert.equal((await call('verein', '/issue/prepare', { memberIds: [anna.id], months: 12 })).code, 'bad-member');
});

test('Nach Sperrung neu anfragen: neuer Platz, alter Nachweis bleibt gesperrt', async () => {
  const old = credential('anna');
  await call('anna', `/join/${code}`, { label: 'Anna neu' });
  assert.equal((await issue([(await member('Anna neu')).id])).issued, 1);
  await verifyCredentialJwt(credential('anna'));
  await assert.rejects(verifyCredentialJwt(old), /gesperrt/);
});

test('Fremde Vereine, ersetzter Link, Ausfall der Blockchain', async () => {
  const ben = await member('Ben');
  assert.equal((await call('ben', '/revoke/prepare', { memberIds: [ben.id] })).code, 'no-issuer');
  const { joinCode } = await call('verein', '/join-code', {});
  assert.notEqual(joinCode, code);
  assert.equal((await call('fremd', `/join/${code}`)).status, 404);
  state.offline = true;
  const offline = await me();
  state.offline = false;
  assert.equal(offline.chainOk, false);
  assert.equal(offline.members.length, 2);
});
