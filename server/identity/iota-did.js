// IOTA Identity (did:iota) — Auflösung und Netzwerk-Validierung.
// Erstellung/Veröffentlichung folgt im gleichen Muster wie Wallet-tx/build (Client signiert).
import { getClient } from '../wallet.js';
import { config } from '../config.js';
import { networkFromDid } from './iota-network.js';

export { mapIdentityNetwork, assertNetworkMatch } from './iota-network.js';

let wasmInit;
export async function identityWasm() {
  if (!wasmInit) {
    wasmInit = import('@iota/identity-wasm/node/index.js');
  }
  return wasmInit;
}

/** DID-Dokument als Bibliotheks-Objekt (für Signatur- und Sperrprüfung). */
export async function resolveIotaDocument(didString) {
  if (!config.identityIotaEnabled) throw new Error('IOTA-DIDs sind auf dieser Instanz deaktiviert.');
  const did = String(didString || '').trim();
  if (!did.startsWith('did:iota:')) throw new Error('Ungültige did:iota-Syntax.');
  const { IotaDID, IdentityClientReadOnly } = await identityWasm();
  const iotaDid = IotaDID.parse(did);
  const network = await networkFromDid(iotaDid.network(), (n) => getClient(n).getChainIdentifier());
  const readOnly = await IdentityClientReadOnly.create(getClient(network));
  const doc = await readOnly.resolveDid(iotaDid);
  return { did: iotaDid.toString(), doc, network, deactivated: !!doc.metadata().deactivated() };
}

/**
 * Löst eine did:iota über den konfigurierten IOTA-RPC-Knoten auf.
 * @returns {Promise<{ did: string, network: string, document: object, deactivated: boolean }>}
 */
export async function resolveIotaDid(didString) {
  const { did, doc, network, deactivated } = await resolveIotaDocument(didString);
  return { did, network, deactivated, document: doc.toJSON() };
}
