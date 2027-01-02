// Master-Key-Rotation: alle mit dem Master-Key verschlüsselten Spalten neu verschlüsseln.
// Bewusst unabhängig von server/crypto.js (das lädt beim Import den aktuellen Key).
// Format wie server/crypto.js: iv(12) ‖ authTag(16) ‖ ciphertext, AES-256-GCM.
import { randomBytes, createCipheriv, createDecipheriv, createHmac } from 'node:crypto';

/** Jede Spalte, die server/crypto.js#encrypt beschreibt. Neue Spalten hier eintragen –
 *  tests/key-rotation.test.js schlägt sonst fehl. */
export const ENCRYPTED_COLUMNS = [
  { table: 'wallets', column: 'key_ciphertext' },           // leer bei Self-Custody
  { table: 'users', column: 'totp_secret' },                // NULL ohne 2FA
  { table: 'gas_station', column: 'key_ciphertext' },
  { table: 'projects', column: 'station_key_ciphertext' },
  { table: 'credentials_vault', column: 'ciphertext' },
  { table: 'instance_issuer', column: 'key_ciphertext' },
  { table: 'verified_issuer', column: 'key_ciphertext' },
  { table: 'agent_stations', column: 'key_ciphertext' },
  { table: 'issuer_members', column: 'label_ciphertext' },
];

/** BLOB-Spalten, die NICHT mit dem Master-Key verschlüsselt sind. */
export const PLAIN_BLOB_COLUMNS = ['credentials.public_key', 'wallets.public_key'];

export function encryptWith(key, plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decryptWith(key, blob) {
  const decipher = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
  decipher.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
}

export function fingerprint(key) {
  return createHmac('sha256', key).update('orange-bar/key-check/v1').digest('hex').slice(0, 32);
}

export function parseKeyHex(hex, label) {
  const key = Buffer.from(String(hex || '').trim(), 'hex');
  if (key.length !== 32) throw new Error(`${label}: 32 Byte hex erwartet (64 Zeichen).`);
  return key;
}

function tableExists(db, table) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
}

/**
 * Verschlüsselt alles in einer Transaktion neu. Prüft vorher den alten Key
 * (Fingerabdruck bzw. Probe-Entschlüsselung) und vor dem Commit jede neue Spalte.
 * @returns {{ counts: Record<string, number>, total: number }}
 */
export function rotateMasterKey(db, oldKey, newKey) {
  if (oldKey.equals(newKey)) throw new Error('Neuer Key ist gleich dem alten.');
  const hasMeta = tableExists(db, 'instance_meta');
  const storedFp = hasMeta ? db.prepare("SELECT v FROM instance_meta WHERE k = 'master_key_fp'").get()?.v : null;
  if (storedFp && storedFp !== fingerprint(oldKey)) {
    throw new Error('Alter Key passt nicht zum gespeicherten Fingerabdruck – abgebrochen, nichts geändert.');
  }

  const counts = {};
  let total = 0;
  db.transaction(() => {
    for (const { table, column } of ENCRYPTED_COLUMNS) {
      if (!tableExists(db, table)) continue;
      const rows = db.prepare(`SELECT rowid AS rid, ${column} AS blob FROM ${table}`).all();
      const update = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`);
      let n = 0;
      for (const { rid, blob } of rows) {
        if (blob == null || blob.length === 0) continue;
        let plain;
        try { plain = decryptWith(oldKey, blob); } catch {
          throw new Error(`${table}.${column} (rowid ${rid}) lässt sich mit dem alten Key nicht entschlüsseln – abgebrochen, nichts geändert.`);
        }
        const fresh = encryptWith(newKey, plain);
        if (!decryptWith(newKey, fresh).equals(plain)) throw new Error('Gegenprobe fehlgeschlagen.');
        update.run(fresh, rid);
        plain.fill(0);
        n++;
      }
      counts[`${table}.${column}`] = n;
      total += n;
    }
    // Laufende 2FA-Einrichtungen tragen ein mit dem alten Key verschlüsseltes Secret.
    if (tableExists(db, 'challenges')) db.prepare("DELETE FROM challenges WHERE kind = 'totp-setup'").run();
    if (hasMeta) {
      db.prepare("INSERT INTO instance_meta (k, v) VALUES ('master_key_fp', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")
        .run(fingerprint(newKey));
    }
  })();
  return { counts, total };
}
