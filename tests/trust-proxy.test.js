// trust proxy + Client-IP: Rate-Limit pro echtem Client, nicht pro Reverse-Proxy.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  trustProxyFromEnv, DEFAULT_TRUST_PROXY, clientKey, proxyMisconfigWarning, describeTrustProxy,
} from '../server/client-ip.js';
import { rateLimit } from '../server/ratelimit.js';

describe('ORANGE_TRUST_PROXY', () => {
  test('Werte', () => {
    assert.equal(trustProxyFromEnv(undefined), DEFAULT_TRUST_PROXY);
    assert.equal(trustProxyFromEnv(''), DEFAULT_TRUST_PROXY);
    assert.equal(trustProxyFromEnv('0'), false);
    assert.equal(trustProxyFromEnv('off'), false);
    assert.equal(trustProxyFromEnv('2'), 2);
    assert.equal(trustProxyFromEnv('true'), true);
    assert.equal(trustProxyFromEnv('10.0.0.5, 173.245.48.0/20'), '10.0.0.5, 173.245.48.0/20');
    assert.match(describeTrustProxy(true), /fälschbar/);
  });

  test('Standard vertraut nur lokalen Gegenübern', () => {
    const app = express();
    app.set('trust proxy', trustProxyFromEnv(''));
    const trust = app.get('trust proxy fn');
    for (const a of ['127.0.0.1', '::1', '10.1.2.3', '172.18.0.2', '192.168.1.10', 'fd00::5', '::ffff:127.0.0.1']) {
      assert.equal(trust(a, 0), true, a);
    }
    for (const a of ['203.0.113.9', '8.8.8.8', '2001:db8::1']) assert.equal(trust(a, 0), false, a);
  });
});

describe('clientKey', () => {
  test('IPv4 und gemappte IPv4', () => {
    assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
    assert.equal(clientKey('::ffff:203.0.113.7'), '203.0.113.7');
  });
  test('IPv6 wird auf /64 zusammengefasst', () => {
    assert.equal(clientKey('2001:db8:1:2:aaaa::1'), '2001:0db8:0001:0002::/64');
    assert.equal(clientKey('2001:db8:1:2:bbbb:cccc:dddd:eeee'), '2001:0db8:0001:0002::/64');
    assert.notEqual(clientKey('2001:db8:1:3::1'), clientKey('2001:db8:1:2::1'));
    assert.equal(clientKey('::1'), '0000:0000:0000:0000::/64');
    assert.equal(clientKey('fe80::1%eth0'), 'fe80:0000:0000:0000::/64');
  });
  test('leer', () => assert.equal(clientKey(undefined), 'unknown'));
});

async function withServer(trustProxy, fn) {
  const app = express();
  app.set('trust proxy', trustProxy);
  const warnings = [];
  app.use(proxyMisconfigWarning((m) => warnings.push(m)));
  app.get('/x', rateLimit({ windowMs: 60_000, max: 2 }), (req, res) => res.json({ ip: req.ip }));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const hit = (xff) => fetch(`${base}/x`, { headers: xff ? { 'X-Forwarded-For': xff } : {} });
  try { await fn(hit, warnings); } finally { server.close(); }
}

describe('Rate-Limit hinter lokalem Proxy (echte HTTP-Anfragen)', () => {
  test('Standard: jeder Client hat sein eigenes Limit', async () => {
    await withServer(trustProxyFromEnv(''), async (hit, warnings) => {
      assert.equal((await (await hit('198.51.100.1')).json()).ip, '198.51.100.1');
      await hit('198.51.100.1');
      assert.equal((await hit('198.51.100.1')).status, 429, 'Limit greift pro Client');
      assert.equal((await hit('198.51.100.2')).status, 200, 'anderer Client nicht blockiert');
      // Client fälscht vorne einen Eintrag, der Proxy hängt die echte IP an → echte IP zählt
      assert.equal((await hit('6.6.6.6, 198.51.100.1')).status, 429);
      assert.deepEqual(warnings, []);
    });
  });

  test('ORANGE_TRUST_PROXY=0: Proxy-IP zählt, Warnung einmalig', async () => {
    await withServer(false, async (hit, warnings) => {
      await hit('198.51.100.1');
      await hit('198.51.100.2');
      assert.equal((await hit('198.51.100.3')).status, 429, 'alle teilen sich die Proxy-IP');
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /ORANGE_TRUST_PROXY/);
    });
  });
});
