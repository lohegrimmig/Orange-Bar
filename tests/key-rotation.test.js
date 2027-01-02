// Master-Key: Rotation (Ende-zu-Ende über Prozessgrenzen), Fingerabdruck-Prüfung, Start-Schutz.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { ENCRYPTED_COLUMNS, PLAIN_BLOB_COLUMNS, rotateMasterKey, encryptWith, fingerprint } from '../server/lib/key-rotation.js';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const ROOT_IMPORT = new URL('..', import.meta.url).href;
const KEY_A = 'a1'.repeat(32);
const KEY_B = 'b2'.repeat(32);
const dir = mkdtempSync(join(tmpdir(), 'ob-rot-'));
const dbPath = join(dir, 'orange.db');

function runModule(code, env) {
  const file = join(dir, `step-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(file, code.replaceAll('@ROOT@', ROOT_IMPORT));
  return spawnSync(process.execPath, [file], {
    env: { ...process.env, ORANGE_DB_PATH: dbPath, ORANGE_MASTER_KEY_FILE: join(dir, 'master.key'), ORANGE_DISABLE_WATCHER: '1', NODE_ENV: '', ...env },
    encoding: 'utf8',
  });
}

// Liest alle verschlüsselten Werte mit dem Key des Prozesses (server/crypto.js).
const DUMP = `
  const { db: dumpDb } = await import('@ROOT@server/db.js');
  const { decrypt: dumpDecrypt } = await import('@ROOT@server/crypto.js');
  const { ENCRYPTED_COLUMNS: COLS } = await import('@ROOT@server/lib/key-rotation.js');
  const out = {};
  for (const { table, column } of COLS) {
    for (const r of dumpDb.prepare(\`SELECT rowid AS rid, \${column} AS b FROM \${table}\`).all()) {
      if (r.b && r.b.length) out[\`\${table}.\${column}:\${r.rid}\`] = dumpDecrypt(r.b).toString('hex');
    }
  }
  console.log('DUMP' + JSON.stringify(out));
`;
const parseDump = (r) => JSON.parse(r.stdout.split('\n').find((l) => l.startsWith('DUMP')).slice(4));

describe('Master-Key-Rotation', () => {
  test('jede verschlüsselte Spalte des Schemas ist erfasst', () => {
    const r = runModule(`await import('@ROOT@server/db.js');`, { ORANGE_MASTER_KEY: KEY_A });
    assert.equal(r.status, 0, r.stderr);
    const db = new Database(dbPath, { readonly: true });
    const known = new Set([...ENCRYPTED_COLUMNS.map((c) => `${c.table}.${c.column}`), ...PLAIN_BLOB_COLUMNS]);
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
      for (const col of db.prepare(`PRAGMA table_info(${name})`).all()) {
        if (/blob/i.test(col.type)) assert.ok(known.has(`${name}.${col.name}`), `${name}.${col.name} fehlt in ENCRYPTED_COLUMNS/PLAIN_BLOB_COLUMNS`);
      }
    }
    db.close();
  });

  test('Ende-zu-Ende: Daten mit Key A anlegen, rotieren, mit Key B lesen', () => {
    const seed = runModule(`
      const db = await import('@ROOT@server/db.js');
      const { encrypt } = await import('@ROOT@server/crypto.js');
      const { createWalletForUser, ensureStation } = await import('@ROOT@server/wallet.js');
      const { createProject } = await import('@ROOT@server/projects.js');
      const { ensureInstanceIssuer, issueCheckedAgeCredential } = await import('@ROOT@server/identity/issuer.js');
      const { createAgentStation } = await import('@ROOT@server/agent-station.js');
      const { checkMasterKey } = await import('@ROOT@server/key-check.js');
      checkMasterKey();
      db.insertUser.run('u1', 'rot-user', 'R', db.now(), 0);
      createWalletForUser('u1');
      db.setUserTotp.run(encrypt(Buffer.from('JBSWY3DPEHPK3PXP')), 1, 'u1');
      ensureStation();
      createProject('u1', { name: 'P', network: 'testnet', allowedOrigins: [] });
      ensureInstanceIssuer();
      await issueCheckedAgeCredential('u1', { ageOver16: true, ageOver18: true }, { sandbox: false });
      db.db.prepare("INSERT INTO issuers (id, user_id, network, did, name, join_code, created_at) VALUES ('i1','u1','testnet','did:iota:x','SV','c',1)").run();
      db.db.prepare("INSERT INTO issuer_members (id, issuer_id, user_id, label_ciphertext, created_at) VALUES ('m1','i1','u1',?,1)").run(encrypt(Buffer.from('Anna')));
      db.db.prepare("INSERT INTO credentials_vault (id, user_id, type, issuer_did, format, ciphertext, demo, expires_at, created_at) VALUES ('vc1','u1','AgeCredential','did:x','jwt-vc',?,1,9999999999,1)").run(encrypt(Buffer.from('jwt')));
      createAgentStation('u1', { label: 'S' });
      ${DUMP}
    `, { ORANGE_MASTER_KEY: KEY_A });
    assert.equal(seed.status, 0, seed.stderr);
    const before = parseDump(seed);
    const tables = new Set(Object.keys(before).map((k) => k.split(':')[0]));
    assert.deepEqual([...tables].sort(), ENCRYPTED_COLUMNS.map((c) => `${c.table}.${c.column}`).sort(), 'Seed deckt alle Spalten ab');

    const rot = spawnSync(process.execPath, ['scripts/rotate-master-key.mjs', '--new', KEY_B, '--db', dbPath, '--yes'], {
      cwd: ROOT_DIR,
      env: { ...process.env, ORANGE_MASTER_KEY: KEY_A, ORANGE_MASTER_KEY_FILE: join(dir, 'master.key') },
      encoding: 'utf8',
    });
    assert.equal(rot.status, 0, rot.stderr || rot.stdout);
    const out = rot.stdout;
    assert.match(out, /7 Werte neu verschlüsselt|Werte neu verschlüsselt/);
    assert.ok(readdirSync(dir).some((f) => f.includes('pre-rotation')), 'Backup fehlt');

    const after = runModule(`
      const { checkMasterKey } = await import('@ROOT@server/key-check.js');
      checkMasterKey();
      ${DUMP}
    `, { ORANGE_MASTER_KEY: KEY_B });
    assert.equal(after.status, 0, after.stderr);
    assert.deepEqual(parseDump(after), before, 'Klartexte nach Rotation identisch');

    // Alter Key wird jetzt beim Start abgelehnt
    const old = runModule(`const { checkMasterKey } = await import('@ROOT@server/key-check.js'); checkMasterKey();`, { ORANGE_MASTER_KEY: KEY_A });
    assert.notEqual(old.status, 0);
    assert.match(old.stderr, /passt nicht zu dieser Datenbank/);
  });

  test('falscher alter Key: Abbruch ohne Änderung', () => {
    const copy = join(dir, 'copy.db');
    copyFileSync(dbPath, copy);
    const db = new Database(copy);
    const before = db.prepare('SELECT key_ciphertext FROM gas_station').get().key_ciphertext;
    assert.throws(() => rotateMasterKey(db, Buffer.from(KEY_A, 'hex'), Buffer.from('c3'.repeat(32), 'hex')), /Fingerabdruck/);
    // ohne Fingerabdruck: Probe-Entschlüsselung bricht ab, Transaktion rollt zurück
    db.prepare("DELETE FROM instance_meta WHERE k = 'master_key_fp'").run();
    assert.throws(() => rotateMasterKey(db, Buffer.from(KEY_A, 'hex'), Buffer.from('c3'.repeat(32), 'hex')), /nicht entschlüsseln/);
    assert.ok(db.prepare('SELECT key_ciphertext FROM gas_station').get().key_ciphertext.equals(before));
    db.close();
  });

  test('Hilfsfunktionen', () => {
    const k = Buffer.alloc(32, 1);
    assert.notEqual(fingerprint(k), fingerprint(Buffer.alloc(32, 2)));
    assert.equal(encryptWith(k, Buffer.from('x')).length, 12 + 16 + 1);
  });
});

describe('Start-Schutz ohne Master-Key', () => {
  test('DB mit verschlüsselten Daten, kein Key → Start bricht ab statt neuen Key zu erzeugen', () => {
    const r = runModule(`await import('@ROOT@server/crypto.js');`, { ORANGE_MASTER_KEY: '' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /verschlüsselte Schlüssel|nicht zu dieser Datenbank/);
  });
  test('NODE_ENV=production ohne Key → Abbruch', () => {
    const r = runModule(`await import('@ROOT@server/crypto.js');`, {
      ORANGE_MASTER_KEY: '', NODE_ENV: 'production', ORANGE_DB_PATH: join(dir, 'leer.db'),
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /ORANGE_MASTER_KEY fehlt/);
  });
});
