// Empfangene OID4VCI-Credentials prüfen und im Vault ablegen.
import { randomUUID } from 'node:crypto';
import { encrypt } from '../crypto.js';
import { insertVaultCredential, insertTrustedIssuer, now } from '../db.js';
import { verifyCredentialJwt, nowSec } from './vc.js';
import { getUserDid } from './issuer.js';

/**
 * @param {object} p
 * @param {string} p.userId
 * @param {string} p.jwt compact JWT-VC
 * @param {string} [p.allowedIssuerOrigin] walt.id Basis-URL (Vertrauensanker)
 * @returns {Promise<object>} Vault-Metadaten
 */
export async function storeOid4vciJwtCredential(userId, jwt, { allowedIssuerOrigin } = {}) {
  const { payload } = await verifyCredentialJwt(jwt);
  const types = payload.vc?.type || [];
  const credType = types.find((t) => t !== 'VerifiableCredential') || types[0] || 'VerifiableCredential';
  const holderDid = getUserDid(userId);
  if (holderDid && payload.sub && payload.sub !== holderDid) {
    throw new Error('Credential subject stimmt nicht mit deiner Wallet-Identity überein.');
  }
  const issuerDid = payload.iss;
  if (!issuerDid) throw new Error('Credential ohne iss.');

  insertTrustedIssuer.run('instance', credType, issuerDid, 0,
    allowedIssuerOrigin ? `walt.id OID4VCI (${allowedIssuerOrigin})` : 'OID4VCI external issuer');

  const id = randomUUID();
  const expiresAt = payload.exp && Number.isFinite(payload.exp) ? payload.exp : nowSec() + 365 * 24 * 3600;
  insertVaultCredential.run(
    id, userId, credType, issuerDid, 'oid4vci-jwt-vc',
    encrypt(Buffer.from(jwt, 'utf8')), 0, expiresAt, now(),
  );
  return {
    id, type: credType, issuerDid, format: 'oid4vci-jwt-vc', demo: false, expiresAt,
  };
}