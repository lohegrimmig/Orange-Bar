import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partitionedSessionCookieOptions, sessionCookieOptions } from '../server/session.js';

test('sessionCookieOptions: Standalone HTTPS → SameSite lax', () => {
  const opts = sessionCookieOptions({
    origins: ['https://wallet.example.com'],
    sessionTtlSeconds: 3600,
    sessionCrossSite: false,
  });
  assert.equal(opts.sameSite, 'lax');
  assert.equal(opts.secure, true);
  assert.equal(opts.partitioned, undefined);
});

test('sessionCookieOptions: Cross-Site bleibt Lax für die eigene Seite', () => {
  const opts = sessionCookieOptions({
    origins: ['https://wallet.mintlylab.com'],
    sessionTtlSeconds: 3600,
    sessionCrossSite: true,
  });
  assert.equal(opts.sameSite, 'lax');
  assert.equal(opts.partitioned, undefined);
});

test('partitionedSessionCookieOptions: Embed bekommt None + Partitioned', () => {
  const opts = partitionedSessionCookieOptions({
    origins: ['https://wallet.mintlylab.com'],
    sessionTtlSeconds: 3600,
    sessionCrossSite: true,
  });
  assert.equal(opts.sameSite, 'none');
  assert.equal(opts.secure, true);
  assert.equal(opts.partitioned, true);
});

test('partitionedSessionCookieOptions: ohne Cross-Site kein zweites Cookie', () => {
  const opts = partitionedSessionCookieOptions({
    origins: ['https://wallet.example.com'],
    sessionTtlSeconds: 3600,
    sessionCrossSite: false,
  });
  assert.equal(opts, null);
});

test('sessionCookieOptions: Cross-Site ohne HTTPS fällt auf lax zurück', () => {
  const opts = sessionCookieOptions({
    origins: ['http://localhost:8787'],
    sessionTtlSeconds: 3600,
    sessionCrossSite: true,
  });
  assert.equal(opts.sameSite, 'lax');
  assert.equal(opts.secure, false);
});
