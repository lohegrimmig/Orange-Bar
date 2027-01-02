// Altersprüfung mit Ausweis: Bewertung, einmaliges Ausstellen, Sandbox ≠ Mainnet. Ohne Netzwerk.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

Object.assign(process.env, {
  ORANGE_DB_PATH: join(mkdtempSync(join(tmpdir(), 'ob-didit-')), 't.db'), ORANGE_MASTER_KEY: '66'.repeat(32),
  ORANGE_CUSTODIAL_MODE: '1', ORANGE_DIDIT_API_KEY: 'sk_test_x', ORANGE_DIDIT_WORKFLOW_ID: 'wf',
});
const { db, insertUser, latestAgeCheck, listVaultCredentials, getVaultCredential, now } = await import('../server/db.js');
const { config } = await import('../server/config.js');
const { createWalletForUser } = await import('../server/wallet.js');
const { createProject } = await import('../server/projects.js');
const { decrypt } = await import('../server/crypto.js');
const { verifyCredentialJwt } = await import('../server/identity/vc.js');
const { evaluateAndGrant } = await import('../server/identity/policy.js');
const { startAgeCheck, refreshAgeCheck, evaluateDecision, confirmableAgeCheck, confirmAndIssueAgeCheck } = await import('../server/identity/didit.js');

insertUser.run('betreiber', 'betreiber', 'betreiber', now(), 0);
createProject('betreiber', { name: 'Spiel', allowedOrigins: [] });
const projectId = db.prepare('SELECT id FROM projects').get().id;

const born = (years) => `${new Date().getUTCFullYear() - years}-01-01`;
const ok = (extra = {}) => [{ status: 'Approved', ...extra }];
const approved = (extra = {}) => ({
  status: 'Approved', environment: 'live', id_verifications: ok({ date_of_birth: born(30), first_name: 'GEHEIM' }),
  liveness_checks: ok(), face_matches: ok(), ...extra,
});

let calls; let decision; let createResponse; let n = 0; let user;
beforeEach(() => {
  user = `u${++n}`;
  insertUser.run(user, user, user, now(), 0);
  createWalletForUser(user);
  calls = [];
  decision = { status: 'Not Started', environment: 'live' };
  createResponse = { session_id: `s-${user}`, url: 'https://verify.didit.me/session/abc' };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, ...init });
    if (init.method === 'POST') return Response.json(createResponse, { status: 201 });
    const check = latestAgeCheck.get(user);
    return decision === null ? new Response('', { status: 404 })
      : Response.json({ session_id: check.session_id, workflow_id: 'wf', vendor_data: check.id, ...decision });
  };
});
const posts = () => calls.filter((c) => c.method === 'POST');
const start = () => startAgeCheck(user, 'https://wallet.example/');
const returnToken = () => new URL(JSON.parse(posts().at(-1).body).callback).searchParams.get('agecheck');
/** Wie die Route nach erfolgreicher Passkey-Prüfung. */
const confirm = () => confirmAndIssueAgeCheck(user, confirmableAgeCheck(user, returnToken()));
const grantMainnet = async (id) => {
  const jwt = decrypt(getVaultCredential.get(id, user).ciphertext).toString('utf8');
  const { payload } = await verifyCredentialJwt(jwt);
  return { payload, result: evaluateAndGrant({ project: { id: projectId, network: 'mainnet' }, userId: user, policyId: 'age18', vcPayload: payload, jwt }) };
};

test('Start: schickt keine Nutzerdaten und setzt eine offene Prüfung fort', async () => {
  assert.deepEqual(await start(), { url: createResponse.url });
  const body = JSON.parse(posts()[0].body);
  assert.deepEqual(Object.keys(body).sort(), ['callback', 'callback_method', 'vendor_data', 'workflow_id']);
  assert.notEqual(body.vendor_data, user);
  assert.equal(body.callback_method, 'completer');
  assert.equal(posts()[0].headers['x-api-key'], 'sk_test_x');
  await start();
  assert.equal(posts().length, 1, 'kein zweiter kostenpflichtiger Vorgang');
});

test('Start: fremde Links, fehlende Einrichtung und Tageslimit werden abgelehnt', async () => {
  createResponse.url = 'https://verify.didit.me.evil.example/x';
  await assert.rejects(start(), { code: 'agecheck-unavailable' });
  config.diditWorkflowId = '';
  try { await assert.rejects(start(), { code: 'agecheck-off' }); } finally { config.diditWorkflowId = 'wf'; }

  for (let i = 0; i < 5; i++) {
    createResponse = { session_id: `s-${user}-${i}`, url: 'https://verify.didit.me/session/abc' };
    decision = { status: 'Declined' };
    await start();
    assert.equal((await refreshAgeCheck(user)).status, 'declined');
  }
  await assert.rejects(start(), { code: 'agecheck-limit', status: 429 });
});

test('Live bestanden: genau ein Nachweis ohne Ausweisdaten, gilt auf Mainnet', async () => {
  await start();
  assert.equal((await refreshAgeCheck(user)).status, 'pending');
  decision = approved();
  const results = await Promise.all([confirm(), refreshAgeCheck(user)]);
  assert.deepEqual(results.map((r) => r.status), ['issued', 'issued']);
  const creds = listVaultCredentials.all(user);
  assert.equal(creds.length, 1);
  assert.equal(creds[0].demo, 0);

  const { payload, result } = await grantMainnet(creds[0].id);
  assert.equal(result.ok, true);
  const { id: _id, ...claims } = payload.vc.credentialSubject;
  assert.deepEqual(claims, { ageOver16: true, ageOver18: true });
  assert.doesNotMatch(JSON.stringify([payload, latestAgeCheck.get(user)]), new RegExp(`GEHEIM|${born(30)}`));
  assert.equal(latestAgeCheck.get(user).url, null);
});

