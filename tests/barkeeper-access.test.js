import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.ORANGE_BARKEEPER_MODE = 'allowlist';
process.env.ORANGE_BARKEEPER_ALLOWLIST = 'studio,uid-99';

const { canCreateBarkeeper } = await import('../server/barkeeper-access.js');
const { config } = await import('../server/config.js');

test('config: barkeeper allowlist aus Env', () => {
  assert.equal(config.barkeeperMode, 'allowlist');
  assert.ok(config.barkeeperAllowlist.includes('studio'));
  assert.ok(config.barkeeperAllowlist.includes('uid-99'));
});

test('canCreateBarkeeper: allowlist username (case-insensitive)', () => {
  assert.equal(canCreateBarkeeper({ id: 'u1', username: 'Studio' }), true);
  assert.equal(canCreateBarkeeper({ id: 'other', username: 'player' }), false);
});

test('canCreateBarkeeper: allowlist user id', () => {
  assert.equal(canCreateBarkeeper({ id: 'uid-99', username: 'x' }), true);
});

test('canCreateBarkeeper: ohne User false', () => {
  assert.equal(canCreateBarkeeper(null), false);
});