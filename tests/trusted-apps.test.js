import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../server/config.js';

test('IOTA Event Bridge origins stay trusted for Orange-Bar login', () => {
  assert.ok(config.trustedAppOrigins.includes('https://iotabridge.mintlylab.com'));
  assert.ok(config.trustedAppOrigins.includes('https://iotabridge.assistentenplanung.de'));
  assert.ok(config.trustedAppOrigins.includes('https://mintlylab.com'));
});
