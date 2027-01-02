// OpenID4VCI 1.0 — Offer parsen, Metadaten, Token, Nonce, Credential (Server-Proxy).
import {
  assertWaltidIssuerAllowed, waltidFetch, waltidIssuerOrigin,
} from './waltid-client.js';

const OFFER_SCHEME = /^openid-credential-offer:/i;

/** credential_offer: laut OID4VCI URL-kodiertes JSON; Base64url (Orange-Bar 1.8.0) bleibt lesbar. */
function decodeEmbeddedOffer(value) {
  const v = value.trim();
  try {
    return JSON.parse(v.startsWith('{') ? v : Buffer.from(v, 'base64url').toString('utf8'));
  } catch {
    throw new Error('credential_offer ist kein gültiges JSON.');
  }
}

/**
 * Offer-Eingabe (URI, URL oder JSON) lesen, ohne Netzwerk.
 * @returns {{offer: object}|{byReference: string}}
 */
export function parseCredentialOfferInputSync(raw) {
  const s = String(raw || '').trim();
  if (!s) throw new Error('Kein Credential-Angebot angegeben.');
  if (s.startsWith('{')) return { offer: decodeEmbeddedOffer(s) };
  let url;
  try { url = new URL(s); } catch {
    throw new Error('Unbekanntes Angebotsformat (erwartet: openid-credential-offer://, https-URL oder JSON).');
  }
  const embedded = url.searchParams.get('credential_offer');
  const reference = url.searchParams.get('credential_offer_uri');
  if (embedded && reference) throw new Error('Angebot enthält credential_offer und credential_offer_uri – nur eines ist erlaubt.');
  if (embedded) return { offer: decodeEmbeddedOffer(embedded) };
  if (reference) return { byReference: reference };
  // Direkt eingefügte Referenz-URL des Issuers (…/credential-offer?id=…).
  if (!OFFER_SCHEME.test(s) && url.searchParams.get('id') && /credential-offer/i.test(url.pathname)) {
    return { byReference: s };
  }
  throw new Error('Angebot ohne credential_offer oder credential_offer_uri.');
}

/** Eingebettetes Angebot → Objekt; Referenzen brauchen resolveCredentialOffer(). */
export function parseCredentialOfferInput(raw) {
  const { offer } = parseCredentialOfferInputSync(raw);
  if (!offer) throw new Error('Angebot ist nur per Referenz angegeben.');
  return offer;
}

async function fetchOfferByReference(offerUrl) {
  assertWaltidIssuerAllowed(offerUrl);
  const res = await fetch(offerUrl, { headers: { Accept: 'application/json' }, redirect: 'error' });
  const text = await res.text();
  if (!res.ok) throw new Error(`Credential-Offer-Abruf fehlgeschlagen (${res.status}).`);
  return JSON.parse(text);
}

export async function resolveCredentialOffer(raw) {
  const parsed = parseCredentialOfferInputSync(raw);
  const offer = parsed.offer ?? await fetchOfferByReference(parsed.byReference);
  if (!offer?.credential_issuer) throw new Error('Angebot ohne credential_issuer.');
  assertWaltidIssuerAllowed(offer.credential_issuer);
  return offer;
}

function credentialIssuerOrigin(credentialIssuer) {
  const u = new URL(credentialIssuer);
  return u.origin;
}

export async function fetchCredentialIssuerMetadata(credentialIssuer) {
  assertWaltidIssuerAllowed(credentialIssuer);
  const origin = credentialIssuerOrigin(credentialIssuer);
  return waltidFetch(`${origin}/.well-known/openid-credential-issuer/openid4vci`);
}

export function preAuthorizedGrant(offer) {
  const g = offer.grants?.['urn:ietf:params:oauth:grant-type:pre-authorized_code'];
  if (!g?.['pre-authorized_code']) throw new Error('Angebot enthält keinen Pre-Authorized-Code.');
  return {
    code: g['pre-authorized_code'],
    // OID4VCI 1.0: schon ein (auch leeres) tx_code-Objekt verlangt den Code; user_pin_required = ältere Drafts.
    txCodeRequired: !!g.tx_code || g.user_pin_required === true,
  };
}

export async function exchangePreAuthorizedToken({ credentialIssuer, code, txCode }) {
  assertWaltidIssuerAllowed(credentialIssuer);
  const origin = credentialIssuerOrigin(credentialIssuer);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:pre-authorized_code',
    'pre-authorized_code': code,
  });
  if (txCode) body.set('tx_code', txCode);
  const res = await fetch(`${origin}/openid4vci/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.error || `Token-Austausch fehlgeschlagen (${res.status}).`);
  }
  return data;
}

export async function requestIssuerNonce(credentialIssuer, accessToken) {
  assertWaltidIssuerAllowed(credentialIssuer);
  const origin = credentialIssuerOrigin(credentialIssuer);
  const res = await fetch(`${origin}/openid4vci/nonce`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.error || `Nonce-Anfrage fehlgeschlagen (${res.status}).`);
  }
  return data.c_nonce ?? data.nonce ?? data;
}

export async function requestCredential({
  credentialIssuer,
  accessToken,
  configurationId,
  proofJwt,
  credentialIdentifier,
}) {
  assertWaltidIssuerAllowed(credentialIssuer);
  const origin = credentialIssuerOrigin(credentialIssuer);
  const body = {
    proof: { proof_type: 'jwt', jwt: proofJwt },
  };
  if (credentialIdentifier) body.credential_identifier = credentialIdentifier;
  else if (configurationId) body.credential_configuration_id = configurationId;
  else throw new Error('credential_configuration_id fehlt.');

  const res = await fetch(`${origin}/openid4vci/credential`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.error || `Credential-Ausgabe fehlgeschlagen (${res.status}).`);
  }
  return data;
}

/** JWT-Strings aus Issuer2-Credential-Response extrahieren. */
export function extractJwtCredentials(credentialResponse) {
  const out = [];
  const push = (v) => {
    if (typeof v === 'string' && v.split('.').length === 3) out.push(v);
  };
  if (credentialResponse.credential) push(credentialResponse.credential);
  if (Array.isArray(credentialResponse.credentials)) {
    for (const c of credentialResponse.credentials) {
      if (typeof c === 'string') push(c);
      else if (c?.credential) push(c.credential);
      else if (c?.jwt) push(c.jwt);
    }
  }
  if (!out.length) throw new Error('Keine JWT-Credentials in der Antwort (SD-JWT/mDoc in Welle 2b noch experimentell).');
  return out;
}

export function configurationIdsFromOffer(offer) {
  if (offer.credential_configuration_ids?.length) return offer.credential_configuration_ids;
  throw new Error('Angebot ohne credential_configuration_ids.');
}

export function issuerConfiguredOrigin() {
  return waltidIssuerOrigin();
}