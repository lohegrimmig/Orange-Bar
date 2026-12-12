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

/**
 * Legacy-Attestation (v1): HMAC über `<adresse lower case>:<nonce>:<exp>` mit dem
 * gemeinsamen Secret. Enthält keine Ziel-App – nur noch für die Übergangszeit.
 */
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

// ---------------------------------------------------------------------------
// App-Login v2: ein eigenes Secret pro App + Ziel-App (Audience) im HMAC.
//
// Mit EINEM gemeinsamen Secret kann jede App, die es kennt, gültige Logins für
// jede Adresse bei allen anderen Apps erzeugen (die Nonce holt sie sich über deren
// öffentlichen Challenge-Endpunkt). v2 trennt das: ORANGE_APP_LOGIN_SECRETS ordnet
// jeder App-Origin ein eigenes Secret zu, und die Origin steht mit im HMAC.
//
//   ORANGE_APP_LOGIN_SECRETS=https://mintlylab.com=<secret>,https://bridge.example=<secret>
//
// Payload v2 (Zeilen mit \n getrennt):
//   orange-bar-app-login-v2
//   <audience = Origin der Rückkehr-URL>
//   <adresse lower case>
//   <nonce>
//   <exp unix>
// Redirect-Parameter zusätzlich: ob_attest_v=2, ob_aud=<audience>.
// Apps ohne eigenen Eintrag bekommen weiter v1 mit dem gemeinsamen Secret, bis
// ORANGE_APP_LOGIN_LEGACY=0 gesetzt ist. Siehe docs/EXTERNAL_APP_LOGIN.md.
// ---------------------------------------------------------------------------

export const APP_LOGIN_V2_PREFIX = 'orange-bar-app-login-v2';

