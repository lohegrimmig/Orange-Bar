// IOTA Identity (did:iota) — Auflösung und Netzwerk-Validierung.
// Erstellung/Veröffentlichung folgt im gleichen Muster wie Wallet-tx/build (Client signiert).
import { getClient } from '../wallet.js';
import { config } from '../config.js';
import { networkFromDid } from './iota-network.js';

export { mapIdentityNetwork, assertNetworkMatch } from './iota-network.js';

let wasmInit;
async function identityWasm() {
  if (!wasmInit) {
    wasmInit = import('@iota/identity-wasm/node/index.js');
  }
  return wasmInit;
}

/**
 * Löst eine did:iota über den konfigurierten IOTA-RPC-Knoten auf.
 * @returns {Promise<{ did: string, network: string, document: object, deactivated: boolean }>}
 */
export async function resolveIotaDid(didString) {
  if (!config.identityIotaEnabled) throw new Error('IOTA-DIDs sind auf dieser Instanz deaktiviert.');
  const did = String(didString || '').trim();
  if (!did.startsWith('did:iota:')) throw new Error('Ungültige did:iota-Syntax.');
  const { IotaDID, IdentityClientReadOnly } = await identityWasm();
  const iotaDid = IotaDID.parse(did);
  const network = await networkFromDid(iotaDid.network(), (n) => getClient(n).getChainIdentifier());
  const client = getClient(network);
  const readOnly = await IdentityClientReadOnly.create(client);
  const doc = await readOnly.resolveDid(iotaDid);
  const meta = doc.metadata();
  const deactivated = !!meta.deactivated();
  return {
    did: iotaDid.toString(),
    network,
    deactivated,
    document: doc.toJSON(),
  };
}