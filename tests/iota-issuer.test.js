// did:iota-Aussteller: Signatur, Sperrung (RevocationBitmap2022), Stilllegung und Nachprüfung
// erteilter Freigaben. Die DID-Dokumente sind echt (IOTA-Identity-Bibliothek), nur der Knoten fehlt.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';
import * as wasm from '@iota/identity-wasm/node/index.js';

const MAINNET = `did:iota:0x${'ab'.repeat(32)}`;
const TESTNET = `did:iota:testnet:0x${'cd'.repeat(32)}`;
Object.assign(process.env, {
  ORANGE_DB_PATH: join(mkdtempSync(join(tmpdir(), 'ob-iotaiss-')), 't.db'), ORANGE_MASTER_KEY: '66'.repeat(32),
  ORANGE_CUSTODIAL_MODE: '1', ORANGE_TRUSTED_ISSUERS: `MemberCredential=${MAINNET},MemberCredential=${TESTNET}`,
});
const { db, insertUser, getEntitlement, now } = await import('../server/db.js');
const { createProject } = await import('../server/projects.js');
const { parseTrustedIssuers } = await import('../server/config.js');
const { verifyCredentialJwt } = await import('../server/identity/vc.js');
const { issuerSource } = await import('../server/identity/iota-issuer.js');
const { evaluateAndGrant, policyCheckLive } = await import('../server/identity/policy.js');

insertUser.run('verein', 'verein', 'verein', now(), 0);
insertUser.run('mitglied', 'mitglied', 'mitglied', now(), 0);
createProject('verein', { name: 'Verein', allowedOrigins: [] });
const project = { id: db.prepare('SELECT id FROM projects').get().id, network: 'mainnet' };
const POLICY = 'cred:MemberCredential';
const key = new Ed25519Keypair();
const b64u = (x) => Buffer.from(x).toString('base64url');

function issuerDoc(did, keypair = key) {
  const id = wasm.IotaDID.parse(did);
  const doc = wasm.IotaDocument.newWithId(id);
  const jwk = wasm.Jwk.fromJSON({ kty: 'OKP', crv: 'Ed25519', alg: 'EdDSA', x: b64u(keypair.getPublicKey().toRawBytes()) });
  doc.insertMethod(wasm.VerificationMethod.newFromJwk(id, jwk, 'key-1'), wasm.MethodScope.VerificationMethod());
  doc.insertService(new wasm.RevocationBitmap().toService(id.join('#revocation')));
  return doc;
}
const bitmapStatus = (did, index = 5) =>
  ({ id: `${did}?index=${index}#revocation`, type: 'RevocationBitmap2022', revocationBitmapIndex: String(index) });

async function issue({ did = MAINNET, signer = key, status = bitmapStatus(did), exp = now() + 3600, kid = `${did}#key-1`, alg = 'EdDSA' } = {}) {
  const input = [{ alg, typ: 'JWT', kid }, {
    iss: did, sub: 'did:key:zMitglied', nbf: now() - 10, exp, jti: 'urn:uuid:1',
    vc: {
      '@context': ['https://www.w3.org/2018/credentials/v1'], type: ['VerifiableCredential', 'MemberCredential'],
      credentialSubject: { active: true }, ...(status ? { credentialStatus: status } : {}),
    },
  }].map((x) => b64u(JSON.stringify(x))).join('.');
  return `${input}.${b64u(await signer.sign(new TextEncoder().encode(input)))}`;
}

let docs; let deactivated; let offline; let lookups;
beforeEach(() => {
  docs = { [MAINNET]: issuerDoc(MAINNET), [TESTNET]: issuerDoc(TESTNET) };
  deactivated = false; offline = false; lookups = 0;
  db.exec('DELETE FROM entitlements');
  issuerSource.resolve = async (did) => {
    lookups++;
    if (offline) throw new Error('fetch failed');
    return { doc: docs[did], deactivated };
  };
});
const grant = async (jwt, p = project) => evaluateAndGrant({
  project: p, userId: 'mitglied', policyId: POLICY, vcPayload: (await verifyCredentialJwt(jwt)).payload, jwt,
});
const check = () => policyCheckLive(project, 'mitglied', [POLICY]);
const age = (seconds) => db.prepare('UPDATE entitlements SET status_checked_at = ?').run(now() - seconds);

test('Gültiger Nachweis wird angenommen, auch ohne Sperrlisten-Eintrag', async () => {
  assert.equal((await grant(await issue())).ok, true);
  assert.equal((await grant(await issue({ status: null }))).ok, true);
});

