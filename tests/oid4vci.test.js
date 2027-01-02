// OID4VCI Offer-Parsing (ohne Netzwerk).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createServer } from 'node:http';

const { config } = await import('../server/config.js');
const {
  parseCredentialOfferInput, parseCredentialOfferInputSync, resolveCredentialOffer, preAuthorizedGrant,
} = await import('../server/identity/oid4vci.js');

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

const GRANT = 'urn:ietf:params:oauth:grant-type:pre-authorized_code';
const sample = { credential_issuer: 'http://127.0.0.1:7005/openid4vci', credential_configuration_ids: ['ä+b'] };

test('parse: credential_offer als URL-kodiertes JSON (OID4VCI-Standard)', () => {
  const q = `?credential_offer=${encodeURIComponent(JSON.stringify(sample))}`;
  assert.deepEqual(parseCredentialOfferInput(`openid-credential-offer://${q}`), sample);
  assert.deepEqual(parseCredentialOfferInput(`openid-credential-offer://issuer.example/${q}`), sample);
  assert.deepEqual(parseCredentialOfferInput(`https://wallet.example/add${q}`), sample);
  assert.throws(() => parseCredentialOfferInput('openid-credential-offer://?credential_offer=kaputt'), /kein gültiges JSON/);
});

test('parse: credential_offer_uri wird als Referenz erkannt', () => {
  const ref = 'http://127.0.0.1:7005/openid4vci/credential-offer?id=1';
  assert.deepEqual(
    parseCredentialOfferInputSync(`openid-credential-offer://?credential_offer_uri=${encodeURIComponent(ref)}`),
    { byReference: ref },
  );
  assert.deepEqual(parseCredentialOfferInputSync(ref), { byReference: ref });
  assert.throws(() => parseCredentialOfferInputSync('openid-credential-offer://?credential_offer=%7B%7D&credential_offer_uri=x'), /nur eines/);
});

test('resolve: credential_offer_uri wird nur beim konfigurierten Issuer abgerufen', async () => {
  let hits = 0;
  const server = createServer((_req, res) => {
    hits += 1;
    res.end(JSON.stringify({ ...sample, credential_issuer: origin }));
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const link = `openid-credential-offer://?credential_offer_uri=${encodeURIComponent(`${origin}/offer/1`)}`;
  try {
    config.waltidIssuerBaseUrl = 'http://127.0.0.1:1';
    await assert.rejects(resolveCredentialOffer(link), /passt nicht/);
    assert.equal(hits, 0);
    config.waltidIssuerBaseUrl = origin;
    assert.equal((await resolveCredentialOffer(link)).credential_issuer, origin);
  } finally { config.waltidIssuerBaseUrl = ''; server.close(); }
});

test('preAuthorizedGrant: tx_code-Objekt verlangt einen Code', () => {
  const required = (extra) => preAuthorizedGrant({ grants: { [GRANT]: { 'pre-authorized_code': 'a', ...extra } } }).txCodeRequired;
  assert.equal(required({ tx_code: { length: 4, input_mode: 'numeric' } }), true);
  assert.equal(required({ tx_code: {} }), true);
  assert.equal(required({ user_pin_required: true }), true);
  assert.equal(required({}), false);
});
