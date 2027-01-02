// walt.id Issuer2 — HTTP-Helfer (keine Nutzer-Schlüssel).
import { config } from '../config.js';

export function isWaltidIssuerConfigured() {
  return !!config.waltidIssuerBaseUrl;
}

/** Origin von ORANGE_WALTID_ISSUER_URL (z. B. http://127.0.0.1:7005). */
export function waltidIssuerOrigin() {
  if (!config.waltidIssuerBaseUrl) return null;
  return new URL(config.waltidIssuerBaseUrl).origin;
}

export function assertWaltidIssuerAllowed(credentialIssuerUrl) {
  const allowed = waltidIssuerOrigin();
  if (!allowed) throw new Error('walt.id Issuer ist nicht konfiguriert (ORANGE_WALTID_ISSUER_URL).');
  let u;
  try {
    u = new URL(String(credentialIssuerUrl || ''));
  } catch {
    throw new Error('Ungültige credential_issuer-URL im Angebot.');
  }
  const base = new URL(allowed);
  const normPort = (url) => url.port || (url.protocol === 'https:' ? '443' : '80');
  if (u.protocol !== base.protocol || u.hostname !== base.hostname || normPort(u) !== normPort(base)) {
    throw new Error('Aussteller-URL passt nicht zur konfigurierten walt.id-Instanz.');
  }
}

export async function waltidFetch(pathOrUrl, { method = 'GET', body, headers = {} } = {}) {
  if (!isWaltidIssuerConfigured()) throw new Error('walt.id Issuer nicht konfiguriert.');
  const base = config.waltidIssuerBaseUrl.replace(/\/+$/, '');
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  assertWaltidIssuerAllowed(url);
  const res = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    const desc = data.error_description || data.error || data.message || text.slice(0, 200);
    throw new Error(`walt.id (${res.status}): ${desc}`);
  }
  return data;
}

/** Management API: Credential-Offer anlegen (nur Dev/Test). */
export async function createPreAuthorizedOffer({ profileId, subjectDid, credentialSubject = {} }) {
  const payload = {
    profileId,
    authMethod: 'PRE_AUTHORIZED',
    runtimeOverrides: {
      credentialData: {
        credentialSubject: {
          ...(subjectDid ? { id: subjectDid } : {}),
          ...credentialSubject,
        },
      },
    },
  };
  return waltidFetch('/issuer2/credential-offers', { method: 'POST', body: payload });
}