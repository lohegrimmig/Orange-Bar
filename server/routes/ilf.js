// ILF Life Forms: Shop-Wallet-Verknüpfung nach Passkey-Login (HMAC an Engine).
import { createHmac } from 'node:crypto';
import { Router } from 'express';
import { requireAuth } from '../session.js';
import { getAddress } from '../wallet.js';
import { marketPayload } from '../ilf-marketplace.js';

export const ilfRouter = Router();

const LINK_PATH = /^\/api\/shop\/orange-bar\/link\/([A-Za-z0-9_-]+)$/;

function loginSecret() {
  const raw =
    process.env.ORANGE_MINTLY_LOGIN_SECRET ||
    process.env.ORANGE_ILF_LOGIN_SECRET ||
    '';
  if (!raw.trim()) {
    throw new Error('ORANGE_MINTLY_LOGIN_SECRET ist nicht konfiguriert.');
  }
  return raw.trim();
}

function trustedEngineOrigins() {
  const raw = process.env.ORANGE_ILF_ENGINE_ORIGINS || process.env.ORANGE_TRUSTED_APPS || '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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
  const allowed = trustedEngineOrigins();
  if (allowed.length && !allowed.includes(parsed.origin)) {
    throw new Error('Diese Engine-Origin ist nicht freigegeben.');
  }
  return { linkId: match[1], engineOrigin: parsed.origin };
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
  const allowed = trustedEngineOrigins();
  if (allowed.length && !allowed.includes(parsed.origin)) {
    throw new Error('Diese Rückkehr-Origin ist nicht freigegeben.');
  }
  return parsed;
}

export function buildShopLinkRedirect(returnUrl, address, nonce, exp, secret) {
  const attest = createHmac('sha256', secret)
    .update(`${address}:${nonce}:${exp}`)
    .digest('hex');
  const url = new URL(returnUrl);
  url.searchParams.set('ob_login', '1');
  url.searchParams.set('ob_address', address);
  url.searchParams.set('ob_nonce', nonce);
  url.searchParams.set('ob_attest', attest);
  url.searchParams.set('ob_exp', String(exp));
  return url.toString();
}

ilfRouter.post('/shop-link/complete', requireAuth, async (req, res) => {
  try {
    const { api, return: returnUrl } = req.body || {};
    if (!api || !returnUrl) {
      return res.status(400).json({ error: 'api und return sind erforderlich.' });
    }
    const { linkId, engineOrigin } = parseEngineLinkApi(api);
    parseIlfReturnUrl(returnUrl, engineOrigin);

    const address = getAddress(req.user.id);
    if (!address) {
      return res.status(409).json({ error: 'Keine Wallet-Adresse vorhanden.' });
    }

    const challengeUrl = `${engineOrigin}/api/shop/orange-bar/link/${encodeURIComponent(linkId)}/auth/wallet/challenge`;
    const challengeRes = await fetch(challengeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
    });
    const challengeBody = await challengeRes.json().catch(() => ({}));
    if (!challengeRes.ok || typeof challengeBody.nonce !== 'string') {
      const detail =
        typeof challengeBody.detail === 'string'
          ? challengeBody.detail
          : challengeBody.error || `Engine (${challengeRes.status})`;
      return res.status(502).json({ error: detail });
    }

    const exp = Math.floor(Date.now() / 1000) + 120;
    const secret = loginSecret();
    const redirect = buildShopLinkRedirect(returnUrl, address, challengeBody.nonce, exp, secret);
    res.json({ redirect, address });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Verknüpfung fehlgeschlagen.' });
  }
});

// Payload is obtained server-side from a trusted engine, bound to the signed-in wallet.
ilfRouter.post('/market/payload', requireAuth, async (req, res) => {
  try {
    const payload = await marketPayload(req.body?.engine, req.body?.stage, getAddress(req.user.id));
    parseIlfReturnUrl(req.body?.return, new URL(req.body.engine).origin);
    res.json(payload);
  } catch (err) { res.status(400).json({ error: err.message }); }
});
