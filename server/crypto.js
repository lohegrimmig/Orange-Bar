// Verschlüsselung der Wallet-Schlüssel (AES-256-GCM) mit einem Master-Key.
// Der Master-Key kommt aus ORANGE_MASTER_KEY oder wird beim ersten Start
// erzeugt und unter data/master.key abgelegt (nur für Entwicklung – in
// Produktion den Key als Umgebungsvariable/Secret bereitstellen!).
import { randomBytes, createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config.js';

// Nur Entwicklung: Ablageort des automatisch erzeugten Keys (überschreibbar, z. B. für Tests).
const KEY_FILE = process.env.ORANGE_MASTER_KEY_FILE || new URL('../data/master.key', import.meta.url).pathname;

/** Liegen in der Datenbank schon mit einem Master-Key verschlüsselte Daten? */
export function dbHasEncryptedData(dbPath = config.dbPath) {
  if (!existsSync(dbPath)) return false;
  let db;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const probes = [
      'SELECT 1 FROM wallets WHERE length(key_ciphertext) > 0 LIMIT 1',
      'SELECT 1 FROM gas_station LIMIT 1',
      'SELECT 1 FROM projects LIMIT 1',
      'SELECT 1 FROM users WHERE totp_secret IS NOT NULL LIMIT 1',
      'SELECT 1 FROM credentials_vault LIMIT 1',
      'SELECT 1 FROM instance_issuer LIMIT 1',
      'SELECT 1 FROM verified_issuer LIMIT 1',
      'SELECT 1 FROM agent_stations LIMIT 1',
    ];
    for (const q of probes) {
      try { if (db.prepare(q).get()) return true; } catch { /* Tabelle existiert (noch) nicht */ }
    }
    return false;
  } catch {
    return true; // im Zweifel: lieber nicht überschreiben
  } finally {
    db?.close();
  }
}

function loadMasterKey() {
  const production = process.env.NODE_ENV === 'production';
  const required = production || process.env.ORANGE_REQUIRE_MASTER_KEY === '1';
  if (config.masterKeyHex) {
    const key = Buffer.from(config.masterKeyHex, 'hex');
    if (key.length !== 32) throw new Error('ORANGE_MASTER_KEY muss 32 Byte hex sein (64 Zeichen).');
    return key;
  }
  if (existsSync(KEY_FILE)) {
    if (process.env.ORANGE_REQUIRE_MASTER_KEY === '1') {
      throw new Error('ORANGE_REQUIRE_MASTER_KEY=1, aber ORANGE_MASTER_KEY fehlt (data/master.key wird dann nicht benutzt).');
    }
    if (production) {
      console.warn('[orange-bar] ⚠️  Master-Key aus data/master.key – liegt neben der Datenbank und landet mit ihr in jedem Backup. ' +
        'Inhalt als ORANGE_MASTER_KEY (Secret) setzen und die Datei löschen, siehe docs/SECURITY.md.');
    }
    return Buffer.from(readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  }
  if (required) {
    throw new Error('ORANGE_MASTER_KEY fehlt. In Produktion (NODE_ENV=production) bzw. mit ORANGE_REQUIRE_MASTER_KEY=1 ' +
      'wird kein Master-Key automatisch erzeugt. Erzeugen: openssl rand -hex 32');
  }
  if (dbHasEncryptedData()) {
    throw new Error('Master-Key fehlt, die Datenbank enthält aber verschlüsselte Schlüssel. Ein neuer Key würde sie ' +
      'unlesbar machen – ORANGE_MASTER_KEY oder data/master.key wiederherstellen.');
  }
  const key = randomBytes(32);
  mkdirSync(dirname(KEY_FILE), { recursive: true });
  writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  console.warn('[orange-bar] Neuer Master-Key erzeugt: data/master.key – nur für Entwicklung, sicher aufbewahren!');
  return key;
}

const MASTER_KEY = loadMasterKey();

/** Verschlüsselt Bytes → Buffer(iv || authTag || ciphertext). */
export function encrypt(plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

/** Entschlüsselt Buffer(iv || authTag || ciphertext) → Bytes. */
export function decrypt(blob) {
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const ct = blob.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', MASTER_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/** Abgeleiteter Schlüssel für Nicht-Verschlüsselungszwecke (z. B. deterministische Platzhalter). */
export function deriveSubkey(label) {
  return createHmac('sha256', MASTER_KEY).update(`orange-bar/subkey/${label}`).digest();
}

/** Fingerabdruck des Master-Keys (verrät nichts über den Key) – siehe server/key-check.js. */
export function masterKeyFingerprint(key = MASTER_KEY) {
  return createHmac('sha256', key).update('orange-bar/key-check/v1').digest('hex').slice(0, 32);
}
