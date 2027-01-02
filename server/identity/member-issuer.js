// Aussteller-Seite für Vereine: Mitgliedsnachweise ausstellen, verlängern und sperren.
// Jede Unterschrift entsteht auf dem Gerät des Vereins (Passkey). Der Server bereitet vor,
// prüft das Ergebnis und gleicht Sperrungen mit der Blockchain ab.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  insertIssuer, getIssuerByUser, listIssuerMembers, getIssuerMember, setMemberStatusIndex, markMemberIssued,
  markMemberRevoked, deleteVaultCredential, insertVaultCredential, deleteEntitlementsOfIssuer,
  getUserIotaDid, upsertUserIotaDid, getWalletByUser, db, now,
} from '../db.js';
import { encrypt, decrypt } from '../crypto.js';
import { getAddress, submitSignedTransaction } from '../wallet.js';
import { getUserDid } from './issuer.js';
import { identityWasm } from './iota-did.js';
import { issuerSource } from './iota-issuer.js';
import { verifyCredentialJwt, nowSec } from './vc.js';
import { MEMBER_CREDENTIAL } from './policy.js';
import {
  prepareCreateIdentityTx, prepareUpdateIdentityTx, listControlledDids, addRevocationService, REVOCATION_FRAGMENT,
} from './iota-create.js';

/** Zugriffe auf die Blockchain – austauschbar, damit Tests ohne Netzwerk laufen. */
export const chain = {
  prepareCreate: (userId, network) => prepareCreateIdentityTx(userId, network, { revocation: true }),
  prepareUpdate: prepareUpdateIdentityTx,
  submit: submitSignedTransaction,
  controlledDids: listControlledDids,
};

const INDEX_RANGE = 1 << 20; // zufällige Plätze verraten nicht, wer wann beigetreten ist
const MAX_BATCH = 20;
export const VALID_MONTHS = [3, 12, 24];

const fail = (message, code, status = 400) => Object.assign(new Error(message), { code, status });
export const newJoinCode = () => randomBytes(16).toString('base64url');

export function cleanName(value, max = 60) {
  const s = String(value ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > max) throw fail(`Bitte einen Namen mit höchstens ${max} Zeichen angeben.`, 'bad-name');
  return s;
}

export function requireIssuer(userId, network) {
  const issuer = getIssuerByUser.get(userId, network);
  if (!issuer) throw fail('Noch kein Verein eingerichtet.', 'no-issuer', 404);
  return issuer;
}

// ---------- Einrichten ----------

/**
 * Eigene, mit dem Wallet-Schlüssel nutzbare did:iota. Auch auf der Blockchain suchen: Wer nach
 * der bezahlten Transaktion den Tab schließt, soll nicht noch einmal zahlen.
 */
async function findOwnDid(userId, network) {
  const own = getUserIotaDid.get(userId, network);
  const dids = own?.status === 'active' ? [own.did] : await chain.controlledDids(network, getAddress(userId));
  const key = Buffer.from(getWalletByUser.get(userId).public_key).toString('base64url');
  let usable = null;
  for (const known of dids) {
    const { doc, deactivated } = await issuerSource.resolve(known);
    if (deactivated) continue;
    const did = doc.id().toString(); // Schreibweise der Blockchain, muss „iss“ entsprechen
    if (doc.resolveMethod(`${did}#key-1`)?.data().tryPublicKeyJwk().toJSON().x !== key) continue;
    const ready = !!doc.resolveService(REVOCATION_FRAGMENT);
    if (ready) return { did, ready };
    usable ??= { did, ready };
  }
  return usable;
}

/** did:iota mit Sperrliste vorbereiten. Ergebnis: Transaktion zum Unterschreiben oder ready. */
export async function prepareSetup(userId, network) {
  if (getIssuerByUser.get(userId, network)) throw fail('Der Verein ist bereits eingerichtet.', 'issuer-exists', 409);
  const own = await findOwnDid(userId, network);
  if (!own) return chain.prepareCreate(userId, network);
  if (own.ready) return { ready: true };
  return chain.prepareUpdate(userId, network, own.did, (doc, wasm) => addRevocationService(wasm, doc));
}

