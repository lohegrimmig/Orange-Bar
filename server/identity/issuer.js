// Aussteller-Seite von Identity Phase 1–2.
//
// WICHTIG / EHRLICH: Echte Alters-Aussteller (eID-/eIDAS-Wallets, KYC-Anbieter)
// und die On-Chain-Aussteller-DIDs des IOTA-Identity-Frameworks für Rebased sind
// noch in Entwicklung – sie werden implementiert, sobald sie veröffentlicht sind.
// Bis dahin stellt die Orange-Bar-Instanz ein klar markiertes DEMO-Credential
// aus (Selbstauskunft, "demo: true" im Credential, Demo-Flag in der
// Trust-Registry). Demo-Credentials werden für Mainnet-Projekte ABGELEHNT.
import { randomUUID } from 'node:crypto';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';
import { decodeIotaPrivateKey } from '@iota/iota-sdk/cryptography';
import { encrypt, decrypt } from '../crypto.js';
import { didKeyFromPublicKey } from './didkey.js';
import { signCredentialJwt, nowSec } from './vc.js';
import {
  getInstanceIssuer, insertInstanceIssuer, getVerifiedIssuer, insertVerifiedIssuer, insertTrustedIssuer,
  getWalletByUser, setWalletPublicKey,
  insertVaultCredential, now,
} from '../db.js';
import { loadKeypair } from '../wallet.js';

const DEMO_CREDENTIAL_TTL = 180 * 24 * 3600; // 180 Tage
const VERIFIED_CREDENTIAL_TTL = 365 * 24 * 3600; // 1 Jahr, danach neue Ausweisprüfung

/** Aussteller-Keypair einmalig anlegen (verschlüsselt, wie die Gas Station verwahrt). */
function ensureIssuerRow(get, insert, label) {
  if (!get.get()) {
    const keypair = new Ed25519Keypair();
    const did = didKeyFromPublicKey(keypair.getPublicKey().toRawBytes());
    insert.run(did, encrypt(Buffer.from(keypair.getSecretKey(), 'utf8')), now());
    console.log(`[orange-bar] ${label} angelegt: ${did}`);
  }
  return get.get();
}

/** Demo-Aussteller sicherstellen. */
export function ensureInstanceIssuer() {
  const row = ensureIssuerRow(getInstanceIssuer, insertInstanceIssuer, 'Instanz-Aussteller (Demo)');
  // Trust-Registry: Demo-Aussteller für AgeCredentials (demo=1 → Mainnet lehnt ab).
  insertTrustedIssuer.run('instance', 'AgeCredential', row.did,
    1, 'Demo-Aussteller der Instanz – in Entwicklung: wird durch eID/KYC-Aussteller ersetzt, sobald veröffentlicht');
  return row;
}

/** Aussteller für Nachweise nach echter Ausweisprüfung – eigener Schlüssel, gilt auch für Mainnet. */
function ensureVerifiedIssuer() {
  const row = ensureIssuerRow(getVerifiedIssuer, insertVerifiedIssuer, 'Aussteller (Ausweisprüfung)');
  insertTrustedIssuer.run('instance', 'AgeCredential', row.did, 0, 'Altersnachweis nach Ausweisprüfung (Didit)');
  return row;
}

/**
 * did:key des Nutzers (Off-Chain-Stufe; On-Chain-did:iota folgt mit dem
 * Framework-Release). Der Pubkey wird aus dem Wallet-Datensatz gelesen
 * (Non-Custodial: beim Setup mitgeliefert; Custodial: beim ersten Zugriff
 * aus dem Server-Keypair abgeleitet und gecacht).
 */
export function getUserDid(userId) {
  const row = getWalletByUser.get(userId);
  if (!row) return null;
  if (row.public_key) return didKeyFromPublicKey(new Uint8Array(row.public_key));
  const keypair = loadKeypair(userId);
  if (!keypair) return null;
  const publicKey = keypair.getPublicKey().toRawBytes();
  setWalletPublicKey.run(Buffer.from(publicKey), userId);
  return didKeyFromPublicKey(publicKey);
}

/** Aus einem Geburtsdatum die datensparsamen Alters-Flags berechnen. */
export function ageFlags(birthdateStr, at = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthdateStr || ''));
  if (!m) throw new Error('Geburtsdatum bitte als JJJJ-MM-TT angeben.');
  const birth = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (Number.isNaN(birth.getTime()) || birth > at) throw new Error('Ungültiges Geburtsdatum.');
  let age = at.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    at.getUTCMonth() < birth.getUTCMonth() ||
    (at.getUTCMonth() === birth.getUTCMonth() && at.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age--;
  if (age > 130) throw new Error('Ungültiges Geburtsdatum.');
  return { ageOver16: age >= 16, ageOver18: age >= 18 };
}

/** AgeCredential signieren und im Vault ablegen – enthält nur ageOver16/18, kein Geburtsdatum. */
async function issueAgeCredential(userId, claims, { issuerRow, demo, ttl }) {
  const subjectDid = getUserDid(userId);
  if (!subjectDid) throw new Error('Für dieses Konto ist noch keine Identity verfügbar – zuerst Wallet anlegen.');
  const issuerKeypair = Ed25519Keypair.fromSecretKey(decrypt(issuerRow.key_ciphertext).toString('utf8'));
  const expiresAt = nowSec() + ttl;
  const jwt = await signCredentialJwt({
    issuerKeypair, issuerDid: issuerRow.did, subjectDid, type: 'AgeCredential', claims, expiresAt, demo,
  });
  const id = randomUUID();
  insertVaultCredential.run(id, userId, 'AgeCredential', issuerRow.did, 'jwt-vc',
    encrypt(Buffer.from(jwt, 'utf8')), demo ? 1 : 0, expiresAt, now());
  return { id, type: 'AgeCredential', issuerDid: issuerRow.did, demo, expiresAt, claims };
}

/** DEMO: Alters-Credential per Selbstauskunft. Das Geburtsdatum verlässt diese Funktion nicht. */
export async function issueDemoAgeCredential(userId, birthdateStr) {
  const claims = ageFlags(birthdateStr);
  return issueAgeCredential(userId, claims, { issuerRow: ensureInstanceIssuer(), demo: true, ttl: DEMO_CREDENTIAL_TTL });
}

/** Nach Ausweisprüfung (didit.js). Sandbox-Ergebnisse kommen vom Demo-Aussteller → nie für Mainnet. */
export async function issueCheckedAgeCredential(userId, claims, { sandbox }) {
  return issueAgeCredential(userId, claims, sandbox
    ? { issuerRow: ensureInstanceIssuer(), demo: true, ttl: DEMO_CREDENTIAL_TTL }
    : { issuerRow: ensureVerifiedIssuer(), demo: false, ttl: VERIFIED_CREDENTIAL_TTL });
}
