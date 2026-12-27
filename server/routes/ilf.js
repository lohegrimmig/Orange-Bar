// ILF-Wallet-Fork: server/routes/ilf.js (shop-link + market).
// Deploy zusammen mit server/lib/mintlyShopLink.js aus Orange-Bar main.
import { Router } from 'express';
import { requireAuth } from '../session.js';
import { config } from '../config.js';
import { getAddress } from '../wallet.js';
import { marketPayload } from '../ilf-marketplace.js';
import {
  resolveShopLink,
  buildAppLoginRedirect,
  fetchMintlyWalletChallenge,
  parseIlfReturnUrl,
} from '../lib/mintlyShopLink.js';

export const ilfRouter = Router();

ilfRouter.post('/shop-link/complete', requireAuth, async (req, res) => {
  try {
    const { api, return: returnUrl } = req.body || {};
    if (!api || !returnUrl) {
      return res.status(400).json({ error: 'api und return sind erforderlich.' });
    }

    const link = resolveShopLink(api, returnUrl);
    // Die Freigabeliste ist Pflicht: Ohne sie könnte eine fremde Seite eine
    // Bestätigung holen und bei einer echten App einlösen.
    const target = new URL(link.returnHref).origin;
    if (!config.trustedAppOrigins.includes(target) || new URL(api).origin !== target) {
      return res.status(400).json({ error: 'App-Origin nicht freigegeben.' });
    }
    const address = getAddress(req.user.id);
    if (!address) {
      return res.status(409).json({ error: 'Keine Wallet-Adresse vorhanden.' });
    }

    let nonce;
    if (link.kind === 'mintly') {
      nonce = await fetchMintlyWalletChallenge(link.apiBase, address);
    } else {
      const challengeUrl = `${link.engineOrigin}/api/shop/orange-bar/link/${encodeURIComponent(link.linkId)}/auth/wallet/challenge`;
      const challengeRes = await fetch(challengeUrl, {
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
            : challengeBody.error || `Engine (${challengeRes.status})`;
        return res.status(502).json({ error: detail });
      }
      nonce = challengeBody.nonce;
    }

    const exp = Math.floor(Date.now() / 1000) + 120;
    // v2 (eigenes Secret pro App + Audience) sobald für die Ziel-App in
    // ORANGE_APP_LOGIN_SECRETS eingetragen, sonst übergangsweise v1.
    const redirect = buildAppLoginRedirect(link.returnHref, { address, nonce, exp });
    res.json({ redirect, address });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Verknüpfung fehlgeschlagen.' });
  }
});

ilfRouter.post('/market/payload', requireAuth, async (req, res) => {
  try {
    const payload = await marketPayload(req.body?.engine, req.body?.stage, getAddress(req.user.id));
    parseIlfReturnUrl(req.body?.return, new URL(req.body.engine).origin);
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});