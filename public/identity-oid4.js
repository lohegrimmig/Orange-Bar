// OpenID4VCI: Holder-Proof-JWT (EdDSA) — Schlüssel bleibt lokal (PRF-Seed).
import * as ed from './vendor/noble-ed25519.js';

ed.etc.sha512Async = async (...msgs) => {
  const total = msgs.reduce((n, m) => n + m.length, 0);
  const buf = new Uint8Array(total);
  let o = 0;
  for (const m of msgs) { buf.set(m, o); o += m.length; }
  return new Uint8Array(await crypto.subtle.digest('SHA-512', buf));
};

const b64uJson = (obj) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * @param {object} p
 * @param {string} p.holderDid did:key des Inhabers
 * @param {string} p.audience credential_issuer URL (exakt wie im Angebot)
 * @param {string} p.nonce c_nonce vom Issuer
 * @param {Uint8Array} p.secretSeed 32-Byte Ed25519-Seed
 */
export async function signOid4vciProofJwt({ holderDid, audience, nonce, secretSeed }) {
  const publicKey = await ed.getPublicKeyAsync(secretSeed);
  const x = b64uBytes(publicKey);
  const header = { alg: 'EdDSA', typ: 'openid4vci-proof+jwt', jwk: { kty: 'OKP', crv: 'Ed25519', x } };
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: holderDid, aud: audience, nonce, iat: now };
  const signingInput = `${b64uJson(header)}.${b64uJson(payload)}`;
  const sig = await ed.signAsync(new TextEncoder().encode(signingInput), secretSeed);
  return `${signingInput}.${b64uBytes(sig)}`;
}

function b64uBytes(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * JWT Verifiable Presentation (W3C VC als jwt_vc_json in OID4VP).
 * @param {object} p
 * @param {string} p.holderDid
 * @param {string} p.audience Verifier client_id oder response_uri-Host
 * @param {string} p.nonce
 * @param {string[]} p.verifiableCredentials kompakte JWT-VCs
 * @param {Uint8Array} p.secretSeed
 */
export async function signOid4vpJwt({ holderDid, audience, nonce, verifiableCredentials, secretSeed }) {
  const publicKey = await ed.getPublicKeyAsync(secretSeed);
  const x = b64uBytes(publicKey);
  const header = { alg: 'EdDSA', typ: 'JWT', jwk: { kty: 'OKP', crv: 'Ed25519', x } };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: holderDid,
    aud: audience,
    nonce,
    iat: now,
    nbf: now,
    vp: {
      '@context': ['https://www.w3.org/2018/credentials/v1'],
      type: ['VerifiablePresentation'],
      verifiableCredential: verifiableCredentials,
    },
  };
  const signingInput = `${b64uJson(header)}.${b64uJson(payload)}`;
  const sig = await ed.signAsync(new TextEncoder().encode(signingInput), secretSeed);
  return `${signingInput}.${b64uBytes(sig)}`;
}

/** Nur der vom Nutzer gewählte Nachweis zählt – nie stillschweigend einen anderen senden. */
export function chosenOid4vpMatch(matches, credentialId) {
  return (matches || []).find((m) => m.id === credentialId) || null;
}

/** Mitgliedsnachweis unterschreiben. Nur Nachweise dieses Ausstellers – nie beliebige Serverdaten. */
export async function signMemberCredential(signingInput, issuerDid, secretSeed) {
  const [header, payload] = signingInput.split('.').map((p) => JSON.parse(
    new TextDecoder().decode(Uint8Array.from(atob(p.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))));
  if (header.alg !== 'EdDSA' || payload.iss !== issuerDid || payload.vc?.type?.[1] !== 'MemberCredential') {
    throw new Error('Unerwarteter Inhalt – nicht unterschrieben.');
  }
  return `${signingInput}.${b64uBytes(await ed.signAsync(new TextEncoder().encode(signingInput), secretSeed))}`;
}