function normalizeOrigin(value) {
  try {
    const u = new URL(String(value).trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

function assertUsableSecret(secret, label) {
  const master = (process.env.ORANGE_MASTER_KEY || '').trim();
  if (master && secret.toLowerCase() === master.toLowerCase()) {
    throw new Error(`${label} darf nicht gleich ORANGE_MASTER_KEY sein.`);
  }
  if (secret.length < 32) {
    throw new Error(`${label} ist zu kurz (mindestens 32 Zeichen).`);
  }
}

/**
 * Liest ORANGE_APP_LOGIN_SECRETS ("origin=secret,origin=secret") und prüft:
 * gültige Origins, keine Duplikate, jedes Secret ≥ 32 Zeichen, ≠ Master-Key,
 * paarweise verschieden und verschieden vom gemeinsamen Legacy-Secret.
 * @returns {Map<string, string>} Origin → Secret
 */
export function appLoginSecretsFromEnv() {
  const raw = (process.env.ORANGE_APP_LOGIN_SECRETS || '').trim();
  const map = new Map();
  if (!raw) return map;
  for (const entry of raw.split(',').map((e) => e.trim()).filter(Boolean)) {
    // Origins enthalten nie "=", Secrets (z. B. base64) schon → am ERSTEN "=" trennen.
    const m = entry.match(/^(https?:\/\/[^=\s]+)=(.+)$/);
    if (!m) throw new Error(`ORANGE_APP_LOGIN_SECRETS: Eintrag "${entry.slice(0, 40)}…" hat nicht das Format origin=secret.`);
    const origin = normalizeOrigin(m[1]);
    if (!origin || origin !== m[1].replace(/\/+$/, '')) {
      throw new Error(`ORANGE_APP_LOGIN_SECRETS: "${m[1]}" ist keine reine Origin (https://host[:port]).`);
    }
    if (map.has(origin)) throw new Error(`ORANGE_APP_LOGIN_SECRETS: ${origin} ist doppelt eingetragen.`);
    const secret = m[2].trim();
    assertUsableSecret(secret, `Login-Secret für ${origin}`);
    map.set(origin, secret);
  }
  const seen = new Set();
  const legacy = (process.env.ORANGE_MINTLY_LOGIN_SECRET || process.env.ORANGE_ILF_LOGIN_SECRET || '').trim();
  for (const [origin, secret] of map) {
    if (seen.has(secret)) throw new Error(`ORANGE_APP_LOGIN_SECRETS: ${origin} nutzt dasselbe Secret wie eine andere App.`);
    if (legacy && secret === legacy) {
      throw new Error(`ORANGE_APP_LOGIN_SECRETS: ${origin} nutzt das gemeinsame Legacy-Secret – pro App ein neues erzeugen.`);
    }
    seen.add(secret);
  }
  return map;
}

/** Legacy (v1) mit gemeinsamem Secret erlaubt? Standard: ja, bis ORANGE_APP_LOGIN_LEGACY=0. */
export function legacyAppLoginAllowed() {
  return (process.env.ORANGE_APP_LOGIN_LEGACY || '1').trim() !== '0';
}

/**
 * Wählt Verfahren und Secret für eine Ziel-App.
 * @returns {{ version: 2, secret: string, audience: string } | { version: 1, secret: string, audience: string }}
 */
export function resolveAppLoginSecret(audienceOrigin) {
  const audience = normalizeOrigin(audienceOrigin);
  if (!audience) throw new Error('Ungültige Ziel-App für den Login.');
  const perApp = appLoginSecretsFromEnv().get(audience);
  if (perApp) return { version: 2, secret: perApp, audience };
  if (!legacyAppLoginAllowed()) {
    throw new Error(`Für ${audience} ist kein eigenes Login-Secret konfiguriert (ORANGE_APP_LOGIN_SECRETS).`);
  }
  return { version: 1, secret: mintlyLoginSecretFromEnv(), audience };
}

/** HMAC-Payload v2 – Apps müssen exakt diesen String nachbauen. */
export function appLoginPayloadV2({ audience, address, nonce, exp }) {
  return [APP_LOGIN_V2_PREFIX, audience, String(address).toLowerCase(), String(nonce), String(exp)].join('\n');
}

/**
 * Erzeugt die Login-Attestation für eine Ziel-App (v2 mit eigenem Secret, sonst v1).
 * @returns {{ attest: string, exp: string, version: 1|2, audience: string }}
 */
export function appLoginAttestation({ audienceOrigin, address, nonce, exp }) {
  const { version, secret, audience } = resolveAppLoginSecret(audienceOrigin);
  const payload = version === 2
    ? appLoginPayloadV2({ audience, address, nonce, exp })
    : `${String(address).toLowerCase()}:${nonce}:${exp}`;
  const attest = createHmac('sha256', secret).update(payload).digest('hex');
  return { attest, exp: String(exp), version, audience };
}

/**
 * Apps, die die Login-Parameter im Fragment (#…) statt in der Query (?…) bekommen.
 * Das Fragment schickt der Browser nie an den Server der App – die Attestation landet
 * so weder in Server-/Proxy-Logs noch im Referer. Opt-in pro App, weil die App es
 * lesen können muss (docs/EXTERNAL_APP_LOGIN.md, Abschnitt 4b).
 */
export function appLoginFragmentOrigins() {
  return new Set(String(process.env.ORANGE_APP_LOGIN_FRAGMENT || '')
    .split(',').map((o) => normalizeOrigin(o.trim())).filter(Boolean));
}

/** Hängt Login-Parameter an die Rückkehr-URL – als Query oder (opt-in) als Fragment. */
export function setLoginParams(url, params) {
  const entries = Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]);
  if (appLoginFragmentOrigins().has(url.origin)) {
    const frag = new URLSearchParams(entries).toString();
    url.hash = url.hash && url.hash !== '#' ? `${url.hash.slice(1)}&${frag}` : frag;
  } else {
    for (const [k, v] of entries) url.searchParams.set(k, v);
  }
  return url;
}

/** Redirect zur App mit Attestation; Audience = Origin der Rückkehr-URL. */
export function buildAppLoginRedirect(returnUrl, { address, nonce, exp, extra = {} }) {
  const url = new URL(returnUrl);
  const { attest, version, audience } = appLoginAttestation({
    audienceOrigin: url.origin, address, nonce, exp,
  });
  setLoginParams(url, {
    ob_login: '1',
    ob_address: address,
    ob_nonce: nonce,
    ob_attest: attest,
    ob_exp: String(exp),
    ...(version === 2 ? { ob_attest_v: '2', ob_aud: audience } : {}),
    ...extra,
  });
  return url.toString();
}

/** Für den Start-Log: welche vertrauten Apps nutzen noch das gemeinsame Secret? */
export function appLoginStatus(trustedOrigins = []) {
  const perApp = appLoginSecretsFromEnv();
  const origins = [...new Set(trustedOrigins.map(normalizeOrigin).filter(Boolean))];
  return {
    perApp: origins.filter((o) => perApp.has(o)),
    legacy: origins.filter((o) => !perApp.has(o)),
    legacyAllowed: legacyAppLoginAllowed(),
  };
}

export async function fetchMintlyWalletChallenge(apiBase, address) {
  const base = String(apiBase).replace(/\/+$/, '');
  const challengeRes = await fetch(`${base}/auth/wallet/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
    signal: AbortSignal.timeout(10_000), // hängende App-API blockiert sonst den Login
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