// Vertrauensregeln für Nachweise: Upload schafft kein Vertrauen, /share und /status
// prüfen die angefragte Policy, Altlasten aus v1.8.0 werden entfernt.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';

const dir = mkdtempSync(join(tmpdir(), 'ob-idtrust-'));
const { didKeyFromPublicKey } = await import('../server/identity/didkey.js');
const didOf = (kp) => didKeyFromPublicKey(kp.getPublicKey().toRawBytes());
const trusted = new Ed25519Keypair();
const rogue = new Ed25519Keypair();
Object.assign(process.env, {
  ORANGE_DB_PATH: join(dir, 't.db'), ORANGE_MASTER_KEY: '66'.repeat(32), ORANGE_CUSTODIAL_MODE: '1',
  ORANGE_TRUSTED_ISSUERS: `AgeCredential=${didOf(trusted)}, OpenBadgeCredential=${didOf(trusted)}`,
  ORANGE_WALTID_ISSUER_URL: '',
});

const express = (await import('express')).default;
const {
  db, insertUser, insertVerifyRequest, getVerifyRequest, upsertEntitlement, insertTrustedIssuer, now,
} = await import('../server/db.js');
const { config, parseTrustedIssuers } = await import('../server/config.js');
const { createWalletForUser } = await import('../server/wallet.js');
const { createProject } = await import('../server/projects.js');
const { signCredentialJwt, verifyCredentialJwt, nowSec } = await import('../server/identity/vc.js');
const { getUserDid } = await import('../server/identity/issuer.js');
const { evaluateAndGrant } = await import('../server/identity/policy.js');
const { identityRouter } = await import('../server/routes/identity.js');

for (const u of ['betreiber', 'spieler']) { insertUser.run(u, u, u, now(), 0); createWalletForUser(u); }
const projectId = createProject('betreiber', { name: 'Spiel', allowedOrigins: [] }).id
  ?? db.prepare('SELECT id FROM projects').get().id;
const mainnetProject = { id: projectId, network: 'mainnet', age_policy: 18 };

const app = express().use(express.json())
  .use((req, _res, next) => { req.user = { id: 'spieler', network: 'testnet' }; next(); })
  .use('/api/identity', identityRouter);
let server;
let base;
before(async () => {
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}/api/identity`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
const call = async (path, body) => {
  const r = await fetch(base + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};

const credential = (issuer, type = 'AgeCredential', claims = { ageOver18: true }) => signCredentialJwt({
  issuerKeypair: issuer, issuerDid: didOf(issuer), subjectDid: getUserDid('spieler'),
  type, claims, expiresAt: nowSec() + 3600,
});
const grant = async (jwt, policyId = 'age18') => evaluateAndGrant({
  project: mainnetProject, userId: 'spieler', policyId, vcPayload: (await verifyCredentialJwt(jwt)).payload, jwt,
});

test('Store: selbst signierter Nachweis macht seinen Aussteller nicht vertrauenswürdig', async () => {
  const jwt = await credential(rogue);
  assert.equal((await call('/oid4vci/store', { jwt })).status, 503, 'ohne walt.id-Konfiguration gesperrt');

  config.waltidIssuerBaseUrl = 'http://127.0.0.1:7005';
  try {
    assert.equal((await call('/oid4vci/store', { jwt })).status, 200);
  } finally { config.waltidIssuerBaseUrl = ''; }
  assert.equal((await grant(jwt)).code, 'untrusted-issuer');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM trusted_issuers WHERE issuer_did = ?').get(didOf(rogue)).n, 0);
});

test('/share und /status verlangen die angefragte Policy, auch ohne Altersregel im Projekt', async () => {
  const policy = 'cred:OpenBadgeCredential';
  insertVerifyRequest.run('vr1', projectId, policy, 'https://spiel.example', now(), now() + 600);
  const status = () => call(`/status/${projectId}?policy=${encodeURIComponent(policy)}`);

  assert.deepEqual((await status()).body, { required: [policy], ok: false, missing: [policy] });
  assert.equal((await call('/share/vr1', {})).status, 403);
  assert.equal(getVerifyRequest.get('vr1').status, 'pending');

  assert.equal((await grant(await credential(trusted, 'OpenBadgeCredential', {}), policy)).ok, true);
  assert.equal((await status()).body.ok, true);
  assert.equal((await call('/share/vr1', {})).status, 200);
  assert.equal(getVerifyRequest.get('vr1').status, 'verified');
});

test('/status: ohne policy gilt die Projektregel, unbekannte Policy → 400', async () => {
  assert.deepEqual((await call(`/status/${projectId}`)).body, { required: [], ok: true, missing: [] });
  assert.equal((await call(`/status/${projectId}?policy=foo`)).status, 400);
});

test('ORANGE_TRUSTED_ISSUERS: freigegebener Aussteller zählt, nur für seinen Typ', async () => {
  assert.equal((await grant(await credential(trusted))).ok, true);
  assert.equal((await grant(await credential(trusted, 'KycCredential', {}), 'cred:KycCredential')).code, 'untrusted-issuer');
  assert.deepEqual(parseTrustedIssuers(''), []);
  assert.throws(() => parseTrustedIssuers('did:key:z6Mk'), /ungültiger Eintrag/);
  assert.throws(() => parseTrustedIssuers('AgeCredential=did:web:x'), /ungültiger Eintrag/);
});

test('Migration v18 entfernt automatisch eingetragene Aussteller und deren Entitlements', () => {
  db.exec('DELETE FROM entitlements; DELETE FROM trusted_issuers');
  insertTrustedIssuer.run('instance', 'AgeCredential', 'did:rogue', 0, 'walt.id OID4VCI (http://x)');
  insertTrustedIssuer.run('instance', 'AgeCredential', 'did:rogue2', 0, 'OID4VCI external issuer');
  insertTrustedIssuer.run('instance', 'AgeCredential', 'did:manuell', 0, 'vom Betreiber');
  const ent = { userId: 'spieler', projectId, proofHash: 'h', verifiedAt: now(), expiresAt: now() + 999, statusRef: null };
  upsertEntitlement.run({ ...ent, policyId: 'age18', issuerDid: 'did:rogue' });
  upsertEntitlement.run({ ...ent, policyId: 'age16', issuerDid: 'did:manuell' });
  // Spalten aus v20/v21 zurücknehmen, sonst scheitert das erneute Anlegen.
  db.exec('DROP INDEX idx_age_checks_return; ALTER TABLE age_checks DROP COLUMN return_hash; ALTER TABLE age_checks DROP COLUMN confirmed_at;'
    + 'ALTER TABLE entitlements DROP COLUMN status_ref; ALTER TABLE entitlements DROP COLUMN status_checked_at');
  db.pragma('user_version = 17');
  const r = spawnSync(process.execPath, ['-e', "import('./server/db.js').then(() => process.exit(0))"], { env: process.env });
  assert.equal(r.status, 0, String(r.stderr));
  assert.deepEqual(db.prepare('SELECT issuer_did FROM trusted_issuers').pluck().all(), ['did:manuell']);
  assert.deepEqual(db.prepare('SELECT issuer_did FROM entitlements').pluck().all(), ['did:manuell']);
});
