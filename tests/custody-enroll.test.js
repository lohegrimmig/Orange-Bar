// Weitere Passkeys: Schlüssel hinterlegen, nie überschreiben, den letzten nicht verlieren.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-enroll-')), 'test.db');
process.env.ORANGE_MASTER_KEY = '6c'.repeat(32);
process.env.ORANGE_DISABLE_WATCHER = '1';

const express = (await import('express')).default;
const cookieParser = (await import('cookie-parser')).default;
const { insertUser, insertCredential, insertSession, getSelfCustodyKeys, now } = await import('../server/db.js');
const { createWalletForUser, enableSelfCustody } = await import('../server/wallet.js');
const { sessionMiddleware } = await import('../server/session.js');
const { walletRouter } = await import('../server/routes/wallet.js');
const { authRouter } = await import('../server/routes/auth.js');

const blob = (n) => Buffer.alloc(60, n).toString('base64');

function setupUser(tag, selfCustody = true) {
  const userId = `u-${tag}`;
  insertUser.run(userId, `user-${tag}`, tag, now(), 0);
  createWalletForUser(userId);
  for (const c of ['a', 'b']) {
    insertCredential.run(`${tag}-${c}`, userId, Buffer.alloc(32), 0, '[]', 'singleDevice', 0, now());
  }
  if (selfCustody) enableSelfCustody(userId, `${tag}-a`, blob(1));
  insertSession.run(`tok-${tag}`, userId, now() + 3600);
  return userId;
}

async function call(tag, method, path, body) {
  const app = express();
  app.use(express.json()); app.use(cookieParser()); app.use(sessionMiddleware);
  app.use('/api/wallet', walletRouter); app.use('/api/auth', authRouter);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Cookie: `ob_session=tok-${tag}` },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  } finally { server.close(); }
}
const enroll = (tag, credentialId, wrapped) => call(tag, 'POST', '/api/wallet/custody/enroll', { credentialId, wrapped });
const remove = (tag, id) => call(tag, 'DELETE', `/api/auth/credentials/${id}`);

test('enroll: weiterer Passkey ja, vorhandener Schlüssel wird nicht ersetzt', async () => {
  const userId = setupUser('e1');
  assert.equal((await enroll('e1', 'e1-a', blob(9))).status, 409);
  assert.equal((await enroll('e1', 'e1-b', blob(2))).status, 200);
  assert.equal((await enroll('e1', 'e1-b', blob(9))).status, 409);
  const keys = Object.fromEntries(getSelfCustodyKeys.all(userId).map((k) => [k.credential_id, k.wrapped]));
  assert.deepEqual(keys, { 'e1-a': blob(1), 'e1-b': blob(2) });
});

test('enroll: fremder Passkey 403', async () => {
  setupUser('e2'); setupUser('e3');
  assert.equal((await enroll('e2', 'e3-b', blob(2))).status, 403);
});

test('Entfernen: einziger Passkey mit Schlüssel bleibt, der ohne darf weg', async () => {
  setupUser('d1');
  const r = await remove('d1', 'd1-a');
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'last-wallet-key');
  assert.equal((await remove('d1', 'd1-b')).status, 200);
});

test('Entfernen nach Freischalten: Schlüssel des alten Passkeys geht mit', async () => {
  const userId = setupUser('d2');
  await enroll('d2', 'd2-b', blob(2));
  assert.equal((await remove('d2', 'd2-a')).status, 200);
  assert.deepEqual(getSelfCustodyKeys.all(userId).map((k) => k.credential_id), ['d2-b']);
});

test('Entfernen im Custodial-Modus wie bisher', async () => {
  setupUser('d3', false);
  assert.equal((await remove('d3', 'd3-a')).status, 200);
});
