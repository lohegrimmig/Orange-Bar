// Besitznachweise für IOTA-Adressen (Ed25519, Personal-Message-Signatur).
// Nutzen: Wallet-Setup (Client beweist, den Schlüssel zur gemeldeten Adresse zu
// besitzen) und Facilitator-Zahlungsbeweise (Zahler beweist, Absender der Tx zu sein).
// Nachrichten sind domänengetrennt (feste Präfixe), damit eine Signatur aus dem einen
// Kontext nie in einem anderen gilt.
import { verifyPersonalMessageSignature } from '@iota/iota-sdk/verify';
import { Ed25519PublicKey } from '@iota/iota-sdk/keypairs/ed25519';

const ED25519_FLAG = 0x00;

/** Leitet die IOTA-Adresse aus einem 32-Byte-Ed25519-Public-Key ab. */
export function addressFromEd25519PublicKey(publicKey) {
  return new Ed25519PublicKey(Uint8Array.from(publicKey)).toIotaAddress();
}

/** Zu signierende Nachricht beim Wallet-Setup – an Instanz, Nutzer und Adresse gebunden. */
export function walletEnrollMessage({ rpId, userId, credentialId, wrapped }) {
  return `Orange-Bar wallet device\nrp:${rpId}\nuser:${userId}\npasskey:${credentialId}\nkey:${wrapped}`;
}

export function walletSetupMessage({ rpId, userId, address }) {
  return `Orange-Bar wallet setup\nrp:${rpId}\nuser:${userId}\naddress:${String(address).toLowerCase()}`;
}

/** Zu signierende Nachricht für einen x402-Zahlungsbeweis. */
export function paymentProofMessage({ nonce, digest }) {
  return `Orange-Bar x402 payment\nnonce:${nonce}\ndigest:${digest}`;
}

/**
 * Prüft eine Ed25519-Personal-Message-Signatur (IOTA-serialisiert, base64) gegen
 * eine erwartete Adresse. Gibt den Public Key (32 Byte) zurück oder null.
 */
export async function verifyAddressSignature(message, signatureB64, address) {
  if (typeof signatureB64 !== 'string' || !signatureB64) return null;
  let raw;
  try {
    raw = Buffer.from(signatureB64, 'base64');
  } catch {
    return null;
  }
  // Nur einfache Ed25519-Signaturen (1 + 64 + 32 Byte) – keine Multisig/Passkey/zkLogin.
  if (raw.length !== 97 || raw[0] !== ED25519_FLAG) return null;
  try {
    const pk = await verifyPersonalMessageSignature(
      new TextEncoder().encode(message),
      signatureB64,
      { address: String(address).toLowerCase() },
    );
    return Buffer.from(pk.toRawBytes());
  } catch {
    return null;
  }
}
