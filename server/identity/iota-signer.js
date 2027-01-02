// Signer nur mit Public Key (Prepare/Build) — Signatur erfolgt clientseitig.
import { Ed25519PublicKey } from '@iota/iota-sdk/keypairs/ed25519';

/**
 * @param {Uint8Array} publicKeyBytes 32-Byte Ed25519
 * @param {string} address IOTA-Adresse
 * @returns {import('@iota/iota-interaction-ts/node/iota_interaction_ts.js').TransactionSigner}
 */
export function prepareSignerFromWallet(publicKeyBytes, address) {
  const pk = new Ed25519PublicKey(publicKeyBytes);
  const addr = String(address || '').toLowerCase();
  if (pk.toIotaAddress().toLowerCase() !== addr) {
    throw new Error('Wallet-Adresse passt nicht zum öffentlichen Schlüssel.');
  }
  return {
    keyId: () => addr,
    publicKey: () => Promise.resolve(pk),
    iotaPublicKeyBytes: () => Promise.resolve(pk.toIotaBytes()),
    sign: async () => {
      throw new Error('Server signiert keine Identity-Transaktionen (Non-Custodial).');
    },
  };
}