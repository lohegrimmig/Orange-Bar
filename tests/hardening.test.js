// Härtungen v1.2.5: TOTP-Replay, keine Nutzernamen-Abfrage beim Login, Ablehnen nur angemeldet.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-hard-')), 'test.db');
process.env.ORANGE_MASTER_KEY = '5c'.repeat(32);
process.env.ORANGE_DISABLE_WATCHER = '1';

const express = (await import('express')).default;
const cookieParser = (await import('cookie-parser')).default;
const db = await import('../server/db.js');
const { encrypt } = await import('../server/crypto.js');
const { totpCode, generateTotpSecret } = await import('../server/totp.js');
const { useTotpCode } = await import('../server/totp-use.js');
const { sessionMiddleware } = await import('../server/session.js');
const { authRouter } = await import('../server/routes/auth.js');
const { payRouter } = await import('../server/routes/pay.js');
const { verifyRouter } = await import('../server/routes/identity.js');

async function http(method, path, body, cookie) {
  const app = express();
  app.use(express.json()); app.use(cookieParser()); app.use(sessionMiddleware);
  app.use('/api/auth', authRouter); app.use('/api/pay', payRouter); app.use('/api/verify', verifyRouter);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  } finally { server.close(); }
}

describe('TOTP: jeder Code nur einmal', () => {
  const secret = generateTotpSecret();
  db.insertUser.run('u-totp', 'totp-user', 'T', db.now(), 0);
  db.setUserTotp.run(encrypt(Buffer.from(secret, 'utf8')), 1, 'u-totp');
  const user = () => db.getUserById.get('u-totp');
  const t0 = Date.UTC(2026, 11, 11, 12, 0, 0);
  const step = Math.floor(t0 / 30000);

  test('gültiger Code einmal, Wiederholung abgelehnt', () => {
    const code = totpCode(secret, step);
    assert.equal(useTotpCode(user(), code, t0), true);
    assert.equal(useTotpCode(user(), code, t0), false, 'Replay');
    assert.equal(useTotpCode(user(), code, t0 + 25_000), false, 'Replay im Toleranzfenster');
  });
  test('älterer Code nach neuerem abgelehnt, nächster Code akzeptiert', () => {
    assert.equal(useTotpCode(user(), totpCode(secret, step - 1), t0), false);
    assert.equal(useTotpCode(user(), totpCode(secret, step + 1), t0 + 30_000), true);
  });
  test('falscher Code / kein Secret', () => {
    const at = t0 + 90_000;
    const valid = new Set([0, -1, 1].map((d) => totpCode(secret, step + 3 + d)));
    const wrong = ['000000', '111111', '222222', '333333'].find((c) => !valid.has(c));
    assert.equal(useTotpCode(user(), wrong, at), false);
    assert.equal(useTotpCode({ id: 'x' }, '123456'), false);
  });
  test('Deaktivieren setzt den Zähler zurück', () => {
    db.setUserTotp.run(encrypt(Buffer.from(secret, 'utf8')), 1, 'u-totp');
    assert.equal(user().totp_last_step, null);
  });
});

describe('Login-Optionen verraten keine Nutzernamen', () => {
  db.insertUser.run('u-real', 'echt', 'E', db.now(), 0);
  db.insertCredential.run('cred-real-1', 'u-real', Buffer.alloc(32), 0, '["internal","hybrid"]', 'multiDevice', 1, db.now());

  test('unbekannter Name: 200 mit gleicher Antwortform, deterministisch', async () => {
    const real = await http('POST', '/api/auth/login/options', { username: 'echt' });
    const fake = await http('POST', '/api/auth/login/options', { username: 'gibtsnicht' });
    const fake2 = await http('POST', '/api/auth/login/options', { username: 'gibtsnicht' });
    assert.equal(real.status, 200);
    assert.equal(fake.status, 200);
    assert.deepEqual(Object.keys(fake.body).sort(), Object.keys(real.body).sort());
    assert.equal(fake.body.options.allowCredentials.length, 1);
    assert.deepEqual(fake.body.options.allowCredentials[0].transports, ['internal', 'hybrid']);
    assert.equal(fake.body.options.allowCredentials[0].id, fake2.body.options.allowCredentials[0].id, 'stabil');
    const other = await http('POST', '/api/auth/login/options', { username: 'anderer' });
    assert.notEqual(other.body.options.allowCredentials[0].id, fake.body.options.allowCredentials[0].id);
  });
});

describe('Ablehnen nur angemeldet', () => {
  test('Zahlungs- und Verifizierungsanfrage: 401 ohne Session, Status bleibt pending', async () => {
    const pr = await http('POST', '/api/pay/request', { to: '0x' + 'ab'.repeat(32), amountNanos: '1000' });
    assert.equal((await http('POST', `/api/pay/request/${pr.body.id}/reject`)).status, 401);
    assert.equal((await http('GET', `/api/pay/request/${pr.body.id}`)).body.status, 'pending');
    assert.equal((await http('POST', '/api/verify/request/irgendwas/reject')).status, 401);
  });
  test('mit Session: ablehnen funktioniert', async () => {
    db.insertSession.run('tok-rej', 'u-real', db.now() + 3600);
    const pr = await http('POST', '/api/pay/request', { to: '0x' + 'ab'.repeat(32), amountNanos: '1000' });
    assert.equal((await http('POST', `/api/pay/request/${pr.body.id}/reject`, {}, 'ob_session=tok-rej')).status, 200);
    assert.equal((await http('GET', `/api/pay/request/${pr.body.id}`)).body.status, 'rejected');
  });
});