test('Fremde Signatur, fremder Schlüssel, abgelaufen, anderer Algorithmus → abgelehnt', async () => {
  const rogue = new Ed25519Keypair();
  for (const bad of [
    { signer: rogue }, { kid: `${MAINNET}#key-2` }, { kid: `${TESTNET}#key-1` }, { exp: now() - 10 }, { alg: 'none' },
  ]) await assert.rejects(issue(bad).then(verifyCredentialJwt), JSON.stringify(Object.keys(bad)));
  const [h, p, s] = (await issue()).split('.');
  const forged = JSON.parse(Buffer.from(p, 'base64url')); forged.sub = 'did:key:zAnderer';
  await assert.rejects(verifyCredentialJwt([h, b64u(JSON.stringify(forged)), s].join('.')));
});

test('Gesperrt, stillgelegt oder unbekanntes Sperrverfahren → abgelehnt', async () => {
  const jwt = await issue();
  docs[MAINNET].revokeCredentials('revocation', 5);
  await assert.rejects(verifyCredentialJwt(jwt), /gesperrt/);
  await verifyCredentialJwt(await issue({ status: bitmapStatus(MAINNET, 6) })); // Nachbar bleibt gültig
  deactivated = true;
  await assert.rejects(verifyCredentialJwt(await issue({ status: null })), /stillgelegt/);
  deactivated = false;
  for (const status of [
    { id: 'https://x.example/list#1', type: 'StatusList2021Entry', statusPurpose: 'revocation', statusListIndex: '1', statusListCredential: 'https://x.example/list' },
    { ...bitmapStatus(MAINNET), id: `${MAINNET}?index=5#fehlt` },
    { ...bitmapStatus(MAINNET), id: `${TESTNET}?index=5#revocation` },
    { ...bitmapStatus(MAINNET), revocationBitmapIndex: '7' },
  ]) await assert.rejects(issue({ status }).then(verifyCredentialJwt), { code: 'credential-rejected' }, JSON.stringify(status));
});

test('Andere Schreibweise der DID (Chain-ID) → klare Meldung statt Signaturfehler', async () => {
  const alias = TESTNET.replace('testnet', '2304aa97');
  docs[alias] = docs[TESTNET];
  await assert.rejects(issue({ did: alias }).then(verifyCredentialJwt), /bitte als „did:iota:testnet:/);
});

test('Testnetz-Aussteller gilt nicht für Mainnet-Projekte', async () => {
  const jwt = await issue({ did: TESTNET });
  assert.equal((await grant(jwt)).code, 'demo-on-mainnet');
  assert.equal((await grant(jwt, { ...project, network: 'testnet' })).ok, true);
});

test('Spätere Sperrung entzieht eine erteilte Freigabe', async () => {
  await grant(await issue());
  lookups = 0;
  docs[MAINNET].revokeCredentials('revocation', 5);
  assert.equal((await check()).ok, true);
  assert.equal(lookups, 0, 'innerhalb von 5 Minuten keine neue Abfrage');
  age(301);
  assert.deepEqual(await check(), { ok: false, missing: [POLICY] });
  assert.equal(getEntitlement.get('mitglied', project.id, POLICY), undefined);
});

test('Entfernter Signaturschlüssel und Stilllegung entziehen die Freigabe', async () => {
  await grant(await issue({ status: null }));
  age(301);
  docs[MAINNET].removeMethod(wasm.DIDUrl.parse(`${MAINNET}#key-1`));
  assert.equal((await check()).ok, false);

  docs[MAINNET] = issuerDoc(MAINNET);
  await grant(await issue({ status: null }));
  age(301);
  assert.equal((await check()).ok, true);
  age(301);
  deactivated = true;
  assert.equal((await check()).ok, false);
});

test('Knoten nicht erreichbar: 1 Stunde Kulanz, danach gesperrt, Freigabe bleibt erhalten', async () => {
  await grant(await issue());
  offline = true;
  age(301);
  assert.equal((await check()).ok, true);
  age(3601);
  assert.deepEqual(await check(), { ok: false, missing: [POLICY] });
  offline = false;
  assert.equal((await check()).ok, true);
});

test('ORANGE_TRUSTED_ISSUERS nimmt did:iota an, aber keine unvollständigen DIDs', () => {
  assert.equal(parseTrustedIssuers(`A=${MAINNET},B=${TESTNET}`).length, 2);
  for (const bad of ['did:iota:0x12', 'did:iota:testnet:', 'did:web:x']) assert.throws(() => parseTrustedIssuers(`A=${bad}`));
});
