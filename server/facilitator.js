// Minimaler x402-artiger Facilitator: verifiziert On-Chain-Zahlungen für Merchants,
// die IOTA von Agenten annehmen wollen. Bewusst NICHT custodial – der Zahler signiert
// und sendet selbst direkt an die Merchant-Adresse; der Facilitator liest nur die
// Chain und bestätigt, ob eine Zahlung zu den geforderten Bedingungen passt. Siehe
// docs/FACILITATOR.md für die Architektur- und Regulierungs-Einordnung.
//
// Bindung eines Zahlungsbeweises an den Zahler (gegen Front-Running/Fremd-Digests):
//   1. Jede Zahlungsanforderung (402) bekommt eine Einmal-Nonce (issuePaymentNonce).
//   2. Der Zahler signiert paymentProofMessage({ nonce, digest }) mit dem Schlüssel
//      der Absender-Adresse der Transaktion (Personal Message, Ed25519).
//   3. verify/settle prüfen: Nonce gültig & passend, Tx erfolgreich mit genug IOTA an
//      payTo, Signatur vom Tx-Absender, Tx nicht älter als die Nonce.
// Ein Dritter, der nur den Digest on-chain sieht, kann so weder die Ressource
// erschleichen noch den Beweis vorab "verbrennen".
import { randomBytes } from 'node:crypto';
import { getClient, txStatusFromResponse, isValidAddress } from './wallet.js';
import { config } from './config.js';
import {
  db, now,
  insertFacilitatorReceipt, getFacilitatorReceipt,
  insertFacilitatorNonce, getFacilitatorNonce, markFacilitatorNonceUsed,
} from './db.js';
import { paymentProofMessage, verifyAddressSignature } from './proof.js';

export const NONCE_TTL_SECONDS = 600;
// Toleranz zwischen Server-Uhr und Checkpoint-Zeitstempel der Chain.
const CLOCK_SKEW_MS = 60_000;
export const NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;

const IOTA_COIN_TYPE_SUFFIX = '::iota::IOTA';

/** Reine Prüf-Logik ohne Netzwerkzugriff – testbar mit einer Fake-Tx-Antwort. */
export function matchesPayment(txResponse, { payTo, amountNanos }) {
  if (txStatusFromResponse(txResponse) !== 'success') {
    return { ok: false, error: 'Transaktion ist on-chain nicht erfolgreich.', code: 'status' };
  }
  const target = String(payTo).trim().toLowerCase();
  const need = BigInt(amountNanos);
  const change = (txResponse.balanceChanges || []).find(
    (c) => c.owner?.AddressOwner?.toLowerCase() === target && c.coinType?.endsWith(IOTA_COIN_TYPE_SUFFIX),
  );
  if (!change) return { ok: false, error: 'Keine passende Gutschrift an die Zieladresse gefunden.', code: 'nomatch' };
  const received = BigInt(change.amount);
  if (received < need) {
    return { ok: false, error: `Gutschrift zu gering (${received} < ${need} Nanos).`, code: 'amount' };
  }
  return { ok: true, receivedNanos: received.toString() };
}

/**
 * Gibt eine Einmal-Nonce für eine konkrete Zahlungsanforderung aus.
 * @returns {{ ok: true, nonce, expiresAt } | { ok: false, error, code }}
 */
export function issuePaymentNonce({ network, payTo, amountNanos, resource = null, ttlSeconds = NONCE_TTL_SECONDS }) {
  if (!config.iotaNetworks.includes(network)) return { ok: false, error: 'Unbekanntes Netzwerk.', code: 'network' };
  if (!isValidAddress(payTo)) return { ok: false, error: 'Ungültige payTo-Adresse.', code: 'address' };
  let need;
  try { need = BigInt(amountNanos); } catch { need = -1n; }
  if (need <= 0n) return { ok: false, error: 'amountNanos muss größer als 0 sein.', code: 'amount' };
  const nonce = randomBytes(24).toString('base64url');
  const expiresAt = now() + ttlSeconds;
  insertFacilitatorNonce.run(
    nonce, network, payTo.toLowerCase(), need.toString(),
    resource == null ? null : String(resource).slice(0, 500), Date.now(), expiresAt,
  );
  return { ok: true, nonce, expiresAt };
}

/** Prüft, ob eine gespeicherte Nonce zu den Zahlungsbedingungen passt (rein). */
export function checkNonce(row, { network, payTo, amountNanos, resource = null }) {
  if (!row) return { ok: false, error: 'Unbekannte Zahlungs-Nonce.', code: 'nonce' };
  if (row.used_at) return { ok: false, error: 'Zahlungs-Nonce wurde bereits verwendet.', code: 'replay' };
  if (row.expires_at < now()) return { ok: false, error: 'Zahlungs-Nonce ist abgelaufen.', code: 'nonce' };
  if (row.network !== network
    || row.pay_to !== String(payTo).toLowerCase()
    || BigInt(row.amount_nanos) !== BigInt(amountNanos)
    || (row.resource ?? null) !== (resource ?? null)) {
    return { ok: false, error: 'Zahlungs-Nonce gehört zu anderen Zahlungsbedingungen.', code: 'nonce' };
  }
  return { ok: true };
}

