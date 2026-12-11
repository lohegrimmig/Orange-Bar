// Clientseitiges IOTA-Signieren für den Self-Custody-Modus.
// Der private Schlüssel verlässt niemals das Gerät im Klartext: er wird per
// Passkey-PRF entschlüsselt (siehe prf.js) und hier lokal zum Signieren genutzt.
// Der Server erhält nur die fertige Signatur und die Transaktions-Bytes.
//
// Das Signaturformat ist byte-identisch zu @iota/iota-sdk
// (Intent „TransactionData" || BCS-Tx → BLAKE2b-256 → Ed25519 → 1+64+32-Byte-
// Signatur mit Flag 0x00), was der Node-Test tests/iota-sign.test.js beweist.
import { blake2b } from './vendor/blake2b.js';
import * as ed from './vendor/noble-ed25519.js';

// Ed25519 (noble) braucht SHA-512. Web Crypto ist überall verfügbar (auch auf
// älteren Geräten) – wir liefern die asynchrone Variante und nutzen signAsync.
ed.etc.sha512Async = async (...msgs) => {
  const total = msgs.reduce((n, m) => n + m.length, 0);
  const buf = new Uint8Array(total);
  let o = 0;
  for (const m of msgs) { buf.set(m, o); o += m.length; }
  return new Uint8Array(await crypto.subtle.digest('SHA-512', buf));
};

// Intent: scope=TransactionData(0) | PersonalMessage(3), version=V0(0), appId=Iota(0)
const INTENT_TX = new Uint8Array([0, 0, 0]);
const INTENT_PERSONAL = new Uint8Array([3, 0, 0]);
const ED25519_FLAG = 0x00;

function bcsUleb128(n) {
  const out = [];
  while (true) {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
    if (!n) break;
  }
  return new Uint8Array(out);
}

/** BCS `vector<u8>` — matches @iota/iota-sdk `bcs.byteVector().serialize(bytes)`. */
function bcsByteVector(bytes) {
  const len = bcsUleb128(bytes.length);
  const out = new Uint8Array(len.length + bytes.length);
  out.set(len, 0);
  out.set(bytes, len.length);
  return out;
}

function signDigestWithSeed(digest, secretSeed) {
  return ed.signAsync(digest, secretSeed).then(async (signature) => {
    const publicKey = await ed.getPublicKeyAsync(secretSeed);
    const serialized = new Uint8Array(1 + signature.length + publicKey.length);
    serialized[0] = ED25519_FLAG;
    serialized.set(signature, 1);
    serialized.set(publicKey, 1 + signature.length);
    return toBase64(serialized);
  });
}

function toBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** hex → Uint8Array */
export function hexToBytes(hex) {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

/** IOTA-Adresse aus dem 32-Byte-Seed ableiten. Bei Ed25519 hasht IOTA den
 *  Public Key OHNE Flag-Präfix (blake2b256(pubkey)). */
export async function addressFromSeed(secretSeed) {
  const pub = await ed.getPublicKeyAsync(secretSeed);
  return '0x' + [...blake2b(pub, 32)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Signiert BCS-serialisierte Transaktions-Bytes mit einem 32-Byte-Ed25519-Seed.
 * @param {Uint8Array} txBytes  von @iota/iota-sdk gebaute TransactionData
 * @param {Uint8Array} secretSeed  32-Byte-Ed25519-Seed
 * @returns {Promise<string>}  serialisierte Signatur (base64), wie vom SDK erzeugt
 */
export async function signIotaTransactionBytes(txBytes, secretSeed) {
  const intentMsg = new Uint8Array(INTENT_TX.length + txBytes.length);
  intentMsg.set(INTENT_TX, 0);
  intentMsg.set(txBytes, INTENT_TX.length);
  const digest = blake2b(intentMsg, 32);
  return signDigestWithSeed(digest, secretSeed);
}

/**
 * Signiert UTF-8 Owner-Auth (ilf.action.sign.v1) wie IOTA PersonalMessage.
 * @param {Uint8Array} messageBytes  Kanonischer UTF-8-Text
 */
export async function signIotaPersonalMessageBytes(messageBytes, secretSeed) {
  const serialized = bcsByteVector(messageBytes);
  const intentMsg = new Uint8Array(INTENT_PERSONAL.length + serialized.length);
  intentMsg.set(INTENT_PERSONAL, 0);
  intentMsg.set(serialized, INTENT_PERSONAL.length);
  const digest = blake2b(intentMsg, 32);
  return signDigestWithSeed(digest, secretSeed);
}
