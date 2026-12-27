// Security-Header: Werte und Zusammenspiel mit trust proxy (HSTS nur über HTTPS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { securityHeaders, CSP, hstsMaxAgeFromEnv } from '../server/security-headers.js';
import { trustProxyFromEnv } from '../server/client-ip.js';

async function headersFor(path, reqHeaders = {}, opts) {
  const app = express();
  app.set('trust proxy', trustProxyFromEnv(''));
  app.use(securityHeaders(opts));
  app.get('*', (req, res) => res.send('ok'));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers: reqHeaders });
    return res.headers;
  } finally { server.close(); }
}

test('CSP: Skripte nur von der eigenen Origin, kein Framing, keine Plugins', () => {
  assert.match(CSP, /script-src 'self'(;|$)/);
  assert.doesNotMatch(CSP, /script-src[^;]*unsafe/);
  for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "default-src 'self'"]) {
    assert.ok(CSP.includes(d), d);
  }
});

test('Grund-Header auf jeder Antwort', async () => {
  const h = await headersFor('/');
  assert.equal(h.get('content-security-policy'), CSP);
  assert.equal(h.get('x-frame-options'), 'DENY');
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.equal(h.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(h.get('permissions-policy'), /camera=\(\)/);
  assert.equal(h.get('cross-origin-opener-policy'), null, 'COOP bricht den Popup-Modus');
  assert.equal(h.get('cross-origin-resource-policy'), null, 'CORP bricht das Einbinden des SDK');
  assert.equal(h.get('cache-control'), null);
});

test('API-Antworten: Cache-Control no-store', async () => {
  assert.equal((await headersFor('/api/wallet/summary')).get('cache-control'), 'no-store');
});

test('HSTS nur über HTTPS (per lokalem Proxy), abschaltbar', async () => {
  assert.equal((await headersFor('/')).get('strict-transport-security'), null);
  assert.equal((await headersFor('/', { 'X-Forwarded-Proto': 'https' })).get('strict-transport-security'), 'max-age=15552000');
  assert.equal((await headersFor('/', { 'X-Forwarded-Proto': 'https' }, { hstsMaxAge: 0 })).get('strict-transport-security'), null);
  assert.equal(hstsMaxAgeFromEnv('0'), 0);
  assert.equal(hstsMaxAgeFromEnv('31536000'), 31536000);
  assert.equal(hstsMaxAgeFromEnv('quatsch'), 15552000);
});

test('Freigegebene Apps: connect-src und iframe nur für die eingetragenen Origins', async () => {
  const h = await headersFor('/', {}, { connectOrigins: ['https://app.example'], frameAncestors: ['https://portal.example'] });
  const csp = h.get('content-security-policy');
  assert.match(csp, /connect-src 'self' https:\/\/app\.example;/);
  assert.match(csp, /frame-ancestors 'self' https:\/\/portal\.example$/);
  assert.equal(h.get('x-frame-options'), null, 'DENY würde das freigegebene iframe blockieren');
});
