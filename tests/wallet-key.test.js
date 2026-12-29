// Export/Import des privaten Schlüssels muss exakt zum IOTA SDK (und damit zur IOTA Wallet) passen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';
import { Secp256k1Keypair } from '@iota/iota-sdk/keypairs/secp256k1';
import { encodePrivateKey, decodePrivateKey } from '../public/wallet-key.js';
import { addressFromSeed } from '../public/iota-sign.js';

test('Schlüssel aus dem SDK: gleiche Adresse, gleicher Export', async () => {
  for (let i = 0; i < 50; i++) {
    const pair = new Ed25519Keypair();
    const seed = decodePrivateKey(` ${pair.getSecretKey()}\n`);
    assert.equal(await addressFromSeed(seed), pair.toIotaAddress());
    assert.equal(encodePrivateKey(seed), pair.getSecretKey());
  }
});

test('Falsche Eingaben werden mit passender Meldung abgelehnt', () => {
  const key = new Ed25519Keypair().getSecretKey();
  const typo = key.slice(0, 20) + (key[20] === 'q' ? 'p' : 'q') + key.slice(21);
  for (const [input, expected] of [
    ['', 'key.badFormat'],
    [`0x${'ab'.repeat(32)}`, 'key.badFormat'], // Adresse statt Schlüssel
    ['wort '.repeat(12), 'key.badFormat'],
    [typo, 'key.badChecksum'],
    [key.slice(0, -1), 'key.badChecksum'],
    ['iotaprivkey1', 'key.badChecksum'],
    [new Secp256k1Keypair().getSecretKey(), 'key.badScheme'],
  ]) assert.throws(() => decodePrivateKey(input), { key: expected }, input);
});
