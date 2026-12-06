import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  buildShopLinkRedirect,
  parseEngineLinkApi,
  parseIlfReturnUrl,
  resolveShopLink,
} from '../server/lib/mintlyShopLink.js';

test('parseEngineLinkApi accepts ILF shop link API URL', () => {
  process.env.ORANGE_ILF_ENGINE_ORIGINS = 'https://game.example';
  const { linkId, engineOrigin } = parseEngineLinkApi(
    'https://game.example/api/shop/orange-bar/link/abc123',
  );
  assert.equal(linkId, 'abc123');
  assert.equal(engineOrigin, 'https://game.example');
});

test('parseIlfReturnUrl requires same origin as engine', () => {
  process.env.ORANGE_ILF_ENGINE_ORIGINS = 'https://game.example';
  const url = parseIlfReturnUrl(
    'https://game.example/delegation/egg-cave?ilf_ob_link=x',
    'https://game.example',
  );
  assert.equal(url.pathname, '/delegation/egg-cave');
});

test('resolveShopLink accepts Mintly api base ending in /api', () => {
  delete process.env.ORANGE_ILF_ENGINE_ORIGINS;
  process.env.ORANGE_TRUSTED_APPS =
    'https://bridge.example,https://wallet.example';
  const link = resolveShopLink(
    'https://bridge.example/api',
    'https://bridge.example/callback',
  );
  assert.equal(link.kind, 'mintly');
  assert.equal(link.apiBase, 'https://bridge.example/api');
});

test('buildShopLinkRedirect matches external.js HMAC (lower-case address)', () => {
  const address = '0x' + 'Ab'.repeat(32);
  const nonce = 'nonce-xyz';
  const exp = 1_700_000_000;
  const secret = 'test-secret';
  const out = buildShopLinkRedirect(
    'https://game.example/callback',
    address,
    nonce,
    exp,
    secret,
  );
  const u = new URL(out);
  assert.equal(u.searchParams.get('ob_login'), '1');
  const expected = createHmac('sha256', secret)
    .update(`${address.toLowerCase()}:${nonce}:${exp}`)
    .digest('hex');
  assert.equal(u.searchParams.get('ob_attest'), expected);
});