test('Sandbox bestanden: nur Demo-Nachweis, auf Mainnet abgelehnt', async () => {
  await start();
  decision = approved({ environment: 'sandbox' });
  const { credential } = await confirm();
  assert.equal(credential.demo, true);
  assert.equal((await grantMainnet(credential.id)).result.code, 'demo-on-mainnet');
});

test('Alter: 17 erfüllt age18 nicht, unter 16 gibt es keinen Nachweis', async () => {
  await start();
  decision = approved({ id_verifications: ok({ date_of_birth: born(17) }) });
  const { credential } = await confirm();
  assert.equal((await grantMainnet(credential.id)).result.code, 'predicate-failed');
  const check = { id: 'c', session_id: 's', workflow_id: 'wf' };
  const own = { session_id: 's', workflow_id: 'wf', vendor_data: 'c' };
  assert.equal(evaluateDecision({ ...own, ...approved({ id_verifications: ok({ date_of_birth: born(12) }) }) }, check).status, 'underage');
});

test('Bewertung: fehlende oder fehlgeschlagene Teilprüfung besteht nie', () => {
  const check = { id: 'c', session_id: 's', workflow_id: 'wf' };
  const own = { session_id: 's', workflow_id: 'wf', vendor_data: 'c' };
  const status = (extra) => evaluateDecision({ ...own, ...approved(extra) }, check).status;
  assert.equal(status(), 'passed');
  for (const part of ['id_verifications', 'liveness_checks', 'face_matches']) {
    for (const bad of [undefined, null, [], [{ status: 'Declined' }], [{ status: 'In Review' }]]) {
      assert.equal(status({ [part]: bad }), 'declined', `${part} ${JSON.stringify(bad)}`);
    }
  }
  assert.equal(status({ id_verifications: ok({ date_of_birth: null }) }), 'declined');
  assert.equal(status({ id_verifications: [...ok({ date_of_birth: born(40) }), ...ok({ date_of_birth: born(12) })] }), 'underage');
  assert.equal(status({ status: 'In Review' }), 'review');
  assert.equal(status({ status: 'Abandoned' }), 'expired');
  for (const s of ['In Progress', 'approved', 'Irgendwas', undefined]) assert.equal(status({ status: s }), 'pending');
  for (const extra of [{ session_id: 'x' }, { workflow_id: 'x' }, { vendor_data: 'x' }, { environment: undefined }]) {
    assert.throws(() => status(extra), { code: 'agecheck-mismatch' });
  }
});

test('Prüfdienst kennt die Sitzung nicht mehr → abgelaufen; Ausfall lässt sie offen', async () => {
  await start();
  const working = globalThis.fetch;
  globalThis.fetch = async () => new Response('interner Fehler', { status: 500 });
  await assert.rejects(refreshAgeCheck(user), (e) => e.status === 502 && !/interner/.test(e.message));
  assert.equal(latestAgeCheck.get(user).status, 'pending');
  globalThis.fetch = working;
  decision = null;
  assert.equal((await refreshAgeCheck(user)).status, 'expired');
});

test('Weitergeleiteter Link: ohne Einmal-Code bekommt der Starter keinen Nachweis', async () => {
  await start();
  decision = approved();
  assert.equal((await refreshAgeCheck(user)).status, 'unconfirmed');
  assert.throws(() => confirmableAgeCheck(user, 'geraten'), { code: 'agecheck-unknown' });
  assert.throws(() => confirmableAgeCheck(user, undefined), { code: 'agecheck-unknown' });
  assert.ok(!JSON.stringify(latestAgeCheck.get(user)).includes(returnToken()), 'Code nicht im Klartext gespeichert');
  assert.equal(listVaultCredentials.all(user).length, 0);

  const old = returnToken();
  createResponse = { ...createResponse, session_id: `s2-${user}` };
  assert.ok((await start()).url, 'unbestätigte Prüfung wird verworfen, neue beginnt');
  assert.throws(() => confirmableAgeCheck(user, old), { code: 'agecheck-closed' });
});

test('Weitergeleiteter Link: Rückkehr in ein anderes Konto macht die Prüfung ungültig', async () => {
  await start();
  decision = approved();
  const victim = `opfer${n}`;
  insertUser.run(victim, victim, victim, now(), 0);
  createWalletForUser(victim);
  await assert.rejects(refreshAgeCheck(victim, returnToken()), { code: 'agecheck-foreign', status: 403 });
  assert.equal((await refreshAgeCheck(user)).status, 'foreign');
  assert.throws(confirm, { code: 'agecheck-closed' });
  assert.equal(listVaultCredentials.all(user).length + listVaultCredentials.all(victim).length, 0);
});

test('Bestätigung: erst nach Ergebnis angeboten, gilt auch für spätere manuelle Freigabe', async () => {
  await start();
  const refresh = () => refreshAgeCheck(user, returnToken());
  assert.equal((await refresh()).status, 'pending');
  decision = { status: 'In Review' };
  assert.equal((await refresh()).status, 'confirm');
  assert.equal((await confirm()).status, 'review');
  decision = approved();
  assert.equal((await refreshAgeCheck(user)).status, 'issued');
  assert.equal(listVaultCredentials.all(user).length, 1);
});
