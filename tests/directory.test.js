// App-Liste (server/directory.js): Selbsteintrag mit Nachweis, Ablauf, Melden, Ausblenden.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'ob-dir-'));
Object.assign(process.env, {
  ORANGE_DB_PATH: join(dir, 't.db'), ORANGE_MASTER_KEY: 'ab'.repeat(32), ORANGE_RP_ID: 'wallet.example',
});
const express = (await import('express')).default;
const { db, insertUser, insertPayRequest, updatePayRequestStatus, getUserById, now } = await import('../server/db.js');
const { createProject, updatePolicy, removeProject } = await import('../server/projects.js');
const {
  saveListing, removeListing, ownerListing, listDirectory, reportListing, hideListing, recheckListings, isPublicIp,
} = await import('../server/directory.js');
const { directoryRouter } = await import('../server/routes/directory.js');
after(() => rmSync(dir, { recursive: true, force: true }));

const GAME = 'https://spiel.example';
insertUser.run('chef', 'chef', 'chef', now(), 1);
insertUser.run('u1', 'u1', 'u1', now(), 0);
let p;
beforeEach(() => {
  db.exec('DELETE FROM projects');
  p = createProject('u1', { name: 'Spiel', allowedOrigins: [GAME] }).project;
});
const proof = async () => `# Nachweis\n${p.id}\n`;
const add = (extra = {}, fetcher = proof) => saveListing(p, { url: `${GAME}/start`, description: 'Toll', ...extra }, fetcher);

test('Eintragen klappt nur mit Nachweis auf der eigenen, eingetragenen Adresse', async () => {
  await assert.rejects(add({}, async () => 'proj_anderes'), /orange-bar\.txt/);
  await assert.rejects(add({}, async () => `${p.id}x`), /orange-bar\.txt/);
  await assert.rejects(add({}, async () => { throw new Error('ECONNREFUSED 10.0.0.1'); }), (e) => !/ECONN|10\.0/.test(e.message));
  let called = false;
  for (const url of ['https://evil.example/', 'http://spiel.example/', 'javascript:alert(1)', '', 'https://a:b@spiel.example/']) {
    await assert.rejects(add({ url }, async () => { called = true; return p.id; }), { status: 400 });
  }
  assert.equal(called, false, 'fremde Adressen werden nie abgerufen');
  assert.deepEqual(listDirectory(), []);
  await add({ description: 'x'.repeat(500) });
  const [e] = listDirectory();
  assert.equal(e.host, 'spiel.example');
  assert.equal(e.description.length, 140);
  assert.equal(e.reports, undefined);
});

test('Interne Adressen gelten nicht als öffentlich', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'x']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111', '2a01:4f8::1']) assert.equal(isPublicIp(ip), true, ip);
});

test('Echter Abruf: localhost, IP-Adressen und interne Namen werden abgelehnt', async () => {
  for (const origin of ['https://localhost', 'https://127.0.0.1', 'https://[::1]', 'https://spiel.example:8443']) {
    const q = createProject('u1', { name: 'X', allowedOrigins: [origin] }).project;
    await assert.rejects(saveListing(q, { url: origin }), { status: 400 });
  }
});

test('Verschwindet, wenn Projekt aus, Herkunft entfernt, gelöscht oder Nachweis 7 Tage weg ist', async () => {
  await add();
  const policy = (patch) => updatePolicy('u1', p.id, { gasPerGrant: '1', enabled: true, allowedOrigins: [GAME], ...patch });
  policy({ enabled: false }); assert.equal(listDirectory().length, 0);
  policy({ allowedOrigins: [] }); assert.equal(listDirectory().length, 0);
  policy({}); assert.equal(listDirectory().length, 1);
  db.prepare('UPDATE project_listings SET verified_at = ?, checked_at = 0').run(now() - 8 * 86400);
  assert.equal(listDirectory().length, 0);
  await recheckListings(async () => 'weg');
  assert.equal(listDirectory().length, 0);
  db.exec('UPDATE project_listings SET checked_at = 0');
  await recheckListings(proof);
  assert.equal(listDirectory().length, 1);
  removeProject('u1', p.id);
  assert.equal(listDirectory().length, 0);
});

test('Entfernen gilt dauerhaft; Ausblenden lässt sich nicht durch Neueintragen umgehen', async () => {
  await add();
  hideListing(p.id, true);
  removeListing(p.id);
  db.exec('UPDATE project_listings SET checked_at = 0');
  await recheckListings(proof);
  assert.equal(ownerListing(p.id).listed, false);
  await add();
  assert.equal(listDirectory().length, 0);
  assert.equal(ownerListing(p.id).hidden, true);
});

test('Zahlungen zählen nur bestätigt und bestimmen die Reihenfolge', async () => {
  await add();
  const first = p.id;
  p = createProject('u1', { name: 'Zweites', allowedOrigins: [GAME] }).project;
  await add();
  for (const id of ['a', 'b']) insertPayRequest.run(id, GAME, '0x1', '1', '', now(), now() + 60, first);
  updatePayRequestStatus.run('confirmed', 'D', 'a');
  assert.deepEqual(listDirectory().map((e) => [e.id, e.payments]), [[first, 1], [p.id, 0]]);
});

test('Route: melden nur angemeldet und einmal, ausblenden nur Admin', async () => {
  await add();
  const app = express().use(express.json()).use((req, _res, next) => {
    req.user = getUserById.get(req.get('x-user') || '') || null; next();
  }).use('/d', directoryRouter);
  const server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const call = async (path, user, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/d${path}`, {
      method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-user': user || '' },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  try {
    assert.equal((await call(`/${p.id}/report`, '', {})).status, 401);
    await call(`/${p.id}/report`, 'u1', {});
    await call(`/${p.id}/report`, 'u1', {});
    assert.equal((await call('/', 'chef')).body.apps[0].reports, 1);
    assert.equal((await call('/', 'u1')).body.apps[0].reports, undefined);
    assert.equal((await call(`/${p.id}/hide`, 'u1', { hidden: true })).status, 403);
    assert.equal((await call(`/${p.id}/hide`, 'chef', { hidden: true })).status, 200);
    assert.equal((await call('/', '')).body.apps.length, 0);
    assert.equal((await call('/', 'chef')).body.apps[0].hidden, true);
    assert.equal((await call('/nix/report', 'u1', {})).status, 404);
  } finally { server.close(); }
});
