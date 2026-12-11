// Admin-Bootstrap: keine Admin-Rechte per Registrierungsreihenfolge, nur per CLI/Env.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dbPath = join(mkdtempSync(join(tmpdir(), 'ob-admin-')), 'test.db');
process.env.ORANGE_DB_PATH = dbPath;
process.env.ORANGE_MASTER_KEY = '7c'.repeat(32);
process.env.ORANGE_DISABLE_WATCHER = '1';

const { config } = await import('../server/config.js');
const { insertUser, getUserById, now } = await import('../server/db.js');
const { isAdmin, requireAdmin, adminStatus, setAdmin } = await import('../server/admin.js');

const ID_A = '11111111-2222-4333-8444-555555555555';
const ID_B = '66666666-7777-4888-9999-aaaaaaaaaaaa';
insertUser.run(ID_A, 'erster', 'erster', now(), 0);
insertUser.run(ID_B, 'zweiter', 'zweiter', now(), 0);

describe('Admin-Bootstrap', () => {
  beforeEach(() => { config.adminUsers = []; setAdmin(ID_A, false); setAdmin(ID_B, false); });

  test('Registrierung setzt is_admin nie – auch nicht beim ersten Nutzer', () => {
    const src = readFileSync(new URL('../server/routes/auth.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /countUsers/, 'Erster-Nutzer-Regel ist zurück');
    assert.match(src, /insertUser\.run\(userId, username, username, now\(\), 0\)/);
    assert.equal(isAdmin(getUserById.get(ID_A)), false);
    assert.deepEqual(adminStatus().admins, []);
  });

  test('Admin per DB-Flag (CLI) und wieder entziehen', () => {
    setAdmin('Erster', true);
    assert.equal(isAdmin(getUserById.get(ID_A)), true);
    assert.deepEqual(adminStatus().admins, [{ id: ID_A, username: 'erster', source: 'db' }]);
    setAdmin(ID_A, false);
    assert.equal(isAdmin(getUserById.get(ID_A)), false);
    assert.throws(() => setAdmin('gibtsnicht', true), /Kein Nutzer/);
  });

  test('Admin per ORANGE_ADMIN_USERS (User-ID oder Name), zur Laufzeit ausgewertet', () => {
    config.adminUsers = [ID_B];
    assert.equal(isAdmin(getUserById.get(ID_B)), true);
    assert.equal(isAdmin(getUserById.get(ID_A)), false);
    config.adminUsers = ['erster'];
    assert.equal(isAdmin(getUserById.get(ID_A)), true);
    config.adminUsers = [];
    assert.equal(isAdmin(getUserById.get(ID_A)), false, 'Entfernen aus der Env entzieht die Rechte');
  });

  test('Warnung für noch freie Nutzernamen und unbekannte IDs', () => {
    config.adminUsers = ['erster', 'noch-frei', '99999999-0000-4000-8000-000000000000'];
    const s = adminStatus();
    assert.deepEqual(s.unclaimedNames, ['noch-frei']);
    assert.deepEqual(s.unknownIds, ['99999999-0000-4000-8000-000000000000']);
  });

  test('requireAdmin lässt nur Admins durch', () => {
    const run = (user) => {
      let status = 200; let nextCalled = false;
      const res = { status(c) { status = c; return this; }, json() { return this; } };
      requireAdmin({ user }, res, () => { nextCalled = true; });
      return { status, nextCalled };
    };
    assert.deepEqual(run(getUserById.get(ID_A)), { status: 403, nextCalled: false });
    assert.deepEqual(run(undefined), { status: 403, nextCalled: false });
    setAdmin(ID_A, true);
    assert.deepEqual(run(getUserById.get(ID_A)), { status: 200, nextCalled: true });
  });

  test('CLI: grant / list / revoke', () => {
    const cli = (...args) => execFileSync(process.execPath, ['scripts/admin.mjs', ...args], {
      env: { ...process.env, ORANGE_ADMIN_USERS: '' }, encoding: 'utf8',
    });
    assert.match(cli('grant', 'zweiter'), /Admin gesetzt: zweiter/);
    assert.match(cli('list'), new RegExp(`zweiter\\t${ID_B}\\tDatenbank`));
    assert.match(cli('revoke', ID_B), /Admin entfernt/);
    assert.match(cli('list'), /Keine Admins/);
    assert.throws(() => execFileSync(process.execPath, ['scripts/admin.mjs', 'grant', 'nope'], { env: process.env, stdio: 'pipe' }));
  });
});
