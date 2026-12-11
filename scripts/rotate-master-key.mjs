#!/usr/bin/env node
// Master-Key rotieren (alle Wallet-, Stations-, Aussteller-, TOTP- und VC-Schlüssel neu verschlüsseln).
//
//   1. Server stoppen (systemctl stop orange-bar / docker stop …)
//   2. ORANGE_MASTER_KEY=<alter-key> ORANGE_DB_PATH=<db> npm run rotate-master-key -- --generate
//      (oder --new <64-hex>; alter Key sonst aus data/master.key)
//   3. Ausgegebenen neuen Key als ORANGE_MASTER_KEY setzen, Server starten, Login + Signatur testen
//   4. Backup (<db>.pre-rotation-….bak) und alten Key sicher löschen, sobald alles läuft
//
// Optionen: --db <pfad>  --write-key-file (neuen Key nach data/master.key schreiben)  --yes
import Database from 'better-sqlite3';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { rotateMasterKey, parseKeyHex, fingerprint } from '../server/lib/key-rotation.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(name);

const KEY_FILE = process.env.ORANGE_MASTER_KEY_FILE || new URL('../data/master.key', import.meta.url).pathname;
const dbPath = opt('--db') || process.env.ORANGE_DB_PATH || new URL('../data/orange-bar.db', import.meta.url).pathname;

try {
  if (!existsSync(dbPath)) throw new Error(`Datenbank nicht gefunden: ${dbPath}`);
  const oldHex = process.env.ORANGE_MASTER_KEY || (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, 'utf8') : '');
  if (!oldHex) throw new Error('Alter Key fehlt: ORANGE_MASTER_KEY setzen (oder data/master.key).');
  const oldKey = parseKeyHex(oldHex, 'Alter Key');
  const newKey = has('--generate') ? randomBytes(32) : parseKeyHex(opt('--new'), '--new');
  if (!has('--generate') && !opt('--new')) throw new Error('--generate oder --new <64-hex> angeben.');

  console.log(`Datenbank: ${dbPath}`);
  console.log(`Alter Key: Fingerabdruck ${fingerprint(oldKey)}`);
  console.log('Der Server muss gestoppt sein, sonst gehen parallele Änderungen verloren.');
  if (!has('--yes')) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('Fortfahren? (ja/nein) ');
    rl.close();
    if (answer.trim().toLowerCase() !== 'ja') { console.log('Abgebrochen.'); process.exit(1); }
  }

  const db = new Database(dbPath, { fileMustExist: true });
  db.pragma('busy_timeout = 5000');
  const backup = `${dbPath}.pre-rotation-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
  await db.backup(backup);
  console.log(`Backup: ${backup}`);

  const { counts, total } = rotateMasterKey(db, oldKey, newKey);
  db.close();
  for (const [col, n] of Object.entries(counts)) console.log(`  ${col}: ${n}`);
  console.log(`✅ ${total} Werte neu verschlüsselt. Neuer Fingerabdruck: ${fingerprint(newKey)}`);

  if (has('--write-key-file')) {
    writeFileSync(KEY_FILE, newKey.toString('hex'), { mode: 0o600 });
    console.log(`Neuer Key geschrieben: ${KEY_FILE}`);
  }
  console.log('\nNEUER ORANGE_MASTER_KEY (jetzt im Secret-Store setzen, dann Server starten):');
  console.log(newKey.toString('hex'));
  console.log('\nDas Backup ist noch mit dem ALTEN Key verschlüsselt – nach erfolgreichem Test löschen.');
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}
