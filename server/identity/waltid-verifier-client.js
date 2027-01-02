// walt.id Verifier2 — HTTP-Helfer (Management + Wallet-Proxy, keine Nutzer-Schlüssel).
import { config } from '../config.js';

export function isWaltidVerifierConfigured() {
  return !!config.waltidVerifierBaseUrl;
}

export function waltidVerifierOrigin() {
  if (!config.waltidVerifierBaseUrl) return null;
  return new URL(config.waltidVerifierBaseUrl).origin;
}

export function assertWaltidVerifierAllowed(urlString) {
  const allowed = waltidVerifierOrigin();
  if (!allowed) throw new Error('walt.id Verifier ist nicht konfiguriert (ORANGE_WALTID_VERIFIER_URL).');
  let u;
  try {
    u = new URL(String(urlString || ''));
  } catch {
    throw new Error('Ungültige Verifier-URL.');
  }
  const base = new URL(allowed);
  const normPort = (url) => url.port || (url.protocol === 'https:' ? '443' : '80');
  if (u.protocol !== base.protocol || u.hostname !== base.hostname || normPort(u) !== normPort(base)) {
    throw new Error('URL passt nicht zur konfigurierten walt.id-Verifier-Instanz.');
  }
}

export async function verifierFetch(pathOrUrl, { method = 'GET', body, headers = {}, formBody } = {}) {
  if (!isWaltidVerifierConfigured()) throw new Error('walt.id Verifier nicht konfiguriert.');
  const base = config.waltidVerifierBaseUrl.replace(/\/+$/, '');
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  assertWaltidVerifierAllowed(url);
  const res = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json, text/plain, */*',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(formBody ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...headers,
    },
    body: formBody || (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let data;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  } else {
    data = text;
  }
  if (!res.ok) {
    const desc = typeof data === 'object'
      ? (data.error_description || data.error || data.message || text.slice(0, 200))
      : text.slice(0, 200);
    throw new Error(`walt.id Verifier (${res.status}): ${desc}`);
  }
  return data;
}

/** Dev/Test: Verifier2-Session mit DCQL (jwt_vc_json). */
export async function createVerificationSession({
  credentialTypes = [],
  format = 'jwt_vc_json',
} = {}) {
  const credentials = (credentialTypes.length ? credentialTypes : ['any']).map((t, i) => ({
    id: `cred${i + 1}`,
    format,
    ...(t !== 'any' && format === 'jwt_vc_json'
      ? { meta: { type_values: [[t, 'VerifiableCredential']] } }
      : {}),
  }));
  return verifierFetch('/verification-session/create', {
    method: 'POST',
    body: {
      core_flow: { session_usage: 'single_success', reattemptable: true },
      dcqlQuery: {
        credentials,
        credential_sets: [{ options: [credentials.map((c) => c.id)] }],
      },
    },
  });
}

export function sessionIdFromRequestUri(requestUri) {
  const m = String(requestUri || '').match(/\/verification-session\/([^/?#]+)\//i);
  return m ? m[1] : null;
}

// Exakte Werte: Teilwort-Suche hielte „UNSUCCESSFUL“ oder „invalid“ für Erfolg.
const SUCCESS_STATUS = new Set(['successful', 'success', 'succeeded', 'verified', 'valid', 'accepted']);

/** Verifier2-Session: erfolgreiche Präsentation. Ein gemeldeter Status entscheidet immer. */
export function verifierSessionSucceeded(session) {
  if (!session || typeof session !== 'object') return false;
  const st = String(session.status || session.state || '').toLowerCase();
  if (st) return SUCCESS_STATUS.has(st);
  if (session.presentationResult?.success === true) return true;
  const policies = session.policy_results || session.policyResults;
  if (Array.isArray(policies) && policies.length) {
    return policies.every((p) => p?.success === true || p?.valid === true || p?.result === 'success');
  }
  return false;
}