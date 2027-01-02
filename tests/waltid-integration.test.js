/**
 * Optionale Live-E2E gegen laufende walt.id Issuer2/Verifier2.
 * Aktivierung: ORANGE_WALTID_E2E=1 ORANGE_WALTID_ISSUER_URL=… ORANGE_WALTID_VERIFIER_URL=…
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const E2E = ['1', 'true', 'yes', 'on'].includes(String(process.env.ORANGE_WALTID_E2E || '').toLowerCase());
const issuer = (process.env.ORANGE_WALTID_ISSUER_URL || '').replace(/\/+$/, '');
const verifier = (process.env.ORANGE_WALTID_VERIFIER_URL || '').replace(/\/+$/, '');

test('walt.id smoke: Issuer Metadaten', { skip: !E2E || !issuer }, async () => {
  const res = await fetch(`${issuer}/.well-known/openid-credential-issuer/openid4vci`);
  assert.ok(res.ok, `Issuer metadata ${res.status}`);
});

test('walt.id smoke: Verifier Session anlegen', { skip: !E2E || !verifier }, async () => {
  const res = await fetch(`${verifier}/verification-session/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      dcqlQuery: { credentials: [{ id: 'cred1', format: 'jwt_vc_json' }] },
    }),
  });
  const text = await res.text();
  assert.ok(res.ok, `create session ${res.status}: ${text.slice(0, 200)}`);
  const data = JSON.parse(text);
  assert.ok(data.sessionId);
  assert.ok(data.bootstrapAuthorizationRequestUrl || data.fullAuthorizationRequestUrl);
});