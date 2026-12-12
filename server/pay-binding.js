// Bindet eine In-Game-Zahlungsanfrage an genau die Transaktions-Bytes, die der
// Server in /api/wallet/tx/build dafür gebaut hat (Empfänger, Betrag, Absender).
// /api/wallet/tx/submit darf den Status einer Anfrage nur ändern, wenn die
// eingereichten Bytes zu dieser Bindung passen – sonst könnte jeder Nutzer mit
// einer beliebigen eigenen Mini-Transaktion fremde Anfragen auf "confirmed" setzen.
import { createHash } from 'node:crypto';
import { db, now } from './db.js';

const KIND = 'pay-tx';

export function txBytesHash(txBytesB64) {
  return createHash('sha256').update(Buffer.from(String(txBytesB64), 'base64')).digest('hex');
}

const upsertBinding = db.prepare(`
  INSERT OR REPLACE INTO challenges (id, kind, user_id, challenge, payload, expires_at)
  VALUES (?, ?, ?, ?, ?, ?)`);
const getBinding = db.prepare('SELECT * FROM challenges WHERE id = ? AND kind = ?');
const deleteBinding = db.prepare('DELETE FROM challenges WHERE id = ?');

/** Merkt sich: diese Tx-Bytes erfüllen diese Zahlungsanfrage für diesen Nutzer. */
export function bindPayRequestTx({ userId, payRequestId, txBytesB64, expiresAt }) {
  const hash = txBytesHash(txBytesB64);
  upsertBinding.run(`${KIND}:${hash}`, KIND, userId, hash, JSON.stringify({ payRequestId }), expiresAt);
}

/**
 * Prüft (ohne zu verbrauchen), ob die eingereichten Tx-Bytes für diese Anfrage gebaut
 * wurden. Gibt { ok, id } oder { ok: false, error } zurück.
 */
export function checkPayRequestTx({ userId, payRequestId, txBytesB64 }) {
  const id = `${KIND}:${txBytesHash(txBytesB64)}`;
  const row = getBinding.get(id, KIND);
  if (!row || row.user_id !== userId || row.expires_at < now()) {
    return { ok: false, error: 'Transaktion wurde nicht für diese Zahlungsanfrage erstellt.' };
  }
  const { payRequestId: bound } = JSON.parse(row.payload || '{}');
  if (bound !== String(payRequestId)) {
    return { ok: false, error: 'Transaktion gehört zu einer anderen Zahlungsanfrage.' };
  }
  return { ok: true, id };
}

export function consumePayRequestTx(id) {
  deleteBinding.run(id);
}
