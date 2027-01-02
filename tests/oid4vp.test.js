// OID4VP Parsing & DCQL-Matching (offline).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  parsePresentationRequestInput, matchVaultToDcql, buildVpTokenObject,
} = await import('../server/identity/oid4vp.js');

test('parse: openid4vp URI params', () => {
  const uri = 'openid4vp://?client_id=https://verifier.example&request_uri=https://verifier.example/sess/req';
  const { params } = parsePresentationRequestInput(uri);
  assert.equal(params.client_id, 'https://verifier.example');
  assert.ok(params.request_uri.includes('sess'));
});

test('DCQL: jwt_vc_json matches vault row type', () => {
  const ar = {
    dcql_query: {
      credentials: [{ id: 'cred1', format: 'jwt_vc_json', meta: { type_values: [['OpenBadgeCredential', 'VerifiableCredential']] } }],
    },
  };
  const vault = [{ id: 'v1', type: 'OpenBadgeCredential', format: 'oid4vci-jwt-vc', demo: 0 }];
  const matches = matchVaultToDcql(ar, vault);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].dcqlId, 'cred1');
  assert.equal(matches[0].id, 'v1');
});

test('vp_token object wrapper', () => {
  const tok = buildVpTokenObject('cred1', 'eyJ.fake');
  assert.deepEqual(tok, { cred1: ['eyJ.fake'] });
});

test('Auswahl: nur der gewählte Nachweis, nie ein anderer passender', async () => {
  const { chosenOid4vpMatch } = await import('../public/identity-oid4.js');
  const matches = [{ id: 'a', dcqlId: 'cred1' }, { id: 'b', dcqlId: 'cred2' }];
  assert.equal(chosenOid4vpMatch(matches, 'b').dcqlId, 'cred2');
  assert.equal(chosenOid4vpMatch(matches, 'c'), null);
  assert.equal(chosenOid4vpMatch(undefined, 'a'), null);
});
