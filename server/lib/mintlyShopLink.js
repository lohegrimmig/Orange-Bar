// Gemeinsame Logik: ILF-Shop-Link + Mintly/Bridge-Apps (?api=https://host/api).
// ILF-Forks: in server/routes/ilf.js einbinden (siehe contrib/ilf-mintly-bridge/).
import { createHmac } from 'node:crypto';

const LINK_PATH = /^\/api\/shop\/orange-bar\/link\/([A-Za-z0-9_-]+)$/;

export function trustedEngineOriginsFromEnv() {
  const raw = process.env.ORANGE_ILF_ENGINE_ORIGINS || process.env.ORANGE_TRUSTED_APPS || '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isTrustedAppOrigin(origin) {
  const allowed = trustedEngineOriginsFromEnv();
  return !allowed.length || allowed.includes(origin);
}

/** @returns {{ linkId: string, engineOrigin: string }} */
export function parseEngineLinkApi(apiUrl) {
  let parsed;
  try {
    parsed = new URL(String(apiUrl));
  } catch {
    throw new Error('Ungültige Engine-API-URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Engine-API muss http(s) sein.');
  }
  const match = parsed.pathname.match(LINK_PATH);
  if (!match) {
    throw new Error('Engine-API-Pfad ist ungültig.');
  }
  if (!isTrustedAppOrigin(parsed.origin)) {
    throw new Error('Diese Engine-Origin ist nicht freigegeben.');
  }
  return { linkId: match[1], engineOrigin: parsed.origin };
}

/** ILF Engine oder App mit ?api=https://host/api&return=… */
export function resolveShopLink(apiUrl, returnUrl) {
  let apiParsed;
  let returnParsed;
  try {
    apiParsed = new URL(String(apiUrl).trim());
    returnParsed = new URL(String(returnUrl).trim());
  } catch {
    throw new Error('Ungültige api/return URL.');
  }
  if (apiParsed.protocol !== 'https:' && apiParsed.protocol !== 'http:') {
    throw new Error('api muss http(s) sein.');
  }
  if (returnParsed.protocol !== 'https:' && returnParsed.protocol !== 'http:') {
    throw new Error('return muss http(s) sein.');
  }
  if (!isTrustedAppOrigin(apiParsed.origin) || !isTrustedAppOrigin(returnParsed.origin)) {
    throw new Error('App-Origin nicht freigegeben.');
  }

  const pathNorm = apiParsed.pathname.replace(/\/+$/, '') || '/';
  if (pathNorm === '/api' || pathNorm.endsWith('/api')) {
    const basePath = pathNorm.endsWith('/api') ? pathNorm : `${pathNorm}/api`.replace('//api', '/api');
    const apiBase = `${apiParsed.origin}${basePath}`;
    return { kind: 'mintly', apiBase, returnHref: returnParsed.href };
  }

  const { linkId, engineOrigin } = parseEngineLinkApi(apiUrl);
  parseIlfReturnUrl(returnUrl, engineOrigin);
  return { kind: 'ilf', linkId, engineOrigin, returnHref: returnParsed.href };
}

/** @returns {URL} */
export function parseIlfReturnUrl(returnUrl, engineOrigin) {
  let parsed;
  try {
    parsed = new URL(String(returnUrl));
  } catch {
    throw new Error('Ungültige Rückkehr-URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Rückkehr-URL muss http(s) sein.');
  }
  if (parsed.origin !== engineOrigin) {
    throw new Error('Rückkehr-URL muss zur Engine-Origin passen.');
  }
  if (!isTrustedAppOrigin(parsed.origin)) {
    throw new Error('Diese Rückkehr-Origin ist nicht freigegeben.');
  }
  return parsed;
}

/** Wie server/routes/external.js — Adresse lower case im HMAC-Payload. */
export function buildShopLinkRedirect(returnUrl, address, nonce, exp, secret) {
  const attest = createHmac('sha256', secret)
    .update(`${String(address).toLowerCase()}:${nonce}:${exp}`)
    .digest('hex');
  const url = new URL(returnUrl);
  url.searchParams.set('ob_login', '1');
  url.searchParams.set('ob_address', address);
  url.searchParams.set('ob_nonce', nonce);
  url.searchParams.set('ob_attest', attest);
  url.searchParams.set('ob_exp', String(exp));
  return url.toString();
}

export async function fetchMintlyWalletChallenge(apiBase, address) {
  const base = String(apiBase).replace(/\/+$/, '');
  const challengeRes = await fetch(`${base}/auth/wallet/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  const challengeBody = await challengeRes.json().catch(() => ({}));
  if (!challengeRes.ok || typeof challengeBody.nonce !== 'string') {
    const detail =
      typeof challengeBody.detail === 'string'
        ? challengeBody.detail
        : challengeBody.error || `App-API (${challengeRes.status})`;
    throw new Error(detail);
  }
  return challengeBody.nonce;
}

export function mintlyLoginSecretFromEnv() {
  const raw =
    process.env.ORANGE_MINTLY_LOGIN_SECRET ||
    process.env.ORANGE_ILF_LOGIN_SECRET ||
    '';
  const secret = raw.trim();
  if (!secret) {
    throw new Error('ORANGE_MINTLY_LOGIN_SECRET ist nicht konfiguriert.');
  }
  // Das Login-Secret wird mit einer fremden App geteilt. Es darf niemals der
  // Master-Key sein, der alle Wallet-/TOTP-Schlüssel dieses Servers verschlüsselt.
  const master = (process.env.ORANGE_MASTER_KEY || '').trim();
  if (master && secret.toLowerCase() === master.toLowerCase()) {
    throw new Error('ORANGE_MINTLY_LOGIN_SECRET darf nicht gleich ORANGE_MASTER_KEY sein.');
  }
  if (secret.length < 32) {
    throw new Error('ORANGE_MINTLY_LOGIN_SECRET ist zu kurz (mindestens 32 Zeichen).');
  }
  return secret;
}