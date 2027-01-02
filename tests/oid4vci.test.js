// OID4VCI Offer-Parsing (ohne Netzwerk).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { parseCredentialOfferInput } = await import('../server/identity/oid4vci.js');

test('parse: embedded openid-credential-offer URI', () => {
  const offer = {
    credential_issuer: 'http://127.0.0.1:7005/openid4vci',
    credential_configuration_ids: ['openBadgeCredential'],
    grants: {
      'urn:ietf:params:oauth:grant-type:pre-authorized_code': { 'pre-authorized_code': 'abc' },
    },
  };
  const b64 = Buffer.from(JSON.stringify(offer)).toString('base64url');
  const uri = `openid-credential-offer://?credential_offer=${b64}`;
  const parsed = parseCredentialOfferInput(uri);
  assert.equal(parsed.credential_issuer, offer.credential_issuer);
  assert.deepEqual(parsed.credential_configuration_ids, ['openBadgeCredential']);
});

test('parse: raw JSON', () => {
  const offer = {
    credential_issuer: 'http://localhost:7005/openid4vci',
    credential_configuration_ids: ['x'],
    grants: { 'urn:ietf:params:oauth:grant-type:pre-authorized_code': { 'pre-authorized_code': 'x' } },
  };
  const parsed = parseCredentialOfferInput(JSON.stringify(offer));
  assert.equal(parsed.credential_configuration_ids[0], 'x');
});