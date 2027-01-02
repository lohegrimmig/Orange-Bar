// IOTA DID-Hilfsfunktionen (ohne Live-RPC).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { mapIdentityNetwork, assertNetworkMatch } = await import('../server/identity/iota-network.js');

test('mapIdentityNetwork: testnet und smr→mainnet', () => {
  assert.equal(mapIdentityNetwork('testnet'), 'testnet');
  assert.equal(mapIdentityNetwork('smr'), 'mainnet');
});

test('assertNetworkMatch: lehnt Netzwerk-Mismatch ab', () => {
  assert.doesNotThrow(() => assertNetworkMatch('testnet', 'testnet'));
  assert.throws(() => assertNetworkMatch('mainnet', 'testnet'), /gehört zu/);
});