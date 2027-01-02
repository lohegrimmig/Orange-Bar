// Netzwerk-Hilfen für did:iota (ohne WASM / ohne DB).
import { config } from '../config.js';

// did:iota nennt das Netz per Name (did:iota:testnet:0x…) oder Chain-ID (did:iota:2304aa97:0x…);
// ohne Angabe = Mainnet ('iota').
const CHAIN_IDS = { '6364aad5': 'mainnet', '2304aa97': 'testnet' };

/**
 * Netzwerk einer did:iota (Chain-ID oder Name) → konfiguriertes Netzwerk.
 * Die Devnet-Chain-ID ändert sich bei Resets und wird deshalb beim Knoten erfragt.
 * @param {(network: string) => Promise<string>} getChainId
 */
export async function networkFromDid(didNetwork, getChainId) {
  const n = String(didNetwork || '').toLowerCase();
  if (CHAIN_IDS[n]) return mapIdentityNetwork(CHAIN_IDS[n]);
  if (/^[0-9a-f]{8}$/.test(n) && config.iotaNetworks.includes('devnet')
    && await getChainId('devnet') === n) return 'devnet';
  return mapIdentityNetwork(n);
}

export function mapIdentityNetwork(identityNetwork) {
  const n = String(identityNetwork || '').toLowerCase();
  const map = { testnet: 'testnet', devnet: 'devnet', mainnet: 'mainnet', iota: 'mainnet', smr: 'mainnet' };
  const network = map[n] || n;
  if (!config.iotaNetworks.includes(network)) {
    throw new Error(`Netzwerk „${network}“ ist auf dieser Instanz nicht freigegeben.`);
  }
  return network;
}

/** Liegt die did:iota auf dem Mainnet? Ohne Netzangabe (did:iota:0x…) gilt Mainnet. */
export function isMainnetIotaDid(did) {
  const parts = String(did).split(':');
  return parts.length === 3 || ['iota', 'mainnet', '6364aad5'].includes(parts[2].toLowerCase());
}

export function assertNetworkMatch(userNetwork, didNetwork) {
  if (userNetwork !== didNetwork) {
    throw new Error(`DID gehört zu „${didNetwork}“, dein Wallet steht auf „${userNetwork}“.`);
  }
}