/** Nach der Transaktion: DID auf der Blockchain nachsehen und den Verein anlegen. */
export async function finishSetup(userId, network, name) {
  const clean = cleanName(name);
  const own = await findOwnDid(userId, network);
  if (!own?.ready) throw fail('Die Blockchain hat die Einrichtung noch nicht bestätigt. Bitte kurz warten.', 'not-ready', 409);
  if (getIssuerByUser.get(userId, network)) throw fail('Der Verein ist bereits eingerichtet.', 'issuer-exists', 409);
  const t = now();
  if (getUserIotaDid.get(userId, network)?.status !== 'active') {
    upsertUserIotaDid.run(userId, network, own.did, null, 'active', t, t);
  }
  insertIssuer.run(randomUUID(), userId, network, own.did, clean, newJoinCode(), t);
}

// ---------- Ausstellen ----------

async function revocationBitmap(did) {
  const wasm = await identityWasm();
  const { doc } = await issuerSource.resolve(did);
  return wasm.RevocationBitmap.fromEndpoint(doc.resolveService(REVOCATION_FRAGMENT));
}

const selectMembers = (issuer, ids, allowed) => {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BATCH) {
    throw fail(`Bitte 1 bis ${MAX_BATCH} Mitglieder auswählen.`, 'bad-selection');
  }
  return [...new Set(ids.map(String))].map((id) => {
    const m = getIssuerMember.get(id, issuer.id);
    if (!m || !allowed.includes(m.status)) throw fail('Mitglied nicht gefunden oder nicht im passenden Zustand.', 'bad-member', 409);
    return m;
  });
};

/** Alles, was im Nachweis stehen darf – beim Einreichen wird exakt dagegen geprüft. */
const memberVc = (issuer, member, subjectDid) => ({
  '@context': ['https://www.w3.org/2018/credentials/v1'],
  type: ['VerifiableCredential', MEMBER_CREDENTIAL],
  credentialSubject: { id: subjectDid, memberOf: issuer.name },
  credentialStatus: {
    id: `${issuer.did}?index=${member.status_index}#${REVOCATION_FRAGMENT}`,
    type: 'RevocationBitmap2022',
    revocationBitmapIndex: String(member.status_index),
  },
});

const maxExpiry = (months) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + months);
  return Math.floor(d.getTime() / 1000);
};

