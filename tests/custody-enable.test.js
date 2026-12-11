// /custody/enable: unumkehrbarer Schritt nur mit Einmal-Ticket aus frischer Passkey-Bestätigung.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-custody-')), 'test.db');
process.env.ORANGE_MASTER_KEY = '6b'.repeat(32);
process.env.ORANGE_DISABLE_WATCHER = '1';

const express = (await import('express')).default;
const cookieParser = (await import('cookie-parser')).default;
const { insertUser, insertCredential, insertSession, insertChallenge, getWalletByUser, now } = await import('../server/db.js');
const { createWalletForUser, isSelfCustody } = await import('../server/wallet.js');
const { sessionMiddleware } = await import('../server/session.js');
const { walletRouter, isWrappedSeed } = await import('../server/routes/wallet.js');

const WRAPPED = Buffer.alloc(60, 7).toString('base64');

function setupUser(tag) {
  const userId = `u-${tag}`;
  insertUser.run(userId, `user-${tag}`, tag, now(), 0);
  createWalletForUser(userId);
  for (const c of ['a', 'b']) {
    insertCredential.run(`cred-${tag}-${c}`, userId, Buffer.alloc(32), 0, '[]', 'singleDevice', 0, now());
  }
  const token = `tok-${tag}`;
  insertSession.run(token, userId, now() + 3600);
  return { userId, token };
}

function ticket(userId, credId, ttl = 300) {
  const id = randomUUID();
  insertChallenge.run(id, 'custody-enable', userId, credId, null, now() + ttl);
  return id;
}

async function enable(token, body) {
  const app = express();
  app.use(express.json()); app.use(cookieParser()); app.use(sessionMiddleware);
  app.use('/api/wallet', walletRouter);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/wallet/custody/enable`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `ob_session=${token}` },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  } finally { server.close(); }
}

describe('custody/enable', () => {
  test('ohne Ticket: 403, Server-Schlüssel bleibt', async () => {
    const { userId, token } = setupUser('noticket');
    const r = await enable(token, { credentialId: `cred-noticket-a`, wrapped: WRAPPED });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'custody-ticket');
    assert.equal(isSelfCustody(userId), false);
    assert.ok(getWalletByUser.get(userId).key_ciphertext.length > 0);
  });

  test('Ticket eines anderen Nutzers / abgelaufen: 403', async () => {
    const a = setupUser('t1');
    const b = setupUser('t2');
    assert.equal((await enable(a.token, { credentialId: 'cred-t1-a', wrapped: WRAPPED, enableTicket: ticket(b.userId, 'cred-t2-a') })).status, 403);
    assert.equal((await enable(a.token, { credentialId: 'cred-t1-a', wrapped: WRAPPED, enableTicket: ticket(a.userId, 'cred-t1-a', -1) })).status, 403);
    assert.equal(isSelfCustody(a.userId), false);
  });

  test('anderer Passkey als bestätigt: 403', async () => {
    const { userId, token } = setupUser('othercred');
    const r = await enable(token, { credentialId: 'cred-othercred-b', wrapped: WRAPPED, enableTicket: ticket(userId, 'cred-othercred-a') });
    assert.equal(r.status, 403);
    assert.equal(isSelfCustody(userId), false);
  });

  test('kaputter Blob: 400, Ticket ist trotzdem verbraucht', async () => {
    const { userId, token } = setupUser('badblob');
    const t = ticket(userId, 'cred-badblob-a');
    assert.equal((await enable(token, { credentialId: 'cred-badblob-a', wrapped: 'AAAA'.repeat(10), enableTicket: t })).status, 400);
    assert.equal((await enable(token, { credentialId: 'cred-badblob-a', wrapped: WRAPPED, enableTicket: t })).status, 403);
    assert.equal(isSelfCustody(userId), false);
  });

  test('gültiges Ticket: aktiviert genau einmal', async () => {
    const { userId, token } = setupUser('ok');
    const t = ticket(userId, 'cred-ok-a');
    const r = await enable(token, { credentialId: 'cred-ok-a', wrapped: WRAPPED, enableTicket: t });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(isSelfCustody(userId), true);
    assert.equal(getWalletByUser.get(userId).key_ciphertext.length, 0);
  });

  test('isWrappedSeed: genau iv 12 + Seed 32 + Tag 16 Byte', () => {
    assert.equal(isWrappedSeed(WRAPPED), true);
    assert.equal(isWrappedSeed(Buffer.alloc(59).toString('base64')), false);
    assert.equal(isWrappedSeed(Buffer.alloc(61).toString('base64')), false);
    assert.equal(isWrappedSeed('kein base64!'.repeat(7)), false);
    assert.equal(isWrappedSeed(null), false);
  });
});
