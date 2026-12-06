// In ILF-Fork: server/routes/ilf.js — shop-link/complete ersetzen/mergen.
import {
  resolveShopLink,
  buildShopLinkRedirect,
  fetchMintlyWalletChallenge,
  mintlyLoginSecretFromEnv,
  parseIlfReturnUrl,
} from '../lib/mintlyShopLink.js';

// ilfRouter.post('/shop-link/complete', requireAuth, async (req, res) => {
//   ...
  const { api, return: returnUrl } = req.body || {};
  const link = resolveShopLink(api, returnUrl);
  const address = getAddress(req.user.id);
  let nonce;
  if (link.kind === 'mintly') {
    nonce = await fetchMintlyWalletChallenge(link.apiBase, address);
  } else {
    const challengeUrl = `${link.engineOrigin}/api/shop/orange-bar/link/${encodeURIComponent(link.linkId)}/auth/wallet/challenge`;
    // … bisheriger ILF fetch wie in eurem ilf.js
  }
  const exp = Math.floor(Date.now() / 1000) + 120;
  const redirect = buildShopLinkRedirect(link.returnHref, address, nonce, exp, mintlyLoginSecretFromEnv());
  res.json({ redirect, address });
// });