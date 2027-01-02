// IOTA DID-Hilfsfunktionen (ohne Live-RPC).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { mapIdentityNetwork, assertNetworkMatch, networkFromDid } = await import('../server/identity/iota-network.js');

test('mapIdentityNetwork: testnet und smr→mainnet', () => {
  assert.equal(mapIdentityNetwork('testnet'), 'testnet');
  assert.equal(mapIdentityNetwork('smr'), 'mainnet');
});

test('assertNetworkMatch: lehnt Netzwerk-Mismatch ab', () => {
  assert.doesNotThrow(() => assertNetworkMatch('testnet', 'testnet'));
  assert.throws(() => assertNetworkMatch('mainnet', 'testnet'), /gehört zu/);
});

test('networkFromDid: Chain-IDs, Mainnet-Kurzform und Devnet per Knotenabfrage', async () => {
  const chainId = async (n) => { assert.equal(n, 'devnet'); return 'e678123a'; };
  assert.equal(await networkFromDid('2304aa97', chainId), 'testnet');
  assert.equal(await networkFromDid('6364aad5', chainId), 'mainnet');
  assert.equal(await networkFromDid('iota', chainId), 'mainnet');
  assert.equal(await networkFromDid('testnet', chainId), 'testnet');
  assert.equal(await networkFromDid('e678123a', chainId), 'devnet');
  await assert.rejects(networkFromDid('deadbeef', chainId), /nicht freigegeben/);
});
