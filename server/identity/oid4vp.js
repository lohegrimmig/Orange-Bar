// OpenID4VP 1.0 (walt.id Verifier2) — Request parsen, DCQL-Matching, Response senden.
import {
  assertWaltidVerifierAllowed, verifierFetch, sessionIdFromRequestUri, waltidVerifierOrigin,
} from './waltid-verifier-client.js';

const VP_PREFIX = 'openid4vp://';

function b64uJson(s) {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

function parseJwtPayload(jwt) {
  const parts = String(jwt || '').split('.');
  if (parts.length < 2) throw new Error('Kein JWT.');
  return b64uJson(parts[1]);
}

/** Wallet-Eingabe: openid4vp://, https-URL oder JSON Authorization Request. */
export function parsePresentationRequestInput(raw) {
  const s = String(raw || '').trim();
  if (!s) throw new Error('Keine Präsentationsanfrage angegeben.');
  if (s.startsWith('{')) return { params: JSON.parse(s) };
  let url;
  if (s.startsWith(VP_PREFIX)) {
    const tail = s.slice(VP_PREFIX.length).replace(/^\/+/, '');
    const q = tail.startsWith('?') ? tail : `?${tail}`;
    url = new URL(`https://wallet.ob${q}`);
  } else {
    try { url = new URL(s); } catch {
      throw new Error('Erwartet: openid4vp://, https-URL oder JSON.');
    }
  }
  const params = Object.fromEntries(url.searchParams.entries());
  if (!params.client_id && !params.request_uri && !params.request) {
    throw new Error('URL ohne client_id / request_uri / request.');
  }
  return { params, bootstrapUrl: s.startsWith('http') ? s : null };
}

export async function fetchAuthorizationRequest({ params, bootstrapUrl }) {
  if (params.request) {
    const payload = typeof params.request === 'string' && params.request.includes('.')
      ? parseJwtPayload(params.request)
      : params.request;
    return { authorizationRequest: payload, requestJwt: typeof params.request === 'string' ? params.request : null };
  }
  const requestUri = params.request_uri;
  if (!requestUri) throw new Error('request_uri fehlt.');
  assertWaltidVerifierAllowed(requestUri);
  const method = String(params.request_uri_method || 'get').toLowerCase();
  let body;
  if (method === 'post') {
    body = await verifierFetch(requestUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {},
    });
  } else {
    body = await verifierFetch(requestUri, { method: 'GET' });
  }
  if (typeof body === 'string' && body.includes('.')) {
    return { authorizationRequest: parseJwtPayload(body), requestJwt: body, requestUri };
  }
  if (body?.authorizationRequest) {
    return { authorizationRequest: body.authorizationRequest, requestUri };
  }
  if (typeof body === 'object' && body.nonce) {
    return { authorizationRequest: body, requestUri };
  }
  throw new Error('Authorization Request konnte nicht gelesen werden.');
}

export function dcqlFromAuthorizationRequest(ar) {
  return ar.dcql_query || ar.dcqlQuery || ar.credentials || null;
}

function vcTypesFromVaultRow(row) {
  return { id: row.id, type: row.type, format: row.format, demo: !!row.demo };
}

function jwtVcMatchesDcql(dcqlCred, vaultRow) {
  if (dcqlCred.format && dcqlCred.format !== 'jwt_vc_json') return false;
  if (!['oid4vci-jwt-vc', 'jwt-vc'].includes(vaultRow.format)) return false;
  const typeValues = dcqlCred.meta?.type_values;
  if (!typeValues?.length) return true;
  for (const chain of typeValues) {
    const types = Array.isArray(chain) ? chain : [chain];
    if (types.every((t) => t === 'VerifiableCredential' || t === vaultRow.type)) return true;
    if (types.includes(vaultRow.type)) return true;
  }
  return !typeValues;
}

/** Vault-Metadaten (ohne Klartext-JWT) gegen DCQL matchen. */
export function matchVaultToDcql(authorizationRequest, vaultRows) {
  const dcql = dcqlFromAuthorizationRequest(authorizationRequest);
  const creds = dcql?.credentials || (Array.isArray(dcql) ? dcql : []);
  if (!creds.length) {
    return vaultRows.map((r) => ({ dcqlId: 'default', ...vcTypesFromVaultRow(r) }));
  }
  const matches = [];
  for (const q of creds) {
    for (const row of vaultRows) {
      const meta = vcTypesFromVaultRow(row);
      if (jwtVcMatchesDcql(q, row)) {
        matches.push({ dcqlId: q.id || 'cred1', ...meta });
      }
    }
  }
  return matches;
}

export function presentationSubmissionTarget(authorizationRequest, requestUri) {
  let responseUri = authorizationRequest.response_uri;
  const sessionId = sessionIdFromRequestUri(requestUri)
    || sessionIdFromRequestUri(authorizationRequest.request_uri);
  if (!responseUri && sessionId && waltidVerifierOrigin()) {
    responseUri = `${waltidVerifierOrigin()}/verification-session/${sessionId}/response`;
  }
  if (!responseUri) throw new Error('response_uri nicht ermittelbar.');
  assertWaltidVerifierAllowed(responseUri);
  return {
    responseUri,
    state: authorizationRequest.state,
    nonce: authorizationRequest.nonce,
    clientId: authorizationRequest.client_id,
    sessionId,
  };
}

/** vp_token für DCQL (Map credential id → JWT-VP-Array). */
export function buildVpTokenObject(dcqlMatchId, vpJwt) {
  return { [dcqlMatchId || 'cred1']: [vpJwt] };
}

export async function submitDirectPost({ responseUri, vpToken, state }) {
  const vpStr = typeof vpToken === 'string' ? vpToken : JSON.stringify(vpToken);
  const form = new URLSearchParams({ vp_token: vpStr });
  if (state) form.set('state', state);
  return verifierFetch(responseUri, {
    method: 'POST',
    formBody: form.toString(),
  });
}

export async function getVerificationSessionInfo(sessionId) {
  return verifierFetch(`/verification-session/${sessionId}/info`, { method: 'GET' });
}