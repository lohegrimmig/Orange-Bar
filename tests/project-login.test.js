// App-Login für fremde Spiele über ein Projekt (server/project-login.js).
import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'ob-projlogin-'));
Object.assign(process.env, { ORANGE_DB_PATH: join(dir, 't.db'), ORANGE_MASTER_KEY: 'ab'.repeat(32) });

const express = (await import('express')).default;
const { db, insertUser, now } = await import('../server/db.js');
const { createProject, updatePolicy, rotateProjectSecret, removeProject } = await import('../server/projects.js');
const { checkProjectLogin, projectReturnUrl, issueLoginCode } = await import('../server/project-login.js');
const { appLoginRouter } = await import('../server/routes/app-login.js');

const GAME = 'https://spiel.example';
const state = 's'.repeat(32);
const address = '0x' + 'cd'.repeat(32);
for (const u of ['betreiber', 'andere', 'spieler']) insertUser.run(u, u, u, now(), 0);
const make = (allowedOrigins, owner = 'betreiber') => createProject(owner, { name: 'Spiel', allowedOrigins });

const app = express().use(express.json()).use('/api/app-login', appLoginRouter);
let server;
let base;
before(async () => {
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}/api/app-login`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
const redeem = async (body) => {
  const r = await fetch(`${base}/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: GAME }, body: JSON.stringify(body),
  });
  return { status: r.status, cors: r.headers.get('access-control-allow-origin'), body: await r.json() };
};

let p;
let code;
beforeEach(() => {
  p = make([GAME]);
  code = issueLoginCode({ projectId: p.id, userId: 'spieler', address });
});

test('Rückkehr nur zu eingetragenen Adressen', () => {
  const ok = (returnUrl, projectId = p.id, st = state) => checkProjectLogin({ projectId, returnUrl, state: st });
  assert.equal(ok(`${GAME}/a?b=1`).url.host, 'spiel.example');
  for (const bad of ['https://evil.example/', 'http://spiel.example/', `${GAME}.evil.example/`,
    'https://spiel.example@evil.example/', 'https://u:p@spiel.example/', 'javascript:alert(1)', '/x', '', null]) {
    assert.throws(() => ok(bad), undefined, String(bad));
  }
  assert.throws(() => ok(GAME, 'proj_gibtsnicht'), { status: 404 });
  for (const st of [undefined, 'kurz', 'x'.repeat(201), 'mit leerzeichen & mehr']) {
    assert.throws(() => ok(GAME, p.id, st === undefined ? null : st), { status: 400 });
  }
});

test('Leere Herkunfts-Liste sperrt den Login; localhost darf http', () => {
  assert.throws(() => checkProjectLogin({ projectId: make([]).id, returnUrl: GAME, state }), { status: 403 });
  const local = make(['http://localhost:3000']);
  assert.ok(checkProjectLogin({ projectId: local.id, returnUrl: 'http://localhost:3000/x', state }));
});

test('Rückkehr-URL behält eigene Parameter und ersetzt alte ob_*', () => {
  const req = checkProjectLogin({ projectId: p.id, returnUrl: `${GAME}/s?level=3&ob_code=alt&ob_error=x#ziel`, state });
  const u = new URL(projectReturnUrl(req, { ob_code: 'neu' }));
  assert.equal(u.searchParams.get('level'), '3');
  assert.deepEqual(u.searchParams.getAll('ob_code'), ['neu']);
  assert.equal(u.searchParams.get('ob_error'), null);
  assert.equal(u.searchParams.get('ob_state'), state);
  assert.equal(u.hash, '#ziel');
});

test('Code: einmal einlösbar, ohne CORS, nur als Hash gespeichert', async () => {
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM challenges').all()).includes(code));
  const r = await redeem({ projectId: p.id, secret: p.secret, code });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, address, projectId: p.id });
  assert.equal(r.cors, null);
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 400);
});

test('Falsches Secret und fremdes Projekt bekommen nichts und verbrauchen den Code nicht', async () => {
  const other = make([GAME], 'andere');
  for (const secret of ['falsch', '', null, { a: 1 }, other.secret]) {
    assert.equal((await redeem({ projectId: p.id, secret, code })).status, 401);
  }
  assert.equal((await redeem({ projectId: other.id, secret: other.secret, code })).status, 400);
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code: { a: 1 } })).status, 400);
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 200);
});

test('Andere Challenges sind keine Login-Codes, abgelaufene Codes gelten nicht', async () => {
  db.prepare("UPDATE challenges SET kind = 'login'").run();
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 400);
  db.prepare("UPDATE challenges SET kind = 'project-login-code', expires_at = ?").run(now() - 1);
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 400);
});

test('Deaktiviertes oder gelöschtes Projekt: kein Login', async () => {
  updatePolicy('betreiber', p.id, { gasPerGrant: '1', allowedOrigins: [GAME], enabled: false });
  assert.throws(() => checkProjectLogin({ projectId: p.id, returnUrl: GAME, state }), { status: 403 });
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 403);
  removeProject('betreiber', p.id);
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 401);
});

test('Neues Secret: nur der Eigentümer, altes gilt sofort nicht mehr', async () => {
  assert.equal(rotateProjectSecret('andere', p.id), null);
  const secret = rotateProjectSecret('betreiber', p.id);
  assert.equal((await redeem({ projectId: p.id, secret: p.secret, code })).status, 401);
  assert.equal((await redeem({ projectId: p.id, secret, code })).status, 200);
});

test('Info für die Bestätigungsseite: geprüfte Adresse und Rückweg beim Ablehnen', async () => {
  const get = (ret) => fetch(`${base}/info?${new URLSearchParams({ project: p.id, return: ret, state })}`);
  const info = await (await get(`${GAME}/x`)).json();
  assert.equal(info.host, 'spiel.example');
  assert.equal(new URL(info.cancelUrl).searchParams.get('ob_error'), 'cancelled');
  const bad = await get('https://evil.example/');
  assert.equal(bad.status, 403);
  assert.equal((await bad.json()).cancelUrl, undefined);
});