/** Unsignierte Nachweise (Header.Payload). Verlängerungen behalten ihren Sperrlisten-Platz. */
export async function prepareIssue(issuer, ids, months) {
  if (!VALID_MONTHS.includes(months)) throw fail('Ungültige Laufzeit.', 'bad-validity');
  const members = selectMembers(issuer, ids, ['requested', 'issued']);
  const bitmap = members.some((m) => m.status_index === null) ? await revocationBitmap(issuer.did) : null;
  const used = new Set(listIssuerMembers.all(issuer.id).map((m) => m.status_index));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return members.map((m) => {
    if (m.status_index === null) {
      do m.status_index = randomInt(INDEX_RANGE); while (used.has(m.status_index) || bitmap.isRevoked(m.status_index));
      used.add(m.status_index);
      setMemberStatusIndex.run(m.status_index, m.id);
    }
    const sub = getUserDid(m.user_id);
    if (!sub) throw fail('Ein ausgewähltes Mitglied hat keine Wallet mehr.', 'bad-member', 409);
    const t = nowSec();
    return {
      memberId: m.id,
      signingInput: `${b64({ alg: 'EdDSA', typ: 'JWT', kid: `${issuer.did}#key-1` })}.${b64({
        iss: issuer.did, sub, jti: `urn:uuid:${randomUUID()}`, nbf: t, iat: t, exp: maxExpiry(months), vc: memberVc(issuer, m, sub),
      })}`,
    };
  });
}

/** Unterschriebene Nachweise prüfen und in die Wallets der Mitglieder legen (alle oder keiner). */
export async function submitIssue(issuer, items) {
  if (!Array.isArray(items)) throw fail('Keine Nachweise übergeben.', 'bad-selection');
  const members = selectMembers(issuer, items.map((i) => i?.memberId), ['requested', 'issued']);
  if (members.length !== items.length) throw fail('Mitglied doppelt ausgewählt.', 'bad-selection');
  const checked = [];
  for (const [i, m] of members.entries()) {
    const jwt = String(items[i].jwt || '');
    const { payload } = await verifyCredentialJwt(jwt);
    const sub = getUserDid(m.user_id);
    if (m.status_index === null || payload.iss !== issuer.did || payload.sub !== sub
      || JSON.stringify(payload.vc) !== JSON.stringify(memberVc(issuer, m, sub))
      || !Number.isInteger(payload.exp) || payload.exp > maxExpiry(Math.max(...VALID_MONTHS))) {
      throw fail('Der unterschriebene Nachweis passt nicht zum Mitglied.', 'credential-mismatch');
    }
    checked.push({ m, jwt, exp: payload.exp });
  }
  db.transaction(() => {
    for (const { m, jwt, exp } of checked) {
      // Während der Prüfung könnte das Mitglied entfernt oder gesperrt worden sein.
      const fresh = getIssuerMember.get(m.id, issuer.id);
      if (!fresh || fresh.status === 'revoked' || fresh.status_index !== m.status_index) {
        throw fail('Ein Mitglied wurde inzwischen geändert. Bitte neu laden.', 'bad-member', 409);
      }
      if (fresh.credential_id) deleteVaultCredential.run(fresh.credential_id, m.user_id);
      const id = randomUUID();
      insertVaultCredential.run(id, m.user_id, MEMBER_CREDENTIAL, issuer.did, 'jwt-vc', encrypt(Buffer.from(jwt, 'utf8')), 0, exp, now());
      markMemberIssued.run(id, exp, m.id);
    }
  })();
  return checked.length;
}

// ---------- Sperren ----------

export async function prepareRevoke(issuer, ids) {
  const members = selectMembers(issuer, ids, ['issued']);
  return chain.prepareUpdate(issuer.user_id, issuer.network, issuer.did,
    (doc) => doc.revokeCredentials(REVOCATION_FRAGMENT, members.map((m) => m.status_index)));
}

/** Maßgeblich ist die Blockchain: gesperrt ist, was dort gesperrt ist. */
export async function syncRevocations(issuer) {
  const issued = listIssuerMembers.all(issuer.id).filter((m) => m.status === 'issued');
  if (!issued.length) return;
  const bitmap = await revocationBitmap(issuer.did);
  for (const m of issued) {
    if (!bitmap.isRevoked(m.status_index)) continue;
    markMemberRevoked.run(m.id);
    deleteEntitlementsOfIssuer.run(m.user_id, issuer.did); // sofort, nicht erst nach 5 Minuten
  }
}

export async function submitTx(network, txBytesB64, signatureB64) {
  if (typeof txBytesB64 !== 'string' || typeof signatureB64 !== 'string') throw fail('Fehlende Signaturdaten.', 'bad-tx');
  const result = await chain.submit(network, txBytesB64, signatureB64);
  if (result.status !== 'success') throw fail(`Transaktion fehlgeschlagen: ${result.status}`, 'tx-failed', 502);
}

export const memberView = (m) => ({
  id: m.id, label: decrypt(m.label_ciphertext).toString('utf8'), status: m.status,
  expired: m.status === 'issued' && m.expires_at <= now(), expiresAt: m.expires_at, createdAt: m.created_at,
});