/** Standard-Abruf einer Transaktion vom Netzwerk (in Tests ersetzbar). */
async function fetchTxFromChain(network, digest) {
  return getClient(network).getTransactionBlock({
    digest,
    options: { showInput: true, showEffects: true, showBalanceChanges: true },
  });
}

/**
 * Prüft einen Zahlungsbeweis vollständig (ohne ihn zu verbrauchen).
 * `nonce` stammt aus der 402-Antwort, `signature` ist die Personal-Message-Signatur
 * des Tx-Absenders über paymentProofMessage({ nonce, digest }).
 */
export async function verifyPayment({
  network, digest, payTo, amountNanos, resource = null, nonce, signature, fetchTx = fetchTxFromChain,
}) {
  if (!config.iotaNetworks.includes(network)) return { ok: false, error: 'Unbekanntes Netzwerk.', code: 'network' };
  if (!isValidAddress(payTo)) return { ok: false, error: 'Ungültige payTo-Adresse.', code: 'address' };
  let need;
  try { need = BigInt(amountNanos); } catch { need = -1n; }
  if (need <= 0n) return { ok: false, error: 'amountNanos muss größer als 0 sein.', code: 'amount' };
  if (!digest || typeof digest !== 'string') {
    return { ok: false, error: 'digest erforderlich.', code: 'digest' };
  }
  if (typeof nonce !== 'string' || !NONCE_RE.test(nonce)) {
    return { ok: false, error: 'nonce erforderlich (aus der 402-Antwort).', code: 'nonce' };
  }
  if (typeof signature !== 'string' || !signature) {
    return { ok: false, error: 'signature erforderlich (Absender signiert Nonce + Digest).', code: 'signature' };
  }

  const nonceRow = getFacilitatorNonce.get(nonce);
  const nonceCheck = checkNonce(nonceRow, { network, payTo, amountNanos: need, resource });
  if (!nonceCheck.ok) return nonceCheck;

  let tx;
  try {
    tx = await fetchTx(network, digest);
  } catch (err) {
    return { ok: false, error: `Transaktion nicht gefunden: ${err.message}`, code: 'notfound' };
  }
  if (tx?.digest && tx.digest !== digest) {
    return { ok: false, error: 'Digest passt nicht zur geladenen Transaktion.', code: 'notfound' };
  }

  const match = matchesPayment(tx, { payTo, amountNanos: need.toString() });
  if (!match.ok) return match;

  const ts = Number(tx.timestampMs);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { ok: false, error: 'Transaktion ist noch nicht final – bitte erneut versuchen.', code: 'pending' };
  }
  if (ts < nonceRow.issued_at - CLOCK_SKEW_MS) {
    return { ok: false, error: 'Transaktion ist älter als die Zahlungsanforderung.', code: 'stale' };
  }

  const payer = String(tx.transaction?.data?.sender || '').toLowerCase();
  if (!isValidAddress(payer)) {
    return { ok: false, error: 'Absender der Transaktion unbekannt.', code: 'signature' };
  }
  const signer = await verifyAddressSignature(paymentProofMessage({ nonce, digest }), signature, payer);
  if (!signer) {
    return { ok: false, error: 'Zahlungsbeweis ist nicht vom Absender der Transaktion signiert.', code: 'signature' };
  }
  return { ok: true, receivedNanos: match.receivedNanos, payer };
}

/**
 * Wie verifyPayment, verbraucht den Zahlungsbeweis (Digest UND Nonce) aber genau
 * einmal – atomar in einer DB-Transaktion. Bei gleichzeitigen Aufrufen gewinnt nur einer.
 */
export async function settlePayment(args) {
  const { network, digest, payTo, amountNanos, resource = null, nonce } = args;
  if (digest && getFacilitatorReceipt.get(digest)) {
    return { ok: false, error: 'Zahlungsbeweis wurde bereits verbraucht.', code: 'replay' };
  }
  const verified = await verifyPayment(args);
  if (!verified.ok) return verified;
  const consume = db.transaction(() => {
    if (markFacilitatorNonceUsed.run(Date.now(), nonce).changes !== 1) return false;
    insertFacilitatorReceipt.run(
      digest, network, String(payTo).toLowerCase(), String(amountNanos), resource, Date.now(), nonce, verified.payer,
    );
    return true;
  });
  let consumed = false;
  try {
    consumed = consume();
  } catch {
    consumed = false; // PRIMARY KEY auf digest → bereits verbraucht
  }
  if (!consumed) return { ok: false, error: 'Zahlungsbeweis wurde bereits verbraucht.', code: 'replay' };
  return { ok: true, digest, network, receivedNanos: verified.receivedNanos, payer: verified.payer };
}
