// Referenz-Prüfung des Orange-Bar-App-Logins für App-Backends (Node ≥ 18, ohne Abhängigkeiten).
// In die eigene App kopieren. Ablauf und Hintergrund: docs/EXTERNAL_APP_LOGIN.md.
// Parameter aus Query oder Fragment: orangeBarParamsFromUrl(href).
//
//   const r = verifyOrangeBarLogin(req.query, {
//     appOrigin: 'https://mintlylab.com',                // eigene Origin = erwartete Audience
//     secretV2: process.env.ORANGE_BAR_LOGIN_SECRET_V2,  // eigenes Secret (pro App verschieden)
//     secretV1: process.env.ORANGE_BAR_LOGIN_SECRET,     // gemeinsames Secret, NUR in der Übergangszeit
//   });
//   if (!r.ok) → 401 mit r.error
//   Danach SELBST prüfen: r.nonce wurde von dieser App für r.address ausgestellt,
//   ist noch nicht verbraucht und gehört zu dieser Login-Sitzung → dann verbrauchen.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const APP_LOGIN_V2_PREFIX = 'orange-bar-app-login-v2';

/**
 * ob_*-Parameter aus einer vollständigen URL – aus der Query UND dem Fragment (#…).
 * Fragment-Modus (ORANGE_APP_LOGIN_FRAGMENT): Das Frontend liest location.hash und
 * schickt die Werte per POST ans Backend, da der Browser das Fragment nie mitsendet.
 */
export function orangeBarParamsFromUrl(href) {
  const url = new URL(href);
  const out = {};
  const take = (sp) => { for (const [k, v] of sp) if (k.startsWith('ob_')) out[k] = v; };
  take(url.searchParams);
  take(new URLSearchParams(url.hash.slice(1)));
  return out;
}

function hmacHex(secret, payload) {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * @param {Record<string,string>} params  Query-Parameter der Rückkehr-URL (ob_*)
 * @param {{ appOrigin: string, secretV2?: string, secretV1?: string, nowSec?: number }} opts
 * @returns {{ ok: true, version: 1|2, address: string, nonce: string } | { ok: false, error: string }}
 */
export function verifyOrangeBarLogin(params, { appOrigin, secretV2, secretV1, nowSec = Math.floor(Date.now() / 1000) }) {
  const address = String(params.ob_address || '').toLowerCase();
  const nonce = String(params.ob_nonce || '');
  const exp = String(params.ob_exp || '');
  const attest = String(params.ob_attest || '').toLowerCase();
  const version = String(params.ob_attest_v || '1');

  if (params.ob_login !== '1') return { ok: false, error: 'kein Orange-Bar-Login' };
  if (!/^0x[0-9a-f]{64}$/.test(address)) return { ok: false, error: 'ungültige Adresse' };
  if (!nonce) return { ok: false, error: 'nonce fehlt' };
  if (!/^\d+$/.test(exp) || Number(exp) < nowSec) return { ok: false, error: 'abgelaufen' };
  if (!/^[0-9a-f]{64}$/.test(attest)) return { ok: false, error: 'attest fehlt/ungültig' };

  if (version === '2') {
    if (!secretV2) return { ok: false, error: 'v2 nicht konfiguriert' };
    const expectedAud = new URL(appOrigin).origin;
    if (params.ob_aud !== expectedAud) return { ok: false, error: 'falsche Audience' };
    const payload = [APP_LOGIN_V2_PREFIX, expectedAud, address, nonce, exp].join('\n');
    if (!safeEqualHex(hmacHex(secretV2, payload), attest)) return { ok: false, error: 'Signatur ungültig' };
    return { ok: true, version: 2, address, nonce };
  }
  if (version === '1') {
    // Übergang: nur solange die Wallet diese App noch nicht auf v2 umgestellt hat.
    if (!secretV1) return { ok: false, error: 'v1 nicht mehr akzeptiert' };
    const payload = `${address}:${nonce}:${exp}`;
    if (!safeEqualHex(hmacHex(secretV1, payload), attest)) return { ok: false, error: 'Signatur ungültig' };
    return { ok: true, version: 1, address, nonce };
  }
  return { ok: false, error: 'unbekannte Version' };
}
